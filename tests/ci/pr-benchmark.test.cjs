"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const B = require("../../.github/components/quality/benchmark/paired.cjs");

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

test("artifact retirement runs only after trusted closure resolution", () => {
    const review = fs.readFileSync(".github/workflows/review.yml", "utf8");
    const job = review.split("\n  retire-benchmark-artifacts:\n")[1].split(/\n  [a-z][a-z-]*:/)[0];
    assert.equal(fs.existsSync(".github/workflows/retire-benchmark.yml"), false);
    assert.doesNotMatch(review, /pull_request_target/);
    assert.match(job, /needs: resolve-closure\s+if: needs\.resolve-closure\.outputs\.pr != ''/);
    assert.match(job, /group: pr-benchmark-\$\{\{ needs\.resolve-closure\.outputs\.pr \}\}/);
    assert.match(job, /actions: write/);
    assert.match(job, /ref: \$\{\{ github\.sha \}\}/);
    assert.doesNotMatch(job, /repository: Kooraseru-Hub\/Template/);
    assert.match(job, /BENCHMARK_PR: \$\{\{ needs\.resolve-closure\.outputs\.pr \}\}/);
    assert.match(job, /benchmark\/retire\.cjs/);
    assert.doesNotMatch(job, /secrets\.|head_sha|pull_request\.head/);
    assert.match(review, /needs: \[[^\n]*retire-benchmark-artifacts\]/);
});
