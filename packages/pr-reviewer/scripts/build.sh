#!/usr/bin/env bash
# pr-reviewer install hook (referenced by INSTALL.md): idempotently upserts
# this plugin's cordis entry into $DSH_HOME/profiles/$DSH_PROFILE/cordis.patch.yml.
# DSH_HOME is the HARNESS checkout's .dsh (upstream install-all.sh exports
# DSH_HOME="$ROOT/.dsh"), never the buckyball repo's .dsh; the buckyball
# checkout path for repoPath comes from the explicit BB_REPO variable instead.
set -euo pipefail
: "${DSH_HOME:?}" "${DSH_PROFILE:?}" "${BB_REPO:?}"
[[ "$(basename "$DSH_HOME")" == ".dsh" ]] || { echo "DSH_HOME must be the harness checkout's .dsh, got: $DSH_HOME" >&2; exit 1; }
PATCH="${DSH_HOME}/profiles/${DSH_PROFILE}/cordis.patch.yml"
REPO="$(cd "$BB_REPO" && pwd)"
TOOL_ID="pr-reviewer"
ENTRY="- id: ${TOOL_ID}
  config:
    repoPath: ${REPO}"
# Idempotent upsert: append this plugin's entry unless its id is already
# declared; existing entries (manual or from another hook) are never touched.
if [[ ! -f "$PATCH" ]]; then
  printf '%s\n' "$ENTRY" > "$PATCH"
  echo "wrote ${TOOL_ID} entry to $PATCH"
elif grep -qx -- "- id: ${TOOL_ID}" "$PATCH"; then
  echo "${TOOL_ID} already declared in $PATCH; left as-is"
else
  printf '\n%s\n' "$ENTRY" >> "$PATCH"
  echo "appended ${TOOL_ID} entry to $PATCH"
fi
