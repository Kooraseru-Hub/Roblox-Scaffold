"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const Policy = require("./policy.cjs");
const Sandbox = require("./sandbox.cjs");
const {protectedPath} = require("./auto.cjs");
const SHA = /^[a-f0-9]{40}$/;
const NUMBER = /^[1-9][0-9]{0,19}$/;
const METRIC = /^[a-z][a-z0-9_.-]{0,39}$/;
const CONFIG = "config/pr-benchmark.json";
const OUTPUT = "build/pr-benchmark";
const PREFIX = "SCAFFOLD_PAIRED ";
const DIAGNOSTIC = "SCAFFOLD_TRUSTED_PROBE_ERROR ";
const git = (...args) => execFileSync("git", args, {maxBuffer: 16 * 1024 * 1024});
const object = v => v && typeof v === "object" && !Array.isArray(v);
const match = (pattern, v) => typeof v === "string" && pattern.test(v);
const exact = (v, keys) => object(v) && Object.keys(v).sort().join(",") === [...keys].sort().join(",");
const relative = (v, root) => match(new RegExp("^" + root + "/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*$"), v)
    && v.split("/").every(part => part !== "." && part !== "..");

function config(data) {
    if (!exact(data, ["version","destination","placeVersion","source","harness","pairs","metrics"]) || data.version !== 1
        || !exact(data.destination, ["universeId","placeId"]) || !Object.values(data.destination).every(v => match(NUMBER,v))
        || !match(NUMBER, data.placeVersion) || !relative(data.source,"source") || !relative(data.harness,"tests")
        || !data.harness.endsWith(".luau") || !Number.isInteger(data.pairs) || data.pairs < 4 || data.pairs > 16 || data.pairs % 2
        || !Array.isArray(data.metrics) || !data.metrics.length || data.metrics.length > 24
        || data.metrics.some(v => !match(METRIC,v)) || new Set(data.metrics).size !== data.metrics.length)
        throw Error("Invalid trusted PR benchmark configuration");
    return data;
}

function order(index) { return index % 2 === 1 ? ["base","head"] : ["head","base"]; }

function script(index, restricted=false, trustedProbe=false) {
    if (!Number.isInteger(index) || index < 1 || index > 16) throw Error("Invalid paired trial");
    if(trustedProbe&&!restricted)throw Error("Diagnostics require a restricted trusted probe");
    const phase = name => trustedProbe ? ['stage = "'+name+'"'] : [];
    const [first,second] = order(index);
    const lines = [
        'local input = (...)',
        ...(trustedProbe ? ['local stage = "startup"', 'local ok, failure = pcall(function()'] : []),
        ...phase("deserialize"),
        'local roots = game:GetService("SerializationService"):DeserializeInstancesAsync(input.BinaryInput)',
        'assert(#roots == 1 and roots[1].Name == "ScaffoldPairedBenchmark")',
        'local root = roots[1]',
        'local storage = game:GetService("ServerStorage")',
        ...phase("sandbox-mode"),
        ...(restricted ? Sandbox.setup : []),
        'local result = {trial = '+index+', engine = version(), samples = {}}',
        'for _, side in {"'+first+'", "'+second+'"} do',
        '  local fixture = root:FindFirstChild(side)',
        '  assert(fixture and fixture:IsA("Folder"))',
        ...phase("sandbox-container"),
        ...(restricted ? Sandbox.contain : []),
        '  fixture.Parent = storage',
        ...phase("sandbox-canary"),
        ...(restricted ? Sandbox.verify : []),
        ...phase("trusted-workload"),
        '  result.samples[#result.samples + 1] = {side = side, metrics = require(fixture.Harness).Run(fixture.Subject, '+index+')}',
        '  fixture:Destroy()',
        'end',
        ...phase("result"),
        ...(restricted ? ['result.sandbox = "verified"'] : []),
        'print("'+PREFIX+'" .. game:GetService("HttpService"):JSONEncode(result))',
        'root:Destroy()',
        ...(restricted ? ['sentinel:Destroy()'] : []),
        ...(trustedProbe ? ['end)', 'if not ok then print("'+DIAGNOSTIC+'" .. stage .. " " .. tostring(failure):sub(1,240)) end'] : []),
    ];
    return lines.join("\n");
}

