"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {spawnSync} = require("node:child_process");
const workflow = fs.readFileSync(path.resolve(__dirname, "../../.github/workflows/build.yml"), "utf8");

test("Roblox builds have no native executable jobs or host prerequisites", () => {
    const jobs = workflow.split("\njobs:\n")[1];
    assert.ok(jobs);
    assert.deepEqual([...jobs.matchAll(/^  ([a-z-]+):$/gm)].map(match => match[1]).sort(), ["branches", "capabilities", "completion", "documentation", "publication-rehearsal", "releases"]);
    const release = jobs.split("\n  releases:\n")[1].split("\n  branches:\n")[0];
    assert.match(release, /^    needs: capabilities$/m);
    assert.match(release, /^    if: needs.capabilities.outputs.releases == 'true'$/m);
    assert.doesNotMatch(workflow, /matrix\.host|needs\.matrix|CI_HOST_TARGET|application-\*|run native executable/);
    assert.match(release, /bash \.github\/components\/source\/build\/archive\.sh/);
    assert.match(release, /name: roblox-model/);
    assert.match(release, /if: needs.capabilities.outputs.roblox == 'true'\n        run: bash/);
    assert.match(workflow, /needs: \[capabilities, documentation, releases, branches, publication-rehearsal\]/);
});

test("the build gate permits inactive capabilities and rejects skipped enabled jobs", t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "roblox-build-gate-"));
    t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
    const script = workflow.split("\n  completion:\n")[1].split("\n        run: |\n")[1]
        .split("\n").map(line=>line.slice(10)).join("\n");
    const success={result:"success"};
    const skipped={result:"skipped"};
    const results={
        capabilities:{...success,outputs:{documentation:"false",branches:"false",releases:"true"}},
        documentation:skipped, branches:skipped, releases:success, "publication-rehearsal":success,
    };
    const evaluate = needs => spawnSync("bash",["-c",script],{encoding:"utf8",env:{...process.env,
        RESULTS:JSON.stringify(needs),GITHUB_OUTPUT:path.join(directory,"output")}});
    const releaseOnly=evaluate(results);
    assert.equal(releaseOnly.status,0,releaseOnly.stderr);
    const failed=evaluate({...results,releases:skipped});
    assert.equal(failed.status,5,failed.stderr);
    assert.match(failed.stderr,/releases: skipped \(required\)/);
});
