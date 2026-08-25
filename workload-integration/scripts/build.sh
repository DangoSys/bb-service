#!/usr/bin/env bash
set -euo pipefail
: "${DSH_HOME:?}" "${DSH_PROFILE:?}"
[[ "$(basename "$DSH_HOME")" == ".dsh" ]] || { echo "DSH_HOME must be <buckyball>/.dsh, got: $DSH_HOME" >&2; exit 1; }
PATCH="${DSH_HOME}/profiles/${DSH_PROFILE}/cordis.patch.yml"
BODY="$(grep -v '^[[:space:]]*#' "$PATCH" | grep -v '^[[:space:]]*$' || true)"
[[ "$BODY" == "[]" ]] || exit 1
REPO="$(cd "$(dirname "$DSH_HOME")" && pwd)"
cat >"$PATCH" <<EOF
- id: tool-workload-integration
  config:
    repoPath: ${REPO}
EOF
