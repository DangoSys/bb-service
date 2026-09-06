import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseRepoRef } from '../src/parse.ts'

describe('parseRepoRef', () => {
  it('parses owner/repo', () => {
    assert.deepEqual(parseRepoRef('DangoSys/buckyball'), {
      owner: 'DangoSys',
      repo: 'buckyball',
      url: 'https://github.com/DangoSys/buckyball.git',
      dir: 'buckyball',
    })
  })

  it('parses https github url', () => {
    assert.equal(parseRepoRef('https://github.com/DangoSys/harness.git').dir, 'harness')
  })

  it('throws on garbage', () => {
    assert.throws(() => parseRepoRef('not a repo'), /env-builder/)
  })
})
