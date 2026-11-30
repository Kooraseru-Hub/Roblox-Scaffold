"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"../..");
const workflow=name=>fs.readFileSync(path.join(root,".github/workflows",name+".yml"),"utf8");
test("all Cloudflare preview transports use the shared secret without changing the internal environment contract",()=>{
 for(const name of ["review","preview","retire"]){
  const source=workflow(name);
  assert.match(source,/CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_PAGES_API_TOKEN \}\}/);
  assert.match(source,/CLOUDFLARE_ACCOUNT_ID: \$\{\{ vars\.CLOUDFLARE_ACCOUNT_ID \}\}/);
  assert.doesNotMatch(source,/secrets\.CLOUDFLARE_API_TOKEN\b/);
 }
});
test("the PR build does not receive publication credentials and only trusted default-branch CI verifies the App",()=>{
 const review=workflow("review");
 const job=review.split("\n  shared-app:\n")[1].split("\n  resolve:\n")[0];
 for(const condition of ["workflow_run.event == 'push'","workflow_run.conclusion == 'success'","workflow_run.head_branch == github.event.repository.default_branch","workflow_run.head_repository.full_name == github.repository"])assert.ok(job.includes(condition));
 assert.match(job,/APP_PRIVATE_KEY: \$\{\{ secrets\.APP_PRIVATE_KEY \}\}/);
 assert.match(job,/verifyProjectHost/);
 assert.match(job,/CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_PAGES_API_TOKEN \}\}/);
 assert.match(job,/APP_ID: \$\{\{ vars\.APP_ID \}\}/);
 assert.doesNotMatch(workflow("ci"),/secrets\.(APP_PRIVATE_KEY|CLOUDFLARE_PAGES_API_TOKEN)/);
 assert.match(review,/GH_TOKEN: \$\{\{ github\.token \}\}/);
});
test("manual and automatic preview builds use the same shared documentation renderer",()=>{
 for(const name of ["ci","preview"])assert.match(workflow(name),/node dependencies\/managed\/packages\/documentation\/build\/renderer\/build\.cjs/);
});
