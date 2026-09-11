/**
 * Failure-experience prompt for one situation: a verification round came
 * back FAIL — the agent read a `VERDICT: FAIL` report back from the PR via
 * `gh`. Carries the locate-fix-push loop, the attribution decision tree, and
 * the performance-round rules.
 * @module dsh-chip-designer/prompts/verify-fail
 */

/**
 * Build the verify-FAIL consumption playbook.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the playbook text.
 */
export function verifyFailPromptText(repoPath: string): string {
  return `# chip-designer 失败手册：验证轮 FAIL

刚读回的验证报告是 **FAIL**——一份结构化失败报告，包含：失败命令、日志 tail、
疑似归因、nextest JUnit 解析。

以报告的失败命令 + 日志 tail + JUnit 清单为修改输入**定位修复**，改动落在报告
指向的失败点上（性能热点以 CI 回贴的 probe analysis 摘要为准；原始 trace 在
\`${repoPath}/log/<时间戳>-*-bemu-*/bdb.ndjson\`，格式见 \`bb-knowledge\`）→
push 更新 PR → 等待下一轮验证，**循环直到 PASS**。

**归因决策树入口**（拿到失败报告先问一个问题：bemu 过了吗？）：

- bemu 过 / RTL 挂 → RTL 问题（时序 / DPI 走
  \`${repoPath}/.agents/skills/waveform/\`；跨层不一致（RTL ↔ bemu ↔ golden）走
  \`${repoPath}/.agents/skills/ball-align/\`）；
- bemu 挂 → 先修语义（golden model / 分发链），RTL 之前的一切先放一边。
  （与 ball 设计 Phase 6 同源：先 bemu 后 RTL。）

**性能优化轮次（家族条款）**：每个优化轮次在 PR 描述写明三段——根据上轮 probe 的
哪个热点（funct + 周期数）改了什么、预期哪项指标改善、验证依据；细则（analysis
空流的注记边界、\`--pmctrace\` 对账规则）见 skill \`chip-design-guide\`。`
}
