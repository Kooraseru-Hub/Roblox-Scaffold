"use strict";
const {sign}=require("node:crypto");
const check=(condition,message)=>{if(!condition)throw Error(message);};
const positive=value=>Number.isSafeInteger(value)&&value>0;
const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
function appJWT(id,key,now=Math.floor(Date.now()/1000)){
  check(/^[1-9][0-9]*$/.test(id||"")&&key,"Missing APP_ID or APP_PRIVATE_KEY");
  const message=encode({alg:"RS256",typ:"JWT"})+"."+encode({iat:now-60,exp:now+480,iss:id});
  return message+"."+sign("RSA-SHA256",Buffer.from(message),key).toString("base64url");
}
async function verifyApp({appId,privateKey,repository,repositoryId},request=fetch){
  check(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository||"")&&positive(Number(repositoryId)),"Invalid repository identity");
  const [owner]=repository.split("/");
  const jwt=appJWT(appId,privateKey);
  async function api(method,route,token,body){
    const response=await request("https://api.github.com"+route,{
      method,redirect:"error",headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(body?{"Content-Type":"application/json"}:{})},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)
    });
    check(response.ok,"GitHub App authentication: "+method+" "+route+" returned HTTP "+response.status);
    return response.status===204?null:response.json();
  }
  const app=await api("GET","/app",jwt);
  check(String(app.id)===appId&&app.owner?.login?.toLowerCase()===owner.toLowerCase(),"Configured App is not owned by the current repository owner");
  const installation=await api("GET","/repos/"+repository+"/installation",jwt);
  check(positive(installation.id)&&String(installation.app_id)===appId&&installation.account?.login?.toLowerCase()===owner.toLowerCase()&&!installation.suspended_at,"App installation does not authorize this repository owner");
  const minted=await api("POST","/app/installations/"+installation.id+"/access_tokens",jwt,{repository_ids:[Number(repositoryId)],permissions:{metadata:"read"}});
  check(typeof minted.token==="string"&&minted.token.length>0,"Installation token missing");
  try{
    check(minted.permissions?.metadata==="read"&&Object.keys(minted.permissions).every(key=>key==="metadata"),"Unexpected installation token permissions");
    const list=await api("GET","/installation/repositories?per_page=100",minted.token);
    check(list.total_count===1&&list.repositories?.length===1&&String(list.repositories[0].id)===String(repositoryId)&&list.repositories[0].full_name?.toLowerCase()===repository.toLowerCase(),"Installation token is not limited to the current repository");
  }finally{
    await api("DELETE","/installation/token",minted.token);
  }
  return {appId,repository};
}
if(require.main===module){
  const env=process.env;
  if(env.GITHUB_ACTIONS!=="true"||env.GITHUB_EVENT_NAME!=="workflow_run"||env.GITHUB_REF!=="refs/heads/"+env.CI_DEFAULT_BRANCH){
    console.error("Shared App verification requires a trusted default-branch workflow_run");process.exitCode=1;
  }else verifyApp({appId:env.APP_ID,privateKey:env.APP_PRIVATE_KEY,repository:env.GITHUB_REPOSITORY,repositoryId:env.GITHUB_REPOSITORY_ID})
    .then(()=>console.log("Organization App verified: repository-scoped metadata token issued and revoked"))
    .catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={appJWT,verifyApp};
