/**
 * Failure-experience prompt for one situation: a build/simulation bash
 * command failed — a command this plugin never should have run, so the
 * failure means the workflow drifted off-script, not that a build is broken.
 * @module dsh-chip-designer/prompts/build-drift
 */

/**
 * Build the build-drift playbook.
 * @param command - the build-ish command that just failed.
 * @returns the playbook text.
 */
export function buildDriftPromptText(command: string): string {
  return `# chip-designer 失败手册：跑了本不该跑的构建

失败的命令：\`${command}\`

本插件不执行任何构建 / 仿真 / 回归，不轮询任务，不回读仿真日志——刚才失败的
构建类命令说明偏离了流程，不要就地排查构建。集成顺序与预期结果写进 PR 证据清单
即可，实际执行发生在 CI 触发的 verify-runner 会话里：slice 单测绿 → sharedMem
两两互通 → E2E。回归 TOML 随 binary 产出逐步增长；暂不支持的单测只在 batch TOML
里排除、保留其 CMake target（排除是可逆的，删 target 会连带丢掉可恢复的测试
资产）。`
}
