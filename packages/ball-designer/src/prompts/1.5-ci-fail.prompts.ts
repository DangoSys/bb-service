/**
 * Failure experience for the ci-fail situation, injected after a read-back PR
 * comment carries VERDICT: FAIL: the attribution decision tree for consuming
 * the CI failure report. Prompt content stays Chinese by plugin-family
 * convention.
 * @module dsh-ball-designer/prompts/ci-fail
 */

/**
 * Build the ci-fail experience prompt.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the experience text.
 */
export function ciFailPromptText(repoPath: string): string {
  return `# Buckyball 新 ball 设计 · CI 验证 FAIL 的归因

回读的验证报告 VERDICT: FAIL（回流载体：PR comment，首部 ❌ FAIL + 一句归因摘要）。**FAIL 报告四要素**：失败命令原样（submit 参数、实际 argv、taskId、state/exitCode、日志路径）；日志 tail 关键段；疑似归因（含证据与排除理由）；nextest JUnit 解析（无产物时明确说 0 条用例）。拿到报告先问一个问题：**bemu 过了吗？**

- **bemu 挂 → 修契约 / 语义 / 测试 / emu，禁碰 RTL**（先 bemu 后 RTL）；
- **bemu 过、verilator 挂 → RTL / 时序问题**。入口 = **日志五层**（\`bbdev/server.log\` → \`stdout.log\` → \`disasm.log\` → \`${repoPath}/log/<时间戳>-*/bdb.ndjson\` 的 NDJSON trace 行 → waveform）与 **7 个失败模式**，两者的完整展开在 skill \`ball-design-guide\` 的读报告一节，按顺序逐个排除；
- 修复 → push 更新 PR → 等下一轮验证，**循环直到 PASS**。`
}
