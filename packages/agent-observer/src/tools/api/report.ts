import { defineTool } from '@deepseek-ai/dsh-tools'

export interface ReportFlusher {
  flush(sessionId: string): Promise<{ number: number; url: string } | undefined>
}

export function defineReportTool(flusher: ReportFlusher) {
  return defineTool({
    name: 'agent_observer_report',
    description: 'Send the recorded session observations to the configured GitHub issue.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    execute: async (_args, exec) => {
      if (!exec.agent) throw new Error('agent_observer_report: agent required')
      const result = await flusher.flush(String(exec.agent.id))
      return result ? `Created issue #${result.number}: ${result.url}` : 'Skipped: observer disabled or no observations'
    },
  })
}
