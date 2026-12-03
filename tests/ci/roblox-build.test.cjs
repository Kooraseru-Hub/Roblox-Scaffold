"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("Roblox builds have no native executable jobs or host prerequisites", () => {
    const workflow = fs.readFileSync(path.resolve(__dirname, "../../.github/workflows/build.yml"), "utf8");
    const jobs = workflow.split("\njobs:\n")[1];
    assert.ok(jobs);
    assert.deepEqual([...jobs.matchAll(/^  ([a-z-]+):$/gm)].map(match => match[1]).sort(), ["branches", "completion", "documentation", "publication-rehearsal", "releases"]);
    const release = jobs.split("\n  releases:\n")[1].split("\n  branches:\n")[0];
    assert.doesNotMatch(release, /^    (needs|if):/m);
    assert.doesNotMatch(workflow, /matrix\.host|needs\.matrix|CI_HOST_TARGET|application-\*|run native executable/);
    assert.match(release, /bash \.github\/components\/source\/build\/archive\.sh/);
    assert.match(release, /name: roblox-model/);
    assert.match(workflow, /needs: \[documentation, releases, branches, publication-rehearsal\]/);
    assert.match(workflow, /length == 4 and all\(\.\[\]; \.result == "success"\)/);
});
