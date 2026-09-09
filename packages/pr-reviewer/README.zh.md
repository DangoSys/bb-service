# dsh-pr-reviewer

[English](README.md) | 中文

DeepSeek Harness 插件：Buckyball PR 提交前的代码内容审查者。挂进 dsh 会话后，把阶段名（workload / chip / ball / verify）和 git diff 交给它，它就跑对应的 `review-<stage>` skill——只读检查语法错误、schema 键名错误、引用不存在的文件或符号、写集越界、契约必备字段缺失、明显的逻辑矛盾。它不改代码、不跑构建或仿真，也不产出 CI 验证会话用的 VERDICT。

## 安装

并入 dsh-plugin 仓 `packages/` 后，由仓库根 `tools/scripts/install-all.sh` 自动收编：`pnpm install && pnpm build` 后经 `pnpm dsh plugin --profile web add` 注册进 dsh profile。`repoPath` 在 profile 的 `cordis.patch.yml` 里按本插件 tool id 声明（`.dsh` 的父目录视为 buckyball 仓根）。手动安装：`cd packages/pr-reviewer && pnpm install && pnpm build`。

> `@deepseek-ai/dsh-*` 的 dev 依赖跟随 `next` dist-tag，当前是预发布版（`0.1.2-rc.1`）；不带 `--frozen-lockfile` 安装会解析该 pin 下最新版本，对本包没问题，只要四兄弟插件解析到同一套版本即可。

> 本包目前在 staging（尚未并入 dsh-plugin 仓 `packages/`），devDependencies 因此保持 registry 版本、不指 `link:../../thirdparty/...`；正式并入 `packages/pr-reviewer` 时再换成 link: 写法（`repository.directory` 已按该路径预留）。

## 配置

| 键         | 必填 | 默认 | 含义                                                       |
| ---------- | ---- | ---- | ---------------------------------------------------------- |
| `repoPath` | 是   | —    | 本地 buckyball 仓根绝对路径。diff 之外的事实靠它只读核对。 |

## 用法

在挂了本插件的 dsh 会话里（独立会话，或与被审阶段插件同会话），把 diff 和阶段名交给 agent。playbook 会让 agent 按 `review-<stage>` skill 逐条检查，然后输出一行 verdict 加问题清单（每条带 `file:line` 和理由）。检查定不了的点标「需人工裁决」，不猜。

四份清单以 skill 形式交付——`review-workload`、`review-chip`、`review-ball`、`review-verify`——纯文件（`<name>/SKILL.md`），由 dsh skill provider 自动发现；本插件不含任何 skills 注册代码。

## 安全面

- 纯 prompt 插件：不注册工具、无网络访问、不写文件。
- diff 之外的核对全部只读（`git show` / `git ls-tree` / `grep` / `sed` / `find`），只在 `repoPath` 内。
