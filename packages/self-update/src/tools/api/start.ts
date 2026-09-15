import { defineTool } from '@deepseek-ai/dsh-tools'
import type { InstallRunner } from '../../service/runner.ts'
import { text } from '../libs/text.ts'

export function defineStartTool(runner: InstallRunner, enabled: boolean) {
  return defineTool({
    name: 'self_update',
    description:
      'Start a background self-update: run the repository install script (tools/scripts/install-all.sh) to rebuild and re-register plugins. The host restarts after success when restart is enabled in config.',
    parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => text(value) },
    execute: async () => {
      if (!enabled) throw new Error('self-update is disabled by config')
      const state = runner.start()
      return `self-update started (pid ${state.pid}, log ${runner.logPath}); poll self_update_status for progress`
    },
  })
}
