#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROFILE="${1:-web}"

: "${DSH_HOME:?}"
DSH_HOME="${DSH_HOME/#\~/$HOME}"
export DSH_HOME DSH_PROFILE="$PROFILE"

[[ -f "$ROOT/.env" ]] || { echo "missing $ROOT/.env" >&2; exit 1; }
mkdir -p "$DSH_HOME"
cp "$ROOT/.env" "$DSH_HOME/.env"

bundles=()
for dir in "$ROOT"/packages/*/; do
  [[ -f "$dir/package.json" ]] || continue
  grep -q '"bundle"' "$dir/package.json" || continue
  bundles+=("$dir")
done

((${#bundles[@]} > 0)) || { echo "no bundles found under $ROOT/packages" >&2; exit 1; }

for dir in "${bundles[@]}"; do
  (cd "$dir" && pnpm install && pnpm build)
done

cd "$ROOT"
pnpm dsh plugin --profile "$PROFILE" add "${bundles[@]}"

for dir in "${bundles[@]}"; do
  hook="$dir/scripts/build.sh"
  [[ -f "$hook" ]] || continue
  bash "$hook"
done
