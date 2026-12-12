#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ $# -gt 1 || ( $# -eq 1 && $1 != --smoke ) ]]; then
  printf 'Usage: %s [--smoke]\n' "$0" >&2; exit 2
fi
aiken fmt --check
aiken check
aiken build
cd offchain
npm ci
npm run typecheck
npm test
npm run coverage
npm run build
if [[ ${1:-} == --smoke ]]; then
  npm run smoke:preprod
fi
