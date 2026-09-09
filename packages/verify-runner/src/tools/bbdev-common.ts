/**
 * Shared implementation for the bbdev execution trio (`buckyball_bbdev_submit`,
 * `buckyball_bbdev_status`, `buckyball_bbdev_cancel`).
 *
 * The trio is a thin wrapper over the official buckyball bbdev CLI
 * (`<repo>/bbdev/bbdev`, a Python script). Its workflow invocation shape is
 * `bbdev <command> --<operation> '<sub-args string>'`: the sub-argument string
 * is parsed *inside* bbdev with shlex (`_parse_sub_args` in
 * `<repo>/bbdev/bbdev`), so it MUST reach the CLI as ONE argv element —
 * passing it pre-split errors with "must be quoted as one string". We therefore
 * always spawn `[command, '--' + operation, argsString]` with `shell: false`
 * and never build a shell string. Sub-argument validation is bbdev's job (a
 * missing sub-argument fails the task with exit 2); only the whitelist is
 * checked locally. Line numbers are intentionally not referenced anywhere in
 * this module: the bbdev submodule pointer moves, and a line claim is only
 * true at the pin it names.
 *
 * bbdev script mode (its default) boots its own iii+motia backend, POSTs the
 * one task, polls it to a terminal state, and tears the backend down; the
 * *process exit code is the task's terminal state* (0 = success, 1 = task
 * failure, 2 = argument error). Operations that take no sub-argument
 * (`config --install`, whose WORKFLOW_COMMANDS value is `True`) are spawned
 * WITHOUT the empty sub-argument element — an empty argv tail makes argparse
 * bail with "unrecognized arguments" (exit 2). Tasks run detached in their own
 * session/process group so cancellation can signal the whole group;
 * stdout+stderr share one log-file descriptor so their output interleaves in
 * write order. The spawn-time `'exit'` listener is the ONLY writer of the
 * terminal state (`exitCode`/`signal`/`finishedAt`) and writes nothing it
 * cannot project; the lifecycle state itself is never stored — it is derived
 * on read.
 * @module dsh-verify-runner/tools/bbdev-common
 */

