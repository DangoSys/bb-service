/**
 * Hints prompt: success-path guidance injected after a `review-<stage>` skill
 * loads — the checks are now in context, this is how to execute them. Skill
 * content itself is never embedded here; skills are repo-maintained via the
 * `.dsh/skills` submodule and loaded with `skill({ name })`.
 * @module dsh-pr-reviewer/prompts/0-hints
 */

/**
 * Build the hints prompt naming the stage skill that just loaded.
 * @param skillName - the loaded review skill (review-workload etc.).
 * @returns the prompt text.
 */
export function hintsPromptText(skillName: string): string {
  return `# pr-reviewer hints（skill \`${skillName}\` 已加载）

按下面的口径逐条执行该 skill 的检查项：

1. 每条检查先看 diff 能判的直接判；diff 判不了的，去活仓库 $BB 只读核对
   （只用读命令：git show / git ls-tree / grep / sed / find）。
2. 检查项逐条过，不跳项；不适用的项标注「未判」，不静默略过。
3. 只报实质问题：语法错误、schema 键名错误、引用的文件/符号不存在、写集越界、
   契约必备字段缺失、明显的逻辑矛盾。风格意见、命名偏好、教学建议、行文打磨一律不报。
4. 需要本阶段之外的知识时，按技能发现流程走：列 \`.agents/skills\`、读 frontmatter 的
   \`description\` / \`whenToUse\`、命中就调 \`skill({ name: "<exact-name>" })\`——skill 内容
   由仓库维护，不要凭记忆复述。`
}
