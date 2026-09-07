window.__ModuleLoader__.load({
  id: '@dangosys/dsh-env-sidebar',
  factory: require => {
    const module = { exports: {} }
    const React = require('react')
    const {
      IconPersonalizationOutline16,
      IconPlusOutline16,
      IconProjectAddOutline16,
      IconRefreshOutline16,
      IconSearchOutline16,
      IconTrashOutline16,
      IconCloseFill14,
      Tooltip,
    } = require('@deepseek-ai/dsh-client-ui-primitives')
    const { useEffect, useState } = React
    const h = React.createElement
    const API = '/integrations/env-builder'
    const ROLE_REPOS = '/integrations/role/repos'
    const STYLE_ID = 'dsh-env-sidebar-style'
    const CSS = `
.dsh-env-root{display:flex;flex-direction:column;gap:8px;padding:8px 10px;min-height:0;height:100%;box-sizing:border-box;font:13px system-ui}
.dsh-env-header{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px}
.dsh-env-title{font-weight:650;font-size:13px;white-space:nowrap}
.dsh-env-actions,.dsh-env-item-actions{display:flex;align-items:center;gap:2px}
.dsh-env-icon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:50%;padding:0;background:transparent;color:var(--dsw-alias-label-secondary,#687384);cursor:pointer}
.dsh-env-icon:hover{background:var(--dsw-alias-interactive-bg-hover,#eef1f4)}
.dsh-env-icon:disabled{opacity:.4;cursor:default}
.dsh-env-search{display:flex;align-items:center;gap:6px;height:28px;border:1px solid var(--dsw-alias-border-l3,#d7dce3);border-radius:8px;padding:0 4px 0 8px}
.dsh-env-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary,#20242b);font:inherit}
.dsh-env-list{display:flex;flex-direction:column;gap:4px;min-height:0;overflow:auto}
.dsh-env-list.compact{gap:1px}
.dsh-env-item{display:flex;align-items:center;gap:4px;border:1px solid transparent;border-radius:8px;padding:3px 4px 3px 8px;background:transparent}
.dsh-env-item.on{border-color:var(--dsw-alias-state-business-primary,#3b82f6);background:var(--dsw-alias-interactive-bg-hover,#eef1f4)}
.dsh-env-select{flex:1;min-width:0;text-align:left;border:0;padding:3px 0;background:transparent;cursor:pointer;font:inherit;color:inherit}
.dsh-env-select:hover{color:var(--dsw-alias-label-primary,#20242b)}
.dsh-env-item-actions{opacity:0;transition:opacity 120ms ease}
.dsh-env-item:hover .dsh-env-item-actions,.dsh-env-item.on .dsh-env-item-actions,.dsh-env-item:focus-within .dsh-env-item-actions{opacity:1}
.dsh-env-list.compact .dsh-env-meta{display:none}
.dsh-env-meta{color:var(--dsw-alias-label-tertiary,#687384);font-size:11px}
.dsh-env-repos{display:flex;flex-direction:column;gap:2px}
.dsh-env-repo{text-align:left;border:1px solid transparent;border-radius:6px;padding:4px 6px;background:transparent;cursor:pointer;font:inherit;color:inherit}
.dsh-env-repo.on{border-color:var(--dsw-alias-state-business-primary,#3b82f6);background:var(--dsw-alias-interactive-bg-hover,#eef1f4)}
.dsh-env-err{color:#b42318;white-space:pre-wrap;font-size:12px}
`
    async function api(method, path, body) {
      const res = await fetch(`${API}${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const text = await res.text()
      if (!res.ok) throw new Error(text)
      if (!text) return null
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    }
    async function addWatchlist(repo) {
      const res = await fetch(ROLE_REPOS, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repo }),
      })
      const text = await res.text()
      if (!res.ok) throw new Error(text)
    }

    function EnvironmentsBrowser({ wide }) {
      const [envs, setEnvs] = useState([])
      const [sel, setSel] = useState(null)
      const [selRepo, setSelRepo] = useState(null)
      const [err, setErr] = useState('')
      const [busy, setBusy] = useState(false)
      const [searchOpen, setSearchOpen] = useState(false)
      const [query, setQuery] = useState('')
      const [compact, setCompact] = useState(false)
      async function reload() {
        const [list, selected] = await Promise.all([api('GET', '/environments'), api('GET', '/selected')])
        setEnvs(list)
        if (selected?.id) setSel(selected.id)
        else if (sel && !list.some(e => e.id === sel)) setSel(null)
        setSelRepo(selected?.repo ?? null)
      }
      useEffect(() => {
        reload().catch(e => setErr(String(e.message || e)))
      }, [])
      async function run(fn) {
        setBusy(true)
        setErr('')
        try {
          await fn()
          await reload()
        } catch (e) {
          setErr(String(e.message || e))
        } finally {
          setBusy(false)
        }
      }
      const current = envs.find(e => e.id === sel)
      const filtered = envs.filter(e => e.id.toLowerCase().includes(query.trim().toLowerCase()))
      if (!wide) {
        return h('div', { className: 'dsh-env-root', title: 'Environments' }, 'E')
      }

      return h(
        'div',
        { className: 'dsh-env-root' },
        h(
          'div',
          { className: 'dsh-env-header' },
          h('span', { className: 'dsh-env-title' }, 'Environments'),
          h(
            'div',
            { className: 'dsh-env-actions' },
            h(
              Tooltip,
              { label: searchOpen ? 'Close search' : 'Search environments', side: 'bottom', delayMs: 500 },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-env-icon',
                  'aria-label': searchOpen ? 'Close search' : 'Search environments',
                  'aria-expanded': searchOpen,
                  onClick: () => setSearchOpen(v => !v),
                },
                h(IconSearchOutline16),
              ),
            ),
            h(
              Tooltip,
              { label: compact ? 'Standard view' : 'Compact view', side: 'bottom', delayMs: 500 },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-env-icon',
                  'aria-label': compact ? 'Standard view' : 'Compact view',
                  'aria-pressed': compact,
                  onClick: () => setCompact(v => !v),
                },
                h(IconPersonalizationOutline16),
              ),
            ),
            h(
              Tooltip,
              { label: 'New environment', side: 'bottom', delayMs: 500 },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-env-icon',
                  'aria-label': 'New environment',
                  disabled: busy,
                  onClick: () => run(() => api('POST', '/environments')),
                },
                h(IconProjectAddOutline16),
              ),
            ),
          ),
        ),
        searchOpen &&
          h(
            'div',
            { className: 'dsh-env-search' },
            h(IconSearchOutline16),
            h('input', {
              autoFocus: true,
              type: 'search',
              value: query,
              placeholder: 'Search environments',
              'aria-label': 'Search environments',
              onChange: e => setQuery(e.target.value),
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-env-icon',
                'aria-label': 'Close search',
                onClick: () => {
                  setQuery('')
                  setSearchOpen(false)
                },
              },
              h(IconCloseFill14),
            ),
          ),
        err && h('div', { className: 'dsh-env-err' }, err),
        h(
          'div',
          { className: `dsh-env-list${compact ? ' compact' : ''}` },
          filtered.map(e =>
            h(
              'div',
              { key: e.id, className: `dsh-env-item${sel === e.id ? ' on' : ''}` },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-env-select',
                  onClick: () => void run(() => api('POST', `/environments/${encodeURIComponent(e.id)}/select`)),
                },
                e.id,
                h('div', { className: 'dsh-env-meta' }, `${e.components.length} components`),
              ),
              h(
                'div',
                { className: 'dsh-env-item-actions' },
                h(
                  Tooltip,
                  { label: 'Add component', side: 'bottom', delayMs: 500 },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-env-icon',
                      'aria-label': `Add component to ${e.id}`,
                      disabled: busy,
                      onClick: () => {
                        const repo = window.prompt('GitHub owner/repo or URL')
                        if (repo)
                          void run(() => api('POST', `/environments/${encodeURIComponent(e.id)}/components`, { repo }))
                      },
                    },
                    h(IconPlusOutline16),
                  ),
                ),
                h(
                  Tooltip,
                  { label: 'Reset environment', side: 'bottom', delayMs: 500 },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-env-icon',
                      'aria-label': `Reset ${e.id}`,
                      disabled: busy,
                      onClick: () => void run(() => api('POST', `/environments/${encodeURIComponent(e.id)}/reset`)),
                    },
                    h(IconRefreshOutline16),
                  ),
                ),
                h(
                  Tooltip,
                  { label: 'Delete environment', side: 'bottom', delayMs: 500 },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-env-icon',
                      'aria-label': `Delete ${e.id}`,
                      disabled: busy,
                      onClick: () => void run(() => api('DELETE', `/environments/${encodeURIComponent(e.id)}`)),
                    },
                    h(IconTrashOutline16),
                  ),
                ),
              ),
            ),
          ),
        ),
        current &&
          h(
            'div',
            { className: 'dsh-env-repos' },
            h(
              'button',
              {
                type: 'button',
                disabled: busy || !selRepo,
                onClick: () => void run(() => addWatchlist(selRepo)),
              },
              'Add selected to watchlist',
            ),
            current.components.length
              ? current.components.map(c => {
                  const ref = `${c.owner}/${c.repo}`
                  return h(
                    'button',
                    {
                      key: ref,
                      type: 'button',
                      className: `dsh-env-repo${selRepo === ref ? ' on' : ''}`,
                      onClick: () => void run(() => api('POST', '/selected-repo', { repo: ref })),
                    },
                    ref,
                  )
                })
              : h('div', { className: 'dsh-env-meta' }, 'No components'),
          ),
      )
    }

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
        return () => style.remove()
      }, 'env-sidebar')
      ctx.slots.inject('sidebar.workspaces', () =>
        ctx.slots.register({ name: 'sidebar.workspaces', priority: -10 }, EnvironmentsBrowser),
      )
    }

    module.exports.apply = apply
    module.exports.inject = ['slots']
    return module.exports
  },
})
