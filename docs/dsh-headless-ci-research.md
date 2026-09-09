# dsh headless / CI 调用能力调研

调研日期：2026-08-29。一手来源：本地仓库 `/home/ROXY/code/deepseek-harness`（dsh 框架本体）与 `/home/ROXY/code/bb_work/dsh-plugin`（插件仓库）。

## TL;DR

1. **能。** dsh 有官方一次性 headless 入口：`dsh --profile headless "<task>"` —— 创建一个新的持久化会话、执行任务、把最终回答打到 stdout 并按结果退出（`completed` → 0，否则 1），不开端口、不需要浏览器或 TTY（`apps/cli/README.md:13`，`apps/cli/reference/README.md:30`）。
2. 插件可以编程化装进 headless profile（默认路径 = 手动分步）：各插件目录 `pnpm install && pnpm build` 后，在 deepseek-harness 仓根执行 `dsh plugin --profile headless add <pkg>`（bundle 声明 `"dsh": {"bundle": {"patch": ...}}` 即自动加入组合层）；也可用 `--patch <file>` 做单次覆盖。`tools/scripts/install-all.sh` 为一键脚本（现形态自己 `cd` 进 `thirdparty/deepseek-harness` 子模块执行 `pnpm dsh`，不再要求 `DSH_HARNESS_ROOT`；固定注册进 `web` profile），不作为默认路径。
3. 认证靠环境变量 `DEEPSEEK_API_KEY`（或 `$DSH_HOME/.env`），天然适合 CI secrets。
4. workflow 引擎**没有**外部触发 API：`ctx.workflowEngine.start()` 在产品代码里只被模型侧工具（`tool-workflow`、`tool-ralph`）调用。外部编排只能通过"给 headless 任务写 prompt 让模型调用 workflow 工具"或自写 Consumer 插件实现。
5. 除 CLI 外还有三条自动化通道：TypeScript SDK（stdio JSON-RPC 子进程）、Python SDK（PyPI 含打包运行时）、ACP automation server（stdio JSON-RPC）。三者都接受自定义 cordis 组合，均可用于 CI。
6. 官方仓库自己的 GitHub Actions 已在 CI 里跑 headless（真实 API e2e + keyless 快照回放），是最直接的先例。

---

## 1. 启动方式清单（已证实，除注明外均有源码/文档支持）

### 1.1 `dsh --profile headless "<task>"` —— 产品级一次性入口 ✅

- 命令语法：`apps/cli/src/args.ts:64-72`（帮助文本）、`apps/cli/README.md:12`：「Run one fresh persisted session, print the final answer, and exit」。
- 行为契约（`apps/cli/reference/README.md:30`）：创建一个全新的持久化 Agent，提交任务，等待静默（quiescence），flush Session 后取最后一条非空 assistant 文本打印到 stdout；`turn/end` 为 `completed` 退出码 0，否则 1；出错时往 stderr 写错误码和消息；**不挂 ApiProxy/Host/HTTP server/Web runtime，不开监听端口**，成功时 stderr 为空。
- 实现：`packages/bundle/headless/src/index.ts:96-134`（`run()`：等 Loader 全部就绪 → `agents.create()` → `agent.followup()` 提交任务 → `whenIdle()` → 打印 → `ctx.appExit` 请求退出）。
- headless profile 首次使用自动从内置模板初始化（base + headless 两个 bundle）：`apps/cli/reference/README.md:13`。
- 从 npm 装：`npx @deepseek-ai/dsh --profile headless "..."`（发布包内含 `@deepseek-ai/dsh-headless` 依赖，`apps/cli/package.json:42`；README.md:21 的 `npx ... web` 同理）。从源码跑：`pnpm dsh --profile headless "..."`（`AGENTS.md:78`）。

### 1.2 `dsh web` / `dsh --profile web` —— 长驻 HTTP 服务（浏览器 UI）

- 默认 `http://127.0.0.1:3080`，`--no-open` 不拉浏览器（README.md:20-23；`apps/cli/reference/README.md:67-77`）。
- 其 `/api` 是 Typert RPC 网关，供自家浏览器 Client 使用（`docs/api-gateway.md:5`），**没有面向外部自动化的公开 REST 文档**。作为 CI 接口属于"可行但未公开承诺"——未找到外部消费方先例。

