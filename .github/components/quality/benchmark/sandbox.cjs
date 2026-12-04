"use strict";

// This module is built from accepted source and placed inside each restricted fixture.
const probe = [
    'local ok, detail = pcall(function()',
    'local workspace = game:GetService("Workspace")',
    'assert(workspace:FindFirstChild("__ScaffoldBenchmarkOutside") == nil, "sandbox exposed outside instances")',
    'assert(script.Parent:FindFirstChild("Subject") ~= nil, "sandbox cannot read its own module tree")',
    'local function blocked(call, capability)',
    '  local ok, err = pcall(call)',
    '  assert(not ok and string.find(tostring(err), "capability", 1, true) and string.find(tostring(err), capability, 1, true), "sandbox did not prove denial: " .. capability)',
    'end',
    'blocked(function() return game:GetService("HttpService"):GetSecret("__ScaffoldNonexistentBenchmarkCanary") end, "Network")',
    'blocked(function() return game:GetService("DataStoreService"):GetDataStore("__ScaffoldBenchmarkCanary") end, "DataStore")',
    'end)',
    'return if ok then true else tostring(detail)',
].join("\n");
const setup = [
    'assert(workspace.SandboxedInstanceMode == Enum.SandboxedInstanceMode.Experimental, "benchmark place must enable experimental sandboxing")',
    'assert(workspace:FindFirstChild("__ScaffoldBenchmarkOutside") == nil, "outside sentinel already exists")',
    'local sentinel = Instance.new("Folder")',
    'sentinel.Name = "__ScaffoldBenchmarkOutside"',
    'sentinel.Parent = workspace',
    'local caps = SecurityCapabilities.new(Enum.SecurityCapability.Basic)',
];
const contain = [
    '  fixture.Sandboxed = true',
    '  fixture.Capabilities = caps',
    '  assert(fixture.Sandboxed and fixture.Capabilities:Contains(caps) and caps:Contains(fixture.Capabilities), "benchmark sandbox was not applied")',
];
const verify = [
    '  local proof = require(fixture.SandboxProbe)',
    '  assert(proof == true, "benchmark sandbox probe failed: " .. tostring(proof))',
];
module.exports={probe,setup,contain,verify};
