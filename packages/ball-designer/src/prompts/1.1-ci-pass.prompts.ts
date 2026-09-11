/**
 * Success experience for the ci-pass situation, injected after a read-back PR
 * comment carries VERDICT: PASS: how to read the PASS report and how to
 * consume probe/pmc performance evidence. Prompt content stays Chinese by
 * plugin-family convention.
 * @module dsh-ball-designer/prompts/ci-pass
 */

/**
 * Build the ci-pass experience prompt.
 * @returns the experience text.
 */
export function ciPassPromptText(): string {
  return `# Buckyball 新 ball 设计 · CI PASS 报告的消费

回读的验证报告 VERDICT: PASS（回流载体：PR review——\`gh pr review --approve\` + body；同账号自我审批会被 GitHub 拒绝，降级为 COMMENT review，报告格式不变）。报告首部有结论标记（✅ PASS + 一句归因摘要）；headless 退出码不表达 PASS/FAIL。**PASS 报告五段结构**：①改动核对（diff 与证据清单一致性、注释内容与寄存器/ISA 布局核对）；②执行的命令表（bbdev 三件套 command/operation/args、state、exit，含失败重试与环境性失败，逐行如实）；③关键输出（每命令用例数/JUnit 计数、关键测试项逐条 PASS 与耗时）；④覆盖面分析（验证 agent 会核对证据清单并指出错误，必要时按预期测试补跑兑现）；⑤环境性失败归因（标明「非本 PR 问题」并给修复建议）。

下一步：中间轮 PASS → 按轮次计划开下一轮；末轮（\`phase: rtl\`）PASS → \`gh pr ready\` 收尾，把 PR 链接、audit 摘要与验证证据写进最终总结。

## 性能环节（非交付必做；**有 probe 证据即必做**）

没有 probe 证据时无事可做，也**不得**写任何性能结论；一旦 probe 轮跑出了数据，性能环节就是必做项。判据全部来自回贴内容：

- **性能优化迭代契约**：每个优化轮次在 PR 描述写明三段——根据上轮 probe 的哪个热点（funct + 周期数）改了什么、预期哪项指标改善。CI 回贴的 analysis 非空（funct 周期占比 / mean_rows / bank_depth / 矩阵指令 (M,N,K) 直方图）时，这三段是下一轮 PR 的必做项；analysis 为空流（host fallback 形态）时只准注记「性能仪器不适用」，不得写任何性能结论；没有上轮 probe 证据的优化声明视为无证据，不臆造。
- **三段的可操作含义**：热点 = \`analysis.txt\` 里 funct 周期占比第一名（它就是本 ball 各条 \`latency\` 按 funct 求和的结果，见下条——不是 \`latency\` 的对照证据）；改动 = 落在该 funct 对应指令文件的 \`exec\`/\`latency\` 或分片参数上（改语义即违反阶段 0 的契约，须先回签）；预期指标 = 下一轮 probe 应当变小的那个数（周期数 / 某 funct 占比 / mean_rows 对 bank_depth 的利用率）。
- **对账口径（恒等式声明）**：bemu 侧的 \`span_cycles\` **不是一项独立测量**——链路是 \`ffi.rs\`（\`lat = cycles_after_issue(...)\` → \`total_lat += lat\` → \`set_bemu_clk(total_lat)\`）→ \`itrace.rs\` 把该 clk 写进 \`bdb.ndjson\` → \`bemu_analysis.py\` 对相邻 clk 差值按 funct 求和，而 \`cycles_after_issue\` 又正是 ball 自己的 \`latency\`。所以拿「emu 的 \`latency\`」去和 \`span_cycles\` 或该 funct 的 cycles 行对账是**恒等式**：两边是同一个数的两种写法，偏差永远为 0，这条对账永不触发。**不得用 bemu 侧任何数字做 \`latency\` 的证伪**，也不得把「对账通过」写进性能结论。能证伪 \`latency\` 的只有 RTL 侧的 elapsed——\`verilator --pmctrace\` 的 \`{"type":"pmctrace"}\` 行（回贴里的 \`pmc-evidence: <stem> calls=… elapsed_avg=…\`），它是硬件真实耗时，与 ball 的估算彼此独立。两边差一个数量级以上 = 估算失真，作为**遗留风险**上报（不阻塞 PASS，也不许就地改 \`latency\` 凑数——那会让 golden 侧的时序主张失去意义）。
- 零事件（空流）形态的判定与后果以 verify-runner 的 prompt「probe 轮（性能探针）」小节为准，本节只规定「仪器不适用」时的写作禁令。

可选扩展只剩 **UVM**（需 VCS，仅 RTL small 绿之后；模板 matadd 的 \`verify/\`）。`
}
