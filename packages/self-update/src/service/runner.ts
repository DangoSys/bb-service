import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type RunPhase = 'idle' | 'running' | 'ok' | 'failed'

export interface RunState {
  phase: RunPhase
  pid?: number
  startedAt?: number
  finishedAt?: number
  exitCode?: number | null
  error?: string
}

export interface RunnerOptions {
  /** Absolute path of the install script to execute. */
  script: string
  /** Working directory of the script (the repo root). */
  cwd: string
  /** Absolute path of the log file; truncated at the start of each run. */
  logPath: string
  /** Relaunch the host after a successful update. */
  restart: boolean
}

/**
 * Runs the repo install script once in the background and records its state.
 * At most one run may be active; a finished run keeps its final state and log.
 */
export class InstallRunner {
  private state: RunState = { phase: 'idle' }
  private child?: ChildProcess

  constructor(private readonly options: RunnerOptions) {}

  get logPath(): string {
    return this.options.logPath
  }

  snapshot(): Readonly<RunState> {
    return { ...this.state }
  }

  /**
   * Start a new background run. The log is truncated before the script starts.
   */
  start(): Readonly<RunState> {
    if (this.state.phase === 'running') throw new Error('self-update already running')

    mkdirSync(dirname(this.options.logPath), { recursive: true })
    const log = openSync(this.options.logPath, 'w')
    let child: ChildProcess
    try {
      child = spawn('bash', [this.options.script], {
        cwd: this.options.cwd,
        detached: true,
        env: {
          ...process.env,
          DSH_HOME: join(this.options.cwd, '.dsh'),
          DSH_PROFILE: 'web',
          CI: 'true',
        },
        stdio: ['ignore', log, log],
      })
    } finally {
      closeSync(log)
    }
    this.child = child
    this.state = { phase: 'running', pid: child.pid, startedAt: Date.now() }

    let error: Error | undefined
    child.once('error', cause => {
      error = cause
    })
    child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
      if (signal) error = new Error(`killed by ${signal}`)
      else if (!error && code !== 0) error = new Error(`exit code ${code}`)
      this.child = undefined
      this.state = {
        ...this.state,
        phase: error ? 'failed' : 'ok',
        finishedAt: Date.now(),
        exitCode: code,
        ...(error ? { error: error.message } : {}),
      }
      if (!error && this.options.restart) this.restart()
    })

    return this.snapshot()
  }

  /** Terminate the active install process group (used on plugin dispose). */
  kill(): void {
    if (this.child?.pid !== undefined) process.kill(-this.child.pid, 'SIGTERM')
  }

  /**
   * Relaunch the host after a successful update. The restarter is detached so it
   * survives the host's death, then kills this process and starts a fresh
   * `./dsh web` with the inherited environment (DEEPSEEK_API_KEY etc.).
   */
  private restart(): void {
    spawn(
      'bash',
      [
        '-ec',
        'sleep 3\nkill "$1"\nsleep 1\nexec ./dsh web >> "$2" 2>&1',
        'self-update-restart',
        String(process.pid),
        this.options.logPath,
      ],
      {
        cwd: this.options.cwd,
        detached: true,
        stdio: 'ignore',
        env: process.env,
      },
    ).unref()
  }
}