### 1.3 TypeScript SDK：`@deepseek-ai/dsh-sdk-client`（驱动 stdio JSON-RPC 子进程）✅

- `packages/sdk/README.md:5`：「driving a Harness runtime from another process」。
- 高层 API：`DeepSeekHarness({ launch: { command, args }, provider, model, maxTokens })`，`harness.run('say hi')` 返回 `{ sessionId, finalResponse, events, notifications }`（`packages/sdk/client/README.md:11-26`）。低层 `HarnessClient` 有 `prompt()`/`subscribe()`（同文件 28-34 行）。
- 运行时端：`dsh-jsonrpc-agent` bin（`packages/examples/jsonrpc-demo/README.md`），由 `DSH_CORDIS_CONFIG` 或位置参数指定外部 `cordis.yml` —— **组合完全由调用方提供**，这是"自带插件组合"的编程入口。stdin EOF/SIGTERM 退出 0（同文件 13-15 行）。
- 服务端插件契约：`packages/sdk/server/README.md`（`initialize` 是就绪边界；`session/prompt` 返回 `{messageId}`；stdout 只走 JSON-RPC 帧）。

### 1.4 Python SDK：`deepseek-harness-sdk`（PyPI）✅

- `python/sdk/README.md:18-23`：`with DeepSeekHarness() as harness: harness.run("Say hi.")`。默认启动同版本 `deepseek-harness-runtime-bin` 打包好的单文件运行时；传 `cordis="path/to/cordis.yml"` 可换自定义插件组合（同文件 27-41 行：「To run a plugin composition of your own, keep the `@deepseek-ai/dsh-sdk-jsonrpc-server` entry in the config and pass the Cordis config path」）。
- 继承 `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` 环境变量（同文件 5-8 行）。

### 1.5 ACP automation server（Agent Client Protocol over stdio）✅

- `packages/acp/acp/README.md:5`：「Automation-only ACP server over JSON-RPC stdio」；方法面：`session/new`、`session/prompt`、`session/cancel`、`session/update`、`session/request_permission`（同文件 22-31 行）。定位是"程序化客户端的互操作传输，不是 UI"（`packages/acp/README.md:5`）。
- 仓库内可跑组合：`pnpm run demo:acp`（`AGENTS.md:80`；`packages/acp/acp/README.md:44`），示例在 `examples/acp-agent`。

### 1.6 不存在的东西（已证实没有）

- 没有 `dsh run "prompt"` 这类子命令：launcher 语法只有 `--profile` / `web` / `plugin` / `--dump-config` 四种（`apps/cli/src/args.ts:112-181`）。
- 没有 workflow CLI / HTTP 触发端点（见第 3 节）。

## 2. 以编程方式指定插件 / profile（cordis 组合）✅

dsh 的一切都是插件（README.md:7），组合机制是 **profile = bundle patch 层的有序栈**：

- 一个 profile 目录 = `package.json`（含 `dsh.profile.bundles` 有序列表）+ `cordis.patch.yml`（用户层）。组合顺序：各 bundle 的 patch（按 `dsh.profile.bundles` 顺序）→ profile 的 `cordis.patch.yml` → 家目录 `$DSH_HOME/cordis.patch.yml` → `--patch` 覆盖层（`apps/cli/README.md:32-39`；`apps/cli/src/profile-boot.ts:121-151`）。
- 装插件 = `dsh plugin --profile <name> add <pkg>`：转调 pnpm 装进 profile 目录，之后把声明了 `"dsh": {"bundle": {"patch": "./cordis.patch.yml"}}` 的依赖自动并入层栈（`apps/cli/reference/README.md:43`）。本仓库 `hello/package.json` 的 `"dsh": {"bundle": ...}` 段和 `hello/cordis.patch.yml`（`- insert: - id: hello ...`）就是最小样例。
- headless bundle 自身的组合内容：`packages/bundle/headless/cordis.patch.yml`（coding persona、关 HMR、code-runtime worker、`headless-startup` + `headless-runner` 两行）。
- **单次运行覆盖**：`dsh --profile headless --patch ./extra.yml "task"`，不改 profile 落盘内容（`apps/cli/src/args.ts:132`；reference README:9）。
- 完全自定义组合（不走 profile 体系）：给 SDK 运行时一个外部 `cordis.yml`（`examples/jsonrpc-agent/cordis.yml` 是完整范例：sdk-jsonrpc-server + llm-deepseek + bash + agent-spine + JSONL 持久化 + subagent 等）。
- agent preset（每个会话的 agent 级组合）：`packages/preset/README.md`——一个 preset 目录含 `agent.cordis.yml`，挂载在 agent scope 下。注意 **headless bundle 不组 preset roster**，agent 直接读全局层（`packages/bundle/headless/src/index.ts:107-110` 注释）；要在 headless 用 preset 需要自行扩展。

