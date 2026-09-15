import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineBbdevSubmitTool } from '../../src/tools/bbdev-submit.ts'
import { readTaskRecord } from '../../src/tools/bbdev-common.ts'

describe('bbdev submission ownership', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'bbdev-submit-'))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })
  function exec(signal = new AbortController().signal) {
    return { signal, agent: { session: { header: { cwd: root } } } } as never
  }

  it.each(['--chip toy', "--chip='toy'", '--chip "toy"'])(
    'rejects a concurrent submission for the same chip with %s',
    async args => {
      const tool = defineBbdevSubmitTool({ taskDir: root, bbdevRunner: '/bin/true' })
      const first = tool.execute({ command: 'workload', operation: 'build', args: '--chip toy' }, exec())
      await expect(tool.execute({ command: 'workload', operation: 'build', args }, exec())).rejects.toThrow(
        'submission in progress',
      )
      const { taskId } = JSON.parse(await first)
      await expect.poll(async () => (await readTaskRecord(root, taskId)).exitCode).toBe(0)
    },
  )

  it('releases the in-progress submission after a rejected command', async () => {
    const tool = defineBbdevSubmitTool({ taskDir: root, bbdevRunner: '/bin/true' })
    await expect(tool.execute({ command: 'invalid', operation: 'build', args: '--chip toy' }, exec())).rejects.toThrow(
      'not whitelisted',
    )
    const { taskId } = JSON.parse(
      await tool.execute({ command: 'workload', operation: 'build', args: '--chip toy' }, exec()),
    )
    await expect.poll(async () => (await readTaskRecord(root, taskId)).exitCode).toBe(0)
  })

  it('rejects a running task whose chip argument is quoted', async () => {
    await writeFile(
      join(root, 'running.json'),
      JSON.stringify({ taskId: 'running', pid: process.pid, args: '--chip="toy"', repoPath: root }),
    )
    const tool = defineBbdevSubmitTool({ taskDir: root, bbdevRunner: '/bin/true' })
    await expect(tool.execute({ command: 'workload', operation: 'build', args: '--chip toy' }, exec())).rejects.toThrow(
      'already has a running bbdev task',
    )
  })

  it('rejects a prior task with no resolvable outcome', async () => {
    await writeFile(
      join(root, 'orphan.json'),
      JSON.stringify({
        taskId: 'orphan',
        pid: 2147483647,
        args: '--chip toy',
        logPath: join(root, 'orphan.log'),
        repoPath: root,
      }),
    )
    const tool = defineBbdevSubmitTool({ taskDir: root, bbdevRunner: '/bin/true' })
    await expect(tool.execute({ command: 'workload', operation: 'build', args: '--chip toy' }, exec())).rejects.toThrow(
      'has no terminal record',
    )
  })

  it('honors cancellation during the pre-launch registry scan', async () => {
    const signal = new AbortController()
    const tool = defineBbdevSubmitTool({ taskDir: root, bbdevRunner: '/bin/true' })
    const result = tool.execute({ command: 'workload', operation: 'build', args: '--chip toy' }, exec(signal.signal))
    signal.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('takes the repository from each calling session', async () => {
    const firstRepo = join(root, 'first')
    const secondRepo = join(root, 'second')
    const taskDir = join(root, 'tasks')
    await Promise.all([mkdir(firstRepo), mkdir(secondRepo)])
    const tool = defineBbdevSubmitTool({ taskDir, bbdevRunner: '/bin/true' })
    const call = (cwd: string) =>
      tool.execute({ command: 'workload', operation: 'build', args: '--chip toy' }, {
        signal: new AbortController().signal,
        agent: { session: { header: { cwd } } },
      } as never)
    const [first, second] = await Promise.all([call(firstRepo), call(secondRepo)])
    const firstRecord = await readTaskRecord(taskDir, JSON.parse(first).taskId)
    const secondRecord = await readTaskRecord(taskDir, JSON.parse(second).taskId)
    expect(firstRecord.repoPath).toBe(firstRepo)
    expect(secondRecord.repoPath).toBe(secondRepo)
  })
})
