const {randomUUID} = require("node:crypto");
const {execFileSync, spawnSync} = require("node:child_process");
const {chmodSync, mkdtempSync, rmSync, writeFileSync} = require("node:fs");
const {tmpdir} = require("node:os");
const {join, resolve} = require("node:path");

const subject = "source/Example.luau";
const implementation = ".github/components/quality/benchmark/pr-luau.cjs";
const image = "docker.io/library/ubuntu@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391";
const workload = `--!strict
local subject: () -> string = require("./Subject")
assert(subject() == "Example")
local bytes = 0
local started = os.clock()
for _ = 1, 262144 do
	bytes += #subject()
end
local elapsed = os.clock() - started
assert(bytes == 1835008 and elapsed > 0)
print(string.format("SCAFFOLD_LUAU_SECONDS %.12f", elapsed))
`;

function parse(stdout) {
    if (typeof stdout !== "string") throw Error("Missing benchmark sample");
    const lines = stdout.trim().split(/\r?\n/);
    const match = lines.length === 1 && /^SCAFFOLD_LUAU_SECONDS (\d+\.\d{12})$/.exec(lines[0]);
    if (!match || !(Number(match[1]) > 0) || !Number.isFinite(Number(match[1])))
        throw Error("Expected exactly one positive benchmark sample");
    return Number(match[1]);
}

function containerArgs(lute, fixture, name = "scaffold-luau-pr") {
    const mount = (source, target) => `type=bind,source=${source},target=${target},readonly`;
    return ["run", "--rm", "--name", name, "--pull=never", "--network=none", "--read-only", "--cap-drop=ALL",
        "--security-opt=no-new-privileges", "--user=65534:65534", "--pids-limit=32",
        "--memory=128m", "--memory-swap=128m", "--cpus=1", "--ulimit=cpu=5:5",
        "--mount", mount(lute, "/lute"), "--mount", mount(fixture, "/fixture"),
        "--workdir=/fixture", "--entrypoint=/lute", image, "run", "run.luau"];
}

function sample(lute, fixture) {
    const name = "scaffold-luau-pr-" + randomUUID();
    const result = spawnSync("docker", containerArgs(lute, fixture, name),
        {encoding: "utf8", maxBuffer: 8192, timeout: 12000});
    if (result.error) {
        const cleanup = spawnSync("docker", ["rm", "--force", name], {stdio: "ignore", timeout: 5000});
        if (cleanup.error) throw Error("Could not clean up the benchmark container");
    }
    // Never forward candidate-controlled output or attach it to a privileged workflow.
    if (result.status !== 0 || result.error) throw Error("Benchmark sample failed or exceeded its limits");
    return parse(result.stdout);
}

function compare(baseBytes, headBytes, measure) {
    const root = mkdtempSync(join(tmpdir(), "scaffold-luau-pr-"));
    const ratios = [];
    try {
        chmodSync(root, 0o755);
        writeFileSync(join(root, "run.luau"), workload, {mode: 0o644});
        for (let i = 0; i < 6; i++) {
            const times = {};
            for (const side of i % 2 ? ["head", "base"] : ["base", "head"]) {
                writeFileSync(join(root, "Subject.luau"), side === "base" ? baseBytes : headBytes, {mode: 0o644});
                try { times[side] = measure(root); }
                catch { throw Error(`Pair ${i + 1}: ${side} benchmark sample failed or was invalid`); }
            }
            ratios.push(times.head / times.base);
        }
        return ratios;
    } finally {
        rmSync(root, {recursive: true, force: true});
    }
}

function main() {
    const {BENCHMARK_BASE: base, BENCHMARK_HEAD: head, GITHUB_STEP_SUMMARY: summary} = process.env;
    const sha = /^[a-f0-9]{40}$/;
    if (!sha.test(base) || !sha.test(head)) throw Error("Expected exact base and head commit IDs");
    const write = message => {
        console.log(message);
        if (summary) writeFileSync(summary, message + "\n", {flag: "a"});
    };
    const difference = spawnSync("git", ["diff", "--quiet", "--no-ext-diff", base, head, "--", subject, implementation]);
    if (difference.status === 0) {
        write("### Paired Luau benchmark\nNo change to the example workload or benchmark runner.");
        return;
    }
    if (difference.status !== 1) throw Error("Could not compare the exact PR revisions");
    const read = (revision) => execFileSync("git", ["show", revision + ":" + subject], {maxBuffer: 1024 * 1024});
    const baseBytes = read(base), headBytes = read(head);
    execFileSync("docker", ["pull", image], {timeout: 90000, stdio: "inherit"});
    const lute = resolve("dependencies/managed/bin/lute/lute");
    const ratios = compare(baseBytes, headBytes, root => sample(lute, root));
    const sorted = [...ratios].sort((a, b) => a - b);
    const median = (sorted[2] + sorted[3]) / 2;
    write(`### Paired Luau benchmark (not Roblox Engine)
Base: \`${base}\` · Head: \`${head}\`

Median head/base: **${median.toFixed(3)}×** (higher is slower).

Six pairs in alternating order: ${ratios.map(n => n.toFixed(3) + "×").join(", ")}.

Timing is advisory and does not block a merge.`);
}

if (require.main === module) main();
module.exports = {compare, containerArgs, parse};
