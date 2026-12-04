# Paired PR benchmarks

Scaffold has no cloud target by default. Ordinary PR CI never gets benchmark credentials. In an opted-in repository, a maintainer reviews the candidate, then runs **Manual → pr-benchmark** from the default branch with the PR number, the exact reviewed head SHA in `revision`, and `confirm_external`. Forks, stale heads, stale bases and non-default branch dispatches are rejected. The existing **Manual → benchmark** and Source benchmark behavior do not change.

## Set up a consumer

Commit a `config/pr-benchmark.json` on accepted source. These are example IDs, not a destination to use:

```json
{
  "version": 1,
  "destination": { "universeId": "101", "placeId": "202" },
  "placeVersion": "3",
  "source": "source/YourModule",
  "harness": "tests/ci/Pair.luau",
  "pairs": 8,
  "metrics": ["encode.ns_per_call"]
}
```

- Use a dedicated, private root place and an existing saved place version. Keep production assets and permissions out of it. Restrict the `roblox-test` environment to the default branch and require a reviewer. Grant the key only the benchmark access it needs. The workflow uses temporary binary inputs; it never publishes or updates the saved place.
- `source` is a ModuleScript file or a tree with an `init.luau` root. Only the exact base and candidate source blobs are read; the GitHub runner never checks out or runs candidate code. Candidate modules do execute in the private Roblox task. This is not a general sandbox or safe for arbitrary unreviewed contributions.
- The workload is a single trusted ModuleScript on the accepted base revision, not on the candidate. It exports `Run(subject, trial)`, where `subject` is that trial's package ModuleScript. Require it by instance and use runtime-compatible imports within the model. Use deterministic inputs per trial; verify the result, then return a table of positive finite numbers keyed by the configured metric names. Put unit/meaning in the metric identifier. For timing, use the same run length in both variants and choose batches long enough that the timer does not round to zero.
- Run an even number of pairs (4–16). Each task runs both revisions on the same Roblox worker and engine. Each side starts with a fresh module tree and workload module, and base-first/head-first orders alternate. Measure actual cold/warm behavior inside the harness. Keep it independent of persistent or shared game state. Results reject an engine change across tasks and incomplete pairs; they show per-order ratios so a direction flip is visible. They are not a performance threshold or merge verdict.

The run summary shows median paired ratios and both order groups. The artifact retains raw samples and exact revisions. Existing App-owned PR summaries get one link for the current pair. A new base or head invalidates that link on the next summary refresh; publishing to a stale pair is rejected. No public chart host is required.

## Automatic PR comparisons

After Pull Request CI completes successfully, PR Follow-up automatically queues a paired measurement for a current, open, non-draft same-repository PR that changes the configured benchmark source. Both `CI Required` and `Code Warnings` must be green. Duplicate requests for the same base/head pair are ignored. The manual control remains available for deliberate retries and other measurements.

Create `roblox-pr-benchmark` with required reviewers and default-branch-only deployments. Make the benchmark key available to that protected environment. Leave `roblox-test` unchanged for Source and manual runs. A green PR queues the run; it does not approve it. The measurement checks the exact revisions and records a human environment approval before accessing the Roblox key. With no required reviewers, no automatic run is queued. Unconfigured Scaffold consumers, forks, documentation-only changes, and stale revisions do not start an automatic cloud task.
