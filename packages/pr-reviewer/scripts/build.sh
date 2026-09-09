#!/usr/bin/env bash
# pr-reviewer 插件的安装钩子（INSTALL.md 引用）：
# 幂等地把本插件的 cordis 条目 upsert 进 $DSH_HOME/profiles/$DSH_PROFILE/cordis.patch.yml。
set -euo pipefail
: "${DSH_HOME:?}" "${DSH_PROFILE:?}"
[[ "$(basename "$DSH_HOME")" == ".dsh" ]] || { echo "DSH_HOME must be <buckyball>/.dsh, got: $DSH_HOME" >&2; exit 1; }
PATCH="${DSH_HOME}/profiles/${DSH_PROFILE}/cordis.patch.yml"
REPO="$(cd "$(dirname "$DSH_HOME")" && pwd)"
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
