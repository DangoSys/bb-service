import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readTailFile } from '../../../../src/tools/libs/tail.ts'

describe('readTailFile', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'self-update-tail-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('reads the bounded tail of the actual log', () => {
    const log = join(dir, 'update.log')
    writeFileSync(log, 'abcdef')
    expect(readTailFile(log, 3)).toBe('def')
    expect(readTailFile(log, 10)).toBe('abcdef')
    writeFileSync(log, '')
    expect(readTailFile(log)).toBe('')
  })

  it('drops an incomplete leading UTF-8 character', () => {
    const log = join(dir, 'update.log')
    writeFileSync(log, '更新完成')
    expect(readTailFile(log, 7)).toBe('完成')
  })

  it('throws when an expected log is missing or unreadable', () => {
    expect(() => readTailFile(join(dir, 'missing'))).toThrow(/ENOENT/)
    expect(() => readTailFile(dir)).toThrow(/EISDIR/)
  })
})
