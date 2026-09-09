# 上游 harness monorepo 重构调研：插件写法与环境变量统一

调研日期：2026-09-08。一手来源：本地仓库 `/home/ROXY/code/bb_work/dsh-plugin`（origin = https://github.com/DangoSys/harness）的 `origin/main`（70ae62f，已 fetch）与工作树 `feat/chip-designer-plugin` 分支。全程只读，未 checkout。

## TL;DR

上游 main 已完成大重构：从"每插件一个顶层目录"变为 pnpm monorepo `packages/<plugin>/`，并把 `workload-integration` 收编上游化（v0.2.3）。本地 feat 分支（领先旧 main 230 提交）与上游在 workload-integration 上**深度分叉、必冲突**。插件写法（布局、依赖、tsdown 产物扩展名、构建脚本）与环境变量（根 `.env.example` 集中文档 + envBuilder 化仓库路径）两侧均不一致。结论：**风格应向上游对齐，但必须先解决 workload-integration 的语义合并；`.mjs` outExtensions 与 `.env.example` 是两处需要显式裁决的分叉点**。

## 1. 上游现状（origin/main）

- `packages/` 下 8 包：collaboration、singularity 为 git submodule（内容不在本仓 tree 中），其余 6 包可读：env-builder、env-sidebar、hook-Zulip、hook-github、pr-bot-path、workload-integration。
- manifest 契约由 `tests/unit/packages.spec.ts` 机器校验：包名 `/^@dangosys\/dsh-/`、`main: lib/index.js`、`dsh.bundle.patch: "./cordis.patch.yml"`、patch 内 name 与包名一致。
- 依赖双写：peerDeps `@deepseek-ai/*: "*"` + devDeps `link:../../thirdparty/deepseek-harness/{vendor/cordis,vendor/schemastery,packages/core/tools,packages/core/system-prompt,packages/host/webserver}`。
- tsdown 标准形态（5 包一致）：`entry:['src/index.ts'] / outDir:'lib' / format:['esm'] / target:'es2022' / dts:true / clean:true`，**无 outExtensions**，产物 `lib/index.js`。workload-integration 特例加 `noExternal:['undici'] + alias`。
- 安装流程：根 `tools/scripts/install-all.sh` 六步（export `DSH_HOME=$ROOT/.dsh DSH_PROFILE=web CI=true` → cp `.env` → 根 install → submodule+deepseek-harness build → 逐包 install+build → `pnpm dsh plugin --profile web add packages/*/` → npm 第三方插件）；启动器 `./dsh web`。
- 根 `.env.example`：三段式（Global / dsh-osc / workload-integration），`# [Required]/[Optional]` 标注，含 `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`GH_TOKEN`、`HF_TOKEN`；明确声明"插件只读进程环境，不自行加载 .env"。
- 环境变量消费：全部源码仅 workload-integration `src/tools/model-info.ts` 读 `HF_TOKEN`/`HF_ENDPOINT`；webhook 类不读 env，走 cordis.patch.yml `config:` 段的 secretFile/tokenFile 文件路径。集中 config 模块仅 hook-github 有（`src/config.ts`，schemastery z.object）。
- 代码风格：根 prettier 内联（singleQuote、无分号、trailingComma all、arrowParens avoid、printWidth 120），各包源码一致落地；注释英文，唯一中文是 prompt.ts 模板与 README.zh。

## 2. workload-integration 三方分叉（核心冲突）

公共祖先 `e4d74bd`（add workload-integration bundle #3）。

**上游侧（e4d74bd → packages/workload-integration）**：

- `src/index.ts` 删 `repoPath` 配置项，`inject` 扩为 `['tools','systemPrompt','repos','envBuilder']`，新增 `selectedRepoPath()` 经 envBuilder 运行时解析仓库路径；`Config` 只剩 `fetchTimeoutMs`。
- prompt.ts 小改：加"开始前 `env_ensure_component({name:"buckyball"})`"，步骤重编号；**仍是旧"三处注册"与旧 HANDOFF 口径**。
- tools 签名 `config` 对象 → `repoPath: () => string` thunk；prettier 重排；删 build.sh；main 改 `lib/index.js`（去 outExtensions）；devDeps 改 link:。

**本地侧（e4d74bd → feat 分支）**：

- prompt.ts 大重写（+184 行）：三处注册→**两处注册**（chip 绑定划归 chip-designer bind 轮）、硬编码离散期望值 + fail-hard 两级判据、**证据清单模板（verify-runner 契约：stage/chip 必填、phase 即 PRE-FAIL、--model 声明行规则）**。
- workload-audit.ts 大改（+254 行）：参数 `referenceArtifact` → `expectedSource`/`reproduceCommand`/`expectedSourceTracked`，新增 .gitignore 命中与四类必建文件检查。
- index.ts 保留 `repoPath: z.string().required()`；tsdown 加 `.mjs` outExtensions；devDeps 用 `next` 系版本范围；repository.url 改 `harness.git`。

**冲突面**：① repoPath 契约（config 必填 + build.sh 写 patch vs envBuilder 动态解析）互斥；② prompt.ts 同段落双改；③ audit 参数字段不兼容；④ 产物扩展名与 devDeps 形态均冲突。可保留上游 envBuilder 架构 + 本地 prompt/audit 语义，代价是把本地所有 `config.repoPath` 调用点换成上游 thunk 形态。

## 3. 本地其余插件盘点

ball-designer、chip-designer、verify-runner、hello、dsh-task-dag、dag-sidechat(-ui) 均为**上游未覆盖的本地特有插件**。风格：

- 5 个 TS 插件 tsdown 一致含 `outExtensions: () => ({ js: '.mjs', dts: '.d.mts' })`，与上游 `.js/.d.ts` 相反。
- cordis.patch.yml 4 个 buckyball 插件同构（英文注释头 + `- insert:` 单条目），基本符合上游形态；id 均无 `tool-` 前缀（上游也仅 workload-integration 一例用 `tool-`）。
- 全仓 src 仅 5 处 `process.env`：workload model-info.ts（代理族 + HF_TOKEN + HF_ENDPOINT）、verify-runner bbdev-common.ts:341（PATH）。无集中 config 模块、无 `.env.example`。
- 构建：每插件 `scripts/build.sh` post-hook（4 份逐字同步、仅 TOOL_ID 不同）+ 根 `scripts/install-all.sh`（自述 experimental，走 registry 而非 link:）。
- 语言：TS 注释全英文；README.md 英文 + README.zh.md 中文；例外是 build.sh 与根 README 正文为中文。

## 4. 差异清单与建议

### 建议统一（低风险、对齐上游机器契约）

1. **布局迁移到 `packages/<plugin>/`**：上游 `packages.spec.ts` 已把包名/patch/main 契约测试化，feat 分支合回 main 时这是硬门槛。本地 repository.directory 也未加 `packages/` 前缀，需一并修正（上游自身 repository.url 仍写 `dsh-plugin.git`，与根 README 不一致——以 harness.git 为准）。
2. **devDeps 改 link: thirdparty + peerDeps `"*"`**：消除 registry `next`/rc 版本漂移（hello/workload-integration 的 404、prerelease 不满足 `*` 等历史坑全部消失），并删各包 `pnpm-workspace.yaml` 补丁。
3. **根 `.env.example`**：采纳上游三段式，收编本地实际消费的变量（HF_TOKEN/HF_ENDPOINT/代理族、GH_TOKEN、DEEPSEEK_*）。这是"环境变量统一"的正确落点——上游哲学是**进程环境单一来源、插件不加载 .env、密钥类走 cordis config 文件路径**；本地除 model-info.ts 外无 env 消费，统一成本极低。
4. **prettier 对齐**（120 列、无分号、单引号）与 `tools/scripts/install-all.sh` 六步流程；删 per-plugin build.sh 与根 experimental install-all.sh。
5. **`prepare: pnpm run build` 删除**（上游已删，且它是 lockfile 漂移源之一）。

### 需要显式裁决（两侧都有理由）

6. **outExtensions `.mjs` vs `.js`**：上游 6 包全用 `lib/index.js`，且 packages.spec.ts 校验 main 存在；本地约定（记忆：project_memory 工程惯例）要求 `.mjs`。本地插件 `type: "module"` + main 指 `.mjs` 与指 `.js` 语义等价，迁就上游只需改 package.json 两行 + tsdown 一行。**建议跟上游**，同步修订 project_memory 中 tsdown 惯例。
7. **repoPath：config 必填 vs envBuilder 动态解析**：上游架构更优（多环境、无 patch 注入），但依赖 env-builder/env-sidebar 生态；本地 verify-runner/chip-designer 的 CI 链路（bb-verify、CI Stage 步骤）目前按 config.repoPath + build.sh upsert 契约运行。**建议采纳上游 thunk 形态作为合并目标**，作为独立工作项排期，不在风格统一那一步顺手改。
8. **prompt.ts / workload-audit.ts 语义合并**：本地"两处注册 + 证据清单契约 + fail-hard 判据"是 verify-runner 三面一致性（verify-runner-staged-verification.md / phased-delivery.md / prompt.ts 字面一致）的锚点，上游仍是旧三处口径。合并时**语义以本地为准、架构以上游为准**，并把上游新增的 `env_ensure_component` 引导句融入本地 prompt。

### 不必动

9. 双语 README（上游仅 workload-integration 有 README.zh，本地全有——本地是超集，保留）。
10. dsh-task-dag / dag-sidechat(-ui)：第三方/实验性质，暂不纳入统一范围。

## 5. 建议执行顺序

1. feat 分支先完成当前 E2E 交付（记忆约束：全链路验证通过前不向 DangoSys 提 PR）。
2. 以 origin/main 为新基线 rebase/重放：先做 §4.1–6 的风格统一（机械改动，可脚本化验证 packages.spec.ts + prettier + build）。
3. 再做 §4.7–8 的 workload-integration 语义合并（envBuilder 化 + prompt/audit 保留本地契约），这是唯一需要设计评审的一步。
4. 最后把 ball/chip/verify-runner 迁入 `packages/` 并跑通 `tools/scripts/install-all.sh` 全流程。