import { spawn } from 'node:child_process'
import { accessSync, closeSync, constants, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { open, readFile, type FileHandle } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { join } from 'node:path'
import { constants as osConstants } from 'node:os'

// ── Whitelist (subset of bbdev's own WORKFLOW_COMMANDS — the full set lives
// in the tree at `bbdev/bbdev`; this is the deliberately hardcoded subset) ──

/**
 * Whitelisted bbdev workflow commands. `firesim`, `bebop-p2e` and `ip`
 * (op `generate`/`replace`) exist upstream but are deliberately NOT open;
 * `verilator`/`vcs` stay closed in favor of the `bebop-*` front door.
 * `config install` is open because the upstream chip-check chain runs it ahead
 * of `compiler build` — it is the only producer of `chip.pb`, so a plan that
 * builds anything without it is not the upstream chain.
 * `kernel build` is open because upstream pairs it with the model workload
 * build in regression.yml (`workload --build '--chip <c> --model <m>'`
 * then `kernel --build` with the same args), and the bind leg is graded against
 * that chain. The pairing is NOT a probe prerequisite: the bind round's `--pk`
 * sims do not consume the kernel product — `--pk` is bemu's in-process proxy
 * kernel, the `fw_payload` image has exactly one consumer upstream, the
 * `bebop-p2e` lane, and that lane is the one deliberately left closed here.
 * `bbdev kernel --build` also accepts only the models in the kernel lane's own
 * `KERNEL_MODELS` set (enforced by `kernel_model()` in the kernel step source),
 * so the plan emits this step for those models and skips it (with a note) for
 * the rest — the kernel whitelist is read from the tree, never mirrored here.
 * `uvm`/`yosys`/`dc` are absent from the code side: the playbook never opened
 * them. On `uvm` specifically — `uvm --run` IS a live upstream gate in
 * regression.yml and is deliberately outside THIS verification surface because
 * it needs VCS/urg.
 */
const BBDEV_COMMANDS: Readonly<Record<string, readonly string[]>> = {
  config: ['install'],
  compiler: ['build'],
  workload: ['clean', 'build', 'tohex'],
  kernel: ['build'],
  'bebop-bemu': ['sim', 'analysis', 'batch'],
  'bebop-verilator': ['clean', 'verilog', 'build', 'sim', 'run', 'batch'],
}

/**
 * Whitelisted operations that take NO sub-argument string (their
 * WORKFLOW_COMMANDS value is `True` upstream). For these the sub-argument argv
 * element is omitted — passing `''` makes bbdev's argparse exit 2.
 */
const BBDEV_ARGS_FREE: ReadonlySet<string> = new Set(['config install'])

/** `command: op, op; ...` summary for rejection messages and tool descriptions. */
export const BBDEV_ALLOWED = Object.entries(BBDEV_COMMANDS)
  .map(([command, operations]) => `${command}: ${operations.join(', ')}`)
  .join('; ')

/** True when the operation takes no sub-argument string upstream. */
function isArgsFreeOperation(command: string, operation: string): boolean {
  return BBDEV_ARGS_FREE.has(`${command} ${operation}`)
}

/**
 * An UNBACKFILLED plan placeholder: `bbdev_plan` writes the probe analysis step
 * as `--log-dir <PROBE-LOG-DIR:<stem>>` because only the sim's terminal status
 * tells where the trace landed, and the verifier replaces that token with the
 * ONE candidate `buckyball_bbdev_probe_logdir` returns before submitting. Submitting the token as-is means the
 * replacement never happened, and bbdev would take `<PROBE-LOG-DIR:s1>` as a
 * literal directory — a guaranteed, misattributed failure. Shape: an uppercase
 * TAG, a colon, then anything, inside angle brackets.
 */
const UNBACKFILLED_PLACEHOLDER = /<[A-Z][A-Z0-9-]*:[^>]*>/

/** Validate a submit request against the whitelist; everything else throws. */
function validateBbdevRequest(command: string, operation: string, args: string): void {
  const operations = Object.hasOwn(BBDEV_COMMANDS, command) ? BBDEV_COMMANDS[command] : undefined
  if (operations === undefined) {
    throw new Error(
      `bbdev command "${command}" is not whitelisted (firesim/bebop-p2e/ip are not open).` +
        ` Allowed — ${BBDEV_ALLOWED}`,
    )
  }
  if (!operations.includes(operation)) {
    throw new Error(
      `bbdev operation "${operation}" is not available for command "${command}" (allowed: ${operations.join(', ')}).` +
        ` Allowed — ${BBDEV_ALLOWED}`,
    )
  }
  // Args-free operations (`config --install`) take NO sub-argument string:
  // bbdev's argparse has no place for it. Silently dropping a supplied string
  // would hide a model mistake, so it is an error instead.
  if (isArgsFreeOperation(command, operation) && args.trim() !== '') {
    throw new Error(
      `bbdev ${command} --${operation} takes no sub-arguments (it is boolean upstream);` +
        ` got ${JSON.stringify(args)}. Submit it with args omitted.`,
    )
  }
  // Placeholder discipline is checked HERE, at the tool boundary, so the
  // attribution stays with the tool that could detect it: the session gets a
  // reject naming the token it left unfilled instead of a bbdev-level failure
  // against a directory named `<PROBE-LOG-DIR:...>`.
  const placeholder = args.match(UNBACKFILLED_PLACEHOLDER)
  if (placeholder !== null) {
    throw new Error(
      `bbdev ${command} --${operation} args contain an unbackfilled plan placeholder ${JSON.stringify(placeholder[0])}` +
        ` (占位符未回填): ${JSON.stringify(args)}. Resolve the value first (probe steps:` +
        ` buckyball_bbdev_probe_logdir({chip, stem, simStartedAt}) is the only entry — it returns` +
        ` the one log-dir of this round or throws) and replace` +
        ` ONLY that token — never rewrite the rest of the command.`,
    )
  }
}

/**
 * Single path segment, no traversal: model-supplied taskIds touch the
 * filesystem under taskDir.
 */
export function isValidTaskId(taskId: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(taskId) && !taskId.includes('..')
}

// ── Task registry layout ──

/** Lifecycle state of one submitted bbdev task. */
type TaskState = 'running' | 'success' | 'failed' | 'cancelled' | 'unknown'

/** On-disk task metadata (`<taskId>.json`). */
interface BbdevTaskRecord {
  taskId: string
  /** bbdev workflow command, e.g. `workload`. */
  command: string
  /** bbdev operation, e.g. `build`. */
  operation: string
  /** Sub-argument string as submitted (ONE string; bbdev shlex-parses it). */
  args: string
  /** OS pid of the spawned bbdev process (process-group leader). */
  pid: number
  /** ISO-8601 submit timestamp. */
  startedAt: string
  /** Process exit code; `undefined` while running. A signal death records 128+signum. */
  exitCode?: number
  /** Signal name on a signal death (state is then `cancelled`); absent otherwise. */
  signal?: string
  /** ISO-8601 terminal timestamp, once terminal. */
  finishedAt?: string
  /** Absolute path of the task's stdout+stderr log file. */
  logPath: string
  /** Resolved executable and full argv actually spawned (audit trail). */
  executable: string
  argv: string[]
}

/** Config slice the bbdev tools need; `taskDir` is normalized by the plugin `apply`. */
export interface BbdevToolConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
  /** Directory for task logs and metadata. */
  taskDir: string
  /** bbdev executable (or test stub) spawned instead of the PATH lookup. */
  bbdevRunner?: string
}

