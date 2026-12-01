"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {render}=require("./execution.cjs");
const style={...require("../../../../config/reports/style.json"),organization:require("../../../../tests/ci/fixtures/badge-theme.json")};
const template=fs.readFileSync("config/reports/execution.md","utf8");
test("organization-themed report only links downloadable artifacts",()=>{
 const config={title:"Action summary",jobs:{retire:{label:"Retire",jobName:"retire preview"}}};
 const base={repository:"owner/project",runId:1,sha:"a".repeat(40),needs:{retire:{result:"success"}}};
 for(const artifacts of [[],[{name:"expired",expired:true}],[null]])assert.doesNotMatch(render(config,style,template,{...base,artifacts}),/#artifacts|the evidence/);
 const result=render(config,style,template,{...base,artifacts:[{name:"live",expired:false}]});
 assert.equal((result.match(/#artifacts/g)||[]).length,1);assert.match(result,/<h2>/);assert.match(result,/<table align="center">/);assert.doesNotMatch(result,/Registry|<h1/);
});
