import { launchGame } from './host.js'
import { activeGamepad } from '../viewport/gamepads.js'
export { launchGame }

async function level() {
  const response = await fetch('./game.bin')
  if (!response.ok) throw Error('Missing game.bin')
  return new Uint8Array(await response.arrayBuffer())
}

// Small browser shell for distributed games. Custom hosts can drive
// launchGame directly, using the same input frame as editor Play.
export function play(canvas, onExit = () => {}, { mode = 'sandbox' } = {}) {
  const events = new AbortController(),
    { signal } = events
  const keys = new Set(),
    taps = new Set(),
    drag = [0, 0]
  let wheel = 0,
    stamp = performance.now(),
    frame,
    run,
    start = false
  function stop(message = '') {
    if (signal.aborted) return
    events.abort()
    cancelAnimationFrame(frame)
    run?.stop()
    onExit(message)
  }
  try {
    run = launchGame(canvas, level, { mode, onError: stop })
  } catch (e) {
    stop(e.message)
    return
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Escape') return stop()
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      if (!e.repeat) taps.add(e.code)
      keys.add(e.code)
    },
    { signal },
  )
  window.addEventListener('keyup', (e) => keys.delete(e.code), { signal })
  window.addEventListener(
    'blur',
    () => {
      keys.clear()
      taps.clear()
      wheel = drag[0] = drag[1] = 0
    },
    { signal },
  )
  window.addEventListener('pagehide', () => stop(), { signal })
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!(e.buttons & 1)) return
      const scale = (2 * Math.PI) / Math.max(1, canvas.clientHeight)
      drag[0] += e.movementX * scale
      drag[1] += e.movementY * scale
    },
    { signal },
  )
  canvas.addEventListener('wheel', (e) => (wheel += Math.sign(e.deltaY) * 0.1), { signal })
  function tick(now) {
    const dt = (now - stamp) / 1000
    stamp = now
    if (document.hasFocus()) {
      let pad
      try {
        pad = activeGamepad(Array.from(navigator.getGamepads?.() ?? []), () => {})
      } catch {}
      const down = !!pad?.buttons[9]?.pressed
      if (down && !start) return stop()
      start = down
      run.tick(dt, pad, new Set([...keys, ...taps]), drag, wheel)
      taps.clear()
      wheel = drag[0] = drag[1] = 0
    }
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return stop
}
