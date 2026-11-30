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
 assert.match(job,/uses: actions\/create-github-app-token@[a-f0-9]{40}/);
 assert.match(job,/private-key: \$\{\{ secrets\.APP_PRIVATE_KEY \}\}/);
 assert.match(job,/permission-metadata: read/);
 assert.match(job,/gh api \/installation\/repositories/);
 assert.match(job,/verifyProjectHost/);
 assert.match(job,/CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_PAGES_API_TOKEN \}\}/);
 assert.match(job,/app-id: \$\{\{ vars\.APP_ID \}\}/);
 assert.doesNotMatch(workflow("ci"),/secrets\.(APP_PRIVATE_KEY|CLOUDFLARE_PAGES_API_TOKEN)/);
 assert.match(review,/GH_TOKEN: \$\{\{ github\.token \}\}/);
});
test("manual and automatic preview builds use the same shared documentation renderer",()=>{
 for(const name of ["ci","preview"])assert.match(workflow(name),/node dependencies\/managed\/packages\/documentation\/build\/renderer\/build\.cjs/);
});

test("trusted inline reviews use scoped App authentication and the authenticated bot slug",()=>{
 const source=workflow("review").split("\n  review:\n")[1].split("\n  preview:\n")[0];
 assert.match(source,/uses: actions\/create-github-app-token@[a-f0-9]{40}/);
 assert.match(source,/permission-actions: read/);
 assert.match(source,/permission-contents: read/);
 assert.match(source,/permission-pull-requests: write/);
 assert.match(source,/GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
 assert.match(source,/REVIEW_APP_SLUG: \$\{\{ steps\.app\.outputs\.app-slug \}\}/);
 assert.doesNotMatch(source,/skip-token-revoke: true/);
 assert.doesNotMatch(source,/^\s+(owner|repositories):/m);
 assert.doesNotMatch(workflow("ci"),/create-github-app-token/);
});
