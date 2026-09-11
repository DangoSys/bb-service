/**
 * Failure-experience prompt: the failure playbook for HuggingFace downloads,
 * tool errors, audit rejections, and delivery failures. Injected after a
 * plugin tool error or a failed HF download / `gh pr create` bash command.
 * @module dsh-workload-integration/prompts/fail-exp
 */

/**
 * Build the failure playbook for one failed operation.
 * @param operation - the failed tool call or bash command.
 * @returns the prompt text.
 */
export function failExpPromptText(operation: string): string {
  return `## 失败处置

失败的操作：${operation}

按失败形态对号处理，不要盲目重试：

1. 网络失败（HF 下载 / clone / 依赖安装超时或连接失败）：第一次明确的网络相关失败后
   就停手，告诉用户哪一步失败并询问是否有 HTTP/HTTPS 或 SOCKS 代理；有代理先确认作用域
   （临时命令 / 当前 shell / 项目配置）再用，复用已有代理环境变量，未经允许不写全局
   git 配置、不持久化凭证；没有代理就给出离线 / 本地缓存选项，并报告确切缺什么。
2. HuggingFace 401：缺 Read token——在 dsh 配置（config.yml）里填
   \`tool-workload-integration\` 的 \`hfToken\`，然后重试。404 = 模型 id 错误，
   回到 \`buckyball_model_info\` 核对。
3. 工具报 ENOENT / 目录缺失：多半是 buckyball 检出路径指向错误检出——交互会话里该路径来自
   env-builder 的当前选择，用 \`env_select\` / \`env_select_repo\` 重新选择正确的环境与仓库
   （\`env_ensure_component\` 返回实际检出路径）；headless 配置档则核对插件配置的 \`repoPath\`。
4. \`buckyball_workload_audit\` 返回 REQUIRES FIX：按列出的失败项修复后重跑 audit；
   未 \`ACCEPT\` 不得声称完成、不得进入交付。
5. 推送 / \`gh pr create\` 失败：停下并如实报告，不要假装已交付。`
}
