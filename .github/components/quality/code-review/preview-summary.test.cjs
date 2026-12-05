"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {preview}=require("./preview-summary.cjs");
const theme=require("../../../../tests/ci/fixtures/badge-theme.json");
const repository="owner/repo",head="a".repeat(40),base="b".repeat(40);
const pull={number:25,state:"open",head:{sha:head,ref:"test",repo:{id:1}},
    base:{sha:base,repo:{full_name:repository}}};
const ci={id:200,path:".github/workflows/ci.yml",event:"pull_request",head_sha:head,head_repository:{id:1},
    head_branch:"test",display_title:"PR #25 · opened",status:"completed",conclusion:"success"};
const receipt={version:1,attempt:"1",repository,pr:"25",base:"c".repeat(40),head,run:"321",engine:"0.749",trials:[{},{},{},{}],
    verdict:{state:"regression"},metrics:[{metric:"example.seconds",ratio:14,baseFirst:14,headFirst:15}]};
function fixture(run=ci) {
    return async (method,path) => {
        assert.equal(method,"GET");
        if(path.endsWith("/pulls/25"))return pull;
        if(path.endsWith("/runs/200"))return run;
        if(path.includes("/workflows/ci.yml/runs?"))return {workflow_runs:[run]};
        if(path.includes("/runs/200/jobs?"))return [{jobs:[{name:"Code Warnings",conclusion:"success"}]}];
        if(path.includes("/runs/200/artifacts?")||path.includes("/comments?"))return [];
        if(path.endsWith("/runs/321"))return {status:"completed",event:"workflow_run",path:".github/workflows/review.yml",run_attempt:1};
        if(path.includes("/runs/321/artifacts?"))return [{artifacts:[{id:300,name:"pr-benchmark-25-321-1",expired:false}]}];
        throw Error(path);
    };
}
test("reads another PR, omits absent sections, and verifies the selected CI run",async()=>{
    const args={repository,pr:"25",theme};
    const result=await preview(args,fixture());
    assert.match(result,/^### Summary$/m);
    assert.match(result,/Code Warnings/);
    assert.doesNotMatch(result,/Benchmark Results|Documentation preview/);
    await assert.rejects(preview({...args,ciRun:"200"},fixture({...ci,head_sha:base})),/does not belong/);
});
test("requires the exact PR head for a benchmark and clearly marks a historical base",async()=>{
    const args={repository,pr:"25",benchmarkRun:"321",theme};
    const calls=[];
    const benchmark={restore:body=>body,decorate:(body,context)=>{calls.push(context);return body;}};
    await preview(args,fixture(),()=>receipt,benchmark);
    assert.equal(calls.length,1);
    assert.equal(calls[0].historical,true);
    assert.equal(calls[0].artifact,300);
    await assert.rejects(preview(args,fixture(),()=>({...receipt,head:base}),benchmark),/does not belong/);
    await assert.rejects(preview(args,fixture(),()=>({...receipt,attempt:"2"}),benchmark),/does not belong/);
});