## 3. workflow / subagent 编排机制与外部触发（重点遗留问题）

### 机制（已证实）

- workflow seam：`ctx.workflowEngine`（Service Definition `packages/workflow/workflow`），Provider 是 worker-thread 引擎，Consumer 是模型侧工具 `tool-workflow`（通用动态 workflow）与 `tool-ralph`（固定策略 Ralph）（`packages/workflow/README.md:7-13`；`docs/subsystems/workflow.md:5-9`）。
- 启动请求 `WorkflowStartRequest` = `{ script, meta, args, parent }`：`script` 是模型写的编排脚本（可 `agent()` 拉子代理，`parallel()`/`pipeline()` 组合子），`parent` 必填（`docs/subsystems/workflow.md:15-37`）。
- 持久化：Consumer 把 `tool-workflow/run-start` / `run-end` 等记录投影进父会话日志（`docs/subsystems/workflow.md:122-126`），事件 `workflow/*` 为 observe-only。
- subagent seam：`ctx.subagents` 多 provider 注册表（in-process / ACP / Codex / Claude Code / dsh-sdk），模型侧 `tool-subagent` 等（`packages/subagent/README.md:7-21`）。

### 能否从外部（脚本/CI）触发一个 durable workflow？

**已证实：没有直接外部入口。** 产品源码中 `ctx.workflowEngine.start()` 的调用方只有两个模型侧工具（`packages/workflow/tool-workflow/src/index.ts:284`、`packages/workflow/tool-ralph/src/index.ts:447`）；SDK/ACP/CLI 协议面均无 "start workflow" 方法（`packages/sdk/server/README.md` 的方法面只有 initialize/session·prompt 等；`packages/acp/acp/README.md:22-31` 同理）。

**可行的间接路径（均已被代码支持）：**

1. **经模型中转**：headless 任务 prompt 指示模型调用 workflow 工具（例：`dsh --profile headless "用 workflow 并行跑这三个验证：…"`）。workflow 的持久化记录落在会话日志里，可用 session-query 读回。这是"单次 CI 任务里做编排"的现成方案。
2. **自写 Consumer 插件**：在自己的 bundle 里 inject `workflowEngine`，启动时（或监听某个触发）直接 `ctx.workflowEngine.start({ script, meta, parent })`——引擎、持久化、cap 全复用。代码结构上这是文档预留的扩展点（`docs/subsystems/workflow.md:13`：「specialized consumers may also select …」）。
3. SDK/ACP 层面：对 SDK 会话 `prompt()` 一段让模型跑 workflow 的指令，通过 `session.event` 通知流观察 `workflow/*` 事件（SDK 会转发所有 durable fact，`packages/sdk/server/README.md:25`）。

## 4. headless 运行的认证 / 输入 / 输出 ✅

**认证**

- 凭据解析顺序：继承的环境变量 → `$DSH_HOME/.credentials.yaml` → 调用目录 `.env` → `$DSH_HOME/.env`（`apps/cli/reference/README.md:89`）。CI 里 `export DEEPSEEK_API_KEY`（可选 `DEEPSEEK_BASE_URL`）即可；官方 e2e CI 正是把 secret 映射成该环境变量（`.github/workflows/e2e.yml:91-93`）。
- 本仓库 `.env.example` 的 `DEEPSEEK_API_KEY` / `HF_TOKEN` / `GH_TOKEN` 同样走环境变量路径；手动路径下把键写入 `$DSH_HOME/.env` 即可——已存在时手动合并、勿整文件覆盖（data-loss guard，`tools/scripts/install-all.sh:24-28` 亦是跳过并告警、仅缺位时拷贝）。

