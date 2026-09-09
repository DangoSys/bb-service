# dsh-ball-designer

[English](README.md) | 中文

DeepSeek Harness 插件：把一个新 Buckyball ball（算子）从「契约锁定」带到开出 PR。它注入一份分阶段的 ball 实现者 playbook（system-prompt 分节 `buckyball:ball-designer`，`order: 62`），并注册三个严格只读工具——ball 索引、ISA funct7 占用表、ball 审计。这是瘦身版：不含执行工具。交付终点是 `gh pr create`；构建与仿真在独立的 CI 触发 verify-runner 会话里跑，结果以 PR 评论回流。

playbook 只留流程纪律。设计方法论是可按需加载的 skill（`ball-design-guide`）；buckyball 仓库事实通过 `bb-knowledge` skill 在活树上现查。两者本 README 都不复述。

## 安装

插件由仓库根 `tools/scripts/install-all.sh` 安装：脚本显式枚举四个插件（workload-integration / chip-designer / ball-designer / verify-runner），依次 `pnpm install && pnpm build`、注册进 dsh profile。`repoPath` 在 profile 的 `cordis.patch.yml` 里按本插件 tool id 声明。手动安装：`cd packages/ball-designer && pnpm install && pnpm build`。

## 配置

| 键         | 必填 | 默认 | 说明                                                             |
| ---------- | ---- | ---- | ---------------------------------------------------------------- |
| `repoPath` | 是   | —    | 本地 Buckyball checkout 的绝对路径。三个工具都被限制在该目录内。 |

## 工具

三个工具全部严格只读（`node:fs/promises`；路径全部解析并限制在 `repoPath` 内，路径穿越直接拒绝，不 spawn 进程、不写文件）：

- `buckyball_ball_index` — 无参数。列出每个 ball、工件布局与注册关系。
- `buckyball_isa_occupancy` — 无参数。funct7 占用图（已认领值、冲突、未认领区间、解析不到的 `BB_FUNC7` 引用）。
- `buckyball_ball_audit` — `{ ball, core, chip? }`。九项结构静态检查，`ACCEPT`/`REQUIRES FIX`。

各项判据的判定内容与各阶段的设计方法论在 `ball-design-guide` skill 里；仓库事实（编码、注册表、回归清单、冻结的 intrinsic 枚举）在 `bb-knowledge`。

## 安全与副作用

- 三个工具对仓库严格只读；路径全部限制在 `repoPath` 内。
- 不新增运行时依赖。TOML 由仓内手写的最小解析器（`src/tools/toml-mini.ts`）解析；文件系统助手与解析器是插件家族同源复制的副本。
- 执行类命令（`bbdev` 的 build / sim / batch 等）属于 verify-runner 插件，本插件不涉及。
- chip 骨架工作（`chip.toml`、chip `configs/`、chip scala）属于 chip-designer 插件；ball designer 只碰其阶段 4 列出的 core 集成点。
