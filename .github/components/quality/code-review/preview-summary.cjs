"use strict";
const fs = require("node:fs");
const {join} = require("node:path");
const {tmpdir} = require("node:os");
const {execFileSync} = require("node:child_process");
const {render,api,deployed,owned} = require("./summary.cjs");

const Badge = require("../reporting/badges.cjs");
const id = /^[1-9][0-9]{0,19}$/;
const sha = /^[a-f0-9]{40}$/;
const repo = /^[\w.-]+\/[\w.-]+$/;

function matching(run, pull) {
    return run?.path === ".github/workflows/ci.yml" && run.event === "pull_request" &&
        run.head_sha === pull.head.sha && run.head_repository?.id === pull.head.repo.id &&
        run.head_branch === pull.head.ref && !run.display_title?.endsWith(" · closed") &&
        (run.pull_requests?.length ? run.pull_requests.some(p => p.number === pull.number) :
            run.display_title?.startsWith("PR #" + pull.number + " · "));
}

async function preview({repository,pr,ciRun,benchmarkRun,theme}, request=api, download=readReceipt, benchmark) {
    if (!repo.test(repository||"")||!id.test(pr||"")||ciRun&&!id.test(ciRun)||benchmarkRun&&!id.test(benchmarkRun))
        throw Error("Expected a repository, a PR number, and optional numeric run IDs.");
    const root="/repos/"+repository;
    const read=(path,paginate=false)=>request("GET",root+path,undefined,paginate);
    const pull=await read("/pulls/"+pr);
    if (pull?.state!=="open"||pull.base?.repo?.full_name!==repository||!pull.head?.repo||
        !sha.test(pull.head.sha)||!sha.test(pull.base.sha)) throw Error("Expected a current open pull request.");
    const head=pull.head.sha,base=pull.base.sha;
    const run=ciRun ? await read("/actions/runs/"+ciRun) :
        (await read("/actions/workflows/ci.yml/runs?per_page=25&event=pull_request&head_sha="+head))
            .workflow_runs.find(r=>matching(r,pull));
    if (ciRun&&!matching(run,pull)) throw Error("The selected CI run does not belong to this PR head.");
    const runId=run?String(run.id):"";
    const status=run?.status!=="completed"?"pending":run.conclusion==="success"?"success":"failure";
    const jobs=run ? (await read("/actions/runs/"+runId+"/jobs?per_page=100",true)).flatMap(p=>p.jobs||[]):[];
    const artifacts=run ? (await read("/actions/runs/"+runId+"/artifacts?per_page=100",true))
        .flatMap(p=>p.artifacts||[]):[];
    const comments=await read("/issues/"+pr+"/comments?per_page=100",true);
    const prior=comments.find(c=>owned(c,repository.split("/")[0].toLowerCase())||owned(c));
    const style=theme||await Badge.load(repository);
    let body=render({repository,pr,sha:head,status,run:runId,preview:deployed(prior?.body,repository,head),
        jobs,artifacts,theme:style,failedJobs:jobs.filter(j=>j.conclusion==="failure").map(j=>j.name)});
    if (!benchmark && (benchmarkRun || prior)) {
        benchmark = require(require("node:path").resolve("build/benchmark-template/.github/components/quality/benchmark/feedback.cjs"));
    }
    if (benchmark) body = benchmark.restore(body,prior?.body,head,base);
    if (benchmarkRun) {
        const info=await read("/actions/runs/"+benchmarkRun);
        if (info?.status!=="completed"||!["workflow_run","workflow_dispatch"].includes(info.event)||
            ![".github/workflows/review.yml",".github/workflows/manual.yml"].includes(info.path))
            throw Error("Choose a completed PR Follow-up or Manual benchmark run.");
        const files=(await read("/actions/runs/"+benchmarkRun+"/artifacts?per_page=100",true)).flatMap(p=>p.artifacts||[]);
        const artifact=files.find(a=>!a.expired&&a.name==="pr-benchmark-"+pr+"-"+benchmarkRun+"-"+info.run_attempt);
        if (!artifact||!id.test(String(artifact.id))) throw Error("The selected run has no paired comparison artifact.");
        const receipt=download(repository,benchmarkRun,artifact.name);
        if (receipt?.version!==1||receipt.repository!==repository||receipt.pr!==pr||receipt.head!==head||
            receipt.run!==benchmarkRun||receipt.attempt!==String(info.run_attempt)||!sha.test(receipt.base)) throw Error("Comparison does not belong to this PR head.");
        body=benchmark.decorate(body,{repository,head,base:receipt.base,run:benchmarkRun,
            receipt,theme:style,historical:receipt.base!==base,artifact:artifact.id});
    }
    const latest=await read("/pulls/"+pr);
    if(latest?.state!=="open"||latest.head?.sha!==head||latest.base?.sha!==base)
        throw Error("PR changed during preview; run it again.");
    return body;
}

function readReceipt(repository, run, artifact) {
    const dir=fs.mkdtempSync(join(tmpdir(),"paired-summary-"));
    try {
        execFileSync("gh",["run","download",run,"-R",repository,"--name",artifact,"--dir",dir],{timeout:30000});
        const file=join(dir,"result.json");
        const stats=fs.lstatSync(file);
        if(!stats.isFile()||stats.size>65536)throw Error("Invalid paired comparison file.");
        return JSON.parse(fs.readFileSync(file,"utf8"));
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}

if (require.main===module) {
    const env=process.env;
    preview({repository:env.GITHUB_REPOSITORY,pr:env.SUMMARY_PR,ciRun:env.SUMMARY_CI_RUN,
        benchmarkRun:env.SUMMARY_BENCHMARK_RUN}).then(body=>{
        fs.mkdirSync("build/pr-summary",{recursive:true});
        fs.writeFileSync("build/pr-summary/summary.md",body+"\n");
        fs.appendFileSync(env.GITHUB_STEP_SUMMARY,body+"\n");
    }).catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports = {matching,preview};
