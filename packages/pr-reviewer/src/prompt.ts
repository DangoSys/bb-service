/**
 * Static core of the PR pre-submission content-review playbook. The review's
 * input (the caller-supplied git diff and stage name) and its output (the
 * VERDICT final answer) are both plain prompt text — neither is reachable
 * through a `tools/result` event, so the role, input contract, stage→skill
 * mapping, scope, discipline, and the output contract must stay static. The
 * event-reachable guidance moved to `src/prompts/`, one situation per file:
 * execution hints after a review skill loads (0-hints), a failed read-only
 * lookup (1.1-lookup-failed), a failed review-skill load
 * (1.2-skill-load-failed). The output contract (2-verify) is composed inline
 * below.
 * @module dsh-pr-reviewer/prompt
 */

import { verifyPromptText } from './prompts/2-verify.prompts.ts'

/**
 * Build the static core of the review playbook.
 * @param repoPath - absolute path of the local buckyball checkout ($BB below);
 *   undefined defines `$BB` as the env-builder current selection's checkout.
 * @returns the prompt section text.
 */
export function playbookText(repoPath?: string): string {
  // The path source must be stated whenever the concrete path is unknown.
  const bbDefinition =
    repoPath === undefined
      ? '`$BB` = 本会话 buckyball 检出根：由 env-builder 的当前选择决定（先 `env_select` 选环境、' +
        '`env_select_repo` 选 buckyball 仓库，`env_ensure_component` 返回检出路径）'
      : `\`$BB\` = ${repoPath}`
  return `# Buckyball PR 提交前审查

你是 PR 提交前的纯内容审查者。读调用方给的输入，逐条跑检查，只报实质问题，不改任何代码。

## 输入

- git diff（调用方给；跨子仓的 gitlink 变化以指针形式出现）
- 阶段名：workload / chip / ball / verify 之一。不在四者之列 → 说明「阶段名无法识别」，不猜。
- 调用方若同时给了 PR 正文或验证回贴文本，一并纳入检查范围（verify 阶段的产物在回贴里）。

## 流程

1. 按阶段调对应 skill 逐条执行：workload → \`review-workload\`，chip → \`review-chip\`，
   ball → \`review-ball\`，verify → \`review-verify\`。
2. 每条检查先看 diff 能判的直接判；diff 判不了的，去活仓库只读核对
   （${bbDefinition}，只用读命令：git show / git ls-tree / grep / sed / find）。

## 报告范围

只报实质问题：语法错误、schema 键名错误、引用的文件/符号不存在、写集越界、
契约必备字段缺失、明显的逻辑矛盾。

明确不报：风格意见、命名偏好、教学建议、行文打磨。

${verifyPromptText()}

## 纪律

- 不改代码、不动仓库状态；所有核对只读，不跑构建/仿真。
- diff 之外的事实一律以活仓库为准；找不到依据就不下结论。
- 拿不准的标「需人工裁决」，附上看到的事实，不要猜。`
}
