/**
 * Failure-experience prompt for one situation: the static audit rejected the
 * chip (`buckyball_chip_audit` returned REQUIRES FIX, or the call errored).
 * Carries the fix-and-rerun loop, the exclusion-field discipline, and the
 * `[bank]` tampering prohibition — the rules that only bite at the audit
 * gate.
 * @module dsh-chip-designer/prompts/audit-reject
 */

/**
 * Build the audit-rejection playbook.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param chip - the chip directory name the audit just rejected.
 * @returns the playbook text.
 */
export function auditRejectPromptText(repoPath: string, chip: string): string {
  const coresRoot = `${repoPath}/examples/cores`
  return `# chip-designer 失败手册：静态验收被拒（${chip}）

\`buckyball_chip_audit\` 对 \`${chip}\` 的判定不是 ACCEPT。audit 单一模式、无降级
开关：任一检查项 fail 即 REQUIRES FIX。

1. 逐项按 detail 修，修完重跑 \`buckyball_chip_audit\`，不得绕过、不得自行宣布
   等价通过。
2. **排除档纪律**（唯一带此语义的检查 = \`core-capacity-fit\` 的 region 级）：排除
   写在该 region 行末的 \`[exclude="<理由>"]\` 字段位；**理由为空 = 不接受**（静默
   排除与没排除同罪）；capacity 块全部 region 被排除 = 该块未判任何东西，**直接
   fail**——全排除不等于通过。
3. **不得为「塞得下」偷改 \`${coresRoot}/<core>/configs/memdomains/*.toml\` 的
   \`[bank]\` 数**（\`num\`/\`width\`/\`entries\` 一个都不行）：那是 arch 层领地，全链
   （参数推导 → chip.pb → 注册表 → Scala 全局配置）都从这份 TOML 派生，改动 = 全链
   重跑，改出来的容量不是本 chip 能交付的容量。\`core-capacity-fit\` 在分片尝试后
   仍不满足 = 判死情形：按阶段 0 hints 的判死纪律输出「需求 vs 上界 + 已尝试的
   分片参数 + 结论」并全流程退出；此外容量不足的正当出路只有换 core / 换拓扑。`
}
