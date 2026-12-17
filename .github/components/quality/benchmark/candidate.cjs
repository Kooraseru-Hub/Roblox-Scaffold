"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const SHA = /^[a-f0-9]{40}$/;
const ID = /^[1-9][0-9]{0,19}$/;
const METRIC = /^[a-z][a-z0-9_.-]{0,95}$/;
const PREFIX = "SCAFFOLD_CANDIDATE ";
const OUTPUT = "build/candidate-benchmark";
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const relative = (value, root) => typeof value === "string" &&
    new RegExp("^" + root + "/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*$").test(value) &&
    value.split("/").every(part => part !== "." && part !== "..");
const git = (...args) => execFileSync("git", args, {maxBuffer:32*1024*1024});

function settings(accepted, env) {
    const source = accepted.source, harness = env.BENCHMARK_HARNESS || accepted.harness, trials = accepted.pairs;
    const destination = {universeId:env.BENCHMARK_UNIVERSE,placeId:env.BENCHMARK_PLACE};
    const version = env.BENCHMARK_VERSION;
    if (!relative(source,"source") || !relative(harness,"tests") || !harness.endsWith(".luau") ||
        !Number.isInteger(trials) || trials < 2 || trials > 16 ||
        ![...Object.values(destination),version].every(value => typeof value === "string" && ID.test(value)))
        throw Error("Invalid accepted candidate benchmark settings or missing private environment variables");
    if (accepted.destination?.universeId === destination.universeId || accepted.destination?.placeId === destination.placeId)
        throw Error("Candidate benchmark needs a separate disposable private destination");
    return {source,harness,trials,destination,version};
}

function pair(env) {
    const result = {pr:env.BENCHMARK_PR,base:env.BENCHMARK_BASE,head:env.BENCHMARK_HEAD};
    if (env.GITHUB_EVENT_NAME !== "workflow_dispatch" || !ID.test(result.pr || "") ||
        !SHA.test(result.base || "") || !SHA.test(result.head || "") || result.base === result.head ||
        result.base !== env.GITHUB_SHA || env.GITHUB_REF !== "refs/heads/" + env.CI_DEFAULT_BRANCH ||
        !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY || ""))
        throw Error("Expected the reviewed exact pair on accepted source");
    return result;
}

function independentApproval(rows, pull, run) {
    const excluded = new Set([pull?.user?.id,run?.actor?.id,run?.triggering_actor?.id]);
    return Array.isArray(rows) && Number.isSafeInteger(pull?.user?.id) && Number.isSafeInteger(run?.actor?.id) &&
        rows.some(row => row.state === "approved" && row.user?.type === "User" &&
            Number.isSafeInteger(row.user.id) && !excluded.has(row.user.id) &&
            Array.isArray(row.environments) && row.environments.some(item => item.name === "roblox-pr-benchmark"));
}

function approval(env, selected, read) {
    const root = "repos/" + env.GITHUB_REPOSITORY;
    if (!ID.test(env.GITHUB_RUN_ID || "") || !ID.test(env.GITHUB_RUN_ATTEMPT || ""))
        throw Error("Expected a manual run identity");
    const pull = read(root + "/pulls/" + selected.pr), run = read(root + "/actions/runs/" + env.GITHUB_RUN_ID);
    if (pull?.head?.sha !== selected.head || run?.head_sha !== selected.base ||
        run?.event !== "workflow_dispatch" || String(run?.run_attempt) !== env.GITHUB_RUN_ATTEMPT ||
        !independentApproval(read(root + "/actions/runs/" + env.GITHUB_RUN_ID + "/approvals"),pull,run))
        throw Error("Independent protected-environment approval is required for this exact candidate run");
}

function regularFiles(revision, file, read = git) {
    const entries = read("ls-tree","-r","-z",revision,"--",file).toString().split("\0").filter(Boolean);
    if (!entries.length || entries.some(entry => !/^100(?:644|755) blob [a-f0-9]{40}\t[A-Za-z0-9._/-]+$/.test(entry)))
        throw Error("Candidate model requires regular tracked Git files");
    return entries;
}

function model(selected, config, {encode,readTree}, read = git) {
    regularFiles(selected.head,config.source,read);
    const harness = regularFiles(selected.head,config.harness,read);
    if (harness.length !== 1 || harness[0].split("\t")[1] !== config.harness)
        throw Error("Candidate harness must be one exact tracked Luau file");
    const source = read("show",selected.head + ":" + config.harness);
    if (!source.length || source.length > 1024*1024) throw Error("Candidate harness exceeds size limit");
    return encode({name:"ScaffoldCandidateBenchmark",children:new Map([
        ["Harness",{name:"Harness",source,children:new Map()}],
        ["Subject",readTree(selected.head,config.source,"Subject")],
    ])});
}

