#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DSH="$ROOT/thirdparty/deepseek-harness"

export DSH_HOME="$ROOT/.dsh" DSH_PROFILE=web CI=true

mkdir -p "$DSH_HOME" "$DSH_HOME/profiles/web"

# ===------------------------------------------------------===#
# Step 1. Install harness dependencies
# ===------------------------------------------------------===#
cd "$ROOT"
pnpm install --frozen-lockfile

# ===------------------------------------------------------===#
# Step 2. Install deepseek-harness and build it
# ===------------------------------------------------------===#
git submodule update --init
cd "$DSH"
pnpm install --frozen-lockfile
pnpm run build

# ===------------------------------------------------------===#
# Step 3. Build local packages
# ===------------------------------------------------------===#
packages=(env-builder collaboration agent-observer ball-designer chip-designer env-sidebar pr-reviewer self-update singularity verify-runner workload-integration)
for pkg in "${packages[@]}"; do
  (cd "$ROOT/packages/$pkg" && pnpm install --frozen-lockfile && pnpm build)
done

# ===------------------------------------------------------===#
# Step 4. Install local plugins into profile
# ===------------------------------------------------------===#
web_packages=(env-builder collaboration agent-observer ball-designer chip-designer env-sidebar pr-reviewer self-update singularity workload-integration)
plugins=()
for pkg in "${web_packages[@]}"; do
  case "$pkg" in
    collaboration|singularity) plugins+=("$ROOT/packages/$pkg/bundle") ;;
    *) plugins+=("$ROOT/packages/$pkg") ;;
  esac
done
pnpm dsh plugin --profile web add "${plugins[@]}"

# ===------------------------------------------------------===#
# Step 5. Apply profile patch after all plugin adds
# ===------------------------------------------------------===#
cp "$ROOT/config.yml" "$DSH_HOME/profiles/web/cordis.patch.yml"
