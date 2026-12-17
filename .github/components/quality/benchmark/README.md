# Benchmark Access

Template supplies one GitHub Actions check with a **Continue** or **Block** summary and the exact
base/head pair. There is no benchmark workload in Template. A downstream workflow can use the
`allowed` output to decide whether to run its existing benchmark for that pair.

- Automatic: an open, non-draft, same-repository PR with CI Required and Code Warnings green.
  The human who opened the PR and initiated its exact-head CI needs effective Triage or higher
  on the repository, or an independent reviewer with Triage or higher must have approved that head.
  A reviewer can also submit a review with the exact body `/benchmark approve`.
  Access is evaluated when that head's CI finishes; rerun the PR CI if an approval arrives later.
- Manual: use **Manual → pr-benchmark** on the default branch, with the PR number and exact head
  SHA. The dispatcher and any rerun actor need effective Write or higher.
- Actions, configuration, CI dependencies, and CODEOWNERS changes block both paths until accepted.

Roles granted through the organization are reflected in GitHub's effective repository role.
There is no team lookup, custom token, environment, service, or execution mode. The job uses only
the built-in read-only GitHub token and checks out only the accepted source. It does not run or
fetch executable PR code. This check is not a merge requirement or a benchmark result.

## Reviewed candidate benchmark definitions

Consumers may opt into the separate `reviewed-candidate` admission mode for
a benchmark introduced or modified by a PR. Use **Manual → pr-benchmark-candidate**
with the exact PR head and its completed CI run ID. Template's operation
performs admission only; it does not execute a benchmark. The consumer owns
the execution backend and must require a protected independent environment
review before running candidate Luau.

The mode requires a manual Write-or-higher dispatcher and rerun actor,
exact-head successful CI, both required checks green, same-repository open
non-draft PR, no eligible outstanding changes request, complete immutable
file comparison and current accepted base. It does not replace the default
Triage-gated automatic path or imply approval of a credential-bearing job.

The only protected-path exception is an in-place modification to
`config/benchmarks.json` (not additions, deletions or renames). It is inert:
the consumer must use accepted-source destination, configuration, executor,
dependencies, limits and result parser. Never load the candidate config in
a credential-bearing job. This permits a benchmark methodology bump to travel
with its PR without enabling candidate-controlled execution settings.
All other protected inputs remain blocked in both modes.

After admission, recheck the exact pair immediately before execution and
use a separate restricted credential and disposable private environment.
Candidate Luau/fixture bytes are data; candidate Node, shell, workflows and
configuration must not run on the trusted host. A new benchmark may report
candidate-only evidence with no fabricated base. Paired metrics require the
same reviewed harness and equivalent semantics on both revisions.

## Roblox-Scaffold candidate execution

Configure a distinct disposable private root experience with a pinned saved
version and no production data or service permissions. In the GitHub
environment `roblox-pr-benchmark`, require independent reviewers and restrict
deployment to accepted source. Store the read/execute-only, short-lived
`ROBLOX_PR_BENCHMARK_KEY` there, with environment variables
`ROBLOX_PR_BENCHMARK_UNIVERSE`, `ROBLOX_PR_BENCHMARK_PLACE` and
`ROBLOX_PR_BENCHMARK_VERSION`. The approval history check rejects approvals
from the PR author, dispatcher or rerun actor.

Use Manual → pr-benchmark-candidate on source with the PR number, exact head
in revision, successful exact-head CI run ID and confirm_external=true.
Optionally set record to a tracked tests/... .luau harness path; otherwise
the accepted config's harness path is used. The candidate harness exposes
Run(subject, trial) and must be self-contained or resolve dependencies within
the injected candidate subject. Return stable finite nonnegative numeric
metrics (up to 256 lowercase IDs, with units in IDs). The accepted config's
pairs field determines 2–16 isolated tasks. Candidate config is ignored.

Preparation uses no Roblox credential. The trusted executor rechecks the
exact pair and approval before execution, validates structured results and
retains candidate-only JSON plus a median table in the Actions summary.
No saved versions are uploaded or invented baseline/regression verdicts
reported. Automatic paired execution remains separate. Live verification
and PR interactive report integration are follow-up work.
