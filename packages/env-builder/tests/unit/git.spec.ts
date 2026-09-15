import { describe, expect, it } from 'vitest'
import { remoteOriginUrl } from '../../src/service/git.ts'

describe('remoteOriginUrl', () => {
  it('throws when not a repo', () => {
    expect(() => remoteOriginUrl('/tmp/env-builder-no-such-git-dir')).toThrow(/git remote/)
  })
})
