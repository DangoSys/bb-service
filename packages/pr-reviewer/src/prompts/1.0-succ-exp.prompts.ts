/**
 * Success-experience prompt: what to do with a successful live-repo read-only
 * check (`git show` / `git ls-tree`) — the verified out-of-diff fact is
 * evidence and must be recorded verbatim so the final report (PASS included)
 * can list what was actually cross-checked.
 * @module dsh-pr-reviewer/prompts/1.0-succ-exp
 */

export function succExpPromptText(): string {
  return `# pr-reviewer 成功路径经验（一次活仓核对成立）

刚完成的只读核对返回了事实。处理方式：

1. 把核对到的事实按原样记入工作笔记：哪个文件/符号、活仓里的实际形态、与 diff 主张是否一致——
   PASS 报告也要列出这些「做过核对的非 diff 事实」，供调用方复核结论依据。
2. 事实与 diff 主张一致 → 该检查项过；不一致 → 这是一条实质问题，按
   \`<file>:<line> — 问题 — 一句理由（依据哪条检查）\` 记录。
3. 继续下一条检查项，不因为前面都绿就跳过剩余项。`
}
