#!/usr/bin/env bash
# Install every plugin bundle under packages/ and register it with the dsh
# CLI (web profile).
#
#   usage: tools/scripts/install-all.sh
#
# DSH_HOME defaults to $ROOT/.dsh. Override it for side deployments — our
# standard deploy targets the buckyball repo:
#
#   DSH_HOME=<buckyball>/.dsh tools/scripts/install-all.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DSH="$ROOT/thirdparty/deepseek-harness"

export DSH_HOME="${DSH_HOME:-$ROOT/.dsh}" DSH_PROFILE=web CI=true

# ===------------------------------------------------------===#
# Step 1. Config .env file
# ===------------------------------------------------------===#
mkdir -p "$DSH_HOME"
# 目标 .env 已存在就跳过——我们的部署里 $DSH_HOME 常是 <buckyball>/.dsh，
# 那里已有手工维护的 key，覆盖即数据丢失；缺的 key 由用户手动合并。
if [ -f "$DSH_HOME/.env" ]; then
  echo "note: $DSH_HOME/.env already exists, leaving it untouched — merge any missing keys from .env.example manually" >&2
else
  cp "$ROOT/.env" "$DSH_HOME/.env"
fi

# ===------------------------------------------------------===#
# Step 2. Install harness dependencies
# ===------------------------------------------------------===#
cd "$ROOT"
pnpm install --frozen-lockfile

# ===------------------------------------------------------===#
# Step 3. Install deepseek-harness and build it
# ===------------------------------------------------------===#
git submodule update --init
cd "$DSH"
pnpm install --frozen-lockfile
pnpm run build

# ===------------------------------------------------------===#
# Step 4. Build local packages
# ===------------------------------------------------------===#
for pkg in "$ROOT"/packages/*/; do
  if [ -f "$pkg/package.json" ]; then
    (cd "$pkg" && pnpm install --frozen-lockfile && pnpm build)
  fi
done

# ===------------------------------------------------------===#
# Step 5. Install local plugins into profile
# ===------------------------------------------------------===#
pnpm dsh plugin --profile web add "$ROOT"/packages/*/

# ===------------------------------------------------------===#
# Step 6. Install third-party plugins from npm
# ===------------------------------------------------------===#
PROFILE="$DSH_HOME/profiles/web"; set +e; pnpm dsh plugin --profile web add dsh-better-sidebar@latest; set -e; (cd "$PROFILE" && pnpm approve-builds --all); pnpm dsh plugin --profile web add dsh-better-sidebar@latest