function parse(lines, index, metrics, restricted=false, trustedProbe=false) {
    if(trustedProbe){
        const failure=lines.find(line=>typeof line==="string"&&line.startsWith(DIAGNOSTIC));
        if(failure)throw Error("Trusted Roblox sandbox probe ("+index+"): "+
            failure.slice(DIAGNOSTIC.length).replace(/[\u0000-\u001f\u007f]/g," ").replace(/::/g,": :").slice(0,260));
    }
    const records = lines.filter(line => typeof line === "string" && line.startsWith(PREFIX));
    if (records.length !== 1 || records[0].length > 16384) throw Error("Expected exactly one paired result for trial "+index);
    const v = JSON.parse(records[0].slice(PREFIX.length));
    if (!exact(v, restricted ? ["trial","engine","samples","sandbox"] : ["trial","engine","samples"]) || (restricted&&v.sandbox!=="verified") || v.trial !== index || !match(/^[0-9A-Za-z._-]{1,100}$/,v.engine)
        || !Array.isArray(v.samples) || v.samples.length !== 2 || v.samples.some((row,i) =>
            !exact(row,["side","metrics"]) || row.side !== order(index)[i] || !exact(row.metrics,metrics)
            || Object.values(row.metrics).some(x => typeof x !== "number" || !Number.isFinite(x) || x <= 0)))
        throw Error("Invalid or incomplete paired result for trial "+index);
    return v;
}

function model(settings,base,head,{encode,readTree},restricted=false,sourceOnly=false) {
    if (!match(SHA,base) || !match(SHA,head) || (!sourceOnly && base === head)) throw Error("Expected distinct exact source revisions");
    for (const revision of new Set([base,head])) {
        const files = git("ls-tree","-r","-z",revision,"--",settings.source).toString().split("\0").filter(Boolean);
        if (!files.length || files.some(file => !/^100(?:644|755) blob [a-f0-9]{40}\t[A-Za-z0-9._/-]+$/.test(file)))
            throw Error("Benchmark source must contain regular tracked files");
    }
    const harnessEntry = git("ls-tree","-z",base,"--",settings.harness).toString();
    if (!/^100(?:644|755) blob [a-f0-9]{40}\t[^\0]+\0$/.test(harnessEntry)) throw Error("Benchmark harness must be a tracked file on accepted source");
    const source = git("show",base+":"+settings.harness);
    const harness = () => ({name:"Harness",source,children:new Map()});
    const fixture = (name,revision) => ({name,children:new Map([
        ["Harness",harness()],["Subject",readTree(revision,settings.source,"Subject")],
        ...(restricted ? [["SandboxProbe",{name:"SandboxProbe",source:Sandbox.probe,children:new Map()}]] : []),
    ])});
    return encode({name:"ScaffoldPairedBenchmark",children:new Map([["base",fixture("base",base)],["head",fixture("head",head)]])});
}

const median = values => {
    const sorted = [...values].sort((a,b) => a-b), middle = Math.floor(sorted.length/2);
    return sorted.length % 2 ? sorted[middle] : sorted[middle-1]/2+sorted[middle]/2;
};

function summarize(trials, metrics) {
    if (new Set(trials.map(v => v.engine)).size !== 1) throw Error("Roblox engine version changed between paired tasks");
    return metrics.map(metric => {
        const ratios = trials.map(t => {
            const base = t.samples.find(x => x.side === "base").metrics[metric];
            const head = t.samples.find(x => x.side === "head").metrics[metric];
            const ratio = head / base;
            if (!Number.isFinite(ratio) || ratio <= 0) throw Error("Invalid paired ratio");
            return ratio;
        });
        const baseFirst = median(ratios.filter((_,i) => i%2 === 0));
        const headFirst = median(ratios.filter((_,i) => i%2 === 1));
        return {metric,ratio:median(ratios),baseFirst,headFirst,orderSensitive:(baseFirst < 1 && headFirst > 1) || (baseFirst > 1 && headFirst < 1)};
    });
}

