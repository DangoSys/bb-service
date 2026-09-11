/**
 * Stage-0 hints for the chip-designer workflow: the fit argument.
 *
 * Injected after `buckyball_chip_index` succeeds. Covers the stage-0 gate
 * (an evidence-backed "why a new chip") and the dead-end discipline for a
 * capacity evidence chain that cannot close — the one failure whose exit
 * decision belongs to this stage, before any audit exists to reject it.
 * @module dsh-chip-designer/prompts/fit-hints
 */

import { skillDiscoveryText } from './skill-discovery.js'

/**
 * Build the stage-0 hints text.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the hints text for the fit-argument stage.
 */
export function fitHintsPromptText(repoPath: string): string {
  return `# chip-designer hints（阶段 0 · 适配性论证）

${skillDiscoveryText(repoPath)}

闸门：有数据支撑的「为何要新 chip」。

1. 用刚才 \`buckyball_chip_index\` 的结果**逐个**说明现有 chip 为何不满足本次
   workload 需求：每个被排除的现有 chip 都附计算域差异证据（如 DSP / 序列长 /
   自回归）。\`chips/\` 与 \`cores/\` 下同名不同物，引用时带层级前缀
   （\`chips/goban\` vs \`cores/<core>\`）。
2. 单核充分性按三条证据链论证：probe 轮性能 / D1–D5 容量 / PPA。方法与公式见
   skill \`chip-design-guide\`；\`[bank]\` 数值、tile 事实按 skill 里的配方现查，
   不照抄现值。性能优化类 PR 必须经 probe 轮取证（私有约定，细则见 skill）：push
   后由 CI 跑 probe 并把 analysis 摘要回贴到 PR，PR 描述引用该回贴作为性能证据；
   优化前后两轮 probe 的周期数对比是「优化生效」的唯一验收依据——没有回贴摘要就
   不写性能结论、不臆造数据。
3. 默认做**单核** chip。**判死纪律**：容量证据链在按「先优化再判死」的分片尝试
   之后仍不满足，或证据表明单核不足且超出你的能力范围——直接宣布构建失败并给出
   证据，报告格式 = **需求 vs 上界两个数 + 已尝试的分片参数 + 结论**，**全流程
   退出**（不进阶段 1、不产骨架、不发 PR）。不得改写成「先建骨架再说」，不得硬上；
   容量不足的另一条正当出路是换 core / 换拓扑。audit 拒收时会注入对应的验收失败
   手册（排除档纪律与 \`[bank]\` 禁区在其中）。`
}
