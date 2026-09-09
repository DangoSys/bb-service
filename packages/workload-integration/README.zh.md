# dsh-workload-integration

[English](README.md) | 中文

DeepSeek Harness 插件：给定 HuggingFace 模型链接，在本地 Buckyball 的 ModelTest e2e `models/models/<X>` 下搭一个初始模型适配 workload（playbook + 三个只读 grounding 工具，由 agent 执行）。构建与仿真在独立的 verify-runner 会话里跑，本插件不执行任何命令。

## 安装

仓库根 `tools/scripts/install-all.sh` 自动收集（bundle 安装 + `dsh plugin add`）。`repoPath` 在 profile 的 `cordis.patch.yml` 里按本插件 tool id 声明。手动安装：`cd packages/workload-integration && pnpm install && pnpm build`。

> `@deepseek-ai/*` dev 依赖 `link:` 到仓内 `thirdparty/deepseek-harness` 子模块——先构建它（`git submodule update --init thirdparty/deepseek-harness && cd thirdparty/deepseek-harness && pnpm install && pnpm build`）。

## 配置

| 键               | 必填 | 缺省    | 含义                                                            |
| ---------------- | ---- | ------- | --------------------------------------------------------------- |
| `repoPath`       | 是   | —       | 本地 Buckyball 检出的绝对路径。仓库侧工具的路径都限制在它内部。 |
| `fetchTimeoutMs` | 否   | `30000` | `buckyball_model_info` 拉 Hub API 的超时（毫秒）。              |

## 安全与副作用

- 仓库侧工具严格只读：仅用 `node:fs/promises`，所有路径解析并限制在 `repoPath` 内（路径穿越直接拒绝）；不写文件、不 spawn 进程。
- `buckyball_model_info` 是唯一的外联面：向 `HF_ENDPOINT`（缺省 `https://huggingface.co`）发 HTTPS，走标准代理环境变量（`HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY`）。`HF_TOKEN` 只作为 `Authorization` 头发给该 endpoint。
- 本阶段写集只有 `e2e/models/models/<X>/` 与两处 CMake 注册点；chip 侧绑定（`MODEL_LAYOUT`、`archs/buckyball/<chip>/<Layout>/`、`build.py::_MODELS`）与执行类命令（`bbdev` 的 build / sim / batch）属本家族的其他插件。
