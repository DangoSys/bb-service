import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { PanelController } from './service'
import type { IPanel } from './service'
import type { PanelHostInjected } from './contract/slots'
import { PanelHost } from './PanelHost'

declare module '@deepseek-ai/cordis' {
  interface Context {
    panel: IPanel
  }
}

export type { IPanel, PanelSnapshot } from './service.ts'

export const inject = ['slots']

export function apply(ctx: ClientContext): void {
  const panel = new PanelController()

  ctx.effect(() => {
    const disposeService = ctx.reflect.provide('panel', panel)
    const panelSource = panel.observable()

    const disposeRegistration = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: 'panel-host',
      order: 50,
      children: {
        'panel.content': { kind: 'single', scope: 'root' },
      },
      inject: (): PanelHostInjected => ({
        hooks: { panel: panelSource },
        closePanel: () => { panel.unmount() },
      }),
    }, PanelHost))

    return () => {
      disposeRegistration()
      void disposeService()
    }
  }, 'dsh-panel: service + overlay registration')
}
