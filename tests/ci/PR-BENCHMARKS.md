# Scaffold PR benchmark checks

Scaffold inherits **Benchmark Access** from Template. PR Follow-up evaluates it after successful
CI and reports **Continue** or **Block** for the exact source and candidate pair. The automatic
path requires Triage or higher. **Manual → pr-benchmark** checks the supplied PR number and
head SHA and requires Write or higher. Changes to Actions, configuration, or CI tooling are
not eligible before merge. See the [shared policy](../../.github/components/quality/benchmark/README.md).

The access check uses only GitHub's built-in token. It has no credentialed job, environment
approval, or Roblox sandbox toggle. **Continue** means GitHub authorized the pair, not that
Roblox ran the benchmark.

The **Paired Luau benchmark** in normal PR CI is a separate advisory comparison of the
example under standalone Luau. It is not a Roblox Engine test.

## Roblox Engine workload

The existing engine fixture uses `source/Example.luau` and the accepted-source
`tests/ci/fixtures/paired-example.luau` harness. The harness measures the Roblox Instance API,
returns `example.seconds`, and checks the module's result. For a real comparison, each of four
engine tasks must run both validated revisions on the same worker, with base-first and head-first
order alternating between tasks. A standalone or mocked run is not evidence of that result.

The old environment-backed automatic path and sandbox-only probe are not wired into PR Follow-up.
Roblox Open Cloud requires its own authentication to submit the engine task.
