import { watchProjects } from '../assets/projects.js'
import { thumbnail } from './views.js'
import { assetFilter, assets } from '../assets/library.js'

// A read-only view. Even an expanded preview has no access to the dispatcher.
export function setupLibrary(history) {
  const dialog = document.querySelector('#library')
  const input = dialog.querySelector('input'),
    filter = dialog.querySelector('select')
  const list = dialog.querySelector('div'),
    note = dialog.querySelector('output')
  let id = 0,
    catalog,
    activePreview,
    shownState
  function label(tag, text, parent = list) {
    const el = document.createElement(tag)
    el.textContent = text
    parent.append(el)
    return el
  }
  function tile({ name, kind, preview, parts, triangles, size, channels, clips }) {
    const card = label('article', '')
    const type = kind[0].toUpperCase() + kind.slice(1)
    const count =
      triangles != null
        ? triangles.toLocaleString('en-US') + (triangles === 1 ? ' tri' : ' tris')
        : parts != null
          ? parts + (parts === 1 ? ' part' : ' parts')
          : null
    const dims = size?.join(' × ')
    const detail = [
      dims,
      channels
        ?.map(
          (c) => ({ map: 'Color', normalMap: 'Normal', orm: 'ORM' })[c] ?? c.replace(/Map$/, ''),
        )
        .join(' · '),
      clips?.join(', '),
    ]
      .filter(Boolean)
      .join(' · ')
    const info = [
      type,
      count ?? (kind === 'texture' ? dims : channels?.length ? channels.length + ' maps' : null),
    ]
      .filter(Boolean)
      .join(' · ')
    card.title = [name, info, detail].filter(Boolean).join(' · ')
    let target = card
    if (preview) {
      const details = label('details', '', card)
      details.name = 'preview'
      target = label('summary', '', details)
      const img = document.createElement('img')
      img.alt = ''
      img.loading = 'lazy'
      img.draggable = false
      img.src = preview
      target.append(img)
      details.ontoggle = () => {
        if (details.open) card.scrollIntoView({ block: 'nearest' })
      }
      if (detail && kind !== 'texture') label('small', detail, details)
    } else {
      const icon = label('i', '', card)
      const paths = {
        scene: 'M3 17l5-8 3 4 4-7 6 11z',
        model: 'M12 3 3 8v9l9 5 9-5V8z M3 8l9 5 9-5 M12 13v9',
        animation: 'M7 4v16l13-8z',
        texture: 'M3 3h18v18H3z M3 16l5-5 4 4 3-3 6 6',
        material: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18 M7 12a5 5 0 0 1 5-5',
      }
      icon.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[kind] + '"/></svg>'
    }
    label('span', name, target)
    label('small', info, card)
  }
  async function refresh() {
    if (!dialog.open) return
    const request = ++id
    try {
      const rows = await assets(history.state, '', undefined, true)
      if (request !== id) return
      if (shownState !== history.state) {
        shownState = history.state
        activePreview = shownState.active ? thumbnail() : null
      }
      for (const row of rows.current)
        if (row.name === history.state.active) row.preview = activePreview
      dialog.querySelector('h2').textContent = rows.project ? 'Assets · ' + rows.project : 'Assets'
      catalog = rows
      render()
    } catch (e) {
      if (request === id) note.textContent = e.message
    }
  }
  // Search in memory while the dialog is open. Do not fetch or decode
  // every saved preview on each keystroke.
  function render() {
    if (!catalog) return
    const matches = assetFilter(input.value, filter.value)
    const current = catalog.current.filter(matches),
      saved = catalog.saved.filter(matches)
    list.replaceChildren()
    for (const [title, rows] of [
      ['In this tab', current],
      [catalog.project ? 'Project library' : 'Saved in this browser', saved],
    ]) {
      if (!rows.length) continue
      label('strong', title)
      rows.forEach(tile)
    }
    note.textContent =
      current.length + saved.length
        ? ''
        : input.value || filter.value
          ? 'No matching assets.'
          : 'No assets yet.'
  }
  function show() {
    shownState = null
    input.value = filter.value = ''
    dialog.showModal()
    input.focus()
    refresh()
  }
  dialog.onclose = () => {
    shownState = null
    catalog = null
    activePreview = null
    list.replaceChildren()
    id++
  }
  document.querySelector('#browse').onclick = show
  dialog.querySelector('button').onclick = () => dialog.close()
  input.oninput = filter.onchange = render
  window.addEventListener('keydown', (e) => {
    if (
      e.code !== 'KeyB' ||
      e.defaultPrevented ||
      e.repeat ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.target.isContentEditable ||
      e.target.closest('input,textarea,select,dialog') ||
      document.body.classList.contains('in-play') ||
      document.querySelector('dialog[open]')
    )
      return
    e.preventDefault()
    show()
  })
  watchProjects(refresh)
  return refresh
}
