#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DSH="$ROOT/thirdparty/deepseek-harness"

export DSH_HOME="$ROOT/.dsh" DSH_PROFILE=web

# ===------------------------------------------------------===#
# Step 1. Config .env file
# ===------------------------------------------------------===#
mkdir -p "$DSH_HOME"
cp "$ROOT/.env" "$DSH_HOME/.env"

# ===------------------------------------------------------===#
# Step 2. Install deepseek-harness and build it
# ===------------------------------------------------------===#
git submodule update --init
cd "$DSH"
# submodule has core.worktree; lefthook postinstall refuses that layout — CI skips it.
export CI=true
pnpm install
pnpm run build

# ===------------------------------------------------------===#
# Step 3. Build local plugins and install into profile
# ===------------------------------------------------------===#
ESBUILD=$(find "$DSH/node_modules/.pnpm" -path '*/esbuild/bin/esbuild' | sort | tail -1)
[[ -x "$ESBUILD" ]] || { echo "esbuild not found under $DSH" >&2; exit 1; }
UNDICI=$(find "$DSH/node_modules/.pnpm" -path '*/node_modules/undici/package.json' | sort | tail -1)
UNDICI="${UNDICI%/package.json}"

link_peers() {
  local pkg="$1"
  mkdir -p "$pkg/node_modules/@deepseek-ai"
  ln -sfn "$DSH/vendor/cordis" "$pkg/node_modules/@deepseek-ai/cordis"
  ln -sfn "$DSH/vendor/schemastery" "$pkg/node_modules/@deepseek-ai/schemastery"
  ln -sfn "$DSH/packages/core/tools" "$pkg/node_modules/@deepseek-ai/dsh-tools"
  ln -sfn "$DSH/packages/core/system-prompt" "$pkg/node_modules/@deepseek-ai/dsh-system-prompt"
}

for pkg in "$ROOT"/packages/*/; do
  [[ -f "$pkg/package.json" ]] || continue
  link_peers "$pkg"
  [[ -f "$pkg/tsdown.config.ts" ]] || continue
  mkdir -p "$pkg/lib"
  args=(
    "$pkg/src/index.ts"
    --bundle --platform=node --format=esm
    --outfile="$pkg/lib/index.mjs"
    --external:@deepseek-ai/cordis
    --external:@deepseek-ai/dsh-tools
    --external:@deepseek-ai/dsh-system-prompt
    --external:@deepseek-ai/schemastery
  )
  if grep -rq "from 'undici'" "$pkg/src"; then
    ln -sfn "$UNDICI" "$pkg/node_modules/undici"
    args+=(--external:undici)
  fi
  "$ESBUILD" "${args[@]}"
done

# Source-launch resolves bare imports from deepseek-harness/node_modules (not the profile).
for pkg in "$ROOT"/packages/*/; do
  [[ -f "$pkg/package.json" ]] || continue
  name=$(node -p "require('$pkg/package.json').name")
  [[ -n "$name" ]] || { echo "missing package name: $pkg" >&2; exit 1; }
  if [[ "$name" == @*/* ]]; then
    dest="$DSH/node_modules/${name%/*}/${name#*/}"
  else
    dest="$DSH/node_modules/$name"
  fi
  mkdir -p "$(dirname "$dest")"
  ln -sfn "$pkg" "$dest"
done

pnpm dsh plugin --profile web add "$ROOT"/packages/*/
