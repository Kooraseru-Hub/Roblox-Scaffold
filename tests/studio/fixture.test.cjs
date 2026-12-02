const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("./build.cjs");
const {validate}=require("../../.github/components/source/build/archive.cjs");
test("builds local Studio fixtures",()=>{const out=path.resolve("build/artifacts/tests/studio");build(out);assert.match(fs.readFileSync(path.join(out,"Project.rbxlx"),"utf8"),/class="ModuleScript"/);});
test("rejects unsafe model source",()=>{assert.throws(()=>validate({name:"Example",sources:["../bad"]}));});

const {mountedSources}=require("../../dependencies/packages/checks/preflightChecker/robloxSources.cjs");
test("Roblox analyzer membership follows generated mounted module paths",()=>{
    const root=path.resolve(".");
    const map={className:"DataModel",children:[{className:"ReplicatedStorage",children:[
        {className:"ModuleScript",filePaths:["source/Independent/init.luau"],children:[{className:"ModuleScript",filePaths:["source/Independent/Child.luau"]}]},
        {className:"Folder",children:[{className:"ModuleScript",filePaths:["tests/probes/Test.luau"]}]}
    ]}]};
    const files=mountedSources(map,root);
    assert.deepEqual([...files],[path.join(root,"source/Independent/init.luau"),path.join(root,"source/Independent/Child.luau"),path.join(root,"tests/probes/Test.luau")]);
    assert.equal(files.has(path.join(root,"dependencies/packages/tool.luau")),false);
    assert.throws(()=>mountedSources({className:"DataModel",children:[{className:"ModuleScript",filePaths:["../escape.luau"]}]},root));
});
