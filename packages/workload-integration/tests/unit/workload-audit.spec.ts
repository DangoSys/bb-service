import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineWorkloadAuditTool } from '../../src/tools/workload-audit.ts'

describe('workload audit expected source', () => {
  let repo: string
  let model: string
  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'workload-audit-'))
    model = join(repo, 'bb-tests/workloads/src/ModelTest/e2e/models/models/Toy')
    await mkdir(model, { recursive: true })
    await Promise.all(
      ['importer.py', 'toy-main.cpp', 'CMakeLists.txt', '.gitignore'].map(name => writeFile(join(model, name), '')),
    )
    await writeFile(
      join(model, 'HANDOFF.md'),
      '# Artifacts\n# Canonical Reference\n# Local Run\nrun-toy\n# Build Binding\n# Known Limitation\n',
    )
  })
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true })
  })

  async function audit(expectedSource: string) {
    const tool = defineWorkloadAuditTool({ envBuilder: { store: { ensureComponent: () => repo } } } as never)
    return tool.execute({ model: 'Toy', expectedSource, reproduceCommand: 'run-toy' }, {
      signal: new AbortController().signal,
      agent: { id: 'session-a' },
    } as never)
  }

  it('accepts a file but rejects a directory as the reference artifact', async () => {
    expect(await audit('toy-main.cpp')).toContain('result: ACCEPT')
    await mkdir(join(model, 'reference'))
    expect(await audit('reference')).toContain('expected-value source is not a file: Toy/reference')
  })

  it('rejects a source outside the model directory', async () => {
    await expect(audit('../other.cpp')).rejects.toThrow('must stay inside')
  })

  it('propagates unexpected filesystem errors', async () => {
    await expect(audit('toy-main.cpp/nested')).rejects.toMatchObject({ code: 'ENOTDIR' })
  })
})
