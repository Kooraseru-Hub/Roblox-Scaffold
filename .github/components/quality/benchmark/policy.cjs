"use strict";
const fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const FILE="config/pr-benchmark-policy.json";
const ID=/^[1-9][0-9]{0,19}$/;
const SHA=/^[a-f0-9]{40}$/;
const REPO=/^[\w.-]+\/[\w.-]+$/;
const METRIC=/^[a-z][a-z0-9_.-]{0,39}$/;
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===[...ks].sort().join(",");
function config(x){
    if(!exact(x,["version","trust","thresholds"])||x.version!==1||x.trust!=="repository-role"||
        !x.thresholds||typeof x.thresholds!=="object"||Array.isArray(x.thresholds)||
        !Object.keys(x.thresholds).length||Object.keys(x.thresholds).length>24||
        Object.entries(x.thresholds).some(([k,v])=>!METRIC.test(k)||typeof v!=="number"||!Number.isFinite(v)||v<=1||v>4))
        throw Error("Invalid role-gated PR benchmark policy");
    return x;
}
const local=()=>fs.existsSync(FILE)?config(JSON.parse(fs.readFileSync(FILE,"utf8"))):null;
const mode=()=>local()?.trust==="repository-role"?"repository-role":"sandbox";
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
function postStatus(endpoint,body) {
    execFileSync("gh",["api","--method","POST",endpoint,"--input","-"],
        {encoding:"utf8",input:JSON.stringify(body),timeout:60000,maxBuffer:1024*1024});
}
function acceptedBenchmarkEvent(env) {
    return env.GITHUB_EVENT_NAME==="workflow_dispatch" ||
        (env.GITHUB_EVENT_NAME==="workflow_run" && ID.test(env.BENCHMARK_CI_RUN||""));
}
function main(env=process.env){
    if(process.argv[2]!=="status")throw Error("Expected benchmark status");
    const id=env.GITHUB_RUN_ID, repo=env.GITHUB_REPOSITORY,sha=env.BENCHMARK_HEAD;
    if(!REPO.test(repo||"")||!ID.test(id||"")||!SHA.test(sha||""))throw Error("Invalid PR benchmark status context");
    const path="build/pr-benchmark/result.json";
    const output=fs.existsSync(path)?JSON.parse(fs.readFileSync(path,"utf8")):null;
    const status=output?.head===sha&&output.run===id?output.verdict?.state:null;
    postStatus("repos/"+repo+"/statuses/"+sha,{
        state:status==="pass"?"success":"failure", context:"Paired Benchmark",
        target_url:"https://github.com/"+repo+"/actions/runs/"+id,
        description:{"pass":"Paired comparison passed","regression":"Regression detected","inconclusive":"Inconclusive paired comparison"}[status]||"No verified measurement",
    });
}
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={FILE,config,local,mode,verdict,acceptedBenchmarkEvent};
