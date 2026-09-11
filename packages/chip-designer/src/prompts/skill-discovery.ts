/**
 * Shared skill-discovery block for the chip-designer hints prompts: the
 * upstream-style discovery recipe (list `.agents/skills`, read frontmatter,
 * call `skill({ name })`) plus the stable-anchor citation discipline. Skill
 * content itself is never embedded here — it is loaded on demand.
 * @module dsh-chip-designer/prompts/skill-discovery
 */

/**
 * Build the skill-discovery block shared by every hints prompt.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the discovery block text.
 */
export function skillDiscoveryText(repoPath: string): string {
  return `## 知识按需加载（先做 skill 发现）

本提示只写纪律，不抄仓库事实。动手前先发现 skill：

1. 列出 \`${repoPath}/.agents/skills\` 目录——skill 是 \`<name>/SKILL.md\` 目录或
   \`<name>.md\` 文件。
2. 读每个 skill frontmatter 的 \`description\` / \`whenToUse\`；覆盖本步工作的就调
   \`skill({ name: "<精确名>" })\` 并遵循它。
3. 与本流程直接相关的 skill：\`chip-design-guide\`（骨架 8+1 清单、contract.toml /
   manifest 模板、D1–D5 容量证据链方法、MLIRTest 接线与 stem 推导、绑定写集与 bind
   轮命令序列、检查清单）、\`bb-knowledge\`（buckyball 仓库事实：现行 schema、
   balldomain 注册表、batch 清单、funct7 保留值、\`[bank]\` 现状——按其检索配方对活树
   现查）、\`review-chip\`（audit 逐项判定语义）。

引用仓库事实只引稳定锚点（目录 / 文件名 / 符号名），不写 file:line、不写 commit
pin、不抄「截至某日有 N 个」式快照——需要数值就现查。工具参数与返回字段以工具注册
时的 description 为准。`
}
