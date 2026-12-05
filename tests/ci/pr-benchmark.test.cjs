"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const B = require("../../.github/components/quality/benchmark/paired.cjs");
const F = require("../../.github/components/quality/benchmark/feedback.cjs");
const theme = require("./fixtures/badge-theme.json");
const S = require("../../.github/components/quality/code-review/summary.cjs");

const settings = {version:1,destination:{universeId:"101",placeId:"202"},placeVersion:"3",
    source:"source/Example.luau",harness:"tests/benchmark/Pair.luau",pairs:4,metrics:["encode.ns"]};
const context = {repository:"owner/repo",head:"a".repeat(40),base:"b".repeat(40),pr:"25",run:"40"};
const wire = (index,engine="0.749") => ({
    trial:index,engine,samples:B.order(index).map(side => ({side,metrics:{"encode.ns":side === "base" ? 10 : index % 2 ? 8 : 12}})),
});
const lines = row => ["normal log", "SCAFFOLD_PAIRED "+JSON.stringify(row)];

test("configuration is explicit, bounded and accepted-source-relative", () => {
    assert.deepEqual(B.config(settings),settings);
    for(const bad of [{pairs:5},{harness:"tests/../trusted.luau"},{source:"config/tool"},{metrics:["<img>"]},
        {metrics:["duplicate","duplicate"]},{allowForks:true},{destination:{universeId:101,placeId:"202"}}]) {
        assert.throws(()=>B.config({...settings,...bad}), /Invalid trusted/);
    }
});

test("each cloud task contains both revisions and order alternates", async () => {
    const calls=[];
    const bytes=Buffer.from("one combined fixture");
    const session={runTask:async (model,script)=>{
        assert.equal(model,bytes);
        calls.push(script);
        return lines(wire(calls.length));
    }, statistics:()=>({tasks:calls.length})};
    const result=await B.paired(session,bytes,settings);
    assert.equal(calls.length,4);
    assert.match(calls[0],/in \{"base", "head"\}/);
    assert.match(calls[1],/in \{"head", "base"\}/);
    assert.deepEqual(result.metrics,[{metric:"encode.ns",ratio:1,baseFirst:0.8,headFirst:1.2,orderSensitive:true}]);
    assert.match(B.report({...result,...context}), /Order flips result/);
});

test("reject missing, duplicate, out-of-order, and cross-engine pairs", async () => {
    assert.throws(()=>B.parse([],1,settings.metrics),/exactly one/);
    assert.throws(()=>B.parse([...lines(wire(1)),...lines(wire(1))],1,settings.metrics),/exactly one/);
    assert.throws(()=>B.parse(lines(wire(2)),1,settings.metrics),/Invalid or incomplete/);
    const inverted=wire(1); inverted.samples.reverse();
    assert.throws(()=>B.parse(lines(inverted),1,settings.metrics),/Invalid or incomplete/);
    const invalid=wire(1); invalid.samples[0].metrics["encode.ns"]=0;
    assert.throws(()=>B.parse(lines(invalid),1,settings.metrics),/Invalid or incomplete/);
    let tasks=0;
    const session={runTask:async ()=>lines(wire(++tasks, tasks === 1 ? "0.749" : "0.750")),statistics:()=>({tasks})};
    await assert.rejects(B.paired(session,Buffer.alloc(0),settings),/engine version changed/);
    assert.equal(tasks,2);
});

test("the existing summary is updated only for the exact current pair", async () => {
    const body="<!-- template-ci:documentation-preview:v1 -->\n[Revision](https://github.com/owner/repo/commit/"+context.head+")";
    const author={type:"Bot",login:"owner[bot]"};
    let pull={state:"open",base:{ref:"source",sha:context.base,repo:{full_name:context.repository}},head:{sha:context.head,repo:{full_name:context.repository}}};
    const output=[];
    const api=async (method,endpoint,value)=>{
        if(method==="PATCH"){output.push({endpoint,value});return;}
        if(endpoint.includes("/pulls/"))return pull;
        return [{id:1,body,user:{type:"User",login:"alice"}},{id:2,body,user:author}];
    };
    const receipt={version:1,...context,engine:"0.749",trials:[{},{},{},{}],
        verdict:{state:"regression"},metrics:[{metric:"encode.ns",ratio:2,baseFirst:1.9,headFirst:2.1}]};
    await F.publish(context,"source","owner",receipt,api,S.owned,"read-only",theme);
    assert.equal(output.length,1);
    assert.match(output[0].endpoint,/comments\/2$/);
    const next=output[0].value.body;
    assert.equal(F.stored(next,context.head,context.base),context.run);
    assert.equal(F.stored(next,context.head,"c".repeat(40)),null);
    assert.equal(F.strip(next),body);
    assert.match(next,/Regression detected/);
    assert.match(next,/encode\.ns<\/td><td align="right">2\.000×/);
    assert.equal(F.decorate(next,{...context,receipt,theme}),next);
    assert.equal(F.restore(body,next,context.head,context.base),next);
    assert.equal(F.restore(body,next,context.head,"c".repeat(40)),body);
    assert.doesNotMatch(F.section({...context,theme,receipt:{...receipt,metrics:[{metric:"<img>",ratio:2}]}}),/<img>/);
    pull={...pull,head:{...pull.head,sha:"d".repeat(40)}};
    await assert.rejects(F.publish(context,"source","owner",{version:1,...context},api,S.owned,"read-only",theme),/no longer current/);
    assert.equal(output.length,1);
});

