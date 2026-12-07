"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const B=require("../../.github/components/quality/benchmark/auto.cjs");
const c={repo:"owner/repo",branch:"source",base:"a".repeat(40),head:"b".repeat(40),pr:"42",ci:"100"};
const maintainer={type:"User",login:"maintainer",id:7};
const approved={id:1,state:"APPROVED",user:maintainer,commit_id:c.head,submitted_at:"2026-12-04T00:00:00Z"};
const pull={number:42,changed_files:1,user:{id:8},state:"open",draft:false,base:{ref:"source",repo:{full_name:c.repo},sha:c.base},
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
            return {role_name:values.roleName||"triage",permission:"read",user:{id:7}};
        if(path.endsWith("/files?per_page=100"))return [values.files||[{filename:"source/Example.luau"}]];
        if(path.includes("/manual.yml/runs?"))return {workflow_runs:values.runs||[]};
        if(path.endsWith("/environments/roblox-test"))
            return {name:"roblox-test",deployment_branch_policy:{custom_branch_policies:true}};
        if(path.endsWith("/roblox-test/deployment-branch-policies?per_page=100"))
            return [{branch_policies:values.branches||[{type:"branch",name:"source"}]}];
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
        {base:"c".repeat(40)},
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


test("Scaffold automatic and manual entry points use the same keyless benchmark check",()=>{
    const fs=require("node:fs");
    const manual=fs.readFileSync(".github/workflows/manual.yml","utf8");
    const review=fs.readFileSync(".github/workflows/review.yml","utf8");
    const gate=fs.readFileSync(".github/workflows/benchmark-access.yml","utf8");
    for (const workflow of [manual, review]) {
        const access=workflow.split("\n  benchmark-access:\n")[1].split(/\n  [a-z][a-z-]*:/)[0];
        assert.match(access,/uses: \.\/\.github\/workflows\/benchmark-access\.yml/);
        assert.doesNotMatch(access,/actions: write|secrets|environment/);
    }
    assert.match(review,/needs\.resolve\.outputs\.run/);
    assert.doesNotMatch(review,/queue-benchmark|Benchmark Review Signal/);
    assert.match(gate,/GH_TOKEN: \$\{\{ github\.token \}\}/);
    assert.doesNotMatch(gate,/secrets:|environment:/);
});

test("reviewed mode queues from normal exact-head approval without a second environment review",()=>{
    const f=fake({reviews:[approved],environments:[]});
    assert.match(B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role"),/exact PR head was approved/);
    assert.equal(f.writes.length,1);
    assert.equal(f.writes[0].body.inputs.revision,c.head);
    assert.equal(f.writes[0].body.inputs.benchmark_base,c.base);
});

test("stale, dismissed, changed, author, bot and below-Triage reviews cannot authorize engine execution",()=>{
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
        B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role");
        assert.equal(f.writes.length,0);
    }
});

test("the trusted review follow-up handles approval arriving after CI, but does not retry a spent pair",()=>{
    const f=fake({reviews:[approved],environments:[]});
    assert.match(B.afterReview(c,f.api,"source/Example.luau","confirm_external"),/exact PR head/);
    assert.equal(f.writes.length,1);
    const spent=fake({reviews:[approved],runs:[{head_sha:c.base,display_title:B.title(c.pr,c.head),conclusion:"failure"}]});
    B.afterReview(c,spent.api,"source/Example.luau","confirm_external");
    assert.equal(spent.writes.length,0);
});

test("only a Triage-or-higher author opening or pushing their own exact head can use the author lane",()=>{
    const own={...pull,user:maintainer};
    const signedEvent={...run,actor:maintainer};
    const good=fake({pull:own,run:signedEvent});
    B.dispatch(c,good.api,"source/Example.luau","confirm_external","repository-role");
    assert.equal(good.writes.length,1);
    for(const values of [
        {pull:own,run:{...run,actor:{...maintainer,id:8},triggering_actor:maintainer}},
        {pull,run:signedEvent},
        {pull:{...own,user:{...maintainer,id:9}},run:{...signedEvent,actor:{...maintainer,id:9}}},
        {pull:own,run:{...run,actor:{...maintainer,type:"Bot"}}},
    ]){
        const f=fake(values);
        B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role");
        assert.equal(f.writes.length,0);
    }
});

test("effective role_name, not the lossy legacy permission or team, controls admission",()=>{
    for(const [role,triage,write] of [
        ["read",false,false],["triage",true,false],["write",true,true],
        ["maintain",true,true],["admin",true,true],["custom",false,false],["none",false,false],
    ]){
        const f=fake({roleName:role}), allowed=B.roleLookup(c.repo,f.api);
        assert.equal(allowed(maintainer,"triage"),triage,role);
        assert.equal(allowed(maintainer,"write"),write,role);
    }
    assert.equal(B.roleLookup(c.repo,()=>{throw Error("no access");})(maintainer,"triage"),false);
    assert.equal(B.roleLookup(c.repo,()=>({role_name:"admin",user:{id:8}}))(maintainer,"triage"),false);
});

test("manual runs require Write of both original and rerun actor",()=>{
    const manual={event:"workflow_dispatch",path:".github/workflows/manual.yml",head_sha:c.base,
        head_branch:c.branch,head_repository:{full_name:c.repo},actor:maintainer,run_attempt:1};
    const write=B.roleLookup(c.repo,fake({roleName:"write"}).api),triage=B.roleLookup(c.repo,fake().api);
    assert.equal(B.manualApproval(manual,c,triage),false);
    assert.equal(B.manualApproval(manual,c,write),true);
    assert.equal(B.manualApproval({...manual,run_attempt:2,triggering_actor:{...maintainer,id:8}},c,write),false);
    assert.equal(B.manualApproval({...manual,run_attempt:2,triggering_actor:maintainer},c,write),true);
    assert.equal(B.manualApproval({...manual,run_attempt:2},c,write),false);
    assert.equal(B.manualApproval({...manual,head_sha:c.head},c,write),false);
});

test("changing Actions inputs or omitting part of the inventory blocks Roblox dispatch",()=>{
    for(const values of [
        {pull:{...pull,changed_files:2},files:[{filename:"source/Example.luau"},{filename:".github/workflows/ci.yml"}]},
        {pull:{...pull,changed_files:2},files:[{filename:"source/Example.luau"},{filename:"docs/notes.txt",status:"renamed",previous_filename:"dependencies/dependencies.lock"}]},
        {pull:{...pull,changed_files:2},files:[{filename:"source/Example.luau"}]},
    ]){
        const f=fake({...values,reviews:[approved]});
        assert.match(B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role"),/^Blocked:/);
        assert.equal(f.writes.length,0);
    }
    assert.equal(B.protectedPath("config/pr-benchmark.json"),true);
    assert.equal(B.protectedPath("source/Example.luau"),false);
});

test("a role revoked between intake and dispatch blocks the exact commit",()=>{
    const f=fake({reviews:[approved]});
    let reads=0;
    const api=(method,path,...rest)=>path.endsWith("/collaborators/maintainer/permission")
        ?{role_name:++reads===1?"triage":"read",user:{id:7}}
        :f.api(method,path,...rest);
    B.dispatch(c,api,"source/Example.luau","confirm_external","repository-role");
    assert.equal(reads,2);
    assert.equal(f.writes.length,0);
});


test("credentialed runs require an explicit default-branch-only Roblox test environment",()=>{
    for(const branches of [[],[{type:"branch",name:"*"}],[{type:"tag",name:"source"}],
        [{type:"branch",name:"source"},{type:"branch",name:"feature"}]]){
        const f=fake({reviews:[approved],branches});
        assert.match(B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role"),/Blocked: roblox-test/);
        assert.equal(f.writes.length,0);
    }
    assert.equal(B.acceptedEnvironment(c,fake().api),true);
    assert.equal(B.acceptedEnvironment(c,()=>{throw Error("unknown policy");}),false);
});

test("Triage can allow a benchmark via a review comment tied to the exact head without a merge approval",()=>{
    const comment={...approved,state:"COMMENTED",body:"/benchmark approve"};
    for(const [changes,expected] of [[{},1],[{commit_id:"d".repeat(40)},0],[{body:"looks fine"},0]]){
        const f=fake({reviews:[{...comment,...changes}],roleName:"triage"});
        B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role");
        assert.equal(f.writes.length,expected);
    }
});

test("automatic admission uses the live base ref when pull request base metadata lags",()=>{
    const lagged={...pull,base:{...pull.base,sha:"d".repeat(40)}};
    const f=fake({pull:lagged,reviews:[approved]});
    assert.match(B.dispatch(c,f.api,"source/Example.luau","confirm_external","repository-role"),/Queued paired/);
    assert.equal(f.writes.length,1);
    assert.equal(B.verify(c,fake({pull:lagged,base:"d".repeat(40)}).api),false);
});
