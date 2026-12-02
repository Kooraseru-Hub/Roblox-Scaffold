"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { configuration, trusted } = require("../../dependencies/packages/checks/testSuites/benchmark.cjs");

const suites = [{ name: "independent", benchmarks: [{ id: "cloud", optIn: true }, { id: "local" }] }];
const config = { version: 1, suite: "independent", case: "cloud", destination: { universeId: "123", placeId: "456" } };

test("cloud execution selects a configured opt-in suite with decimal destination IDs", () => {
    assert.equal(configuration(config, suites), config);
    assert.throws(() => configuration({ ...config, case: "local" }, suites));
    assert.throws(() => configuration({ ...config, destination: { universeId: 123, placeId: "456" } }, suites));
    assert.throws(() => configuration({ ...config, suite: "missing" }, suites));
});

test("credential-bearing execution requires confirmed default-branch dispatch", () => {
    const env = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", CI_DEFAULT_BRANCH: "source",
        GITHUB_REF: "refs/heads/source", GITHUB_SHA: "a".repeat(40), ROBLOX_TEST_CONFIRM: "private-dedicated", ROBLOX_TEST_API_KEY: "test" };
    assert.equal(trusted(env), true);
    for (const patch of [{ ACT: "true" }, { GITHUB_REF: "refs/heads/feature" }, { GITHUB_EVENT_NAME: "pull_request" },
        { ROBLOX_TEST_CONFIRM: "" }, { ROBLOX_TEST_API_KEY: "" }, { CI_DEFAULT_BRANCH: "" }]) assert.equal(trusted({ ...env, ...patch }), false);
});
