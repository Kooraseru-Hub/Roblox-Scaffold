"use strict";
const fs = require("node:fs");
const Chart = require("./chart.cjs");
const Badge = require("../reporting/badges.cjs");
const {badge,centered,table} = require("../reporting/summary-ui.cjs");
const SHA = /^[a-f0-9]{40}$/;
const ID = /^[1-9][0-9]{0,19}$/;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const START = "<!-- scaffold-pr-benchmark:v1 ";
const END = "<!-- /scaffold-pr-benchmark -->";
const marker = /<!-- scaffold-pr-benchmark:v1 ([a-f0-9]{40}) ([a-f0-9]{40}) ([1-9][0-9]{0,19}) -->[\s\S]*?<!-- \/scaffold-pr-benchmark -->/;
const input = {base:"BENCHMARK_BASE",head:"BENCHMARK_HEAD",repository:"GITHUB_REPOSITORY",pr:"BENCHMARK_PR",run:"GITHUB_RUN_ID"};

function strip(body) { return (body || "").replace(marker, "").trimEnd(); }
function stored(body,head,base) {
    const match = marker.exec(body || "");
    return match && match[1] === head && match[2] === base ? match[3] : null;
}
function measurements(receipt) {
    const rows=receipt?.metrics;
    if(receipt?.trials?.length!==4||!["pass","regression","inconclusive"].includes(receipt.verdict?.state)
        ||typeof receipt.engine!=="string"||!/^[0-9A-Za-z._-]{1,100}$/.test(receipt.engine)
        ||!Array.isArray(rows)||rows.length<1||rows.length>24
        ||rows.some(row=>typeof row?.metric!=="string"||!/^[a-z][a-z0-9_.-]{0,39}$/.test(row.metric)
            ||![row.ratio,row.baseFirst,row.headFirst].every(x=>Number.isFinite(x)&&x>0)))return [];
    const fmt=n=>n.toPrecision(4)+"×";
    return [
        "**"+{pass:"Passed",regression:"Regression detected",inconclusive:"Inconclusive"}[receipt.verdict.state]+
            "** · Roblox Engine `"+receipt.engine+"` · 4 paired tasks",
        "",
        table(["Metric","Candidate / base","Base first","Candidate first"],rows.map(row=>[
            ["left",row.metric],["right",fmt(row.ratio)],["right",fmt(row.baseFirst)],["right",fmt(row.headFirst)],
        ])),
        "",
    ];
}
function insert(body, fragment) {
    const clean = strip(body);
    const boundary = /^#{2,3} Validation$/m.exec(clean);
    if (!fragment) return clean;
    return boundary ? clean.slice(0,boundary.index).trimEnd()+"\n\n"+fragment+"\n\n"+clean.slice(boundary.index) :
        clean+"\n\n"+fragment;
}
function restore(body,prior,head,base) {
    const match=marker.exec(prior||"");
    return insert(body,match&&match[1]===head&&match[2]===base&&match[0].length<=16000?match[0]:"");
}
function section({head,base,run,repository,repositoryId,pr,receipt,theme,historical=false,artifact,image}) {
    if (!SHA.test(head || "") || !SHA.test(base || "") || !ID.test(run || "") || !REPO.test(repository || "")) return "";
    const url = "https://github.com/"+repository+"/actions/runs/"+run;
    const verdict = {
        pass:["passed","success.1","lu:Check"],
        regression:["regression detected","failure.1","lu:X"],
        inconclusive:["inconclusive","warning.1","lu:Clock"],
    }[receipt?.verdict?.state] ?? ["complete","workflow.1","lu:Clock"];
    const buttons = [badge(theme,"benchmark",...verdict,url),badge(theme,"actions","Roblox run","workflow.1","githubactions",url)];
    if(ID.test(String(artifact??"")))buttons.push(badge(theme,"artifacts","benchmark outputs","workflow.2","lu:Package",url+"#artifacts"));
    return [
        START+head+" "+base+" "+run+" -->",
        "### Benchmark Results",
        "",
        centered(buttons),
        "",
        ...(historical ? ["**Historical comparison:** the accepted base has changed since this run.",""] : []),
        ...measurements(receipt),
        ...(Chart.imageAddress(image,{repository,repositoryId,pr,head,run})?
            ['<p align="center"><img width="100%" alt="Paired Roblox benchmark chart" src="'+image+'"></p>',""]:[]),
        "Base `"+base.slice(0,12)+"`, candidate `"+head.slice(0,12)+"`.",
        ...(ID.test(String(artifact??""))?["",table(["Artifact","Contents"],[[
            ["center",badge(theme,"download","paired comparison","workflow.2","lu:Package",url+"/artifacts/"+artifact)],
            ["left",receipt?.chart==="comparison.svg"?"Raw timings, comparison report, and SVG chart":"Raw timings and comparison report"],
        ]])]:[]),
        END,
    ].join("\n");
}
function decorate(body,context) { return insert(body,section(context)); }
function current(p,context,branch) {
    return p?.state === "open" && p.base?.sha === context.base && p.head?.sha === context.head
        && p.base?.ref === branch && p.base?.repo?.full_name === context.repository && p.head?.repo?.full_name === context.repository;
}
async function publish(context,branch,slug,receipt,api,owned,readToken,theme) {
    if (!receipt || receipt.version !== 1 || !Object.keys(input).every(k => receipt[k] === context[k])
        || !ID.test(context.pr || "") || !/^[a-z0-9][a-z0-9-]*$/i.test(slug || "") || !SHA.test(context.base||"") || !SHA.test(context.head||"") || !ID.test(context.run||"") || !REPO.test(context.repository||""))
        throw Error("Unexpected paired benchmark receipt");
    const base = "/repos/"+context.repository;
    const isCurrent = async () => current(await api("GET",base+"/pulls/"+context.pr,undefined,false,readToken),context,branch);
    if (!await isCurrent()) throw Error("Benchmark pair is no longer current");
    const comments = await api("GET",base+"/issues/"+context.pr+"/comments?per_page=100",undefined,true,readToken);
    const revision = "/"+context.repository+"/commit/"+context.head+")";
    const summary = comments.find(c => owned(c,slug) && c.body.includes(revision));
    if (!summary) {
        console.log("No current bot-owned PR summary; comparison remains available on the workflow run.");
        return;
    }
    if (!await isCurrent()) throw Error("Benchmark pair changed before feedback");
    const body = decorate(summary.body,{...context,receipt,theme:theme||await Badge.load(context.repository)});
    if (body !== summary.body) await api("PATCH",base+"/issues/comments/"+summary.id,{body});
}
module.exports = {stored,section,strip,decorate,current,publish,restore};
if (require.main === module) {
    const env = process.env;
    const context = Object.fromEntries(Object.entries(input).map(([k,v]) => [k,env[v]]));
    context.artifact=env.BENCHMARK_ARTIFACT;
    context.image=env.BENCHMARK_IMAGE;
    context.repositoryId=env.GITHUB_REPOSITORY_ID;
    const {api,owned} = require("../code-review/summary.cjs");
    Promise.resolve().then(() => publish(context,env.CI_DEFAULT_BRANCH,env.BENCHMARK_APP,
        JSON.parse(fs.readFileSync("build/pr-benchmark/result.json","utf8")),api,owned,env.GH_READ_TOKEN))
        .catch(e => { console.error(e.message); process.exitCode = 1; });
}
