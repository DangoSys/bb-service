import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { nextProjectId } from '../src/ids.ts'

describe('nextProjectId', () => {
  it('starts at project1', () => {
    assert.equal(nextProjectId([]), 'project1')
  })

  it('fills gaps', () => {
    assert.equal(nextProjectId(['project1', 'project3']), 'project2')
  })

  it('throws on bad id', () => {
    assert.throws(() => nextProjectId(['env1']), /invalid environment id/)
  })
})
