window.__ModuleLoader__.load({
  id: '@dangosys/dsh-env-sidebar',
  factory: (require) => {
    const module = { exports: {} }
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement
    const API = '/integrations/env-builder'
    const STYLE_ID = 'dsh-env-sidebar-style'
    const CSS = `
.dsh-env-root{display:flex;flex-direction:column;gap:8px;padding:8px 10px;min-height:0;height:100%;box-sizing:border-box;font:13px system-ui}
.dsh-env-title{font-weight:650;font-size:13px;margin:2px 0 4px}
.dsh-env-row{display:flex;gap:6px;flex-wrap:wrap}
.dsh-env-btn{border:1px solid var(--dsw-alias-border-l2,#c8ced8);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:8px;padding:4px 8px;cursor:pointer;font:inherit}
.dsh-env-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#eef1f4)}
.dsh-env-list{display:flex;flex-direction:column;gap:4px;min-height:0;overflow:auto}
.dsh-env-item{text-align:left;border:1px solid transparent;border-radius:8px;padding:6px 8px;background:transparent;cursor:pointer;font:inherit}
.dsh-env-item.on{border-color:var(--dsw-alias-state-business-primary,#3b82f6);background:var(--dsw-alias-interactive-bg-hover,#eef1f4)}
.dsh-env-meta{color:var(--dsw-alias-label-tertiary,#687384);font-size:11px}
.dsh-env-err{color:#b42318;white-space:pre-wrap;font-size:12px}
.dsh-env-fold{border:1px solid var(--dsw-alias-border-l2,#c8ced8);border-radius:8px;margin-top:4px}
.dsh-env-fold summary{cursor:pointer;padding:6px 8px;font-weight:600}
.dsh-env-sess{display:block;width:100%;text-align:left;border:0;background:transparent;padding:4px 10px;cursor:pointer;font:inherit}
.dsh-env-sess:hover{background:var(--dsw-alias-interactive-bg-hover,#eef1f4)}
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
      try { return JSON.parse(text) } catch { return text }
    }

    function foldSessions(snapshot) {
      if (!snapshot) return { groups: [], other: [] }
      const byId = new Map(snapshot.agents.map((a) => [a.id, a]))
      const children = new Map()
      for (const e of snapshot.edges) {
        if (!children.has(e.from)) children.set(e.from, [])
        children.get(e.from).push(e.to)
      }
      const covered = new Set()
      const groups = []
      for (const router of snapshot.agents.filter((a) => a.routerFor)) {
        const kids = []
        const q = [...(children.get(router.id) || [])]
        const seen = new Set(q)
        while (q.length) {
          const id = q.shift()
          covered.add(id)
          const agent = byId.get(id)
          if (agent) kids.push(agent)
          for (const n of children.get(id) || []) {
            if (!seen.has(n)) { seen.add(n); q.push(n) }
          }
        }
        covered.add(router.id)
        groups.push({ router, kids })
      }
      const other = snapshot.agents.filter((a) => !covered.has(a.id))
      return { groups, other }
    }

    function EnvironmentsBrowser({ wide }) {
      const [envs, setEnvs] = useState([])
      const [sel, setSel] = useState(null)
      const [err, setErr] = useState('')
      const [snapshot, setSnapshot] = useState(null)
      const [busy, setBusy] = useState(false)

      async function reload() {
        const list = await api('GET', '/environments')
        setEnvs(list)
        if (sel && !list.some((e) => e.id === sel)) setSel(null)
      }

      useEffect(() => {
        reload().catch((e) => setErr(String(e.message || e)))
        const onGraph = (ev) => setSnapshot(ev.detail.snapshot)
        document.addEventListener('canvas:graph', onGraph)
        document.addEventListener('canvas:open', onGraph)
        return () => {
          document.removeEventListener('canvas:graph', onGraph)
          document.removeEventListener('canvas:open', onGraph)
        }
      }, [])

      async function run(fn) {
        setBusy(true); setErr('')
        try { await fn(); await reload() } catch (e) { setErr(String(e.message || e)) }
        finally { setBusy(false) }
      }

      const current = envs.find((e) => e.id === sel)
      const folded = foldSessions(snapshot)

      if (!wide) {
        return h('div', { className: 'dsh-env-root', title: 'Environments' }, 'E')
      }

      return h('div', { className: 'dsh-env-root' },
        h('div', { className: 'dsh-env-title' }, 'Environments'),
        h('div', { className: 'dsh-env-row' },
          h('button', { type: 'button', className: 'dsh-env-btn', disabled: busy, onClick: () => run(() => api('POST', '/environments')) }, 'New'),
          h('button', { type: 'button', className: 'dsh-env-btn', disabled: busy || !sel, onClick: () => {
            const repo = window.prompt('GitHub owner/repo or URL')
            if (!repo) return
            void run(() => api('POST', `/environments/${encodeURIComponent(sel)}/components`, { repo }))
          } }, 'Add component'),
          h('button', { type: 'button', className: 'dsh-env-btn', disabled: busy || !sel, onClick: () => run(() => api('POST', `/environments/${encodeURIComponent(sel)}/reset`)) }, 'Reset'),
          h('button', { type: 'button', className: 'dsh-env-btn', disabled: busy || !sel, onClick: () => run(() => api('DELETE', `/environments/${encodeURIComponent(sel)}`)) }, 'Delete'),
        ),
        err && h('div', { className: 'dsh-env-err' }, err),
        h('div', { className: 'dsh-env-list' },
          envs.map((e) => h('button', {
            key: e.id, type: 'button', className: `dsh-env-item${sel === e.id ? ' on' : ''}`,
            onClick: () => setSel(e.id),
          }, e.id, h('div', { className: 'dsh-env-meta' }, `${e.components.length} components`))),
        ),
        current && h('div', { className: 'dsh-env-meta' },
          current.components.map((c) => `${c.owner}/${c.repo}`).join('\n') || 'No components'),
        folded.groups.map(({ router, kids }) => h('details', { key: router.id, className: 'dsh-env-fold', open: true },
          h('summary', null, router.name),
          h('button', { type: 'button', className: 'dsh-env-sess', onClick: () => document.dispatchEvent(new CustomEvent('singularity:human', { detail: router })) }, 'Human'),
          kids.map((a) => h('button', {
            key: a.id, type: 'button', className: 'dsh-env-sess',
            onClick: () => document.dispatchEvent(new CustomEvent('singularity:agent', { detail: a })),
          }, a.name)),
        )),
        folded.other.length > 0 && h('details', { className: 'dsh-env-fold' },
          h('summary', null, 'Other'),
          folded.other.map((a) => h('button', {
            key: a.id, type: 'button', className: 'dsh-env-sess',
            onClick: () => document.dispatchEvent(new CustomEvent('singularity:agent', { detail: a })),
          }, a.name)),
        ),
      )
    }

    function apply(ctx) {
      let stop = null
      const mount = () => {
        if (stop) return
        stop = ctx.slots.register({ name: 'sidebar.workspaces', priority: -10 }, EnvironmentsBrowser)
      }
      const unmount = () => { stop?.(); stop = null }
      ctx.effect(() => {
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
        const onOpen = () => mount()
        const onClose = () => unmount()
        document.addEventListener('canvas:open', onOpen)
        document.addEventListener('canvas:close', onClose)
        return () => {
          document.removeEventListener('canvas:open', onOpen)
          document.removeEventListener('canvas:close', onClose)
          unmount()
          style.remove()
        }
      }, 'env-sidebar')
    }

    module.exports.apply = apply
    module.exports.inject = ['slots']
    return module.exports
  },
})
