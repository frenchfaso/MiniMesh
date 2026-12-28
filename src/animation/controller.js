import { check, finite, record } from './schema.js'

// Match the most specific common names first, including e.g. Walk_Forward,
// RobotIdle01 and mixamo-style prefixes. Preserve clip order for extras.
const actions = {
  idle: ['idle', 'idleloop', 'stand', 'standing', 'rest', 'breathing'],
  back: ['walkback', 'walkbackward', 'walkbackwards', 'backpedal', 'backward', 'backwards'],
  left: ['strafeleft', 'strafel', 'walkleft', 'sidestepleft'],
  right: ['straferight', 'strafer', 'walkright', 'sidestepright'],
  walk: ['walk', 'walking', 'walkforward', 'walkfwd', 'move'],
  run: ['run', 'running', 'runforward', 'jog'],
  sprint: ['sprint', 'sprinting', 'dash'],
  a: ['interact', 'use', 'pickup', 'grab'],
  b: ['jump', 'jumping', 'hop'],
  step: ['stepup'],
  vault: ['vault'],
  hang: ['hang', 'ledgegrab'],
  climb: ['climb'],
  mantle: ['mantle'],
  fall: ['fall', 'falling'],
  land: ['land', 'landing'],
  hardLand: ['hardland', 'hardlanding'],
  rollLand: ['rollland', 'landingroll', 'parkourroll'],
  dodge: ['dodge', 'roll', 'evade'],
  y: ['heavyattack', 'strongattack', 'heavy', 'strong'],
  x: ['attack', 'punch', 'slash', 'strike', 'shoot', 'lightattack', 'fastattack'],
}

export const slots = Object.freeze(Object.keys(actions))

export function bindings(names, options = {}) {
  check(names.length, 'Create an animation clip first')
  check(
    record(options) && Object.keys(options).every((k) => slots.includes(k) || k === 'speed'),
    'Expected speed or clip slots ' + slots.join(', '),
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
    const suffixes = [tokens.slice(-2).join(''), tokens.slice(-3).join('')]
    return { name, tokens, suffixes, full: tokens.join('') }
  })
  // Prefer complete names, then compound suffixes such as Hero_Roll_Land
  // before matching a single token such as Land or Roll.
  for (const matches of [
    (o, alias) => o.full === alias,
    (o, alias) => o.suffixes.includes(alias),
    (o, alias) => o.tokens.includes(alias),
  ]) {
    for (const slot of slots) {
      if (slot in result) continue
      for (const alias of actions[slot]) {
        const match = normalized.find((o) => available.has(o.name) && matches(o, alias))
        if (!match) continue
        result[slot] = match.name
        available.delete(match.name)
        break
      }
    }
  }
  for (const slot of ['a', 'x', 'y']) {
    if (slot in result) continue
    const name = available.values().next().value
    if (!name) break
    result[slot] = name
    available.delete(name)
  }
  return result
}

export const keys = {
  Space: 'b',
  KeyV: 'b',
  KeyT: 'station',
  KeyK: 'dodge',
  KeyF: 'focus',
  KeyE: 'a',
  BracketRight: 'next',
  BracketLeft: 'prev',
  KeyJ: 'x',
  KeyL: 'y',
  KeyQ: 'prev',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  ShiftLeft: 'fast',
  ShiftRight: 'fast',
  KeyC: 'slow',
}
const walkInput = 0.54
const sprintInput = 1.4
// Standard Gamepad positions. Device profiles normalize physical inputs before this point.
const buttons = [
  'a',
  'b',
  'x',
  'y',
  'prev',
  'next',
  'focus',
  'slow',
  'station',
  'start',
  null,
  null,
  'up',
  'down',
  'left',
  'right',
]
function stick(x = 0, y = 0, deadzone = 0.16) {
  const length = Math.hypot(x, y)
  if (length <= deadzone) return [0, 0]
  const factor = Math.min(1, (length - deadzone) / (1 - deadzone)) / length
  return [x * factor, y * factor]
}
export function input(pad, held, { deadzone } = {}, vehicle = false) {
  const pressed = new Set(
    [...held].map((code) => (vehicle && code === 'KeyE' ? 'next' : keys[code])),
  )
  if (pad)
    buttons.forEach((name, i) => {
      const button = pad.buttons[i]
      if (name && (button?.pressed || button?.value > 0.5)) pressed.add(name)
    })
  const axis = (a, b) => Number(pressed.has(a)) - Number(pressed.has(b))
  const x = axis('right', 'left'),
    y = axis('down', 'up')
  const [dx, dy] = stick(pad?.axes[0], pad?.axes[1], deadzone)
  const [rx, ry] = stick(pad?.axes[2], pad?.axes[3], deadzone)
  const length = Math.hypot(x, y)
  const strength = vehicle || pressed.has('fast') ? 1 : walkInput
  const move = length ? [(x / length) * strength, (y / length) * strength] : [dx, dy]
  if (pressed.has('focus') && pressed.delete('b')) pressed.add('dodge')
  return { pressed, move, orbit: [rx, ry] }
}

