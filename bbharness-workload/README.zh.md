# @dangosys/dsh-bbharness-workload

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 Buckyball workload 插件：从 HuggingFace 模型链接出发，在 Buckyball ModelTest e2e 树中构建并验证一个 workload。插件提供一套精炼的 playbook 和三个仓库事实工具，具体实现由 dsh agent 完成。

[English](README.md) | 中文

## 范围与验收

本插件只覆盖初始的、芯片无关的模型适配阶段。workload 写集仅限于 `bb-tests/workloads/src/ModelTest/e2e/models/models/<Model>`、三处注册项（`e2e/models/CMakeLists.txt` 的 MODEL reset 列表、`e2e/models/models/CMakeLists.txt` 的 `MODEL_<X>` 分支、`bbdev/api/steps/workload/01_build_event.step.py` 的 `MODEL_CMAKE` 字典）以及 `HANDOFF.md`。既有框架与参考 workload 视为上游依赖。芯片布局绑定（`archs/buckyball/<chip>/<Model>`）、per-core 编译器、rushB 与仿真执行属于后续阶段，不在范围内。

验收要求：

- 文件布局与 CMake target 派生自同类最近邻 e2e workload 的当前阶段子集；
- 使用 `sourceme.sh` 导出的通用 Buddy 编译器构建，`<x>-model-build` target 配置/构建全绿；
- 独立的官方/参考实现，固定真实权重用例；
- 通过手工 x86 lowering 管线，从字节一致的生成 MLIR 与参数产物，在原生 x86 CPU 或本地 NV GPU 上得到与参考一致的全输出结果；
- `buckyball_workload_audit` 返回 `ACCEPT`（产物一致性、canonical 参考产物、注册项、HANDOFF.md 各节）；
- 精简的 `HANDOFF.md`：命令、数值结果、容差、产物哈希、构建绑定、文件清单与已知限制。

参考实现与被测实现必须相互独立。importer 需要时使用的本地 `model.py` 只是适配器，必须通过针对 canonical 实现的显式 parity 检查，永远不是 golden 来源。

## 组件

```text
src/index.ts             插件入口与配置
src/prompt.ts            e2e workload 构建与验收契约
src/tools/model-info.ts  HuggingFace 元数据/config 查询
src/tools/catalog.ts     workload 盘点、注册点、分阶段标注的仓库事实
src/tools/workload-audit.ts 产物、参考、注册与 HANDOFF 终检
cordis.patch.yml         bundle 组合覆盖层（由 `dsh plugin add` 安装）
```

## 安装

```sh
git clone https://github.com/DangoSys/dsh-plugin.git
cd dsh-plugin/
./scripts/install-all.sh        # 安装全部 bundle 到 `web` profile
```

插件需要本地 Buckyball 检出的绝对路径，二选一设置一次：

```sh
export BUCKYBALL_REPO=/absolute/path/to/buckyball
```

或在 profile 组合中编辑插入的 `tool-buckyball` 行并添加 `config.repoPath`。config 字段优先于环境变量。

安装后或修改插件源码后必须重启 `dsh web` 进程：插件模块随进程加载，文件变更在重启前不生效。

## 使用

选择挂载了本插件的 preset/profile，只发送模型链接，例如：

```text
https://huggingface.co/openai-community/gpt2
```

注入的 playbook 负责每个 dsh shell 调用的环境初始化：使用 `hf-mirror.com`、为两种 `NO_PROXY` 形式添加镜像、禁用 Xet、设置元数据/下载超时，并 source `sourceme.sh`（导出本阶段使用的通用 Buddy 编译器构建）。公开模型可匿名访问；gated/私有模型需在 dsh 服务环境中提供 `HF_TOKEN`。

## 配置

| 字段 | 含义 | 默认值 |
|---|---|---|
| `repoPath` | 本地 Buckyball 检出绝对路径 | `BUCKYBALL_REPO` 环境变量 |
| `fetchTimeoutMs` | 元数据/config 请求超时（毫秒） | `30000` |

e2e 配置硬性要求 `-DBUCKYBALL_WORKLOAD_CHIP` 与 `-DBUCKYBALL_WORKLOAD_CORE`；按通用编译器构建传入占位值 `toy`/`toy`。`compiler/thirdparty/buddy-mlir/build-<core>` 下的 per-core 隔离编译器构建属于后续芯片绑定阶段。
