import { expect, it } from 'vitest'
import { Config } from '../../src/index.ts'

it('loads without a repository path', () => {
  expect(Config({})).toEqual({})
})