/** Absolute path of one task's log file. */
function taskLogPath(taskDir: string, taskId: string): string {
  return join(taskDir, `${taskId}.log`)
}

/** Absolute path of one task's metadata file. */
function taskRecordPath(taskDir: string, taskId: string): string {
  return join(taskDir, `${taskId}.json`)
}

// ── Process & state helpers ──

/** True when the pid exists (EPERM means "alive but not signalable"). */
export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Signal name → signum (host constants); an unresolvable name looks up `undefined`. */
const SIGNAL_NUMBERS: Readonly<Record<string, number | undefined>> = osConstants.signals

/**
 * Terminal projection of a process exit — bbdev's exit code IS the task's
 * terminal state (0 = success, non-zero = failed). A signal death records
 * 128+signum. `undefined` when a terminated child reported neither code nor
 * signal, or a signal name the host cannot resolve to a number: the only
 * honest reaction is to leave the record untouched (never throw from
 * inside the `'exit'` listener — nothing catches it, and the whole dsh host
 * goes down with it).
 */
function terminalOf(code: number | null, signal: string | null): { exitCode: number; signal?: string } | undefined {
  if (code !== null) return { exitCode: code }
  if (signal === null) return undefined
  const signum = SIGNAL_NUMBERS[signal]
  if (signum === undefined) return undefined
  return { exitCode: 128 + signum, signal }
}

/** Lifecycle state derived from a terminal record (the state is never stored). */
export function recordState(record: BbdevTaskRecord): 'success' | 'failed' | 'cancelled' {
  if (record.signal !== undefined) return 'cancelled'
  return record.exitCode === 0 ? 'success' : 'failed'
}

/**
 * Lifecycle projection of one task from its record and process liveness.
 * `unknown` is honest reporting (no record, or the submitting host died
 * before the task terminated) — never a guess.
 */
