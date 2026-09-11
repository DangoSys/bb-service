/**
 * Lookup-failed prompt: a read-only live-repo lookup (`git show` /
 * `git ls-tree` / `grep` / `sed` / `find` / `cat`) returned an error. A
 * grep/find exit-1 is the fact "not present", not a failure; a genuine
 * command-shape error gets one fix-and-retry, then the check is recorded as
 * 未能完成 — never a guessed fact.
 * @module dsh-pr-reviewer/prompts/1.1-lookup-failed
 */

export function lookupFailedPromptText(): string {
  return `## pr-reviewer 失败处置（只读核对报错）

1. grep / find 无匹配（exit 1）不是错误，是「未找到」这个事实本身：引用的文件/符号不存在 →
   这就是一条实质问题，如实记录。
2. 命令形态错误（用法错、路径错）→ 改正后重试一次；仍失败就在报告注明「该核对未能完成」。`
}
