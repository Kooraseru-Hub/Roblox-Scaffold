"use strict";
// Exercise real package/branch/release builders in an isolated, hostless Git checkout.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../../../..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"template-consumer-"));
const fixture=path.join(temp,"workspace");
const {repositoryIdentity}=require("../../governance/branches/build/readmeInventory.cjs");
const owner=repositoryIdentity().split("/")[0];
const repository=owner+"/ci-portability-fixture";
const env={...process.env,GITHUB_REPOSITORY:repository};
function git(cwd,args){return execFileSync("git",args,{cwd,env,encoding:"utf8",timeout:60000});}
function run(command,args){return execFileSync(command,args,{cwd:fixture,env,encoding:"utf8",timeout:240000,stdio:["ignore","pipe","inherit"]});}
function write(relative,value){
 const file=path.join(fixture,relative);
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,value);
}
function reset(relative){fs.rmSync(path.join(fixture,relative),{recursive:true,force:true});}
function read(relative){return JSON.parse(fs.readFileSync(path.join(fixture,relative),"utf8"));}
try{
 git(root,["worktree","add","--detach",fixture,"HEAD"]);
 // Replace only the disposable checkout's authored inputs; never the real project.
 for(const p of ["source","config/branches","config/publishing/packages","releases","content/docs/repository","content/images/badges"])reset(p);
 write("source/Library.luau","--!strict\nreturn table.freeze({ value = 42 })\n");
 write("config/branches/main.toml",'[branch]\nsource = ["source/**"]\n');
 write("config/publishing/releases/settings.json",JSON.stringify({release:{on_existing:"skip",source:"HEAD",assets:["source/Library.luau"],format:"semver",prerelease_identifier:"pre",allow_build_metadata:false}}));
 write("releases/0.1.0/release.json",JSON.stringify({version:"0.1.0",sequence:1,prerelease:false,previous_tag:"beginning",notes:"notes.md"}));
 write("releases/0.1.0/notes.md","Initial fixture release.\n");
 write("content/docs/repository/README.md",'<h1>{{project.name}}</h1>\n<a href="https://github.com/{{project.repository}}/stargazers"><img alt="Stars" src="{{readme.image.stars}}"></a>\n');
 write("content/images/badges/sources.json",JSON.stringify({stars:{label:"stars",slot:"community.2",icon:"lu:Star",github:{label:"stars",metric:"stars"}}}));
 git(fixture,["add","-A"]);
 git(fixture,["-c","user.name=CI fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","--no-verify","-m","Independent hostless consumer specimen"]);
 const sha=git(fixture,["rev-parse","HEAD"]).trim();
 assert.deepEqual(JSON.parse(run(process.execPath,[".github/components/quality/workflows/hosts.cjs"])),[]);
 run(process.execPath,["dependencies/packages/core/dependencyLoader/index.ts","--only","luau.lute,tools.ciPackages"]);
 const lute=path.join(fixture,"dependencies/managed/bin/lute",process.platform==="win32"?"lute.exe":"lute");
 for(const p of ["distribution/packages/build","distribution/releases/build","governance/branches/build"]){
  process.stdout.write(run(lute,["run",".github/components/"+p+"/run.luau"]));
 }
 assert.deepEqual(read("build/github/packages/index.json").packages,[]);
 const releases=read("build/github/releases/index.json").releases;
 assert.equal(releases.length,1);
 assert.deepEqual(releases[0].assets.map(asset=>asset.name),["Library.luau"]);
 assert.deepEqual(fs.readFileSync(path.join(fixture,releases[0].assets[0].path)),
  fs.readFileSync(path.join(fixture,"source/Library.luau")));
 const readme=fs.readFileSync(path.join(fixture,"build/github/branches/main/README.md"),"utf8");
 assert.ok(readme.includes("github.com/"+repository+"/stargazers"));
 assert.ok(readme.includes("/github/"+repository+"/stars.svg"));
 assert.ok(!readme.includes("{{"));
 assert.ok(fs.existsSync(path.join(fixture,"build/github/branches/main/source/Library.luau")));
 console.log("Independent hostless consumer: "+repository+" at "+sha+" passed branch, package and release staging");
}finally{
 if(fs.existsSync(fixture))git(root,["worktree","remove","--force",fixture]);
 fs.rmSync(temp,{recursive:true,force:true});
}
