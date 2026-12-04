"use strict";
const fs=require("node:fs");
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
    const pages=api("GET",endpoint+"/actions/runs/"+ci+"/attempts/"+run.run_attempt+"/jobs?per_page=100",null,true);
    return green(pages.flatMap(p=>p.jobs||[]));
}
function dispatch(context,api=gh,source=sourcePath(),confirmField="confirm_external") {
    if(!["confirm_external","confirm_benchmark"].includes(confirmField))throw Error("Invalid private benchmark confirmation input");
    if(!verify(context,api))return "No current eligible PR with both required checks green.";
    const {repo,pr,ci,branch,base,head}=context, endpoint="repos/"+repo;
    const files=api("GET",endpoint+"/pulls/"+pr+"/files?per_page=100",null,true).flat();
    if(!relevant(files,source))return "No benchmark source change.";
    const runs=api("GET",endpoint+"/actions/workflows/manual.yml/runs?event=workflow_dispatch&head_sha="+base+"&per_page=100");
    if(runs.workflow_runs.some(r=>r.head_sha===base&&r.display_title===title(pr,head)&&r.conclusion!=="cancelled"&&r.conclusion!=="failure"))
        return "A benchmark for this exact pair already exists.";
    const environments=api("GET",endpoint+"/environments?per_page=100",null,true);
    if(!environments.flatMap(page=>page.environments||[]).some(protectedEnvironment))
        return "Automatic benchmark not queued: roblox-pr-benchmark must have required reviewers.";
    const ref=api("GET",endpoint+"/git/ref/heads/"+encodeURIComponent(branch));
    if(ref.object?.sha!==base||!verify(context,api))return "The PR or accepted source moved before dispatch.";
    api("POST",endpoint+"/actions/workflows/manual.yml/dispatches",{
        ref:branch,
        inputs:{target:"pr-benchmark",pr,revision:head,benchmark_base:base,ci_run:ci,[confirmField]:"true"},
    });
    return "Queued paired benchmark for PR #"+pr+"; Roblox environment approval is still required.";
}
function main(env=process.env) {
    const {GITHUB_REPOSITORY:repo,GITHUB_SHA:base,CI_DEFAULT_BRANCH:branch,BENCHMARK_PR:pr,BENCHMARK_HEAD:head,BENCHMARK_CI_RUN:ci}=env;
    const mode=process.argv[2];
    if(mode==="dispatch"&&!configured()){console.log("No budgeted paired PR benchmark policy configured.");return;}
    if(env.GITHUB_REF!=="refs/heads/"+branch)throw Error("Accepted workflow branch required");
    const context={repo,base,branch,pr,head,ci};
    if(mode==="approve") {
        if(env.BENCHMARK_APPROVED_BASE!==base||!verify(context))throw Error("Automatic benchmark no longer matches successful CI for this PR");
        if(!ID.test(env.GITHUB_RUN_ID||"")||!approval(gh("GET","repos/"+repo+"/actions/runs/"+env.GITHUB_RUN_ID+"/approvals")))
            throw Error("Automatic benchmarks require a reviewer approval on the roblox-pr-benchmark environment");
        return;
    }
    if(mode!=="dispatch")throw Error("Expected dispatch or approve");
    console.log(dispatch(context,gh,sourcePath(),env.BENCHMARK_CONFIRM_INPUT||"confirm_external"));
}
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={title,relevant,approval,validRun,green,verify,dispatch};
