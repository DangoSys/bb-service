/**
 * Stable ModelTest e2e workload guidance for the initial, chip-agnostic
 * model-adaptation stage. Repository facts are supplied by `buckyball_catalog`
 * and checked by `buckyball_workload_audit` at runtime.
 * @module bb-buckyball-agent-plugin/prompt
 */

/**
 * Build the workload playbook with the deployment repository path.
 * @param repoPath - absolute path of the local buckyball checkout.
 * @returns the prompt section text.
 */
export function playbookText(repoPath: string): string {
  return `# Buckyball ModelTest e2e workload construction (initial model adaptation)

Turn the user's neural-network model link into one validated workload under:
${repoPath}/bb-tests/workloads/src/ModelTest/e2e

This is the initial, chip-agnostic adaptation stage. The workload is
model-side only: it does not bind a chip/core, does not use rushB, and never
runs on a simulator or FPGA. Chip layout binding (archs/buckyball), per-core
compilers, rushB, and bemu/verilator execution are all later stages — do not
do their work, and do not copy their assets from references.

## Completion contract

A completed workload has all of these results:

1. Its files and registration mirror the current-stage subset of the closest
   existing workload of the same model class: importer, one *-main.cpp driver,
   model CMakeLists, runtime assets, HANDOFF.md — nothing else.
2. Its <x>-model-build target configures and builds with the generic Buddy
   compiler build that sourceme.sh exports. No per-core compiler is needed.
3. An x86 host result, or a local NV GPU result when selected, executes the
   generated artifacts and agrees with an independent canonical implementation
   on one fixed input. Compare the full output vector, not only an argmax.
4. buckyball_workload_audit returns ACCEPT for the workload.

Write only:
- the new directory under models/models/<X>/,
- its three registration entries: the MODEL reset list in
  e2e/models/CMakeLists.txt, the MODEL_<X> branch in
  e2e/models/models/CMakeLists.txt, and the MODEL_CMAKE dict in
  bbdev/api/steps/workload/01_build_event.step.py,
- HANDOFF.md inside the new directory.

Do NOT do any of the following — each is a later stage or another workflow:
- create archs/buckyball/<chip>/<X>/ layout directories or edit any arch CMake;
- select a chip/core for the workload, configure a per-core compiler build
  (build-<core>), or set BUDDY_EXTERNAL_DIALECTS_DIR yourself;
- wire rushB targets, or run anything on bemu, verilator, qemu, or FireSim;
- replicate quant/, trace/, perfetto, or specs/*.json + *Runner plugin (RAX)
  assets from references — they are later-stage or other-workflow products;
- edit bbdev MODEL_TARGETS / MODEL_LAYOUT, or any file outside the write set
  above. Existing framework and reference workloads are upstream dependencies.

## Environment initialization

Run this at the start of every shell call because dsh shell calls do not
preserve exports:

\`\`\`bash
source ${repoPath}/sourceme.sh
export HF_ENDPOINT="\${HF_ENDPOINT:-https://hf-mirror.com}"
export NO_PROXY="\${NO_PROXY:+\${NO_PROXY},}hf-mirror.com,.hf-mirror.com"
export no_proxy="\${NO_PROXY}"
export HF_HUB_DISABLE_XET=1
export HF_HUB_ETAG_TIMEOUT="\${HF_HUB_ETAG_TIMEOUT:-30}"
export HF_HUB_DOWNLOAD_TIMEOUT="\${HF_HUB_DOWNLOAD_TIMEOUT:-120}"
\`\`\`

sourceme.sh exports the generic Buddy compiler build
(BUDDY_MLIR_BUILD_DIR=.../buddy-mlir/build, plus BUDDY_BINARY_DIR, PYTHONPATH,
PATH, and RISCV); the e2e configure FATALs when BUDDY_MLIR_BUILD_DIR is unset.
This single generic build covers everything this stage needs.

Configuring bb-tests hard-requires -DBUCKYBALL_WORKLOAD_CHIP and
-DBUCKYBALL_WORKLOAD_CORE and checks that the compiler cache matches the core.
Pass \`-DBUCKYBALL_WORKLOAD_CHIP=toy -DBUCKYBALL_WORKLOAD_CORE=toy\` as the
placeholder consistent with the generic build: it only satisfies configure and
binds nothing at this stage. bbdev's CLI also hard-requires a chip argument;
drive cmake/python directly instead of bbdev for builds.

Before downloading assets, check mirror reachability and whether HF_TOKEN is
available without printing its value. Public models may run anonymously.

## Construction sequence

1. Call buckyball_model_info, then read the official model config/source for
   layer types, real shapes, dtype, preprocessing, and checkpoint identity.
2. Call buckyball_catalog and inspect nearby e2e references of the same model
   class. Use only their current-stage subset as the template. Do not use the
   RAX family (models with specs/*.json and a *Runner.cpp plugin, such as
   paligemma, sam2, BgeM3, or Qwen3VL) as templates — they target a different
   workflow and their runners are load-only stubs. The e2e README.md, docs/,
   and platforms/ are upstream buddy-examples leftovers describing the
   Gemmini/FireSim flow; do not follow them.
3. Run the official Transformers/torchvision implementation, or the model
   repository's original implementation, with real weights and one fixed input.
   Keep one CPU case at or below five seconds; use local NV GPU when CPU cannot
   meet that bound. The reference script writes a model-appropriate full-output
   artifact (for example logits, tokens, or an embedding) to a reproducible
   location under bb-tests and records preprocessing, dtype, tolerance, and
   runtime.
4. Build the smallest file set justified by the references. A local model.py is
   an importer adapter only: it must pass direct parity against the canonical
   implementation on the fixed input, and it is never a golden source. Quant
   packaging and trace instrumentation are not part of this stage.
5. Produce the final forward*.mlir, every subgraph*.mlir, and every arg*.data
   blob once through the e2e import path (the model CMakeLists custom command
   plus the <x>-model-build target). The host comparison consumes byte-identical
   artifacts; record SHA-256 values for both locations. Lower those same
   artifacts for the host through the manual x86 pipeline (buddy-opt generic
   CPU lowering, buddy-translate --buddy-to-llvmir, buddy-llc
   -mtriple=x86_64), link the driver with the host C++ toolchain and the
   CRunnerUtils sources, run it, and compare the full output vector against
   the canonical artifact. No e2e CMake target exists for the host run; the
   ordinary e2e executable targets produce riscv64 objects for later stages.
6. Call buckyball_workload_audit with the model directory name, the
   final-artifact directory, the host-artifact directory, and the reference
   output artifact. Resolve every reported failure before delivery. Finish
   after the <x>-model-build build and host comparison pass.

## HANDOFF.md

Use exactly these compact sections:

1. Artifacts: file inventory and compiler-build path.
2. Canonical Reference: implementation, checkpoint, fixed input, full-output
   file, output summary, tolerance, runtime, and reproduction command.
3. Host Comparison: command, full-vector result, and SHA-256 equality for all
   graph and parameter artifacts.
4. Build Binding: configure/build commands (including the toy placeholder),
   compiler build path, target, and artifact identity.
5. Known Limitation: only evidenced limits that affect this workload.

Every claim cites command output or a file location. Repository files and the
catalog are authoritative. Preserve reference naming, CMake target structure,
data ordering, and generated-artifact conventions. Canonical acceptance and
generated execution must remain independent implementations on the same fixed
input.`
}
