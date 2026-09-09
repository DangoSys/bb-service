#!/usr/bin/env bash
# bootstrap-persistent-root.sh — 一次性 bootstrap bb-verify 的持久化 CI 工作区。
#
# ⚠ 定位声明：本脚本是 **fork/本机部署物料，不是上游交付物**——上游
#   没有这个脚本，也不这样建工作区（上游对照 = .github/workflows/check.yaml + regression.yml
#   配合 .github/scripts/ci_repo_lock.sh；文件名是稳定锚点，行号与 pin 一律现查）。本脚本里的
#   fork 地址、本机路径与耗时实测都只是这台机器的部署记录，不得当作上游事实引用。
#
# 背景（Phase 3，对齐上游 check.yaml 的持久化 checkout 模式）：
#   上游自托管 CI 不在 runner _work 里做干净 checkout，而是维护一份持久化检出
#   （上游用 ~/Code/buckyball + .github/scripts/ci_repo_lock.sh 做锁与复位），
#   构建产物跨 run 保留，nix build / compiler / workload 都是热树增量构建。
#   本机同理：执行依赖用户目录内已初始化的环境（热 nix store / 热构建树），
#   runner _work 只做轻量编排。持久化根固定为 /home/ROXY/bb-verify/buckyball，
#   与用户自己的 buckyball 工作副本（~/code/bb_work/buckyball）完全隔离。
#
# 用法：bb-verify runner 重建/换机时人工跑一次：
#   bash ~/code/bb_work/dsh-plugin/packages/verify-runner/ci/bootstrap-persistent-root.sh
# 幂等：目录已存在则跳过 clone；各步均有存在性检查，重跑只补缺失部分（秒级）。
#
# 2026-08-30 首次 bootstrap 实测耗时（热 nix store，网络为主要变量）：
#   clone（fork main）                                  24s
#   git submodule update --init（一级全量）             ~50min（chipyard/firesim/
#     rocket-chip/buddy-mlir 等大子模块，网络受限时更久；网络 reset 重跑即续传）
#   buddy-mlir/llvm（pinned sha, shallow fetch-by-sha）  ~1min（约 2.6G 工作树）
#   nix build                                           4.5s（store 已热）
#   bbdev api venv（bbdev devShell shellHook 建          2:05（pip 装 motia+iii-sdk，
#     bbdev/api/.venv，bbdev 命令的 iii/motia 引擎依赖）  一次性）
#   bebop spike（bebop devShell shellHook 克隆            ~6min（含 bebop flake 首次
#     riscv-isa-sim 到 bebop/src/nodes/bemu/native/spike） nixpkgs 求值 + clone）
#   bbdev config --install --chip toy                   15s
#   bbdev compiler --build '--chip toy'                 LLVM/MLIR/clang 源码构建，
#                                                         冷树数十分钟级（见
#                                                         runner-setup.md §7 实测值）
#   bbdev workload --build '--chip toy'                 依赖 compiler 产物，冷树分钟级
#   此后每个 CI run 只做增量构建（workflow 内固化的 provision 序列）。
set -euo pipefail

ROOT="${BB_VERIFY_ROOT:-/home/ROXY/bb-verify/buckyball}"
ORIGIN="${BB_VERIFY_ORIGIN:-https://github.com/mctang985211-coder/buckyball}"

step() { echo "[bootstrap $(date +%H:%M:%S)] $*"; }

if [ ! -d "$ROOT/.git" ]; then
  step "cloning $ORIGIN -> $ROOT"
  git clone "$ORIGIN" "$ROOT"
else
  step "$ROOT already cloned, skip clone"
fi

cd "$ROOT"

step "git submodule update --init (first-level; first run: full init; later: incremental no-op)"
git submodule update --init

# buddy-mlir 的嵌套子模块按需处理（compiler 构建只硬依赖 llvm，见
# bbdev/api/steps/compiler/scripts/build.py；riscv-gnu-toolchain / tt-mlir 各数 GB
# 且构建脚本不引用，有意不初始化，避免脆弱的大网络依赖）：
#   - llvm：pinned commit 用 shallow fetch-by-sha 装入（.gitmodules 标 shallow=true，
#     但其 branch=riscv 的 head 不一定等于 pinned commit，普通 submodule update 会
#     失败 —— "did not contain <sha>"）。
step "buddy-mlir/llvm (pinned commit, shallow fetch-by-sha; skipped if present)"
if [ ! -f "$ROOT/compiler/thirdparty/buddy-mlir/llvm/llvm/CMakeLists.txt" ]; then
  LLVM_DIR="$ROOT/compiler/thirdparty/buddy-mlir/llvm"
  LLVM_SHA="$(git -C "$ROOT/compiler/thirdparty/buddy-mlir" ls-tree HEAD llvm | awk '{print $4}')"
  git -C "$ROOT/compiler/thirdparty/buddy-mlir" submodule --quiet init llvm
  if [ ! -e "$LLVM_DIR/.git" ]; then
    mkdir -p "$LLVM_DIR"
    git -C "$LLVM_DIR" init -q
    git -C "$LLVM_DIR" remote add origin https://github.com/RuyiAI-Stack/llvm-project
    git -C "$ROOT/compiler/thirdparty/buddy-mlir/llvm" config extensions.partialclone origin
  fi
  git -C "$LLVM_DIR" fetch --depth=1 --filter=blob:none origin "$LLVM_SHA"
  git -C "$LLVM_DIR" checkout --detach --force FETCH_HEAD
else
  echo "  already present"
fi

step "nix build (toolchain ./result; hot nix store, expected seconds)"
nix build

# bbdev 命令本体在脚本模式下会拉起 iii 引擎 + motia worker（bbdev/api/steps），
# 二者来自 bbdev devShell shellHook 建的 $PWD(api)/.venv（pip 装 motia+iii-sdk）。
# 从 buckyball 根的 devShell 不会建它，必须显式进一次 bbdev 的 devShell。
step "bbdev api venv (bbdev/api/.venv with motia + iii-sdk; skipped if present)"
if [ ! -x "$ROOT/bbdev/api/.venv/bin/motia" ]; then
  (cd "$ROOT/bbdev" && nix develop -c true)
else
  echo "  already present"
fi

# bemu 的 Rust 构建脚本要求 spike 源码位于 bebop/src/nodes/bemu/native/spike；
# 由 bebop devShell shellHook 按 pin 的 commit 克隆（bebop/scripts/nix/bemu.nix）。
step "bebop spike clone (bebop/src/nodes/bemu/native/spike; skipped if present)"
if [ ! -f "$ROOT/bebop/src/nodes/bemu/native/spike/configure.ac" ]; then
  (cd "$ROOT/bebop" && nix develop -c true)
else
  echo "  already present"
fi

# 以下两步是 workflow 每个 run 的 provision 序列末段，这里预热一次（冷树首构）：
step "bbdev config --install (generate chip configs; ~15s; 无参=上游 check.yaml 同款)"
nix develop -c bbdev config --install

step "bbdev compiler --build '--chip toy' (LLVM/MLIR/clang source build; first run is long)"
nix develop -c bbdev compiler --build '--chip toy'

step "bbdev workload --build '--chip toy' (needs compiler artifacts)"
nix develop -c bbdev workload --build '--chip toy'

step "done. Persistent root ready at $ROOT (origin: $(git remote get-url origin), HEAD: $(git log --oneline -1))"