**输入**

- 任务文本 = `dsh --profile headless` 的第一个位置参数（`apps/cli/reference/README.md:28`）；缺失或全空白是 usage error（`packages/bundle/headless/README.md:7`）。多行 prompt 可用 `"$(cat prompt.md)"` 方式传入。
- SDK 路径：`DeepSeekHarness.run(input)` / Python `harness.run(...)` / `session/prompt` JSON-RPC。

**输出 / 结果取回**

- 退出码：`completed` → 0，其他 `turn/end` reason → 1；错误码和消息写 stderr（`apps/cli/reference/README.md:30`；`packages/bundle/headless/src/index.ts:129-133`）。
- stdout：最后一条非空 assistant 文本（`packages/bundle/headless/README.md:7`）。
- 会话记录落盘：base bundle 用 JSONL 持久化到 `$DSH_HOME/sessions`（`packages/bundle/base/cordis.patch.yml:98-101`，`root: !!js dshHomePath('sessions')`）；`$DSH_HOME` 默认 `~/.dsh`（`packages/settings/settings-file/src/index.ts:24`）。CI 里可设 `DSH_HOME=$RUNNER_TEMP/...` 隔离并按需归档。
- 程序化读回：`ctx.sessionQuery`（`packages/session-query/README.md`）提供可信读取/血缘/搜索；Web 有 `/export` ZIP（session-log-export）。SDK 路径直接拿结构化 `RunResult{ events, notifications }`。

## 5. CI / 自动化调用先例（已证实）

dsh 仓库自身（`.github/workflows/`）：

- **真实 API e2e**：`.github/workflows/e2e.yml` 在 GitHub Actions 跑 `pnpm run test:e2e`，前置检查把 `DEEPSEEK_API_KEY_EXTERNAL` secret 映射为 `DEEPSEEK_API_KEY`（89-120 行）。
- **keyless 快照回放**：`pnpm run test:snapshot` 在 CI 门禁里跑（`docs/testing.md:12`）：ACP 场景启动真实 automation-server 示例回放录制会话；headless 场景通过 `examples/headless-agent/tests/fixtures/headless-driver.ts` 的 JSONL driver 跑（`examples/headless-agent/README.md:18`）。
- **发布形态验收**：`apps/cli/tests/built-bin.e2e.ts:370-386` 用 mock LLM server 跑发布版 `dsh --profile headless` 并断言 stdout/退出码；`apps/cli/tests/headless-shutdown.e2e.ts` 验证信号关停。配套 `packages/test-support/llm-mock-server` 提供无 key 模型。
- **Python SDK**：CI 的 `python-runtime` job 跑打包单文件运行时的快照（`docs/testing.md:49`）。

本仓库（dsh-plugin）：安装先例 = §7.1 手动分步命令（各插件 `pnpm install --config.auto-install-peers=false && pnpm build`，再在 harness 根 `dsh plugin --profile headless add <dir>`）。`tools/scripts/install-all.sh` 为一键脚本：`pnpm dsh` 只从 deepseek-harness 仓根解析（`deepseek-harness/package.json:141`），故脚本现形态自己 `cd` 进 `thirdparty/deepseek-harness` 子模块再执行（`:62-64`，不再要求 `DSH_HARNESS_ROOT`）；插件按 `PACKAGES` 显式枚举（`packages/` 下四个，`:49-54`）逐个 `pnpm install && pnpm build` 后一次性注册进 `web` profile，旧版「目录 glob 收到 dsh-task-dag 等含未发布私包依赖的子目录会在 registry 404 上失败」的问题随之消失。**未找到**任何已存在的 GitHub Actions workflow 在 CI 中调用 dsh（dsh-plugin 仓库无 `.github/`）。

## 6. 若现成入口不满足，最小改造路径

按改动量从小到大：

