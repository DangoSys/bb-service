/**
 * Failure experience for the manifest-pre-fail situation, injected after a
 * read-back PR comment carries PRE-FAIL: the evidence manifest failed the
 * CI-side machine check (`validate-manifest.mjs`), so no test ever ran — fix
 * the PR body. Prompt content stays Chinese by plugin-family convention.
 * @module dsh-ball-designer/prompts/manifest-pre-fail
 */

/**
 * Build the manifest-pre-fail experience prompt.
 * @returns the experience text.
 */
export function manifestPreFailPromptText(): string {
  return `# Buckyball 新 ball 设计 · 证据清单 PRE-FAIL

CI 判定块机检（\`validate-manifest.mjs\`）判了 PRE-FAIL：清单不合法，测试根本没跑。逐条对照修复 PR 描述（\`gh pr edit\`），改完重新进入验证轮。机检规则：

- **\`chip:\` 必填、且写实物名**：取值 = \`examples/chips/<chip>/\` 的目录名（\`pebble\` / \`toy\`）；缺该行直接 PRE-FAIL，写 \`examples/cores/\` 下的同名 core 名也 PRE-FAIL（core 不是 chip）。
- **不用的可选行整行删掉**：留着 \`<stem>\` 这种 \`<…>\` 占位 = 没填表，机检判「清单模板未填」并 PRE-FAIL（受管的是 \`probe:\` / \`perf:\` / \`ball-expect:\` 三类声明行）。
- **注释必须独占一行，不写行内 \`#\` 注释**：字段值按「到行尾为止」匹配；剥除尾巴还要求 \`#\` 前有空白——\`chip: toy# 必填\` 这种无空格写法照样让整个字段读不出来。注释写在上一行独占一行，两种解析口径下都成立。
- **\`probe:\` 有相位白名单 = 无 phase / \`c-bemu\` / \`bind\`**：\`rtl\` 轮的 plan 根本不生成 probe 步骤，在 rtl 轮声明 \`probe:\` 是 PRE-FAIL。rtl 轮的性能仪器是 \`--pmctrace\` → \`pmc-evidence\`，与 \`probe:\` 无关，别把 perf 的承诺写串。
- **声明行的形态 = 行首**：字段按「行首（可带 \`-\` / \`*\` 项目符号与开头反引号）+ 名字 + 冒号 + 值到行尾」识别，散文句子里提一句 \`probe:\` / \`chip:\` / \`--model x\` **不**构成声明；反过来，**顶到行首的词形即使没填对，也不会被无声放过**，它会被语法门点名成 \`语法非法\` = PRE-FAIL。\`--model\` 更严——唯一合法形态是整行 \`--model <模型键>\`，所以 ball 轮正文里别让 \`--model\` 词形顶到行首；要谈模型就写「模型名」，不带 \`--\`。
- **\`perf:\` 只带一个 stem token，且配对规则按仪器分相**：\`rtl\` 轮的对照基由本轮 \`--pmctrace\` 自产的 \`pmc-evidence\` 提供，**不要求**同 stem 的 \`probe:\` 行；\`c-bemu\` 轮量的是 \`probe-evidence.cycles\`，**必须**有同 stem 的 \`probe:\` 行才有对照基，缺了即 PRE-FAIL。两个仪器的数不得互减。
- stem 写错或不存在 → 该项 FAIL（证据清单与实物不符）。`
}