async function paired(session, bytes, settings, restricted=false, trustedProbe=false) {
    const trials = [];
    for (let i=1; i<=settings.pairs; i++) {
        const result = parse(await session.runTask(bytes,script(i,restricted,trustedProbe)),i,settings.metrics,restricted,trustedProbe);
        if (trials.length && result.engine !== trials[0].engine) throw Error("Roblox engine version changed between paired tasks");
        trials.push(result);
    }
    if (session.statistics().tasks !== settings.pairs) throw Error("Unexpected task count");
    return {trials,metrics:summarize(trials,settings.metrics),engine:trials[0].engine};
}

function report(result) {
    const ratio = v => v.toPrecision(4)+"×";
    return [
        "## Paired PR benchmark",
        "",
        "Base `"+result.base.slice(0,12)+"` → candidate `"+result.head.slice(0,12)+"`.",
        "Roblox engine `"+result.engine+"`. Each task ran both revisions; order alternated across "+result.trials.length+" tasks.",
        "",
        "| Metric | Median head/base | Base first | Head first | Order flips result |",
        "| --- | ---: | ---: | ---: | :---: |",
        ...result.metrics.map(m => "| "+m.metric+" | "+ratio(m.ratio)+" | "+ratio(m.baseFirst)+" | "+ratio(m.headFirst)+" | "+(m.orderSensitive?"Yes":"No")+" |"),
        "",
        result.verdict ? "**Regression check: "+result.verdict.state+".**" : "1× means no change. This is a measurement, not a regression verdict.",
        "",
    ].join("\n");
}

