"use strict";
const fs=require("node:fs"),path=require("node:path"),test=require("node:test"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../../../../.."),output=path.join(root,"build/github/pages");
const config=require(path.join(root,"config/publishing/pages/main.json"));
const read=route=>fs.readFileSync(path.join(output,route,"index.html"),"utf8");
test("native article, API index, reference and release notes exist in each locale",()=>{
 for(const locale of config.locales){
  const base=locale==="en"?"":locale.toLowerCase()+"/";
  for(const route of ["","reference","reference-example","release-notes"])assert.match(read(base+route),/docs-project-brand/);
  assert.match(read(base+"reference"),/data-docs-layout="index"/);
  assert.match(read(base+"reference-example"),/data-api-summary/);
 }
 const records=fs.readdirSync(path.join(root,"releases"),{withFileTypes:true}).filter(e=>e.isDirectory());
 if(!records.length)assert.match(read("release-notes"),/No releases have been authored yet/);
 assert.equal(fs.existsSync(path.join(output,"repository","README","index.html")),false);
});
