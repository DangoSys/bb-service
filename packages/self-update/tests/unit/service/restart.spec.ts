import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { InstallRunner } from '../../../src/service/runner.ts'

vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: vi.fn(),
}))

it('passes restart paths as literal arguments and launches from the configured root', () => {
  const root = mkdtempSync(join(tmpdir(), 'self-update-restart-'))
  const cwd = join(root, 'repo $(touch injected-root) `touch injected-backtick`')
  const log = join(cwd, 'log $(touch injected-log).txt')
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'dsh'), '#!/usr/bin/env bash\nprintf "%s:%s" "$PWD" "$1"\n')
  chmodSync(join(cwd, 'dsh'), 0o755)
  const installer = Object.assign(new EventEmitter(), { pid: 123 })
  const restarter = { unref: vi.fn() }
  vi.mocked(spawn)
    .mockReturnValueOnce(installer as ChildProcess)
    .mockReturnValueOnce(restarter as unknown as ChildProcess)
  try {
    const runner = new InstallRunner({ script: join(cwd, 'install.sh'), cwd, logPath: log, restart: true })
    runner.start()
    installer.emit('close', 0, null)
    const [command, args, options] = vi.mocked(spawn).mock.calls[1]
    expect(command).toBe('bash')
    expect(options).toMatchObject({ cwd, detached: true, stdio: 'ignore' })
    expect(restarter.unref).toHaveBeenCalledOnce()

    const invocation = [...(args as string[])]
    invocation[1] = 'sleep() { :; }\nkill() { :; }\n' + invocation[1]
    const result = spawnSync(command, invocation, { cwd, encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(log, 'utf8')).toBe(`${cwd}:web`)
    expect(existsSync(join(cwd, 'injected-root'))).toBe(false)
    expect(existsSync(join(cwd, 'injected-backtick'))).toBe(false)
    expect(existsSync(join(cwd, 'injected-log'))).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
