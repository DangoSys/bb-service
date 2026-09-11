/**
 * Failure-experience prompt for one situation: a delivery bash command
 * (`git push` / `gh pr create` / `gh pr edit` / `gh pr ready`) failed.
 * @module dsh-chip-designer/prompts/delivery-fail
 */

/**
 * Build the delivery-failure playbook.
 * @param command - the delivery command that just failed.
 * @returns the playbook text.
 */
export function deliveryFailPromptText(command: string): string {
  return `# chip-designer 失败手册：交付命令失败

失败的命令：\`${command}\`

任一失败即停止，把失败的命令与其 stderr 原样写进最终总结；交付状态只以命令实际
成功为准。不得用重试刷屏代替诊断：先读 stderr 归因（权限 / 网络 / 分支保护 /
body 机检 PRE-FAIL），机检 PRE-FAIL 按验证清单的字段口径逐条改 body。`
}
