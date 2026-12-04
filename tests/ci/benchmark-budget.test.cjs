"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {join}=require("node:path");
const P=require("../../.github/components/quality/benchmark/policy.cjs");
const B=require("../../.github/components/quality/benchmark/paired.cjs");
const config=P.config({version:1,ledgerIssue:42,dailyPairs:8,thresholds:{seconds:1.10}});
const first={day:"2026-01-01",pr:"10",base:"a".repeat(40),head:"b".repeat(40),run:"21",pairs:4,extra:false};
const bot={type:"Bot",login:"github-actions[bot]"};
const row=(x,user=bot)=>({user,body:P.MARK+JSON.stringify(x)+" -->"});

test("quota survives pushes and new workflow runs; extras never bypass the repository cap",()=>{
    assert.throws(()=>P.allow([first],{...first,head:"c".repeat(40),run:"22"},8),/across all revisions/);
    assert.throws(()=>P.allow([first],{...first,extra:true},8),/already reserved/);
    const extra={...first,head:"c".repeat(40),run:"22",extra:true};
    assert.doesNotThrow(()=>P.allow([first],extra,8));
    assert.throws(()=>P.allow([first,extra],{...extra,pr:"11",run:"23"},8),/daily/);
    assert.throws(()=>P.allow([extra,{...extra,run:"24"}],{...extra,run:"25"},32),/Extra budget/);
    assert.equal(P.parse(row(first,{type:"User",login:"github-actions[bot]"})),null);
    assert.throws(()=>P.parse({user:bot,body:P.MARK+"junk"}),/Malformed/);
});

test("only a maintainer dispatch may reserve extra pairs for the exact PR head",()=>{
 const env={GITHUB_REPOSITORY:"owner/repo",GITHUB_ACTOR:"maintainer",GITHUB_EVENT_NAME:"workflow_dispatch",
    GITHUB_REF:"refs/heads/source",CI_DEFAULT_BRANCH:"source",GITHUB_SHA:first.base,BENCHMARK_BASE:first.base,
    BENCHMARK_HEAD:first.head,BENCHMARK_PR:first.pr,GITHUB_RUN_ID:"22",BENCHMARK_EXTRA:"true"};
 const calls=[];
 const api=(method,path,payload)=>{
    if(path.endsWith("/permission"))return {permission:"maintain"};
    if(path.endsWith("/42"))return {state:"open",body:P.ISSUE};
    if(method==="GET")return [[row(first)]];
    calls.push({path,payload});
    return {user:bot,body:payload.body};
 };
 assert.deepEqual(P.reserve(config,env,api,new Date(first.day)),{...first,run:"22",extra:true});
 assert.equal(calls.length,1);
 assert.throws(()=>P.reserve(config,{...env,BENCHMARK_CI_RUN:"9"},api),/maintainer dispatch/);
 assert.equal(calls.length,1);
 assert.throws(()=>P.reserve(config,env,()=>({permission:"read"})),/maintainer dispatch/);
});

test("missing, noisy and malformed pairs never produce a green verdict",()=>{
 const runs=ratios=>ratios.map((r,i)=>({trial:i+1,samples:B.order(i+1).map(side=>({side,metrics:{seconds:side==="base"?1:r}}))}));
 assert.equal(P.verdict(runs([1,1,1,1]),config.thresholds).state,"pass");
 assert.equal(P.verdict(runs([2,2,2,2]),config.thresholds).state,"regression");
 assert.equal(P.verdict(runs([0.8,1.2,0.8,1.2]),config.thresholds).state,"inconclusive");
 assert.equal(P.verdict([],config.thresholds).state,"inconclusive");
 assert.equal(P.verdict(runs([1,1,1,NaN]),config.thresholds).state,"inconclusive");
});

test("restricted proof runs inside the fixture before the candidate and is required in the result",()=>{
 const code=B.script(1,true);
 assert.ok(code.indexOf("fixture.Sandboxed = true")<code.indexOf("fixture.Parent = storage"));
 assert.ok(code.indexOf("require(fixture.SandboxProbe)")<code.indexOf("require(fixture.Harness)"));
 const sample={trial:1,engine:"0.749",samples:["base","head"].map(side=>({side,metrics:{seconds:1}}))};
 assert.throws(()=>B.parse(["SCAFFOLD_PAIRED "+JSON.stringify(sample)],1,["seconds"],true),/Invalid/);
 assert.equal(B.parse(["SCAFFOLD_PAIRED "+JSON.stringify({...sample,sandbox:"verified"})],1,["seconds"],true).sandbox,"verified");
 const fixture=B.rehearsalModel(x=>x);
 for(const side of fixture.children.values())assert.deepEqual([...side.children.keys()],["Subject","Harness","SandboxProbe"]);
});

