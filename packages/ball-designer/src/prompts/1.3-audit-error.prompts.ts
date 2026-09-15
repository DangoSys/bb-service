/**
 * Failure experience for the audit-error situation, injected after
 * `buckyball_ball_audit` itself throws: the check never ran, so the fix is in
 * the invocation or the checkout, not in the ball. Prompt content stays
 * Chinese by plugin-family convention.
 * @module dsh-ball-designer/prompts/audit-error
 */

/**
 * Build the audit-error experience prompt.
 * @param ball - ball argument the audit was called with.
 * @param core - core argument the audit was called with.
 * @returns the experience text.
 */
export function auditErrorPromptText(ball: string, core: string): string {
  return `# Buckyball 新 ball 设计 · audit 调用失败（${ball} / ${core}）

\`buckyball_ball_audit\` 抛错 = 检查根本没跑完，不是 ball 被判不合格——不要据此改 ball 工件。按错误信息归因：

- **checkout 未解析**：检查本会话绑定的环境及其中唯一的 buckyball 组件。会话未绑定时，用 \`env_attach_session({ env: "<目标环境 id>", sessionId: "<本会话 id>" })\` 建立绑定，再调用 \`env_ensure_component({ name: "buckyball" })\`；已有绑定归属错误时报告冲突，不用切换前端选中环境代替绑定；
- **ball / core 目录缺失**：名字写错——用 \`buckyball_ball_index\` 核对实物名再重试；
- **注册表结构损坏**（balldomain TOML / ballISA 解析抛错）：坏的是 core 注册表文件本身，按错误指出的文件修复后重跑。

修好调用条件后重跑 audit，拿到 ACCEPT / REQUIRES FIX 结论再走对应流程。`
}
