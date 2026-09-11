/**
 * Verify prompt: the pre-delivery checklist for one accepted ModelTest e2e
 * workload. Injected after `buckyball_workload_audit` returns ACCEPT, before
 * the agent claims done or runs `gh pr create`.
 * @module dsh-workload-integration/prompts/verify
 */

/**
 * Build the verify checklist with the deployment repository path.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param model - the new model directory name under models/models.
 * @returns the prompt text.
 */
export function verifyPromptText(repoPath: string, model: string): string {
  const modelsRoot = `${repoPath}/bb-tests/workloads/src/ModelTest/e2e/models/models`
  return `# Buckyball workload 交付前核对（${model}）

audit 已 \`ACCEPT\`。声称完成 / 开 PR 之前，逐项过这份清单，任何一项不过先修复。

1. 子仓（e2e，buddy-examples fork）特性分支基于最新 main，写集只含
   \`${modelsRoot}/${model}/\` 与两处注册点，已提交并推送。
2. 父仓（buckyball fork）PR 只带 e2e 一个 gitlink：bbdev gitlink 仅当 bbdev
   \`MODEL_LAYOUT\` 确有变动才带（本阶段不写 bbdev）；\`_MODELS\` 条目属 bind 轮。模型文件
   只进子仓，父仓那条 diff 只是指针换人（gitlink 是什么见 \`workload-integration-guide\`）。
3. PR 标题 / 正文写清：模型链接、本地跑通设备（CPU/GPU）、audit 结果。用
   \`gh pr create\` 创建；推送 / 开 PR 失败就停并报告，不要假装已交付。
4. HANDOFF.md 与 PR 正文齐附证据清单（模板见下），说明行以 \`#\` 开头、各自成行，
   不要把说明追加到字段行行尾。

## 证据清单模板（本团队 verifier 契约）

这份模板是本团队与 verify-runner 的验证契约（verify-runner 从 PR 正文读），字段语义以
verify-runner 的 prompt 为准，本处跟着读。

\`\`\`
# 首字段，必填；取值 ∈ {workload, ball, chip}，本 playbook 只产 workload
stage: workload
# 必填：本轮 chip 目录名（= examples/chips/<chip>/ 目录名）。确实是 toy 就显式写 toy，
# 不留空、不缺省——缺 chip = PRE-FAIL。
chip: <chip>
\`\`\`

**本阶段不写的行**（写出来但占位未填 = PRE-FAIL）：

- \`phase:\` —— workload 没有合法 phase 取值，正文出现即 PRE-FAIL
- \`probe:\` / \`perf:\` / \`ball-expect:\` —— 模型未绑定，无从声明；\`ball-expect:\` 的语义门
  要求 stem 落在本轮测试集，本轮测试集为空，写了必 PRE-FAIL。这三行属 bind 轮清单
- \`round:\` 纯可选导航行；要写就写真实正整数轮次，非正整数 = PRE-FAIL

可选行不适用就整行删掉；值留 \`<…>\` 占位符 = PRE-FAIL「清单模板未填」，留空不等于没写。

清单其余三项照常附：

- 改了哪些文件：模型目录 \`${modelsRoot}/${model}/\` + 两处注册点
- 预期应跑的测试：\`bbdev\` 只在 dev shell 的 \`PATH\` 上，写 runner 实际执行的形态
  \`nix develop -c bbdev workload --build '--chip <chip>'\` → \`nix develop -c bbdev
  bebop-bemu --batch '--chip <chip> --test elf-tests'\`（本阶段模型未绑定，能列的就是该
  chip 的轻量 elf 批；模型 run stem 属 bind 轮清单）
- \`buckyball_workload_audit\` 输出摘要（必须 ACCEPT）

本轮清单不写 \`--model\` 声明行：声明形态是绑定轮的概念，语法门在 verify-runner 清单，
正文谈模型用「模型名」、不带 \`--\`，也别让 \`--model\` 顶到行首。`
}
