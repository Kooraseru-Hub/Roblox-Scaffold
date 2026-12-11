"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function validate(config) {
    if (!config || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.name) ||
        !Array.isArray(config.sources) || !config.sources.length ||
        !config.sources.every(source => typeof source === "string" && !/[\\:\x00-\x1f]/.test(source) &&
            source.split("/").every(segment => segment && segment !== "." && segment !== "..")) ||
        new Set(config.sources).size !== config.sources.length) {
        throw new Error("Expected a safe model name and ordered repository-relative sources");
    }
    return config;
}

function build(ref = "HEAD", output = "build/artifacts/source", root = process.cwd()) {
    const config = validate(JSON.parse(fs.readFileSync(path.join(root, "config/roblox/build.json"), "utf8")));
    const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const commit = git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]);
    const source = config.sources.find(candidate => {
        try { git(["cat-file", "-t", commit + ":" + candidate]); return true; }
        catch { return false; }
    });
    if (!source) throw new Error("No configured model source at " + commit);
    const kind = git(["cat-file", "-t", commit + ":" + source]);
    if (!(kind === "tree" || (kind === "blob" && /\.luau?$/.test(source)))) throw new Error("Expected a Luau module or module directory: " + source);
    const listing = git(["ls-tree", "-r", "--full-tree", commit, "--", ":(literal)" + source]);
    if (!listing || listing.split("\n").some(line => !/^100(?:644|755) blob /.test(line))) throw new Error("Model tree contains a non-regular file: " + source);
    const files = [source];
    try { if (git(["cat-file", "-t", commit + ":LICENSE"]) === "blob") files.push("LICENSE"); } catch {}
    const directory = path.resolve(root, output);
    fs.mkdirSync(directory, { recursive: true });
    const model = path.join(directory, config.name + ".rbxm");
    const zip = path.join(directory, config.name + ".zip");
    const modelTool = path.resolve(root, process.env.CI_PACKAGES_DIR || "dependencies/managed/packages/ci-packages", "roblox/model.cjs");
    // Both deliverables originate from the same immutable commit.
    execFileSync(process.execPath, [modelTool, commit, source, model, config.name], { cwd: root, stdio: "inherit" });
    git(["--literal-pathspecs", "archive", "--format=zip", "--output=" + zip, commit, "--", ...files]);
    return { model, zip, commit };
}

if (require.main === module) build(...process.argv.slice(2));
module.exports = { validate, build };
