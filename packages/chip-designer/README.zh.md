# dsh-chip-designer

[English](README.md) | 中文

DeepSeek Harness 插件：把一个新 Buckyball chip 从「适配性论证」带到开出 PR。它注入一份分阶段的 chip lead playbook（只写纪律），外加三个严格只读的工具——chip 索引、core/ball 索引与 chip 审计。这是瘦身版插件：不含任何执行工具。agent 不跑构建 / 仿真、不轮询任务；交付终点是一次 `gh pr create`，验证由 CI 触发的 verify-runner 会话执行，结果以 PR 评论回流。领域知识（容量公式、骨架 schema、stem 推导、证据清单）在 `chip-design-guide` skill 里；活仓库事实走 `bb-knowledge` skill。

## 安装

插件由仓库根的 `tools/scripts/install-all.sh` 安装：脚本显式枚举四个插件（workload-integration / chip-designer / ball-designer / verify-runner），依次 `pnpm install && pnpm build`、注册进 dsh profile。`repoPath` 在 profile 的 `cordis.patch.yml` 里按本插件 tool id 声明。手动安装：`cd packages/chip-designer && pnpm install && pnpm build`。

## 配置

| 键         | 必填 | 默认 | 说明                                                                 |
| ---------- | ---- | ---- | -------------------------------------------------------------------- |
| `repoPath` | 是   | —    | 本地 Buckyball checkout 的绝对路径。所有只读工具都被限制在该目录内。 |

## 安全与副作用

- 三个工具严格只读：仅用 `node:fs/promises`，所有路径解析并限制在 `repoPath` 内，路径穿越直接拒绝；不 spawn 任何进程、不写任何文件。
- agent 的写集受限：chip 树 `examples/chips/<chip>/**`、新注册 ball 的 balldomain 注册表增行、bind 轮的 bbdev/e2e gitlink 与其配套文件；`arch/src/main/scala/framework/` 不可动。
- 不新增运行时依赖（TOML 由仓库内最小解析器处理）；执行类命令（`bbdev` 的 submit/status 等）属于独立的 verify-runner 插件，ball 实现属于 ball-designer 插件。
