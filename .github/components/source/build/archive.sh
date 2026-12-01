#!/usr/bin/env bash
set -euo pipefail
node .github/components/source/build/archive.cjs "$@"
