# Buckyball 设计流程探索成果 + 深入探索/实现派发指南

> 用途：dsh 4 buckyball agent harness 中期任务。workload workflow 已建成（`packages/workload-integration/`），
> 本文是 chip designer / ball designer（core designer 视情况）工作流建设的探索结论与派发指南。
> 所有结论均有仓库内文件证据。`$BB` = `/home/ROXY/code/bb_work/buckyball`，`$DSH` = `/home/ROXY/code/bb_work/dsh-plugin`。
>
> 2026-08-28 初探（2 个 explore subagent）；同日完成 chip designer 深挖（1 个 explore subagent，结论并入 §4/§5/§9）。
> **工具路线已定为 (b)：插件封装代理 bbdev 执行调用**（§6）。2026-08-29 更新：执行三件套归属独立插件
> **verify-runner**（名称待定），验证仿真从 coding 节点剥离为 **CI agent 架构**（§7）。chip-designer / verify-runner 实现 prompt 见 §10/§11。

---

## 0. 总览结论（TL;DR）

1. **buckyball 仓库自带一套 agent 设计流程定义**：`.agents/skills/`（git submodule，pin `df200963`）现含 **5 份** SKILL：`{ball-align,check,chip-designer,verify,waveform}/SKILL.md`。这是 chip/ball designer 工作流最直接的蓝本，dsh 侧 playbook 应以这些文件为"上游需求文档"。（2026-08-28 初探时它们位于 `$BB/.claude/CLAUDE.md` + `.claude/skills/`（8 份，含 ball / debug / optimize）；上游 84a2fd85 起迁到 `.agents/skills` 子模块，并删去 `CLAUDE.md` 与 ball / debug / optimize 三份 SKILL——引用时按上游实物为准，不得照抄过期文本。）
2. **构建/仿真的官方封装层是 `bbdev`**（`$BB/bbdev/bbdev`）：agent 侧另有 MCP server `buckyball-dev`（`$BB/bbdev/mcp/`，45 个工具）作为薄封装。执行工具采用**路线 (b)**（dsh 插件封装 bbdev CLI，不依赖 MCP），但 submit/status/cancel 三件套归属**独立插件 verify-runner**（名称待定）：coding 节点不携带执行工具，验证在 PR 触发的 CI dsh 会话里跑，见 §6/§7。
3. **Ball 设计流程与 "C → bemu → compiler/mlir → rtl" 完全吻合**。初探时该流程形式化为 `.claude/skills/ball/SKILL.md` 的 6 个 Phase；该 SKILL 上游已删，6-Phase 交付流程现由 dsh 侧 `packages/ball-designer/src/prompt.ts` 的阶段 0–6 自持。模板 `examples/balls/relu/`（最小）、`examples/balls/transpose/`（完整：arch/compiler/configs/emu/verify/workloads——初探记作 `examples/balls/matrix/`，上游现无此 ball，见 §14.2）。
4. **Chip 设计流程**已形式化为 `.agents/skills/chip-designer/SKILL.md`。单核模板 `examples/chips/toy/`、进阶 `pebble/`；多核异构模板 `poly/`；众核参考 `goban/`；纯 Rocket 对照 `multi-rocket/`。**深挖已确认全部实物细节，见 §4**。
5. **dsh-plugin 侧新插件模板 = `packages/workload-integration/`**（systemPrompt playbook + 只读 grounding tools + audit 终检工具）与 `hello/`（最小形态）。**`dsh-task-dag` 不是任务编排器**，只是第三方只读 DAG 可视化 submodule。

---

## 1. buckyball 仓库结构与角色

| 目录        | 角色                                                                                                                                                                                             | 证据                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `arch/`     | Chisel/Chipyard RTL 主框架；`arch/src/main/scala/framework/` = balldomain(Blink/BBus/RS)/memdomain(SRAM bank)/frontend/system；`arch/sims/{base,verilator,p2e,firesim,scu}/` = 各仿真后端 Config | `$BB/arch/src/main/scala/framework/balldomain/blink/blink.scala`                                         |
| `compiler/` | 薄壳：Buckyball dialect + Lowering pass；MLIR 本体在子模块 `compiler/thirdparty/buddy-mlir`                                                                                                      | `$BB/compiler/src/{Dialect/Buckyball,Conversion}`                                                        |
| `bb-tests/` | 统一测试框架（workload 库 + CTest/OpTest/ModelTest，CMake 构建）                                                                                                                                 | `$BB/bb-tests/workloads/{lib,src}`                                                                       |
| `bebop/`    | Rust 敏捷仿真框架（bemu 纯软件模拟 / verilator 节点 / p2e 上板）                                                                                                                                 | `$BB/bebop/src/nodes/{bemu,verilator,p2e}`                                                               |
| `bbdev/`    | 开发者工具链：Python CLI + Motia(iii) workflow 后端 + **MCP server**                                                                                                                             | `$BB/bbdev/{bbdev,api,mcp}`                                                                              |
| `examples/` | 用户设计的家：`balls/`(pin `9bb40565` 实测 15 个 ball + 一个 `common/`；初探记作 10 个)、`chips/`(toy/pebble/poly/goban/multi-rocket)、`cores/`(rocket/toy/pebble/goban/prefill/decode)          | `$BB/examples/`                                                                                          |
| `verify/`   | UVM 验证框架子模块（VCS），含 Blink 通用 UVM 组件                                                                                                                                                | `$BB/verify/uvm/src/bb_blink_if.sv`                                                                      |
| `docs/`     | Obsidian 文档子模块；教程在 `docs/zh/教程/`                                                                                                                                                      | 见下                                                                                                     |
| `.agents/`  | **agent skills 与 mcps（本项目最重要的资产之一）**；上游 84a2fd85 起取代原 `.claude/`（含 `CLAUDE.md`，已删）                                                                                    | `$BB/.agents/skills/`（子模块 pin `df200963`，5 份 SKILL）, `$BB/.agents/mcps/`（子模块 pin `9d198d9f`） |

文档中的设计流程表述（`$BB/docs/zh/教程/`）：

- `什么是Ball & 如何写一个Ball.md:8-21`：Ball 经统一 **Blink 接口**接入；一个 ball = 测试用例 + 模拟器 Golden Model + RTL + 编译器 Pass + 验证代码。
- `Ball的仿真，验证，评估.md:12-15`：设计流程 **spec → workload → bebop → rtl**；bemu 是 golden 互证基准（bemu 过而 RTL 不过 ⇒ RTL 问题）。
- `端到端实现 LeNet 加速 (上).md:6`：全链 **model → profiling → spec → compiler → test case → bebop → rtl**。

---

## 2. 工具链：bbdev（路线 b 的实现依据，已读源码核实）

### 2.1 环境准备

- 首次安装：`./scripts/nix/build-all.sh`。
- 日常：`nix develop`（**必须在 `$BB` 根目录执行**，shellHook 强制校验 cwd，`$BB/flake.nix:56-63`），自动 source `sourceme.sh`：导出 `BUDDY_MLIR_BUILD_DIR`、`RISCV=result`、`PATH += result/bin:bbdev/`、`PYTHONPATH += bbdev/api`（`$BB/sourceme.sh:22-52`；`BUDDY_MLIR_BUILD_DIR` 按 per-chip 注入，见 `:33-42`）。在 nix 环境内 `bbdev` 直接在 PATH 上（`sourceme.sh:51`）。

### 2.2 bbdev CLI 行为（`$BB/bbdev/bbdev`，746 行 @bbdev `90560b4`，已通读）

- 子命令注册表 `WORKFLOW_COMMANDS`（`bbdev/bbdev:31-112`）——本节行号全部按 pin `90560b4`，
  与 `packages/verify-runner/src/tools/bbdev-common.ts:44` 的白名单注释同口径：

```
verilator {clean,verilog,build,sim,run,cosim}   vcs {clean,verilog,build,sim,run}
workload {clean,build,tohex}                    kernel {build}
compiler {build}                                firesim {enumeratefpgas,buildbitstream,infrasetup,runworkload}
bebop-bemu {sim,analysis,batch}                 bebop-verilator {clean,verilog,build,sim,run,batch}
bebop-p2e {clean,verilog,buildbitstream,runworkload,batch}
dc {verilog,area,power}                         ip {generate,replace}
yosys {run,verilog,synth}                       uvm {verilog,build,run}
config {install}                                regression {buildbitstream,check,eval-performance,eval-area-power}
```

- **调用形式**：`bbdev <cmd> --<op> '<子参数串>'`。子参数必须作为一个字符串——shell 里加引号；**exec 数组形式下传为一个 argv 元素即可**（`[cmd, '--'+op, argsString]`；内部 `_normalize_workflow_args`/`_parse_sub_args` 用 shlex 解析，`bbdev/bbdev:237-285,310-348`）。注意：把子参数拆成多个 argv 元素且以 `--` 开头会报错 "must be quoted as one string"（`:270-273`）。
- **无子参数操作**（`WORKFLOW_COMMANDS` 值为 `True` 的那些——现仅 `config --install`）必须不带子参数元素：传空串会让 argparse 以 "unrecognized arguments" 退出 2。
- **script 模式（默认）**（`run_script_mode`，`:579-736`；轮询在 `_submit_and_poll`，`:515-577`）：自启动 iii HTTP server（动态端口 5100–5500）+ motia worker → POST `/<cmd>/<op>` → 轮询 state store（2s 一查）直到终态（单任务上限 24h，`:542`；每 600s 打一行心跳，`:563-565`）→ 拆 server。**进程退出码即任务终态：0=成功，1=任务失败，2=参数错误**。任务输出实时转发到 stdout（引擎日志已过滤）。
- **server 模式**（`--server`，`run_server_mode`，`:419-514`）：`bbdev start --server [--port N]` 常驻 iii；之后 `bbdev <cmd> --<op> ... --server --port N` POST 后立即打印响应返回（任务在 server 侧继续跑，状态需另查 state store）。MCP 工具走的就是这条路（`bbdev/mcp/common.py:139-212` 拉起、`:228-265` 提交）。
- 每次 script 模式调用有 iii+motia 启动开销（秒级）；多实例并发靠动态端口隔离，可行但资源开销大。

### 2.3 MCP server `buckyball-dev`（buckyball 原生 agent 入口，供对照）

- 定义：`$BB/bbdev/mcp/server.py:9`（FastMCP，stdio）；入口 `bbdev/mcp/__main__.py`；启动脚本 `$BB/scripts/claude/run_mcp_server.sh`。
- 45 个工具（`$BB/bbdev/mcp/tools/__init__.py:51-97`，一模块一工具）：`validate`、`task_status`、`task_cancel` + 50 个 `WORKFLOW_COMMANDS` op 中的 42 个封装（未覆盖：`verilator cosim`、`vcs` 全部 5 op、`uvm verilog`、`config install`）。异步协议：提交返回 `trace_id`，轮询 `bbdev_task_status(trace_id)` 到终态（`scripts/claude/README.md:78-82`）。
- 根 `.mcp.json` 上游不入库，宿主接线以 `.cursor/mcp.json` / `.codex/config.toml` 为参照、stdio 入口统一指 `scripts/claude/run_mcp_server.sh`（`$BB/scripts/claude/README.md:4,19`；原引用 `$BB/.claude/CLAUDE.md:69-70` 已随上游 84a2fd85 删除该文件而失效）。
- dsh 插件**不依赖**该 MCP server（路线 b 直接封装 CLI），但 playbook 语义与它对齐：submit→poll→success 才进下一阶段。

### 2.4 常用内部细节

- Verilog 生成 = mill Elaborate，cwd=`$BB/arch`，产物 `arch/build/<config名>/`（`$BB/bbdev/api/steps/mill/06_bebop_verilator_verilog_event.step.py:53,69-71`，输出校验在 `:108-112`）。
- workload 构建 = 在 `$BB/bb-tests` 上跑 cmake+ninja，产物 ELF 在 `bb-tests/output/workloads/src/`；ctest 类实物命名 `{chip}-{ctest_target}-ctest-{源文件stem}[-baremetal|-linux]`（`$BB/bb-tests/workloads/src/CTest/CMakeLists.txt:141` 定 `TEST_NAME`、`:94-95` 加 baremetal 后缀、`:74-75` 加 linux 后缀；例 `toy-toy-ctest-mvin_mvout_test-baremetal`）。stem 首段 = chip 名、次段 = `BUCKYBALL_CTEST_TARGET`（证据清单里 chip 即取此段）。
- 仿真日志 `log/<时间戳>-{bemu,verilator}-<binary>/`，波形 `waveform/`；bdb trace（`[ITRACE]`/`[MTRACE]`/`[PMCTRACE]`）在 `log/<ts>-*/bdb.ndjson`（原引用 `CLAUDE.md:96-102` 已随该文件删除而失效；PMC 分析口径现见 `.agents/skills/verify/SKILL.md:27-30`）。

### 2.5 完整工具链盘点（"bbop" 考据 + 分层）

**没有 `bbop` 这个工具**：全仓 grep 零命中。名字最接近的是 **bebop**（`$BB/bebop/`，Rust 敏捷仿真框架），它是 bbdev 的被封装方之一，不是与 bbdev 平行的另一套工具链。

官方定位（`$BB/docs/zh/设计文档/主线架构/0.0.1/工具链/Overview.md:6`）："bbdev 是 Buckyball 的开发者工具链……**所有子工具均通过 bbdev 统一调用，开发者不需要直接接触各工具的原生接口**。CLI 面向开发者手动使用，HTTP API 主要供 Agent 调用。"即：bbdev 就是唯一工具链入口，其余全是它的底层。

| 层                                          | 工具                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 证据                          |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 统一入口                                    | `bbdev` CLI（人）/ `buckyball-dev` MCP（agent，45 工具）                                                                                                                                                                                                                                                                                                                                                                                                                                       | §2.2 / §2.3                   |
| bbdev 封装的流程                            | compiler / workload / kernel / bebop-bemu / bebop-verilator / verilator / vcs / bebop-p2e / firesim / uvm / yosys / dc / ip（op `generate`/`replace`）                                                                                                                                                                                                                                                                                                                                         | `bbdev/bbdev:31-112`          |
| 被 bbdev 驱动的底层（**不应直接拼接调用**） | iii+motia（workflow 引擎，`result/bin/iii`）、mill（RTL elaborate）、verilator、cargo/nextest（bebop 构建与回归）、cmake/ninja（bb-tests）、buddy-opt/buddy-translate/buddy-llc（`BUDDY_BINARY_DIR`，`sourceme.sh:35,41`）、RISC-V 三链（`riscv64-unknown-elf-*`/`riscv64-none-elf-*`/`riscv64-unknown-linux-gnu-*`，`result/bin/`）、spike/xspike、yosys、VCS/DC/PT（经宿主登录 shell 环境注入，`load_host_environment`，`bbdev/bbdev:169-181`）、firesim manager（`sourceme.sh:56` 加 PATH） | 见 `bbdev/api/steps/` 各 step |
| 独立 CLI 但等价于被封装                     | `bebop build/run {bemu,verilator,p2e}`（`$BB/bebop/README.md:13-55`）——`bbdev bebop-*` 就是它的封装；**bemu 是 bebop 的后端节点，不是独立命令**                                                                                                                                                                                                                                                                                                                                                | `bebop/README.md`             |
| 旁路分析                                    | waveform-mcp（波形分析 MCP server，`/waveform` skill 用）                                                                                                                                                                                                                                                                                                                                                                                                                                      | `$BB/thirdparty/waveform-mcp` |

命令详细参数文档（playbook/实现 agent 的权威参考）：`$BB/docs/zh/设计文档/主线架构/0.0.1/工具链/{Overview,compiler,workload,kernel,bebop-bemu,bebop-verilator}.md`。其中 Overview.md:40-48 给出 toy 最小命令链（`compiler --build` → `workload --clean` → `workload --build '--chip toy'` → `bebop-bemu --sim` → `bebop-verilator --run`）；该文档 :43 与 :50 仍写 `--core`/旧 `chip.toml` 路径，实际 `compiler --build` 只接 `--chip`（`$BB/bbdev/bbdev:61-63`，`compiler/01_build_event.step.py:37-39` 强校验），属上游文档滞后（§9 类外部约束）。

### 2.6 调用契约（必须遵守的外部约定）

面向封装 bbdev 的插件与派发 prompt；行为细节见 §2.1/§2.2，此处只列判定口径。

- **cwd**：`nix develop` 与 `nix develop -c bbdev ...` 的工作目录必须是 `$BB` 仓库根——shellHook 以 `$PWD/sourceme.sh` 为存在性校验（`$BB/flake.nix:56-63`）。
- **子参数单字符串**：`bbdev <cmd> --<op> <argsString>`，exec 数组形态下 `argsString` 占**一个** argv 元素；拆成多元素且以 `--` 开头直接抛 `sub-arguments must be quoted as one string`（`$BB/bbdev/bbdev:270-273`）。
- **轮询节奏**：submit 后 status 轮询间隔建议 ≥30s（`packages/verify-runner/src/prompt.ts:66`）；bbdev script 模式内部按 2s 轮询 state store，单任务上限 24h（`$BB/bbdev/bbdev:542,546`），日志里每 600s 一行 `still running trace ...` 是正常心跳噪声、不是卡死（`$BB/bbdev/bbdev:563-565`）。
- **退出码语义分两层**：bbdev script 模式退出码 = 任务终态（0 成功 / 1 任务失败 / 2 参数错误，`$BB/bbdev/bbdev:515-577,579-736` 的 `sys.exit` 站点，与 `bbdev-common.ts` 头注同口径）；dsh **headless** 退出码 = 会话完成度（`completed`→0，否则→1），不表达验证 PASS/FAIL——结论只读最终回答首行 `VERDICT:`（《调研文档》§1.1、本文 §7.3/§11）。
- **换 chip / 改 RTL 的前置**：切 chip 先 `bbdev workload --clean`；改过 RTL 或换过 config 必须重做 `bebop-verilator --verilog` + `--build`，否则 `--sim` 因缺 build marker 直接 `build_marker_not_found` 失败（`$BB/bbdev/api/steps/bebop/verilator/04_sim_event.step.py:109-120`）。