export class Controller {
  previous = new Set()
  time = 0
  phase = 0
  action = null
  current = null
  cycle = -1
  power = 0
  velocity = 0
  idleTime = 0
  constructor(animation, options, height, controls = 'thirdPerson') {
    check(
      ['thirdPerson', 'firstPerson'].includes(controls),
      'Expected controls thirdPerson or firstPerson',
    )
    this.controls = controls
    this.animation = animation
    this.names = [...animation.clips.keys()]
    this.map = bindings(this.names, options)
    const strideSpeed = animation.clips.get(this.map.walk)?.walkSpeed
    this.speed = options.speed ?? strideSpeed ?? height * 0.9
    this.overrideSpeed = options.speed
    this.runSpeed =
      options.speed === undefined && this.map.run
        ? (animation.clip(this.map.run).walkSpeed ?? this.speed * 1.8)
        : this.speed * 1.8
  }
  // Blend neighboring gaits at matching foot phases. Travel and cadence use
  // the same stride length, even when only a walking clip is available.
  locomotion(elapsed, target) {
    const { map, animation, speed, runSpeed } = this
    const walk = map.walk || map.run || map.sprint
    if (!walk) return null
    const run = map.run || walk
    const sprint = map.sprint || run
    this.power += (target - this.power) * (1 - Math.exp(-elapsed * (target ? 11 : 20)))
    if (Math.abs(target - this.power) < 0.002) this.power = target
    if (!this.power) return null
    // Shorten the stride close to rest. A barely deflected stick should
    // produce small steps, not freeze the character in a long stride.
    const short = map.idle && this.power < 0.24
    const high = this.power > 1
    const a = high ? run : walk,
      b = high ? sprint : run
    const u = high
      ? (this.power - 1) / (sprintInput - 1)
      : Math.max(0, (this.power - walkInput) / (1 - walkInput))
    const w = u * u * (3 - 2 * u)
    const maximum =
      this.overrideSpeed === undefined && map.sprint
        ? (animation.clip(sprint).walkSpeed ?? runSpeed * 1.4)
        : runSpeed * 1.4
    const velocity = high
      ? runSpeed + (maximum - runSpeed) * u
      : speed * Math.min(this.power / walkInput, 1) + (runSpeed - speed) * u
    const stride = (id, nominal) => {
      const c = animation.clip(id)
      return c.duration * (c.walkSpeed ?? nominal)
    }
    const lengthA = stride(a, a === walk ? speed : runSpeed)
    const lengthB = a === b ? lengthA : stride(b, high ? maximum : runSpeed)
    const distance = velocity * elapsed
    const weight = short ? this.power / 0.24 : 1
    const strideLength = (lengthA + (lengthB - lengthA) * w) * weight
    this.strideLength = strideLength
    this.phase = (this.phase + distance / strideLength) % 1
    if (short) return { a: map.idle, b: walk, w: weight, distance, clip: walk }
    return { a, b, w, distance, clip: w < 0.5 ? a : b }
  }
  // Reconcile attempted motion with the distance allowed by turns and collision.
  reconcile(requested, actual) {
    if (!this.blending || !requested || !this.strideLength) return
    const loss = Math.max(0, requested - actual)
    this.phase = (this.phase - loss / this.strideLength) % 1
    if (this.phase < 0) this.phase++
    if (actual < requested * 0.02 && this.map.idle) {
      this.animation.sample(this.map.idle, this.idleTime)
      this.current = this.map.idle
      this.mix = null
      this.time = this.idleTime
      this.power = 0
    }
  }
  tick(dt, { pressed, move }, reserved) {
    const rising = (key) => pressed.has(key) && !this.previous.has(key)
    const { map, animation } = this
    const amount = Math.min(1, Math.hypot(...move))
    // Keep diagonals stable at the boundary between walking and strafing.
    const free =
      !pressed.has('focus') &&
      (this.controls !== 'firstPerson' || (move[1] < 0 && Math.abs(move[1]) >= Math.abs(move[0])))
    this.focus = pressed.has('focus')
    const side = !free && Math.abs(move[1]) < amount * (this.strafing ? 0.6 : 0.5)
    this.strafing = side
    const backwards = !free && !side && move[1] > 0
    const direction = side ? (move[0] < 0 ? 'left' : 'right') : backwards ? 'back' : 'walk'
    const elapsed = dt * (pressed.has('slow') ? 0.25 : 1)
    let trigger
    if (rising('prev') || rising('next')) {
      const n = this.names.length
      this.cycle = (this.cycle + (rising('next') ? 1 : this.cycle < 0 ? 0 : -1) + n) % n
      trigger = this.names[this.cycle]
    } else {
      for (const key of ['dodge', 'b', 'a', 'x', 'y'])
        if (rising(key) && map[key] && !reserved?.has(key) && !(key === 'a' && amount)) {
          trigger = map[key]
          break
        }
    }
    this.previous = pressed
    if (this.action && this.time >= animation.clip(this.action).duration) this.action = null
    if (this.action === map.a && amount && pressed.has('a')) this.action = null
    if (trigger) this.action = trigger
    if (map.idle) this.idleTime = (this.idleTime + elapsed) % animation.clip(map.idle).duration
    // Map one continuous stick range onto walk, run, then the optional sprint.
    const runAt = map.sprint ? 0.82 : 1
    const target =
      amount <= walkInput
        ? amount
        : amount <= runAt
          ? walkInput + ((amount - walkInput) * (1 - walkInput)) / (runAt - walkInput)
          : 1 + ((amount - runAt) * (sprintInput - 1)) / (1 - runAt)
    const mix = free && !this.action ? this.locomotion(elapsed, target) : null
    if (!free || this.action) this.power = !free && !this.action ? Math.min(walkInput, amount) : 0
    const gait = free ? mix?.clip : amount > 0 && (map[direction] || map.walk || map.run)
    const next = this.action || gait || map.idle || null
    if (trigger || (next !== this.current && !(mix && this.blending))) {
      this.from = this.current || trigger ? animation.capture() : null
      this.fade = 0
      this.time = 0
    }
    this.current = next
    this.blending = !!mix
    this.mix = mix && mix.a !== mix.b && mix.w > 0 && mix.w < 1 ? [mix.a, mix.b, mix.w] : null
    const speed = this.overrideSpeed ?? animation.clips.get(gait)?.walkSpeed ?? this.speed
    const stride = Math.min(1, amount / walkInput)
    const redirect =
      !free &&
      !this.action &&
      gait &&
      (gait === map.walk || gait === map.run) &&
      animation.clip(gait).walkLegs
    const lateral = redirect ? (move[0] / amount) * (backwards ? -1 : 1) : 0
    const distance = mix
      ? mix.distance
      : gait && !this.action
        ? speed * elapsed * stride * (1 - Math.abs(lateral) * 0.5)
        : 0
    if (next) {
      const duration = animation.clip(next).duration
      if (this.action) this.time = Math.min(duration, this.time + elapsed)
      else if (mix) this.time = this.phase * duration
      else if (gait) {
        const step = (elapsed * stride) / duration
        this.phase = (this.phase + (backwards && !map.back ? -step : step)) % 1
        if (this.phase < 0) this.phase += 1
        this.time = this.phase * duration
      } else this.time = this.idleTime
      if (this.mix) {
        animation.sample(
          mix.a,
          mix.a === map.idle ? this.idleTime : this.phase * animation.clip(mix.a).duration,
        )
        this.pose = animation.capture(this.pose)
        animation.sample(mix.b, this.phase * animation.clip(mix.b).duration)
        animation.restore(this.pose, 1 - mix.w)
      } else animation.sample(next, this.time, lateral)
    } else animation.reset()
    if (this.from) {
      this.fade = Math.min(1, this.fade + elapsed / 0.14)
      const u = this.fade
      animation.restore(this.from, 1 - u * u * (3 - 2 * u))
      if (u === 1) this.from = null
    }
    this.velocity = elapsed ? distance / elapsed : 0
    return distance
  }
}
