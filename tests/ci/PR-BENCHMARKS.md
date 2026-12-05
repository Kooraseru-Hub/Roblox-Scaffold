# Scaffold PR benchmarks

Scaffold inherits [Benchmark Access](../../.github/components/quality/benchmark/README.md) from
Template. After green PR CI, **PR Follow-up** checks Triage+ and runs the paired Roblox comparison
for the exact source and candidate if the configured workload changed. **Manual → pr-benchmark**
takes the PR number and exact head in `revision`, and checks Write+. Both use the existing
organization `ROBLOX_API_KEY`; there
is no new key, GitHub environment, service, or sandbox toggle.

The runner rechecks access and both commits before running four pairs. Eligible revisions and
manual requests can run again without a quota reservation. Runs on the place remain serialized.
It fetches candidate Git objects without checking out or running candidate
code on the GitHub runner. The accepted source supplies tooling, destination, and harness.
Changes to Actions, CI dependencies, configuration, or the harness block a run until accepted.
Only the configured private root and saved version are used. No place version gets published.

The Scaffold example uses `source/Example.luau` and `tests/ci/fixtures/paired-example.luau`.
Each Roblox task invokes the same Instance API workload for both revisions, alternating order.
The automatic run adds its ratios and verdict to the existing PR summary, with an inline SVG hosted on the shared Cloudflare preview project, like Registry.
The comparison artifact always keeps the SVG; if publishing fails it stays available for download. The **Paired Roblox
benchmark** job and comparison artifact have the raw samples. The **Paired
Benchmark** status describes an actual result on the exact candidate, not permission alone.
The standalone Luau job is advisory and does not verify the Roblox Engine path.