---

## 3. Ball 设计流程（ball designer 的直接蓝本）

**流程蓝本**：初探时的 6-Phase 定义来自 `$BB/.claude/skills/ball/SKILL.md`，该 SKILL 已随上游
84a2fd85 迁入 `.agents/skills` 时被删除；现行 6-Phase 交付流程由 dsh 侧
`packages/ball-designer/src/prompt.ts` 的阶段 0–6 自持。配套上游 skill 现存 5 份（pin `df200963`）：
`ball-align`（ctest/bemu/compiler/MLIR/RTL/UVM 六面对齐）、`check`（注册校验+自动修）、
`verify`（构建→仿真→PMC 分析）、`waveform`；`debug` SKILL 亦已删，日志排查层由
`ball-designer` playbook 的「如何读验证报告」一节自持。

| Phase      | 内容                                                                                                                           | 关键文件/命令                                                                                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 需求收集 | 定 `ballId`/`funct7`/`inBW`/`outBW`，查注册表现状，确认算子语义                                                                | core 的 balldomain TOML：`examples/cores/<core>/configs/balldomains/*.toml`（core `configs/default.toml` 的 `balldomain=` 选择）                                                                                                                                                                     |
| 2 实现     | 写 Blink wrapper（`HasBlink` trait + `BlinkIO`）                                                                               | 模板 `examples/balls/relu/arch/src/main/scala/{ReluBall.scala,Relu.scala}`；协议定义 `arch/src/main/scala/framework/balldomain/blink/blink.scala`；**SRAM 读延迟 1 cycle**；FSM 模式 `idle→read→compute→write→complete→idle`                                                                         |
| 3 注册     | balldomain TOML 加 `ballIdMappings`/`ballISA` 行、`ballNum+1`                                                                  | 注册不变量：`.agents/skills/check/SKILL.md:16-22`（7 条，第 7 条 = ball 的 ISA 头文件与 MLIR 都不得硬编码 funct7，编码由注册表生成进 `examples/cores/<core>/isa/ballISA.h`）；上游 `validate` MCP 工具实现的是覆盖前 6 条的 10 个 check 键（`bbdev/mcp/common.py:446-476`）；dsh 侧由 audit 工具覆盖 |
| 4 ISA 宏   | ball 专属宏放 `examples/balls/<ball>/workloads/isa/<ball>.h`（宏体用 `BB_FUNC7(<MNEMONIC>)` 助记符引用，**不写 funct7 数字**） | 模板 `examples/balls/relu/workloads/isa/relu.h`；`bb-tests/workloads/lib/bbhw/isa/` 只放基础 mem/frontend 宏（6 个 `NN_*.c` 经 `isa.h:61-66` 装配）——初探记作「`bb-tests/.../isa/<funct7>_<name>.c` + 模板 `50_relu.c`」，上游实物已换                                                               |
| 5 CTest    | C 测试 + CMake 注册                                                                                                            | 模板 `examples/balls/relu/workloads/ctests/relu_test.c`（`bb_mem_alloc→bb_mvin→bb_relu→bb_mvout→bb_fence`）                                                                                                                                                                                          |
| 6 构建仿真 | 先 bemu 功能跑绿，再上 RTL                                                                                                     | `workload --build` → `bebop-bemu --sim` → `bebop-verilator --run`；bemu 过/RTL 挂→查 RTL/时序；bemu 挂→先修语义（原写的 `/debug` 斜杠命令随 debug SKILL 一并从上游消失）                                                                                                                             |

**与框架设计者对话的对应关系**："ball 维护 ball 的 bemu、编译器和 rtl 代码"——实物正是 per-ball 的 `emu/`（`examples/balls/<name>/emu/src/lib.rs`，funct 分发 golden model）、`compiler/`（relu 有 `ReluBall.td`、lowering pass、LLVM intrinsics；transpose 另有 tile lowering 与 contract mlirtest）、`arch/`（Chisel RTL）。

**Ball 模板**：最小 `examples/balls/relu/`（含最小 `compiler/`：dialect op + legalize + intrinsics，另有 `workloads/mlir_tests/bank/`）；完整 `examples/balls/transpose/`（再加 Conversion lowering patterns、`workloads/mlir_tests/{bank,ball}/`、`verify/` UVM + Rust DPI `casegen/`）。详见 §14。（初探把完整模板记作 `examples/balls/matrix/`——上游 `examples/balls/` 现无 matrix ball，完整形态实物是 transpose。）

**新增 ball 不动主线**：`arch/build.sbt:59-66` 自动 glob `examples/balls/*/arch/src/main/scala`；BBus 按 TOML `ballClass` 反射实例化（`arch/src/main/scala/framework/balldomain/bbus/bbus.scala:61-67`）。新增 ball 只动：ball 目录 + core balldomain TOML + 目标 chip 的回归 TOML；bemu 分发链是构建期生成的，没有 core 侧文件可改（§14.4）。

---

## 4. Chip 设计流程（**已深挖**，以下为实物级结论）

**权威流程定义：`$BB/.agents/skills/chip-designer/SKILL.md`**（初探记作 `.claude/skills/…`，上游 84a2fd85 起已迁）。角色边界：chip lead 拥有拓扑与命名、workload 图切分、契约、集成骨架、派发 brief 与验收；不拥有 core balldomain/ISA/RTL Ball、core 编译器/emu 实现；默认不改 `arch/src/main/scala/framework/`。

流程 6 步（`.agents/skills/chip-designer/SKILL.md:29-71`）：① Workload fit（论证现有 chip 为何不满足）→ ② 拓扑（优先单 tile + 异构 core；副本数按 stage 延迟比例）→ ③ 图切分（buddy 工具链，产 contract.toml）→ ④ 骨架 → ⑤ 派发 brief → ⑥ 集成（slice 绿→两两 sharedMem→E2E）。

### 4.1 chip.toml schema（**字段分"真消费"与"纯文档"两类**）

**历史语义参考**：下表是 2026-08-28 初探时 `examples/chips/<chip>/configs/chip.toml` 的字段消费矩阵。
现行 schema 只剩 `[designs] include` + `[sims]`（`examples/chips/toy/configs/chip.toml` 6 行实证），
`[chip]` / `[runtime]` 两块已随上游 schema 重构消失，配置改由 `bbdev/api/steps/config/scripts/`
四步（1_toml2json→2_parameter_derivation→3_json2proto→4_install）toml→json→proto 产出
`configs/generated/chip.pb`，bemu 侧经 `chip_pb2.Chip` 读取（`api/steps/bebop/bemu/scripts/bemu_common.py:13-56`）。
下表内 `chip.py:*` 的行号引用指向已被删除的 `api/utils/chip.py`，仅作当时的语义记录，不得当现状引用：

