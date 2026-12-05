"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {join}=require("node:path");
const P=require("../../.github/components/quality/benchmark/policy.cjs");
const B=require("../../.github/components/quality/benchmark/paired.cjs");
const config=P.config({version:1,trust:"repository-role",thresholds:{seconds:1.10}});

test("missing, noisy and malformed pairs never produce a green verdict",()=>{
 const runs=ratios=>ratios.map((r,i)=>({trial:i+1,samples:B.order(i+1).map(side=>({side,metrics:{seconds:side==="base"?1:r}}))}));
 assert.equal(P.verdict(runs([1,1,1,1]),config.thresholds).state,"pass");
 assert.equal(P.verdict(runs([2,2,2,2]),config.thresholds).state,"regression");
 assert.equal(P.verdict(runs([0.8,1.2,0.8,1.2]),config.thresholds).state,"inconclusive");
 assert.equal(P.verdict([],config.thresholds).state,"inconclusive");
 assert.equal(P.verdict(runs([1,1,1,NaN]),config.thresholds).state,"inconclusive");
});

test("separate runs can measure the same pair without consulting prior usage",async()=>{
 const settings={pairs:4,metrics:["seconds"]};
 for(let run=0;run<2;run++){
    let tasks=0;
    const session={runTask:async()=>{
        const trial=++tasks;
        const samples=B.order(trial).map(side=>({side,metrics:{seconds:side==="base"?1:2}}));
        return ["SCAFFOLD_PAIRED "+JSON.stringify({trial,engine:"0.749",samples})];
    },statistics:()=>({tasks})};
    assert.equal(P.verdict((await B.paired(session,Buffer.alloc(0),settings)).trials,config.thresholds).state,"regression");
    assert.equal(tasks,4);
 }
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
