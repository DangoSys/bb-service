import type { PanelHostProps } from './contract/slots'
import css from './PanelHost.module.css'

export function PanelHost({ usePanel, renderSlot, closePanel }: PanelHostProps) {
  const { mounted, title } = usePanel(snapshot => snapshot)
  if (!mounted) return null

  return (
    <div className={css.root}>
      <div className={css.header}>
        <div className={css.title}>{title}</div>
        <button
          type="button"
          className={css.close}
          aria-label="Close panel"
          onClick={closePanel}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div className={css.body}>
        {renderSlot('panel.content', {})}
      </div>
    </div>
  )
}
