#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Install every bundle plugin in this repository into one dsh profile.

Usage:
  ./scripts/install-all.sh [profile]

  profile   dsh profile name (default: web)

Examples:
  ./scripts/install-all.sh

When dsh is not on PATH, uses pnpm dsh from the parent deepseek-harness checkout.
EOF
}

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HARNESS_ROOT="$(cd "$ROOT/.." && pwd)"
PROFILE="web"
DSH=()

while (($# > 0)); do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    *) PROFILE="$1"; shift ;;
  esac
done

resolve_dsh() {
  if command -v dsh >/dev/null 2>&1; then
    DSH=(dsh)
    return 0
  fi
  if [[ -f "$HARNESS_ROOT/package.json" ]] \
    && grep -q '"name": "@deepseek-ai/dsh-root"' "$HARNESS_ROOT/package.json" 2>/dev/null; then
    if ! command -v pnpm >/dev/null 2>&1; then
      echo "pnpm: command not found (needed to run pnpm dsh from $HARNESS_ROOT)" >&2
      return 127
    fi
    DSH=(pnpm --dir "$HARNESS_ROOT" dsh)
    return 0
  fi
  echo "dsh: command not found; install CLI or place dsh-plugin inside deepseek-harness/" >&2
  return 127
}

resolve_dsh

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm: command not found" >&2
  exit 127
fi

specs=()
for dir in "$ROOT"/*/; do
  pkg="$dir/package.json"
  [[ -f "$pkg" ]] || continue
  if grep -q '"bundle"' "$pkg"; then
    specs+=("./$(basename "$dir")")
  fi
done

if ((${#specs[@]} == 0)); then
  echo "no bundle plugins found under $ROOT" >&2
  exit 1
fi

for spec in "${specs[@]}"; do
  echo "==> build ${spec#./}"
  (cd "$ROOT/$spec" && pnpm install && pnpm build)
done

echo "==> install into profile $PROFILE: ${specs[*]}"
echo "==> using: ${DSH[*]}"
cd "$ROOT"
"${DSH[@]}" plugin --profile "$PROFILE" add "${specs[@]}"
