import { keys } from '../animation/controller.js'
import { activeGamepad } from './gamepads.js'
import { scriptTrust } from './trust.js'

export function createPlayMode({
  views,
  world,
  graph,
  layout,
  status,
  invalidate,
  animation,
  onExit,
  session,
}) {
  const toggle = document.querySelector('#controller')
  const label = document.querySelector('#playing')
  const help = document.querySelector('dialog')
  const trust = scriptTrust(graph)
  const held = new Set(),
    taps = new Set()
  let previousStart = false,
    watching = false,
    scriptError,
    saved,
    stamp
  const { camera, target, el } = views[0]
  const play = session({ world, camera, target, graph, animation, label, fail: scriptFailure })
  const drag = [0, 0]
  let zoom = 0
  el?.addEventListener('pointermove', (e) => {
    if (!play.active || !(e.buttons & 1)) return
    const scale = (2 * Math.PI) / Math.max(1, el.clientHeight)
    drag[0] += e.movementX * scale
    drag[1] += e.movementY * scale
  })
  el?.addEventListener('wheel', (e) => {
    if (play.active) zoom += Math.sign(e.deltaY) * 0.1
  })
  function gamepad() {
    try {
      return activeGamepad(Array.from(navigator.getGamepads?.() ?? []), watch)
    } catch {
      return undefined
    }
  }

  function clearInput() {
    held.clear()
    taps.clear()
    zoom = drag[0] = drag[1] = 0
  }
  function exit() {
    if (!saved) return
    const leavingGym = saved.gym
    play.exit()
    if (views[0].controls) views[0].controls.enabled = true
    clearInput()
    const previous = saved.layout
    saved = null
    toggle.setAttribute('aria-pressed', 'false')
    toggle.setAttribute('aria-label', 'Play Mode')
    toggle.title = 'Play (Enter or Start)'
    document.body?.classList.remove('in-play')
    label.hidden = true
    layout(previous)
    onExit(leavingGym)
    watch()
  }
  function scriptFailure(message) {
    exit()
    scriptError = message
    label.textContent = message
    label.hidden = false
    invalidate()
  }

  function start(options = true) {
    if (options === false) return exit()
    if (trust?.dialog.open) throw Error('Close Project trust before Play')
    if (!options || (options !== true && (typeof options !== 'object' || Array.isArray(options))))
      throw Error('Expected controller options or boolean')
    const { allow, ...settings } = options
    const project = graph()
    play.start(settings, allow)
    clearInput()
    if (views[0].controls) views[0].controls.enabled = false
    const gym = settings.player !== false && (settings.gym ?? (project ? !!project.course : true))
    scriptError = undefined
    if (!saved) {
      const previous = status().view
      layout('perspective')
      saved = { layout: previous }
    }
    saved.gym = !!gym
    stamp = performance.now()
    toggle.setAttribute('aria-pressed', 'true')
    toggle.setAttribute('aria-label', 'Stop Play Mode')
    toggle.title = 'Stop (Esc)'
    document.body?.classList.add('in-play')
    label.hidden = false
    invalidate()
  }
  function toggleMode() {
    if (play.active) exit()
    else if (!toggle.hidden) {
      try {
        start()
      } catch (e) {
        label.textContent = e.message
        label.hidden = false
        setTimeout(() => {
          if (!play.active) label.hidden = true
        }, 4000)
      }
    }
  }
  function readStart(pad) {
    const down = !!pad?.buttons[9]?.pressed
    const rising = down && !previousStart
    previousStart = down
    if (
      rising &&
      !help.open &&
      !trust?.dialog.open &&
      !document.querySelector('#inspect')?.open &&
      document.hasFocus()
    )
      toggleMode()
  }
  // Wait for Start only while a supported pad and playable scene exist.
  function watch() {
    if (watching || play.active || toggle.hidden || !gamepad()) return
    watching = true
    requestAnimationFrame(() => {
      watching = false
      if (play.active || toggle.hidden) return
      readStart(gamepad())
      watch()
    })
  }
  function refresh() {
    trust?.refresh()
    if (scriptError) label.hidden = true
    scriptError = undefined
    toggle.hidden = graph()
      ? !graph().body && !graph().ground && !graph().scripts?.length
      : animation()?.external || !animation()?.clips.size || !animation().rig.meshes.size
    if (toggle.hidden) previousStart = false
    watch()
  }

  function tick() {
    if (!play.active) return false
    const now = performance.now(),
      dt = Math.max(0, Math.min(0.1, (now - stamp) / 1000))
    stamp = now
    const pad = gamepad()
    readStart(pad)
    if (!play.active) return false
    if (!help.open && document.hasFocus()) {
      play.tick(dt, pad, new Set([...held, ...taps]), drag, zoom)
      taps.clear()
      zoom = drag[0] = drag[1] = 0
    }
    invalidate()
    return true
  }
  toggle.addEventListener('click', toggleMode)
  window.addEventListener('gamepadconnected', () => {
    watch()
    invalidate()
  })
  window.addEventListener('gamepaddisconnected', () => {
    previousStart = false
    invalidate()
  })
  window.addEventListener('focus', () => {
    stamp = performance.now()
    watch()
    invalidate()
  })
  window.addEventListener('blur', clearInput)
  window.addEventListener('pagehide', exit)
  window.addEventListener('keyup', (e) => held.delete(e.code))
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        toggle.hidden ||
        help.open ||
        trust?.dialog.open ||
        document.querySelector('#inspect')?.open ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        e.target.isContentEditable ||
        e.target.closest('input, textarea, select, #divider')
      )
        return
      if (
        (e.code === 'Enter' && !e.target.closest('button')) ||
        (play.active && e.code === 'Escape')
      ) {
        e.preventDefault()
        if (!e.repeat) toggleMode()
      } else if (play.active && (graph()?.scripts?.length || Object.hasOwn(keys, e.code))) {
        e.preventDefault()
        held.add(e.code)
        if (!e.repeat) taps.add(e.code)
      }
    },
    true,
  )
  help.addEventListener('close', () => {
    stamp = performance.now()
    invalidate()
  })
  refresh()
  return {
    start,
    exit,
    refresh,
    tick,
    info: play.info,
    query: play.query,
    get error() {
      return scriptError
    },
    get active() {
      return play.active
    },
  }
}
