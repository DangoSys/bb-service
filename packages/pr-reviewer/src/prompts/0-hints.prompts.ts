/**
 * Hints prompt: execution guidance injected after a `review-<stage>` skill
 * loads — the checks are now in context, this is how to run them. Skill
 * content itself is never embedded here; skills are repo-maintained via the
 * `.dsh/skills` submodule and loaded with `skill({ name })`.
 * @module dsh-pr-reviewer/prompts/0-hints
 */

export function hintsPromptText(): string {
  return `# pr-reviewer hints（review skill 已加载）

按下面的口径执行该 skill 的检查项：

1. 检查项逐条过，不跳项；不适用的项标注「未判」，不静默略过。
2. 需要本阶段之外的知识时，按技能发现流程走：列 \`.agents/skills\`、读 frontmatter 的
   \`description\` / \`whenToUse\`、命中就调 \`skill({ name: "<exact-name>" })\`——skill 内容
   由仓库维护，不要凭记忆复述。`
}
