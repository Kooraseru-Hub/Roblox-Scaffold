"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {setTimeout: wait} = require("node:timers/promises");
const {svg, imagePath, imageAddress} = require("./chart.cjs");
const id = /^[1-9][0-9]{0,19}$/;
const sha = /^[a-f0-9]{40}$/;
const repo = /^[\w.-]+\/[\w.-]+$/;

async function publish(context, receipt, deps) {
    if (!repo.test(context.repository||"") || ![context.repositoryId,context.pr,context.run,context.attempt].every(v=>id.test(v||""))
        || ![context.base,context.head].every(v=>sha.test(v||"")) || receipt?.version!==1 ||
        !["repository","pr","base","head","run"].every(key=>receipt[key]===context[key]))
        throw Error("Invalid benchmark chart receipt");
    const image=svg(receipt);
    if(!image)throw Error("No benchmark samples to publish");
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"scaffold-chart-"));
    try {
        const relative=imagePath(context);
        const file=path.join(dir,relative);
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(path.join(dir,"index.html"),"<!doctype html><title>Paired Roblox benchmark</title>\n");
        fs.writeFileSync(file,image);
        const url=(await deps.deploy("r"+context.repositoryId+"-bench-pr-"+context.pr,dir))+relative;
        if(!imageAddress(url,context))throw Error("Unexpected benchmark chart address");
        for(let attempt=0;attempt<5;attempt++){
            const response=await deps.request(url,{redirect:"error",signal:AbortSignal.timeout(5000)}).catch(()=>null);
            if(response?.ok&&response.headers.get("content-type")?.startsWith("image/svg+xml")&&
                await response.text()===image)return url;
            if(attempt<4)await deps.wait(2500);
        }
        throw Error("Published benchmark SVG was not verified");
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}

async function main(env=process.env) {
    if(env.GITHUB_ACTIONS!=="true"||env.GITHUB_EVENT_NAME!=="workflow_run"||
        env.GITHUB_REF!=="refs/heads/"+env.CI_DEFAULT_BRANCH||env.GITHUB_SHA!==env.BENCHMARK_BASE)
        throw Error("Expected an accepted-source benchmark workflow");
    const context={repository:env.GITHUB_REPOSITORY,repositoryId:env.GITHUB_REPOSITORY_ID,pr:env.BENCHMARK_PR,
        base:env.BENCHMARK_BASE,head:env.BENCHMARK_HEAD,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT};
    const receipt=JSON.parse(fs.readFileSync("build/pr-benchmark/result.json","utf8"));
    const shared=path.resolve("build/ci-packages/packages/documentation");
    const {settings}=require(path.join(shared,"config.cjs"));
    const {cloudflareDeploy}=require(path.join(shared,"publish.cjs"));
    const config=settings("config/benchmark-previews.toml",env);
    if(!config.enabled||!config.shared)throw Error("Expected the existing shared Pages project");
    const url=await publish(context,receipt,{request:fetch,wait,deploy:(alias,dir)=>cloudflareDeploy(config,
        {alias,sha:context.head,remove:false},{...env,GITHUB_OUTPUT:"",PREVIEW_DIRECTORY:dir})});
    fs.appendFileSync(env.GITHUB_OUTPUT,"image="+url+"\n");
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={publish};
