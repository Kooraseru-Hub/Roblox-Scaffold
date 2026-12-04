const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {readFileSync} = require("node:fs");
const {join, resolve} = require("node:path");
const {compare, containerArgs, parse} = require("../../.github/components/quality/benchmark/pr-luau.cjs");

test("only one positive numeric sample is accepted", () => {
    assert.equal(parse("SCAFFOLD_LUAU_SECONDS 0.100000000000\n"), 0.1);
    for (const text of ["", "SCAFFOLD_LUAU_SECONDS 0.000000000000", "::notice::unexpected\nSCAFFOLD_LUAU_SECONDS 1.000000000000"])
        assert.throws(() => parse(text), /positive benchmark sample/);
});

test("Docker mounts only the workload and executable and passes no credentials", () => {
    const args = containerArgs("/runner/lute", "/tmp/workload");
    for (const limit of ["--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--user=65534:65534",
        "--memory=128m", "--cpus=1", "--pids-limit=32"])
        assert.ok(args.includes(limit), limit);
    assert.deepEqual(args.filter(arg => arg.startsWith("type=bind")), [
        "type=bind,source=/runner/lute,target=/lute,readonly",
        "type=bind,source=/tmp/workload,target=/fixture,readonly",
    ]);
    assert.ok(args.every(arg => !arg.startsWith("--env")));
    const workflow = readFileSync(".github/workflows/ci.yml", "utf8").split("  paired-luau:\n")[1].split("\n  warnings:")[0];
    assert.match(workflow, /contents: read/);
    assert.match(workflow, /persist-credentials: false/);
    assert.doesNotMatch(workflow, /secrets|environment:|pull_request_target|workflow_run/);
});

test("real Luau detects a slower subject with the same checksum in both orders", () => {
    const lute = resolve("dependencies/managed/bin/lute", process.platform === "win32" ? "lute.exe" : "lute");
    const base = 'return function() return "Example" end';
    const slower = 'return function() local n = 0; for i = 1, 32 do n += i end; return if n == 528 then "Example" else "" end';
    const visited = [];
    const ratios = compare(base, slower, root => {
        visited.push(readFileSync(join(root, "Subject.luau"), "utf8") === base ? "base" : "head");
        return parse(execFileSync(lute, ["run", "run.luau"], {cwd: root, encoding: "utf8", timeout: 8000}));
    });
    assert.deepEqual(visited, ["base", "head", "head", "base", "base", "head", "head", "base", "base", "head", "head", "base"]);
    assert.equal(ratios.length, 6);
    assert.ok(ratios.every(n => n > 1.5));
});
