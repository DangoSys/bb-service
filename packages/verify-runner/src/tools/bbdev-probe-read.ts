/**
 * `buckyball_bbdev_probe_read` — read-only metadata for one probe round's
 * trace artifact (`<logDir>/bdb.ndjson`, written line-flushed by bemu so a
 * budget-cancelled prefix stays readable). Reports byte size, the file's mtime
 * (round correlation, same fact the junit reader exposes) and event tallies:
 * itrace (ball-op completions, bebop ffi.rs), mtrace split into
 * mvin (`event:"read"`) and mvout (`event:"write"`). The trace is tallied
 * STREAMING, one line at a time — perf rounds are becoming the norm and a
 * full-trace bdb.ndjson is hundreds of MB then, so slurping it would put the
 * whole file in the plugin's own memory for a handful of counters. The
 * zero-event grading
 * itself stays in the playbook (checklist-declared ball placement + zero
 * events → FAIL「ball 未执行」, otherwise PASS with a morphology note); this
 * tool only supplies the numbers. Alongside them it returns `analysisText` —
 * the analysis step's own report (`<logDir>/analysis.txt`, written by the
 * analysis script at `bbdev/api/steps/bebop/bemu/scripts/bemu_analysis.py`) — so the
 * verdict quotes the analyser verbatim instead of paraphrasing it; a missing
 * report is `null` plus an explicit note, never an empty string. A missing log
 * dir or trace file throws — that is the「probe log-dir 未找到」FAIL
 * attribution, never a silent zero.
 * @module dsh-verify-runner/tools/bbdev-probe-read
 */

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { isAbsolute, join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Event tallies of one bdb.ndjson. */
export interface BdbTally {
  lines: number
  itraceEvents: number
  mvinEvents: number
  mvoutEvents: number
}

/** One line of the trace → the counters it feeds. */
function countLine(tally: BdbTally, line: string): void {
  if (line === '') return
  tally.lines++
  if (line.includes('"type":"itrace"')) tally.itraceEvents++
  else if (line.includes('"type":"mtrace"')) {
    if (line.includes('"event":"read"')) tally.mvinEvents++
    else if (line.includes('"event":"write"')) tally.mvoutEvents++
  }
}

/**
 * Tally one bdb.ndjson ON DISK, one line at a time. Perf rounds are becoming
 * the norm, and a full-trace `bdb.ndjson` is hundreds of MB at that point —
 * reading it whole into a string would allocate the entire file (plus its
 * UTF-16 internals) in the plugin's own process.
 */
async function tallyBdbNdjsonFile(path: string, signal?: AbortSignal): Promise<BdbTally> {
  const tally: BdbTally = { lines: 0, itraceEvents: 0, mvinEvents: 0, mvoutEvents: 0 }
  const lines = createInterface({
    input: createReadStream(path),
    // A trace line is a JSON object with no embedded newlines, so a very long
    // line means a broken writer — let it through and let the counts speak.
    crlfDelay: Infinity,
    ...(signal === undefined ? {} : { signal }),
  })
  for await (const line of lines) countLine(tally, line)
  return tally
}

/** Build the `buckyball_bbdev_probe_read` tool definition. */
export function defineBbdevProbeReadTool() {
  return defineTool({
    name: 'buckyball_bbdev_probe_read',
    description:
      '读取一轮 probe 的 bdb.ndjson 元数据：{字节数, mtime（与本轮次对时）, 行数, itrace 事件数, ' +
      'mvin/mvout 事件数}（大文件按行流式统计，不整读进内存），' +
      '并附 analysisText（<log-dir>/analysis.txt 原文，缺失时为 null 并加 analysisNote 注明——' +
      '性能结论以该原文为准，不得凭记忆改写）。' +
      'itrace 仅在 ball-op 触发、mtrace 仅在 mvin/mvout——全标量 host fallback 形态产空流是物理事实。' +
      'log-dir 或 bdb.ndjson 不存在直接抛错（归因「probe log-dir 未找到」），不按零事件处理。',
    parameters: {
      logDir: {
        type: 'string',
        required: true,
        description: '仿真 log-dir 绝对路径（由 buckyball_bbdev_probe_logdir 唯一定位后传入，本工具不自行 glob/猜）',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      if (!isAbsolute(args.logDir)) {
        throw new Error(`logDir must be an absolute path, got: ${JSON.stringify(args.logDir)}`)
      }
      const file = join(args.logDir, 'bdb.ndjson')
      const stat = statSync(file) // ENOENT 原样上抛：probe log-dir 未找到
      // analysis.txt is the analysis step's product: present after a successful
      // `bebop-bemu --analysis`, absent when the step never ran (or failed).
      const reportPath = join(args.logDir, 'analysis.txt')
      const hasReport = existsSync(reportPath)
      return JSON.stringify(
        {
          path: file,
          bytes: stat.size,
          // mtime times the trace against the round that produced it — the same
          // round-correlation fact the junit reader exposes.
          mtime: stat.mtime.toISOString(),
          ...(await tallyBdbNdjsonFile(file, exec.signal)),
          analysisPath: hasReport ? reportPath : null,
          analysisText: hasReport ? readFileSync(reportPath, 'utf8') : null,
          ...(hasReport
            ? {}
            : {
                analysisNote: `analysis.txt 不存在（${reportPath}）：analysis 步骤未跑或未产出报告；回贴不得引用其数据`,
              }),
        },
        null,
        2,
      )
    },
  })
}
