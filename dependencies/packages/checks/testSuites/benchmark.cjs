"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { discover, run } = require("./run.cjs");

const root = path.resolve(__dirname, "../../../..");
const identity = value => typeof value === "string" && /^[1-9]\d{0,19}$/.test(value);

function configuration(value, suites) {
    if (value?.version !== 1 || !identity(value.destination?.universeId) ||
        !identity(value.destination?.placeId) || typeof value.suite !== "string" ||
        typeof value.case !== "string" || !suites.some(suite => suite.name === value.suite &&
            suite.benchmarks.some(job => job.id === value.case && job.optIn === true))) {
        throw new Error("Configure a dedicated destination and opt-in benchmark in config/benchmarks.json");
    }
    if (value.prepare !== undefined && !suites.some(suite => suite.name === value.suite &&
        suite.checks?.some(job => job.id === value.prepare))) throw new Error("Unknown benchmark preparation check");
    return value;
}

function trusted(env) {
    return env.GITHUB_ACTIONS === "true" && env.ACT !== "true" &&
        ["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) &&
        typeof env.CI_DEFAULT_BRANCH === "string" && env.CI_DEFAULT_BRANCH.length > 0 &&
        env.GITHUB_REF === "refs/heads/" + env.CI_DEFAULT_BRANCH &&
        env.ROBLOX_TEST_CONFIRM === "private-dedicated" &&
        /^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "") && Boolean(env.ROBLOX_TEST_API_KEY);
}

function main() {
    const file = path.join(root, "config/benchmarks.json");
    if (!fs.existsSync(file)) throw new Error("Benchmark setup required: configure config/benchmarks.json");
    const config = configuration(JSON.parse(fs.readFileSync(file, "utf8")), discover(root));
    if (process.argv.includes("--prepare")) {
        if (config.prepare !== undefined) run({ root, suite: config.suite, selected: config.prepare });
        return;
    }
    if (process.argv.includes("--check")) {
        console.log("Benchmark configuration valid: " + config.suite + "/" + config.case);
        return;
    }
    if (!trusted(process.env)) throw new Error("Benchmarks require confirmed accepted-source execution and protected credentials");
    process.env.ROBLOX_TEST_UNIVERSE_ID = config.destination.universeId;
    process.env.ROBLOX_TEST_PLACE_ID = config.destination.placeId;
    run({ root, suite: config.suite, selected: config.case, benchmark: true });
}

module.exports = { configuration, trusted };
if (require.main === module) {
    try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
