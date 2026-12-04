"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const B=require("../../.github/components/quality/benchmark/auto.cjs");
const c={repo:"owner/repo",branch:"source",base:"a".repeat(40),head:"b".repeat(40),pr:"42",ci:"100"};
const memberTeam=()=>new Set([7]);
const maintainer={type:"User",login:"maintainer",id:7};
const approved={id:1,state:"APPROVED",user:maintainer,commit_id:c.head,submitted_at:"2026-12-04T00:00:00Z"};
const pull={number:42,user:{id:8},state:"open",draft:false,base:{ref:"source",repo:{full_name:c.repo},sha:c.base},
    head:{ref:"feature",repo:{full_name:c.repo},sha:c.head}};
const run={id:100,path:".github/workflows/ci.yml",event:"pull_request",status:"completed",conclusion:"success",head_sha:c.head,
    head_branch:"feature",head_repository:{full_name:c.repo},pull_requests:[],display_title:"PR #42 · synchronize",run_attempt:2};
const jobs=["CI Required","Code Warnings"].map(name=>({name,status:"completed",conclusion:"success"}));
function fake(values={}) {
    const writes=[];
    const api=(method,path,body)=>{
        if(method==="POST"){writes.push({path,body});return null;}
        if(path.endsWith("/attempts/2/jobs?per_page=100"))return [{jobs:values.jobs||jobs}];
        if(path.endsWith("/actions/runs/100"))return values.run||run;
        if(path.endsWith("/pulls/42"))return values.pull||pull;
        if(path.includes("/workflows/ci.yml/runs?"))return {workflow_runs:values.ciRuns||[values.run||run]};
        if(path.endsWith("/reviews?per_page=100"))return [values.reviews||[]];
        if(path.endsWith("/collaborators/maintainer/permission"))
            return {permission:values.permission||"maintain",user:{id:7}};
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


test("the Manual repair caller can load review.yml while automatic dispatch stays on trusted CI follow-up",()=>{
    const fs=require("node:fs");
    const manual=fs.readFileSync(".github/workflows/manual.yml","utf8");
    const review=fs.readFileSync(".github/workflows/review.yml","utf8");
    const repair=manual.split("\n  repair:\n")[1].split("\n  benchmark:\n")[0];
    const queue=review.split("\n  queue-benchmark:\n")[1].split("\n  preview:\n")[0];
    assert.match(repair,/uses: .\/\.github\/workflows\/review\.yml/);
    assert.match(repair,/actions: write/);
    assert.match(queue,/github\.event_name == 'workflow_run'/);
    assert.match(queue,/pull_request_review.*benchmark-review-signal\.yml/);
    assert.match(queue,/secrets\.PR_BENCHMARK_TEAM_TOKEN/);
    assert.doesNotMatch(queue,/pull_request_target|secrets\.ROBLOX_API_KEY/);
    const signal=fs.readFileSync(".github/workflows/benchmark-review-signal.yml","utf8");
    assert.match(signal,/pull_request_review:/);
    assert.match(signal,/permissions: \{\}/);
    assert.doesNotMatch(signal,/checkout|secrets\./);
    assert.match(queue,/ref: \$\{\{ github\.sha \}\}/);
    assert.match(queue,/actions: write/);
});

test("reviewed mode queues from normal exact-head approval without a second environment review",()=>{
    const f=fake({reviews:[approved],environments:[]});
    assert.match(B.dispatch(c,f.api,"source/Example.luau","confirm_external","reviewed-pr",memberTeam),/exact PR head was approved/);
    assert.equal(f.writes.length,1);
    assert.equal(f.writes[0].body.inputs.revision,c.head);
    assert.equal(f.writes[0].body.inputs.benchmark_base,c.base);
});

test("stale, dismissed, changed, author, bot and non-team reviews cannot authorize engine execution",()=>{
    for(const values of [
        {reviews:[]},
        {reviews:[{...approved,commit_id:"d".repeat(40)}]},
        {reviews:[approved,{...approved,id:2,state:"DISMISSED"}]},
        {reviews:[approved,{...approved,id:2,state:"CHANGES_REQUESTED"}]},
        {reviews:[{...approved,user:{...maintainer,id:pull.user.id}}]},
        {reviews:[{...approved,user:{...maintainer,type:"Bot"}}]},
        {reviews:[{...approved,user:{...maintainer,id:9}}]},
        {reviews:[approved],jobs:[jobs[0]]},
    ]){
        const f=fake(values);
        B.dispatch(c,f.api,"source/Example.luau","confirm_external","reviewed-pr",memberTeam);
        assert.equal(f.writes.length,0);
    }
});

test("the trusted review follow-up handles approval arriving after CI, but does not retry a spent pair",()=>{
    const f=fake({reviews:[approved],environments:[]});
    assert.match(B.afterReview(c,f.api,"source/Example.luau","confirm_external",memberTeam),/exact PR head/);
    assert.equal(f.writes.length,1);
    const spent=fake({reviews:[approved],runs:[{head_sha:c.base,display_title:B.title(c.pr,c.head),conclusion:"failure"}]});
    B.afterReview(c,spent.api,"source/Example.luau","confirm_external",memberTeam);
    assert.equal(spent.writes.length,0);
});

test("only a current team member opening or pushing their own exact head can use the author lane",()=>{
    const own={...pull,user:maintainer};
    const signedEvent={...run,actor:maintainer};
    const good=fake({pull:own,run:signedEvent});
    B.dispatch(c,good.api,"source/Example.luau","confirm_external","reviewed-pr",memberTeam);
    assert.equal(good.writes.length,1);
    for(const values of [
        {pull:own,run:{...run,actor:{...maintainer,id:8},triggering_actor:maintainer}},
        {pull,run:signedEvent},
        {pull:{...own,user:{...maintainer,id:9}},run:{...signedEvent,actor:{...maintainer,id:9}}},
        {pull:own,run:{...run,actor:{...maintainer,type:"Bot"}}},
    ]){
        const f=fake(values);
        B.dispatch(c,f.api,"source/Example.luau","confirm_external","reviewed-pr",memberTeam);
        assert.equal(f.writes.length,0);
    }
});

test("team authority reads exact direct user membership, not inherited members, bots, or changed slugs",()=>{
    const f=(method,path,body,all)=>{
        assert.equal(method,"GET"); assert.equal(path,"orgs/owner/teams/review/members?per_page=100"); assert.equal(all,true);
        return [[{...maintainer,role:"member",inherited:false},{...maintainer,id:8,role:"maintainer",inherited:true}],
            [{...maintainer,id:9,type:"Bot",role:"member",inherited:false},{...maintainer,id:10,role:"member"}]];
    };
    assert.deepEqual([...B.teamMembers(c.repo,"review",f)],[7]);
    assert.throws(()=>B.teamMembers(c.repo,"../review",f),/valid accepted-source/);
    assert.throws(()=>B.teamMembers(c.repo,"review",()=>({error:"unavailable"})),/Invalid benchmark/);
});

test("manual runs require current team membership of both the original and rerun actor",()=>{
    const manual={event:"workflow_dispatch",path:".github/workflows/manual.yml",head_sha:c.base,
        head_branch:c.branch,head_repository:{full_name:c.repo},actor:maintainer,run_attempt:1};
    assert.equal(B.manualApproval(manual,c,memberTeam()),true);
    assert.equal(B.manualApproval({...manual,run_attempt:2,triggering_actor:{...maintainer,id:8}},c,memberTeam()),false);
    assert.equal(B.manualApproval({...manual,run_attempt:2,triggering_actor:maintainer},c,memberTeam()),true);
    assert.equal(B.manualApproval({...manual,run_attempt:2},c,memberTeam()),false);
    assert.equal(B.manualApproval({...manual,head_sha:c.head},c,memberTeam()),false);
    assert.equal(B.manualApproval(manual,c,new Set()),false);
});

test("team revocation between intake and dispatch fails closed",()=>{
    const f=fake({reviews:[approved]});
    let reads=0;
    B.dispatch(c,f.api,"source/Example.luau","confirm_external","reviewed-pr",()=>++reads===1?memberTeam():new Set());
    assert.equal(reads,2);
    assert.equal(f.writes.length,0);
});
