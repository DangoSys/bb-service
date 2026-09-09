/**
 * `buckyball_bbdev_probe_logdir` — read-only locator for the ONE simulation
 * log-dir of a probe round. The playbook forbids guessing the analysis
 * step's `--log-dir` (「probe 轮 log-dir 回填」); this tool IS that discipline
 * as behaviour: it globs `<repoPath>/log/*-<chip>-*-bemu-<stem>` (the layout
 * the bemu sim writes), drops every candidate whose directory mtime is not
 * later than `simStartedAt` (the round's own sim task started earlier than
 * any directory it produces — older rounds' leftovers are excluded by time,
 * not by name), and returns the absolute path ONLY when exactly one
 * candidate survives. Zero candidates and multi-candidate ambiguity both
 * throw, listing every glob-matched candidate with its mtime: no newest-
 * wins pick, no fallback path, never a silent zero. The thrown attribution
 * matches the playbook's「probe log-dir 未找到」FAIL wording, so the verifier
 * backfills the placeholder from a returned value or stops with a fact —
 * the unbackfilled-placeholder submit guard in `bbdev-common` stays the
 * belt for a session that ignored this tool.
 * @module dsh-verify-runner/tools/bbdev-probe-logdir
 */

import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isValidTaskId, type BbdevToolConfig } from './bbdev-common.ts'

/** Escape regex metacharacters in a model-supplied, id-validated segment. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** One glob-matched directory candidate: absolute path + ISO mtime. */
interface LogDirCandidate {
  dir: string
  mtime: string
  mtimeMs: number
}

/** `path (mtime)` line for the ambiguity / zero-candidate error bodies. */
function describe(candidate: LogDirCandidate): string {
  return `${candidate.dir} (mtime ${candidate.mtime})`
}

/** Build the `buckyball_bbdev_probe_logdir` tool definition. */
export function defineBbdevProbeLogdirTool(config: BbdevToolConfig) {
  return defineTool({
    name: 'buckyball_bbdev_probe_logdir',
    description:
      'probe 轮 analysis 步骤 --log-dir 的唯一定位入口（只读）：在 <repoPath>/log/ 下按' +
      ' glob `*-<chip>-*-bemu-<stem>` 匹配仿真 log 目录，再按目录 mtime 必须晚于 simStartedAt' +
      ' 过滤掉更早轮次的遗留（simStartedAt 取本轮 sim 任务记录里的 startedAt）。' +
      '恰好唯一候选才返回 {logDir, mtime}——回填 analysis 步骤的 --log-dir 占位符只能用它；' +
      '零候选（本轮 sim 未产出目录）与多候选（mtime 过滤后仍有歧义）都直接抛错并列出全部' +
      ' glob 匹配候选 + mtime——不得猜、不取最新、不兜底，归因「probe log-dir 未找到」。',
    parameters: {
      chip: { type: 'string', required: true, description: '本轮的 chip（取 CI 注入值）' },
      stem: { type: 'string', required: true, description: '本轮 probe 的 binary stem（与 sim 步骤 --binary 同值）' },
      simStartedAt: {
        type: 'string',
        required: true,
        description:
          '本轮 sim 任务的 startedAt（ISO-8601，取 submit/status 返回/记录）；mtime 不晚于它的候选按更早轮次遗留剔除',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      for (const [name, value] of [
        ['chip', args.chip],
        ['stem', args.stem],
      ] as const) {
        if (!isValidTaskId(value)) {
          throw new Error(
            `buckyball_bbdev_probe_logdir: ${name} must be a single safe path segment` +
              ` ([A-Za-z0-9][A-Za-z0-9._-]*, no traversal), got: ${JSON.stringify(value)}`,
          )
        }
      }
      const sinceMs = Date.parse(args.simStartedAt)
      if (Number.isNaN(sinceMs)) {
        throw new Error(
          `buckyball_bbdev_probe_logdir: simStartedAt must be a parseable ISO-8601 timestamp` +
            ` (the round's sim task startedAt), got: ${JSON.stringify(args.simStartedAt)}`,
        )
      }
      // The glob `*-<chip>-*-bemu-<stem>` anchored at both ends; `*` may match
      // empty, exactly as the shell glob in the plan notes does.
      const pattern = new RegExp(`^.*-${escapeRegExp(args.chip)}-.*-bemu-${escapeRegExp(args.stem)}$`)
      const logRoot = join(config.repoPath, 'log')
      let names: string[]
      try {
        names = readdirSync(logRoot)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new Error(
            `probe log-dir 未找到：glob ${logRoot}/*-${args.chip}-*-bemu-${args.stem} 零候选——` +
              ` log 根目录不存在（${logRoot}）；本轮 sim 从未创建过 log-dir。`,
          )
        }
        throw error
      }
      const candidates: LogDirCandidate[] = []
      for (const name of names) {
        if (!pattern.test(name)) continue
        const dir = join(logRoot, name)
        const stat = statSync(dir)
        if (!stat.isDirectory()) continue
        candidates.push({ dir, mtime: stat.mtime.toISOString(), mtimeMs: stat.mtimeMs })
      }
      candidates.sort((a, b) => a.mtimeMs - b.mtimeMs)
      const format = (list: LogDirCandidate[]) => list.map(describe).join('\n')
      if (candidates.length === 0) {
        throw new Error(
          `probe log-dir 未找到：${logRoot} 下无目录匹配 *-${args.chip}-*-bemu-${args.stem}` +
            `（simStartedAt ${args.simStartedAt}）——本轮 sim 未跑到创建 log-dir，或 log 已被清理；不猜路径。`,
        )
      }
      const fresh = candidates.filter(c => c.mtimeMs > sinceMs)
      if (fresh.length === 0) {
        throw new Error(
          `probe log-dir 未找到：glob 匹配 ${candidates.length} 个目录，但 mtime 都不晚于 simStartedAt` +
            ` ${args.simStartedAt}（更早轮次的遗留，本轮 sim 的 log-dir 尚未产出）；候选：\n${format(candidates)}`,
        )
      }
      if (fresh.length > 1) {
        throw new Error(
          `probe log-dir 歧义：mtime 晚于 simStartedAt ${args.simStartedAt} 的候选有 ${fresh.length} 个，` +
            `工具不代 pick（不取最新、不兜底）；候选：\n${format(fresh)}` +
            `\n（同 chip 串行守卫下出现多新鲜候选，说明有轮次未经本工具链写入 log/，或 simStartedAt 取早了。）`,
        )
      }
      return JSON.stringify(
        {
          chip: args.chip,
          stem: args.stem,
          simStartedAt: args.simStartedAt,
          logDir: fresh[0].dir,
          mtime: fresh[0].mtime,
        },
        null,
        2,
      )
    },
  })
}
