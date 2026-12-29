import { checkBatch } from '../api/commands.js'
import { readAsset } from '../assets/library.js'
import { resolveAssets } from '../assets/resolve.js'
import { editProject } from '../scene/project.js'
import { prepareImages, previewScene } from './objects.js'
import { orbitPreview } from './views.js'

// Replay assets in an isolated scene, never through the editor dispatcher.
async function load(row, state) {
  if ((row.local && row.name === state.active) || row.unnamed) return { draw: orbitPreview() }
  if (row.local) state = { ...state, ...state.scenes.get(row.name), active: row.name }
  else {
    const empty = { items: [], recipe: [], palette: new Map() }
    const commands = await readAsset(row.name, empty)
    commands.pop() // frame belongs to the editor
    const rows = await resolveAssets(checkBatch(commands), empty)
    state = editProject(
      empty,
      checkBatch(rows),
      rows.map((_, i) => i),
    )
    state.images = await prepareImages(state, new Map())
  }
  const model = await previewScene(state)
  try {
    return { draw: orbitPreview(model.root), dispose: model.dispose }
  } catch (error) {
    model.dispose()
    throw error
  }
}

// Only the inspected tile owns an orbit camera. Unobserved cards are posters.
export function assetPreview(history, orbit) {
  const dialog = document.querySelector('#inspect')
  const large = dialog.querySelector('img')
  const caption = dialog.querySelector('small')
  let active,
    frame,
    last = 0,
    drag
  function stop() {
    if (!active) return
    clearTimeout(active.wait)
    clearTimeout(frame)
    frame = null
    if (active.row.id) orbit(null)
    if (active.row.preview) active.image.src = active.row.preview
    else active.image.removeAttribute('src')
    active.model?.dispose?.()
    active = drag = null
  }
  function display(item, src) {
    if (item !== active || !src) return
    item.image.src = src
    if (dialog.open) large.src = src
  }
  function request() {
    if (!active?.interactive || frame) return
    frame = setTimeout(
      () => {
        frame = null
        const item = active
        if (!item) return
        last = performance.now()
        const pose = [item.yaw, item.pitch, item.zoom]
        if (item.row.id)
          orbit(item.row.id, pose, (id, src) => {
            if (id === item.row.id) display(item, src)
          })
        else if (item.model) display(item, item.model.draw(pose, dialog.open ? 720 : 360))
      },
      Math.max(0, last + (active.row.id ? 80 : 40) - performance.now()),
    )
  }
  async function prepare(item) {
    item.wait = null
    if (item.row.id) return request()
    try {
      const model = await load(item.row, history.state)
      if (item !== active) return model.dispose?.()
      item.model = model
      request()
    } catch {
      if (item !== active) return
      item.interactive = false
      if (dialog.open) caption.textContent = item.row.detail || 'Saved preview'
    }
  }
  function start(row, image, previous) {
    if (active?.row === row) return
    const lastView = previous?.image.getAttribute('src')
    stop()
    const interactive = ['model', 'scene'].includes(row.kind)
    const item = (active = {
      row,
      image,
      interactive,
      yaw: previous?.yaw ?? 0.62,
      pitch: previous?.pitch ?? 0.36,
      zoom: previous?.zoom ?? 1,
    })
    if (interactive && lastView) image.src = lastView
    if (interactive && !previous && !dialog.open) item.wait = setTimeout(() => prepare(item), 240)
    else if (interactive) prepare(item)
  }
  function expand(row, image) {
    start(row, image)
    dialog.querySelector('h2').textContent = row.name
    caption.textContent = [row.detail, active.interactive && 'Drag to orbit · Scroll to zoom']
      .filter(Boolean)
      .join(' · ')
    if (image.hasAttribute('src')) large.src = image.src
    else large.removeAttribute('src')
    if (!dialog.open) dialog.showModal()
    if (active.wait) {
      clearTimeout(active.wait)
      prepare(active)
    } else request()
  }
  dialog.querySelector('button').onclick = () => dialog.close()
  dialog.onclose = () => {
    stop()
    large.removeAttribute('src')
  }
  large.onpointerdown = (e) => {
    if (!active?.interactive) return
    large.setPointerCapture(e.pointerId)
    drag = [e.clientX, e.clientY]
  }
  large.onpointermove = (e) => {
    if (!drag || !large.hasPointerCapture(e.pointerId)) return
    active.yaw -= (e.clientX - drag[0]) * 0.012
    active.pitch = Math.max(-1.5, Math.min(1.5, active.pitch + (e.clientY - drag[1]) * 0.012))
    drag = [e.clientX, e.clientY]
    request()
  }
  large.onlostpointercapture = () => (drag = null)
  large.onwheel = (e) => {
    if (!active?.interactive) return
    e.preventDefault()
    active.zoom = Math.max(0.35, Math.min(3, active.zoom * Math.exp(-e.deltaY * 0.002)))
    request()
  }
  return {
    bind(button, row) {
      const image = button.querySelector('img')
      button.onpointerenter = (e) => {
        if (!dialog.open && e.pointerType === 'mouse') start(row, image)
      }
      button.onpointermove = (e) => {
        if (active?.row !== row || dialog.open || !active.interactive) return
        const rect = button.getBoundingClientRect()
        active.yaw = 0.62 + ((e.clientX - rect.left) / rect.width - 0.5) * Math.PI * 2
        if (!active.wait) request()
      }
      button.onpointerleave = () => {
        if (!dialog.open && active?.row === row) stop()
      }
      button.onclick = () => expand(row, image)
      if (active?.row.key === row.key) {
        start(row, image, active)
        if (dialog.open) expand(row, image)
      }
    },
    remove(key) {
      if (active?.row.key !== key) return
      dialog.close()
      stop()
    },
  }
}
