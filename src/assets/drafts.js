// Named projects only. Drafts are transient rendered views, never library entries.
// A watcher requests a poster on arrival. Idle editors send no image traffic.
export function draftFeed(name, draw, changed, Channel = globalThis.BroadcastChannel) {
  if (!name || !Channel) return
  const channel = new Channel('slopstudio-drafts:' + name)
  const id = crypto.randomUUID()
  const watchers = new Map(),
    rows = new Map()
  let draft,
    poster,
    watching = false,
    timer,
    tick,
    last = 0,
    updated = 0,
    closed = false
  function send(type, fields) {
    if (!closed) channel.postMessage({ type, id, ...fields })
  }
  function drop(key) {
    if (rows.delete(key)) changed(rows)
  }
  function prune() {
    const cutoff = Date.now() - 65000
    for (const [key, viewer] of watchers) if (viewer.seen < cutoff) watchers.delete(key)
    for (const [key, row] of rows) if (row.seen < cutoff) drop(key)
  }
  function publish() {
    if (!draft || timer || !watchers.size) return
    timer = setTimeout(
      () => {
        timer = null
        prune()
        if (!draft || !watchers.size || closed) return
        last = Date.now()
        poster ??= draw()
        if (poster) send('draft', { ...draft, preview: poster })
      },
      Math.max(0, last + 700 - Date.now()),
    )
  }
  channel.onmessage = ({ data: m }) => {
    if (!m || typeof m.id !== 'string' || m.id === id || closed) return
    if (m.type === 'join' && watching) send('watch')
    else if (m.type === 'watch') {
      watchers.set(m.id, { seen: Date.now(), lastOrbit: watchers.get(m.id)?.lastOrbit ?? 0 })
      if (draft && poster && m.known?.[id] === draft.updated)
        send('alive', { updated: draft.updated })
      else if (draft) publish()
    } else if (m.type === 'alive' && watching) {
      const row = rows.get(m.id)
      if (row && row.updated === m.updated) row.seen = Date.now()
    } else if (m.type === 'leave') {
      watchers.delete(m.id)
    } else if (m.type === 'gone') {
      drop(m.id)
    } else if (m.type === 'orbit' && m.target === id && draft && watchers.has(m.id)) {
      const viewer = watchers.get(m.id)
      if (
        Date.now() - viewer.lastOrbit < 55 ||
        !Array.isArray(m.pose) ||
        m.pose.length !== 3 ||
        !m.pose.every(Number.isFinite)
      )
        return
      viewer.lastOrbit = Date.now()
      const preview = draw(m.pose)
      if (preview) send('frame', { target: m.id, preview })
    } else if (
      watching &&
      (m.type === 'draft' || m.type === 'frame') &&
      typeof m.preview === 'string' &&
      m.preview.length < 800000 &&
      /^data:image\/(webp|png|jpeg);base64,/.test(m.preview)
    ) {
      const row = rows.get(m.id)
      if (m.type === 'frame') {
        if (row && m.target === id) frame?.(m.id, m.preview)
        return
      }
      if (
        typeof m.name !== 'string' ||
        typeof m.author !== 'string' ||
        !['scene', 'model'].includes(m.kind) ||
        !Number.isFinite(m.updated)
      )
        return
      if (row?.updated === m.updated) {
        row.seen = Date.now()
        return
      }
      rows.set(m.id, {
        id: m.id,
        name: m.name.slice(0, 64),
        author: m.author.slice(0, 40),
        kind: m.kind,
        updated: m.updated,
        preview: m.preview,
        seen: Date.now(),
      })
      changed(rows)
    }
  }
  let frame
  function watch(on) {
    if (watching === on) return
    watching = on
    clearInterval(tick)
    if (on) {
      send('watch')
      tick = setInterval(() => {
        prune()
        send('watch', {
          known: Object.fromEntries([...rows].map(([key, row]) => [key, row.updated])),
        })
      }, 20000)
    } else {
      send('leave')
      frame = null
      rows.clear()
    }
  }
  send('join')
  return {
    watch,
    update(info) {
      if (draft && !info) send('gone')
      draft = info && {
        name: info.name,
        kind: info.kind,
        author: info.author || 'Tab ' + id.slice(0, 4),
        updated: (updated = Math.max(Date.now(), updated + 1)),
      }
      poster = null
      publish()
    },
    orbit(target, pose, receive) {
      frame = receive
      if (target && watching) send('orbit', { target, pose })
    },
    close() {
      watch(false)
      if (draft) send('gone')
      closed = true
      clearTimeout(timer)
      channel.close()
    },
  }
}
