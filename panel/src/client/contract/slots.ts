import type { HostObservable, PropsHooks, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { PanelSnapshot } from '../service'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'panel.content': { kind: 'single'; scope: 'root' }
  }
}

export interface PanelHostInjected {
  hooks: {
    panel: HostObservable<PanelSnapshot>
  }
  closePanel: () => void
}

export type PanelHostProps =
  & PropsRuntime<'shell.overlay'>
  & PropsRenderSlots<'panel.content'>
  & Omit<PanelHostInjected, 'hooks'>
  & PropsHooks<PanelHostInjected['hooks']>

export type { PanelSnapshot }