test("real Luau rehearsal catches the deliberately slower implementation in both orders",()=>{
    const lute=join("dependencies","managed","bin","lute",process.platform==="win32"?"lute.exe":"lute");
    const output=execFileSync(lute,["run","tests/ci/fixtures/paired-rehearsal/run.luau"],{encoding:"utf8",timeout:30000});
    const lines=output.trim().split(/\r?\n/);
    assert.equal(lines.length,8);
    const trials=[];
    for(let i=1;i<=4;i++){
        const samples=B.order(i).map((side,j)=>{
            const m=/^REHEARSAL (\d+) (base|head) (\d+\.\d+)$/.exec(lines[(i-1)*2+j]);
            assert.ok(m);assert.equal(Number(m[1]),i);assert.equal(m[2],side);
            return {side,metrics:{seconds:Number(m[3])}};
        });
        trials.push({trial:i,samples});
    }
    assert.equal(P.verdict(trials,{seconds:5}).state,"regression");
});


test("a one-shot probe uses an explicit private place version without enrolling the template",()=>{
 assert.deepEqual(B.probeTarget("101:202:3"),{destination:{universeId:"101",placeId:"202"},placeVersion:"3"});
 for(const target of ["101:202", "101:202:0", "101:202:-3", "101:202:latest", "https://example.com:202:3"])
    assert.throws(()=>B.probeTarget(target), /Expected private probe target/);
});

test("trusted Roblox rehearsal captures a failing phase without enabling PR log diagnostics",()=>{
    const fs=require("node:fs");
    const os=require("node:os");
    const dir=fs.mkdtempSync(join(os.tmpdir(),"scaffold-probe-error-"));
    const script=join(dir,"probe.luau");
    const lute=join("dependencies","managed","bin","lute",process.platform==="win32"?"lute.exe":"lute");
    try {
        const setup='local game = { GetService = function() error("fixture decode refused") end }\n';
        fs.writeFileSync(script,setup+B.script(1,true,true));
        const output=execFileSync(lute,["run",script],{encoding:"utf8",timeout:30000});
        const lines=output.trim().split(/\r?\n/);
        assert.throws(()=>B.parse(lines,1,["seconds"],true,true),/Trusted Roblox sandbox probe \(1\): deserialize.*fixture decode refused/);
        assert.throws(()=>B.parse(lines,1,["seconds"],true),/Expected exactly one paired result/);
        assert.throws(()=>B.script(1,false,true),/restricted trusted probe/);
        assert.doesNotMatch(B.script(1,true),/SCAFFOLD_TRUSTED_PROBE_ERROR/);
        assert.throws(()=>B.parse(["SCAFFOLD_TRUSTED_PROBE_ERROR sandbox-canary x\u0000\n::warning"],1,["seconds"],true,true),
            e=>e.message.includes("sandbox-canary x  : :warning")&&!e.message.includes("\n"));
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test("a pinned commit can hold the same durable quota when GitHub Issues is disabled",()=>{
 const repo="owner/repo", anchor="c".repeat(40);
 const cfg=P.config({version:1,trust:"reviewed-pr",reviewTeam:"review",ledgerCommit:anchor,dailyPairs:8,thresholds:{seconds:1.2}});
 const env={GITHUB_REPOSITORY:repo,GITHUB_ACTOR:"github-actions[bot]",GITHUB_EVENT_NAME:"workflow_dispatch",
    GITHUB_REF:"refs/heads/source",CI_DEFAULT_BRANCH:"source",GITHUB_SHA:first.base,BENCHMARK_BASE:first.base,
    BENCHMARK_HEAD:first.head,BENCHMARK_PR:"11",GITHUB_RUN_ID:"22",BENCHMARK_CI_RUN:"90"};
 const prior={...P.statusReceipt(first,repo),creator:bot};
 assert.deepEqual(P.parseStatus(prior,repo),first);
 assert.equal(P.parseStatus({...prior,creator:{type:"User",login:"test"}},repo),null);
 assert.throws(()=>P.parseStatus({...prior,target_url:"https://github.com/other/repo/actions/runs/21"},repo),/Malformed/);
 const calls=[];
 const api=(method,path,data)=>{
    if(method==="GET"){
        assert.match(path,new RegExp("/commits/"+anchor+"/statuses"));
        return [[prior]];
    }
    assert.equal(path,"repos/"+repo+"/statuses/"+anchor);
    calls.push(data);
    return {...data,creator:bot};
 };
 assert.deepEqual(P.reserve(cfg,env,api,new Date(first.day)),{...first,pr:"11",run:"22"});
 assert.throws(()=>P.reserve(cfg,{...env,BENCHMARK_PR:first.pr},api,new Date(first.day)),/across all revisions/);
 assert.equal(calls.length,1);
 assert.throws(()=>P.config({...cfg,ledgerIssue:42}),/Invalid/);
});
