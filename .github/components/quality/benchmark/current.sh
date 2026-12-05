#!/usr/bin/env bash
set -euo pipefail
[[ "$BENCHMARK_PR" =~ ^[1-9][0-9]{0,8}$ && "$BENCHMARK_BASE" =~ ^[a-f0-9]{40}$ && "$BENCHMARK_HEAD" =~ ^[a-f0-9]{40}$ ]]
[[ "$BENCHMARK_BASE" != "$BENCHMARK_HEAD" && "$BENCHMARK_BASE" == "$GITHUB_SHA" ]]
current="$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$CI_DEFAULT_BRANCH" --jq .object.sha)"
[[ "$current" == "$BENCHMARK_BASE" ]] || { echo "::error::Accepted source moved; review and dispatch again."; exit 1; }
gh api "repos/$GITHUB_REPOSITORY/pulls/$BENCHMARK_PR" | jq -e \
  --arg repo "$GITHUB_REPOSITORY" --arg base "$BENCHMARK_BASE" --arg head "$BENCHMARK_HEAD" --arg branch "$CI_DEFAULT_BRANCH" \
  '.state == "open" and .draft == false and .head.repo.full_name == $repo and .base.repo.full_name == $repo and .base.ref == $branch and .base.sha == $base and .head.sha == $head' >/dev/null
