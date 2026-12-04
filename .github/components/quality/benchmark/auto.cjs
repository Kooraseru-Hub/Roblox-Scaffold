"use strict";
const fs=require("node:fs");
const Policy=require("./policy.cjs");
const {execFileSync}=require("node:child_process");
const SHA=/^[a-f0-9]{40}$/;
const ID=/^[1-9][0-9]{0,19}$/;
const REPO=/^[\w.-]+\/[\w.-]+$/;
const title=(pr,head)=>"PR benchmark #"+pr+" · "+head;
const configured=()=>fs.existsSync("config/pr-benchmark.json")&&fs.existsSync("config/pr-benchmark-policy.json");
function sourcePath() {
    const source=JSON.parse(fs.readFileSync("config/pr-benchmark.json","utf8")).source;
    if(typeof source!=="string"||!/^source\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(source)
        || source.split("/").some(part=>part==="."||part===".."))throw Error("Invalid benchmark source path");
    return source;
}
function relevant(files,source) {
    return files.some(f=>[f.filename,f.previous_filename].some(name=>typeof name==="string"&&(name===source||name.startsWith(source+"/"))));
}
function protectedEnvironment(env) {
    return env?.name==="roblox-pr-benchmark"&&Array.isArray(env.protection_rules)&&
        env.protection_rules.some(r=>r.type==="required_reviewers"&&Array.isArray(r.reviewers)&&r.reviewers.length>0);
}
function approval(rows) {
    return Array.isArray(rows)&&rows.some(a=>a.state==="approved"&&a.user?.type==="User"&&
        Array.isArray(a.environments)&&a.environments.some(e=>e.name==="roblox-pr-benchmark"));
}
function validRun(run,pull,context) {
    const {repo,base,head,branch,pr}=context;
    return run?.event==="pull_request"&&run.path===".github/workflows/ci.yml"&&run.status==="completed"&&run.conclusion==="success"
        &&run.head_sha===head&&run.head_branch===pull?.head?.ref&&run.head_repository?.full_name===repo
        &&pull?.state==="open"&&pull.draft===false&&String(pull.number)===pr&&pull.base?.sha===base&&pull.head?.sha===head
        &&pull.base?.ref===branch&&pull.head?.repo?.full_name===repo&&pull.base?.repo?.full_name===repo
        &&(run.pull_requests?.length?run.pull_requests.some(p=>String(p.number)===pr):
            typeof run.display_title==="string"&&run.display_title.startsWith("PR #"+pr+" · "));
}
function green(jobs) {
    return ["CI Required","Code Warnings"].every(name=>jobs.filter(j=>j.name===name).length===1
        &&jobs.some(j=>j.name===name&&j.status==="completed"&&j.conclusion==="success"));
}
function gh(method,endpoint,body=null,all=false,token) {
    const args=["api","--method",method,endpoint,...(all?["--paginate","--slurp"]:[]),...(body?["--input","-"]:[])];
    const out=execFileSync("gh",args,{encoding:"utf8",input:body?JSON.stringify(body):undefined,timeout:60000,maxBuffer:16*1024*1024,
        ...(token?{env:{...process.env,GH_TOKEN:token}}:{})}).trim();
    return out?JSON.parse(out):null;
}
function verify(context,api=gh) {
    const {repo,pr,ci,branch,base,head}=context;
    if(!REPO.test(repo)||!ID.test(pr)||!ID.test(ci)||!SHA.test(base)||!SHA.test(head)||base===head||!branch)throw Error("Invalid automatic benchmark context");
    const endpoint="repos/"+repo;
    const run=api("GET",endpoint+"/actions/runs/"+ci);
    const pull=api("GET",endpoint+"/pulls/"+pr);
    if(!Number.isSafeInteger(run?.run_attempt)||run.run_attempt<1||!validRun(run,pull,context))return false;
    const pages=api("GET",endpoint+"/actions/runs/"+ci+"/attempts/"+run.run_attempt+"/jobs?per_page=100",null,true);
    return green(pages.flatMap(p=>p.jobs||[]));
}
function teamMembers(repo,slug,api) {
    if(!REPO.test(repo)||!(/^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/.test(slug||"")))
        throw Error("A valid accepted-source benchmark review team is required");
    const pages=api("GET","orgs/"+repo.split("/")[0]+"/teams/"+slug+"/members?per_page=100",null,true);
    if(!Array.isArray(pages)||!pages.every(Array.isArray))throw Error("Invalid benchmark review team response");
    return new Set(pages.flat().filter(u=>u?.type==="User"&&Number.isSafeInteger(u.id)&&u.inherited===false&&
        ["member","maintainer"].includes(u.role)).map(u=>u.id));
}
const member=(user,team)=>user?.type==="User"&&Number.isSafeInteger(user.id)&&team.has(user.id);
function teamReader(env) {
    return (method,endpoint,body,pages)=>{
        if(!env.PR_BENCHMARK_TEAM_TOKEN)throw Error("PR_BENCHMARK_TEAM_TOKEN is missing; team-gated Roblox benchmarks are blocked");
        try { return gh(method,endpoint,body,pages,env.PR_BENCHMARK_TEAM_TOKEN); }
        catch { throw Error("Could not read the benchmark review team; verify its slug and organization Members: read permission"); }
    };
}
// Reviews are read from GitHub, never from a PR artifact or event payload.
function reviewApproval(context,pull,api=gh,team=new Set()) {
    const endpoint="repos/"+context.repo;
    const rows=api("GET",endpoint+"/pulls/"+context.pr+"/reviews?per_page=100",null,true).flat();
    const latest=new Map();
    for(const r of rows){
        const u=r?.user;
        if(!Number.isSafeInteger(r?.id)||!member(u,team)||u.id===pull?.user?.id
            ||!["APPROVED","CHANGES_REQUESTED","DISMISSED"].includes(r.state)||!r.submitted_at)continue;
        if(!latest.has(u.id)||latest.get(u.id).id<r.id)latest.set(u.id,r);
    }
    if([...latest.values()].some(r=>r.state==="CHANGES_REQUESTED"))return false;
    if([...latest.values()].some(r=>r.state==="APPROVED"&&r.commit_id===context.head))return true;
    if(!member(pull?.user,team))return false;
    // Bind author trust to the authenticated actor of the original exact-head CI event.
    const run=api("GET",endpoint+"/actions/runs/"+context.ci);
    return validRun(run,pull,context)&&member(run.actor,team)&&run.actor.id===pull.user.id;
}
function manualApproval(run,context,team) {
    return run?.event==="workflow_dispatch"&&run.path===".github/workflows/manual.yml"&&
        run.head_sha===context.base&&run.head_branch===context.branch&&run.head_repository?.full_name===context.repo&&
        Number.isSafeInteger(run.run_attempt)&&run.run_attempt>0&&member(run.actor,team)&&
        member(run.triggering_actor||(run.run_attempt===1?run.actor:null),team);
}
function dispatch(context,api=gh,source=sourcePath(),confirmField="confirm_external",trust="sandbox",readTeam=()=>new Set()) {
    if(!["confirm_external","confirm_benchmark"].includes(confirmField))throw Error("Invalid private benchmark confirmation input");
    if(!verify(context,api))return "No current eligible PR with both required checks green.";
    const {repo,pr,ci,branch,base,head}=context, endpoint="repos/"+repo;
    const trustedReview=trust==="reviewed-pr";
    const files=api("GET",endpoint+"/pulls/"+pr+"/files?per_page=100",null,true).flat();
    if(!relevant(files,source))return "No benchmark source change.";
    if(trustedReview&&!reviewApproval(context,api("GET",endpoint+"/pulls/"+pr),api,readTeam()))
        return "Waiting for the benchmark review team to approve this exact PR head.";
    const runs=api("GET",endpoint+"/actions/workflows/manual.yml/runs?event=workflow_dispatch&head_sha="+base+"&per_page=100");
    if(runs.workflow_runs.some(r=>r.head_sha===base&&r.display_title===title(pr,head)&&(trustedReview||r.conclusion!=="cancelled"&&r.conclusion!=="failure")))
        return "A benchmark for this exact pair already exists.";
    if(!trustedReview){
        const environments=api("GET",endpoint+"/environments?per_page=100",null,true);
        if(!environments.flatMap(page=>page.environments||[]).some(protectedEnvironment))
            return "Automatic benchmark not queued: roblox-pr-benchmark must have required reviewers.";
    }
    const ref=api("GET",endpoint+"/git/ref/heads/"+encodeURIComponent(branch));
    if(ref.object?.sha!==base||!verify(context,api)
        ||trustedReview&&!reviewApproval(context,api("GET",endpoint+"/pulls/"+pr),api,readTeam()))return "The PR or accepted source moved before dispatch.";
    api("POST",endpoint+"/actions/workflows/manual.yml/dispatches",{
        ref:branch,
        inputs:{target:"pr-benchmark",pr,revision:head,benchmark_base:base,ci_run:ci,[confirmField]:"true"},
    });
    return "Queued paired benchmark for PR #"+pr+(trustedReview?"; exact PR head was approved or submitted by a member of the benchmark review team.":"; Roblox environment approval is still required.");
}
function afterReview(context,api=gh,source=sourcePath(),confirmField="confirm_external",readTeam=()=>new Set()) {
    const {repo,base,branch,pr}=context;
    if(!REPO.test(repo)||!SHA.test(base)||!branch||!ID.test(pr))throw Error("Invalid review benchmark context");
    const endpoint="repos/"+repo;
    const pull=api("GET",endpoint+"/pulls/"+pr);
    const head=pull?.head?.sha;
    if(pull?.state!=="open"||pull.draft!==false||pull.base?.sha!==base||pull.base?.ref!==branch||
        pull.head?.repo?.full_name!==repo||!SHA.test(head)||head===base)
        return "No current eligible reviewed PR.";
    const runs=api("GET",endpoint+"/actions/workflows/ci.yml/runs?event=pull_request&head_sha="+head+"&per_page=100");
    const run=runs.workflow_runs.find(r=>String(r.display_title).startsWith("PR #"+pr+" · ")&&!String(r.display_title).endsWith(" · closed"));
    if(!run||!ID.test(String(run.id)))return "Waiting for CI on this exact PR head.";
    return dispatch({...context,head,ci:String(run.id)},api,source,confirmField,"reviewed-pr",readTeam);
}
function main(env=process.env) {
    const {GITHUB_REPOSITORY:repo,GITHUB_SHA:base,CI_DEFAULT_BRANCH:branch,BENCHMARK_PR:pr,BENCHMARK_HEAD:head,BENCHMARK_CI_RUN:ci}=env;
    const mode=process.argv[2];
    if(["dispatch","intake"].includes(mode)&&!configured()){console.log("No budgeted paired PR benchmark policy configured.");return;}
    if(env.GITHUB_REF!=="refs/heads/"+branch)throw Error("Accepted workflow branch required");
    const context={repo,base,branch,pr,head,ci};
    const policy=Policy.local();
    const trust=policy?.trust||"sandbox";
    const readTeam=()=>teamMembers(repo,policy?.reviewTeam,teamReader(env));
    const confirmField=env.BENCHMARK_CONFIRM_INPUT||"confirm_external";
    if(mode==="intake"&&env.BENCHMARK_REVIEW_TITLE){
        if(trust!=="reviewed-pr")return;
        const clue=/^PR #([1-9][0-9]{0,8}) · benchmark review$/.exec(env.BENCHMARK_REVIEW_TITLE);
        if(env.GITHUB_EVENT_NAME!=="workflow_run"||!clue)throw Error("Expected trusted review follow-up");
        console.log(afterReview({...context,pr:clue[1]},gh,sourcePath(),confirmField,readTeam));
        return;
    }
    if(mode==="approve"&&!ci){
        if(trust!=="reviewed-pr")return;
        if(env.GITHUB_EVENT_NAME!=="workflow_dispatch"||!ID.test(env.GITHUB_RUN_ID||"")||
            !manualApproval(gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID),context,readTeam()))
            throw Error("Only members of the benchmark review team may dispatch or rerun this workflow manually");
        return;
    }
    if(mode==="approve") {
        if(env.BENCHMARK_APPROVED_BASE!==base||!verify(context))throw Error("Automatic benchmark no longer matches successful CI for this PR");
        if(trust==="reviewed-pr"){
            const team=readTeam();
            if(!ID.test(env.GITHUB_RUN_ID||""))throw Error("Expected an accepted-source benchmark workflow run");
            const request=gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID);
            if(!Number.isSafeInteger(request?.run_attempt)||request.run_attempt<1||
                (request.run_attempt>1&&!member(request.triggering_actor,team)))
                throw Error("Only members of the benchmark review team may rerun a benchmark");
            if(!reviewApproval(context,gh("GET","repos/"+repo+"/pulls/"+pr),gh,team))
                throw Error("A current benchmark review team approval of this exact PR head is required");
            return;
        }
        if(!ID.test(env.GITHUB_RUN_ID||"")||!approval(gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID+"/approvals")))
            throw Error("Automatic benchmarks require a reviewer approval on the roblox-pr-benchmark environment");
        return;
    }
    if(!["dispatch","intake"].includes(mode))throw Error("Expected dispatch, intake or approve");
    console.log(dispatch(context,gh,sourcePath(),confirmField,trust,readTeam));
}
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={title,relevant,approval,validRun,green,verify,teamMembers,reviewApproval,manualApproval,dispatch,afterReview};
