"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validate}=require("./contracts.cjs");
const f=".github/workflows/publish.yml",sha="a".repeat(40),key="owner/action@"+sha;
const workflow={on:{workflow_dispatch:{}},jobs:{publish:{steps:[{uses:"owner/action/sub@"+sha}]}}};
const lock={workflows:{[f]:[key]},dependencies:{[key]:{commit:"sha1-"+sha}}};
test("publication-only lock entries are verified",()=>{
 assert.doesNotThrow(()=>validate({[f]:workflow},lock));
 assert.throws(()=>validate({[f]:workflow},{...lock,workflows:{} }),/not enrolled/);
 assert.throws(()=>validate({[f]:workflow},{...lock,dependencies:{} }),/invalid lock entry/);
});
test("local composite action dependencies must be locked by every caller",()=>{
 const caller={jobs:{publish:{steps:[{uses:"./action"}]}}};
 assert.doesNotThrow(()=>validate({[f]:caller},lock,()=>({runs:{steps:[{uses:key}]}})));
 assert.throws(()=>validate({[f]:caller},{...lock,workflows:{[f]:[]}},()=>({runs:{steps:[{uses:key}]}})),/missing or invalid/);
});
test("missing and cyclic dependencies fail preflight",()=>{
 assert.throws(()=>validate({[f]:{jobs:{a:{needs:"b"}}}},lock),/missing dependency/);
 assert.throws(()=>validate({[f]:{jobs:{a:{needs:"a"}}}},lock),/cyclic/);
});
