"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {generateKeyPairSync,verify}=require("node:crypto");
const {appJWT,verifyApp}=require("./sharedApp.cjs");
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const id="42",repo="Example/Template",repoId=17;
const options={appId:id,privateKey,repository:repo,repositoryId:repoId};
test("signed App JWT has a short lifetime and the configured issuer",()=>{
  const jwt=appJWT(id,privateKey,1000),[head,payload,sig]=jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(payload,"base64url")),{iat:940,exp:1480,iss:id});
  assert.ok(verify("RSA-SHA256",Buffer.from(head+"."+payload),publicKey,Buffer.from(sig,"base64url")));
});
function fixture({owner="Example",repository=repo,permissions={metadata:"read"}}={}){
  const calls=[];
  const request=async(url,options)=>{
    assert.equal(new URL(url).origin,"https://api.github.com");
    const route=new URL(url).pathname;calls.push([options.method,route]);
    if(route==="/app")return Response.json({id:42,owner:{login:owner}});
    if(route==="/repos/"+repo+"/installation")return Response.json({id:99,app_id:42,account:{login:"Example"},suspended_at:null});
    if(route==="/app/installations/99/access_tokens"){
      assert.deepEqual(JSON.parse(options.body),{repository_ids:[17],permissions:{metadata:"read"}});
      return Response.json({token:"test-installation-token",permissions});
    }
    assert.equal(options.headers.Authorization,"Bearer test-installation-token");
    if(route==="/installation/repositories")return Response.json({total_count:1,repositories:[{id:17,full_name:repository}]});
    assert.equal(route,"/installation/token");assert.equal(options.method,"DELETE");
    return new Response(null,{status:204});
  };
  return {request,calls};
}
test("validates owner, installation and single-repository read-only token, then revokes",async()=>{
  const f=fixture();assert.deepEqual(await verifyApp(options,f.request),{appId:id,repository:repo});
  assert.deepEqual(f.calls.at(-1),["DELETE","/installation/token"]);
});
test("rejects the old or unrelated App before minting a token",async()=>{
  const f=fixture({owner:"Other"});await assert.rejects(verifyApp(options,f.request),/not owned/);assert.equal(f.calls.length,1);
});
test("revokes tokens on unexpected permissions or incorrect repository",async()=>{
  for(const f of [fixture({permissions:{metadata:"read",contents:"write"}}),fixture({repository:"Example/Other"})]){
    await assert.rejects(verifyApp(options,f.request),/Unexpected|not limited/);
    assert.deepEqual(f.calls.at(-1),["DELETE","/installation/token"]);
  }
});
