import { describe, expect, it } from 'vitest'
import { parseRepoRef } from '../../src/parse.ts'

describe('parseRepoRef', () => {
  it('parses owner/repo', () => {
    expect(parseRepoRef('DangoSys/buckyball')).toEqual({
      owner: 'DangoSys',
      repo: 'buckyball',
      url: 'https://github.com/DangoSys/buckyball.git',
      dir: 'buckyball',
    })
  })

  it('parses https github url', () => {
    expect(parseRepoRef('https://github.com/DangoSys/harness.git').dir).toBe('harness')
  })

  it('throws on garbage', () => {
    expect(() => parseRepoRef('not a repo')).toThrow(/env-builder/)
  })

  it('throws on . or .. segments', () => {
    expect(() => parseRepoRef('owner/.')).toThrow(/invalid repo ref/)
    expect(() => parseRepoRef('owner/..')).toThrow(/invalid repo ref/)
    expect(() => parseRepoRef('./repo')).toThrow(/invalid repo ref/)
    expect(() => parseRepoRef('../repo')).toThrow(/invalid repo ref/)
    expect(() => parseRepoRef('https://github.com/owner/..')).toThrow(/invalid repo ref/)
  })
})
