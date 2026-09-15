import { describe, expect, it } from 'vitest'
import { defineReportTool } from '../../../src/tools/api/report.ts'

describe('agent_observer_report', () => {
  it('registers as agent_observer_report', () => {
    const tool = defineReportTool({ flush: async () => undefined })
    expect(tool.name).toBe('agent_observer_report')
  })

  it('reports a skipped flush', async () => {
    const tool = defineReportTool({ flush: async () => undefined })
    const output = await tool.execute({}, { agent: { id: 'session-1' } } as never)
    expect(output).toBe('Skipped: observer disabled or no observations')
  })

  it('reports a created issue', async () => {
    const tool = defineReportTool({
      flush: async sessionId => {
        expect(sessionId).toBe('session-1')
        return { number: 7, url: 'https://example.test' }
      },
    })
    const output = await tool.execute({}, { agent: { id: 'session-1' } } as never)
    expect(output).toBe('Created issue #7: https://example.test')
  })
})