test("the example engine harness is checked with Roblox definitions", () => {
    const path = require("node:path");
    const {execFileSync} = require("node:child_process");
    const {mountedSources} = require("../../dependencies/packages/checks/preflightChecker/robloxSources.cjs");
    execFileSync(process.execPath, [".vscode/config/luau/generate-sourcemap.cjs"]);
    const map = JSON.parse(fs.readFileSync("sourcemap.json", "utf8"));
    const mounted = mountedSources(map, process.cwd());
    assert.ok(mounted.has(path.resolve("tests/ci/fixtures/paired-example.luau")));
});

test("the two authorized entry points use the same existing key and never the candidate checkout", () => {
    const workflow = name => fs.readFileSync(".github/workflows/" + name + ".yml", "utf8");
    for (const caller of [workflow("review"), workflow("manual")]) {
        const runner = caller.split("\n  pr-benchmark:\n")[1].split(/\n  [a-z][a-z-]*:/)[0];
        assert.match(runner, /needs\.benchmark-access\.outputs\.allowed == 'true'/);
        assert.match(runner, /base: \$\{\{ needs\.benchmark-access\.outputs\.base \}\}/);
        assert.match(runner, /head: \$\{\{ needs\.benchmark-access\.outputs\.head \}\}/);
        assert.match(runner, /ROBLOX_API_KEY: \$\{\{ secrets\.ROBLOX_API_KEY \}\}/);
        assert.doesNotMatch(runner, /APP_PRIVATE_KEY|environment:|secrets: inherit/);
    }
    const runner = workflow("pr-benchmark");
    const [beforeKey] = runner.split(/\n\s+- name: Run four paired tasks/);
    assert.match(beforeKey, /ref: \$\{\{ github\.sha \}\}/);
    assert.match(beforeKey, /access\.cjs require[\s\S]*git fetch --no-tags[\s\S]*paired\.cjs prepare/);
    assert.match(beforeKey, /access\.cjs require[\s\S]*current\.sh/);
    assert.doesNotMatch(runner, /[Rr]eserv|ledger|benchmark_extra/);
    assert.doesNotMatch(runner, /git (checkout|switch)|environment:|sandbox|APP_PRIVATE_KEY/);
    assert.equal((runner.match(/ROBLOX_TEST_API_KEY:/g) ?? []).length, 1);
});

test("engine entry accepts CI follow-up and manual runs but not an unbound PR event", () => {
    const {acceptedBenchmarkEvent} = require("../../.github/components/quality/benchmark/policy.cjs");
    const auto = {GITHUB_EVENT_NAME: "workflow_run", BENCHMARK_CI_RUN: "42"};
    assert.equal(acceptedBenchmarkEvent(auto), true);
    assert.equal(acceptedBenchmarkEvent({...auto, BENCHMARK_CI_RUN: ""}), false);
    assert.equal(acceptedBenchmarkEvent({...auto, GITHUB_EVENT_NAME: "pull_request"}), false);
    assert.equal(acceptedBenchmarkEvent({GITHUB_EVENT_NAME: "workflow_dispatch"}), true);
});

test("real paired ratios produce an SVG including measured regressions", () => {
    const chart = require("../../.github/components/quality/benchmark/chart.cjs");
    const receipt = {trials:[{},{},{},{}],verdict:{state:"regression",metrics:[
        {name:"example.seconds",limit:1.2,ratios:[10,11,12,13]},
    ]}};
    const image=chart.svg(receipt);
    assert.match(image,/<svg/);
    assert.match(image,/13×/);
    assert.match(image,/stroke-dasharray/);
    assert.equal(chart.svg({...receipt,trials:[]}),"");
    assert.equal(chart.svg({...receipt,verdict:{metrics:[
        {name:"<script>",limit:1.2,ratios:[1,2,3,4]},
    ]}}),"");
});

test("only the same PR, revision and run can link a verified Pages chart", () => {
    const f={...context,repositoryId:"101"};
    const uri="https://r101-bench-pr-25.preview.pages.dev/owner/repo/"+f.head+"/40-1/comparison.svg";
    assert.match(F.section({...f,theme,image:uri}),/<img width="100%" alt="Paired Roblox benchmark chart"/);
    assert.doesNotMatch(F.section({...f,theme,image:uri.replace("pr-25","pr-26")}),/Paired Roblox benchmark chart/);
    assert.doesNotMatch(F.section({...f,theme,image:uri.replace("/40-1/","/41-1/")}),/Paired Roblox benchmark chart/);
});

test("chart publication verifies the uploaded SVG before returning the embed URL", async () => {
    const {publish}=require("../../.github/components/quality/benchmark/publish-chart.cjs");
    const fs=require("node:fs");
    const path=require("node:path");
    const f={...context,repositoryId:"101",attempt:"1"};
    const receipt={...context,version:1,trials:[{},{},{},{}],verdict:{metrics:[
        {name:"example.seconds",limit:1.2,ratios:[10,11,12,13]},
    ]}};
    let generated;
    const deps={
        async deploy(alias,dir){
            assert.equal(alias,"r101-bench-pr-25");
            generated=fs.readFileSync(path.join(dir,f.head,"40-1/comparison.svg"),"utf8");
            return "https://"+alias+".preview.pages.dev/owner/repo/";
        },
        async request(){
            return new Response(generated,{headers:{"content-type":"image/svg+xml"}});
        },
        async wait(){}
    };
    await assert.doesNotReject(publish(f,receipt,deps));
    await assert.rejects(publish(f,receipt,{...deps,async request(){
        return new Response("<svg/>",{headers:{"content-type":"image/svg+xml"}});
    }}),/not verified/);
    await assert.rejects(publish(f,{...receipt,head:f.base},deps),/Invalid benchmark chart receipt/);
});
