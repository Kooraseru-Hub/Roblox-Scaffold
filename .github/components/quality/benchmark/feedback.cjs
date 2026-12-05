"use strict";
const fs = require("node:fs");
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
        "| Metric | Candidate / base | Base first | Candidate first |",
        "| --- | ---: | ---: | ---: |",
        ...rows.map(row=>"| "+row.metric+" | "+fmt(row.ratio)+" | "+fmt(row.baseFirst)+" | "+fmt(row.headFirst)+" |"),
        "",
    ];
}
function restore(body,prior,head,base) {
    const match=marker.exec(prior||"");
    return match&&match[1]===head&&match[2]===base&&match[0].length<=8000?
        strip(body)+"\n\n"+match[0]:strip(body);
}
function section({head,base,run,repository,receipt}) {
    if (!SHA.test(head || "") || !SHA.test(base || "") || !ID.test(run || "") || !REPO.test(repository || "")) return "";
    const url = "https://github.com/"+repository+"/actions/runs/"+run;
    return [
        START+head+" "+base+" "+run+" -->",
        "## PR benchmark",
        "",
        ...measurements(receipt),
        "[Paired results and raw samples]("+url+"#artifacts) · Base `"+base.slice(0,12)+"`, candidate `"+head.slice(0,12)+"`.",
        END,
    ].join("\n");
}
function decorate(body,context) {
    const next = section(context);
    const clean = strip(body);
    return next ? clean+"\n\n"+next : clean;
}
function current(p,context,branch) {
    return p?.state === "open" && p.base?.sha === context.base && p.head?.sha === context.head
        && p.base?.ref === branch && p.base?.repo?.full_name === context.repository && p.head?.repo?.full_name === context.repository;
}
async function publish(context,branch,slug,receipt,api,owned,readToken) {
    if (!receipt || receipt.version !== 1 || !Object.keys(input).every(k => receipt[k] === context[k])
        || !ID.test(context.pr || "") || !/^[a-z0-9][a-z0-9-]*$/i.test(slug || "") || !section(context))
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
    const body = decorate(summary.body,{...context,receipt});
    if (body !== summary.body) await api("PATCH",base+"/issues/comments/"+summary.id,{body});
}
module.exports = {stored,section,strip,decorate,current,publish,restore};
if (require.main === module) {
    const env = process.env;
    const context = Object.fromEntries(Object.entries(input).map(([k,v]) => [k,env[v]]));
    const {api,owned} = require("../code-review/summary.cjs");
    Promise.resolve().then(() => publish(context,env.CI_DEFAULT_BRANCH,env.BENCHMARK_APP,
        JSON.parse(fs.readFileSync("build/pr-benchmark/result.json","utf8")),api,owned,env.GH_READ_TOKEN))
        .catch(e => { console.error(e.message); process.exitCode = 1; });
}
