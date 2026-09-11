/**
 * Failure experience for the delivery-failure situation, injected after a
 * delivery bash command (`git push` / `gh pr create|edit|ready`) fails.
 * Prompt content stays Chinese by plugin-family convention.
 * @module dsh-ball-designer/prompts/delivery-failure
 */

/**
 * Build the delivery-failure experience prompt.
 * @param command - the failed shell command.
 * @returns the experience text.
 */
export function deliveryFailPromptText(command: string): string {
  return `# Buckyball 新 ball 设计 · 交付命令失败

失败的命令：\`${command}\`

交付命令失败即停止，把失败命令与 stderr 原样写进总结——交付状态只以命令实际成功为准，不得假装已交付。先读 stderr 归因（认证 / 网络与代理 / 分支保护 / non-fast-forward），确认原因后再动，不得用重试刷屏代替诊断。`
}
