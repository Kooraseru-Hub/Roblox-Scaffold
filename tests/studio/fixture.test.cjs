const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("./build.cjs");
const {validate}=require("../../.github/components/source/build/archive.cjs");
test("builds local Studio fixtures",()=>{const out=path.resolve("build/artifacts/tests/studio");build(out);assert.match(fs.readFileSync(path.join(out,"Project.rbxlx"),"utf8"),/class="ModuleScript"/);});
test("rejects unsafe model source",()=>{assert.throws(()=>validate({name:"Example",sources:["../bad"]}));});
