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
