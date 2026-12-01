"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {hosts,matrix}=require("./hosts.cjs");
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-hosts-"));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(relative,content)=>{const file=path.join(root,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);};
 return {root,write};
}
test("host matrix derives every test from the real host contracts",()=>{
 const entries=matrix();
 assert.deepEqual(entries.map(x=>x.id),hosts());
 for(const entry of entries){
  assert.equal(entry.file,entry.id+".exe");
  assert.equal(entry.expected[0],"Hello from the shared C application!");
  assert.equal(entry.expected.length,2);
 }
});
test("pure libraries need no host matrix, including when the optional directory is absent",t=>{
 const {root,write}=fixture(t);
 assert.deepEqual(matrix(root),[]);
 write("source/hosts/.gitkeep","");
 assert.deepEqual(matrix(root),[]);
});
test("a new host identity is discovered without editing the workflow; malformed hosts fail",t=>{
 const {root,write}=fixture(t);
 write("source/hosts/new-target/host.toml",'artifacts = ["build/artifacts/application/new-target.exe"]\ntest_runner = "windows-latest"\ntest_expected = "new test"\n');
 assert.throws(()=>matrix(root),/Incomplete host contract/);
 write("source/hosts/new-target/init.luau","return {}");
 assert.deepEqual(matrix(root),[{id:"new-target",runner:"windows-latest",file:"new-target.exe",expected:["Hello from the shared C application!","new test"]}]);
 write("source/hosts/new-target/host.toml",'artifacts = ["build/artifacts/application/new-target.exe"]\ntest_runner = "invalid"\ntest_expected = "new test"\n');
 assert.throws(()=>matrix(root),/Invalid native test runner/);
});
