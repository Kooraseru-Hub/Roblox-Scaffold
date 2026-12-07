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
function acceptedEnvironment(context,api=gh) {
    const endpoint="repos/"+context.repo+"/environments/roblox-test";
    try {
        const env=api("GET",endpoint);
        if(env?.name!=="roblox-test"||env.deployment_branch_policy?.custom_branch_policies!==true)return false;
        const pages=api("GET",endpoint+"/deployment-branch-policies?per_page=100",null,true);
        const rules=pages.flatMap(p=>p.branch_policies||[]);
        return rules.length===1&&rules[0].type==="branch"&&rules[0].name===context.branch;
    } catch { return false; }
}
function approval(rows) {
    return Array.isArray(rows)&&rows.some(a=>a.state==="approved"&&a.user?.type==="User"&&
        Array.isArray(a.environments)&&a.environments.some(e=>e.name==="roblox-pr-benchmark"));
}
function validRun(run,pull,context) {
    const {repo,head,branch,pr}=context;
    return run?.event==="pull_request"&&run.path===".github/workflows/ci.yml"&&run.status==="completed"&&run.conclusion==="success"
        &&run.head_sha===head&&run.head_branch===pull?.head?.ref&&run.head_repository?.full_name===repo
        &&pull?.state==="open"&&pull.draft===false&&String(pull.number)===pr&&pull.head?.sha===head
        &&pull.base?.ref===branch&&pull.head?.repo?.full_name===repo&&pull.base?.repo?.full_name===repo
        &&(run.pull_requests?.length?run.pull_requests.some(p=>String(p.number)===pr):
            typeof run.display_title==="string"&&run.display_title.startsWith("PR #"+pr+" · "));
}
function green(jobs) {
    return ["CI Required","Code Warnings"].every(name=>jobs.filter(j=>j.name===name).length===1
        &&jobs.some(j=>j.name===name&&j.status==="completed"&&j.conclusion==="success"));
}
function gh(method,endpoint,body=null,all=false) {
    const args=["api","--method",method,endpoint,...(all?["--paginate","--slurp"]:[]),...(body?["--input","-"]:[])];
    const out=execFileSync("gh",args,{encoding:"utf8",input:body?JSON.stringify(body):undefined,timeout:60000,maxBuffer:16*1024*1024}).trim();
    return out?JSON.parse(out):null;
}
function verify(context,api=gh) {
    const {repo,pr,ci,branch,base,head}=context;
    if(!REPO.test(repo)||!ID.test(pr)||!ID.test(ci)||!SHA.test(base)||!SHA.test(head)||base===head||!branch)throw Error("Invalid automatic benchmark context");
    const endpoint="repos/"+repo;
    const run=api("GET",endpoint+"/actions/runs/"+ci);
    const pull=api("GET",endpoint+"/pulls/"+pr);
    if(!Number.isSafeInteger(run?.run_attempt)||run.run_attempt<1||!validRun(run,pull,context))return false;
    if(!acceptedBase(context,api))return false;
    const pages=api("GET",endpoint+"/actions/runs/"+ci+"/attempts/"+run.run_attempt+"/jobs?per_page=100",null,true);
    return green(pages.flatMap(p=>p.jobs||[]));
}
const levels={triage:1,write:2,maintain:3,admin:4};
function roleLookup(repo,api=gh) {
    if(!REPO.test(repo))throw Error("Expected a valid benchmark repository");
    const cache=new Map();
    return (user,minimum)=>{
        if(user?.type!=="User"||!Number.isSafeInteger(user.id)||
            !(/^[a-z0-9][a-z0-9-]{0,38}$/i.test(user.login)))return false;
        if(!cache.has(user.id)){
            let access;
            try { access=api("GET","repos/"+repo+"/collaborators/"+user.login+"/permission"); }
            catch { return false; }
            cache.set(user.id,access?.user?.id===user.id&&Object.hasOwn(levels,access.role_name)?levels[access.role_name]:0);
        }
        return cache.get(user.id)>=levels[minimum];
    };
}
function protectedPath(name) {
    return typeof name==="string"&&/^(?:\.github|config|dependencies)(?:\/|$)|^CODEOWNERS$/.test(name);
}
function protectedInputs(files,pull) {
    // GitHub truncates very large PR file lists. Never authorize an incomplete inventory.
    if(!Number.isSafeInteger(pull?.changed_files)||pull.changed_files<1||files.length!==pull.changed_files
        ||files.some(f=>typeof f?.filename!=="string"||f.status==="renamed"&&typeof f.previous_filename!=="string"))
        return true;
    return files.some(f=>[f.filename,f.previous_filename].some(protectedPath));
}
function acceptedBase({repo,branch,base},api) {
    return api("GET","repos/"+repo+"/git/ref/heads/"+encodeURIComponent(branch))?.object?.sha===base;
}
function exactFiles(context,api) {
    const path="repos/"+context.repo+"/pulls/"+context.pr;
    const pull=api("GET",path);
    if(pull?.head?.sha!==context.head||pull?.base?.ref!==context.branch||!acceptedBase(context,api))return null;
    const files=api("GET",path+"/files?per_page=100",null,true).flat();
    return protectedInputs(files,pull)?null:{pull,files};
}
// Reviews are read from GitHub, never from a PR artifact or event payload.
function reviewApproval(context,pull,api=gh,hasRole=roleLookup(context.repo,api)) {
    const endpoint="repos/"+context.repo;
    const rows=api("GET",endpoint+"/pulls/"+context.pr+"/reviews?per_page=100",null,true).flat();
    const latest=new Map();
    for(const r of rows){
        const u=r?.user;
        const state=r?.state==="COMMENTED"&&r.body?.trim()==="/benchmark approve"?"APPROVED":r?.state;
        if(!Number.isSafeInteger(r?.id)||u?.id===pull?.user?.id
            ||!["APPROVED","CHANGES_REQUESTED","DISMISSED"].includes(state)||!r.submitted_at||!hasRole(u,"triage"))continue;
        if(!latest.has(u.id)||latest.get(u.id).id<r.id)latest.set(u.id,{...r,state});
    }
    if([...latest.values()].some(r=>r.state==="CHANGES_REQUESTED"))return false;
    if([...latest.values()].some(r=>r.state==="APPROVED"&&r.commit_id===context.head))return true;
    if(!hasRole(pull?.user,"triage"))return false;
    // Bind author trust to the authenticated actor of the original exact-head CI event.
    const run=api("GET",endpoint+"/actions/runs/"+context.ci);
    return validRun(run,pull,context)&&hasRole(run.actor,"triage")&&run.actor.id===pull.user.id;
}
function manualApproval(run,context,hasRole) {
    return run?.event==="workflow_dispatch"&&run.path===".github/workflows/manual.yml"&&
        run.head_sha===context.base&&run.head_branch===context.branch&&run.head_repository?.full_name===context.repo&&
        Number.isSafeInteger(run.run_attempt)&&run.run_attempt>0&&hasRole(run.actor,"write")&&
        hasRole(run.triggering_actor||(run.run_attempt===1?run.actor:null),"write");
}
function dispatch(context,api=gh,source=sourcePath(),confirmField="confirm_external",trust="sandbox") {
    if(!["confirm_external","confirm_benchmark"].includes(confirmField))throw Error("Invalid private benchmark confirmation input");
    if(!verify(context,api))return "No current eligible PR with both required checks green.";
    const {repo,pr,ci,branch,base,head}=context, endpoint="repos/"+repo;
    const trustedReview=trust==="repository-role";
    const inputs=trustedReview?exactFiles(context,api):{files:api("GET",endpoint+"/pulls/"+pr+"/files?per_page=100",null,true).flat()};
    if(!inputs)return "Blocked: Actions, workflow dependencies, or configuration must be accepted on source first; the exact file list is required.";
    if(!relevant(inputs.files,source))return "No benchmark source change.";
    if(trustedReview&&!reviewApproval(context,inputs.pull,api))
        return "Blocked: this exact PR head needs a Triage-or-higher author or reviewer.";
    if(trustedReview&&!acceptedEnvironment(context,api))
        return "Blocked: roblox-test must allow only the accepted source branch.";
    const runs=api("GET",endpoint+"/actions/workflows/manual.yml/runs?event=workflow_dispatch&head_sha="+base+"&per_page=100");
    if(runs.workflow_runs.some(r=>r.head_sha===base&&r.display_title===title(pr,head)&&(trustedReview||r.conclusion!=="cancelled"&&r.conclusion!=="failure")))
        return "A benchmark for this exact pair already exists.";
    if(!trustedReview){
        const environments=api("GET",endpoint+"/environments?per_page=100",null,true);
        if(!environments.flatMap(page=>page.environments||[]).some(protectedEnvironment))
            return "Automatic benchmark not queued: roblox-pr-benchmark must have required reviewers.";
    }
    const ref=api("GET",endpoint+"/git/ref/heads/"+encodeURIComponent(branch));
    const finalInputs=trustedReview?exactFiles(context,api):null;
    if(ref.object?.sha!==base||!verify(context,api)
        ||trustedReview&&(!finalInputs||!reviewApproval(context,finalInputs.pull,api)))return "The PR or accepted source moved before dispatch.";
    api("POST",endpoint+"/actions/workflows/manual.yml/dispatches",{
        ref:branch,
        inputs:{target:"pr-benchmark",pr,revision:head,benchmark_base:base,ci_run:ci,[confirmField]:"true"},
    });
    return "Queued paired benchmark for PR #"+pr+(trustedReview?"; exact PR head was approved or submitted by a user with Triage or higher.":"; Roblox environment approval is still required.");
}
function afterReview(context,api=gh,source=sourcePath(),confirmField="confirm_external") {
    const {repo,base,branch,pr}=context;
    if(!REPO.test(repo)||!SHA.test(base)||!branch||!ID.test(pr))throw Error("Invalid review benchmark context");
    const endpoint="repos/"+repo;
    const pull=api("GET",endpoint+"/pulls/"+pr);
    const head=pull?.head?.sha;
    if(pull?.state!=="open"||pull.draft!==false||pull.base?.ref!==branch||!acceptedBase(context,api)||
        pull.head?.repo?.full_name!==repo||!SHA.test(head)||head===base)
        return "No current eligible reviewed PR.";
    const runs=api("GET",endpoint+"/actions/workflows/ci.yml/runs?event=pull_request&head_sha="+head+"&per_page=100");
    const run=runs.workflow_runs.find(r=>String(r.display_title).startsWith("PR #"+pr+" · ")&&!String(r.display_title).endsWith(" · closed"));
    if(!run||!ID.test(String(run.id)))return "Waiting for CI on this exact PR head.";
    return dispatch({...context,head,ci:String(run.id)},api,source,confirmField,"repository-role");
}
function main(env=process.env) {
    const {GITHUB_REPOSITORY:repo,GITHUB_SHA:base,CI_DEFAULT_BRANCH:branch,BENCHMARK_PR:pr,BENCHMARK_HEAD:head,BENCHMARK_CI_RUN:ci}=env;
    const mode=process.argv[2];
    if(["dispatch","intake"].includes(mode)&&!configured()){console.log("No paired PR benchmark policy configured.");return;}
    if(env.GITHUB_REF!=="refs/heads/"+branch)throw Error("Accepted workflow branch required");
    const context={repo,base,branch,pr,head,ci};
    const policy=Policy.local();
    const trust=policy?.trust||"sandbox";
    const emit=message=>{
        console.log(message);
        if(env.GITHUB_STEP_SUMMARY)fs.appendFileSync(env.GITHUB_STEP_SUMMARY,
            "### Roblox benchmark intake\n"+(message.startsWith("Queued")?"**Continue:** ":"**No dispatch:** ")+message+"\n");
    };
    const confirmField=env.BENCHMARK_CONFIRM_INPUT||"confirm_external";
    if(mode==="intake"&&env.BENCHMARK_REVIEW_TITLE){
        if(trust!=="repository-role")return;
        const clue=/^PR #([1-9][0-9]{0,8}) · benchmark review$/.exec(env.BENCHMARK_REVIEW_TITLE);
        if(env.GITHUB_EVENT_NAME!=="workflow_run"||!clue)throw Error("Expected trusted review follow-up");
        emit(afterReview({...context,pr:clue[1]},gh,sourcePath(),confirmField));
        return;
    }
    if(mode==="approve"&&trust==="repository-role"&&!acceptedEnvironment(context))
        throw Error("roblox-test must allow only the accepted source branch");
    if(mode==="approve"&&!ci){
        if(trust!=="repository-role")return;
        if(env.GITHUB_EVENT_NAME!=="workflow_dispatch"||!ID.test(env.GITHUB_RUN_ID||"")||
            !manualApproval(gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID),context,roleLookup(repo)))
            throw Error("Manual Roblox benchmarks require repository Write or higher");
        if(env.BENCHMARK_PROBE_ONLY!=="true"&&
            (!ID.test(pr||"")||!SHA.test(head||"")||!exactFiles(context,gh)))
            throw Error("PR changes to Actions inputs must be accepted before benchmarking");
        return;
    }
    if(mode==="approve") {
        if(env.BENCHMARK_APPROVED_BASE!==base||!verify(context))throw Error("Automatic benchmark no longer matches successful CI for this PR");
        if(trust==="repository-role"){
            const hasRole=roleLookup(repo);
            if(!ID.test(env.GITHUB_RUN_ID||""))throw Error("Expected an accepted-source benchmark workflow run");
            const request=gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID);
            if(!Number.isSafeInteger(request?.run_attempt)||request.run_attempt<1||
                (request.run_attempt>1&&!hasRole(request.triggering_actor,"write")))
                throw Error("Rerunning a benchmark requires repository Write or higher");
            const inputs=exactFiles(context,gh);
            if(!inputs)throw Error("PR changes to Actions inputs must be accepted before benchmarking");
            if(!reviewApproval(context,inputs.pull,gh,hasRole))
                throw Error("This exact PR head needs a Triage-or-higher author or reviewer");
            return;
        }
        if(!ID.test(env.GITHUB_RUN_ID||"")||!approval(gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID+"/approvals")))
            throw Error("Automatic benchmarks require a reviewer approval on the roblox-pr-benchmark environment");
        return;
    }
    if(!["dispatch","intake"].includes(mode))throw Error("Expected dispatch, intake or approve");
    emit(dispatch(context,gh,sourcePath(),confirmField,trust));
}
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={title,relevant,approval,validRun,green,verify,acceptedEnvironment,roleLookup,protectedPath,protectedInputs,reviewApproval,manualApproval,dispatch,afterReview};
