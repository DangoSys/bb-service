/**
 * Skill-load-failed prompt: a `review-<stage>` skill failed to load. The
 * checks it carries must not be re-created from memory — either the exact
 * name was wrong (skill discovery settles that) or the skill is genuinely
 * unavailable, in which case its checks are reported as 未判.
 * @module dsh-pr-reviewer/prompts/1.2-skill-load-failed
 */

export function skillLoadFailedPromptText(): string {
  return `## pr-reviewer 失败处置（review skill 加载失败）

先按技能发现流程核对确切名称（列 \`.agents/skills\`、读 frontmatter 的 \`description\` /
\`whenToUse\`），名字对仍加载不了 → 在报告里注明该 skill 未能执行，其检查项全部标「未判」，
不得凭记忆补做后冒充已判。`
}
