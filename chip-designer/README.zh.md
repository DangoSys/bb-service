# dsh-chip-designer

[English](README.md) | 中文

DeepSeek Harness 插件：把一个新 Buckyball chip 从「适配性论证」带到开出 PR。它注入一份分阶段的 chip lead playbook，外加**三个严格只读的工具**——chip 索引、core/ball 索引与 chip 审计。这是瘦身版插件：**不含任何执行工具**。agent 不跑构建 / 仿真、不轮询任务、不回读仿真日志；交付终点是一次 `gh pr create`，验证发生在独立的 dsh 会话里（由 CI 触发的 verify-runner 插件），结果以 PR 评论回流。上下文隔离正是架构动机：coding agent 的上下文里不出现构建与仿真的噪音。

## 安装

插件由仓库根的 `scripts/install-all.sh` 自动收编：所有 `package.json` 带 `"dsh": { "bundle": ... }` 字段的子目录会依次 `pnpm install && pnpm build`，经 `pnpm dsh plugin --profile <profile> add` 注册进 dsh profile，然后执行各自的 `scripts/build.sh` 钩子。该钩子在 `DSH_HOME` 为 `<buckyball>/.dsh` 时，把 `repoPath`（`.dsh` 的父目录即 Buckyball checkout）写进 profile 的 `cordis.patch.yml`。手动安装：`cd chip-designer && pnpm install && pnpm build`。

## 配置

| 键 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `repoPath` | 是 | — | 本地 Buckyball checkout 的绝对路径。所有只读工具都被限制在该目录内。 |

## 工具

三个工具全部严格只读（仅用 `node:fs/promises`，所有路径都解析并限制在 `repoPath` 内，路径穿越直接拒绝）。

- `buckyball_chip_index` — 无参数。返回 `{ repo, chipCount, chips[] }`；每个 chip 含 `name` / `nameMatchesDir`、`compilerCore`（core 目录、manifest 的 `compiler` 键、compiler 目录存在性）、`bemu` / `bemuCore` / `bemuTile` 运行时路径与存在性，以及解析后的拓扑（`nTiles`、逐 tile 展开的 `[[cores]]` / `[coreTemplate]` include）。用于阶段 0 适配性论证与阶段 1 拓扑参考。
- `buckyball_core_ball_index` — 无参数。返回 `{ repo, coreCount, cores[], crossBalldomainFunct7Reuse[] }`；每个 core 含 `kind`、`compilerKey` 与各 balldomain 变体的 ball 注册表（`ballId` / `ballName` / `ballClass` / `inBW` / `outBW` + ISA 行的 `funct7` / `mnemonic`），并预计算每个 balldomain 的 `funct7Duplicates`（同一 balldomain 内的 funct7 重复 = 新 ball 编码分配的一票否决）。用于 core 选型与 funct7 冲突预检。
- `buckyball_chip_audit` — `{ chip, strict? }`（`chip` 必填，单段路径名；`strict` 默认 `true`）。对 `examples/chips/<chip>/` 做只读终检；返回 `{ chip, dir?, strict, result: "ACCEPT" | "REQUIRES FIX", checks: [{ id, pass, level?: "warn", detail }] }`（整体 result 只由各项 pass 决定——WARN 项视为通过，不阻断 ACCEPT）。检查项：`chip-toml`（name 必须等于目录名）、`compiler-core`、`bemu-manifest`、`topology-configs`（nTiles == 展开后 tile 数、include 链完整）、`custom-configs-scala`、`sim-target-configs`（Verilator/P2E 配置类名跨全部 chip 全局唯一，且须有 canonical 的 `Buckyball<Chip>VerilatorConfig` / `P2E<Chip>Config` 类）、`workloads-cmake`（`chip-workloads-build` target，自身定义或委托到其他 chip 的 workloads 树）、`regression-batch`（六个 workloads TOML 存在、tests 非空、stem 命名——无条件检查：新 chip 按骨架清单必须携带）、`emu-multicore`（声明 `bemuTile` 时要求 chip 级 emu crate）。闸门按 §10 字面语义、面向**新 chip**：骨架参照 chip `toy`/`pebble` ACCEPT；早于本闸门的参照 chip 如实 REQUIRES FIX 并给出精确原因（poly/goban/multi-rocket 无回归树；goban/multi-rocket 为变体命名）。chip 目录缺失返回 `REQUIRES FIX` 而不是报错。`strict=false` 只做一件事（探索文档 §13 裁决 1）：core manifest 无 `compiler` 键时 `compiler-core` 降级为 pass + `level: "warn"`——rocket 类 core 没有 compiler 包、无法被 `bbdev compiler --build` 构建；其余检查项在两种模式下判定相同。

## 交付模型（无执行工具）

注入的 playbook（`buckyball:chip-designer` system-prompt 分节，`order: 61`）驱动六个带闸门的阶段。playbook 刻意保持为单一 system-prompt 分节（约 8k 字符）；曾考虑按 archetype 拆分但被否决——没有上下文的 agent 无法预先选择 archetype：

0. 适配性论证——逐个说明现有 chip 为何不满足本次 workload；单核充分性证据链（PMCTRACE / perfetto / PPA）；证据表明单核不足且超出能力范围时，带证据宣布构建失败而不是硬上。
1. 拓扑与命名——优先单 tile；用 `buckyball_core_ball_index` 选 core；balldomain 内 funct7 冲突 = 一票否决；副本数按 stage 相对延迟比例。
2. 图切分（仅多 stage / 多核）——buddy-mlir 的 `import_model.py` + 每模型 `partition_strategy.py` + `verify_layer_partition.py` 产 `partition_manifest.json`；每 slice 一份锁定的 `contract.toml`；shape mismatch = error。
3. 骨架——`examples/chips/<chip>/` 下的单核 9 项文件清单（多核追加项同规格）；闸门是 `buckyball_chip_audit` 自查全绿。
4. 派发——每 core 类型一份 brief（mission、指向 `contract.toml` 的锁定契约、DoD、non-goals）。
5. 集成、交付与验证循环——先拿到 `buckyball_chip_audit` 的 `ACCEPT`；本插件自身不执行任何东西。交付 = 总结 + `gh pr create`，**PR 描述必须含「证据清单」**（改了哪些 ball / workload / 注册文件、预期应跑哪些测试——从 CI 对齐的命令序列里按改动选子集，顺序语义：slice 单测 → sharedMem 两两 → E2E）。构建与仿真随后在 CI 触发的 verify-runner 会话里执行。

### 如何读验证报告

验证结果以 **PR 评论**回流：

- **PASS** = `gh pr review` 通过 + 证据；任务收尾。
- **FAIL** = 一份结构化失败报告（失败命令、日志 tail、疑似归因、nextest JUnit 解析）；下一轮按报告定位修复 → push 更新 PR → 等待下一轮验证，循环直到 PASS。归因决策树入口：bemu 过 / RTL 挂 → RTL 问题；bemu 挂 → 先修语义。

## 安全与副作用

- 三个工具对 Buckyball 仓库严格只读：仅用 `node:fs/promises`，所有路径都解析并限制在 `repoPath` 内（路径穿越直接拒绝）；不 spawn 任何进程、不写任何文件。
- 不新增运行时依赖；只读工具所需的 TOML 由仓库内手写的最小解析器（`src/tools/toml-mini.ts`）处理。
- 执行类命令（`bbdev` 的 submit/status/cancel 等）属于独立的 **verify-runner** 插件，本插件刻意不涉及；ball-designer / core-designer 插件同样另行派发。
