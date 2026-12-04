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

## Automatic Scaffold example benchmark

Ordinary Pull Request CI automatically compares the exact base and head versions of
`source/Example.luau` when the workload or its runner changes. It uses six pairs
on the same GitHub-hosted VM, alternating order and running each sample in a fresh
network-disabled, read-only container without credentials. Look for **Paired Luau
benchmark** in the PR run summary. Timing is advisory. This is standalone Luau,
not Roblox Engine performance; it needs no Roblox settings, API key, or approval.

## Credentialed Roblox PR comparisons

After Pull Request CI completes successfully, PR Follow-up automatically queues a paired measurement for a current, open, non-draft same-repository PR that changes the configured benchmark source. Both `CI Required` and `Code Warnings` must be green. Duplicate requests for the same base/head pair are ignored. The manual control remains available for deliberate retries and other measurements.

Create `roblox-pr-benchmark` with required reviewers and default-branch-only deployments. Make the benchmark key available to that protected environment. Leave `roblox-test` unchanged for Source and manual runs. A green PR queues the run; it does not approve it. The measurement checks the exact revisions and records a human environment approval before accessing the Roblox key. With no required reviewers, no automatic run is queued. Unconfigured Scaffold consumers, forks, documentation-only changes, and stale revisions do not start an automatic cloud task.

## Automatic Roblox runs after ordinary PR review

Set `"trust": "repository-role"` in the accepted-source budget policy. The
workflow uses GitHub's effective repository role, with its built-in token.
Team names do not grant benchmark permission.

- **Automatic: Triage or higher.** Green CI and either an eligible author who
  initiated exact-head CI on their own same-repository PR, or an eligible review
  on that exact head. Read or unknown role blocks. CI and review can arrive in
  either order. A Triage reviewer can submit a **Comment** review containing only
  `/benchmark approve` on the exact commit. It does not count as merge approval.
  Intake reports whether it will continue or why it did not dispatch.
- **Manual: Write or higher.** This includes trusted probe dispatches and
  reruns. Use **Manual → pr-benchmark** and specify the exact reviewed head.
  Other Manual targets are unchanged.
- **Actions and tooling changes are not benchmarked pre-merge.** PRs touching
  `.github/`, `config/`, `dependencies/`, or root `CODEOWNERS` wait until the
  changes are accepted. The runner also checks the immutable Git diff just before
  using the Roblox key. Accepted source supplies all credentialed workflow code.

In the `roblox-test` environment, select **Selected branches and tags**, add one
**Branch** rule for the literal default branch (`source` in Scaffold), and set
`ROBLOX_API_KEY` as an environment secret, not as a repository-wide secret. Leave
required environment reviewers off if no second approval is wanted. The role
gate refuses to dispatch when it cannot verify the branch restriction.

For branch protection, use
required code-owner review for workflow and tooling files and protect CODEOWNERS
itself. That protects the merge; it does not make proposed workflow code trusted.

This runs the approved code with ordinary Roblox permissions, not a sandbox.
Use a dedicated private benchmark universe with no production data, assets, secrets,
HTTP access, or cross-experience access. Keep its API key scoped to that universe.
GitHub rechecks the live approval, CI, and revisions before the engine call, and
preserves the four-pair PR cap and the repository daily cap. Forks are not eligible.
Opt-in is repository-specific. Scaffold uses its dedicated v3 place and a quota
ledger stored as bot-created statuses on a fixed accepted commit, since Issues is
disabled. Other repositories can use either `ledgerCommit` or `ledgerIssue`. Don't
move the ledger to reset quota. For Scaffold's first engine comparison, use `source/Example.luau` as the source,
`tests/ci/fixtures/paired-example.luau` as the harness, and `example.seconds` as
the metric and threshold key. The fixture uses the actual Roblox Instance API.

## Budgeted sandbox prototype

Scaffold's own CI runs a real, credential-free Luau rehearsal. The reference and intentionally slower implementation return the same checksum. Four pairs alternate which variant goes first, and the regression threshold must catch the deliberately slower variant. This does **not** validate Roblox's sandbox.

Before opting in, configure the private benchmark place and enable Script Capabilities for its saved version. Run **Manual → pr-benchmark-probe** with `confirm_external` and `probe_target` set to `Universe ID:root Place ID:saved Version` (for example `101:202:3`). This one-shot probe needs no checked-in destination or PR benchmark enrollment. It uploads only the checked-in trusted fixtures as temporary inputs; it does not read a PR, change saved versions, or require a budget ledger. It checks the capability boundary inside each task and confirms the intentional slowdown. Do not enable automatic Roblox tasks or port this policy to consumers if the live probe fails.

To opt in after the live probe, create a dedicated open issue with this exact first line in its body: `<!-- scaffold-benchmark-ledger:v1 -->`. Do not edit or delete bot reservation comments. Add `config/pr-benchmark-policy.json` to accepted source:

```json
{
  "version": 1,
  "ledgerIssue": 42,
  "dailyPairs": 40,
  "thresholds": { "encode.ns_per_call": 1.10 }
}
```

- One automatic four-pair batch per PR, across all heads, reruns, cancellations, and failures. The GitHub bot records and confirms the reservation **before** requesting Roblox work. Every cloud batch uses the same repository-wide queue. The daily cap counts all reserved pairs in UTC; no reservations are refunded.
- For another four-pair batch, a maintainer uses **Manual → pr-benchmark** with the current exact head, `confirm_external`, and `benchmark_extra`. Two extra batches at most per head. Extra batches still use the same repository daily cap and capability limits. The existing private environment approval for automatic dispatches remains in place during the prototype.
- The PR's code is only packed from the configured `source` subtree. The workload and policy come from accepted source. Each variant is parented into its own sandboxed folder with only the Basic capability; the preflight canary checks for access to its own subtree, denial of outside-instance lookup, and denied network-secret and persistent-storage APIs without reading a real secret or writing data. If the expected enforcement isn't observed, the candidate does not start.
- The trusted runner emits a **Paired Benchmark** status on the exact PR head. Every measured ratio at or below its configured maximum is a pass. Every ratio above it is a regression for that metric. Mixed ratios, missing data, and no verified run do not produce green. Thresholds assume smaller values are better. This prototype doesn't install a branch ruleset: before making the status globally required, account for docs-only PRs and require an up-to-date base.
- The sandbox blocks the tested capabilities at runtime. It does not prove that static source text contains no forbidden calls, nor reliably report a forbidden call caught inside candidate code. Keep the destination disposable, store no real data or secrets there, and keep forks out during the prototype.
