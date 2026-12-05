"use strict";
const { github } = require("../workflows/retry-read.cjs");
const Badge=require("../reporting/badges.cjs");

const {esc,centered,badge,table}=require("../reporting/summary-ui.cjs");
const MARKER = "<!-- template-ci:documentation-preview:v1 -->";
const SHA = /^[a-f0-9]{40}$/;
function owned(comment, appSlug = "") {
  if (!Number.isSafeInteger(comment?.id) || typeof comment.body !== "string" || !comment.body.includes(MARKER)) return false;
  if (!appSlug) return comment.user?.id === 41898282;
  return /^[a-z0-9][a-z0-9-]*$/i.test(appSlug) &&
    comment.user?.type === "Bot" && comment.user?.login?.toLowerCase() === (appSlug + "[bot]").toLowerCase();
}
function deployed(body, repository, sha) {
  if (!body || !SHA.test(sha)) return null;
  const revision = body.match(/\*\*Revision:\*\* \[[a-f0-9]{12}\]\((https:\/\/github\.com\/[^)]+)\)/);
  const link = body.match(/\*\*Website:\*\* \[Open preview\]\((https:\/\/[a-z0-9.-]+\.pages\.dev\/[A-Za-z0-9._~/-]*)\)/);
  return revision?.[1] === "https://github.com/" + repository + "/commit/" + sha && link ? link[1] : null;
}
function render({repository,pr,sha,status,run,preview,reviewResult,previewResult,failedJobs=[],jobs=[],artifacts=[],theme}) {
 const base="https://github.com/"+repository,runURL=run?base+"/actions/runs/"+run:null;
 const outcome={pending:["pending","warning.1","lu:Clock"],success:["all good","success.1","lu:Check"],failure:["failed","failure.1","lu:X"]}[status];
 const badges=[badge(theme,"CI",...outcome,runURL)];
 if(runURL){badges.push(badge(theme,"actions","what happened","workflow.1","githubactions",runURL));if(artifacts.some(a=>a&&!a.expired))badges.push(badge(theme,"artifacts","the evidence","workflow.2","lu:Package",runURL+"#artifacts"));}
 const rows=[MARKER,'<h2 align="center">Pull Request Summary</h2>',"","### Summary",""];
 if(/^[1-9][0-9]*$/.test(pr||"")){
  const url=base+"/pull/"+pr;
  rows.push(centered([
   badge(theme,"PR","overview","workflow.1","github",url),
   badge(theme,"files","changed","workflow.3","lu:Files",url+"/files"),
   badge(theme,"PR","commits","workflow.4","lu:GitCommitHorizontal",url+"/commits"),
  ]));
 }
 rows.push("","<!-- **Revision:** ["+sha.slice(0,12)+"]("+base+"/commit/"+sha+") -->",
  "<!-- **CI:** "+({pending:"Pending",success:"Passed",failure:"Failed"}[status])+" -->",
  "","### Validation","",centered(badges),"");
 const resultSlot={success:"success.1",failure:"failure.1",skipped:"warning.4",cancelled:"failure.4"};
 const tableRows=jobs.filter(j=>j&&typeof j.name==="string"&&Object.hasOwn(resultSlot,j.conclusion)).map(j=>[
  ["left",esc(j.name)],
  ["center",badge(theme,"status",j.conclusion==="success"?"passed":j.conclusion,resultSlot[j.conclusion],
   j.conclusion==="success"?"lu:Check":j.conclusion==="failure"?"lu:X":"lu:Clock")],
 ]);
 if(tableRows.length)rows.push(table(["Check","Status"],tableRows));
 else rows.push(status==="pending"?"Pending validation.":"See workflow results for validation details.");
 const files=artifacts.filter(a=>a&&!a.expired&&Number.isSafeInteger(a.id)&&a.id>0&&typeof a.name==="string");
 if(runURL&&files.length)rows.push("",table(["Artifact","Size"],files.map(a=>[
  ["center",badge(theme,"download",a.name.slice(0,80),"workflow.2","lu:Package",runURL+"/artifacts/"+a.id)],
  ["right",Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>=0?Math.ceil(a.size_in_bytes/1024)+" KiB":"?" ],
 ])));
 if(preview||previewResult==="failure"){
  rows.push("","### Documentation preview","");
  if(previewResult==="failure")rows.push("> [!WARNING]\n> Deployment failed. Inspect the PR Follow-up workflow.");
  else rows.push("<!-- **Website:** [Open preview]("+preview+") -->",centered([badge(theme,"documentation","go look at it","documentation.2","outline",preview)]));
 }
 if(status==="failure"||reviewResult==="failure"||previewResult==="failure"){
  rows.push("","### Required actions","","> [!WARNING]\n> Address failed checks and any unresolved inline review findings.");
  if(failedJobs.length)rows.push("> Failed jobs: "+failedJobs.map(name=>"`"+name.replace(/[^A-Za-z0-9 _.,():/-]/g," ").slice(0,160)+"`").join(", ")+".");
  if(reviewResult==="failure")rows.push("> Automated review failed; inspect the PR Results workflow.");
  if(previewResult==="failure")rows.push("> Investigate the preview deployment failure.");
 }
 return rows.join("\n").replace(/—/g,"–").replace(/·/g,",");
}
async function sync({repository,pr,sha,status,run,reviewResult,previewResult,theme,appSlug='',legacyToken,readToken},request) {
  if(!/^[\w.-]+\/[\w.-]+$/.test(repository)||!/^\d+$/.test(pr)||!SHA.test(sha)||
    !["pending","success","failure"].includes(status)||(run&&!/^\d+$/.test(run)))throw Error("Invalid PR summary context");
  const base="/repos/"+repository;
  const current=async()=>{const p=await request("GET",base+"/pulls/"+pr);return p.state==="open"&&p.head.sha===sha&&p.base.repo.full_name===repository?p:null;};
  if(!await current())return;
  const list=await request("GET",base+"/issues/"+pr+"/comments?per_page=100",undefined,true);
  if(appSlug&&!/^[a-z0-9][a-z0-9-]*$/i.test(appSlug))throw Error("Invalid feedback App identity");
  const previous=list.find(comment=>owned(comment,appSlug));
  const legacy=appSlug?list.find(comment=>owned(comment)):undefined;
  if(legacy&&!legacyToken)throw Error("Missing legacy bot token for summary migration");
  const prior=previous||legacy;
  const preview=deployed(prior?.body,repository,sha);
  // Never regress a completed summary when intake is delayed, including migration.
  const preserve=status==="pending"&&prior?.body.includes("/commit/"+sha+")")&&/\*\*CI:\*\* (Passed|Failed)/.test(prior?.body||"");
  const failedJobs=[],jobs=[],artifacts=[];
  if(status!=="pending"&&run){
    const pages=await request("GET",base+"/actions/runs/"+run+"/jobs?per_page=100",undefined,true,readToken);
    try {
      const inventory=await request("GET",base+"/actions/runs/"+run+"/artifacts?per_page=100",undefined,true,readToken);
      for(const item of inventory.flatMap(page=>page.artifacts||[]))artifacts.push(item);
    }catch{console.warn("::warning::Artifact inventory unavailable; summary retains validation status without artifact links");}
    for(const item of pages.flatMap(page=>page.jobs||[])){jobs.push(item);if(item.conclusion==="failure"&&typeof item.name==="string")failedJobs.push(item.name);}
  }
  const generated=preserve?prior.body:render({repository,pr,sha,status,run,preview,reviewResult,previewResult,failedJobs,jobs,artifacts,theme:theme||await Badge.load(repository)});
  const active=await current();
  if(!active)return;
  const baseSha=active.base.sha;
  const component = require("node:path").resolve("build/benchmark-template/.github/components/quality/benchmark/feedback.cjs");
  const body = require("node:fs").existsSync(component) ?
    require(component).restore(generated,prior?.body,sha,baseSha) : generated;
  if(previous){
    if(previous.body!==body)await request("PATCH",base+"/issues/comments/"+previous.id,{body});
  }else{
    const created=await request("POST",base+"/issues/"+pr+"/comments",{body});
    if(appSlug&&!owned(created,appSlug))throw Error("GitHub did not confirm the expected feedback App author");
  }
  // Comment authors cannot be changed. Remove only the verified legacy note,
  // after its App-authored replacement is present.
  if(legacy&&await current())await request("DELETE",base+"/issues/comments/"+legacy.id,undefined,false,legacyToken);
}
function api(method,endpoint,body,paginate=false,token){
  const args=["api","--method",method,endpoint,...(paginate?["--paginate","--slurp"]:[]),...(body?["--input","-"]:[])];
  const output=github(args,{encoding:"utf8",input:body?JSON.stringify(body):undefined,timeout:45000,maxBuffer:8*1024*1024,env:token?{...process.env,GH_TOKEN:token}:process.env});
  const result=output.trim()?JSON.parse(output):null;
  return paginate?result.flat():result;
}
module.exports={sync,render,deployed,owned,api};
if(require.main===module){
  const appSlug=process.env.SUMMARY_APP_SLUG;
  if(!appSlug){console.error("Missing authenticated feedback App identity");process.exitCode=1;}
  else sync({repository:process.env.GITHUB_REPOSITORY,pr:process.env.PR_NUMBER,sha:process.env.REQUEST_SHA,status:process.env.CI_STATUS,run:process.env.CI_RUN_ID,reviewResult:process.env.REVIEW_RESULT,previewResult:process.env.PREVIEW_RESULT,appSlug,legacyToken:process.env.GH_LEGACY_TOKEN,readToken:process.env.GH_READ_TOKEN},api).catch(e=>{console.error(e.message);process.exitCode=1});
}
