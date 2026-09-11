/**
 * Audit-reject failure playbook: `buckyball_workload_audit` returned
 * REQUIRES FIX. Carries the fix loop and the acceptance standard to fix
 * against (the expectation criterion, the legal local-run carriers, and the
 * HANDOFF.md shape).
 * @module dsh-workload-integration/prompts/audit-reject
 */

/**
 * Build the audit-reject playbook for one workload.
 * @param model - the new model directory name under models/models.
 * @returns the prompt text.
 */
export function auditRejectPromptText(model: string): string {
  return `# Buckyball workload audit 未通过（${model}）

audit 给出 REQUIRES FIX：按列出的失败项逐项修复后重跑 \`buckyball_workload_audit\`；
未 \`ACCEPT\` 不得声称完成、不得进入交付。修复对照「做对了」的形态：

## 主判据：硬编码离散期望值 + fail-hard

- driver 算出 argmax 之类的离散结论，与目录内写死的期望比对，不符非零退出。
- MLM / 生成类没有单值离散结论时：driver 打印 argmax 落点，另配目录内跑原实现的离线
  参考脚本（\`python3 <x>-ppl.py --weights <arg0.data>\` 类形态）。
- 逐元素容差比对不是本阶段主判据（属 quant / trace 轮的比对工具）；离线对拍脚本里作
  辅助门槛可以带容差，结论仍以期望值命中为准。
- 上游没有的团队附加形态（driver 的 \`--jit-check\` 开关、配套 \`--check\` 脚本、
  \`reference/\` 清单等）必须在 HANDOFF 里标明团队附加形态，不得写成上游形态。

## 合法载体（二选一）

模型目录的 CMakeLists 不产可执行文件（\`*-run\` 在 \`archs/\` 侧，本阶段不碰）：

- \`.rax\` + \`buddy-cli\`（首选，chip 无关 host CPU 直跑），或
- 离线对拍。

哪个模型走哪条、如何现查，见 \`workload-integration-guide\`。

## HANDOFF.md 形态

放在该模型目录下，给评审与后续阶段看：写了什么、怎么复现、本地怎么跑通、已知限制。
五个英文小节名是交付约定（audit 按此检查），各节语义见 \`workload-integration-guide\`：

1. Artifacts
2. Canonical Reference
3. Local Run
4. Build Binding
5. Known Limitation

期望值必须写死在其中：读者不必自己跑一遍就知道「对了」长什么样。每条断言引用命令输出
或文件路径。`
}
