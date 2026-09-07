import { describe, expect, it } from 'vitest'
import { HttpError, statusOf } from '../../src/http.ts'

describe('statusOf', () => {
  it('maps client errors to 4xx', () => {
    expect(statusOf(new Error('env-builder: bad path /x'))).toBe(404)
    expect(statusOf(new Error('env-builder: unknown environment project9'))).toBe(404)
    expect(statusOf(new Error('env-builder: missing repo'))).toBe(400)
    expect(statusOf(new Error('env-builder: invalid repo ref "x"'))).toBe(400)
    expect(statusOf(new Error('env-builder: duplicate component dir buckyball in project1'))).toBe(409)
    expect(statusOf(new Error('env-builder: path exists /tmp/x'))).toBe(409)
  })

  it('maps clone failure to 502', () => {
    expect(statusOf(new Error('env-builder: git clone failed for https://example.com/x'))).toBe(502)
  })

  it('uses HttpError status when present', () => {
    expect(statusOf(new HttpError('env-builder: missing repo', 400))).toBe(400)
  })

  it('defaults to 500', () => {
    expect(statusOf(new Error('env-builder: invalid manifest at /x'))).toBe(500)
  })
})
