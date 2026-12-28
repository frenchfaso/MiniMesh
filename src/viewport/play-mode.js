import { Box3, Vector3, Spherical } from 'three'
import { Controller, keys, input } from '../animation/controller.js'
import { round, xyz } from '../animation/schema.js'

// Temporary sandbox for a single character. Only the preview group moves.
// The editable rig, saved camera and clip playback are restored on exit.
export function createPlayMode({ views, world, layout, status, invalidate, animation, resume }) {
  const view = views[0],
    { camera, target } = view
  const toggle = document.querySelector('#controller')
  const label = document.querySelector('#playing')
  const help = document.querySelector('dialog')
  const held = new Set(),
    taps = new Set()
  let player = null,
    saved = null,
    stamp = 0,
    previousStart = false,
    watching = false
  const center = new Vector3(),
    offset = new Vector3()
  let yaw = 0
  function gamepad() {
    try {
      return Array.from(navigator.getGamepads?.() ?? []).find(
        (p) => p?.connected && p.mapping === 'standard',
      )
    } catch {
      return undefined
    }
  }
  function info() {
    return player
      ? {
          clip: player.current,
          time: round(player.time),
          mapping: { ...player.map },
          speed: round(player.speed),
          offset: xyz(offset),
          gamepad: !!gamepad(),
        }
      : null
  }
  function exit() {
    if (!player) return
    player = null
    held.clear()
    taps.clear()
    world.position.set(0, 0, 0)
    world.rotation.set(0, 0, 0)
    world.updateMatrixWorld(true)
    target.copy(saved.target)
    camera.copy(saved.camera)
    animation().restore(saved.pose)
    toggle.setAttribute('aria-pressed', 'false')
    label.hidden = true
    layout(saved.layout)
    saved = null
    resume()
    watch()
  }
  function start(options = true) {
    if (options === false) {
      exit()
      return
    }
    const a = animation()
    if (!a?.clips.size) throw Error('Create a clip before entering Play Mode')
    // Use stable rest bounds even when invoked in the middle of a jump or turn.
    const pose = saved?.pose ?? a.capture()
    let bounds = saved?.bounds
    if (!bounds) {
      a.reset()
      bounds = new Box3().setFromObject(world, true)
      a.restore(pose)
    }
    if (bounds.isEmpty()) throw Error('Play Mode requires a visible model')
    const size = bounds.getSize(new Vector3())
    const next = new Controller(a, options === true ? {} : options, Math.max(0.01, size.y))
    if (player) exit()
    saved = {
      layout: status().view,
      camera: camera.clone(),
      target: target.clone(),
      pose,
      bounds,
    }
    layout('perspective')
    player = next
    a.reset()
    bounds.getCenter(center)
    offset.set(0, 0, 0)
    yaw = 0
    target.copy(center)
    const half = Math.atan(Math.tan((Math.PI * camera.fov) / 360) * Math.min(camera.aspect, 1))
    const distance = Math.max(0.1, (0.57 * size.length()) / Math.sin(half))
    camera.position.set(0, 0.23, 1).normalize().multiplyScalar(distance).add(center)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    stamp = performance.now()
    toggle.setAttribute('aria-pressed', 'true')
    label.hidden = false
    player.tick(0, input(null, new Set()))
    label.textContent = 'Play  ·  ' + (player.current ?? 'Rest') + '  ·  Esc to exit'
    invalidate()
  }
  function toggleMode() {
    if (player) exit()
    else if (!toggle.hidden) start()
  }
  function readStart(pad) {
    const down = !!pad?.buttons[9]?.pressed
    const rising = down && !previousStart
    previousStart = down
    if (rising && !help.open && document.hasFocus()) toggleMode()
  }
  // Wait for Start only while a standard pad and playable clips exist.
  function watch() {
    if (watching || player || toggle.hidden || !gamepad()) return
    watching = true
    requestAnimationFrame(() => {
      watching = false
      if (player || toggle.hidden) return
      readStart(gamepad())
      watch()
    })
  }
  function refresh() {
    toggle.hidden = !animation()?.clips.size || !animation().rig.meshes.size
    if (toggle.hidden) previousStart = false
    watch()
  }
  function tick() {
    if (!player) return false
    const now = performance.now()
    const dt = Math.max(0, Math.min(0.1, (now - stamp) * 0.001))
    stamp = now
    const pad = gamepad()
    readStart(pad)
    if (!player) return false
    if (help.open || !document.hasFocus()) return true
    const state = input(pad, new Set([...held, ...taps]))
    taps.clear()
    // Solve targets in character space even after travelling through the preview.
    world.position.set(0, 0, 0)
    world.rotation.y = 0
    world.updateMatrixWorld(true)
    const distance = player.tick(dt, state)
    const [rx, ry] = state.orbit
    if (rx || ry) {
      const orbit = new Spherical().setFromVector3(camera.position.clone().sub(target))
      orbit.theta -= rx * dt * 2.7
      orbit.phi = Math.min(Math.PI - 0.05, Math.max(0.05, orbit.phi + ry * dt * 2))
      camera.position.setFromSpherical(orbit).add(target)
      camera.lookAt(target)
    }
    if (distance) {
      const [x, z] = state.move
      const dir = camera.position.clone().sub(target)
      const angle = Math.atan2(dir.x, dir.z) + Math.atan2(x, z)
      const delta = new Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(distance)
      const difference = angle - yaw
      yaw += Math.atan2(Math.sin(difference), Math.cos(difference)) * (1 - Math.exp(-16 * dt))
      offset.add(delta)
      target.add(delta)
      camera.position.add(delta)
    }
    world.rotation.y = yaw
    world.position.copy(center).sub(center.clone().applyQuaternion(world.quaternion)).add(offset)
    world.updateMatrixWorld(true)
    const title =
      'Play  ·  ' + (player.current ?? 'Rest') + '  ·  ' + (pad ? 'Start' : 'Esc') + ' to exit'
    if (label.textContent !== title) label.textContent = title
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
  window.addEventListener('blur', () => {
    held.clear()
    taps.clear()
  })
  window.addEventListener('keyup', (e) => held.delete(e.code))
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        toggle.hidden ||
        help.open ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        e.target.isContentEditable ||
        e.target.closest('input, textarea, select')
      )
        return
      if ((e.code === 'Enter' && !e.target.closest('button')) || (player && e.code === 'Escape')) {
        e.preventDefault()
        if (!e.repeat) toggleMode()
      } else if (player && Object.hasOwn(keys, e.code)) {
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
    info,
    get active() {
      return !!player
    },
  }
}
