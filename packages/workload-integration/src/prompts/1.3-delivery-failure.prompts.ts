/**
 * Delivery-failure playbook: the `gh pr create` bash command failed.
 * Injected after that failed delivery command.
 * @module dsh-workload-integration/prompts/delivery-failure
 */

/**
 * Build the delivery-failure playbook for one failed command.
 * @param operation - the failed bash command.
 * @returns the prompt text.
 */
export function deliveryFailurePromptText(operation: string): string {
  return `## 失败处置：交付

失败的操作：${operation}

推送 / \`gh pr create\` 失败：停下并如实报告——先读 stderr 归因（权限 / 网络 /
分支保护），把失败的命令与 stderr 原样写进最终总结，不要假装已交付，也不要用
重试刷屏代替诊断。交付状态只以命令实际成功为准。`
}
