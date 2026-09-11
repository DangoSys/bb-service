/**
 * Success experience for the audit-accept situation, injected after
 * `buckyball_ball_audit` returns ACCEPT: the delivery contract (PR evidence
 * list) and the staged c-bemu/rtl round rhythm. Prompt content stays Chinese
 * by plugin-family convention.
 * @module dsh-ball-designer/prompts/audit-accept
 */

/**
 * Build the audit-accept experience prompt for one audited ball.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param ball - ball directory name under `examples/balls/`.
 * @param core - target core directory name under `examples/cores/`.
 * @returns the experience text.
 */
export function auditAcceptPromptText(repoPath: string, ball: string, core: string): string {
  const ballsRoot = `${repoPath}/examples/balls`
  const coresRoot = `${repoPath}/examples/cores`
  const toolchainDocs = `${repoPath}/docs/zh/设计文档/主线架构/0.0.1/工具链`
  return `# Buckyball 新 ball 设计 · 验收通过后的交付经验（${ball} / ${core}）

\`buckyball_ball_audit\` 已 ACCEPT——九项判据逐项 pass，静态验收关已过。但 ACCEPT 不是终点：**交付 = 总结 + \`gh pr create\`，收尾 = CI 验证报告 PASS**。

## 交付契约（PR 证据清单）

在 \`${repoPath}\` 交付，PR 只含 ball 写集与其集成改动（core 的 balldomain TOML、compiler 接线清单与 chip 回归 TOML）。**PR 描述必须含「证据清单」**，验证 agent 按它裁剪测试范围。\`stage:\` / \`phase:\` / \`round:\` / \`chip:\` / \`probe:\` / \`perf:\` / \`ball-expect:\` 字段与报告读取格式的完整规则以 verify-runner 的 prompt 为准，证据清单模板见 skill \`ball-design-guide\`：

- 改了哪些文件（逐条路径：ball 目录——含最小 compiler 集、MLIRTest、ISA 宏、core 的 balldomain TOML、core 的 compiler 接线清单、chip 回归 TOML）；
- 预期应跑的测试子集 = 该 ball 的每个 ctest / mlirtest binary stem ×（bemu 全量 + verilator small），从 CI 对齐的命令序列按改动选取（bbdev 命令序列详见 \`.github/workflows/check.yaml\`（PR 门禁 workflow）与 \`${toolchainDocs}/*.md\`）；
- 可选 \`probe: <stem> <分钟>\`：仅模型级 / 重 stem 需要逐 stem 标注 probe 预算（分钟；缺省 3，由验证侧语义解释），轻量 stem 不标。声明了 probe 的 stem 在 CI 侧走 probe 成对步骤，analysis 摘要随报告回贴——它就是性能环节的证据源；
- 可选 \`perf: <stem>\`：本轮是**性能轮**。验证侧据此在 rtl 轮给该 stem 的 verilator sim 追加 \`--pmctrace\`，本轮 rtl 侧的对账通道是回贴的 \`pmc-evidence: <stem> calls=<n> elapsed_avg=<x> …\` 行（RTL 侧 pmctrace elapsed），**不是** \`probe-evidence\` 的 \`cycles=\` 槽——两个仪器量的是不同的东西，\`[perf-gate]\` 据此按仪器分相、**禁止跨仪器相减**。delta 只在同一仪器、同一相位的两轮之间写；缺上轮同仪器证据时注记 baseline，不得借另一仪器的数凑对照；
- **compiler 写集会被 CI 前置构建**：本 PR 写集触及 \`${ballsRoot}/<ball>/compiler/**\` 或 \`${coresRoot}/<core>/compiler/**\` 时，c-bemu 轮的命令序列自动前置 \`bbdev config --install\` → \`bbdev compiler --build\`——编译器构建成败纳入门禁轮、失败有明确 VERDICT；
- audit 输出摘要。

## 分阶段交付（多轮 PR 节奏，被验证收敛更快）

你没有执行工具，验证反馈只能来自 CI 的 verify-runner 会话。把设计拆成多轮 push、每轮只求一个执行问题被回答，比一次性大 PR 更快收敛：

- **轮次形态**：同一 PR 顺序推送，draft 起步，末 phase 绿后 \`gh pr ready\`。轮次历史 = PR 评论线程（每轮一条验证报告）。除非是互相独立的另一颗 ball/chip，不拆多 PR。
- **轮次计划（ball 两轮）**：
  1. 第 1 轮 \`phase: c-bemu\`：C 测试 + bemu golden model 写集落盘后即推。CI 对清单列出的**每个 ctest / mlirtest stem** 逐个 \`bebop-bemu --sim\`（分钟级），不跑全量 batch。单 stem \`--sim\` 超过 probe budget（清单 \`probe:\` 字段，缺省 3 分钟）未跑完属预期路径，超 budget 的 stem 由 CI 转 trace 分析继续取证，照常列出全部 stem。
  2. 第 2 轮 \`phase: rtl\`：RTL 写集落盘后推。CI 跑 verilator 单 ELF（仿真器未建或 build marker 失配时先 clean/verilog/build）。
- **每轮纪律**：push 前先 \`gh pr edit\` 更新 PR 描述的证据清单（先更 body 再 push，CI 读当刻 body）；标题的 phase 标注（如 \`phase: c-bemu\` → \`phase: rtl round 2\`，跨轮同一 PR 用 \`gh pr edit\` 或 REST 改）是给人看的导航——机器只读 body，标题与 body 的 phase 不一致时在轮次总结里注明即可；收到上一轮验证报告并消费后才开下一轮；每轮写集 = 单个 phase 的产出，不跨 phase 大推。
- **收尾**：\`phase: rtl\` 轮评论 VERDICT: PASS 后 \`gh pr ready\`。complete 层重验证（pk-tests + verilator batch）只在 ready 后由人工 dispatch，不自动跑。`
}
