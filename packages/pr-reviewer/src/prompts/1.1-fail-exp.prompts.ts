/**
 * Failure-experience prompt: how to handle a failed skill load or a failed
 * live-repo lookup — never guess a fact the lookup could not produce; a grep
 * with no match is itself the fact "not present"; genuine ambiguity goes to
 * the report as 「需人工裁决」 with the observed facts attached.
 * @module dsh-pr-reviewer/prompts/1.1-fail-exp
 */

/**
 * Build the failure-experience prompt naming the surface that triggered it.
 * @param source - what failed (skill name or the lookup command).
 * @returns the prompt text.
 */
export function failExpPromptText(source: string): string {
  return `## pr-reviewer 失败处置（触发源：${source}）

1. 命令形态错误（用法错、路径错）→ 改正后重试一次；仍失败就记下「该核对未能完成」。
2. grep / find 无匹配（exit 1）不是错误，是「未找到」这个事实本身：引用的文件/符号不存在 →
   这就是一条实质问题，如实记录。
3. skill 加载失败 → 先按技能发现流程核对确切名称（列 \`.agents/skills\`、读 frontmatter），
   名字对仍加载不了 → 在报告里注明该 skill 未能执行，其检查项全部标「未判」，不得凭记忆
   补做后冒充已判。
4. 任何核对拿不到依据 → 不下结论；拿不准的标「需人工裁决」，附上看到的事实，不要猜。`
}