| 字段                                      | 消费方                                                    | 说明                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[chip] name`                             | `chip.py:33-34`                                           | **必须与目录名一致**，强校验                                                                                                                              |
| `[chip] topology`                         | **无程序消费**（全仓 grep 无读取）                        | 纯文档字段；真正生效的是 Scala 里硬编码的 TOML 路径（见 4.2）                                                                                             |
| `[chip] compilerCore`                     | `chip.py:114-125` `resolve_chip_compiler_core`            | 唯一决定 `bbdev compiler --build '--chip <chip>'` 的构建目标；指向的 core 的 `manifest.toml` 须有 `compiler` 键且目录含 CMakeLists.txt（`chip.py:84-89`） |
| `[runtime] bemu`                          | `chip.py:24-46`，被 bemu/verilator 各 step 消费           | guest-ELF 仿真的 Cargo manifest 路径；**必须真实存在**                                                                                                    |
| `[runtime] bemuCore` / `bemuTile`（多核） | `bbdev/api/steps/bebop/bemu/scripts/bemu_common.py:14-33` | rushB core 级 bemu / tile TOML；`bemuTile` 存在时走 `--tile/--elf` 多核驱动（`02_sim_event.step.py:222-226`）                                             |
| `[runtime] kernel/workloads/regression`   | **无程序消费**                                            | 路径分别硬编码在 `kernel/01_build_event.step.py:104`、`bb-tests/workloads/src/CTest/CMakeLists.txt:4-5`、`bebop/regression.py:17-20`                      |

实例：`examples/chips/toy/configs/chip.toml`（单核）与 `examples/chips/poly/configs/chip.toml`（异构多核）——两者同一新 schema。

### 4.2 拓扑 TOML 与 Scala 接线

- 拓扑 TOML 解析器是 Scala：`chip.toml` `[designs]` 经 config 四步链编译为 `configs/generated/chip.pb`，Scala 侧 `framework/system/configloader/ChipLoader.scala` 读 chip.pb 并强校验 `tiles.size == nTiles`（`:40-43`）；tile 级 `[privateDCache]`/`[sharedMem]`/core 列表语义由 chip.proto 承载。
- tile TOML：`memBallChannelNum`（带 balldomain 时必填，`ChipLoader.scala:76-79`）、`[privateDCache]`（`enable=false` 整块丢弃）、`[sharedMem] enable/entries/inputChannels/defaultGroupCount`（RTL loader 只读这 4 键，`ChipLoader.scala:168-171`；`virtualBankCount` 只有 bemu 侧消费，`memCycles` 两侧都不消费——生效面矩阵见 §9.2）、core 列表 = 多个 `[[cores]] include="../../../../../cores/<core>/configs/default.toml"`（poly 用 `name=` 区分 3 prefill + 2 decode）或 `[coreTemplate] core_ids+include+count`（toy 的 4/8/16 核变体与 goban 用此形态）。
- **TOML → Chipyard 的接线是 Scala 硬编码相对路径，且指向构建期产物**：`new WithBuckyballTiles("../examples/chips/<chip>/configs/generated/chip.pb")`（基准 cwd=`$BB/arch`，`examples/chips/toy/arch/src/main/scala/CustomConfigs.scala:22` 实证）。
- chip 的 Scala 源码**不需要注册**：`arch/build.sc:48-56` 自动 walk `examples/{balls,chips}/*/arch/src/main/scala`（`/sims/firesim/` 目录在通用 walk 里被排除，firesim module 另按 `build.sc:1045-1046` 硬编码收 `examples/chips/toy/.../sims/firesim`）。
- `--config sims.verilator.Buckyball<Chip>VerilatorConfig` 是全限定类名，由该 chip `configs/chip.toml` 的 `[sims] verilator=`/`p2e=` 显式声明（例：`examples/chips/toy/configs/chip.toml:4-5`），bbdev 按 `--chip` 从构建期产物 `configs/generated/config/config.json` 取用（`$BB/bbdev/api/utils/path.py:68-94`），不做 class→chip 反向扫描。因各 chip 的 Verilator 配置类都落在 `package sims.verilator` 下、由 `arch/build.sc:48-56` 一起编进同一 module，**类名跨 chip 必须唯一**（重名即编译冲突）。

### 4.3 编译器与图切分

- compiler 构建目标由 `configs/chip.toml` 的 `[designs]` 经 config 四步链派生进 chip.pb（`bbdev compiler --build '--chip <c>'` 只接 `--chip`，`$BB/bbdev/bbdev:61-63`）。workload 构建时 CMake 二次校验编译器与 chip.pb 匹配：先取 `$BUDDY_MLIR_BUILD_DIR/CMakeCache.txt` 里的 `BUDDY_EXTERNAL_DIALECTS_DIR` 与 `BUCKYBALL_CHIP_PB`，与当前 chip 期望值逐一比对，不匹配即 `FATAL_ERROR`（`Compiler mismatch` / `Compiler Chip.pb mismatch`，`$BB/bb-tests/workloads/CMakeLists.txt:415-441`）。
- **图切分工具真实存在，但在 buddy-mlir 侧**：`compiler/thirdparty/buddy-mlir/frontend/Python/graph/partitioned_graph_driver.py:84`（`PartitionedGraphDriver`）；入口 `tools/buddy-codegen/import_model.py`（写 `partition_manifest.json`）与 `verify_layer_partition.py`；文档 `buddy-mlir/docs/LayerPartitioning.md`；`partition_strategy.py` 是**按模型一份**的约定（如 `models/deepseek_r1/codegen/partition_strategy.py`）。bbdev/bebop 均不消费其产物。
- **`contract.toml` 仓库内无任何真实实例**（glob 零命中），唯一出处是 chip-designer SKILL.md:75-96 的内联模板——它是流程约定产物，dsh 插件可以成为它的第一个生产者/校验者。

### 4.4 单核 vs 多核的实物差异

- 单核 chip **既无 `emu/` 目录、core 侧也无 `emu/`**（pin `9bb40565` 实测 `examples/cores/toy/` 只剩 `configs/` + `compiler/`）：bemu 的 manifest 是构建期产物 `examples/chips/<chip>/configs/generated/bemu/Cargo.toml`（toy 树内实证），由 `bbdev config --install` 生成，`bemu_common.py:29-37` 只认这个路径并在使用者缺失时直接报 `run bbdev config --install`。
  （初探记作「`chip.toml` 的 `runtime.bemu` 指向 `../../cores/<core>/emu/Cargo.toml`、core emu 是薄壳 `cores/toy/emu/src/lib.rs`」——`[runtime]` 块与 core `emu/` 目录都已从上游消失，见 §4.1 历史注与 §5。）
- 多核 chip 有 `emu/`：纯 bin crate，`Cargo.toml` 依赖 core 的 bemu 包。**当前两支多核 chip （poly / goban）各自直接持有 `emu/src/main.rs`**（poly 的 main.rs 不再 `include!` goban，两支同源实现：每 core 一线程跑 `BemuInstance`，共享 1GiB SharedMemory + barrier）；tile 序号由 `bemu_common.py:51-56` 的 `bemu_tile_index` 供给，驱动走 `--tile-index/--elf` 多核分支（`api/steps/bebop/bemu/02_sim_event.step.py:214-236`）。
- chip 目录家族：toy（单核全配置）、pebble（= toy + `tapeout/` PPA 契约 + 显式 ball 清单）、poly（异构多核最小集，无 regression/kernel）、**goban（存在！但是众核 chip：1 tile × 4 core 起步，`configs/designs/` 下 12 个拓扑变体 + 默认 `goban.toml`——不是单核骨架）**、multi-rocket（1/2 tile × 32/48 纯 Rocket core 对照组，无 Buckyball）。
- `kernel/overlay/init`：仅 `bbdev kernel --build`（pk/Linux 启动、P2E Linux）需要（`kernel/01_build_event.step.py:104-111`）。`tapeout/`：仅做 DC/PPA 时需要（pebble 实例 + `.github/workflows/regression.yml`，84a2fd85 引入）。

### 4.5 新建单核 chip 的最小完备骨架（深挖确认版）

前提：目标 core（如复用 toy/pebble core）已存在且含 compiler 包。

1. `configs/chip.toml` — 抄 `examples/chips/toy/configs/chip.toml`：`[designs] include = "designs/<chip>.toml"` + `[sims] verilator=`/`p2e=` 全限定类名（旧 `[chip]`/`[runtime]` 字段已随上游 schema 重构消失）。
2. `configs/designs/<chip>.toml` — `[top] nTiles=1` + `[[tiles]] tile_id=0 include="tiles/default.toml"`。
3. `configs/designs/tiles/default.toml` — `memBallChannelNum` + `[privateDCache]` + `[sharedMem]` + `[[cores]] core_id=0 include="../../../../../cores/<core>/configs/default.toml"`。
4. `arch/src/main/scala/CustomConfigs.scala` — `package examples.<chip>`，`Buckyball<Chip>Config extends Config(new WithBuckyballTiles("../examples/chips/<chip>/configs/generated/chip.pb") ++ WithSystemBusWidth(128) ++ BuckyballBaseConfig)`。
5. `arch/src/main/scala/sims/verilator/TargetConfigs.scala` — `Buckyball<Chip>VerilatorConfig`（+可选 RushB 变体）；类名全局唯一。
6. `arch/src/main/scala/sims/p2e/TargetConfigs.scala` — `P2E<Chip>Config`。
7. `workloads/CMakeLists.txt` — **必须定义 `chip-workloads-build` target**（`bb-tests/workloads/src/CTest/CMakeLists.txt:216-218` 强校验）；ball ctests 用 glob（toy 式）或显式清单（pebble 式）。
8. `workloads/cmake/RushB.cmake` — 3 个 `BUCKYBALL_RUSHB_*` 变量。
9. `regression/batch/{bemu,verilator,p2e}/workloads-{elf,pk}.toml` — `[workloads] search_path + tests=[binary stem 列表]`（格式解析器 `bebop/tests/common/discovery/workloads_toml.rs:6-16`）。

多核追加：`emu/{Cargo.toml,src/main.rs}`（抄 poly / goban 壳，`Cargo.toml` 依赖构建期生成的 `../configs/generated/bemu`）+ Scala 加 `With<Chip>HartIdBits`（log2Ceil(总 hart 数)）+ tile TOML 用 `[coreTemplate]` 或多 `[[cores]]`。（原文还要求「chip.toml 加 `bemu/bemuCore/bemuTile`」——`[runtime]` 块已随上游 schema 重构消失，bemu manifest 改为 `bbdev config --install` 的构建期产物，见 §4.1 历史注与 §4.4；`bemuTile` 的等价物现由 `bemu_common.py:51-56` 的 `bemu_tile_index` 提供。）

### 4.6 验收命令序列（对齐 CI：`.github/workflows/check.yaml`——test.yml 已更名；chip-check job/matrix `:57-89`、config install→批跑步骤 `:123-173`，其中非 rushB 全链 `:123-156`）

验收命令序列以 `$BB/.github/workflows/check.yaml` 的 chip-check job 为唯一事实源（config `--install` →
compiler/workload build → bemu elf/pk 批跑 → verilator clean/verilog/build/batch；config 由 chip 驱动
内部推导，无 `--config` Scala 类名直传形态）；本节不复述命令字面量，防与上游再次漂移。
runner 侧 stage×layer 命令映射与 verilator 前置序列同源自 check.yaml，见《分阶段验证》
`docs/verify-runner-staged-verification.md` §2.2。

（rushB 链、JUnit 收集见 check.yaml:158-173 与 :175-207；pebble 走同一 chip-check matrix（`check.yaml:70-74`）。上游 `.github/workflows/` 现为 check.yaml / regression.yml / publish.yml / README.zh.md（`bb-verify.yml` 是本 fork 自建的验证 CI，不属上游）。）

### 4.7 「单核不足→宣布构建失败」的证据链

仓库**没有**专门的单核充分性判据工具。chip designer 可引用的事实链：

- PMCTRACE：`bbdev bebop-verilator --sim '--binary … --pmctrace …'`（RTL 侧 DPI 产生，`arch/src/main/scala/framework/balldomain/bbus/pmc/PMCTraceDPI.scala`），每 ball 每命令 elapsed cycles。
- bemu 跑模型 → perfetto trace：`buddy-buckyball-<model>-perfetto` target（`bbdev/api/steps/bebop/bemu/02_sim_event.step.py:29-31,262-292`；实现 `bb-tests/workloads/src/ModelTest/e2e/framework/trace/perfetto.py:234`）。
- PPA：`bbdev dc --area/--power`（chip 的 `tapeout/config.toml` 契约）或 `bbdev yosys --run`。
- 规模外推实物：toy `1t4c/1t8c/1t16c`、goban `1t2c…24t16c` 配置族即"单核→多核"扩展现例。

---

## 5. Core 设计流程（视情况纳入）

无独立 core-designer SKILL.md，但目录结构完整：

- `examples/cores/<core>/` = `configs/` + `compiler/` 两块（2026-09-01 实测，**已无 manifest.toml/core.toml/emu/**）：`configs/default.toml` 聚合五域（`balldomain`/`memdomain`/`frontend`/`gpdomain`/`core` 五键各指向子目录 + `[rocketCore]` 参数块）；`configs/balldomains/default.toml` 为 **ball 注册表**（schema 不变：ballNum/ballIdMappings/ballISA）；`compiler/` 为该 core ISA 的 MLIR dialect/pass。core 聚合参数由 `configs/chip.toml` `[designs]` 经 config 四步链派生（schema 见 `bbdev/api/steps/config/scripts/proto/chip.proto`，Scala 侧消费 `ChipLoader.scala`）；bemu 分发由 `bbdev config --install` 构建期生成（见 §14.4）。
- 证据：`$BB/examples/cores/README.md`、`examples/cores/toy/configs/default.toml`（五域聚合 + `[rocketCore]`）、`examples/cores/toy/configs/balldomains/default.toml`。
- chip-designer skill 把 core 实现视为派发下游（brief + stub），core designer 适合作为 chip/ball 之间的执行层 agent，第二轮再定义。

---

## 6. dsh-plugin 侧约定与工具路线（**已定路线 b**）

**插件工程模板 = `packages/workload-integration/`**（`$DSH/packages/workload-integration/`）：

- 插件形态：cordis 插件 = `name` + `inject = ['tools','systemPrompt']` + schemastery `Config`（`repoPath` 等）+ `apply(ctx, config)`（`src/index.ts:22-53`）。
- 注入 playbook：`ctx.systemPrompt.section({ name, order, text: playbookText(repoPath) })`；workload 用 `order: 60`，新插件另选不冲突值。
- 工具：`ctx.tools.register(defineTool({...}))`（`@deepseek-ai/dsh-tools`）。
- 打包：`tsdown` → `lib/`；`cordis.patch.yml` insert 进 profile；`tools/scripts/install-all.sh` 按 `PACKAGES` 显式枚举构建并注册 `packages/` 下四个插件（进 `web` profile）；`repoPath` 需在 profile 的 `cordis.patch.yml` 里按插件 id 手动声明（旧的 `scripts/build.sh` 安装钩子已随 packages/ 迁移移除）。
- 最小示例：`hello/`（32 行插件）。

**工具路线决策 = (b) 封装代理**（决策本身不变）：bbdev 执行收敛为 submit/status/cancel 异步三件套，薄封装官方 CLI script 模式，不引入 MCP client 依赖。**2026-08-29 变更：三件套的归属从 chip-designer 插件改为新的独立插件 verify-runner（名称待定）**；chip-designer/ball-designer 等 coding 插件只保留 playbook + 只读 grounding/audit 工具 + `gh` 交付。

- **架构核心动机 = 上下文隔离**：coding agent 的上下文里不常驻验证工具、不轮询仿真任务、不回读长日志；构建/仿真/日志解读全部发生在 CI 触发的独立 dsh 会话里（架构见 §7）。coding 节点提交 PR 即交付，验证报告经 PR 评论回流给下一轮。
- **实现方式**（归 verify-runner）：submit 工具 spawn `bbdev <cmd> --<op> <argsString>`（官方 CLI script 模式，自带 iii server 生命周期，**进程退出码即任务终态**，§2.2），detached + 输出重定向到 log 文件，立即返回 `taskId`；status 工具查进程态 + log 尾部；cancel 工具杀进程组。语义与 buckyball MCP 的 `trace_id` 轮询协议一一对应，但不引入 MCP client 依赖。
- **为什么不是路线 (a)**（playbook 让 agent 自己调 MCP/CLI）：dsh 宿主能否挂外部 stdio MCP 未确认、`.mcp.json` 缺失说明 buckyball 侧 MCP 注册并非开箱即用；封装进 dsh tools 后调用面完整可控、可审计（白名单）、可测试，且与 workload 的 audit 工具闭环。
- **为什么不是 MCP client 桥**：避免新运行时依赖（`@modelcontextprotocol/sdk`）与 stdio 进程管理复杂度；`bbdev` CLI 本身就是官方维护的封装层（§2.2 已核实其自洽的退出码语义）。
- **纪律保持**：执行面 = `WORKFLOW_COMMANDS` 白名单（`bbdev/bbdev:31-112` @bbdev `90560b4`）子集，全部经 verify-runner 的封装工具触达，不出现裸 verilator/mill/cmake 拼接，符合"封装工具优先"要求；coding 插件不注册任何执行工具。现行开放子集 = **6 命令 15 op**（`kernel` 只开放 `build`），逐字见 `packages/verify-runner/src/tools/bbdev-common.ts` 的 `BBDEV_COMMANDS`（同口径复述于 §7.1 第 4 条）。

**重要更正**：`dsh-task-dag/` 是第三方只读 DAG **可视化**插件（`dsh-task-dag/README.md:24-36`），不做任务派发。chip→ball 的多 agent 派发需查 deepseek-harness 框架的 subagent / workflow-run 机制（不在本仓库内）。

---

## 7. CI agent 验证架构（验证仿真从 coding 节点剥离）

**决策（2026-08-29 已拍板）**：参照 GitHub Actions 模型——coding 节点提交 PR 后自动触发独立的验证节点。coding 节点（chip-designer/ball-designer 等）不携带任何 bbdev 执行工具，上下文里没有仿真轮询与日志回读；这些全部发生在 CI 触发的独立 dsh 会话里。

### 7.1 流程

1. coding 节点完成改动 → `gh pr create`。**PR 描述必须含"证据清单"**：改了哪些 ball/workload、预期应跑哪些测试（供验证 agent 裁剪测试范围）。
2. buckyball 仓库的 PR 事件触发验证流程：复用 self-hosted runner **cpu-server**（nix 环境与 bbdev 都在那台机器上，§2.1）。
3. CI 里 headless 拉起带 **verify-runner** 插件的 dsh 会话。
4. 验证 agent 按 PR 改动选测试子集，用白名单 **6 命令 15 op** 执行（config{install}、compiler{build}、workload{clean,build,tohex}、kernel{build}、bebop-bemu{sim,analysis,batch}、bebop-verilator{clean,verilog,build,sim,run,batch}）。其余一律拒绝：`firesim` / `bebop-p2e` / `ip`（op `generate`/`replace`）/ `uvm` / `yosys` / `dc` / `regression`，以及旧 `verilator`/`vcs` 前门。`kernel` 只开放 `build` 这一条 op，理由只有一条：上游 `regression.yml:355-356` 的 Model build 就是逐模型成对连跑 `workload --build --model` → `kernel --build --model`，两者都排在任何仿真之前；那轮连跑的模型矩阵只有 kernel 车道认识的模型（`KERNEL_MODELS`，`api/steps/kernel/01_build_event.step.py:20-31`），所以 `bbdev_plan` 也只为这些模型生成这一步。它**不是** probe 的前置：`--pk` 是 bemu 进程内的代理内核（`bebop/src/main.rs:111-112`；trap handler / 页表 / 栈都在仿真器里搭，`bebop/src/nodes/bemu/native/ffi.rs:1205-1256`），从不引导 `fw_payload`——那个镜像的唯一消费者是上面一并拒绝的 `bebop-p2e` 车道（`api/steps/bebop/p2e/03_runworkload_event.step.py:35-45` 按 `.hex` 名解析镜像）。逐字事实源 = `packages/verify-runner/src/tools/bbdev-common.ts` 的 `BBDEV_COMMANDS`。
   （初探口径为「白名单 7 组、含 uvm/yosys/dc 开放、`ip-replace` 不开放」，两处均已更正：上游 `ip-replace` 命令在该 pin 已是 `ip`，且 `uvm`/`yosys`/`dc` 从未进入代码侧白名单；`config install` 因上游 `check.yaml:123` 在 compiler build 之前跑而纳入。）
5. **PASS** → `gh pr review` 通过并贴证据；**FAIL** → 把结构化失败报告（失败命令、日志 tail、疑似归因、nextest JUnit 解析）评论回 PR。
6. coding 节点下一轮消费该报告，修复后再 push，循环。

### 7.2 与 buckyball 现有 CI 的关系

现有 `.github/workflows/check.yaml`（原名 test.yml，上游 1ce941be 更名）已是全链：config install → compiler build → workload clean/build → bebop-bemu elf/pk batch → bebop-verilator → rushB → JUnit 报告（`check.yaml:117-207`，见 §4.6）。**不重造**：CI agent 是它的"智能前置"——负责按 diff 裁剪测试范围和解读结果；最小实现可先通过 `workflow_dispatch` 复用现有 workflow 的子集。

### 7.3 headless 调用前提（调研已完成）

**调研已完成（2026-08-29，`docs/dsh-headless-ci-research.md`）**：dsh 支持 headless——`dsh --profile headless "<task>"` 单次任务、最终回答上 stdout、`completed` 退出 0 否则 1；插件经 `dsh plugin --profile headless add <bundle>` 加载（现形态 `tools/scripts/install-all.sh` 固定注册进 `web` profile、自动使用 `thirdparty/deepseek-harness` 子模块，不再接受 profile 参数；headless 侧按《调研文档》§7.1 手动分步）；workflow 引擎无外部触发 API，CI 编排靠任务 prompt 驱动模型；官方仓库自身 CI 已有 headless 验收先例。verify-runner 实现 prompt 已就绪，见 §11。

---

## 8. 深入探索派发指南（状态更新）

- ~~Agent B：Chip designer 深挖~~ —— **已完成**，结论并入 §4/§9。
- ~~Agent A：Ball designer 深挖~~ —— **已完成**（本线直接阅读实物文件完成，未动用 subagent），结论见 §14，派发 prompt 已就绪（§15）。
- **Agent C（视情况）：Core 模板**——必读：`examples/cores/{README.md,toy/configs/default.toml,toy/configs/balldomains/default.toml}`。必答：`configs/default.toml` 五域聚合 schema（balldomain/memdomain/frontend/gpdomain/core）、新增 core 最小步骤。

---

## 9. 上游缺陷与外部约束（插件不可修）

本节只留**插件侧改不掉、调用方必须承担**的上游缺陷与外部事实，正面陈述。原「已知坑」里
已修复/已过时的条目已删除（当时的审计台账已随审计关闭归档删除），可正面规范化
的调用约定已移入 §2.6。

1. **goban 是两级同名实体**：`examples/chips/goban/` 是众核 chip（默认 1 tile × 4 core，
   `configs/designs/` 下 12 个拓扑变体 + 默认 `goban.toml`），`examples/cores/goban/` 是 core；
   两者同名不同物，引用必须带 `chips/` 或 `cores/` 层级前缀。单核骨架参照
   `examples/chips/toy`／`examples/chips/pebble`。
2. **`sharedMem` 生效面矩阵**：proto 声明六键
   （`$BB/bbdev/api/steps/config/scripts/proto/chip.proto:189-196`），RTL 侧 loader 只取
   `enable`/`entries`/`inputChannels`/`defaultGroupCount` 四键
   （`$BB/arch/src/main/scala/framework/system/configloader/ChipLoader.scala:168-171`）；
   `virtualBankCount` 只进 proto/bemu 路径（bemu 消费
   `$BB/bebop/src/nodes/bemu/src/emu/chip_config.rs:33-36,133-138,153-167`），不改变 RTL。
   `memCycles` 两侧都不消费——bemu 全仓零命中；RTL 侧读的是 `[privateDCache] memCycles`
   （`ChipLoader.scala:93`），与 sharedMem 下的同名键无关。
3. **`bbdev uvm --verilog` 在该 pin 无路由**：`WORKFLOW_COMMANDS` 仍声明 `uvm verilog` op，
   但 `api/steps/uvm/` 下只有 `01_build`/`02_run` 两组 step（无 verilog 事件），mill 目标
   `sims.verify.BallTopMain` 在 arch 全仓零定义——初探记作的引用点
   `api/steps/uvm/00_ball_verilog_event.step.py:61` 已不在树里。ball RTL 出 verilog 走
   `bbdev bebop-verilator --verilog '--chip <c>'`。这不等于 `uvm` 整族是死路：`uvm --run`
   恰是上游 pebble 的现役门禁（`regression.yml:141` 选取、`:181` 执行），只是需 VCS/urg
   license，有意不进 verify-runner 的验证面。
4. **`check.yaml` 的 JUnit 探测 glob 与实测产物落点形状不合，其 junit 发布步实际 `found=false`**：
   上游 `check.yaml:181` 用 chip-scoped 的 glob
   `${BB_ROOT}/bebop/target/${{ matrix.chip }}/nextest/junit-bbdev-*.xml` 找产物，随后两步
   （`:189` `Publish bebop test report`、`:198` `Upload bebop JUnit artifacts`）都以
   `steps.junit.outputs.found == 'true'` 为条件。而 nextest 在两条 lane 上的实际落点都**不带
   chip 段**：bemu lane 落
   `examples/chips/<chip>/configs/generated/bemu/target/nextest/<design>/target/nextest/junit-bbdev-bemu.xml`
   （构建目录在 generated 树里），verilator lane 落
   `bebop/target/nextest/<design>/target/nextest/junit-bbdev-verilator.xml`。
   于是那个 glob 命中 0 个文件 → `found=false` → JUnit 报告与 artifact 两步**都不会发布**。
   落点形态的直接证人是我们自己的 reader 探测（fork 演练 phase6 的 8 个 run 里，每条 batch
   轮探到的产物都是上列两形，无一条带 chip 段）；上游自己 `check.yaml` 的运行日志本轮未取，
   但 glob 与落点的形状差是结构性不匹配，不依赖那一侧的日志成立。
   影响面是上游自己的 CI 可见性（checks 页面上没有 nextest 明细），不改判定结果，故
   **插件侧不可修**——我们没有替上游发布测试报告的通道。本插件家族的绕行 = 不照抄上游 glob，
   `buckyball_bbdev_junit_read` 按**实测三形态**同时探三处（generated 树 / `bebop/target/nextest`
   / `bebop/target/<chip>/nextest`）并按 mtime 与本轮对时；契约文字见
   `docs/verify-runner-staged-verification.md` 的「JUnit 产物落点（实测三形态）」段。上游若把
   `:181` 的 glob 改成与实落点一致，reader 的第三个形态即刻成为唯一形态，届时应收回另外
   两处探测、不留无对象的分支。

---

## 10. 实现派发 Prompt：chip-designer dsh 插件（路线 b·瘦身版：无执行工具）

> **本节是已执行完毕的派发 prompt 存档（2026-09 随 packages/ 迁移后仅保留作历史记录）**：文中路径为当时的顶层布局（各插件现已迁入 `packages/`），不要按现状照抄其中路径。

以下 prompt 可直接派发给实现 agent（自包含，无需本会话上下文）：

```markdown
# 任务：在 dsh-plugin 仓库新建 chip-designer cordis 插件（瘦身版：只读工具 + playbook + gh 交付）

在 /home/ROXY/code/bb_work/dsh-plugin 下新建 `chip-designer/` 目录，实现 cordis 插件
`@dangosys/dsh-chip-designer`（插件 id `tool-chip-designer`），为 dsh harness 的 agent 提供
「buckyball 新 chip 设计」工作流。**工程约定照抄同仓库 `workload-integration/`**
（先通读其 `src/index.ts`、`src/prompt.ts`、`src/tools/*.ts`、`package.json`、
`cordis.patch.yml`、`tsdown.config.ts`、`scripts/build.sh`）。

领域事实已全部探明，记录在 /home/ROXY/code/bb_work/dsh-plugin/docs/buckyball-design-exploration.md
（下称《探索文档》，实现前必读：§2 工具链（含 §2.5 工具链分层盘点）、§4 chip 深挖、§6 路线 b 决策、
§7 CI agent 验证架构、§9 上游缺陷与外部约束）。本插件**不实现任何 bbdev 执行工具**：验证仿真由 CI 触发的
verify-runner 插件会话完成（《探索文档》§7），本插件的交付终点是 `gh pr create`。各 bbdev 命令的
详细参数文档见 $BB/docs/zh/设计文档/主线架构/0.0.1/工具链/*.md，写 PR 证据清单的测试子集时引用它。
不要重新探索 buckyball 仓库。buckyball 仓库路径由 config `repoPath` 给出
（典型值 /home/ROXY/code/bb_work/buckyball，下称 $BB）。

## 插件形态（路线 b·瘦身版，已定）

= 一段 systemPrompt playbook + 只读 grounding/audit 工具 + `gh` 交付。**无执行工具**——
上下文隔离是架构核心动机：coding agent 不轮询仿真、不回读长日志（《探索文档》§6/§7）。

## 交付物清单

1. `chip-designer/package.json`：name `@dangosys/dsh-chip-designer`，`main: lib/index.mjs`，
   scripts `build: tsdown`，`"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`，
   peerDeps `@deepseek-ai/*: *`——逐字段照抄 workload-integration/package.json 再改名。
2. `chip-designer/cordis.patch.yml`：`- insert: [{ id: tool-chip-designer, name: '@dangosys/dsh-chip-designer' }]`。
3. `tsconfig.json` / `tsdown.config.ts`：照抄（不用 undici 则去掉 noExternal/alias）。
4. `src/index.ts`：命名导出 `name = 'tool-chip-designer'`、`inject = ['tools', 'systemPrompt']`、
   schemastery `Config = z.object({ repoPath: z.string() })`、`apply(ctx, config)` 中
   `ctx.systemPrompt.section({ name: 'buckyball:chip-designer', order: 61, text: playbookText(config.repoPath) })`
   （workload 已占 60）+ 注册下述全部工具。
5. `src/prompt.ts`：`playbookText(repoPath)` 中文 playbook，按下述「Playbook 内容规格」。
6. `src/tools/`：每工具一文件，`defineTool`（from `@deepseek-ai/dsh-tools`）：
   - `chip-index.ts` / `core-ball-index.ts` / `chip-audit.ts`（只读，`node:fs/promises`，
     路径限制在 repoPath 内，参照 workload-integration `tools/workload-audit.ts:25-29` 的
     `resolveWithin` 写法）
7. `scripts/build.sh`（可选）：照抄 workload-integration 的安装钩子。
8. `README.md` + `README.zh.md`。

## 只读工具规格

1. `buckyball_chip_index({ })`：扫 `repoPath/examples/chips/*/configs/chip.toml`，对每个 chip 输出
   设计入口（`[designs] include`）、`[sims]` 类名、拓扑 TOML 路径、tile 数与 core 列表
   （解析 configs/designs/<topo>.toml 的 [[tiles]]/include 与 tile 文件里的 [[cores]]/coreTemplate，
   include 相对包含文件解析）。原文还要求输出 `compilerCore` 与 `bemu` 路径（并查存在性）——
   这两个字段随 `[chip]`/`[runtime]` 两块从上游消失（§4.1 历史注），现无实可读。
2. `buckyball_core_ball_index({ })`：扫 `repoPath/examples/cores/*/configs/balldomains/*.toml`，
   输出各 balldomain 注册表的 ball 注册行（ballId/ballName/ballClass/funct7/mnemonic/inBW/outBW）。
   供 core 选型与 funct7 冲突预检。原文的「`cores/*/manifest.toml` + 每 core 的 kind/compiler 键」
   已失效——上游 `examples/cores/<core>/` 现只有 `configs/` 与 `compiler/` 两块，无 `manifest.toml`
   （§5 2026-09-01 实测；`chip-designer/src/tools/core-ball-index.ts` 亦已按实物只读注册表）。
3. `buckyball_chip_audit({ chip })`（strict 参数 2026-09-05 已删——全部 core 均有
   compiler 包，两档输出实测恒等；§13 裁决 1 随之废止）：只读终检，逐项
   pass/fail + 原因，总结
   `result: ACCEPT | REQUIRES FIX`。检查项（依据《探索文档》§4/§9）：
   a. `examples/chips/<chip>/chip.toml` 存在，`[chip].name == <chip>`；
   b. `compilerCore` 指向的 `examples/cores/<core>/` 存在，其 manifest.toml 有 compiler 键
   且对应目录含 CMakeLists.txt；
   c. `[runtime].bemu` 指向的 Cargo.toml 存在；
   d. `configs/`：topology 指向的顶层 TOML 存在，`nTiles == tiles 条目数`，每个 include
   的 tile 文件存在，tile 内 [[cores]]/coreTemplate 的 include 指向存在的 core.toml；
   e. `arch/src/main/scala/CustomConfigs.scala` 存在且含 `WithBuckyballTiles` 且其中 TOML
   路径与 topology 一致；
   f. `sims/verilator/TargetConfigs.scala` 定义 `Buckyball<Chip>VerilatorConfig`、
   `sims/p2e/TargetConfigs.scala` 定义 `P2E<Chip>Config`，且两类名在全部
   examples/chips/*/arch 下全局唯一；
   g. `workloads/CMakeLists.txt` 存在且定义 `chip-workloads-build` target；
   h. `regression/batch/{bemu,verilator,p2e}/workloads-{elf,pk}.toml` 存在、
   `[workloads].tests` 非空、stem 符合 `{chip}-{ctest_target}-ctest-{stem}[-baremetal|-linux]`
   实物命名（`bb-tests/workloads/src/CTest/CMakeLists.txt:140`；旧 `{chip}_*-{linux,singlecore-baremetal,
   multicore-baremetal}` 形已随 1ce941be 失效，见 §2.4）；
   i. 多核（chip.toml 含 bemuTile）时追加：`emu/Cargo.toml` 与 `emu/src/main.rs` 存在。

   **【a–i 为 2026-08-29 派发原文，检查面已随上游 schema 重构换代】**a/b/c/d/i 五条依赖的
   `[chip].name` / `compilerCore` / `[runtime].bemu` / `manifest.toml` / `bemuTile` 字段与
   `cores/*/manifest.toml` 文件均已从上游消失（§4.1 历史注、§5）。现行 `chip-audit.ts` 的结构项
   = `chip-toml` / `design-chain` / `sims` / `core-configs` / `core-compiler` /
   `custom-configs-scala` / `ball-mlirtest-coverage`（带 `models` 时另加
   `model-layout-entry` / `model-archs-layout` / `model-build-target` 三项绑定检查）——
   见 `chip-designer/README.md:23`。h 条的 `CMakeLists.txt:140` 行号现锚 `:141`（§2.4）。

## Playbook 内容规格（src/prompt.ts）

中文分阶段 playbook。角色边界照 buckyball 原生 skill
（$BB/.agents/skills/chip-designer/SKILL.md（原文写 `.claude/skills/`，上游 84a2fd85 起已迁）：chip lead 只做方案/契约/骨架/派发/验收，
不写 core/ball 实现，不改 $BB/arch/src/main/scala/framework/）。阶段定义：

- 阶段 0 适配性论证：默认单核。先用 `buckyball_chip_index` 列举现有 chip 说明为何不满足；
  单核充分性证据链 = workload 需求 vs PMCTRACE/perfetto/PPA（《探索文档》§4.7）。
  **若证据表明单核不足且超出能力范围，直接宣布构建失败并给出证据**，不得硬上。
- 阶段 1 拓扑与命名：优先单 tile；core 选型（用 `buckyball_core_ball_index` 查各 core
  已注册 ball 及 funct7 占用）；多核时副本数按 stage 延迟比例。
- 阶段 2 图切分（仅多 stage/多核）：用 buddy-mlir 的 import_model.py + 每模型
  partition_strategy.py + verify_layer_partition.py 产 partition_manifest.json
  （$BB/compiler/thirdparty/buddy-mlir/，文档 docs/LayerPartitioning.md）；每 slice 写
  contract.toml（模板见《探索文档》§4 引用的 chip-designer SKILL.md:73-97（pin df200963 的 `## Contract template` 段）；仓库无现成
  实例，本 playbook 即其约定来源）；shape mismatch = error，禁止静默 resize。
- 阶段 3 骨架：按《探索文档》§4.5 的 9 项文件清单创建 `examples/chips/<chip>/`（单核）；
  多核追加清单同节。每个文件注明抄自 toy 还是 poly。
- 阶段 4 派发 ball designer：每 core 类型一份 brief（mission/锁定契约/DoD/non-goals），
  指向 contract.toml。
- 阶段 5 集成、交付与验证循环：先 `buckyball_chip_audit` 静态验收（ACCEPT 才可交付）；
  **本插件不执行任何构建/仿真**——交付 = 总结 + `gh pr create`，**PR 描述必须含"证据清单"**
  （改了哪些 ball/workload、预期应跑哪些测试，从《探索文档》§4.6 命令序列中按改动选取子集，
  顺序语义：slice 单测 → sharedMem 两两 → E2E）。验证由 CI 触发的 verify-runner 会话完成
  （《探索文档》§7）。**证据清单契约（2026-08-30 更新）**：首字段固定 `stage: chip`，随后
  `phase: skeleton|slices|integrate`、`round:`（验证轮次计数）与显式 `chip: <chip>` 行，再列
  改动清单与预期测试；先更 PR body 再 push 新 commit。契约全文：
  `docs/verify-runner-staged-verification.md` §2.1/§2.2 + `docs/phased-delivery.md`。
- 章节「如何读验证报告」：验证结果以 PR 评论回流。PASS = `gh pr review` 通过 + 证据，任务
  收尾；FAIL = 结构化失败报告（失败命令、日志 tail、疑似归因、nextest JUnit 解析），下一轮
  按报告定位修复 → push 更新 PR → 等待下一轮验证，循环。playbook 需给出归因决策树入口
  （bemu 过/RTL 挂 → RTL 问题；bemu 挂 → 先修语义，见《探索文档》§3 Phase 6）。

## 工程纪律

- TOML 解析：优先复用 workload-integration 现有依赖；若无，Node 手写最小解析（本场景
  TOML 结构简单），**不新增运行时依赖**；确需在报告中说明。
- 不改 `workload-integration/`、`dsh-task-dag/`、`hello/` 及仓库根任何已有文件；
  新插件只新增 `chip-designer/` 一个目录。`scripts/install-all.sh` 会自动收编。
- 全部代码/注释英文（与现有插件一致），playbook 与 README.zh.md 中文。
- 构建验证：`cd chip-designer && pnpm install && pnpm build` 通过，产出 `lib/`。
- 功能自验（不得对 buckyball 仓库产生副作用）：
  a. `buckyball_chip_index`（repoPath=$BB）至少列出 toy/pebble/poly/goban/multi-rocket；
  b. `buckyball_chip_audit({chip:"toy"})` 输出 ACCEPT（若 toy 实测有缺项，以实测为准并在
  报告中说明）；`buckyball_chip_audit({chip:"does-not-exist"})` 输出 REQUIRES FIX。
- 交付报告：文件清单、build 结果、两条自验输出摘要、遇到的与《探索文档》不符之处。

## Non-goals

不做：任何 bbdev 执行工具（submit/status/cancel 归 **verify-runner 插件**，连同验证
playbook 与 PR 回贴逻辑**单独派发**，实现 prompt 见《探索文档》§11）；kernel/firesim/bebop-p2e/ip 命令开放；MCP client 桥；
多 agent 编排（dsh-task-dag 只是可视化，勿动）；ball designer 插件（另行派发，同为瘦身
形态）；core designer；修改 buckyball 仓库任何文件。
```

---

## 11. 实现派发 Prompt：verify-runner dsh 插件（CI 验证 agent）

> **本节是已执行完毕的派发 prompt 存档（2026-09 随 packages/ 迁移后仅保留作历史记录）**：文中路径为当时的顶层布局（各插件现已迁入 `packages/`），不要按现状照抄其中路径。

以下 prompt 可直接派发给实现 agent（自包含，无需本会话上下文）。headless 调用方式以
`docs/dsh-headless-ci-research.md`（2026-08-29，下称《调研文档》）证实的为准。

````markdown
# 任务：在 dsh-plugin 仓库新建 verify-runner cordis 插件（CI 验证 agent：bbdev 三件套 + 验证 playbook + PR 回贴）

在 /home/ROXY/code/bb_work/dsh-plugin 下新建 `verify-runner/` 目录，实现 cordis 插件
`@dangosys/dsh-verify-runner`（插件 id `tool-verify-runner`），为 CI 里 headless 拉起的
dsh 会话提供「buckyball PR 验证」工作流（架构见《探索文档》§7）。**工程约定照抄同仓库
`workload-integration/`**（先通读其 `src/index.ts`、`src/prompt.ts`、`src/tools/*.ts`、
`package.json`、`cordis.patch.yml`、`tsdown.config.ts`、`scripts/build.sh`）。

领域事实已全部探明，记录在 /home/ROXY/code/bb_work/dsh-plugin/docs/buckyball-design-exploration.md
（下称《探索文档》，实现前必读：§2 工具链（含 §2.2 bbdev CLI 行为）、§6 路线 b 决策、
§7 CI agent 验证架构、§9 上游缺陷与外部约束）。headless 契约以
/home/ROXY/code/bb_work/dsh-plugin/docs/dsh-headless-ci-research.md（下称《调研文档》）为准。
各 bbdev 命令的详细参数文档见 $BB/docs/zh/设计文档/主线架构/0.0.1/工具链/*.md。
不要重新探索 buckyball 仓库。buckyball 仓库路径由 config `repoPath` 给出（本地典型值
/home/ROXY/code/bb_work/buckyball；CI 里为 workflow 的 workspace，下称 $BB）。

## 插件形态（路线 b，已定）

= 一段 systemPrompt playbook + **bbdev 执行工具三件套**。执行工具是 $BB/bbdev/bbdev 官方
CLI 的薄封装：不允许出现任何裸 verilator/mill/cmake 调用。本插件只在 CI 触发的独立 dsh
会话里加载（《探索文档》§7），与 coding 侧插件（chip-designer 等，无执行工具）互斥。

## 交付物清单

1. `verify-runner/package.json`：name `@dangosys/dsh-verify-runner`，`main: lib/index.mjs`，
   scripts `build: tsdown`，`"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`，
   peerDeps `@deepseek-ai/*: *`——逐字段照抄 workload-integration/package.json 再改名。
2. `verify-runner/cordis.patch.yml`：`- insert: [{ id: tool-verify-runner, name: '@dangosys/dsh-verify-runner' }]`。
3. `tsconfig.json` / `tsdown.config.ts`：照抄（不用 undici 则去掉 noExternal/alias）。
4. `src/index.ts`：命名导出 `name = 'tool-verify-runner'`、`inject = ['tools', 'systemPrompt']`、
   schemastery `Config = z.object({ repoPath: z.string(), taskDir: z.string().optional(),
bbdevRunner: z.string().optional() })`（`bbdevRunner` 仅供自验注入 stub，默认自动探测）、
   `apply(ctx, config)` 中
   `ctx.systemPrompt.section({ name: 'buckyball:verify-runner', order: 62, text: playbookText(config.repoPath) })`
   （workload 占 60、chip-designer 占 61）+ 注册下述全部工具。
5. `src/prompt.ts`：`playbookText(repoPath)` 中文 playbook，按下述「Playbook 内容规格」。
6. `src/tools/`：`bbdev-common.ts`（共享实现）+ `bbdev-submit.ts` / `bbdev-status.ts` /
   `bbdev-cancel.ts`，`defineTool`（from `@deepseek-ai/dsh-tools`）。
7. `scripts/build.sh`（可选）：照抄 workload-integration 的安装钩子（把 `repoPath` 写进
   `$DSH_HOME/profiles/$DSH_PROFILE/cordis.patch.yml`）。
8. `README.md` + `README.zh.md`。
9. **buckyball 仓库侧交付物**：`.github/workflows/bb-verify.yml` 草案（见「headless 契约」），
   写入交付报告，由人工提交到 buckyball 仓库（本任务不直接改 buckyball 仓库）。

## 执行工具规格（bbdev 薄封装，核心）

共享实现（`src/tools/bbdev-common.ts`）：

- **命令解析**：`spawn(bbdev 可执行文件, [command, '--'+operation, argsString])`，
  `shell: false`、`detached: true`、`cwd: repoPath`。argsString 作为一个 argv 元素整体传
  （bbdev 内部 shlex 解析；拆开传会报错，见《探索文档》§2.6/§2.2）。**禁止字符串拼接进 shell**。
- **bbdev 定位**（三级解析，末端抛错）：Config `bbdevRunner`（自验用）→ PATH 上 `bbdev` →
  PATH 上 `nix`，包装为 `nix develop -c bbdev ...`（cwd=repoPath，flake shellHook 强制）；
  三级均不可达即抛可操作错误——在 buckyball 仓库 `nix develop` 或配置 `bbdevRunner`。
- **白名单**：内嵌 `WORKFLOW_COMMANDS` 表的子集（从 $BB/bbdev/bbdev:31-112 @bbdev `90560b4` 取）：
  compiler{build}、workload{clean,build,tohex}、bebop-bemu{sim,analysis,batch}、
  bebop-verilator{clean,verilog,build,sim,run,batch}、uvm{build,run}、yosys{run,verilog,synth}、
  dc{verilog,area,power}。白名单外一律拒绝。kernel/firesim/bebop-p2e/ip 本期不开放。
  **【本条为 2026-08-29 派发原文，现行落地口径不同】**：实做白名单 = **6 命令 15 op**——
  `config{install}`、`compiler{build}`、`workload{clean,build,tohex}`、`kernel{build}`、
  `bebop-bemu{sim,analysis,batch}`、`bebop-verilator{clean,verilog,build,sim,run,batch}`；
  `uvm`/`yosys`/`dc` 三条从未开放（`uvm --run` 需 VCS/urg license，见 §9.3），`config install`
  因上游 `check.yaml:123` 在 compiler build 之前跑而纳入；`kernel` 于 2026-09-07（`bbb4c64`，
  接缝收口 `863e1a5`）开放 `build` 这一条 op（为什么只开这一条 op、谁消费它的产物，见 §7.1
  第 4 条，此处不重述；上面那句「kernel 本期不开放」自此过期）。逐字事实源
  `verify-runner/src/tools/bbdev-common.ts` 的 `BBDEV_COMMANDS`；改判记录见 `verify-runner/DELIVERY.md`。
- **任务登记**：taskDir（默认 `node:os` tmpdir 下 `dsh-verify-runner/`）每任务一个
  `<taskId>.log`（stdout+stderr 重定向）+ `<taskId>.json`（command/op/args/pid/启动时间/
  退出码）。进程退出时写退出码（0=success，非 0=failed；bbdev script 模式退出码即任务
  终态，《探索文档》§2.2）。

工具：

1. `buckyball_bbdev_submit({ command, operation, args })`：校验白名单 → spawn → 立即返回
   `{ taskId, logPath, pid }`。
2. `buckyball_bbdev_status({ taskId, tailLines? = 50 })`：返回
   `{ state: 'running'|'success'|'failed'|'cancelled'|'unknown', exitCode?, logTail, logPath }`。
   `cancelled` = 被取消的任务（进程组信号终止，exitCode 记 128+signum）——2026-08-29 追认。
   只有 `success` 允许进入下一阶段（与 buckyball MCP 的 trace_id 协议语义一致）。
3. `buckyball_bbdev_cancel({ taskId })`：`process.kill(-pid, 'SIGTERM')`（杀整个进程组，
   bbdev 的 finally 会自行清理 iii server）；若干秒未退出再 SIGKILL。

## Playbook 内容规格（src/prompt.ts）

中文 playbook。角色：CI 里 headless 会话的验证 agent。输入是 CI 经任务 prompt 传入的
**PR 上下文**（PR 号、diff 摘要、PR 描述里的"证据清单"：改了哪些 ball/workload、预期应跑
哪些测试）。要点：

- **测试选择**：按 diff/证据清单选测试子集；**最小实现先固定跑
  `bbdev bebop-bemu --batch '--chip <chip> --test elf-tests --clean-before'`**（chip 从证据
  清单取，缺省 toy），按 diff 裁剪子集列为后续增强（《探索文档》§12 路线图 ④）。
  **此最小实现已被路线图④ 取代（2026-08-30 落地）**：现为 stage×layer 命令映射，规格
  `docs/verify-runner-staged-verification.md`、交付 `verify-runner/DELIVERY.md` §11、
  实现 `verify-runner/src/prompt.ts`，本条仅存档。
- **执行纪律**：只经 `buckyball_bbdev_submit`/`status`/`cancel` 三件套触达 bbdev；submit
  后用 status 轮询（建议间隔 30s+），**success 才进下一步**；failed 时读 logTail 与
  $BB/log/ 下仿真日志。全程不改仓库文件。
- **结果解读**：读日志尾部 + nextest JUnit 结果（JUnit 收集方式参照
  $BB/.github/workflows/check.yaml 的报告步骤 `:175-207`——`Detect bebop JUnit files` /
  `Publish bebop test report` / `Upload bebop JUnit artifacts`；原引用名 test.yml，上游
  1ce941be 更名）；bemu 过/RTL 挂 → RTL 问题，bemu 挂 →
  语义问题（《探索文档》§3 Phase 6）。
- **回贴**：PASS → `gh pr review <PR号> --approve` + 评论贴证据（跑了哪些命令、退出码、
  关键输出摘要）；FAIL → `gh pr comment` 结构化失败报告：**失败命令、日志 tail、疑似
  归因、nextest JUnit 解析**，供 coding 节点下一轮消费修复（《探索文档》§7.1）。
- **终止**：最终回答必须是结构化验证结论，**首行为 `VERDICT: PASS` 或 `VERDICT: FAIL`**
  （2026-08-29 追认的首行约定），随后摘要（执行的命令与退出码、失败项与疑似归因、回贴结果、
  遗留风险）——headless 模式 stdout 只打最终回答、`completed` 退出 0 即 job 成败信号（即
  退出码不表达 PASS/FAIL，《调研文档》§1.1/§4）。

## headless 契约（CI 侧调用方式，以《调研文档》为准）

- 安装：`scripts/install-all.sh headless`（脚本已接受 profile 参数，《调研文档》§5）。
- 认证：环境变量 `DEEPSEEK_API_KEY`（CI secrets 注入）；`gh` 回贴用 `GH_TOKEN`。
- 隔离：每个 job 设独立 `DSH_HOME`（如 `$RUNNER_TEMP/dsh-home`），避免 profile/会话串扰。
- 调用：`dsh --profile headless "$(cat task-prompt.md)"`——单次任务、最终回答上 stdout、
  `completed` 退出 0 否则 1（《调研文档》§1.1）。workflow 引擎无外部触发 API，CI 编排靠
  任务 prompt 驱动模型（《调研文档》§3），不要在插件里自研编排。

buckyball 仓库侧 `.github/workflows/bb-verify.yml` 草案（交付物，人工提交）：

```yaml
name: bb-verify
on:
  workflow_dispatch:            # 最小实现先手动触发（《探索文档》§12 路线图 ②）
    inputs:
      pr_number: { required: true, type: number }
  pull_request:                 # 路线图 ③ 启用；启用前可整段注释
    types: [opened, synchronize]

jobs:
  verify:
    runs-on: cpu-server         # self-hosted，nix 环境与 bbdev 都在这台机器上
    steps:
      - uses: actions/checkout@v4
      - name: Resolve PR context
        env: { GH_TOKEN: ${{ secrets.GITHUB_TOKEN }} }
        run: |
          PR=${{ inputs.pr_number || github.event.pull_request.number }}
          gh pr view "$PR" --json title,body,files > pr-context.json
          { echo "验证 PR #$PR。PR 上下文（含描述中的证据清单）如下："; \
            cat pr-context.json; } > task-prompt.md
      - name: Install dsh plugins (headless profile)
        run: |
          git clone <dsh-plugin 仓库地址> dsh-plugin
          cd dsh-plugin && pnpm install && ./scripts/install-all.sh headless
      - name: Run verify-runner
        env:
          DEEPSEEK_API_KEY: ${{ secrets.DEEPSEEK_API_KEY }}
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          DSH_HOME: ${{ runner.temp }}/dsh-home
        run: cd dsh-plugin && pnpm dsh --profile headless "$(cat ../task-prompt.md)"
      - name: Archive session logs
        if: always()
        uses: actions/upload-artifact@v4
        with: { name: dsh-sessions, path: ${{ runner.temp }}/dsh-home/sessions }
```

（nix 环境：cpu-server 上 bbdev 已在 PATH，或经插件 `nix develop -c` 回退，见执行工具
规格；YAML 细节以落地时实测为准。）

## 工程纪律

- **不新增运行时依赖**；确需在报告中说明。
- 不改 `workload-integration/`、`dsh-task-dag/`、`hello/`、`chip-designer/` 及仓库根任何
  已有文件；新插件只新增 `verify-runner/` 一个目录。`scripts/install-all.sh` 会自动收编。
- 全部代码/注释英文（与现有插件一致），playbook 与 README.zh.md 中文。
- 构建验证：`cd verify-runner && pnpm install && pnpm build` 通过，产出 `lib/`。
- 功能自验：**已于 2026-09-03 废止**——原要求的三件套 stub 自验（`bbdevRunner` 指向 5 行
  stub 脚本验 submit→status 状态机、log 落盘、cancel 生效、白名单拒绝）与 playbook dry-run
  走查，连同各线 selftest 套件在 994a78f（`chore: drop the selftest suites`，用户裁决「验证
  流程过度防御」）整体删除。**现行验收 = `pnpm build` 绿 + 自然 E2E 暴露**（真实 CI 轮次里
  暴露问题即返工），不再要求脚本级自验产物；对 buckyball 仓库零副作用的约束照旧。
- 交付报告：文件清单、build 结果、`bb-verify.yml` 草案全文、遇到的与
  《探索文档》/《调研文档》不符之处（原「两条自验输出摘要」一项随 994a78f 一并作废）。

## Non-goals

不做：按 diff 智能裁剪测试子集（本期固定 `bebop-bemu --batch`，《探索文档》§12 路线图 ④）；
coding 侧只读工具与 chip/ball designer 插件（另行派发）；workflow 引擎编排与多 agent
（《调研文档》§3，勿动 dsh-task-dag）；kernel/firesim/bebop-p2e/ip 命令开放；
MCP client 桥；修改 buckyball 仓库任何源码（仅交付 `bb-verify.yml` 草案，人工提交）。
````

---

## 12. 后续路线图（建议）

1. 派发 §10 prompt → chip-designer 插件落地（**瘦身版**：playbook + 只读工具 + `gh` 交付，无执行工具）。
2. ~~dsh headless 调研~~ **已完成**（`docs/dsh-headless-ci-research.md`，§7.3）；~~verify-runner 实现 prompt 已就绪（§11），待派发~~ **已落地并跑通**（2026-08-29 插件交付；2026-08-30 Phase 0 冒烟（zen go qwen3.8-flash tool_call 验证）与 Phase 1 headless dry-run（stub 走 FAIL 路径）通过；`workflow_dispatch` 手动触发 E2E 已跑绿）。
3. ~~PR 事件自动触发 + 验证结果回贴 PR 评论（PASS 走 `gh pr review` / FAIL 贴结构化失败报告）~~ **已完成**（2026-08-30 方案 B fork 上启用 `pull_request` 触发，commit `1dc5226`；PASS=PR review / FAIL=PR comment 的实物报告格式已定稿进 §15）。
4. ~~按 diff 裁剪测试范围 + 失败归因 playbook（消费 PR 证据清单与 JUnit 报告）~~ **已完成（2026-08-30，路线图④：分阶段验证 + 分层门禁，规格见 `docs/verify-runner-staged-verification.md`）**：playbook 增加「阶段识别」两级（证据清单 `stage: workload|ball|chip` 首字段 + diff 路径推断仅作清单缺失时的判定输入并交叉校验；冲突标注后按最宽一级 chip>ball>workload 执行）与 stage × layer 命令映射（merge 门禁层=bemu 快链；complete 手动层=+pk-tests/verilator）；`bb-verify.yml` 加 `layer` 输入（pull_request 固定 merge），fork 已同步（commit 6834786）。stub dry-run 矩阵 4 例（声明/缺清单/冲突/complete）序列断言通过；PR #1 merge 层 dispatch 重跑 job success（run 33295802315，VERDICT: PASS，评论注明 layer，pebble 82/82 + toy 15/15）。遗留依赖：证据清单 `stage:` 首字段需各 coding 插件工作线自行加进 PR 模板；complete 层真实跑待首个自然 ball/chip PR。
5. ball-designer 插件（瘦身形态）：~~派发 Agent A 深挖~~ **已完成（§14），实现 prompt 已就绪（§15），待派发**。core designer 裁决：**不单列**（理由见 §14.8），新 core 创建由 chip-designer 骨架阶段打 stub + ball-designer 负责三处 core 集成点。

另：Agent C（§8）core 模板，以及多 agent 编排调研（deepseek-harness 框架的 subagent/workflow-run 机制，不在 dsh-plugin 仓库内）维持原判，视需要推进。

**放行结论（green light，2026-08-30）**：CI 验证闭环已真实跑通（PR #1 @ mctang985211-coder/buckyball，job success + `VERDICT: PASS`，toy elf-tests 15/15、pebble elf-tests 82/82），ball/core designer 插件可放行派发。E2E 细节证据：报告实物在 `/home/ROXY/code/bb_work/rollout-evidence/phase3/`（当时的流程文档 ci-verify-rollout.md 已随执行完毕归档删除）。

## 13. chip-designer 插件执行后决策记录（2026-08-29）

最终架构（与 §10/§11 一致，已核实代码）：**chip-designer = 瘦身版**（playbook + 3 只读工具，
交付端点 `gh pr create`）；**verify-runner = 执行侧**（bbdev 三件套 + 验证 playbook + PR 回贴）。
编码 agent 的 context 不接触构建/仿真噪声，验证在独立 CI 会话完成——这是有意的 context 隔离设计。

对实现反馈的两个决策点裁决：

1. **multi-rocket audit FAIL：不改上游，改 audit 分级**。rocket core 本无 compiler 包，补
   `compiler` 键会触发 `chip.py:84-89` 的 CMakeLists 存在性校验的另一种失败，且 $BB 只读。
   裁决：`buckyball_chip_audit` 加 `strict` 参数（默认 true）；strict=false 时
   「core manifest 无 compiler 键」降级 WARN 不阻断 ACCEPT。**此裁决适用于后续所有带
   audit 的插件。**（已落地：`packages/chip-designer/src/tools/chip-audit.ts`，WARN 项带
   `level:'warn'`、不阻断 verdict。**2026-09-05 废止 strict**：前提已假——全部 core
   均有 compiler 包，strict 两档输出实测恒等，参数已删，WARN 机制保留。）
2. **playbook 不拆分**。单一 ~8.5k 字符 playbook 预算可接受；按 archetype 拆分要求 agent
   无上下文先选型，负优化。预算真出问题再拆。（playbook 保持单一，仅阶段 5 补了 strict 用法。）
3. bbdev 三件套归属：随瘦身拆分移至 verify-runner（`packages/verify-runner/src/tools/bbdev-*.ts`），
   `bbdev-common.ts` 与领域逻辑解耦；ball-designer 按瘦身形态设计（§12.5），不复制三件套。

返工核验（全部通过，2026-08-29 复跑）——**下列 selftest 套件已于 2026-09-03 在 994a78f**
（`chore: drop the selftest suites`，用户裁决「验证流程过度防御」）**整体删除，本段仅作
历史实录**；现行口径：**验收 = `pnpm build` 绿 + 自然 E2E 暴露**，不再要求脚本级自验。

- chip-designer：`pnpm build` ✓；`selftest-cordis-load`（真实 cordis 加载，缺 repoPath 正确
  抛 ValidationError）✓；`selftest-toml-fixtures`（toml-mini 边界）✓；`selftest-audit-sweep`
  （toy ACCEPT / multi-rocket strict=REQUIRES FIX / strict=false=ACCEPT+单 WARN /
  does-not-exist=REQUIRES FIX / goban 23 个变体类名零误报 / 五 chip 双模式零漂移）✓；
  `selftest-readonly` ✓。
- verify-runner：`pnpm build` ✓；`selftest-bbdev`（stub runner 状态机 + ENOENT 可操作
  报错）✓；`selftest-cancel-nix-fallback`（cancel 落盘 cancelled/143）✓；
  `selftest-status-reload`（重载后从 taskDir 恢复终态）✓。
  （三者同在已删除的 `verify-runner/scripts/selftest-bbdev.mjs` 内；该套件不再有等价物，
  行为覆盖改由真实 CI 轮次的自然 E2E 暴露承担。）
- 副作用：buckyball 仓库 `git status` 干净；dsh-plugin 改动限于 chip-designer/、
  verify-runner/、dag-sidechat/、docs/。

---

## 14. Ball designer 深挖结论（2026-08-29，直接读实物，未用 subagent）

### 14.1 权威蓝本与配套 skill 矩阵

（skill 根 = `$BB/.agents/skills/`，子模块 pin `df200963`，现存 **5 份**：ball-align / check /
chip-designer / verify / waveform。上游 84a2fd85 起 `.claude/skills/` 连 `CLAUDE.md` 一并移除，
原先的 ball / debug / optimize 三份 SKILL 不再存在——下列条目里涉及这三份的，按「上游已无、
dsh 侧自持」记，保留初探原文是为了记账当时的结论来源。）

- 主流程：初探读的是 `$BB/.claude/skills/ball/SKILL.md`（6 Phase，见 §3）；该 SKILL 上游已删，
  6-Phase 交付流程现由 `packages/ball-designer/src/prompt.ts` 的阶段 0–6 自持。
- 契约对齐：`ball-align/SKILL.md`——**gold = ctest 语义**，全链 fail-hard（非法输入每层
  panic/assert，禁软默认）；Phase 0 契约锁定五问（ISA 字段与 shape 来源/元素宽度与每 iter
  读写足迹/非法输入表/输出布局/命名一致）；Phase 4 验证顺序；Phase 5 交付 checklist。
- 验证：`verify/SKILL.md`（完整性→构建仿真→bdb 日志 PMCTRACE elapsed 分析，`:27-30`）。
- 注册校验：`check/SKILL.md`（`:16-22`，现 **7 条**不变量）。
- 调试：初探读的是 `debug/SKILL.md`——日志五层（`bbdev/server.log`→`stdout.log`→`disasm.log`→
  `bdb.log`→waveform-mcp）与 7 个失败模式（ball 无响应/全零输出/输出不变/部分数据错/
  SRAM 1-cycle 时序/bank_id 冲突/rob_id 未锁存）。该 SKILL 上游已删；波形层现指
  `waveform/SKILL.md` + `thirdparty/waveform-mcp`，跨层不一致走 `ball-align/`，失败模式清单
  由 `packages/ball-designer/src/prompt.ts`「如何读验证报告」一节自持。

### 14.2 一个 ball 的最小完备文件集（relu 实测）

| 文件                                           | 作用与要点                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arch/src/main/scala/<Name>Ball.scala`         | Blink wrapper：`@instantiable class XBall(b: GlobalConfig) extends Module with HasBlink`；`io = IO(new BlinkIO(b, inBW, outBW))`；inBW/outBW 从 `b.ballDomain.ballIdMappings` 按 ballName 查（`ReluBall.scala:12-17`）；不接 cmdReq/cmdResp/bankRead/bankWrite/status 以外的口时用 tieOff（`subRobReq`、`MmioRead`，`:30-32`）                                                                        |
| 计算单元 scala（如 `Relu.scala`）              | 真正的流水/FSM 逻辑                                                                                                                                                                                                                                                                                                                                                                                   |
| `configs/default.toml`                         | `[ball]` 参数表                                                                                                                                                                                                                                                                                                                                                                                       |
| `configs/<Name>BallParam.scala`                | TOML→case class loader（**非 relu 项**——relu 只有 `default.toml`；带参数加载器的先例：`gemmini/`、`transpose/`、`smatmul/` 等 7 个 ball）                                                                                                                                                                                                                                                             |
| `emu/src/lib.rs`                               | `BALL_CLASS` 常量（与注册表 `ballClass` 字符串一致）+ 按 funct 分发，`execute_known`/`cycles_after_issue` 返回 `Option`（`relu/emu/src/lib.rs:8` 的 `BALL_CLASS`，`execute_known` 起 `:10`）                                                                                                                                                                                                          |
| `emu/src/<funct7>_<ball>.rs`                   | `BallInstruction` impl：`exec`（**fail-hard**：非法 bank/未分配/越界/不支持 layout 一律 `panic!`，`50_relu.rs:8-51`）+ `latency`（`:52`）。**文件里没有 funct7 常量**——文件名前缀只是历史约定，funct7 数值住在注册表的 `ballISA` 行里，`lib.rs` 按 mnemonic 分发（check 第 7 条禁令）                                                                                                                 |
| `workloads/ctests/<name>_test.c`               | `bb_mem_alloc→bb_mvin→bb_op→bb_mvout→bb_fence`→与软件 expected 比较→打印 PASSED/FAILED（`relu_test.c:34-57`）                                                                                                                                                                                                                                                                                         |
| `workloads/ctests/CMakeLists.txt`              | 一行 `add_buckyball_ctests(<name>_test.c)`                                                                                                                                                                                                                                                                                                                                                            |
| `examples/balls/<ball>/workloads/isa/<ball>.h` | ISA C 宏（`BUCKYBALL_INSTRUCTION_R_R`）；funct7 一律写 `BB_FUNC7(<MNEMONIC>)` 助记符引用，数值由注册表 ballISA 行生成进 `examples/cores/<core>/isa/ballISA.h`——**头文件里不写 funct7 数字**（check 第 7 条）。`bb-tests/workloads/lib/bbhw/isa/` 只放基础 mem/frontend 宏（6 个 `NN_*.c` 经 `isa.h:61-66` 装配）。初探记作「`bb-tests/.../isa/<funct7>_<name>.c` + include 进 `isa.h`」，上游实物已换 |
| 最小 `compiler/`（relu 也有，§3「Ball 模板」） | **必做两件**：`Dialect/Buckyball/<Name>Ball.td`（恰一个）+ `Dialect/Buckyball/Transforms/LegalizeForLLVMExport.cpp`——`pb_to_target_registry._ball_compilers` 缺一即终止构建。**可选追加**：`Conversion/LowerBuckyball/*.cpp`、`Conversion/LowerTileToBuckyball/*.cpp`、`Backend/include/IntrinsicsRISCV<Name>Ball.td`（relu 六件全量，gemmini/trace 只有必做两件）                                    |

完整形态（transpose 实测；初探记作「matrix 级追加」，上游无 matrix ball）追加：
`compiler/src/Conversion/{LowerBuckyball,LowerTileToBuckyball}` lowering
patterns、`workloads/mlir_tests/{ball,bank}/`（`*.mlir`+`*_main.cpp`+`*_contract.mlir`）、
`verify/`（UVM + `casegen/` Rust DPI reference + `filelists/`）。

### 14.3 funct7/ballId 分配与 ISA 编码约束（isa.h 实证）

- 自定义指令 opcode `CUSTOM_3 = 0x7b`；宏 `BUCKYBALL_INSTRUCTION_R_R`（`isa.h:20` 与 `:46-55` 两条分支：RushB 走 `rushb_custom`，非 RushB 走 `.insn r`）。
- **funct7[6:4] = enable 位**（`isa.h:40-42`）：`000`=none、`001`=1rd、`010`=1wr、
  `011`=1rd+1wr、`100`=2rd+1wr、`101-111`=扩展保留；**funct7[3:0] = opcode**。
  分配时令 enable 位匹配 ball 读写口语义。实证（按 pin `9bb40565` 各 core 注册表）：
  pebble `TRANSPOSE=49`=`011_0001`（1rd+1wr）、pebble `SMATMUL_OS=65`=`100_0001`（2rd+1wr）、
  decode `VECMAT16=64`=`100_0000`（2rd+1wr）。初探的两例已过期：`RELU=50` 在现注册表里
  不存在（50 现为 pebble 的 MAXPOOL，relu ball 未挂任何 core），`MATMUL_WARP16=64` 上游
  全仓零命中（64 现为 decode 的 VECMAT16）；且 funct7 数字已不得写进 ISA 头文件（check 第 7 条）。
- rs1 字段布局：bank0[0:9]、bank1[10:19]、bank2[20:29]、iter[30:63]（`isa.h:33-38`）。
- ballId 从 0 连续编号；**一个 ball 可拥有多条 funct7**（toy 的 GemminiBall 占 23 条）；
  funct7/mnemonic 在**单个 balldomain/core 范围内**无重复（`check/SKILL.md:19` 明写 other cores
  may reuse the same funct7，不是全局唯一）；注册不变量共 7 条（`check/SKILL.md:16-22`）；
  inBW/outBW 现状取值 1–4（`examples/cores/toy/configs/balldomains/default.toml`）。

### 14.4 注册与主线集成点（新增一个 ball 动哪里）

1. ball 目录本体（§14.2）——`arch/build.sbt:59-66` 自动 glob，BBus 按 `ballClass` 反射
   实例化（`arch/.../bbus/bbus.scala:65-67`），**主线 framework 不动**。
2. core balldomain TOML（`examples/cores/<core>/configs/balldomains/default.toml`）：
   `ballIdMappings` 行 + `ballNum+1` + `ballISA` 行（7 不变量，`check/SKILL.md:16-22`）。
3. bemu 分发链**构建期生成，不手改任何 core 文件**：ball 侧 `emu/src/lib.rs` 实现 `BALL_CLASS`/`execute_known`/`cycles_after_issue`
   （返回 `Option`，fail-hard 不变）+ 在 `balldomains/default.toml` 注册后，`bbdev config --install`
   由 `4_install.py:_emit_dispatch`（`:31-104`）生成 `examples/chips/<chip>/configs/generated/bemu/dispatch.rs`
   （`#[path]` mod + `or_else` 链）→ `bebop/src/nodes/bemu/chip/build.rs:11,26` 拷入
   `OUT_DIR/chip_balls.rs` → `bebop/src/nodes/bemu/src/chip.rs:5` `include!`；未知
   ballClass/funct 直接 panic（fail-hard 不变）。core 目录下没有 emu 文件可改。
4. ISA 宏：ball 专属宏落在 `examples/balls/<ball>/workloads/isa/<ball>.h`（§14.2）；
   `bb-tests/workloads/lib/bbhw/isa/isa.h` 只装配基础 mem/frontend 宏，ball 不在那里加文件。
5. **ball 带 `compiler/` 时**：接线是**约定式、由注册表驱动**，不靠 core 手写路径——
   `compiler/scripts/pb_to_target_registry.py:_ball_compilers`（`:328-370`）按 core balldomain 的
   `ball_dir` 硬检查 `examples/balls/<ball>/compiler/src/Dialect/Buckyball/` 下**恰一个** `*.td`
   （`:351-353`）与 `Transforms/LegalizeForLLVMExport.cpp`（`:354-356`），缺一即 `_die` 终止构建；
   方言 include 路径经同脚本 `--print-ball-dialect-dirs`（`:426`）推导后喂给 core 的
   `compiler/src/CMakeLists.txt`。core 侧的 `<CORE>_BALL_COMPILER_DIALECT_DIRS` 现存为空集
   （toy `:27`，消费逻辑 `:35-45`）**不作判据**——初探记作「core CMakeLists 显式列出该 ball 路径」，
   该形态已被上游的注册表驱动检查取代。
6. 新 ctest 进 chip 回归：`regression/batch/bemu/workloads-{elf,pk}.toml`；verilator 列表
   只收 small tests（bank tests 仅 bemu，`ball-align:39-46`）。pk 清单照常注册，但 pk 的
   **执行**是否必须跑绿属 verify-runner 家族的范围裁决、不是上游事实（见 §19 ③ 更正注）。

### 14.5 达标判据与验证顺序（ball-align Phase 4 + verify skill）

`workload build` → bemu small+bank 全绿（**bemu 红只许改契约/测试/emu，禁碰 RTL**）→
verilator small 绿（bemu 绿+verilator 红 = RTL/时序问题）→ 回归 TOML 扩充 → PMC 分析
（`bdb.ndjson` 的 `[PMCTRACE]` elapsed）→ UVM 只在 RTL small 绿之后。交付 checklist =
ball-align Phase 5 五项（契约+validate / bemu small+bank / MLIR OpTest 入回归 /
RTL 对齐+verilator small / 集成测试同步+UVM）。

### 14.6 验证报告消费（与 verify-runner 回流的接口）

bemu 挂 → 修契约/语义/测试/emu；bemu 过 verilator 挂 → RTL/时序，按 §14.1 记的日志五层
与 7 失败模式定位（该 debug SKILL 上游已删，清单现由 `packages/ball-designer/src/prompt.ts`
「如何读验证报告」一节自持），修复 → push 更新 PR → 等下一轮 CI 验证，循环。

### 14.7 "C→bemu→compiler/mlir→rtl" 实物映射

ISA C 宏（基础层 `bb-tests/workloads/lib/bbhw/isa/`，ball 层
`examples/balls/<ball>/workloads/isa/<ball>.h`）→ ctest → bemu golden（ball `emu/` +
构建期生成的分发链：`bbdev config --install` → `configs/generated/bemu/dispatch.rs` →
bemu build.rs → `chip.rs` `include!`，§14.4）→ compiler（ball `compiler/` 由注册表经
`pb_to_target_registry._ball_compilers` 装配进 buddy-mlir，§14.4 之 5）→ RTL（ball `arch/`

- core balldomain 注册）→ 验证（bemu→verilator→UVM）。
  对 ctest-only 流程编译器环节非必需，但最小 compiler 集（一个 dialect `*.td` +
  `LegalizeForLLVMExport.cpp`）是**构建期硬检查**（`_ball_compilers` 缺一即 `_die`），
  `Conversion/` 与 `Backend/include/Intrinsics*.td` 才是可选追加（§14.4 之 5、§15 阶段 4 必做项）。

### 14.8 core designer 是否单列：**否**

- 新 core 创建（`configs/` 五域 + `compiler/` 骨架；bemu 分发由构建期生成）是低频
  大动作；chip-designer 骨架阶段已负责打 stub（§4.5 前提即"core 已存在"）。
- ball 集成要动的 core 拥有文件（balldomain TOML / compiler CMakeLists；`chip.rs` 分发
  已改构建期生成、无需手改，§14.4）由 ball-designer 在集成阶段直接修改即可，不构成独立角色。
- 未来多核异构需要全新 core（新 ISA 子集、新五域配置）时再议。

---

## 15. 实现派发 Prompt：ball-designer dsh 插件（瘦身版）

> **本节是已执行完毕的派发 prompt 存档（2026-09 随 packages/ 迁移后仅保留作历史记录）**：文中路径为当时的顶层布局（各插件现已迁入 `packages/`），不要按现状照抄其中路径。

以下 prompt 可直接派发给实现 agent（自包含，无需本会话上下文）：

```markdown
# 任务：在 dsh-plugin 仓库新建 ball-designer cordis 插件（瘦身版：只读工具 + playbook + gh 交付）

在 /home/ROXY/code/bb_work/dsh-plugin 下新建 `ball-designer/` 目录，实现 cordis 插件
`@dangosys/dsh-ball-designer`（插件 id `tool-ball-designer`），为 dsh harness 的 agent 提供
「buckyball 新 Ball（DSA 加速器算子）设计」工作流。

工程约定照抄同仓库 `workload-integration/`（模板）与 `chip-designer/`（最近的瘦身版样本，
先通读两者：`src/index.ts`、`src/prompt.ts`、`src/tools/*.ts`、`package.json`、
`cordis.patch.yml`、`tsdown.config.ts`）。**允许从 chip-designer 同源复制
`src/tools/toml-mini.ts` 与 `fs-util.ts`（不抽公共包、不加依赖）。**

领域事实已全部探明，必读：

- /home/ROXY/code/bb_work/dsh-plugin/docs/buckyball-design-exploration.md（下称《探索文档》）：
  §3 ball 流程、§9 上游缺陷与外部约束、**§14 ball 深挖结论**（文件集/编码约束/集成点/判据，是本任务
  的主要规格来源）、§13 决策记录（audit 的 strict 先例）。
- $BB/.agents/skills/{ball-align,check,chip-designer,verify,waveform}/SKILL.md（buckyball 原生流程
  定义，5 份；原文点名的 ball / debug 两份上游已删，见 §14.1；
  $BB = buckyball 仓库，路径由 config `repoPath` 给出，典型值 /home/ROXY/code/bb_work/buckyball）。
  不要重新探索 buckyball 仓库；个别细节以实物文件为准。

## 插件形态（瘦身版，架构已定，不得偏离）

= 一段中文 systemPrompt playbook + 只读 grounding/audit 工具 + `gh pr create` 交付。
**不实现任何 bbdev 执行工具**（构建/仿真验证归 CI 触发的 verify-runner 会话，结果以 PR 评论
回流；上下文隔离是架构核心动机，《探索文档》§7/§13）。

## 交付物清单

1. `ball-designer/package.json`：name `@dangosys/dsh-ball-designer`，其余逐字段照抄
   chip-designer/package.json 再改名（`dsh.bundle.patch` 指 `./cordis.patch.yml`）。
2. `cordis.patch.yml`：`- insert: [{ id: tool-ball-designer, name: '@dangosys/dsh-ball-designer' }]`。
3. `tsconfig.json` / `tsdown.config.ts`：照抄 chip-designer。
4. `src/index.ts`：`name = 'tool-ball-designer'`、`inject = ['tools','systemPrompt']`、
   `Config = z.object({ repoPath: z.string() })`、`apply` 中
   `ctx.systemPrompt.section({ name: 'buckyball:ball-designer', order: 62, ... })`
   （workload=60、chip-designer=61 已占）+ 注册下述三个工具。
5. `src/prompt.ts`：`playbookText(repoPath)`，按「Playbook 内容规格」。
6. `src/tools/`：`ball-index.ts` / `isa-occupancy.ts` / `ball-audit.ts` + 同源复制的
   `toml-mini.ts` / `fs-util.ts`。全部只读（`node:fs/promises`），路径限制在 repoPath 内
   （沿用 chip-designer 的 resolveWithin 写法）。
7. `scripts/build.sh`（可选安装钩子）、`README.md` + `README.zh.md`。

## 只读工具规格

1. `buckyball_ball_index({ })`：扫 `repoPath/examples/balls/*/`，每 ball 输出：工件清单
   （arch/configs/emu/compiler/workloads/verify 各目录有无）、`emu/src/lib.rs` 的
   BALL_CLASS、emu 源文件名前缀的 funct7 列表；再汇总每个 core 的 balldomain TOML
   （`examples/cores/*/configs/balldomains/*.toml`）中该 ball 的注册状态
   （ballId/funct7/mnemonic/inBW/outBW，按 core×balldomain 变体分组）。供契约阶段选型。
2. `buckyball_isa_occupancy({ })`：解析两处 ISA 宏文件并合并——
   `bb-tests/workloads/lib/bbhw/isa/NN_<name>.c`（基础 mem/frontend 宏，funct7 取文件名前缀，
   含 `isa.h` 的 `#include` 装配关系；未被 include 的报 `orphan-isa-file`）与
   `examples/balls/<ball>/workloads/isa/*.h`（ball 宏，其 `BB_FUNC7(<MNEMONIC>)` 引用按各 core
   balldomain 注册表的 ballISA 行解析为 funct7 数值——**ball 头文件本身不带数字**），
   加上所有 core 的 ballISA 行，输出 funct7 占用表：**解码每条 funct7 的 enable 位 [6:4]
   与 opcode [3:0]**（编码规则见《探索文档》§14.3），标出冲突与空闲段。供 funct7 分配。
   （原文只写第一处 + 「文件名 `<funct7十进制>_<name>.c`」，形态已过期，见 §14.2/§14.3。）
3. `buckyball_ball_audit({ ball, core })`：只读终检，逐项 pass/fail + detail，总结
   `result: ACCEPT | REQUIRES FIX`（ball 或 core 目录缺失 → REQUIRES FIX 而非报错）。
   检查项（依据《探索文档》§14.2/§14.4）：
   a. `examples/balls/<ball>/` 工件齐全：arch wrapper scala（含 `HasBlink` 与按 ballName
   查 inBW/outBW 的模式）、`configs/default.toml` + `*Param.scala`、`emu/src/lib.rs`
   - 每条 funct7 对应的 `<funct7>_<ball>.rs`、`workloads/ctests/*.c` + CMakeLists 中
     `add_buckyball_ctests` 注册；
     b. `examples/balls/<ball>/workloads/isa/<ball>.h` 存在、宏体用 `BB_FUNC7(<MNEMONIC>)` 助记符
     引用——**不比 funct7 数值与文件名前缀**（该形态已过期，见 §14.2/§14.3）；
     c. 目标 core 的 balldomain TOML：7 条注册不变量（`check/SKILL.md:16-22`）+ 该 ball 的
     ballIdMappings/ballISA 行存在、`ballClass` 与 emu `BALL_CLASS` 字符串一致、
     `config=` 相对路径存在、**funct7 enable 位 [6:4] 与 inBW/outBW 语义一致**
     （001=1rd/010=1wr/011=1rd+1wr/100=2rd+1wr）；
     d. **（本条已废止）**core 侧没有 `emu/src/chip.rs` 可查——分发链由 `bbdev config --install`
     构建期生成（§14.4 之 3），audit 改查 ball 侧 `emu/src/lib.rs` 的 `BALL_CLASS` +
     `execute_known`/`cycles_after_issue` 三符号齐（可被生成链接入）；
     e. **无条件**（不再「若 ball 有 compiler/」）：查 `pb_to_target_registry._ball_compilers` 的两件
     必做项（`Dialect/Buckyball/` 恰一个 `*.td` + `Transforms/LegalizeForLLVMExport.cpp`）；
     core `*_BALL_COMPILER_DIALECT_DIRS` 不作判据（§14.4 之 5）；
     f. 目标 chip（由 core 反查或参数给出）的 `regression/batch/bemu/workloads-{elf,pk}.toml`
     含该 ball ctest 的 binary stem（命名 `{chip}-{design}-ctest-{stem}[-baremetal|-linux]`，
     《探索文档》§2.4；旧 `{chip}_{stem}-*` 形已证伪）；MLIRTest 另查
     `{chip}-{design}-mlirtest-{bank|ball}_{name}-baremetal`。

   **【以上 a–f 为 2026-08-29 派发原文；现行检查项以 `ball-designer/src/tools/ball-audit.ts`
   的工具描述为准】**实际项 id = `ball-artifacts` / `isa-macro` / `core-registry` /
   `ball-emu-contract` / `compiler-integration` / `chip-regression` / `mlir-regression`（7 项）：
   `isa-macro` 已改判助记符形态、`ball-emu-contract` 取代原 core `chip.rs` 检查、
   `compiler-integration` 无条件化、新增 `mlir-regression`（MLIRTest 为 Phase 5 最小交付项）。

## Playbook 内容规格（src/prompt.ts）

中文分阶段 playbook，角色 = ball 的实现者（维护 ball 的 bemu、编译器、RTL；不动
$BB/arch/src/main/scala/framework/ 主线，不动 chip 骨架文件）。阶段定义：

- 阶段 0 契约锁定：与用户确认算子语义、ISA 字段与 shape 来源、元素宽度与每 iter 读写
  足迹、非法输入表（全链同一套、fail-hard）、输出布局；用 `buckyball_ball_index` +
  `buckyball_isa_occupancy` 选定 ballId/funct7（enable 位规则）与 inBW/outBW。
  **契约未定不写代码**（ball-align Phase 0）。
- 阶段 1 C 测试先行：ISA 宏（`examples/balls/<ball>/workloads/isa/<ball>.h`，
  `BB_FUNC7(<MNEMONIC>)` 形态，不写 funct7 数字；原文写作 `bb-tests/workloads/lib/bbhw/isa/<funct7>_<ball>.c`
  - isa.h include，该形态已过期，见 §14.2/§14.3）+ ctest（`examples/balls/<ball>/workloads/ctests/`，模板 relu）。gold = ctest 语义。
- 阶段 2 bemu golden model：`emu/src/lib.rs`（BALL_CLASS + funct 分发）+
  `<funct7>_<ball>.rs`（exec fail-hard panic 表 + latency）。core 侧无 `chip.rs` 接线可改——
  分发链由 `bbdev config --install` 构建期生成（§14.4 之 3；原文的「core `chip.rs` 两处分发链接入」
  随上游改为生成式分发而失效）。
- 阶段 3 RTL：`arch/src/main/scala/<Name>Ball.scala`（模板 relu 的 wrapper 模式）+
  计算单元；硬约束：SRAM 读延迟 1 cycle、`cmdReq.fire` 时锁存字段、FSM
  `idle→read→compute→write→complete→idle`、`status.idle/running` 映射正确、
  Chisel 6.5 API。
- 阶段 4 注册与集成：core balldomain TOML 三处改动（ballIdMappings/ballNum/ballISA）+
  三处 core 集成点（§14.4 之 3/5）+ chip 回归 TOML（bemu 两列表；verilator 列表只放
  small tests）。
- 阶段 4 必做项（2026-09-02 gelu PR #10 round 1 实证，run 33616333970，8525f479 合并）：最小
  compiler 集为交付必做项——`pb_to_target_registry._ball_compilers` 硬检查 `Dialect/Buckyball/`
  恰一个 td + `Transforms/LegalizeForLLVMExport.cpp`。（原文还要求「注册 core 的
  `compiler/src/CMakeLists.txt` 的 `<CORE>_BALL_COMPILER_DIALECT_DIRS` 列其方言目录」——
  该接线已被上游的注册表驱动推导取代：方言 include 经同脚本 `--print-ball-dialect-dirs` 得出，
  `*_BALL_COMPILER_DIALECT_DIRS` 现为空集且**不作判据**，见 §14.4 之 5。）
- 阶段 5（可选，按契约需要）：mlir_tests（模板 transpose 的双树；原文记 matrix，上游无此 ball）、
  UVM（需 VCS，仅 RTL 绿后）；最小 compiler 集不属可选扩展。
- 阶段 6 交付与验证循环：`buckyball_ball_audit({ball, core})` 必须 ACCEPT 才可交付；
  交付 = 总结 + `gh pr create`，**PR 描述必含证据清单**（改了哪些文件、预期应跑的测试
  子集 = 该 ball 的 ctest binary stem ×（bemu 全量 + verilator small），命令序列引用
  《探索文档》§4.6）。**本插件不执行任何构建/仿真**。证据清单契约（2026-08-30 更新）：
  首字段固定 `stage: ball`，随后 `phase: c-bemu|rtl`、`round:` 与显式
  `chip: <ball 注册所在 chip>` 行（必填——证据清单必须显式声明目标 chip；缺省猜 toy 的
  CI 降级路径已随 chip 必填化废除），再列改动清单与预期测试；契约全文指针同 §10 阶段 5。
- 章节「如何读验证报告」（报告格式以 2026-08-30 PR #1 @ mctang985211-coder/buckyball
  实物为准）：验证报告回流**载体区分**——PASS → PR review（`gh pr review --approve` +
  body；同账号自我审批会被 GitHub 拒绝，实测降级为 COMMENT review，报告格式不变）、
  FAIL → PR comment（`gh pr comment`）。两种报告首部均有结论标记（✅ PASS / ❌ FAIL +
  一句归因摘要）；headless 退出码不表达 PASS/FAIL。
  - PASS 报告结构（实物）：①改动核对（diff 与证据清单一致性、注释内容与寄存器/ISA 布局
    核对）；②执行的命令表（bbdev 三件套 command/operation/args、state、exit，含失败重试
    与环境性失败，逐行如实）；③关键输出（每命令用例数/JUnit 计数、关键测试项逐条 PASS
    与耗时）；④覆盖面分析——验证 agent 会核对证据清单并指出错误，必要时按预期测试补跑
    兑现；⑤环境性失败归因（标明「非本 PR 问题」并给修复建议）。
  - FAIL 报告四要素：失败命令原样（submit 参数、实际 argv、taskId、state/exitCode、日志
    路径）；日志 tail 关键段；疑似归因（含证据与排除理由，「与 PR 改动无关」的环境问题也
    如实点出）；nextest JUnit 解析（无产物时明确说 0 条用例）；末尾给修复建议。
  - **证据清单准确性**：阶段 6 的 PR 证据清单必须准确到测试实际注册的 chip 与回归 TOML
    （ball ctests 在 `examples/chips/<chip>/regression/batch/bemu/workloads-elf.toml`
    枚举），写错会被验证 agent 核出并要求覆盖兑现（实物案例：清单写 chip toy，relu ctest
    实际注册在 pebble 的 workloads-elf.toml，agent 补跑 pebble 兑现）；预期应跑的测试
    写明 chip、测试集（elf-tests 等）与命令序列出处（《探索文档》§4.6）。
  - 消费方式：PASS → 收尾；FAIL → 按报告四要素定位修复（归因决策树：bemu 挂→契约/语义/
    测试/emu；bemu 过 verilator 挂→RTL/时序，入口 = 日志五层与 7 失败模式清单（原指上游 debug skill，
    该 SKILL 上游已删，清单现由本 playbook 本节自持），《探索文档》§14.1/§14.6）→ push 更新 PR → 等下一轮，循环。

## 工程纪律

- 不新增运行时依赖（toml-mini/fs-util 同源复制自 chip-designer）；不改
  `workload-integration/`、`chip-designer/`、`verify-runner/`、`dsh-task-dag/`、`hello/`
  及仓库根任何已有文件；只新增 `ball-designer/` 一个目录。
- 全部代码/注释英文，playbook 与 README.zh.md 中文。
- `cd ball-designer && pnpm install && pnpm build` 通过，产出 `lib/`。
- 功能自验（不得对 buckyball 仓库产生任何副作用，全部只读）——**本条为 2026-08-29 派发原文，
  现行验收口径 = `pnpm build` 绿 + 自然 E2E 暴露**（各线 selftest 套件已全删于 2026-09-03 994a78f，
  脚本级自验不再是交付前置），且下述断言按 pin `9bb40565` 实物更正：
  a. `buckyball_ball_index` 至少列出 15 个现有 ball（`examples/balls/` 下 15 个 ball + `common/`），
  且 relu / transpose 的工件清单正确（relu 有最小 compiler/；transpose 有 verify/ 与
  `workloads/mlir_tests/{bank,ball}/`）——原文点名的 matrix ball 上游已无实物；
  b. `buckyball_isa_occupancy` 标出 funct7 49（pebble TRANSPOSE，enable=011）与 65
  （pebble SMATMUL_OS，enable=100）已占用且解码正确——原文的 50（RELU）/ 64（MATMUL_WARP16）
  两例已失效：relu ball 现未挂任何 core（50 为 pebble MAXPOOL），MATMUL_WARP16 上游零命中
  （64 为 decode VECMAT16），见 §14.3；
  c. `buckyball_ball_audit({ball:"relu", core:"toy"})` → 现判 REQUIRES FIX（relu 未进 toy 的
  balldomain 注册表，`core-registry` 项即不通过）；`buckyball_ball_audit({ball:"ghost",
   core:"toy"})` → REQUIRES FIX；
  d. 为 §15 检查项 a–f 各构造负面 fixture（tmpdir 里的最小假仓库），验证不误报/不漏报。
- 交付报告：文件清单、build 结果、四条自验输出摘要、与《探索文档》/原生 SKILL.md
  不符之处。

## Non-goals

不做：任何 bbdev 执行工具（归 verify-runner）；修改 $BB 主线 framework 或 chip 骨架文件
（chip.toml/configs/scala——ball 的 core 集成点与回归 TOML 除外，见 §14.4）；core
designer（裁决不单列，《探索文档》§14.8）；多 agent 编排；MCP client 桥；修改 buckyball
仓库任何文件。
```

---

## 16. 证据清单 stage/phase 契约与 coding 插件对齐（2026-08-30）

**契约来源（单一事实）**：verify-runner 侧《分阶段验证规格》
`docs/verify-runner-staged-verification.md` §2.1（证据清单 schema：首字段
`stage: workload|ball|chip`，随后 `phase:`、`round:`、改动清单、预期测试）与
§2.2（stage × layer 命令映射、各 stage 的 chip 缺省规则）；phase/round 语义见
`docs/phased-delivery.md`。该规格 §3 明确禁止 verify-runner 改 coding 插件——对齐属各
coding 插件工作线。

**三插件现状与对齐动作**（2026-08-30 核查 src/prompt.ts 实物）：

- `packages/chip-designer/`：模板已含 `stage: chip` 首字段 + `phase: skeleton|slices|integrate` +
  `round:`；**缺显式 `chip:` 行** → 小修（派发 Prompt A）。
- `packages/ball-designer/`：模板已含 `stage: ball` + `phase: c-bemu|rtl`；chip 只隐含在 stem 命名
  （当时写作 `<chip>_<stem>-singlecore-baremetal`，该形后证伪——实物为 `<chip>-<ctest_target>-ctest-<stem>
-baremetal`，见 §2.4 与《分阶段交付》§2.3 schema；结论不变：chip 隐含在 stem 首段）里 → **补显式 `chip:` 行** + playbook 注明必填
  （证据清单必须显式声明目标 chip；缺省猜 toy 的 CI 降级路径已随 chip 必填化废除）（派发 Prompt B）。
- `packages/workload-integration/`：交付环节（HANDOFF.md + `gh pr create`）**完全没有证据清单**，而
  契约 stage 枚举含 workload、merge 层语义依赖目标 chip → **补最小清单块**：
  `stage: workload` / `chip: <目标 chip>`（必填——证据清单必须显式声明目标 chip，确为
  toy 就显式写 toy；缺省猜 toy 的 CI 降级路径已随 chip 必填化废除）/ 改动文件逐条（模型目录 +
  三处注册点）/ 预期测试（`workload --build '--chip <chip>'` → `bebop-bemu --batch
'--chip <chip> --test elf-tests'`）/ workload_audit 输出摘要（派发 Prompt C）。该插件无
  selftest，验收原为 build + 报告核对；现行口径（各线 selftest 套件已全删于 2026-09-03
  994a78f）：验收 = `pnpm build` 绿 + 自然 E2E 暴露。
- core designer = **N/A**（§14.8 裁决不单列）。契约缺口记录：`examples/cores/` 不在
  verify-runner diff 推断映射内、stage 枚举无 core——core 改动随 ball/chip PR 继承 stage，
  未来若真出现独立 core PR 再回签契约。

三个小修 prompt 已交用户派发；验收原统一为 `pnpm build` 通过 + 现有 selftest 全绿
（chip-designer 四个：selftest-readonly / cordis-load / toml-fixtures / audit-sweep；
ball-designer 现有 selftest；workload-integration 无 selftest）——**该 selftest 口径已作废**：
上述 selftest 套件已于 2026-09-03 在 994a78f（`chore: drop the selftest suites`，用户裁决
「验证流程过度防御」）整体删除。**现行口径：验收 = `pnpm build` 绿 + 自然 E2E 暴露**（真实
CI 轮次暴露问题即返工），脚本级自验不再是交付前置。

**实施原则（2026-08-30 用户三条，三个派发 prompt 共同遵循）**：① KISS——直接改模板
字符串，不得新增 helper/抽象/跨插件共享模块/配置项；② 不兜底不 fallback——模板、自验、
fixture 与契约不符就直接改到符合，遇到意外输入直接抛错，不写「旧格式也认」的兼容路径；
③ 不顾兼容性——selftest 断言与 README 里的旧模板字样一并改掉，不留双份。Prompt C 原拟的
workload-audit WARN 可选项据此撤销（WARN 即软兜底，且超出最小修复范围）。

---

## 17. E2E 记录：启动 runbook + 决策归档（2026-08-31 起三轮，workload-integration × distilbert-base-uncased）

**结论：链路级 FAIL，根因是交付链结构性缺口（§17.3 之 2），非插件/playbook 逻辑错误。**
本地侧已走到 audit ACCEPT（agent 手工注入 repoPath 绕过 §17.2-2，该条现记为配置约定）；PR 未开出，
CI/verify-runner 段本轮未触达。本节全部事实来自冒烟 agent 实测反馈，后续会话必读。

### 17.1 dsh headless 本机启动配方

**启动契约**（每条都是硬前提，缺一即起不来）：

- **形态 = 单进程 node 直起，cwd = deepseek-harness 根**：
  `TSX_TSCONFIG_PATH=<harness>/tsconfig.json node --expose-internals --import <tsx esm 入口绝对路径> apps/cli/src/bin.ts --profile headless "<task>"`。
  - tsx 一律解析源码而非构建产物：vendor/cordis 的 lib 产物不导出 FiberState，源码解析只在
    harness 目录内成立 → 与「cwd = harness 根」是同一条约束的两面。
  - `--expose-internals` 必带（harness 文档未记该旗标）：本机 node 24.18（ABI 137）的
    `node-addon-require-builtin` 需要 `ctx.loader.internal`；缺它则 ① profile 双锚点解析退化为
    harness 单锚点（外部插件装进 profile 也解析不到），② `apps/cli/src/profile-boot.ts:283` 的
    watch-only HMR 走不通（fail-loud 分支）。
  - 旗标只能由 node 直接持有：`tsx` CLI 是子进程封装、不透传 `--expose-internals`。
- **pnpm 侧旗标**：`pnpm install` 带 `auto-install-peers=false`（私包 @deepseek-ai/dsh-type-meta
  不在 registry）；`pnpm build` 带 `--config.verify-deps-before-run=false`；`dsh plugin add` 要求
  PATH 上有裸 pnpm（本机已建 `~/bin/wrapper`）。
- **HF 拉取**：`huggingface.co` 本机不可达，需 `export HF_ENDPOINT=https://hf-mirror.com`
  （`packages/workload-integration/src/tools/model-info.ts:112` 原生支持，裸主机值拼 URL 不成立）——
  `buckyball_model_info` 拉取失败即此因。
- **写 `$DSH_HOME/.env`**：追加任何键之前确保文件末字节为 `\n`（该文件按行解析，缺尾换行会把
  新键拼进上一行）。

### 17.2 插件/包真 bug（曾发现，均已修，留档）

1. **workload-integration tsdown 配置缺 outExtensions**：package.json `main: lib/index.mjs`，
   但其 tsdown.config.ts 没有 chip-designer 同款
   `outExtensions: () => ({ js: '.mjs', dts: '.d.mts' })`（packages/chip-designer/tsdown.config.ts 有
   现成注释先例）→ 产物为 lib/index.js，包不可导入。冒烟以产物级 symlink
   （lib/index.mjs→index.js）临时规避，源码未修。修法 = 补一行 outExtensions + 删 symlink
   重建。
2. **config 通路约定（`repoPath`）**：四插件的 `cordis.patch.yml` 统一声明 `repoPath` 取自 profile
   层 `$DSH_HOME/profiles/<name>/cordis.patch.yml`，缺失即在 load 时 fail-loud（无兜底、无默认，
   符合不兜底原则）；写入方是各插件 `scripts/build.sh` hook（幂等 upsert，已有同 id 条目不动）。

### 17.3 流程/文档纠正

1. **决策记录**：workload-integration playbook 的「buddy-examples 开 PR」是 load-bearing 而非过时——
   models 目录实际在 buddy-examples submodule（`bb-tests/workloads/src/ModelTest/e2e`；`.gitmodules`
   url=buddy-compiler/buddy-examples.git，branch=buckyball）；本会话早先把它判为「过时缺陷」是错的，
   已更正（现文本见 `packages/workload-integration/src/prompt.ts` 交付章节）。
2. **交付范式（多 submodule 写集）**：子仓特性分支推到 `.gitmodules` 所指远端 + 父仓 PR 只带 gitlink——
   CI 检出机制（`packages/verify-runner/ci/bb-verify.yml:218-225`：持久化根 fetch `refs/pull/<PR>/head` →
   checkout → `git submodule sync` → `git submodule update --init` 按 PR head 的 `.gitmodules` URL
   对齐一级子模块）决定 submodule 分支必须在 `.gitmodules` 所指远端可达，或改 `.gitmodules` 指向
   可达远端。workload 初始适配的写集天然横跨 e2e（buddy-examples）与 bbdev（注册点 3
   `bbdev/api/steps/workload/01_build_event.step.py`），故首轮 FAIL 的根因即此结构性缺口。
3. **本地 ModelTest 链接需显式传 `-DWORKLOAD_LIB_DIR`**——`e2e/models/CMakeLists.txt:72-73` 的缺省
   相对路径在本树不成立（bert/lenet 同样报错），属上游既有行为，非本链引入。

### 17.4 交付决策（A/B/C，冒烟 agent 给出，待用户拍板）

- **A（推荐）**：由有权限者把两个 submodule 分支推到 .gitmodules 所指远端（bbdev →
  DangoSys/bbdev；e2e → buddy-compiler/buddy-examples——上游本就有专用 `buckyball` 分支，
  现存 30 个模型目录即在该 submodule 内，此通路是既定协作方式），随后推父仓库分支 +
  `gh pr create`。.gitmodules 零改动，CI 检出天然可达。代价 = 依赖有权限者。
- B：在 mctang985211-coder 下建两个 fork 并推，父仓库 .gitmodules 改指个人 fork（CI 用
  PR head 的 .gitmodules，技术上可行），但 .gitmodules 改动会进 PR diff、永不可合上游；
  仅作冒烟备用，且改动须锁死在冒烟分支。
- C：仅推父分支到 fork 作备份、不开 PR——CI/verify-runner 链路仍未被真实验证，等于
  冒烟目标未达成。

### 17.5 后续状态（2026-08-31）

- **决策：用户拍板 A**（submodule 分支推到 .gitmodules 所指远端，.gitmodules 零改动）。
- §17.2-1（tsdown outExtensions）**已修并实证**：packages/workload-integration/tsdown.config.ts:21
  补行，lib/ 产出真实 index.mjs + index.d.mts（symlink 已删），`import()` 验证通过；
  README 双语补 HF_ENDPOINT 说明。
- §17.2-2（repoPath 通路）**已修**：四插件（含 untracked 的 ball-designer）的
  cordis.patch.yml 统一声明 repoPath 来自 profile 层 `$DSH_HOME/profiles/<name>/cordis.patch.yml`，
  缺失即 fail-loud（符合不兜底原则）；headless 实测可用启动配方全文固化进
  `docs/dsh-headless-ci-research.md` §7「本机实测配方（2026-08-31 E2E）」。
- 第二轮交付冒烟 prompt 已交用户派发：推 e2e/bbdev 两特性分支 → 父仓 fork PR（v2
  证据清单）→ CI 验证消费循环；权限门内置（403 即停交回用户，不得退而改 .gitmodules）。

### 17.6 方案变更：submodule 统一到个人账号（2026-08-31，用户拍板）

A 改为常态化变体：**bbdev / buddy-examples 双双 fork 到 mctang985211-coder 名下，
.gitmodules 改动落在 fork 的 main**（不只特性分支），CI 全链本就在个人 fork 上，自洽。
A 回路保留：团队权限到位后同 SHA 分支再推 org 仓、摘掉 .gitmodules 改动即可。
关键连带修复：**bb-verify.yml prepare 段必须在 `git submodule update --init` 前加
`git submodule sync`**——update --init 对已初始化 submodule 不重读新 URL（持久化根
bootstrap 缓存了 org URL），不加 sync 则统一后 CI 仍去旧 URL 拉新 SHA，同炸。
已知代价：fork main 与 DangoSys main 永久多一处 .gitmodules diff；buddy-examples
个人 fork 会落后上游 buckyball 分支（团队新模型），需定期 sync fork。
派发顺序：先 verify-runner 线加 sync（Prompt W，落 fork workflow），后统一+交付
（主 prompt 步骤 0 以 fork workflow 含 sync 行为前置门禁）。

### 17.7 第二轮冒烟：PASS，全链闭环（2026-08-31，本会话核验）

- 交付：PR #4 @ mctang985211-coder/buckyball（workload × DistilBert，已按纪律关闭，
  分支保留）。证据清单五要素齐全且首字段 `stage: workload`、`chip: toy`；两个 gitlink
  标注清楚（e2e `43ef7ab` @ buckyball-distilbert、bbdev `d2140ae` @ workload-distilbert）；
  .gitmodules 统一由 fork main commit `6325bd53` 承载（不进 PR diff）。
- CI：bb-verify run **33350769229 success**——检出段 submodule sync + 从个人 fork
  fetch 两个新 submodule commit 通畅（本轮核心修复点实证）；verify-runner 回贴
  「CI 验证结论（merge 门禁层）— PASS」，elf-tests 15/15，`VERDICT: PASS`。
- 本地 audit：ACCEPT，参考对齐有据（sha256 8830763a…，allclose atol=rtol=1e-3，
  relative_l2 5.62e-06，top-5 一致）。
- **链路至此全部实证**：HF 链接 → workload-integration（本地 audit）→ 多 submodule
  交付（个人 fork 统一）→ fork PR（v2 清单）→ CI pull_request → 持久化根检出 →
  verify-runner headless → merge 层 bemu elf-tests → PR 评论回流 → 闭环。
- 边界如实记录：audit 摘要注明模型尚未绑进 toy 构建目标（MODEL_LAYOUT/MODEL_TARGETS
  留待 chip 侧阶段），本轮 merge 层跑的是 toy 既有 elf-tests 冒烟，符合「本阶段只做
  模型侧」的 playbook 划分。
- 杂项：$BB 工作树残留 `m compiler/thirdparty/buddy-mlir`（submodule 指针改动，非本轮
  写集，后续勿误提交）；fork PR #1 仍 OPEN（首轮冒烟遗留，可随手关）。

### 17.8 第三轮冒烟（GPT-2）：PASS，三观察点全部兑现（2026-08-31，本会话核验）

- 交付：PR #5 @ mctang985211-coder/buckyball（head `b3538456`，files = 仅两个
  gitlink）；gitlink 与远端特性分支 tip 精确一致（e2e `68b90290` @ buckyball-gpt2、
  bbdev `2f516ec5` @ workload-gpt2）。CI run **33367136527** success，回贴
  `VERDICT: PASS`（merge 层，elf-tests 15/15），PR 按纪律关闭、分支保留。
- 观察点 ① repoPath 配置通路：自然工作，无手工注入残留——PR body 以「reviewer
  在 repoPath 配好的 checkout 上 fetch + submodule update 即复现同一 ACCEPT」为证。
- 观察点 ② HF_ENDPOINT=https://hf-mirror.com 实战生效：model_info 拉到 HF 元数据
  （pipeline_tag: text-generation、124,439,808 参数、BPE 词表）写进了 PR body。
- 观察点 ③ coding 会话自交付：两 submodule 特性分支 + 父仓 PR 由会话完成，
  playbook 交付章节首次自然执行成功。
- 模型工作量如实：GPT-2 与 LLaMA 系不同族（learned pos emb + LayerNorm + BPE），
  importer 走 buddy 前端 AOT（DynamoCompiler + TOSA），bit-exact 参数 round trip
  校验，本地 CPU 单次前向 0.158s。
- housekeeping：本地 e2e/model-gpt2 分支停在 fork main（6325bd53），落后远端一个
  gitlink bump commit（b3538456）；本地两 submodule 检出仍在基线 SHA——本地接续前
  先 `git fetch fork` 对齐。buddy-mlir 残留指针改动仍在，勿误提交。

---

## 18. 首次真实设计任务：DistilBert × toy 单核 bind 轮（2026-09-01，T4/T5 落地）

> **⚠️ 本节与 §17.7/§17.8、§19 记录的都是 fork 演练产物，非现状**：2026-09-06 用户裁决把越出
> 官方上游工作范围的演练内容清理出 fork——buckyball fork **PR #21**（合并 commit `5ac227dd`）删除
> toy 挂载的 gelu/layernorm ball 全套与 toy balldomain/compiler/回归 TOML 接线（回上游 `9bb40565`
> 形态：toy `ballNum = 3`、`TOY_BALL_COMPILER_DIALECT_DIRS` 回空集），fork buddy-examples gitlink 回
> 上游 pin `8f73458`（DistilBert/BertTiny/BertMini/Gpt2 四个自加模型目录与其 toy layout 一并移除），
> bbdev fork **PR #4**（`712d5b4`）删掉 `MODEL_LAYOUT` 的 `distilbert`/`berttiny`/`bertmini` 三键。
> 内容完整保留在 `/home/ROXY/code/bb_work/quarantine/2026-09-06/`（含逐条来源 PR、commit 与待裁决点，
> 见其 `README.md`）。本节以下文字作为 FAIL→修复→PASS 循环与契约回签的**历史记录**保留，
> 其中「toy 挂 X ball」「chip × 模型 layout 已绑定」一类现在时表述一律不得当作仓库现状引用。

- **契约扩展实证**：chip phase 取值集扩 `bind`（模型绑定轮，多 submodule PR 单独
  交付）——staged-verification §2.1 注记 + phased-delivery §2.3 + verify-runner
  prompt.ts 消费规则三处同步（T4 回签程序首次真实执行）。
- **bind 轮 = PR #7**：round 1 CI FAIL（构建断点：e2e `models/CMakeLists.txt` 的
  BUDDY_MLIR_DIR legacy 单 build 目录约定 vs bbdev sourceme.sh 的 per-chip 注入，
  影响所有链接 ModelTestDIP_riscv 的模型 layout）→ verify-runner FAIL 报告 → round 2
  修复（双约定探针 + 运行断点 `--pk`：bemu 非 pk 裸金属 `InitialRegs{sp:0}`，glibc
  静态二进制必须 pk 模式，先例 toy_relu_test-linux --pk）→ merge 层 PASS
  （run 33491848097）。**FAIL→修复→PASS 循环首次自然闭环**；round 2 评论中契约
  第三维真实执行（body 写 round 1、head trailer 写 round 2 → 按检出树 ground truth
  跑 round 2 清单，冲突标注、未静默选边）。
- **重大领域事实（PR #7 阶段 0 算子归口实证）**：toy 现状**不存在任何「编译器→ball」
  的 matmul 通路**——buddy-mlir LLVM fork 的 `RISCVInstrInfoXGemmini.td` 用
  Berkeley-Gemmini 编码（CONFIG=0/FLUSH=7/LOOP_WS 族 8-13），而 toy GemminiBall
  注册表是仓内自有编号（2/3/53/66/67/80-87/96-105，
  `examples/cores/toy/configs/balldomains/default.toml`）；且 tile lowering hooks 仅
  relu/smatmul/transpose 三 ball 实现（生成的 BuckyballBallLoweringHooks.inc TILE 段
  为空）。DistilBert 全部 matmul 走 host fallback（标量 RISC-V，已实测对拍通过）。
  **硬件 matmul 恢复路径 = PR #7 派生规格 D1/D2——ball 阶段的第一个真实需求源。**（本条属 §9
  「上游缺陷与外部约束」类：插件不可修，只能按此口径派发 ball 任务。）
- 遗留小修（已闭环）：distilbert-main.cpp topK 渲染 bug 已由 PR #9 修复（iota 全词表
  0..vocab_size，run 33577787333 VERDICT: PASS，仿真输出实测全词表 token 正确入选）。
- T5 状态（2026-09-02 用户裁决收口）：bind 轮 = PR #7（MERGED，25ed0945）+ complete 层
  57m16s PASS（run 33533271304）即终态——契约「bind PR 以 bind 为末 phase」；对既有
  chip 挂载场景 **skeleton/integrate 不派发**（无合法写集、slices 不适用、跨 PR 历史无
  契约语义，回签后拍板关闭），该三轮链保留给未来新 chip 设计。同轮 CI 附带发现的「merge 层
  workload 门禁对 ModelTest e2e 源码零覆盖」已于 2026-09-04 收口为覆盖面契约①（修订链
  78aca34 三处同步 → 89891f4 字面一致 → 0143852 定稿：按**模型写集判定**分级——触及
  `bb-tests/workloads/src/ModelTest/` 才判模型覆盖、无写集整体豁免，三者不齐按「清单声称已绑定 /
  <c> 为缺省 toy」分级而非一律 FAIL）；现行口径以《分阶段验证》§2.2、《分阶段交付》§2.2 与
  `packages/verify-runner/src/prompt.ts`（三处同步）为准，此处仅存修订记录。stage=workload 的 CI 实证
  仍待首个自然 workload PR。

---

## 19. ball 首次自然 E2E：gelu + sigmoid 双 ball（2026-09-03，核验）

> **⚠️ 演练产物，非现状**：本节四支 ball（gelu/sigmoid/tanh，加后续 layernorm）全部为演练而造，
> 已从 fork 清理——sigmoid/tanh 早经 revert（`3ddc323c`/`13d94435`），gelu 经 revert（`5f0abfc0`）
> 后在 PR #14 replay、最终与 layernorm 一并由 **PR #21**（`5ac227dd`）从 fork 移除；内容存
> `quarantine/2026-09-06/`（gelu/layernorm 见其 §1.1–§1.6，sigmoid/tanh 见 §1.8）。funct7
> 56/57/58/69 是演练自取号、已随清理释放，将来产品化须由设计者重新分配。保留价值仅为
> playbook 形态与三项发现的吸收记录。

- **交付**：PR #10（gelu，phase: c-bemu，exact-erf fp32）与 PR #11（sigmoid，
  phase: rtl round 2，Q20 查表 + 2^k 位缩放）均 MERGED（后与 PR #12 一并于 2026-09-03
  14:27 被 revert 出 main——意图已确认 = 用户清理工作树（SESSION-STATE item 23）；本节为形态记录）。ball 插件
  C→bemu→compiler/mlir→RTL 全 playbook 首次自然跑通，写集全在父仓（预判正确）。
- **首轮三项发现的吸收核对**（sigmoid 轮为被测对象）：① compiler 集强制 —
  已吸收（prompt.ts:147/184 明写「交付必做项」+ pb_to_target_registry，audit (e)
  unconditional；会话首轮即带全 5 件套，gelu 确定性失败点未重演）；② audit (e)
  路径 — 已吸收（当时的形态：`ball-audit.ts` 查 `examples/cores/<core>/compiler/src/
CMakeLists.txt` 的 `<CORE>_BALL_COMPILER_DIALECT_DIRS`，真实文件+真实变量名）。
  **〔该接线后于 2026-09-06 再更正〕**现行 `compiler-integration` 项不再以 core 的
  `*_BALL_COMPILER_DIALECT_DIRS` 为判据（该变量现为空集），改按注册表驱动的上游硬检查
  `pb_to_target_registry._ball_compilers` 判 ball 侧两件必做项，见 `ball-audit.ts:1093-1096`
  与本文 §14.4 之 5；
  ③ verilator pk lane（注册≠期望绿）— 已吸收。**〔该口径已于 2026-09-06 更正为「范围裁决」，
  见《分阶段验证》`docs/verify-runner-staged-verification.md` §2.2〕**：verilator pk 不是「上游
  死 lane」这一事实，而是本插件家族的范围裁决——上游非 rushB 的 verilator batch 只跑 elf-tests
  （`check.yaml:156`），pk 仅经 rushB 轮跑到（`:173`），rushB 由 matrix 门控、toy 与 pebble 的
  `enable_rushb` 均为 true（`:65-66,70-71`）；verify-runner 的 merge/complete 两层都不进 rushB
  空间，故不生成 verilator pk。pk stem 照常注册（`ball-align:45` 要求新 ctest 同进 elf 与 pk
  两张清单），只是「是否必须跑绿」不在本判定面内。当时的吸收动作是 c1764fd + 9e9e90d：
  `packages/ball-designer/src/prompt.ts` 的「pk 执行不进验收」段（现行 `:209-215`）+
  `packages/ball-designer/src/tools/ball-audit.ts` 的范围裁决说明段（现行头注 `:58-71`、工具描述
  `:1102-1105`；原写作 `prompt.ts:182` 与 `ball-audit.ts:58,996` 的「dead-lane 提示段」），
  tanh 轮吸收核对通过。
- **新增记账（契约/工具与实物不符）**：
  1. **Archive/upload 步骤属 observability，不是门禁**：判 job 成败时先排除 upload 步骤再看
     `VERDICT:`——本会话 3/3 次「红 job 装绿 VERDICT」的失败步骤均为「Archive session logs」，
     该步骤已随 c1764fd + 9e9e90d 设 `continue-on-error`（$BB 侧 workflow = e55170e5 直推 fork main）。
     根因 = 代理到 results-receiver 间歇 ECONNRESET（undici 直连/经 mihomo 均可复现，curl 双路可达），
     **开放**，代理路由/`no_proxy` 另案（注入契约见《调研文档》§7.3）。
  2. 其余三条已闭环（changelog，细节见下文 tanh 轮）：complete 层三 stage 统一叠加 bemu pk-tests
     batch（覆盖面契约②，PR #12 complete 层双 dispatch 回签 run 33755337726 38m41s /
     run 33868479920 40m51s，均 `VERDICT: PASS`，bemu elf 21/21 + pk 21/21 + verilator elf 20/20）；
     verify-runner 归因措辞纪律；PR 标题逐轮更新 phase 纪律（旧标题由 driver 经 REST API 修正，
     `gh pr edit` 撞 projectCards 弃用 bug）。
  3. 同账号自审批被拒（已知限制复现，phased-delivery §6.4.3）；
  4. 本地 `workload --build` 失败先用 `git status` 排除脏树（本轮 = dirty buddy-mlir 指针残留）——
     CI 干净树上的同命令结果才是代码结论。

- **tanh 轮（2026-09-03 续，一次性修复+重跑收官）**：PR #12 MERGED（终题
  "phase: rtl, round 2"——逐轮标题纪律首次自然兑现），CI 两轮 success
  （run 33715956116 / 33716971165）。吸收修复两 commit：c1764fd + 9e9e90d
  （pk lane 范围裁决说明（原记作「pk 死 lane 警告」，2026-09-06 更正，见上文 ③ 注）、
  逐轮标题纪律、verify-runner 归因措辞纪律、Archive 步骤
  continue-on-error；$BB 侧 workflow = e55170e5 直推 fork main）。残留：
  ECONNRESET 根因另案（guard 未获负向样本——修订后两轮 dispatch upload 均成功，
  待首个自然 FAIL 观察）；complete 层 dispatch 已随上文第 2 条闭环（2026-09-04：
  run 33755337726 / 33868479920，均 pr_number=12 layer=complete，VERDICT: PASS）；ball
  selftest 快照 bump（13→14 balls、42→43 funct7、58=TANH）未及提交——selftest 随后按用户裁决全删（994a78f），本残留作废。