1. **零改动**：`dsh plugin --profile headless add <各 bundle>` + `dsh --profile headless "$(cat task.md)"`。插件组合、认证、退出码、stdout 全部现成。workflow 编排通过 prompt 指示模型调 `workflow` 工具。
2. **小改动（推荐用于结构化输出）**：写一个薄 bundle 复用 `headless-runner` 的模式（`packages/bundle/headless/src/index.ts:96-134` 即模板：inject `agents`/`agentDefaultModel`/`sessions`，自己定义输出生成），或加一个 Consumer 插件直接调 `ctx.workflowEngine.start()`（第 3.2 条）。
3. **中改动**：用 TS SDK / Python SDK 起子进程 + 自定义 `cordis.yml`（含自有插件），拿完整 `events`/`notifications` 结构化事件流。适合需要流式观测、多轮、并行 session 树的 CI。
4. 不建议：驱动 `dsh web` 的内部 `/api`（Typert RPC 面向自家浏览器 Client，无外部契约承诺，`docs/api-gateway.md`）。

## 7. 本机实测配方（2026-09-02 复测）

`pnpm dsh --profile headless "<task>"` 可用（cwd=harness 根 `/home/ROXY/code/deepseek-harness`，`DSH_HOME=/home/ROXY/code/bb_work/buckyball/.dsh`），当且仅当 PATH 解析到的 node 构建兼容 `node-addon-require-builtin`：本机 `/home/ROXY/.local/node/bin/node` v24.20.0 实测通过（真实调用 `buckyball_ball_index` 返回 12 balls，exit 0）；buckyball flake `result/bin` 的 v24.18.0 确定性失败 4/4。机制（`vendor/loader/src/internal.ts:108-131`）：internal 有两级来源——先查 execArgv 的 `--expose-internals` 旗标，无旗标则加载可选 peer 依赖 `node-addon-require-builtin`；该 addon 在 v24.18.0 上抛 `unsupported: Unsupported/no-getter (x64 sysv getter is not a recognized this->field accessor)`——不是 ABI 差异（24.18 与 24.20 的 `process.versions.modules` 同为 137），是 addon 对 node 构建的 getter 检查。internal 缺失时 `vendor/loader/src/config/tree.ts:154-159` 把裸导入锚到 harness 树：08-31 遗留的 `harness/node_modules/@dangosys/dsh-workload-integration` 符号链接恰好满足解析路径（不可依赖），新装的 `@dangosys/dsh-ball-designer` 报 ERR_MODULE_NOT_FOUND——失败签名即此，也解释了「只砸新装插件」。

两个附带结论：`pnpm dsh plugin --profile headless list` / `add`（对已装插件幂等重装）在任何 node 下都通过——`plugin` 子命令转调 pnpm，不 boot 插件树；`TSX_TSCONFIG_PATH` 非必要——cwd=harness 根时 tsx 自动就近发现 tsconfig.json，实测不设该变量 boot 成功。

### 7.1 完整命令

```sh
# 0) 起步前确认 node 准入：v24.20.0 是唯一准入判定（实测通过；flake result/bin 的 v24.18.0 不通过）
node --version   # 须命中 /home/ROXY/.local/node/bin/node v24.20.0
export DSH_HOME=/home/ROXY/code/bb_work/buckyball/.dsh

# 1) 构建插件（各插件目录；四插件同法）
cd /home/ROXY/code/bb_work/dsh-plugin/packages/ball-designer
pnpm install --config.auto-install-peers=false --no-frozen-lockfile   # auto-install-peers 会去拉私包 @deepseek-ai/dsh-type-meta（404）
pnpm --config.verify-deps-before-run=false build   # 旗标必须在脚本名之前，放后面会被当脚本参数吞掉、校验照跑报 lockfile mismatch；产物 lib/index.mjs + lib/index.d.mts

# 2) 安装进 headless profile（cwd = harness 根；要求 PATH 有裸 pnpm——spawnSync('pnpm')，
#    非交互 shell 需显式 export；任何 node 均可，plugin 子命令不 boot 插件树）
cd /home/ROXY/code/deepseek-harness
pnpm dsh plugin --profile headless add /home/ROXY/code/bb_work/dsh-plugin/packages/ball-designer

# 3) 声明式配置 repoPath：$DSH_HOME/profiles/headless/cordis.patch.yml（user patch layer，
#    应用在所有 bundle 层之后；id-targeted patch 原地合并 bundle insert 行）：
#   - id: tool-ball-designer
#     config:
#       repoPath: /home/ROXY/code/bb_work/buckyball

# 4) 起 headless 任务（任务文本为位置参数）
pnpm dsh --profile headless \
  "Call the buckyball_ball_index tool once, then report its complete output verbatim, then finish."
```

