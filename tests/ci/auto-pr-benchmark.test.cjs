"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const B=require("../../.github/components/quality/benchmark/auto.cjs");
const c={repo:"owner/repo",branch:"source",base:"a".repeat(40),head:"b".repeat(40),pr:"42",ci:"100"};
const pull={number:42,state:"open",draft:false,base:{ref:"source",repo:{full_name:c.repo},sha:c.base},
    head:{ref:"feature",repo:{full_name:c.repo},sha:c.head}};
const run={path:".github/workflows/ci.yml",event:"pull_request",status:"completed",conclusion:"success",head_sha:c.head,
    head_branch:"feature",head_repository:{full_name:c.repo},pull_requests:[],display_title:"PR #42 · synchronize",run_attempt:2};
const jobs=["CI Required","Code Warnings"].map(name=>({name,status:"completed",conclusion:"success"}));
function fake(values={}) {
    const writes=[];
    const api=(method,path,body)=>{
        if(method==="POST"){writes.push({path,body});return null;}
        if(path.endsWith("/attempts/2/jobs?per_page=100"))return [{jobs:values.jobs||jobs}];
        if(path.endsWith("/actions/runs/100"))return values.run||run;
        if(path.endsWith("/pulls/42"))return values.pull||pull;
        if(path.endsWith("/files?per_page=100"))return [values.files||[{filename:"source/Example.luau"}]];
        if(path.includes("/manual.yml/runs?"))return {workflow_runs:values.runs||[]};
        if(path.endsWith("/environments?per_page=100"))return [{environments:values.environments||[
            {name:"roblox-pr-benchmark",protection_rules:[{type:"required_reviewers",reviewers:[{type:"User"}]}]},
        ]}];
        if(path.endsWith("/git/ref/heads/source"))return {object:{sha:values.base||c.base}};
        throw Error(path);
    };
    return {api,writes};
}
test("queues one exact same-repository pair through trusted Manual after green CI",()=>{
    const f=fake();
    assert.match(B.dispatch(c,f.api,"source/Example.luau"),/Queued paired/);
    assert.deepEqual(f.writes,[{path:"repos/owner/repo/actions/workflows/manual.yml/dispatches",
        body:{ref:"source",inputs:{target:"pr-benchmark",pr:"42",revision:c.head,benchmark_base:c.base,ci_run:"100",confirm_external:"true"}}}]);
    const registry=fake();
    B.dispatch(c,registry.api,"source/Example.luau","confirm_benchmark");
    assert.equal(registry.writes[0].body.inputs.confirm_benchmark,"true");
});
test("rejects forks, draft or stale PRs, and unsuccessful or unrelated validation",()=>{
    for(const overrides of [
        {pull:{...pull,draft:true}},
        {pull:{...pull,head:{...pull.head,repo:{full_name:"someone/fork"}}}},
        {pull:{...pull,base:{...pull.base,sha:"c".repeat(40)}}},
        {run:{...run,path:".github/workflows/manual.yml"}},
        {run:{...run,display_title:"PR #43 · synchronize"}},
        {run:{...run,conclusion:"failure"}},
        {jobs:[jobs[0]]},{jobs:[...jobs,{...jobs[0]}]},
    ]){
        const f=fake(overrides);
        assert.match(B.dispatch(c,f.api,"source/Example.luau"),/No current eligible/);
        assert.equal(f.writes.length,0);
    }
});
test("ignores unrelated files, pending duplicates, and moved base",()=>{
    const duplicate={head_sha:c.base,display_title:B.title(c.pr,c.head),conclusion:null};
    for(const overrides of [{files:[{filename:"README.md"}]},{runs:[duplicate]},{environments:[]},{base:"d".repeat(40)}]){
        const f=fake(overrides);
        B.dispatch(c,f.api,"source/Example.luau");
        assert.equal(f.writes.length,0);
    }
    assert.equal(B.relevant([{previous_filename:"source/Example.luau"}],"source/Example.luau"),true);
    assert.equal(B.relevant([{filename:"source/Networker-other/init.luau"}],"source/Networker"),false);
});
test("automation cannot substitute a green CI result for human Roblox environment review",()=>{
    assert.equal(B.approval([]),false);
    const entry={state:"approved",user:{type:"User"},environments:[{name:"roblox-pr-benchmark"}]};
    assert.equal(B.approval([entry]),true);
    assert.equal(B.approval([{...entry,user:{type:"Bot"}}]),false);
    assert.equal(B.approval([{...entry,environments:[{name:"ci-publication"}]}]),false);
    assert.equal(B.approval([{...entry,state:"rejected"}]),false);
});


test("the Manual repair caller can load review.yml while automatic dispatch stays workflow_run-only",()=>{
    const fs=require("node:fs");
    const manual=fs.readFileSync(".github/workflows/manual.yml","utf8");
    const review=fs.readFileSync(".github/workflows/review.yml","utf8");
    const repair=manual.split("\n  repair:\n")[1].split("\n  benchmark:\n")[0];
    const queue=review.split("\n  queue-benchmark:\n")[1].split("\n  preview:\n")[0];
    assert.match(repair,/uses: .\/\.github\/workflows\/review\.yml/);
    assert.match(repair,/actions: write/);
    assert.match(queue,/if: github\.event_name == 'workflow_run'/);
    assert.match(queue,/actions: write/);
});
