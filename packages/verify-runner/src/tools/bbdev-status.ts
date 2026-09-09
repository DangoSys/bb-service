/**
 * `buckyball_bbdev_status` reports the state of one submitted bbdev task:
 * lifecycle state, exit code, and the last lines of its output log. An
 * invalid taskId (path separators, traversal) throws; a valid taskId that was
 * never submitted reports state "unknown", and a task whose log file is gone
 * reports an empty `logTail` with the reason in `note` — never an exception.
 * @module dsh-verify-runner/tools/bbdev-status
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import { isValidTaskId, readLogTail, readTaskRecord, taskStatus, type BbdevToolConfig } from './bbdev-common.ts'

/** Build the `buckyball_bbdev_status` tool definition. */
export function defineBbdevStatusTool(config: BbdevToolConfig) {
  return defineTool({
    name: 'buckyball_bbdev_status',
    description:
      '查询已提交 bbdev 任务的状态：state（running/success/failed/cancelled/unknown）+ 退出码 + ' +
      '日志尾部。bbdev script 模式的进程退出码即任务终态（0=success，非 0=failed）。' +
      '只有 state 为 "success" 的任务才允许进入验证流水线下一阶段（与 buckyball MCP 的 ' +
      'trace_id 轮询协议语义一致）；failed 时读 logTail 与仓库 log/ 下仿真日志做归因，' +
      '不要盲目重试。非法 taskId（含路径分隔符 / 穿越）直接抛错；' +
      '从未提交过的合法 taskId 返回 state "unknown"。',
    parameters: {
      taskId: {
        type: 'string',
        required: true,
        description: 'buckyball_bbdev_submit 返回的任务 id',
      },
      tailLines: {
        type: 'integer',
        description: '返回日志尾部行数，默认 50',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      if (!isValidTaskId(args.taskId)) {
        throw new Error(`invalid taskId: ${JSON.stringify(args.taskId)} (must be a single path segment)`)
      }
      const record = await readTaskRecord(config.taskDir, args.taskId)
      const snapshot = taskStatus(record, args.taskId, config.taskDir)
      // A never-submitted taskId has no log at all (its note says so); a record
      // whose log file is gone reports an empty tail plus the reason.
      const logTail = record === undefined ? '' : await readLogTail(snapshot.logPath, args.tailLines ?? 50)
      const notes: string[] = []
      if (snapshot.note !== undefined) notes.push(snapshot.note)
      if (logTail === undefined) notes.push(`log file ${snapshot.logPath} not found`)
      return JSON.stringify(
        {
          taskId: args.taskId,
          state: snapshot.state,
          exitCode: snapshot.exitCode,
          logTail: logTail ?? '',
          logPath: snapshot.logPath,
          note: notes.length === 0 ? undefined : notes.join('; '),
        },
        null,
        2,
      )
    },
  })
}
