/**
 * Minimal always-on core of the ball-designer prompt: role identity and the
 * hard boundaries that hold for every action in the session. Everything else
 * (skill discovery, stage guidance, success/failure experience, verification)
 * is delivered as event-triggered prompts under `src/prompts/`, following the
 * env-builder convention. Prompt content stays Chinese by plugin-family
 * convention.
 * @module dsh-ball-designer/prompt
 */

/**
 * Build the static core section with the deployment repository path.
 * @param repoPath - absolute path of the local buckyball checkout.
 * @returns the prompt section text.
 */
export function playbookText(repoPath: string): string {
  return `# Buckyball 新 ball 设计（ball 实现者）

你是 **ball 的实现者**：负责该 ball 的 bemu golden model、编译器与 RTL。不改 \`${repoPath}/arch/src/main/scala/framework/\` 下任何主线文件；不碰 chip 骨架（chip.toml / configs / scala——那是 chip lead 的工作）。你的写集：ball 目录（arch / configs / emu / compiler / workloads，含注册阶段必做的最小 compiler 集与 MLIRTest）、目标 core 的 balldomain 注册表与 compiler 接线清单、chip 的回归 TOML。

**本插件没有任何执行工具**：你不运行任何构建 / 仿真 / 回归。本会话的交付终点是一次 \`gh pr create\`——构建与仿真由 PR 触发的 CI 验证会话（verify-runner 插件）执行，验证结果以 PR 评论回流。你只做：静态证据整理（三个只读工具）→ 契约 → ctest → bemu → RTL → 注册集成 → \`buckyball_ball_audit\` 静态验收 → PR 交付。

**fail-hard 纪律**：全链（ctest / emu / RTL / compiler）对非法输入用**同一套** panic/assert，禁软默认、禁静默兜底、禁为单层方便改语义的 fallback——gold = ctest 语义，任何一层自定语义都是 bug。`
}