function probeTarget(input) {
    const parts = typeof input === "string" ? input.split(":") : [];
    if (parts.length !== 3 || !parts.every(v => match(NUMBER, v)))
        throw Error("Expected private probe target as Universe ID:root Place ID:saved Version");
    const [universeId, placeId, placeVersion] = parts;
    return {destination:{universeId,placeId},placeVersion};
}
function rehearsalModel(encode) {
    const fixtureRoot="tests/ci/fixtures/paired-rehearsal";
    const module=(name,source)=>({name,source,children:new Map()});
    const fixture=(name,file)=>({name,children:new Map([
        ["Subject",module("Subject",fs.readFileSync(path.join(fixtureRoot,file)))],
        ["Harness",module("Harness",fs.readFileSync(path.join(fixtureRoot,"Harness.luau")))],
        ["SandboxProbe",module("SandboxProbe",Sandbox.probe)],
    ])});
    return encode({name:"ScaffoldPairedBenchmark",children:new Map([
        ["base",fixture("base","Baseline.luau")],["head",fixture("head","Slow.luau")],
    ])});
}
async function rehearse(settings,root,env) {
    const {encode}=require(path.join(root,"roblox/model.cjs"));
    const {openBinary}=require(path.join(root,"benchmark/binary.cjs"));
    const session=await openBinary({destination:settings.destination,version:settings.placeVersion,maxTasks:4,timeoutMs:20*60000});
    const result=await paired(session,rehearsalModel(encode),{pairs:4,metrics:["seconds"]},true,true);
    result.verdict=Policy.verdict(result.trials,{seconds:5});
    fs.mkdirSync(OUTPUT,{recursive:true});
    fs.writeFileSync(path.join(OUTPUT,"sandbox-rehearsal.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
    const expected=result.verdict.state==="regression";
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, "## Trusted benchmark rehearsal\n\n"+(expected ?
        "Roblox enforced the canary boundaries and the intentional slowdown was detected." :
        "The intentional slowdown was not detected reliably.")+"\n");
    if(!expected)throw Error("Trusted rehearsal did not detect its intentional slowdown");
}

async function main(env = process.env) {
    if (process.argv[2] === "configured") {
        if (env.BENCHMARK_PROBE_ONLY === "true") {
            probeTarget(env.BENCHMARK_PROBE_TARGET);
            fs.appendFileSync(env.GITHUB_OUTPUT,"enabled=true\n");
            return;
        }
        if (!fs.existsSync(CONFIG)) {
            console.log("No PR benchmark configured; ordinary pull request validation remains available.");
            return;
        }
        config(JSON.parse(fs.readFileSync(CONFIG,"utf8")));
        fs.appendFileSync(env.GITHUB_OUTPUT,"enabled=true\ntrust="+Policy.mode()+"\n");
        return;
    }
    const sourceOnly = process.argv[2] === "source";
    const base = sourceOnly ? env.GITHUB_SHA : env.BENCHMARK_BASE;
    const head = sourceOnly ? env.GITHUB_SHA : env.BENCHMARK_HEAD;
    const pr = env.BENCHMARK_PR;
    if (!(sourceOnly ? ["push","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) : Policy.acceptedBenchmarkEvent(env)) || env.GITHUB_REF !== "refs/heads/"+env.CI_DEFAULT_BRANCH
        || env.GITHUB_SHA !== base || git("rev-parse","HEAD").toString().trim() !== base)
        throw Error("Expected reviewed benchmark from accepted source");
    const root = path.resolve("dependencies/managed/packages/ci-packages");
    if(process.argv[2]==="probe"){
        if(env.BENCHMARK_PROBE_ONLY!=="true")throw Error("Expected an explicit probe-only dispatch");
        return rehearse(probeTarget(env.BENCHMARK_PROBE_TARGET),root,env);
    }
    const settings = config(JSON.parse(fs.readFileSync(CONFIG,"utf8")));
    if (sourceOnly) {
        const bytes = model(settings,base,head,require(path.join(root,"roblox/model.cjs")),false,true);
        const {openBinary} = require(path.join(root,"benchmark/binary.cjs"));
        const session = await openBinary({env,destination:settings.destination,version:settings.placeVersion,
            maxTasks:settings.pairs,timeoutMs:51*60000,reportDiagnostics:true});
        // Run the same two isolated fixtures as the comparison. Both revisions are accepted
        // source here. Use the source sample in each task and retain the control measurement.
        const { trials, engine } = await paired(session,bytes,settings);
        const result = {version:1,scope:"source",head,repository:env.GITHUB_REPOSITORY,
            run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,started:session.started,engine,
            trials:trials.map(trial => ({...trial,samples:trial.samples.filter(sample => sample.side === "head"),
                control:trial.samples.find(sample => sample.side === "base")}))};
        const directory = "build/source-benchmark";
        fs.mkdirSync(directory,{recursive:true});
        fs.writeFileSync(path.join(directory,"result.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
        return;
    }
    if(!match(NUMBER,pr))throw Error("Expected an exact PR to measure");
    const policy=Policy.local();
    if(policy?.trust!=="repository-role")throw Error("Expected a role-gated benchmark policy");
    if(!exact(policy.thresholds,settings.metrics))throw Error("Regression thresholds must cover every configured metric");
    if(!match(SHA,base)||!match(SHA,head))throw Error("Expected exact benchmark commit IDs");
    const diff=git("diff","--name-only","--no-renames","-z",base+"..."+head,"--").toString().split("\0");
    if(diff.some(name=>protectedPath(name)||name===settings.harness))
        throw Error("PR changes to Actions inputs or the harness must be accepted before benchmarking");
    // The actual base and candidate must differ in the configured workload.
    if(!git("diff","--name-only","-z",base,head,"--",settings.source).length){
        if(process.argv[2]!=="prepare")throw Error("No change to the configured Roblox workload");
        fs.appendFileSync(env.GITHUB_STEP_SUMMARY,"No change to the configured Roblox workload.\n");
        return;
    }
    if(process.argv[2]==="prepare"){
        fs.appendFileSync(env.GITHUB_OUTPUT,"relevant=true\n");
        return;
    }
    const bytes = model(settings,base,head,require(path.join(root,"roblox/model.cjs")));
    const {openBinary} = require(path.join(root,"benchmark/binary.cjs"));
    // The pinned transport predates authorized workflow_run callers. The shared access job
    // and the recheck above it authorize the real event before this transport adapter is used.
    const transportEnv={...env,GITHUB_EVENT_NAME:"workflow_dispatch"};
    const session = await openBinary({env:transportEnv,destination:settings.destination,version:settings.placeVersion,
        maxTasks:settings.pairs,timeoutMs:51*60000});
    const result = {version:1,scope:"pr",base,head,pr,repository:env.GITHUB_REPOSITORY,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,started:session.started,...await paired(session,bytes,settings)};
    result.verdict=Policy.verdict(result.trials,policy.thresholds);
    fs.mkdirSync(OUTPUT,{recursive:true});
    fs.writeFileSync(path.join(OUTPUT,"result.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY,report(result));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = {config,order,script,parse,model,paired,summarize,report,rehearsalModel,probeTarget};
