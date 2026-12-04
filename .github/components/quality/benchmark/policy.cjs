"use strict";
const fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const FILE="config/pr-benchmark-policy.json";
const MARK="<!-- scaffold-benchmark-reservation:v1 ";
const ISSUE="<!-- scaffold-benchmark-ledger:v1 -->";
const ID=/^[1-9][0-9]{0,19}$/;
const SHA=/^[a-f0-9]{40}$/;
const REPO=/^[\w.-]+\/[\w.-]+$/;
const METRIC=/^[a-z][a-z0-9_.-]{0,39}$/;
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===[...ks].sort().join(",");
const permission=x=>["admin","maintain","write"].includes(x?.permission);
function config(x){
    if(!exact(x,["version","ledgerIssue","dailyPairs","thresholds"])||x.version!==1||!Number.isSafeInteger(x.ledgerIssue)||x.ledgerIssue<1||
        !Number.isInteger(x.dailyPairs)||x.dailyPairs<4||x.dailyPairs>128||!x.thresholds||Array.isArray(x.thresholds)||typeof x.thresholds!=="object"||
        !Object.keys(x.thresholds).length||Object.keys(x.thresholds).length>24||
        Object.entries(x.thresholds).some(([k,v])=>!METRIC.test(k)||typeof v!=="number"||!Number.isFinite(v)||v<=1||v>4))
        throw Error("Invalid trusted benchmark policy");
    return x;
}
const owned=c=>c?.user?.type==="Bot"&&c.user.login==="github-actions[bot]"&&typeof c.body==="string"&&c.body.startsWith(MARK);
function row(x){
    if(!exact(x,["pr","base","head","run","day","pairs","extra"])||![x.pr,x.run].every(s=>typeof s==="string"&&ID.test(s))||
        ![x.base,x.head].every(s=>typeof s==="string"&&SHA.test(s))||x.base===x.head||typeof x.day!=="string"||
        !/^\d{4}-\d{2}-\d{2}$/.test(x.day)||x.pairs!==4||typeof x.extra!=="boolean")
        throw Error("Invalid benchmark reservation");
    return x;
}
function parse(c) {
    if(!owned(c))return null;
    if(!c.body.endsWith(" -->"))throw Error("Malformed trusted benchmark ledger comment");
    return row(JSON.parse(c.body.slice(MARK.length,-4)));
}
function allow(history,entry,dailyPairs) {
    row(entry);
    const same=history.filter(r=>r.pr===entry.pr);
    if(history.some(r=>r.run===entry.run))throw Error("This run already reserved its quota; dispatch a new approved request to retry");
    if(!entry.extra&&same.some(r=>!r.extra))throw Error("Automatic PR budget exhausted across all revisions");
    if(entry.extra&&same.filter(r=>r.extra&&r.head===entry.head).length>=2)throw Error("Extra budget exhausted for this candidate");
    if(history.filter(r=>r.day===entry.day).reduce((n,r)=>n+r.pairs,0)+entry.pairs>dailyPairs)
        throw Error("Repository daily benchmark budget exhausted");
}
function verdict(trials,limits) {
    if(!Array.isArray(trials)||trials.length<4||trials.length%2||trials.some((t,i)=>t.trial!==i+1)||
        trials.some(t=>!Array.isArray(t.samples)||t.samples.length!==2||!["base","head"].every(side=>t.samples.filter(x=>x.side===side).length===1)))
        return {state:"inconclusive",metrics:[]};
    const metrics=Object.entries(limits).map(([name,limit])=>{
        const ratios=trials.map(t=>{
            const a=t.samples.find(s=>s.side==="base").metrics?.[name],b=t.samples.find(s=>s.side==="head").metrics?.[name];
            return typeof a==="number"&&typeof b==="number"&&a>0&&b>0?b/a:NaN;
        });
        const state=ratios.some(x=>!Number.isFinite(x)||x<=0)?"inconclusive":
            ratios.every(x=>x>limit)?"regression":ratios.every(x=>x<=limit)?"pass":"inconclusive";
        return {name,limit,ratios,state};
    });
    return {state:!metrics.length||metrics.some(m=>m.state==="inconclusive")&&!metrics.some(m=>m.state==="regression")?
        "inconclusive":metrics.some(m=>m.state==="regression")?"regression":"pass",metrics};
}
function gh(method,endpoint,body=null,all=false) {
    const args=["api","--method",method,endpoint,...(all?["--paginate","--slurp"]:[]),...(body?["--input","-"]:[])];
    const out=execFileSync("gh",args,{encoding:"utf8",input:body?JSON.stringify(body):undefined,timeout:60000,maxBuffer:16*1024*1024}).trim();
    return out?JSON.parse(out):null;
}
function reserve(p,env,api=gh,now=new Date()) {
    const repo=env.GITHUB_REPOSITORY,actor=env.GITHUB_ACTOR,extra=env.BENCHMARK_EXTRA==="true", b=env.BENCHMARK_BASE;
    if(!REPO.test(repo||"")||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/"+env.CI_DEFAULT_BRANCH||
        env.GITHUB_SHA!==b)throw Error("Expected a trusted default-branch benchmark dispatch");
    const root="repos/"+repo;
    if(extra&&(env.BENCHMARK_CI_RUN||!actor||!(/^[a-z0-9-]+$/i.test(actor))||
        !permission(api("GET",root+"/collaborators/"+actor+"/permission"))))throw Error("Extra pairs require a maintainer dispatch for the exact candidate");
    const entry=row({pr:env.BENCHMARK_PR,base:b,head:env.BENCHMARK_HEAD,run:env.GITHUB_RUN_ID,day:now.toISOString().slice(0,10),pairs:4,extra});
    const issue=api("GET",root+"/issues/"+p.ledgerIssue);
    if(issue?.pull_request||issue?.state!=="open"||!issue?.body?.startsWith(ISSUE))throw Error("Expected the configured dedicated budget ledger issue");
    const endpoint=root+"/issues/"+p.ledgerIssue+"/comments";
    const history=api("GET",endpoint+"?per_page=100",null,true).flat().map(parse).filter(Boolean);
    allow(history,entry,p.dailyPairs);
    const c=api("POST",endpoint,{body:MARK+JSON.stringify(entry)+" -->"});
    if(!owned(c)||JSON.stringify(parse(c))!==JSON.stringify(entry))throw Error("GitHub did not verify the benchmark reservation");
    return entry;
}
function main(env=process.env){
    if(!fs.existsSync(FILE)){
        if(env.BENCHMARK_CI_RUN||env.BENCHMARK_EXTRA==="true")throw Error("Benchmark policy missing; budgeted comparison remains disabled");
        return;
    }
    const p=config(JSON.parse(fs.readFileSync(FILE,"utf8")));
    if(process.argv[2]==="status"){
        const id=env.GITHUB_RUN_ID, repo=env.GITHUB_REPOSITORY,sha=env.BENCHMARK_HEAD;
        if(!REPO.test(repo||"")||!ID.test(id||"")||!SHA.test(sha||""))throw Error("Invalid PR benchmark status context");
        const path="build/pr-benchmark/result.json";
        const output=fs.existsSync(path)?JSON.parse(fs.readFileSync(path,"utf8")):null;
        const status=output?.head===sha&&output.run===id?output.verdict?.state:null;
        gh("POST","repos/"+repo+"/statuses/"+sha,{
            state:status==="pass"?"success":"failure", context:"Paired Benchmark",
            target_url:"https://github.com/"+repo+"/actions/runs/"+id,
            description:{"pass":"Paired comparison passed","regression":"Regression detected","inconclusive":"Inconclusive; request extra paired trials"}[status]||"No verified measurement",
        });
        return;
    }
    if(process.argv[2]!=="reserve")throw Error("Expected reserve or status");
    const entry=reserve(p,env);
    fs.mkdirSync("build/pr-benchmark",{recursive:true});
    fs.writeFileSync("build/pr-benchmark/reservation.json",JSON.stringify(entry)+"\n",{flag:"wx"});
}
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={FILE,MARK,ISSUE,config,parse,allow,verdict,reserve};
