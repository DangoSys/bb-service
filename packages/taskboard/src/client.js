window.__ModuleLoader__.load({
  id: '@dangosys/dsh-taskboard',
  factory: (require) => {
    const module = { exports: {} }
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement

    const API = '/integrations/taskboard/items'
    const LOGIN = '/integrations/role/login'
    const STYLE_ID = 'dsh-taskboard-style'
    const PANEL_ID = 'dsh-taskboard-panel'
    const CSS = `
.dsh-taskboard-trigger{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:calc(100% + 8px);height:34px;margin:4px -4px;padding:6px 2px 6px 10px;border:0;border-radius:12px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;overflow:hidden;transition:color .15s ease,background .15s ease}
.dsh-taskboard-trigger:hover,.dsh-taskboard-trigger[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-taskboard-trigger.rail{justify-content:center;width:36px;height:36px;margin:8px 0 10px;padding:0;border-radius:50%}
.dsh-taskboard-backdrop{position:fixed;inset:0;z-index:2147482000;display:grid;place-items:center;background:rgb(0 0 0 / 16%)}
.dsh-taskboard-panel{position:relative;z-index:2147482001;width:min(720px,calc(100vw - 32px));height:min(760px,calc(100vh - 40px));display:flex;flex-direction:column;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;box-shadow:var(--dsw-shadow-lv3)}
.dsh-taskboard-header{height:60px;flex:none;padding:0 14px 0 18px;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsh-taskboard-brand{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;flex:none;color:var(--dsw-alias-label-primary-inverted);background:var(--dsw-alias-brand-primary)}
.dsh-taskboard-brand svg{width:17px;height:17px}
.dsh-taskboard-heading{min-width:0;flex:1}
.dsh-taskboard-title{margin:0;font-size:15px;line-height:20px;font-weight:600;letter-spacing:.01em}
.dsh-taskboard-subtitle{margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-taskboard-actions{display:flex;align-items:center;gap:2px}
.dsh-taskboard-icon-btn{width:30px;height:30px;padding:0;border:0;border-radius:7px;display:grid;place-items:center;color:var(--dsw-alias-label-tertiary);background:transparent;cursor:pointer;transition:color .15s ease,background .15s ease}
.dsh-taskboard-icon-btn:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-taskboard-icon-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsh-taskboard-body{min-height:0;flex:1;overflow:auto;overscroll-behavior:contain;padding:12px;background:var(--dsw-alias-bg-layer-2);scrollbar-color:var(--dsw-alias-scrollbar-bg-l1) transparent}
.dsh-taskboard-body::-webkit-scrollbar{width:10px}
.dsh-taskboard-body::-webkit-scrollbar-thumb{border:3px solid transparent;border-radius:8px;background:var(--dsw-alias-scrollbar-bg-l1);background-clip:content-box}
.dsh-taskboard-empty,.dsh-taskboard-status{padding:28px 16px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:18px}
.dsh-taskboard-err{margin:0 0 10px;padding:10px 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-error-primary, #c44);white-space:pre-wrap;font-size:12px}
.dsh-taskboard-login{padding:16px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dsh-taskboard-login-title{font-size:13px;font-weight:600;margin:0 0 6px}
.dsh-taskboard-login a{color:var(--dsw-alias-brand-primary);font-size:12px;word-break:break-all}
.dsh-taskboard-code{font-size:22px;letter-spacing:.12em;margin:10px 0;font-weight:600}
.dsh-taskboard-list{display:flex;flex-direction:column;gap:8px}
.dsh-taskboard-row{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:inherit;cursor:pointer;padding:12px 14px;font:inherit;margin:0;transition:border-color .15s ease,box-shadow .15s ease,background .15s ease}
.dsh-taskboard-row:hover{border-color:var(--dsw-alias-border-l4);box-shadow:var(--dsw-shadow-lv1)}
.dsh-taskboard-row.on{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary)}
.dsh-taskboard-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsh-taskboard-kind{flex:none;height:22px;padding:0 8px;border-radius:7px;display:inline-grid;place-items:center;font-size:11px;font-weight:600;letter-spacing:.02em;line-height:1;text-transform:uppercase}
.dsh-taskboard-kind[data-kind="pr"]{color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-state-business-tertiary)}
.dsh-taskboard-kind[data-kind="issue"]{color:var(--dsw-alias-state-success-primary, #1a7f37);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-taskboard-row-main{min-width:0;flex:1}
.dsh-taskboard-row-title{font-size:13px;line-height:18px;font-weight:500;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.dsh-taskboard-meta{margin-top:4px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-taskboard-fields{margin-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsh-taskboard-field{display:inline-flex;align-items:center;gap:6px;min-width:0}
.dsh-taskboard-dot{width:8px;height:8px;border-radius:50%;flex:none;box-shadow:inset 0 0 0 0.5px rgb(0 0 0 / 12%)}
.dsh-taskboard-dot[data-tone="red"]{background:#ff5f57}
.dsh-taskboard-dot[data-tone="yellow"]{background:#febc2e}
.dsh-taskboard-dot[data-tone="green"]{background:#28c840}
.dsh-taskboard-field-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-taskboard-detail{margin-top:12px;padding:14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dsh-taskboard-detail-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.dsh-taskboard-detail-title{margin:0;font-size:14px;line-height:20px;font-weight:600}
.dsh-taskboard-state{flex:none;height:22px;padding:0 8px;border-radius:7px;display:inline-grid;place-items:center;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);text-transform:capitalize}
.dsh-taskboard-detail-body{margin:12px 0 0;padding:12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);white-space:pre-wrap;font:inherit;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);max-height:280px;overflow:auto}
.dsh-taskboard-detail a{color:var(--dsw-alias-brand-primary);font-size:12px}
.dsh-taskboard-footer{min-height:40px;flex:none;padding:0 18px;border-top:1px solid var(--dsw-alias-border-l1);display:flex;align-items:center;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
@media (max-width:680px){.dsh-taskboard-panel{width:calc(100vw - 24px);height:calc(100vh - 32px)}}
@media (prefers-reduced-motion:reduce){.dsh-taskboard-trigger,.dsh-taskboard-icon-btn,.dsh-taskboard-row{transition:none}}
`

    function IconList() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M3.5 4.5h1.2l.8.9 1.7-2M8 4.5h6.5M3.5 9h1.2l.8.9 1.7-2M8 9h6.5M3.5 13.5h1.2l.8.9 1.7-2M8 13.5h6.5',
          stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round',
        }))
    }

    function IconRefresh() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M13.2 8a5.2 5.2 0 1 1-1.3-3.4M13.2 3.2v3.2H10',
          stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
        }))
    }

    function IconClose() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M4 4l8 8M12 4l-8 8',
          stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
        }))
    }

    function fmtTime(iso) {
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return iso
      return d.toLocaleString()
    }

    async function runLogin(onNotice) {
      const res = await fetch(LOGIN, { method: 'POST' })
      if (!res.ok || !res.body) throw new Error(await res.text())
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        for (;;) {
          const sep = buf.indexOf('\n\n')
          if (sep < 0) break
          const chunk = buf.slice(0, sep)
          buf = buf.slice(sep + 2)
          let event = 'message'
          let data = ''
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim()
            if (line.startsWith('data:')) data += line.slice(5).trim()
          }
          const payload = data ? JSON.parse(data) : null
          if (event === 'notice') onNotice(payload)
          if (event === 'done') return payload
          if (event === 'error') throw new Error(payload.message)
        }
      }
      throw new Error('role: login stream ended')
    }

    function Panel({ onClose }) {
      const [items, setItems] = useState(null)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [loggingIn, setLoggingIn] = useState(false)
      const [detail, setDetail] = useState(null)
      const [sel, setSel] = useState(null)

      async function refresh() {
        setError(null)
        setDetail(null)
        setSel(null)
        const res = await fetch(API)
        const text = await res.text()
        if (res.status === 401 || text.includes('not logged in')) {
          setItems(null)
          setLoggingIn(true)
          setNotice(null)
          try {
            await runLogin((n) => {
              setNotice(n)
              if (n.url) window.open(n.url, '_blank', 'noopener,noreferrer')
            })
            setLoggingIn(false)
            setNotice(null)
            await refresh()
          } catch (err) {
            setLoggingIn(false)
            setError(err instanceof Error ? err.message : String(err))
          }
          return
        }
        if (!res.ok) {
          setItems(null)
          setError(text)
          return
        }
        setItems(JSON.parse(text))
      }

      useEffect(() => { void refresh() }, [])

      async function openRow(item) {
        setSel(`${item.repo}#${item.number}`)
        const res = await fetch(`${API}/${encodeURIComponent(item.repo)}/${item.number}`)
        const text = await res.text()
        if (!res.ok) {
          setError(text)
          setDetail(null)
          return
        }
        setError(null)
        setDetail(JSON.parse(text))
      }

      const count = items ? items.length : 0
      const subtitle = loggingIn
        ? 'Signing in with GitHub…'
        : items
          ? `${count} assigned · live from GitHub`
          : 'Loading…'

      return h('div', {
        className: 'dsh-taskboard-backdrop',
        onPointerDown: (e) => { if (e.currentTarget === e.target) onClose() },
      },
        h('section', {
          id: PANEL_ID,
          className: 'dsh-taskboard-panel',
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': 'dsh-taskboard-title',
        },
          h('header', { className: 'dsh-taskboard-header' },
            h('span', { className: 'dsh-taskboard-brand' }, h(IconList)),
            h('div', { className: 'dsh-taskboard-heading' },
              h('h2', { className: 'dsh-taskboard-title', id: 'dsh-taskboard-title' }, '任务面板'),
              h('div', { className: 'dsh-taskboard-subtitle' }, subtitle),
            ),
            h('div', { className: 'dsh-taskboard-actions' },
              h('button', {
                type: 'button',
                className: 'dsh-taskboard-icon-btn',
                title: '刷新',
                'aria-label': '刷新',
                onClick: () => void refresh(),
              }, h(IconRefresh)),
              h('button', {
                type: 'button',
                className: 'dsh-taskboard-icon-btn',
                title: '关闭',
                'aria-label': '关闭',
                onClick: onClose,
              }, h(IconClose)),
            ),
          ),
          h('div', { className: 'dsh-taskboard-body' },
            error && h('div', { className: 'dsh-taskboard-err' }, error),
            loggingIn && h('div', { className: 'dsh-taskboard-login' },
              h('p', { className: 'dsh-taskboard-login-title' }, notice?.message || 'Starting GitHub sign-in…'),
              notice?.code && h('div', { className: 'dsh-taskboard-code' }, notice.code),
              notice?.url && h('a', { href: notice.url, target: '_blank', rel: 'noreferrer' }, notice.url),
            ),
            !error && !loggingIn && !items && h('div', { className: 'dsh-taskboard-status' }, 'Loading…'),
            !error && !loggingIn && items && items.length === 0 && h('div', { className: 'dsh-taskboard-empty' }, 'No assigned issues or review requests'),
            !error && !loggingIn && items && items.length > 0 && h('div', { className: 'dsh-taskboard-list' },
              items.map((item) => h('button', {
                key: `${item.repo}#${item.number}`,
                type: 'button',
                className: `dsh-taskboard-row${sel === `${item.repo}#${item.number}` ? ' on' : ''}`,
                onClick: () => void openRow(item),
              },
                h('span', { className: 'dsh-taskboard-kind', 'data-kind': item.kind }, item.kind),
                h('div', { className: 'dsh-taskboard-row-main' },
                  h('div', { className: 'dsh-taskboard-row-title' }, item.title),
                  h('div', { className: 'dsh-taskboard-meta' },
                    `${item.repo}#${item.number} · ${item.author} · ${fmtTime(item.updatedAt)}`),
                ),
              )),
            ),
            detail && h('div', { className: 'dsh-taskboard-detail' },
              h('div', { className: 'dsh-taskboard-detail-head' },
                h('h3', { className: 'dsh-taskboard-detail-title' }, detail.title),
                h('span', { className: 'dsh-taskboard-state' }, detail.state),
              ),
              h('div', { className: 'dsh-taskboard-fields' },
                h('span', { className: 'dsh-taskboard-field' },
                  h('span', { className: 'dsh-taskboard-dot', 'data-tone': 'red', 'aria-hidden': true }),
                  h('span', { className: 'dsh-taskboard-field-text' }, `labels: ${detail.labels.join(', ') || '—'}`)),
                h('span', { className: 'dsh-taskboard-field' },
                  h('span', { className: 'dsh-taskboard-dot', 'data-tone': 'yellow', 'aria-hidden': true }),
                  h('span', { className: 'dsh-taskboard-field-text' }, `assignees: ${detail.assignees.join(', ') || '—'}`)),
                h('span', { className: 'dsh-taskboard-field' },
                  h('span', { className: 'dsh-taskboard-dot', 'data-tone': 'green', 'aria-hidden': true }),
                  h('span', { className: 'dsh-taskboard-field-text' }, `reviewers: ${detail.requestedReviewers.join(', ') || '—'}`)),
              ),
              h('pre', { className: 'dsh-taskboard-detail-body' }, detail.body || '(no body)'),
              h('a', { href: detail.url, target: '_blank', rel: 'noreferrer' }, 'Open on GitHub'),
            ),
          ),
          h('footer', { className: 'dsh-taskboard-footer' },
            'Select a row to inspect · Open on GitHub for the full thread'),
        ),
      )
    }

    function Entry({ wide }) {
      const [open, setOpen] = useState(false)
      return h(React.Fragment, null,
        h('button', {
          type: 'button',
          className: `dsh-taskboard-trigger${wide ? '' : ' rail'}`,
          title: '任务面板',
          'aria-label': '任务面板',
          'aria-expanded': open,
          'aria-controls': PANEL_ID,
          onClick: () => setOpen((v) => !v),
        }, h(IconList), wide && h('span', null, '任务面板')),
        open && h(Panel, { onClose: () => setOpen(false) }),
      )
    }

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
        return () => style.remove()
      }, 'taskboard: styles')
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'taskboard',
        order: 0,
      }, Entry))
    }

    module.exports.apply = apply
    module.exports.inject = ['slots']
    return module.exports
  },
})
