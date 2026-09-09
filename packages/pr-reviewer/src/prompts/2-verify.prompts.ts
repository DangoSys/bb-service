/**
 * Verify prompt: the output contract the report is checked against before a
 * VERDICT is returned. The review's final answer is plain text, not a tool
 * call, so no `tools/result` event can trigger this checklist — the static
 * core (../prompt.ts) composes it inline instead.
 * @module dsh-pr-reviewer/prompts/2-verify
 */

export function verifyPromptText(): string {
  return `## 输出（VERDICT 前自检）

第一行 verdict：\`VERDICT: PASS\` 或 \`VERDICT: FAIL\`，空一行后是问题清单：

- 每条：\`<file>:<line> — 问题 — 一句理由（依据哪条检查）\`
- PASS 时也要列出做过核对的非 diff 事实与「未判」项，便于调用方复核结论依据。

写下 VERDICT 前逐项自问：检查项是否逐条过完（无静默略过）？每条问题是否都有 diff 或活仓
证据支撑（无猜测）？「未判」与「需人工裁决」是否如实标注？`
}
