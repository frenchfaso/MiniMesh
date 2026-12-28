import { check, finite, record } from './schema.js'

// Match the most specific common names first, including e.g. Walk_Forward,
// RobotIdle01 and mixamo-style prefixes. Preserve clip order for extras.
const aliases = {
  idle: ['idle', 'idleloop', 'stand', 'standing', 'rest', 'breathing'],
  walk: ['walk', 'walking', 'walkforward', 'walkfwd', 'move'],
  run: ['run', 'running', 'runforward', 'jog', 'sprint'],
  a: ['jump', 'jumping', 'hop'],
  b: ['dodge', 'roll', 'evade', 'dash'],
  x: ['attack', 'punch', 'slash', 'strike', 'shoot'],
  y: ['interact', 'use', 'pickup', 'grab'],
}
const slots = Object.keys(aliases)
export function bindings(names, options = {}) {
  check(names.length, 'Create an animation clip first')
  check(
    record(options) && Object.keys(options).every((k) => slots.includes(k) || k === 'speed'),
    'Expected {idle,walk,run,a,b,x,y,speed}',
  )
  const { speed } = options
  check(
    speed === undefined || (finite(speed) && speed > 0),
    'Expected positive speed in units per second',
  )
  const result = {}
  const available = new Set(names)
  for (const slot of slots)
    if (Object.hasOwn(options, slot)) {
      const name = options[slot]
      check(name === null || names.includes(name), 'Unknown clip ' + name)
      result[slot] = name
      available.delete(name)
    }
  const normalized = names.map((name) => {
    const tokens = name
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean)
    return { name, tokens, full: tokens.join('') }
  })
  for (const exact of [true, false]) {
    for (const slot of slots) {
      if (slot in result) continue
      for (const alias of aliases[slot]) {
        const match = normalized.find(
          (o) => available.has(o.name) && (exact ? o.full === alias : o.tokens.includes(alias)),
        )
        if (!match) continue
        result[slot] = match.name
        available.delete(match.name)
        break
      }
    }
  }
  for (const slot of ['a', 'x', 'y', 'b']) {
    if (slot in result) continue
    const name = available.values().next().value
    if (!name) break
    result[slot] = name
    available.delete(name)
  }
  return result
}

export const keys = {
  Space: 'a',
  KeyK: 'b',
  KeyJ: 'x',
  KeyL: 'y',
  KeyQ: 'prev',
  KeyE: 'next',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  ShiftLeft: 'fast',
  ShiftRight: 'fast',
  KeyC: 'slow',
}
const buttons = [
  'a',
  'b',
  'x',
  'y',
  'prev',
  'next',
  'slow',
  'fast',
  null,
  'start',
  null,
  null,
  'up',
  'down',
  'left',
  'right',
]
function stick(x = 0, y = 0) {
  const length = Math.hypot(x, y)
  if (length <= 0.16) return [0, 0]
  const factor = Math.min(1, (length - 0.16) / 0.84) / length
  return [x * factor, y * factor]
}
export function input(pad, held) {
  const pressed = new Set([...held].map((code) => keys[code]))
  if (pad)
    buttons.forEach((name, i) => {
      const button = pad.buttons[i]
      if (name && (button?.pressed || button?.value > 0.5)) pressed.add(name)
    })
  const axis = (a, b) => Number(pressed.has(a)) - Number(pressed.has(b))
  const x = axis('right', 'left'),
    y = axis('down', 'up')
  const [dx, dy] = stick(pad?.axes[0], pad?.axes[1])
  const [rx, ry] = stick(pad?.axes[2], pad?.axes[3])
  const length = Math.hypot(x, y)
  // Keyboard and D-pad walk at full stride. Hold Shift/RT to sprint.
  const move = length ? [(x / length) * 0.68, (y / length) * 0.68] : [dx, dy]
  return { pressed, move, orbit: [rx, ry] }
}

export class Controller {
  previous = new Set()
  time = 0
  phase = 0
  action = null
  current = null
  cycle = -1
  constructor(animation, options, height) {
    this.animation = animation
    this.names = [...animation.clips.keys()]
    this.map = bindings(this.names, options)
    const strideSpeed = animation.clips.get(this.map.walk)?.walkSpeed
    this.speed = options.speed ?? strideSpeed ?? height * 0.9
    this.runSpeed =
      options.speed === undefined && this.map.run
        ? (animation.clip(this.map.run).walkSpeed ?? this.speed * 1.8)
        : this.speed * 1.8
  }
  tick(dt, { pressed, move }) {
    const rising = (key) => pressed.has(key) && !this.previous.has(key)
    const { map, animation } = this
    const amount = Math.min(1, Math.hypot(...move))
    // Hysteresis avoids repeatedly restarting the fade near the run threshold.
    this.running = pressed.has('fast') || amount > (this.running ? 0.75 : 0.82)
    const fast = this.running
    const elapsed = dt * (pressed.has('slow') ? 0.25 : 1)
    let trigger
    if (rising('prev') || rising('next')) {
      const n = this.names.length
      this.cycle = (this.cycle + (rising('next') ? 1 : this.cycle < 0 ? 0 : -1) + n) % n
      trigger = this.names[this.cycle]
    } else {
      for (const key of ['a', 'b', 'x', 'y'])
        if (rising(key) && map[key]) {
          trigger = map[key]
          break
        }
    }
    this.previous = pressed
    if (this.action && this.time >= animation.clip(this.action).duration) this.action = null
    if (trigger) this.action = trigger
    const gait = amount > 0 && (fast ? map.run || map.walk : map.walk || map.run)
    const next = this.action || gait || map.idle || null
    if (trigger || next !== this.current) {
      this.from = animation.capture()
      this.fade = 0
      this.time = 0
      this.current = next
    }
    const distance =
      gait && !this.action
        ? (fast ? this.runSpeed : this.speed) * elapsed * Math.min(1, amount / 0.68)
        : 0
    if (next) {
      const duration = animation.clip(next).duration
      if (this.action) this.time = Math.min(duration, this.time + elapsed)
      else if (gait) {
        const rate = Math.min(1, amount / 0.68) * (fast && !map.run ? 1.8 : 1)
        this.phase = (this.phase + (elapsed * rate) / duration) % 1
        this.time = this.phase * duration
      } else this.time = (this.time + elapsed) % duration
      animation.sample(next, this.time)
    } else animation.reset()
    if (this.from) {
      this.fade = Math.min(1, this.fade + elapsed / 0.14)
      const u = this.fade
      animation.restore(this.from, 1 - u * u * (3 - 2 * u))
      if (u === 1) this.from = null
    }
    return distance
  }
}
