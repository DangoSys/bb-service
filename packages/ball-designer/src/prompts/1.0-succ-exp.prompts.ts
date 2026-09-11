/**
 * Success experience for the ball-designer workflow, injected after
 * `buckyball_ball_audit` returns ACCEPT: what a good deliverable looks like,
 * the delivery contract (PR evidence list), the staged c-bemu/rtl round
 * rhythm, and how to consume a PASS report. Prompt content stays Chinese by
 * plugin-family convention.
 * @module dsh-ball-designer/prompts/succ-exp
 */

/**
 * Build the success-experience prompt for one audited ball.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param ball - ball directory name under `examples/balls/`.
 * @param core - target core directory name under `examples/cores/`.
 * @returns the success-experience text.
 */
export function succExpPromptText(repoPath: string, ball: string, core: string): string {
  const ballsRoot = `${repoPath}/examples/balls`
  const coresRoot = `${repoPath}/examples/cores`
  const toolchainDocs = `${repoPath}/docs/zh/设计文档/主线架构/0.0.1/工具链`
  return `# Buckyball 新 ball 设计 · 验收通过后的交付经验（${ball} / ${core}）

\`buckyball_ball_audit\` 已 ACCEPT——九项判据逐项 pass，静态验收关已过。但 ACCEPT 不是终点：**交付 = 总结 + \`gh pr create\`，收尾 = CI 验证报告 PASS**。以下是这条路上被验证过的做法。

## 交付契约（PR 证据清单）

在 \`${repoPath}\` 交付，PR 只含 ball 写集与其集成改动（core 的 balldomain TOML、compiler 接线清单与 chip 回归 TOML）。**PR 描述必须含「证据清单」**，验证 agent 按它裁剪测试范围。以下 \`stage:\` / \`phase:\` / \`round:\` / \`chip:\` / \`probe:\` / \`perf:\` / \`ball-expect:\` 字段与报告读取格式，都是**本插件家族与 verify-runner 的私有契约，上游 buckyball 无对应物**（完整字段规则与形态约束以 verify-runner 的 prompt 为准），证据清单模板见 skill \`ball-design-guide\`：

- 改了哪些文件（逐条路径：ball 目录——含最小 compiler 集、MLIRTest、ISA 宏、core 的 balldomain TOML、core 的 compiler 接线清单、chip 回归 TOML）；
- 预期应跑的测试子集 = 该 ball 的每个 ctest / mlirtest binary stem ×（bemu 全量 + verilator small），从 CI 对齐的命令序列按改动选取（bbdev 命令序列详见 \`.github/workflows/check.yaml\`（PR 门禁 workflow）与 \`${toolchainDocs}/*.md\`）；
- 可选 \`probe: <stem> <分钟>\`：仅模型级 / 重 stem 需要逐 stem 标注 probe 预算（分钟；缺省 3，由验证侧语义解释），轻量 stem 不标。声明了 probe 的 stem 在 CI 侧走 probe 成对步骤，analysis 摘要随报告回贴——它就是性能环节的证据源；
- 可选 \`perf: <stem>\`：本轮是**性能轮**。验证侧据此在 rtl 轮给该 stem 的 verilator sim 追加 \`--pmctrace\`，本轮 rtl 侧的对账通道是回贴的 \`pmc-evidence: <stem> calls=<n> elapsed_avg=<x> …\` 行（RTL 侧 pmctrace elapsed），**不是** \`probe-evidence\` 的 \`cycles=\` 槽——两个仪器量的是不同的东西，\`[perf-gate]\` 据此按仪器分相、**禁止跨仪器相减**。delta 只在同一仪器、同一相位的两轮之间写；缺上轮同仪器证据时注记 baseline，不得借另一仪器的数凑对照；
- **compiler 写集会被 CI 前置构建**：本 PR 写集触及 \`${ballsRoot}/<ball>/compiler/**\` 或 \`${coresRoot}/<core>/compiler/**\` 时，c-bemu 轮的命令序列自动前置 \`bbdev config --install\` → \`bbdev compiler --build\`——编译器构建成败纳入门禁轮、失败有明确 VERDICT，这是验证侧机械行为，**不要**因为「c-bemu 轮只验 C+bemu」就以为 compiler 写集不进 CI 判定面；
- audit 输出摘要。

## 分阶段交付（多轮 PR 节奏，被验证收敛更快）

你没有执行工具，验证反馈只能来自 CI 的 verify-runner 会话。把设计拆成多轮 push、每轮只求一个执行问题被回答，比一次性大 PR 更快收敛：

- **轮次形态**：同一 PR 顺序推送，draft 起步，末 phase 绿后 \`gh pr ready\`。轮次历史 = PR 评论线程（每轮一条验证报告）。除非是互相独立的另一颗 ball/chip，不拆多 PR。
- **轮次计划（ball 两轮）**：
  1. 第 1 轮 \`phase: c-bemu\`：C 测试 + bemu golden model 写集落盘后即推。CI 对清单列出的**每个 ctest / mlirtest stem** 逐个 \`bebop-bemu --sim\`（分钟级），不跑全量 batch。单 stem \`--sim\` 超过 probe budget（清单 \`probe:\` 字段，缺省 3 分钟）未跑完属预期路径，超 budget 的 stem 由 CI 转 trace 分析继续取证，照常列出全部 stem。
  2. 第 2 轮 \`phase: rtl\`：RTL 写集落盘后推。CI 跑 verilator 单 ELF（仿真器未建或 build marker 失配时先 clean/verilog/build）。
- **每轮纪律**：push 前先 \`gh pr edit\` 更新 PR 描述的证据清单（先更 body 再 push，CI 读当刻 body）；标题的 phase 标注（如 \`phase: c-bemu\` → \`phase: rtl round 2\`，跨轮同一 PR 用 \`gh pr edit\` 或 REST 改）是给人看的导航——机器只读 body，逐轮同步属建议项：标题与 body 的 phase 不一致时，在轮次总结里注明即可；收到上一轮验证报告并消费后才开下一轮；每轮写集 = 单个 phase 的产出，不跨 phase 大推。
- **收尾**：\`phase: rtl\` 轮评论 VERDICT: PASS 后 \`gh pr ready\`。complete 层重验证（pk-tests + verilator batch）只在 ready 后由人工 dispatch，不自动跑。

## 读 PASS 报告

回流载体：PASS → PR review（\`gh pr review --approve\` + body；同账号自我审批会被 GitHub 拒绝，实测降级为 COMMENT review，报告格式不变）。报告首部有结论标记（✅ PASS + 一句归因摘要）；headless 退出码不表达 PASS/FAIL。**PASS 报告五段结构**：①改动核对（diff 与证据清单一致性、注释内容与寄存器/ISA 布局核对）；②执行的命令表（bbdev 三件套 command/operation/args、state、exit，含失败重试与环境性失败，逐行如实）；③关键输出（每命令用例数/JUnit 计数、关键测试项逐条 PASS 与耗时）；④覆盖面分析（验证 agent 会核对证据清单并指出错误，必要时按预期测试补跑兑现）；⑤环境性失败归因（标明「非本 PR 问题」并给修复建议）。任务收尾：把 PR 链接、audit 摘要与验证证据写进最终总结。

## 性能环节（非交付必做；**有 probe 证据即必做**）

本节是本插件家族与 verify-runner 的扩展，上游 \`check.yaml\` 与 \`.agents/skills/\` 无对应物。性能环节不改变交付必做性：没有 probe 证据时无事可做，也**不得**写任何性能结论；一旦本 ball / 本 chip 的 probe 轮跑出了数据，它就是必做项。

本环节的执行者是 CI 回贴的读者（下一轮的你自己），判据全部来自回贴内容：

- **性能优化迭代契约（家族条款）**：每个优化轮次在 PR 描述写明三段——根据上轮 probe 的哪个热点（funct + 周期数）改了什么、预期哪项指标改善；CI 回贴的 analysis 非空（funct 周期占比 / mean_rows / bank_depth / 矩阵指令 (M,N,K) 直方图）时，这三段是下一轮 PR 的必做项；analysis 为空流（host fallback 形态）时只准注记「性能仪器不适用」，不得写任何性能结论；没有上轮 probe 证据的优化声明视为无证据，不臆造。
- **三段的可操作含义**：热点 = \`analysis.txt\` 里 funct 周期占比第一名（它就是本 ball 各条 \`latency\` 按 funct 求和的结果，见下条——不是 \`latency\` 的对照证据）；改动 = 落在该 funct 对应指令文件的 \`exec\`/\`latency\` 或分片参数上（改语义即违反阶段 0 的契约，须先回签）；预期指标 = 下一轮 probe 应当变小的那个数（周期数 / 某 funct 占比 / mean_rows 对 bank_depth 的利用率）。
- **对账口径（恒等式声明）**：bemu 侧的 \`span_cycles\` **不是一项独立测量**——链路是 \`ffi.rs\`（\`lat = cycles_after_issue(...)\` → \`total_lat += lat\` → \`set_bemu_clk(total_lat)\`）→ \`itrace.rs\` 把该 clk 写进 \`bdb.ndjson\` → \`bemu_analysis.py\` 对相邻 clk 差值按 funct 求和，而 \`cycles_after_issue\` 又正是 ball 自己的 \`latency\`。所以拿「emu 的 \`latency\`」去和 \`span_cycles\` 或该 funct 的 cycles 行对账是**恒等式**：两边是同一个数的两种写法，偏差永远为 0，这条对账永不触发。**不得用 bemu 侧任何数字做 \`latency\` 的证伪**，也不得把「对账通过」写进性能结论。能证伪 \`latency\` 的只有 RTL 侧的 elapsed——\`verilator --pmctrace\` 的 \`{"type":"pmctrace"}\` 行（回贴里的 \`pmc-evidence: <stem> calls=… elapsed_avg=…\`），它是硬件真实耗时，与 ball 的估算彼此独立。两边差一个数量级以上 = 估算失真，作为**遗留风险**上报（不阻塞 PASS，也不许就地改 \`latency\` 凑数——那会让 golden 侧的时序主张失去意义）。
- 零事件（空流）形态的判定与后果以 **verify-runner 的 prompt「probe 轮（性能探针）」** 小节为准（本插件不复制该判定，那边改判据时本处跟着读），本节只规定「仪器不适用」时的写作禁令。

可选扩展只剩 **UVM**（需 VCS，仅 RTL small 绿之后；模板 matadd 的 \`verify/\`）——mlir_tests 与最小 compiler 集都是注册阶段的交付必做项，不是可选扩展。`
}