PATH 的 node 未达唯一准入判定（v24.20.0）时改用直起（走 `internal.ts:110` 的 execArgv 旗标分支，与 node 构建无关；cwd 仍须 = harness 根）：

```sh
node --expose-internals --import /home/ROXY/code/deepseek-harness/node_modules/tsx/dist/esm/index.mjs \
  apps/cli/src/bin.ts --profile headless "..."
```

与启动路径无关的配套事实：

- config 由 **user patch layer**（`$DSH_HOME/profiles/<name>/cordis.patch.yml`，或机器级 `$DSH_HOME/cordis.patch.yml`）的 id-targeted patch 提供——`vendor/include/src/index.ts:121-124` 原地替换 `target.config`（整体替换，非深合并）→ schemastery 按插件 `Config` schema 校验（`vendor/cordis/src/fiber.ts:50`）→ `apply(ctx, config)`。四插件 `repoPath` 均为 `z.string().required()`，缺失在 load 时抛 `ValidationError`，无兜底无默认。
- repoPath 写入通路：历史上各插件的 `scripts/build.sh` hook 会在 `DSH_HOME`/`DSH_PROFILE` 已导出时对 profile 的 `cordis.patch.yml` 按插件 id 幂等 upsert——**该 hook 已随 packages/ 迁移移除（现 `pnpm build` 只是 tsdown），步骤 3 的手动声明由此变为必需**；`tools/scripts/install-all.sh` 现形态（Step 5，`:59-64`）只做 `pnpm dsh plugin --profile web add` 批量注册，不再写 repoPath。附：`:24-28` 对已存在的 `$DSH_HOME/.env` 跳过并告警、仅在其不存在时拷贝（data-loss guard），key 合并需手动。
- 任务涉及 HF 拉取时需 `export HF_ENDPOINT=https://hf-mirror.com`（`huggingface.co` 本机不可达；model-info.ts 原生支持，裸主机值拼 URL 不成立）；向 `$DSH_HOME/.env` 追加键值之前确保文件末字节为 `\n`——该文件按行解析，缺尾换行会把新键拼进上一行。

未测清单（复测时 harness 本地树 HEAD=`b150a551b8`，2026-08-21）：watch-only HMR 无旗标下的行为；node 直起在非 harness 根 cwd；步骤 1 的两个 `--config.*` 旗标（沿用 2026-08-31 口径）；`npx @deepseek-ai/dsh` 发布形态的 addon 依赖面；`TRANSPORT: Connection error` 的精确打印点。

### 7.2 权限与传输（2026-09-02 gelu E2E 实测）

- **越界写必须放开权限**：designer 类任务要写启动目录之外的路径（如 `$BB=/home/ROXY/code/bb_work/buckyball`）必须 `DSH_PERMISSION_MODE=danger-full-access`。headless 默认 `workspace-write` preset（`packages/interaction/permission-presets/src/index.ts:158-186`），workspace 根=调用目录（`apps/cli/reference/README.md:81`）；越界写被拒（`packages/fs/tool-fs/src/sandbox.ts:111-126`，模型侧收到 `FS_SANDBOX_DENIED`），一次性 escalation 无审批通道、fail-closed。实证：gelu 会话 1 做完全部工作停在交付前（step 86）。
- **会话可能死于 LLM 传输错误**：stdout 末行 `dsh: TRANSPORT: Connection error`，exit 1（TRANSPORT 是 `packages/llm/llm/src/retry-policy.ts:18-23` 的可重试分类名）。driver 检测：`$DSH_HOME/sessions/<cwd-key>/session-<uuid>/session.jsonl.zstd` 停更；处置：以四要素 FAIL 报告起新会话续跑（gelu 会话 2 即此法完成）。

### 7.3 代理注入契约

