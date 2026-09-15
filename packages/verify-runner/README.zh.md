# dsh-verify-runner

[English](README.md) | 中文

DeepSeek Harness 插件：CI 触发的 Buckyball PR 验证。headless dsh 会话（`dsh --profile headless`）
加载本插件，经 `buckyball_bbdev_submit` / `buckyball_bbdev_status` / `buckyball_bbdev_cancel`
三件套运行白名单内的 bbdev 命令，解读结果，并用 `gh` 把结构化 PASS/FAIL 报告回贴到 PR。

三件套是官方 bbdev CLI 默认 script 模式的薄封装：进程退出码即任务终态（0=成功，非 0=失败）。
任务以 detached 方式运行，输出重定向到每任务一个的日志文件；`status` 轮询状态机并返回日志
尾部；任务记录或日志缺失、进程消失但没有终态记录时直接抛错。命令白名单是 bbdev 自身 `WORKFLOW_COMMANDS` 的子集，唯一事实源是
`src/tools/bbdev-common.ts` 的 `BBDEV_COMMANDS` 常量（摘要串见 `BBDEV_ALLOWED`）。验证 playbook
（判定块消费、工具纪律、回贴契约）在 `src/prompts/core.prompts.ts`；命令序列与 probe 机制背景经
`ci-verification-guide` skill 按需加载。

按架构约定，coding 侧插件（chip-designer 等）不携带任何执行工具：验证在 CI 触发的独立会话里
完成，coding agent 的上下文里不出现仿真轮询与日志回读。

## 安装

```sh
cd packages/verify-runner && pnpm install && pnpm build   # 产出 lib/
```

调用会话的 cwd 必须是 buckyball 检出根。

## 配置

- `taskDir`（可选）：每任务 `<taskId>.log` / `<taskId>.json` 登记目录；默认
  `<tmpdir>/dsh-verify-runner`。
- `bbdevRunner`（可选）：bbdev 可执行文件覆盖（供测试 stub 使用）。否则直接执行 `PATH` 上的
  `bbdev`（cwd = 调用会话的 cwd）；可执行文件不存在时直接报错，宿主须预先提供执行环境。

## 安全面

- 调用会话的 buckyball 检出全程只读：插件从不写入，CI 侧另有会话前后 tracked diff 比对门禁。
- 只有 `BBDEV_COMMANDS` 内的命令会被接受，其余在 spawn 前拒绝。`firesim` / `bebop-p2e` / `ip` /
  `uvm` / `yosys` / `dc` 及旧 `verilator`/`vcs` 前门有意关闭。
- 唯一的写路径是 `gh` 的 PR 评论/审查（结论回贴）。

## CI 物料

`ci/bb-verify.yml`、`ci/runner-setup.md`、`ci/bootstrap-persistent-root.sh` 是 fork/本机部署物料
（非上游交付物）；`ci/settings.ci.yaml` 是 CI 侧 LLM provider 配置模板。接 runner 前先读
`ci/runner-setup.md`。

## 验证

- `pnpm test`：跑 `scripts/selftest-deterministic.mjs`——五个确定性判定脚本的 fixture 单测，
  全在 tmpdir 内，不碰真仓库、不需要 `BB` 检出。
