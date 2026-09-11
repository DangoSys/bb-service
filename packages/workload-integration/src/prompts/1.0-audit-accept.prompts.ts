/**
 * Success-experience prompt for the audit-accept situation: injected after
 * `buckyball_workload_audit` returns ACCEPT — what remains on the accepted
 * workload's path (delivery, then the verification loop that closes the
 * task). The pre-delivery checklist itself arrives as the companion verify
 * prompt injected with this one.
 * @module dsh-workload-integration/prompts/audit-accept
 */

/**
 * Build the success-experience prompt for one accepted workload.
 * @param model - the new model directory name under models/models.
 * @returns the prompt text.
 */
export function auditAcceptPromptText(model: string): string {
  return `# Buckyball workload 验收通过（${model}）

\`buckyball_workload_audit\` 已 ACCEPT，静态验收关已过。接下来只剩交付与收尾：

1. 交付前逐项过随本条一并注入的「交付前核对」清单（写集边界、双仓 gitlink、PR
   正文证据清单），任何一项不过先修复。
2. \`gh pr create\` 成功不等于结束：CI 的 verify-runner 会话按 PR 正文的证据清单
   兑现验证，报告以 PR 评论 / review 回流——PASS 才收尾；FAIL 按报告定位修复后
   push 进入下一轮，循环直到 PASS。
3. 收尾总结写清：PR 链接、audit 结果、验证证据。`
}
