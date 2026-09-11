/**
 * Failure experience for the audit-reject situation, injected after
 * `buckyball_ball_audit` returns REQUIRES FIX: how to read the per-check
 * details and the high-frequency failing items. Prompt content stays Chinese
 * by plugin-family convention.
 * @module dsh-ball-designer/prompts/audit-reject
 */

/**
 * Build the audit-reject experience prompt.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param ball - ball directory name under `examples/balls/`.
 * @param core - target core directory name under `examples/cores/`.
 * @returns the experience text.
 */
export function auditRejectPromptText(repoPath: string, ball: string, core: string): string {
  const ballsRoot = `${repoPath}/examples/balls`
  const isaRoot = `${repoPath}/bb-tests/workloads/lib/bbhw/isa`
  const chipsRoot = `${repoPath}/examples/chips`
  return `# Buckyball 新 ball 设计 · audit 判 REQUIRES FIX（${ball} / ${core}）

逐项看 \`checks[]\` 里 \`pass: false\` 的 \`detail\`，改完**重跑 audit**，全 pass 才继续。高发项（模板、先例、现查配方的完整展开在 skill \`ball-design-guide\`，仓库事实在 \`bb-knowledge\`）：

- **funct7-literals / isa-macro**：funct7 只许 \`BB_FUNC7(<MNEMONIC>)\` 助记符引用；ball 的 ISA 头文件与 MLIR lit 文件禁止任何 funct7 数字字面量（\`#define X_FUNC7 50\` / \`BB_FUNC7(50)\` / \`funct7 = 50\` / \`BUCKYBALL_INSTRUCTION_*(.., 50)\` 末位实参都算）。数值由注册表 ballISA 生成的 \`ballISA.h\` 给出。\`${isaRoot}\` 只放基础 mem/frontend 宏，ball 不在那里加文件；ctest 侧用 \`#include <isa/<ball>.h>\` 取用。
- **core-registry**：注册不变量是机检本体（ballNum 与行数相等、ballId 从 0 连续无洞、id/name/mnemonic/funct7 无重复、每球 ≥1 条 ISA、带宽为正、config= 悬空即抛错）。core balldomain TOML 三处改动缺一不可：\`ballIdMappings\` 加行（ballId / ballName / ballClass / config / inBW / outBW）、\`ballNum\` +1、\`ballISA\` 加行（mnemonic / funct7 / bid）——本 ball 的行必须进 \`balldomain=\` 指向的那份注册表。
- **arch-ballclass / ball-emu-contract**：BBus 按 ballClass 反射实例化（FQCN + \`(GlobalConfig)\` 构造器），Scala 包名/类名必须与注册 ballClass **全等**；\`${ballsRoot}/<ball>/emu/src/lib.rs\` 的 \`const BALL_CLASS: &str\` 同样全等，\`execute_known\` / \`cycles_after_issue\` 返回 \`Option\`，ballClass 不匹配返回 None。core 侧没有任何 emu 文件可改。
- **compiler-integration**：最小 compiler 集是交付必做项——\`compiler/src/Dialect/Buckyball/\` 下**恰一个** \`*.td\`（0 个或多个都被判死）+ \`Transforms/LegalizeForLLVMExport.cpp\`。**LLVM 出口形态只有一个**：方言 \`*.td\` **不**继承 \`Buckyball_IntrOpBase\`（那条路会生成 \`llvm::Intrinsic::riscv_bb_<mnemonic>\` 的无条件引用，fork 的枚举是冻结的，枚举不存在就是编译期挂），改在 \`LegalizeForLLVMExport.cpp\` 里发通用 \`CustomIntrOp\` + \`buckyball_target::getBuckyballFunct7("<MNEMONIC>")\`。core 侧接线五处中**第 3、4、5 处是构建门**：只漏第 3 处 → 链接期 \`undefined reference\`；只漏 4 或 5 → pattern 编进去了但没人调，该 ball 的 op 到 LLVM 导出阶段不降级。
- **chip-regression / mlir-regression**：ctest 与 mlirtest 的 binary stem 逐条进 \`${chipsRoot}/<chip>/regression/batch/bemu/workloads-{elf,pk}.toml\`。**stem 第二个 token 是编译器 target 名，不是 chip 目录名也不是 design 文件名**（生成链：\`BUCKYBALL_CTEST_TARGET\` / \`BUCKYBALL_MLIR_ACTIVE_TARGET\` ← \`BUCKYBALL_TARGETS\` ← \`--print-targets\` 的 \`profile.name\` ← \`_target_name(core) = core.role or core.pkg\`；toy / pebble 上三者恰巧同值，别把巧合当规则）。**verilator 列表只放 small tests**，bank tests 仅 bemu。MLIRTest 三件套：\`${ballsRoot}/<ball>/workloads/mlir_tests/{bank,ball}/\` 下 \`<name>.mlir\` + \`<name>_main.cpp\` + 组内 \`CMakeLists.txt\`，模板 = transpose 的双目录。pk 的**执行**不进验收（非 rushB 的 verilator batch 只跑 elf-tests），排查预算只投 elf lane。`
}