function script(trial) {
    if (!Number.isInteger(trial) || trial < 1 || trial > 16) throw Error("Invalid candidate trial");
    return [
        'local input = (...)',
        'local roots = game:GetService("SerializationService"):DeserializeInstancesAsync(input.BinaryInput)',
        'assert(#roots == 1 and roots[1].Name == "ScaffoldCandidateBenchmark")',
        'local fixture = roots[1]',
        'fixture.Parent = game:GetService("ServerStorage")',
        'local metrics = require(fixture.Harness).Run(fixture.Subject, ' + trial + ')',
        'local result = {trial = ' + trial + ', engine = version(), metrics = metrics}',
        'print("' + PREFIX + '" .. game:GetService("HttpService"):JSONEncode(result))',
        'fixture:Destroy()',
    ].join("\n");
}

function parse(lines, trial, expectedMetrics) {
    const records = lines.filter(line => typeof line === "string" && line.startsWith(PREFIX));
    if (records.length !== 1 || records[0].length > 65536) throw Error("Expected one bounded candidate result");
    let row;
    try { row = JSON.parse(records[0].slice(PREFIX.length)); }
    catch { throw Error("Invalid candidate result JSON"); }
    if (!exact(row,["trial","engine","metrics"]) || row.trial !== trial ||
        typeof row.engine !== "string" || !/^[0-9A-Za-z._-]{1,100}$/.test(row.engine) || !object(row.metrics))
        throw Error("Invalid candidate result");
    const keys = Object.keys(row.metrics).sort();
    if (!keys.length || keys.length > 256 || keys.some(key => !METRIC.test(key) ||
        typeof row.metrics[key] !== "number" || !Number.isFinite(row.metrics[key]) || row.metrics[key] < 0) ||
        (expectedMetrics && keys.join(",") !== expectedMetrics.join(",")))
        throw Error("Invalid or inconsistent candidate metrics");
    return row;
}

async function measure(session, bytes, config) {
    const trials = [];
    let metrics;
    for (let trial = 1; trial <= config.trials; trial++) {
        const row = parse(await session.runTask(bytes,script(trial)),trial,metrics);
        if (trials.length && row.engine !== trials[0].engine) throw Error("Roblox engine changed between candidate tasks");
        metrics = Object.keys(row.metrics).sort();
        trials.push(row);
    }
    if (session.statistics().tasks !== config.trials) throw Error("Unexpected candidate task count");
    return {engine:trials[0].engine,trials};
}

async function main(env = process.env) {
    const selected = pair(env);
    if (git("rev-parse","HEAD").toString().trim() !== selected.base) throw Error("Accepted source checkout required");
    const mode = process.argv[2];
    if (mode === "approval") {
        approval(env,selected,endpoint => JSON.parse(execFileSync("gh",["api",endpoint],{encoding:"utf8",timeout:45000,maxBuffer:8*1024*1024})));
        return;
    }
    const config = settings(JSON.parse(fs.readFileSync("config/pr-benchmark.json","utf8")),env);
    const shared = path.resolve("dependencies/managed/packages/ci-packages");
    const file = path.join(OUTPUT,"fixture.rbxm");
    if (mode === "prepare") {
        if (env.ROBLOX_PR_BENCHMARK_KEY || env.ROBLOX_TEST_API_KEY) throw Error("Fixture preparation must not receive Roblox credentials");
        fs.mkdirSync(OUTPUT,{recursive:true});
        fs.writeFileSync(file,model(selected,config,require(path.join(shared,"roblox/model.cjs"))),{flag:"wx"});
        return;
    }
    if (mode !== "measure") throw Error("Unknown candidate benchmark operation");
    const {openBinary} = require(path.join(shared,"benchmark/binary.cjs"));
    const session = await openBinary({env,reviewedPr:selected,destination:config.destination,version:config.version,
        maxTasks:config.trials,timeoutMs:45*60000});
    const data = await measure(session,fs.readFileSync(file),config);
    const result = {version:1,scope:"candidate",repository:env.GITHUB_REPOSITORY,...selected,
        harness:config.harness,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,started:session.started,...data};
    fs.writeFileSync(path.join(OUTPUT,"result.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
    const summary = ["## Reviewed candidate benchmark","","PR #"+selected.pr+" · head `"+selected.head+"`",
        "Roblox engine `"+data.engine+"` · "+data.trials.length+" isolated tasks.",
        "Candidate-only observations; no baseline or regression verdict is inferred.","",
        "| Metric | Median |","| --- | ---: |"];
    for (const key of Object.keys(data.trials[0].metrics).sort()) {
        const values = data.trials.map(row => row.metrics[key]).sort((a,b)=>a-b), n = values.length;
        const median = n%2 ? values[(n-1)/2] : values[n/2-1]/2+values[n/2]/2;
        summary.push("| "+key+" | "+median.toPrecision(6)+" |");
    }
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY,summary.join("\n")+"\n");
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode=1; });
module.exports = {settings,pair,independentApproval,approval,regularFiles,model,script,parse,measure};