export function taskStatus(
  record: BbdevTaskRecord | undefined,
  taskId: string,
  taskDir: string,
): {
  state: TaskState
  exitCode?: number
  logPath: string
  note?: string
} {
  const logPath = record?.logPath ?? taskLogPath(taskDir, taskId)
  if (record === undefined) {
    return {
      state: 'unknown',
      logPath,
      note: `no task record at ${taskRecordPath(taskDir, taskId)} (bad taskId, or the task was never submitted to this taskDir)`,
    }
  }
  if (record.exitCode !== undefined) return { state: recordState(record), exitCode: record.exitCode, logPath }
  if (isPidAlive(record.pid)) return { state: 'running', logPath }
  return {
    state: 'unknown',
    logPath,
    note: `pid ${record.pid} is gone but the record has no exit code (the submitting host probably died); inspect the log`,
  }
}

/**
 * Read a task record; `undefined` when the file is missing. A corrupt record
 * is unexpected and throws.
 */
export async function readTaskRecord(taskDir: string, taskId: string): Promise<BbdevTaskRecord | undefined> {
  try {
    return JSON.parse(await readFile(taskRecordPath(taskDir, taskId), 'utf8')) as BbdevTaskRecord
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/**
 * Publish one record version by rename. `status`/`cancel` poll this very file
 * every 100ms, so it is never truncated in place — a write-in-place lets a
 * concurrent poll read half a record, which `readTaskRecord` hard-errors on.
 */
function publishTaskRecord(recordPath: string, record: BbdevTaskRecord): void {
  const tmpPath = `${recordPath}.tmp`
  writeFileSync(tmpPath, `${JSON.stringify(record, null, 2)}\n`)
  renameSync(tmpPath, recordPath)
}

/**
 * Last `maxLines` lines of a log file, reading at most 256 KiB from the end
 * (bbdev task output is unbounded). `undefined` when the log does not exist:
 * a task record can outlive its output (wiped logs, moved taskDir), and the
 * status tool turns that into an honest empty tail plus a note rather than an
 * exception. Any other error is unexpected and throws.
 */
export async function readLogTail(logPath: string, maxLines: number): Promise<string | undefined> {
  let handle: FileHandle
  try {
    handle = await open(logPath, 'r')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  try {
    const { size } = await handle.stat()
    const windowBytes = 256 * 1024
    const start = Math.max(0, size - windowBytes)
    const length = size - start
    if (length === 0) return ''
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, start)
    let text = buffer.subarray(0, bytesRead).toString('utf8')
    // Drop the (necessarily partial) first line when the read starts mid-file.
    if (start > 0) text = text.slice(text.indexOf('\n') + 1)
    const lines = text.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return lines.slice(-maxLines).join('\n')
  } finally {
    await handle.close()
  }
}

// ── Launch ──

/** How a bbdev invocation reaches the OS: executable plus a fixed argv prefix. */
interface BbdevLaunch {
  /** Executable to spawn (`bbdev`, or `nix` when wrapping via the dev shell). */
  executable: string
  /** Fixed argv inserted before the bbdev sub-command (empty for direct runs). */
  argvPrefix: string[]
}

/** Scan `$PATH` for an executable with the given name. */
function findOnPath(name: string): string | undefined {
  for (const dir of (process.env.PATH ?? '').split(':')) {
    if (dir === '') continue
    const candidate = join(dir, name)
    try {
      accessSync(candidate, constants.F_OK | constants.X_OK)
      return candidate
    } catch {
      // Keep scanning.
    }
  }
  return undefined
}

/**
 * Resolve how to invoke bbdev, per the spec's hard requirement (exploration
 * doc §11 "bbdev 定位"): `config.bbdevRunner` (test stubs) wins, then `bbdev`
 * on PATH, then the call is wrapped as `nix develop -c bbdev ...` — cwd is
 * `repoPath`, where the flake's shellHook enforces the environment (buckyball
 * `flake.nix:56-63`). Only when neither `bbdev` nor `nix` is reachable does it
 * throw.
 */
function resolveBbdev(config: BbdevToolConfig): BbdevLaunch {
  if (config.bbdevRunner !== undefined) return { executable: config.bbdevRunner, argvPrefix: [] }
  const bbdev = findOnPath('bbdev')
  if (bbdev !== undefined) return { executable: bbdev, argvPrefix: [] }
  const nix = findOnPath('nix')
  if (nix !== undefined) return { executable: nix, argvPrefix: ['develop', '-c', 'bbdev'] }
  throw new Error(
    `bbdev not found on PATH and no bbdevRunner configured (no \`nix\` on PATH either).` +
      ` Run \`nix develop\` inside the buckyball repository (${config.repoPath}) so bbdev is on PATH,` +
      ` or set the plugin config bbdevRunner to a bbdev executable.`,
  )
}

/**
 * Spawn one whitelisted bbdev task and register it.
 *
 * Spawn shape: `spawn(executable, [...argvPrefix, command, '--' + operation,
 * argsString], { shell: false, detached: true, cwd: repoPath })` — the
 * sub-argument string travels as ONE argv element because bbdev shlex-parses
 * it internally; for the args-free operations (`BBDEV_ARGS_FREE`) the element
 * is omitted rather than passed empty. `argvPrefix` is empty for direct runs and
 * `['develop', '-c', 'bbdev']` when the spec's nix-develop fallback wraps the
 * call. `detached: true` puts bbdev in its own session/process group (the
 * cancel tool signals `-pid`); stdout+stderr share one appended log fd. The
 * child is unref'd so the plugin never holds the host event loop; the
 * `'exit'` listener writes the terminal state — bbdev's exit code IS the
 * task's terminal state.
 */
export async function launchBbdevTask(
  config: BbdevToolConfig,
  request: { command: string; operation: string; args: string },
): Promise<{ record: BbdevTaskRecord; recordPath: string }> {
  validateBbdevRequest(request.command, request.operation, request.args)
  const { executable, argvPrefix } = resolveBbdev(config)
  mkdirSync(config.taskDir, { recursive: true })
  const taskId = randomUUID()
  const logPath = taskLogPath(config.taskDir, taskId)
  const recordPath = taskRecordPath(config.taskDir, taskId)

  // One fd for stdout and stderr: their writes interleave in file order.
  const logFd = openSync(logPath, 'a')
  const argsFree = isArgsFreeOperation(request.command, request.operation)
  const argv = [...argvPrefix, request.command, `--${request.operation}`]
  if (!argsFree) argv.push(request.args)
  const child = spawn(executable, argv, {
    cwd: config.repoPath,
    shell: false,
    detached: true,
    stdio: ['ignore', logFd, logFd],
  })

  // Node reports spawn failures (ENOENT) asynchronously — surface them here.
  const failure = await new Promise<Error | undefined>(resolve => {
    child.once('spawn', () => resolve(undefined))
    child.once('error', error => resolve(error))
  })
  if (failure !== undefined || child.pid === undefined) {
    closeSync(logFd)
    unlinkSync(logPath)
    throw new Error(`could not spawn bbdev executable "${executable}" (${failure?.message ?? 'no pid'})`)
  }

  const record: BbdevTaskRecord = {
    taskId,
    command: request.command,
    operation: request.operation,
    args: request.args,
    pid: child.pid,
    startedAt: new Date().toISOString(),
    logPath,
    executable,
    argv,
  }
  publishTaskRecord(recordPath, record)

  // The ONLY terminal-state writer: bbdev's exit code is the task's state. A
  // neither-code-nor-signal death writes nothing at all, which `taskStatus`
  // then reports honestly as `unknown`.
  child.once('exit', (code, signal) => {
    const terminal = terminalOf(code, signal)
    if (terminal === undefined) return
    const done = { ...record, ...terminal, finishedAt: new Date().toISOString() }
    publishTaskRecord(recordPath, done)
  })

  // The plugin must not hold the host event loop for a detached task.
  child.unref()
  closeSync(logFd)
  return { record, recordPath }
}
