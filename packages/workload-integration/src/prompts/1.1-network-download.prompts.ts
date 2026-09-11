/**
 * Network-download failure playbook: a HuggingFace fetch failed (unreachable
 * network, 401, 404). Injected after a failed HF-download bash command or a
 * `buckyball_model_info` tool error.
 * @module dsh-workload-integration/prompts/network-download
 */

/**
 * Build the network-download playbook for one failed operation.
 * @param operation - the failed tool call or bash command.
 * @returns the prompt text.
 */
export function networkDownloadPromptText(operation: string): string {
  return `## 失败处置：网络下载

失败的操作：${operation}

按失败形态对号处理，不要盲目重试：

1. 网络失败（HF 下载 / clone / 依赖安装超时或连接失败）：第一次明确的网络相关失败后
   就停手，告诉用户哪一步失败并询问是否有 HTTP/HTTPS 或 SOCKS 代理；有代理先确认作用域
   （临时命令 / 当前 shell / 项目配置）再用，复用已有代理环境变量，未经允许不写全局
   git 配置、不持久化凭证；没有代理就给出离线 / 本地缓存选项，并报告确切缺什么。
2. HuggingFace 401：缺 Read token——在 dsh 配置（config.yml）里填
   \`tool-workload-integration\` 的 \`hfToken\`，然后重试。
3. HuggingFace 404：模型 id 错误，回到 \`buckyball_model_info\` 核对。`
}