- **唯一持久代理 = mihomo-hk `127.0.0.1:17900`**（用户自有进程，mixed 端口 http+socks5）；一切配置只写这一个地址——`7890/7891/7892/27890` 是共享机上其他租户的监听，不得写入任何配置。git 全局 `http.proxy=17900` 已落盘。
- 会话自主交付（push + `gh pr create`）需要环境注入，**不改 mission 文本、不注入源码**：

```sh
# 启动 headless 前注入环境（gh 的 Go http 不认 ALL_PROXY=socks5h，只认 https_proxy）
export https_proxy=http://127.0.0.1:17900 http_proxy=http://127.0.0.1:17900
export no_proxy=localhost,127.0.0.1   # 会话内 bbdev submit 等本机 HTTP 不能走代理
```

- **`no_proxy` 必带 `localhost,127.0.0.1`**：bbdev 的 motia worker 与 iii 之间走本机
  `ws://127.0.0.1:<port>` / `http://127.0.0.1:<port>`，缺该变量时这些连接被代理劫持、握手失败，
  provision 报 `Routes failed to register`（2026-09-02 gelu E2E 实证）。
- `gh` 认证态（`~/.config/gh/hosts.yml`）由子进程共享，无需重复登录，只缺代理 env。
- `https_proxy` 对 HF 镜像下载（`HF_ENDPOINT=https://hf-mirror.com`）无副作用，可同环境共存。
- CI runner 侧配置在 `actions-runner/.env`，已统一为 17900 + `no_proxy=localhost,127.0.0.1`；该文件在 Listener 启动时读取，改动后须 `systemctl --user restart github-actions-runner` 并确认旧 Listener 进程真实退出。

## 对 CI 验证 agent 方案的启示

- **首选路径**：GitHub Actions job 里手动分步——各插件目录 `pnpm install --config.auto-install-peers=false && pnpm build`，再在 deepseek-harness 仓根 `pnpm dsh plugin --profile headless add <dir>` 逐个注册（`tools/scripts/install-all.sh` 仅一键参考——它注册进 `web` profile 而非 headless，不作默认路径）→ `DEEPSEEK_API_KEY: ${{ secrets... }}` → `pnpm dsh --profile headless "验证任务 prompt"`。退出码即成败信号，stdout 即报告，`$DSH_HOME/sessions` 的 JSONL 可作 artifact 归档。无需自建 harness。
- **隔离**：每个 CI job 设独立 `DSH_HOME`（默认 `~/.dsh` 在 runner 上会被复用），避免 profile/会话串扰。
- **无 key 门禁**：仿照官方 `test:snapshot` 思路，用 `llm-mock-server` 或录制回放做 keyless PR 门禁，把真实 API 冒烟放到有 secret 的 job（`e2e.yml` 的 preflight 模式：key 缺失宁可 fail 也不假绿）。
- **编排（DAG/多 agent 验证）**：短期用 headless prompt 驱动 workflow 工具；若要在 CI 里确定性触发固定 DAG（不经过模型），需要写一个小 Consumer 插件直接调 `workflowEngine.start()`——这是目前唯一"外部触发 durable workflow"的正道，框架已把引擎、持久化、并发上限都做好了。
- **注意 headless 的限制**：只跑一次任务、无交互追问（`packages/bundle/headless/README.md:19`）；不组 preset roster，要 per-session 组合需自己扩展（`packages/bundle/headless/src/index.ts:107-110`）；approval/permission 默认 `workspace-write` preset（`apps/cli/reference/README.md:83`），workspace 根=调用目录、越界写 fail-closed，需写启动目录之外的路径时设 `DSH_PERMISSION_MODE=danger-full-access`（§7.2）。

---

### 来源状态说明

- "已证实"条目均标注了本地文件路径+行号。
- 官方 GitHub 仓库（https://github.com/deepseek-ai/deepseek-harness）本次未查阅——本地 clone 信息已充分；npm 包 `@deepseek-ai/dsh` 的发布与 README.md:21 的 `npx` 指引一致，视为已证实。
- "未找到"：dsh-plugin 仓库内调用 dsh 的 CI workflow；web `/api` 的外部自动化文档；workflow 的外部触发 API/SDK 方法。
