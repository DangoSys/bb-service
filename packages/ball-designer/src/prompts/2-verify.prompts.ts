/**
 * Verification checklist for the ball-designer workflow, injected on the
 * delivery path (after a successful `git push` / `gh pr edit`, and around
 * `gh pr create`): everything the agent must pass before claiming done.
 * Prompt content stays Chinese by plugin-family convention.
 * @module dsh-ball-designer/prompts/verify
 */

/**
 * Build the verification checklist.
 * @param ball - ball directory name under `examples/balls/`, when known.
 * @param core - target core directory name under `examples/cores/`, when known.
 * @returns the checklist text.
 */
export function verifyPromptText(ball?: string, core?: string): string {
  const scope = ball !== undefined && core !== undefined ? `（${ball} / ${core}）` : ''
  const auditArgs = ball !== undefined && core !== undefined ? `{ ball: "${ball}", core: "${core}" }` : '{ ball, core }'
  return `# Buckyball 新 ball 设计 · 交付前核查清单${scope}

在向用户宣称「已交付」之前，逐项过这份清单；任何一项不过就回去修，不要跳项。

1. **静态验收**：\`buckyball_ball_audit(${auditArgs})\` 最近一次结果是 ACCEPT——九项判据（ball-artifacts / isa-macro / funct7-literals / core-registry / arch-ballclass / ball-emu-contract / compiler-integration / chip-regression / mlir-regression）逐项 pass；warnings 逐条读过并在总结里如实注明（warnings 从不决定 pass，但不等于不存在）。
2. **写集边界**：diff 只含 ball 目录（arch / configs / emu / compiler / workloads，含最小 compiler 集与 MLIRTest）、目标 core 的 balldomain 注册表与 compiler 接线清单、chip 的回归 TOML——没有碰 \`arch/src/main/scala/framework/\` 主线文件，没有碰 chip 骨架（chip.toml / configs / scala）。
3. **证据清单准确**：PR 描述的证据清单逐条对得上实物——文件路径真实存在；预期测试 stem 与实际注册进该 chip \`regression/batch/bemu/workloads-{elf,pk}.toml\` 的 stem 一致（ball ctests 在 \`examples/chips/<chip>/regression/batch/bemu/workloads-elf.toml\` 枚举，写错会被验证 agent 核出并要求覆盖兑现）；受管声明行（\`chip:\` / \`probe:\` / \`perf:\` / \`ball-expect:\`）无占位残留、无行内注释、相位配对合法（机检判据以 \`validate-manifest.mjs\` 为准）。
4. **先更 body 再 push**：本轮 phase 与预期测试已用 \`gh pr edit\` 写进 PR 描述，然后才 push（CI 读当刻 body）。
5. **交付动作真实成功**：push / \`gh pr create\` 的退出状态与输出确认过——失败就停下报告，不要假装已交付。
6. **收尾条件**：交付后任务**不是**立即结束——等 CI 验证报告回流（PASS → PR review，FAIL → PR comment，headless 退出码不表达 PASS/FAIL）；PASS 才把 PR 链接、audit 摘要与验证证据写进最终总结，FAIL 按归因决策树修复后 push 进入下一轮，循环直到 PASS。`
}
