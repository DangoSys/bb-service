/**
 * `buckyball_bbdev_cancel` terminates one running bbdev task: SIGTERM to the
 * process group (the detached spawn made bbdev its own group leader, so
 * bbdev's children share it), escalating to SIGKILL after a 5s grace period.
 * Upstream bbdev installs NO signal handler — its backend teardown lives in a
 * Python `finally` block that only runs on normal exit — so backend children
 * that survive the group signal (e.g. iii servers spawned with
 * `start_new_session=True`) may linger until the next bbdev invocation's
 * cleanup. The terminal state is written by the spawn-time `'exit'` listener;
 * cancel only signals and reports.
 * @module dsh-verify-runner/tools/bbdev-cancel
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import { isPidAlive, isValidTaskId, readTaskRecord, recordState, type BbdevToolConfig } from './bbdev-common.ts'

/** Grace period before escalating SIGTERM -> SIGKILL (ms). */
const TERM_GRACE_MS = 5000
/** Additional wait after SIGKILL before giving up (ms). */
const KILL_GRACE_MS = 2000
/** Poll interval while waiting for the process group to die (ms). */
const POLL_MS = 100

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

/** Signal a detached task's process group; ESRCH is tolerated (already dead). */
function signalGroup(pid: number, signal: string): void {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

/** Build the `buckyball_bbdev_cancel` tool definition. */
export function defineBbdevCancelTool(config: BbdevToolConfig) {
  return defineTool({
    name: 'buckyball_bbdev_cancel',
    description:
      '取消一个运行中的 bbdev 任务：对整个进程组发 SIGTERM，约 5s 后仍存活则升级 SIGKILL。' +
      '上游 bbdev 未安装信号处理器，幸存于组级信号的后端子进程（如 iii server）可能残留到下一次 bbdev 调用清理。' +
      '终态由提交时的 exit listener 写入记录：信号死亡即 cancelled（exitCode 128+signum）。' +
      '非法 taskId、pid 已消失但记录无退出码（结果不可判定）、SIGKILL 后仍无终态记录等情况直接抛错；' +
      '从未提交过的合法 taskId 返回 state "unknown"，已结束的任务如实返回其终态。',
    parameters: {
      taskId: {
        type: 'string',
        required: true,
        description: 'buckyball_bbdev_submit 返回的任务 id',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      if (!isValidTaskId(args.taskId)) {
        throw new Error(`invalid taskId: ${JSON.stringify(args.taskId)} (must be a single path segment)`)
      }
      const record = await readTaskRecord(config.taskDir, args.taskId)
      if (record === undefined) {
        // Valid name, never submitted to this taskDir: spec'd "unknown" state.
        return JSON.stringify({ taskId: args.taskId, cancelled: false, state: 'unknown' }, null, 2)
      }
      if (record.exitCode !== undefined) {
        return JSON.stringify(
          {
            taskId: args.taskId,
            cancelled: false,
            state: recordState(record),
            exitCode: record.exitCode,
          },
          null,
          2,
        )
      }
      if (!isPidAlive(record.pid)) {
        throw new Error(
          `task "${args.taskId}" (pid ${record.pid}) is gone but its record has no exit code` +
            ` — outcome unresolvable; inspect ${record.logPath}`,
        )
      }

      // The record going terminal is the single wait criterion: the exit
      // listener (this host's event loop) writes it on death.
      const terminal = async (): Promise<boolean> => {
        const fresh = await readTaskRecord(config.taskDir, args.taskId)
        return fresh !== undefined && fresh.exitCode !== undefined
      }

      // Before the signals: SIGTERM/SIGKILL are the effect, and an abort must
      // not leave a task killed after the caller already gave up.
      exec.signal.throwIfAborted()
      signalGroup(record.pid, 'SIGTERM')
      const termDeadline = Date.now() + TERM_GRACE_MS
      while (Date.now() < termDeadline && isPidAlive(record.pid) && !(await terminal())) await sleep(POLL_MS)
      if (isPidAlive(record.pid)) {
        signalGroup(record.pid, 'SIGKILL')
        const killDeadline = Date.now() + KILL_GRACE_MS
        while (Date.now() < killDeadline && !(await terminal())) await sleep(POLL_MS)
      }

      const fresh = await readTaskRecord(config.taskDir, args.taskId)
      if (fresh === undefined || fresh.exitCode === undefined) {
        throw new Error(
          `task "${args.taskId}" (pid ${record.pid}) did not reach a terminal record after cancel` +
            ` — outcome unresolvable; inspect ${record.logPath}`,
        )
      }
      return JSON.stringify(
        {
          taskId: args.taskId,
          cancelled: fresh.signal !== undefined,
          state: recordState(fresh),
          exitCode: fresh.exitCode,
        },
        null,
        2,
      )
    },
  })
}
