/**
 * Failure experience for the ball-designer workflow, injected after
 * `buckyball_ball_audit` REQUIRES FIX / errors or after a failed delivery
 * command: the known-pitfalls playbook per stage, the evidence-list PRE-FAIL
 * rules, and the FAIL-report attribution decision tree. Prompt content stays
 * Chinese by plugin-family convention.
 * @module dsh-ball-designer/prompts/fail-exp
 */

/**
 * Build the failure-experience prompt.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param operation - the failed operation (audit call or shell command), when known.
 * @returns the failure-playbook text.
 */
export function failExpPromptText(repoPath: string, operation?: string): string {
  const ballsRoot = `${repoPath}/examples/balls`
  const isaRoot = `${repoPath}/bb-tests/workloads/lib/bbhw/isa`
  const chipsRoot = `${repoPath}/examples/chips`
  return `# Buckyball 新 ball 设计 · 失败经验手册

${operation ? `失败的操作：${operation}\n\n` : ''}出事先别乱改。按下面对号入座，逐条排除；每条的完整展开（模板、先例、现查配方）在 skill \`ball-design-guide\`，仓库事实在 \`bb-knowledge\`。

## 静态验收（\`buckyball_ball_audit\`）REQUIRES FIX

逐项看 \`checks[]\` 里 \`pass: false\` 的 \`detail\`，改完**重跑 audit**，pass 才继续。高发项：

- **funct7-literals / isa-macro**：funct7 只许 \`BB_FUNC7(<MNEMONIC>)\` 助记符引用；ball 的 ISA 头文件与 MLIR lit 文件禁止任何 funct7 数字字面量（\`#define X_FUNC7 50\` / \`BB_FUNC7(50)\` / \`funct7 = 50\` / \`BUCKYBALL_INSTRUCTION_*(.., 50)\` 末位实参都算）。数值由注册表 ballISA 生成的 \`ballISA.h\` 给出。\`${isaRoot}\` 只放基础 mem/frontend 宏，ball 不在那里加文件；ctest 侧用 \`#include <isa/<ball>.h>\` 取用。
- **core-registry**：注册不变量是机检本体（ballNum 与行数相等、ballId 从 0 连续无洞、id/name/mnemonic/funct7 无重复、每球 ≥1 条 ISA、带宽为正、config= 悬空即抛错）。core balldomain TOML 三处改动缺一不可：\`ballIdMappings\` 加行（ballId / ballName / ballClass / config / inBW / outBW）、\`ballNum\` +1、\`ballISA\` 加行（mnemonic / funct7 / bid）——本 ball 的行必须进 \`balldomain=\` 指向的那份注册表。
- **arch-ballclass / ball-emu-contract**：BBus 按 ballClass 反射实例化（FQCN + \`(GlobalConfig)\` 构造器），Scala 包名/类名必须与注册 ballClass **全等**；\`${ballsRoot}/<ball>/emu/src/lib.rs\` 的 \`const BALL_CLASS: &str\` 同样全等，\`execute_known\` / \`cycles_after_issue\` 返回 \`Option\`，ballClass 不匹配返回 None。core 侧没有任何 emu 文件可改。
- **compiler-integration**：最小 compiler 集是交付必做项——\`compiler/src/Dialect/Buckyball/\` 下**恰一个** \`*.td\`（0 个或多个都被判死）+ \`Transforms/LegalizeForLLVMExport.cpp\`。**LLVM 出口形态只有一个**：方言 \`*.td\` **不**继承 \`Buckyball_IntrOpBase\`（那条路会生成 \`llvm::Intrinsic::riscv_bb_<mnemonic>\` 的无条件引用，fork 的枚举是冻结的，枚举不存在就是编译期挂），改在 \`LegalizeForLLVMExport.cpp\` 里发通用 \`CustomIntrOp\` + \`buckyball_target::getBuckyballFunct7("<MNEMONIC>")\`。core 侧接线五处中**第 3、4、5 处是构建门**：只漏第 3 处 → 链接期 \`undefined reference\`；只漏 4 或 5 → pattern 编进去了但没人调，该 ball 的 op 到 LLVM 导出阶段不降级。
- **chip-regression / mlir-regression**：ctest 与 mlirtest 的 binary stem 逐条进 \`${chipsRoot}/<chip>/regression/batch/bemu/workloads-{elf,pk}.toml\`。**stem 第二个 token 是编译器 target 名，不是 chip 目录名也不是 design 文件名**（生成链：\`BUCKYBALL_CTEST_TARGET\` / \`BUCKYBALL_MLIR_ACTIVE_TARGET\` ← \`BUCKYBALL_TARGETS\` ← \`--print-targets\` 的 \`profile.name\` ← \`_target_name(core) = core.role or core.pkg\`；toy / pebble 上三者恰巧同值，别把巧合当规则）。**verilator 列表只放 small tests**，bank tests 仅 bemu。MLIRTest 不是可选扩展：\`${ballsRoot}/<ball>/workloads/mlir_tests/{bank,ball}/\` 三件套（\`<name>.mlir\` + \`<name>_main.cpp\` + 组内 \`CMakeLists.txt\`），模板 = transpose 的双目录，**不是 matrix**（上游已无 matrix 球）。pk 的**执行**不进验收（非 rushB 的 verilator batch 只跑 elf-tests），排查预算只投 elf lane。

## 构建期 FATAL 高发

- **ctest 100 行硬门**：单个 ctest \`.c\` 不超过 **100 行**——\`bb-tests/workloads/src/CTest/CMakeLists.txt\` 的 \`buckyball_enforce_ctest_line_limit\` 在 \`add_buckyball_ctest\` 里逐文件计数、超限直接 \`FATAL_ERROR\`，报错文案还点明「Do not evade this check by moving functional code into headers」——**把功能挪进 \`.h\` 规避属禁止项**，超行就拆成多个聚焦 ctest。测试形态：**small**（短 shape / 手写向量 / 边界 / 非法输入）+ **bank**（iter≈BANK_LINES，srand/random 向量；**仅 bemu 跑**，不进 verilator 清单）。

## fail-hard 违例（语义层 bug，audit 不一定拦得住）

全链（ctest / emu / RTL / compiler）对非法输入用**同一套** panic/assert，禁软默认、禁静默兜底、禁为单层方便改语义的 fallback——gold = ctest 语义，任何一层自定语义都是 bug。bemu \`exec\` 非法 bank / 未分配 / 越界 / 不支持 layout 一律 \`panic!\`，不返回哨兵值（\`unwrap_or(..)\` / \`Ok(None)\` 这类软默认形态 audit 的 \`ball-emu-contract\` 会记一条非阻断 warning）。

## RTL 硬约束（逐条自查，违反即 verilator 轮挂）

- **SRAM 读延迟 1 cycle**：\`resp.valid\` 在 \`req.fire\` 的下一拍，禁止当拍读数据；
- \`cmdReq.fire\` 时锁存全部字段（含 rob_id）；
- FSM \`idle → read → compute → write → complete → idle\`；\`status.idle/running\` 与 FSM 状态映射正确；
- 显式位宽（\`+&\`、足够宽的 UInt），只用仓内已有 API；
- 硬阻止同 bank 读写破坏源数据（op1_bank 与 wr_bank 冲突要挡下）。

## 证据清单 PRE-FAIL（\`validate-manifest.mjs\` 机检，任一违规直接 VERDICT: FAIL）

- **\`chip:\` 必填、且写实物名**：取值 = \`examples/chips/<chip>/\` 的目录名（\`pebble\` / \`toy\`）；缺该行直接 PRE-FAIL，写 \`examples/cores/\` 下的同名 core 名也 PRE-FAIL（core 不是 chip）。
- **不用的可选行整行删掉**：留着 \`<stem>\` 这种 \`<…>\` 占位 = 没填表，机检判「清单模板未填」并 PRE-FAIL（受管的是 \`probe:\` / \`perf:\` / \`ball-expect:\` 三类声明行）。
- **注释必须独占一行，不写行内 \`#\` 注释**：字段值按「到行尾为止」匹配；剥除尾巴还要求 \`#\` 前有空白——\`chip: toy# 必填\` 这种无空格写法照样让整个字段读不出来。注释写在上一行独占一行，两种解析口径下都成立。
- **\`probe:\` 有相位白名单 = 无 phase / \`c-bemu\` / \`bind\`**：\`rtl\` 轮的 plan 根本不生成 probe 步骤，在 rtl 轮声明 \`probe:\` 是 PRE-FAIL。rtl 轮的性能仪器是 \`--pmctrace\` → \`pmc-evidence\`，与 \`probe:\` 无关，别把 perf 的承诺写串。
- **声明行的形态 = 行首**：字段按「行首（可带 \`-\` / \`*\` 项目符号与开头反引号）+ 名字 + 冒号 + 值到行尾」识别，散文句子里提一句 \`probe:\` / \`chip:\` / \`--model x\` **不**构成声明；反过来，**顶到行首的词形即使没填对，也不会被无声放过**，它会被语法门点名成 \`语法非法\` = PRE-FAIL。\`--model\` 更严——唯一合法形态是整行 \`--model <模型键>\`，所以 ball 轮正文里别让 \`--model\` 词形顶到行首；要谈模型就写「模型名」，不带 \`--\`。
- **\`perf:\` 只带一个 stem token，且配对规则按仪器分相**：\`rtl\` 轮的对照基由本轮 \`--pmctrace\` 自产的 \`pmc-evidence\` 提供，**不要求**同 stem 的 \`probe:\` 行；\`c-bemu\` 轮量的是 \`probe-evidence.cycles\`，**必须**有同 stem 的 \`probe:\` 行才有对照基，缺了即 PRE-FAIL。两个仪器的数不得互减。
- stem 写错或不存在 → 该项 FAIL（证据清单与实物不符）。

## 读 FAIL 报告（归因决策树）

FAIL → PR comment（\`gh pr comment\`），首部 ❌ FAIL + 一句归因摘要。**FAIL 报告四要素**：失败命令原样（submit 参数、实际 argv、taskId、state/exitCode、日志路径）；日志 tail 关键段；疑似归因（含证据与排除理由）；nextest JUnit 解析（无产物时明确说 0 条用例）。拿到失败报告先问一个问题：**bemu 过了吗？**

- **bemu 挂 → 修契约 / 语义 / 测试 / emu，禁碰 RTL**（先 bemu 后 RTL）；
- **bemu 过、verilator 挂 → RTL / 时序问题**。入口 = **本插件自持的日志五层**（\`bbdev/server.log\` → \`stdout.log\` → \`disasm.log\` → \`${repoPath}/log/<时间戳>-*/bdb.ndjson\` 的 NDJSON trace 行 → waveform）与 **7 个失败模式**，两者的完整展开在 skill \`ball-design-guide\` 的读报告一节，按顺序逐个排除；
- 修复 → push 更新 PR → 等下一轮验证，**循环直到 PASS**。

## 交付动作失败

推送 / 开 PR 失败就停下报告，不要假装已交付。先读 stderr 归因（网络 / 认证 / 分支保护），网络类失败不要无脑重试——确认代理或离线方案后再动。`
}
