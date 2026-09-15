/**
 * `buckyball_bbdev_submit` submits one whitelisted bbdev workflow task and
 * returns immediately: the task runs detached with its output redirected to a
 * per-task log file, and polling happens through `buckyball_bbdev_status`.
 * @module dsh-verify-runner/tools/bbdev-submit
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import { readdirSync } from 'node:fs'
import {
  BBDEV_ALLOWED,
  isPidAlive,
  isValidTaskId,
  launchBbdevTask,
  readTaskRecord,
  repoPathOf,
  type BbdevToolConfig,
} from './bbdev-common.ts'

/** The `--chip <c>` argument of an args string; `undefined` when absent. */
function chipOfArgs(args: string): string | undefined {
  const match = [...args.matchAll(/(?:^|\s)--chip(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/g)].at(-1)
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined
}

/**
 * Same-chip serialization, enforced: one running task per chip build tree.
 * Scans the task registry for a running record whose `--chip` matches the
 * new request and throws with the conflicting taskId — the playbook's
 * serial-submission rule is a hard constraint, not advice.
 */
async function assertNoSameChipRunning(config: BbdevToolConfig, repoPath: string, chip: string): Promise<void> {
  let entries: string[]
  try {
    entries = readdirSync(config.taskDir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    const taskId = entry.slice(0, -'.json'.length)
    if (!isValidTaskId(taskId)) continue
    const record = await readTaskRecord(config.taskDir, taskId)
    if (record.repoPath !== repoPath || record.exitCode !== undefined || chipOfArgs(record.args) !== chip) continue
    if (!isPidAlive(record.pid)) {
      throw new Error(`task ${record.taskId} for chip "${chip}" has no terminal record; inspect ${record.logPath}`)
    }
    throw new Error(
      `chip "${chip}" already has a running bbdev task (${record.taskId}, pid ${record.pid})` +
        ' — same-chip submissions are serial: poll it to a terminal state first',
    )
  }
}

/** Build the `buckyball_bbdev_submit` tool definition. */
export function defineBbdevSubmitTool(config: BbdevToolConfig) {
  const submitting = new Set<string>()
  return defineTool({
    name: 'buckyball_bbdev_submit',
    description:
      '提交一个 bbdev 工作流任务（官方 CLI script 模式的薄封装）并立即返回，不等待完成。' +
      'command/operation 必须在白名单内：' +
      BBDEV_ALLOWED +
      '（firesim/bebop-p2e/ip 本期不开放；kernel 仅开放 build）。args 是一个整体字符串，' +
      '由 bbdev 内部 shlex 解析（例如 "--chip toy"）；不要预拆分，参数合法性由 bbdev 自己校验。' +
      '无子参数的操作（config install）省略 args。' +
      '任务输出写入返回的 logPath；随后必须用 buckyball_bbdev_status 轮询（建议间隔 30s+），' +
      '只有 state "success" 才能进入验证流水线下一阶段。用 buckyball_bbdev_cancel 取消任务。' +
      '同一 chip 同时只允许一个运行中任务：重复提交同 chip 会被拒绝（先轮询前一个到终态）。',
    parameters: {
      command: {
        type: 'string',
        required: true,
        description: 'bbdev 工作流命令，如 "bebop-bemu"、"workload"、"compiler"',
      },
      operation: {
        type: 'string',
        required: true,
        description: '该命令下的操作，如 bebop-bemu 的 "batch"/"sim"、workload 的 "build"',
      },
      args: {
        type: 'string',
        description:
          '子参数整体字符串（bbdev 内部 shlex 解析），如 "--chip toy --test elf-tests --clean-before"。' +
          '只有 args-free 操作（config install）才省略本参数——workload clean/tohex 在上游都要求 --chip，' +
          '缺子参数由 bbdev 自己报错（任务 exit 2），不在工具侧兜底',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // Before the spawn: after launchBbdevTask a cancel can no longer undo
      // the detached task, and aborting here would orphan it (no taskId ever
      // returned).
      exec.signal.throwIfAborted()
      const subArgs = args.args ?? ''
      const repoPath = repoPathOf(exec)
      const chip = chipOfArgs(subArgs)
      const submission = chip === undefined ? undefined : `${repoPath}\0${chip}`
      if (submission !== undefined && submitting.has(submission)) {
        throw new Error(`chip "${chip}" already has a submission in progress`)
      }
      if (submission !== undefined) submitting.add(submission)
      try {
        if (chip !== undefined) await assertNoSameChipRunning(config, repoPath, chip)
        exec.signal.throwIfAborted()
        const { record, recordPath } = await launchBbdevTask(
          { ...config, repoPath },
          {
            command: args.command,
            operation: args.operation,
            args: subArgs,
          },
        )
        return JSON.stringify(
          {
            taskId: record.taskId,
            logPath: record.logPath,
            pid: record.pid,
            command: record.command,
            operation: record.operation,
            args: record.args,
            startedAt: record.startedAt,
            recordPath,
          },
          null,
          2,
        )
      } finally {
        if (submission !== undefined) submitting.delete(submission)
      }
    },
  })
}
