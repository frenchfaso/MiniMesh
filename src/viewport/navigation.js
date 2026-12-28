import { MOUSE, TOUCH } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { threeFingerPan } from './pan.js'

export function navigation(
  stage,
  views,
  { layout, resize, invalidate, reset, frame, guides, status, display },
) {
  const orbit = new Map()
  let previous = 'quad'
  const toggle = (v) => {
    if (stage.classList.contains('single')) layout(previous)
    else {
      previous = stage.className === 'wide' ? 'wide' : 'quad'
      layout(v.key)
    }
  }

  for (const v of views) {
    const { camera, el } = v
    const controls = new OrbitControls(camera, el)
    orbit.set(v, controls)
    controls.target = v.target
    controls.zoomToCursor = true
    controls.minDistance = 0.025
    controls.maxDistance = 4500
    controls.mouseButtons.MIDDLE = MOUSE.PAN
    if (camera.isOrthographicCamera) {
      controls.enableRotate = false
      controls.mouseButtons.LEFT = MOUSE.PAN
      controls.touches.ONE = TOUCH.PAN
      controls.minZoom = v.span / 1e6
      controls.maxZoom = v.span / 0.0001
      // Share the gesture delta, preserving any per-view offsets set through the API.
      const last = v.target.clone()
      let zoom
      function remember() {
        last.copy(v.target)
        zoom = camera.zoom
      }
      remember()
      controls.addEventListener('start', remember)
      controls.addEventListener('change', () => {
        const delta = v.target.clone().sub(last)
        for (const other of views.slice(1)) {
          if (other === v) continue
          other.target.add(delta)
          other.camera.position.add(delta)
          other.camera.zoom = Math.max(
            controls.minZoom,
            Math.min(controls.maxZoom, (other.camera.zoom * camera.zoom) / zoom),
          )
          other.camera.updateProjectionMatrix()
        }
        remember()
      })
    }
    controls.addEventListener('change', invalidate)
    threeFingerPan(el, controls)
    el.addEventListener('dblclick', () => toggle(v))
    const button = document.createElement('button')
    button.className = 'expand'
    button.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="enlarge" d="M5 10V5h5m4 0h5v5m0 4v5h-5m-4 0H5v-5"/><path class="restore" d="M10 5v5H5m14 0h-5V5m0 14v-5h5M5 14h5v5"/></svg>'
    button.addEventListener('pointerdown', (e) => e.stopPropagation())
    button.addEventListener('dblclick', (e) => e.stopPropagation())
    button.addEventListener('click', () => toggle(v))
    el.append(button)
    v.button = button
  }
  const split = (key, p) =>
    stage.style.setProperty('--' + key, Math.max(15, Math.min(85, 100 * p)) + '%')
  for (const axis of ['x', 'y', 'xy']) {
    const grip = document.createElement('div')
    grip.className = 'grip ' + axis
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      grip.setPointerCapture(e.pointerId)
      e.preventDefault()
    })
    grip.addEventListener('pointermove', (e) => {
      if (!grip.hasPointerCapture(e.pointerId)) return
      const box = stage.getBoundingClientRect()
      if (axis.includes('x')) split('x', (e.clientX - box.left) / box.width)
      if (axis.includes('y')) split('y', (e.clientY - box.top) / box.height)
      resize()
    })
    stage.append(grip)
  }
  // Desktop trackpads often report a three-finger drag as a primary mouse drag.
  const perspective = orbit.get(views[0])
  function panMode(enabled) {
    perspective.mouseButtons.LEFT = enabled ? MOUSE.PAN : MOUSE.ROTATE
    views[0].el.style.cursor = enabled ? 'move' : ''
  }
  const home = () => {
    panMode(false)
    previous = 'quad'
    stage.style.removeProperty('--x')
    stage.style.removeProperty('--y')
    layout('quad')
    reset()
  }
  document.querySelector('#reset').addEventListener('click', home)
  const shade = document.querySelector('#shade')
  const overlay = document.querySelector('#overlay')
  const grid = document.querySelector('#grid')
  const help = document.querySelector('dialog')
  const names = { solid: 'Shaded + lit', wireframe: 'Wireframe', clay: 'Clay', xray: 'X-ray' }
  const next = { solid: 'wireframe', wireframe: 'clay', clay: 'solid', xray: 'solid' }
  const visible = () => views.filter((v) => !v.el.hidden)
  const active = () => visible().find((v) => v.el.matches(':hover')) ?? visible()[0]
  function refresh() {
    const current = visible()
    const { mode } = current[0].style
    shade.dataset.mode = mode
    const label = current.every((v) => v.style.mode === mode) ? names[mode] : 'Mixed shading'
    shade.title = label + ' → ' + names[next[mode]] + ' (Z)'
    shade.setAttribute('aria-label', 'Cycle shading: ' + shade.title)
    const shaded = current.filter((v) => ['solid', 'clay'].includes(v.style.mode))
    const count = shaded.filter((v) => v.style.overlay).length
    overlay.disabled = !shaded.length
    overlay.setAttribute(
      'aria-pressed',
      !count ? 'false' : count === shaded.length ? 'true' : 'mixed',
    )
    grid.setAttribute('aria-pressed', String(status().grid))
  }
  shade.onclick = () => display(['shade', 'all', next[visible()[0].style.mode]])
  overlay.onclick = () =>
    display(['overlay', 'all', overlay.getAttribute('aria-pressed') !== 'true'])
  grid.onclick = () => guides(!status().grid, status().axes)
  document.querySelector('#help').onclick = () => help.showModal()
  help.querySelector('button').onclick = () => help.close()
  help.addEventListener('click', (e) => {
    if (e.target === help && !help.matches(':hover')) help.close()
  })
  // Pointer users keep Space for the viewport. Tab users can activate focused buttons.
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest('button') && !help.open) e.preventDefault()
  })
  const directions = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }
  window.addEventListener('keydown', (e) => {
    if (
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.target.isContentEditable ||
      e.target.closest('input, textarea, select')
    )
      return
    const key = e.key.toLowerCase()
    if (key === '?') {
      e.preventDefault()
      if (!e.repeat) help.open ? help.close() : help.showModal()
      return
    }
    if (help.open) return
    const v = active()
    const direction = directions[key]
    if (direction || ['+', '=', '-'].includes(key)) {
      const controls = orbit.get(v)
      if (direction && e.shiftKey && !controls.enableRotate) return
      e.preventDefault()
      controls.dispatchEvent({ type: 'start' })
      if (!direction) {
        if (key === '-') controls.dollyOut(0.85)
        else controls.dollyIn(0.85)
      } else {
        const [x, y] = direction
        if (!e.shiftKey) controls.pan(x * 30, y * 30)
        else if (x) controls.rotateLeft((-x * Math.PI) / 12)
        else controls.rotateUp((-y * Math.PI) / 12)
      }
      controls.dispatchEvent({ type: 'end' })
      return
    }
    if ((key === 'pageup' || key === 'pagedown') && stage.classList.contains('quad')) {
      const first = views[0].el
      const step = key === 'pageup' ? 0.05 : -0.05
      split('x', first.clientWidth / stage.clientWidth + (v.el.offsetLeft ? -step : step))
      split('y', first.clientHeight / stage.clientHeight + (v.el.offsetTop ? -step : step))
      resize()
      e.preventDefault()
      return
    }
    if (e.repeat || (e.shiftKey && key !== 'g')) return
    switch (key) {
      case 'p':
        panMode(perspective.mouseButtons.LEFT !== MOUSE.PAN)
        break
      case 'z':
        shade.click()
        break
      case 'w':
        overlay.click()
        break
      case 'g':
        if (e.shiftKey) guides(status().grid, !status().axes)
        else grid.click()
        break
      case 'r':
        home()
        break
      case 'f':
        frame()
        break
      case ' ':
        if (e.target.matches('button:focus-visible')) return
        toggle(v)
        break
      case 'escape':
        if (!stage.classList.contains('single')) return
        layout(previous)
        break
      case '0':
        previous = 'quad'
        layout('quad')
        break
      case '1':
      case '2':
      case '3':
      case '4':
        if (!stage.classList.contains('single')) previous = stage.className
        layout(views[Number(key) - 1].key)
        break
      default:
        return
    }
    e.preventDefault()
  })
  return refresh
}
