import { isLevel } from '../scene/nodes.js'
import { orbitPreview, thumbnail } from './views.js'
import { assetPreview } from './asset-preview.js'
import { assetFilter, assets, localAssets } from '../assets/library.js'
import { project, draftLabel } from '../assets/projects.js'
import { draftFeed } from '../assets/drafts.js'

// The browser observes successful edits. Its controls never run scene commands.
export function setupLibrary(history) {
  const panel = document.querySelector('#library')
  const browse = document.querySelector('#browse')
  const input = panel.querySelector('input'),
    filter = panel.querySelector('select')
  const list = panel.querySelector('#tiles'),
    note = panel.querySelector('output')
  const cards = new Map(),
    owners = new WeakMap()
  let catalog, feed, scope, draw, shownState, activePreview, saved, name, dirty
  let drafts = [],
    version = 0
  const viewer = assetPreview(history, (...args) => feed?.orbit(...args))

  function connect() {
    feed?.close()
    scope = project
    drafts = []
    feed = draftFeed(
      scope,
      (pose) => {
        if (scope !== project || draftLabel === false) return
        draw ??= orbitPreview()
        return draw(pose, pose ? 600 : 360)
      },
      (rows) => {
        // Keep author positions stable while several tabs edit at once.
        drafts = [...rows.values()]
        render()
      },
    )
    feed?.watch(!panel.hidden)
  }
  function announce() {
    draw = null
    const state = history.state
    feed?.update(
      dirty &&
        draftLabel !== false &&
        owners.get(state) === project && {
          name: state.active || name || state.items[0]?.id || 'Untitled',
          kind: isLevel(state) ? 'scene' : 'model',
          author: draftLabel,
        },
    )
  }
  connect()
  window.addEventListener('pagehide', () => feed?.close())
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      connect()
      announce()
      refresh()
    }
  })

  function update([op, id, options], before, result, external) {
    const state = history.state
    if (scope !== project) {
      connect()
      dirty = false
      name = saved = catalog = null
      render()
    }
    if (
      (op === 'save' && !options?.material && !options?.clip && !options?.behavior) ||
      (op === 'open' && !options)
    ) {
      saved = state
      name = result?.name ?? id
      owners.set(state, project)
      dirty = false
    } else if (state !== before) {
      if (!owners.has(state))
        owners.set(state, op === 'clear' || !before.recipe.length ? project : owners.get(before))
      if (op === 'clear') name = null
      if (external && before === saved) saved = state
      dirty = state !== saved && !!(state.items.length || isLevel(state) || state.source)
    }
    if (op !== 'import') announce()
    if (['save', 'open', 'import', 'useProject'].includes(op) || !catalog) refresh()
    else if (!panel.hidden) render()
  }

  function tile(row, flash) {
    const card = document.createElement('article')
    card.className = row.id ? 'draft' : ''
    const type = row.kind[0].toUpperCase() + row.kind.slice(1)
    const count =
      row.triangles != null
        ? row.triangles.toLocaleString('en-US') + ' tris'
        : row.parts != null
          ? row.parts + ' parts'
          : ''
    row.detail = [
      type,
      count,
      row.size?.join(' × '),
      row.channels?.join(' · '),
      row.components?.join(' · '),
      row.clips?.join(', '),
      row.author,
      row.rev && 'rev ' + row.rev,
    ]
      .filter(Boolean)
      .join(' · ')
    card.title = row.name + ' · ' + row.detail
    const interactive = ['scene', 'model'].includes(row.kind)
    const target = document.createElement(row.preview || interactive ? 'button' : 'div')
    const img = document.createElement('img')
    img.alt = ''
    img.draggable = false
    img.loading = 'lazy'
    if (row.preview) img.src = row.preview
    target.append(img)
    if (!row.preview) {
      const fallback = document.createElement('i')
      fallback.textContent = row.components?.length
        ? row.components.slice(0, 4).join(' · ') + (row.components.length > 4 ? ' …' : '')
        : type
      target.append(fallback)
    }
    const label = document.createElement('span')
    label.textContent = row.name
    target.append(label)
    const info = document.createElement('small')
    info.textContent = row.id
      ? row.author
      : row.local
        ? 'This tab'
        : type + (row.rev ? ' · r' + row.rev : '')
    card.append(target, info)
    if (row.id) {
      const badge = document.createElement('b')
      badge.textContent = 'Live'
      target.append(badge)
    }
    if (target.tagName === 'BUTTON') viewer.bind(target, row)
    if (flash) card.classList.add('updated')
    return card
  }
  function render() {
    if (panel.hidden) return
    const state = history.state
    if (shownState !== state) {
      shownState = state
      activePreview = state.items.length || isLevel(state) || state.source ? thumbnail() : null
    }
    const current = localAssets(state, catalog?.saved ?? [])
    if (!state.active && activePreview)
      current.push({ kind: 'model', name: name || 'Untitled', unnamed: true })
    for (const row of current) {
      row.local = true
      if (row.name === state.active || row.unnamed) row.preview = activePreview
    }
    const matches = assetFilter(input.value, filter.value === 'draft' ? '' : filter.value)
    const rows =
      filter.value === 'draft' ? drafts : [...drafts, ...(catalog?.saved ?? []), ...current]
    const keep = new Set()
    let index = 0
    for (const item of rows) {
      if (!matches(item) && !(item.author && matches({ ...item, name: item.author }))) continue
      const key = item.id ? 'draft:' + item.id : (item.local ? 'local:' : 'saved:') + item.name
      const stamp = item.local ? state : item.rev || item.updated
      keep.add(key)
      let entry = cards.get(key)
      if (!entry || entry.stamp !== stamp) {
        const card = tile(
          { ...item, key },
          !!entry || !!(catalog && !item.local && item.updated > opened),
        )
        entry?.card.replaceWith(card)
        entry = { stamp, card }
        cards.set(key, entry)
      }
      if (list.children[index] !== entry.card)
        list.insertBefore(entry.card, list.children[index] ?? null)
      index++
    }
    for (const [key, entry] of cards)
      if (!keep.has(key)) {
        viewer.remove(key)
        entry.card.remove()
        cards.delete(key)
      }
    panel.querySelector('h2').textContent = project ? 'Assets · ' + project : 'Assets'
    note.textContent = index
      ? ''
      : input.value || filter.value
        ? 'No matching assets.'
        : 'No assets yet.'
  }
  async function refresh() {
    if (panel.hidden) return
    const request = ++version
    try {
      const rows = await assets(history.state, '', undefined, true)
      if (request !== version || project !== rows.project) return
      catalog = rows
      render()
    } catch (e) {
      if (request === version) note.textContent = e.message
    }
  }

  let opened
  function toggle() {
    panel.hidden = !panel.hidden
    browse.setAttribute('aria-expanded', String(!panel.hidden))
    feed?.watch(!panel.hidden)
    if (!panel.hidden) {
      opened = Date.now()
      refresh()
    } else {
      version++
      for (const key of cards.keys()) viewer.remove(key)
      cards.clear()
      list.replaceChildren()
      drafts = []
      shownState = catalog = activePreview = null
      if (panel.contains(document.activeElement)) browse.focus()
    }
  }
  browse.onclick = panel.querySelector('button').onclick = toggle
  input.oninput = filter.onchange = render
  window.addEventListener('keydown', (e) => {
    if (
      e.defaultPrevented ||
      e.repeat ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.target.isContentEditable ||
      document.body.classList.contains('in-play') ||
      document.querySelector('dialog[open]')
    )
      return
    if (
      (e.code === 'Escape' && !panel.hidden && (e.target !== input || !input.value)) ||
      (e.code === 'KeyB' && !e.target.closest('input,textarea,select'))
    ) {
      e.preventDefault()
      toggle()
    }
  })

  const divider = panel.querySelector('#divider')
  function resize(height) {
    const h = Math.min(innerHeight * 0.65, Math.max(140, height))
    document.body.style.setProperty('--shelf', h + 'px')
    divider.setAttribute('aria-valuenow', Math.round((h / innerHeight) * 100))
  }
  divider.onpointerdown = (e) => {
    if (e.button === 0) divider.setPointerCapture(e.pointerId)
  }
  divider.onpointermove = (e) => {
    if (divider.hasPointerCapture(e.pointerId)) resize(innerHeight - e.clientY)
  }
  divider.onkeydown = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    resize(panel.offsetHeight + (e.key === 'ArrowUp' ? 24 : -24))
  }
  return { update, refresh }
}
