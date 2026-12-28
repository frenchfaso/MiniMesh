// Static surfaces and motion are measured in resting character heights.
// A course supplies axis-aligned blocks, optional bounds and a stair flight.
export function top(b, z) {
  return b.type === 'ramp'
    ? b.height * Math.max(0, Math.min(1, 0.5 + (b.z - z) / b.depth))
    : b.height
}
export function tread(stairs, index) {
  return Math.max(0, Math.min(stairs.count, index)) * stairs.rise
}
const radius = 0.135
function overlap(b, x, z) {
  return (
    Math.abs(x - b.x) < b.width / 2 + radius &&
    Math.abs(z - b.z) < b.depth / 2 + (b.type === 'stairs' ? 1e-8 : radius)
  )
}
function floor(blocks, x, z) {
  let y = 0
  for (const b of blocks) if (overlap(b, x, z)) y = Math.max(y, top(b, z))
  return y
}

function outside(limits, x, z) {
  return (
    limits &&
    (x < limits.left + radius ||
      x > limits.right - radius ||
      z < limits.far + radius ||
      z > limits.near - radius)
  )
}

export class CharacterMotor {
  constructor(
    { blocks = [], limits, stairs } = {},
    { jump = 3.15, gravity = 7.5, step = 0.24, mantle = 0.6, vault = 0.7, roll = 1.1 } = {},
  ) {
    this.assist = { step, mantle, vault, roll }
    this.jump = jump
    this.gravity = gravity
    this.blocks = blocks
    this.limits = limits
    this.stairs = stairs
    this.spawn(0, 0)
  }
  spawn(x, z) {
    this.x = x
    this.z = z
    this.y = this.ground
    this.vx = this.vz = this.vy = this.timer = 0
    this.state = 'ground'
    this.edge = this.landing = null
    this.airTime = this.peak = 0
    this.launched = false
  }
  // A point sample for an ankle, independent of the body's collision radius.
  support(x, z) {
    let h = 0,
      grade = 0
    for (const b of this.blocks) {
      if (Math.abs(x - b.x) > b.width / 2 || Math.abs(z - b.z) > b.depth / 2) continue
      const y = top(b, z)
      if (y > h && Math.abs(y - this.y) < 0.125) {
        h = y
        grade = b.type === 'ramp' ? b.height / b.depth : 0
      }
    }
    return { height: Math.abs(h - this.y) > 0.125 ? this.y : h, grade }
  }
  get ground() {
    return floor(this.blocks, this.x, this.z)
  }
  // Collision uses the solid treads. Follow a continuous centerline through
  // their centers for the body and camera, including rigs with no leg chains.
  get stairIndex() {
    const stairs = this.stairs
    if (
      !stairs ||
      this.state !== 'ground' ||
      Math.abs(this.x - (stairs.x ?? 0)) > stairs.width / 2 + radius
    )
      return null
    const index = (-this.z - stairs.start) / stairs.depth + 0.5
    return index >= -1 && index <= stairs.count + 1 ? index : null
  }
  get walkHeight() {
    const index = this.stairIndex
    return index === null ? this.y : tread(this.stairs, index)
  }
  // The clipped axis stops at a wall, leaving movement along the wall intact.
  move(axis, amount, grab, approach) {
    if (!amount) return
    const x = this.x + (axis === 'x' ? amount : 0),
      z = this.z + (axis === 'z' ? amount : 0)
    if (outside(this.limits, x, z)) return
    for (const b of this.blocks) {
      if (!overlap(b, x, z)) continue
      const h = top(b, z),
        rise = h - this.y
      if (rise <= (this.state === 'ground' ? 0.115 : 0.0001)) continue
      if (!approach || b.type === 'ramp' || b.type === 'stairs') return
      const sign = Math.sign(amount)
      const depth = axis === 'x' ? b.width : b.depth
      const edge = { axis, sign, height: h, from: this[axis], start: this.y }
      const span = (b[axis] - this[axis]) * sign - depth / 2
      edge.span = span
      if (this.state === 'ground') {
        const { step, mantle, vault } = this.assist
        const across = depth <= 0.48 && rise > step && rise <= vault
        const kind = across ? 'vault' : rise <= step ? 'step' : rise <= mantle ? 'climb' : null
        if (!kind) return
        const distance = span + (across ? depth + 0.29 : Math.min(depth * 0.5, 0.32))
        const end = this[axis] + sign * distance
        const landing = floor(this.blocks, axis === 'x' ? end : x, axis === 'z' ? end : z)
        if (
          Math.abs(landing - (across ? this.y : h)) > 0.01 ||
          !clearPath(this, axis, sign, distance, h)
        )
          return
        this.state = kind
        this.edge = {
          ...edge,
          distance,
          landing,
          duration: across ? 0.62 : kind === 'step' ? 0.38 : 0.44 + rise * 0.44,
        }
        this.timer = this.vy = 0
        this.landing = null
      } else if (
        this.state === 'air' &&
        (grab || this.launched) &&
        h - this.ground >= 0.8 &&
        rise >= 0.21 &&
        rise <= 0.82
      ) {
        const distance = span + Math.min(depth * 0.5, 0.32)
        if (!clearPath(this, axis, sign, distance, h)) return
        this.edge = { ...edge, distance, manual: grab, caught: true }
        this.state = 'hang'
        this.timer = this.vy = 0
        this.launched = false
      }
      return
    }
    this[axis] += amount
  }
  // Drive from a gait distance and camera-relative heading. Retain horizontal
  // momentum over drops. Hang decisions use intent, never residual velocity.
  advance(dt, travel, angle, strength, jump, grab, canRoll = false) {
    if (this.state === 'roll') {
      this.tick(dt, 0, 0)
      return 0
    }
    const startX = this.x,
      startZ = this.z
    const air = this.state === 'air' || (jump && this.state === 'ground')
    if (this.landing) {
      const { time, duration, impact } = this.landing
      travel *= 1 - 0.85 * impact ** 2 * (1 - time / duration) ** 2
    }
    const x = Math.sin(angle),
      z = Math.cos(angle)
    if (air) {
      // A walk-off preserves takeoff speed. Only a deliberate jump adds launch speed.
      const speed =
        this.launched || this.state === 'ground'
          ? Math.min(1, strength / 0.68) * 1.95
          : strength
            ? Math.hypot(this.vx, this.vz)
            : 0
      const gain = jump && this.state === 'ground' ? 1 : 1 - Math.exp(-dt * (strength ? 6 : 1.6))
      this.vx += (x * speed - this.vx) * gain
      this.vz += (z * speed - this.vz) * gain
      travel = dt * Math.hypot(this.vx, this.vz)
    } else if (this.state === 'hang') {
      travel = strength * dt
    } else if (dt) {
      this.vx = (x * travel) / dt
      this.vz = (z * travel) / dt
    }
    this.tick(dt, air ? this.vx * dt : x * travel, air ? this.vz * dt : z * travel, jump, grab)
    if (canRoll && dt > 0 && this.state === 'ground' && this.landing?.time === 0 && air) {
      this.tryRoll((this.x - startX) / dt, (this.z - startZ) / dt)
    }
    if (this.edge || (air && this.state !== 'air')) this.vx = this.vz = 0
    return travel
  }
  // Commit only if a moving landing has a flat, unobstructed run-out.
  tryRoll(vx, vz) {
    const speed = Math.hypot(vx, vz)
    if (!this.assist.roll || this.landing.drop < this.assist.roll || speed < 0.55) return
    const distance = Math.min(1.7, 1.23 + speed * 0.23)
    const dx = (vx / speed) * distance,
      dz = (vz / speed) * distance
    const samples = Math.ceil(distance / 0.04)
    for (let i = 1; i <= samples; i++) {
      const x = this.x + (dx * i) / samples,
        z = this.z + (dz * i) / samples
      if (outside(this.limits, x, z) || Math.abs(floor(this.blocks, x, z) - this.y) > 0.005) return
    }
    this.state = 'roll'
    Object.assign(this.landing, { duration: 0.84, dx, dz, x: this.x, z: this.z })
  }
  tick(dt, dx, dz, jump, grab) {
    if (this.state === 'roll') {
      const hit = this.landing
      hit.time += dt
      const t = Math.min(1, hit.time / hit.duration)
      const u = 0.36 * t + 0.64 * smooth(t)
      this.x = hit.x + hit.dx * u
      this.z = hit.z + hit.dz * u
      if (t >= 1) {
        this.state = 'ground'
        this.landing = null
      }
      return
    }
    if (this.landing && (this.landing.time += dt) >= this.landing.duration) this.landing = null
    if (this.state === 'hang') {
      const e = this.edge
      const push = (e.axis === 'x' ? dx : dz) * e.sign
      this.timer += dt
      this.y = e.start + (e.height - 0.75 - e.start) * smooth(this.timer / 0.1)
      if (grab) e.manual = true
      if (jump || (!e.manual && push > 0 && this.timer > 0.22)) {
        e.start = this.y
        e.duration = 0.55
        e.landing = e.height
        this.state = 'climb'
        this.timer = 0
      } else if ((e.manual && !grab) || push < 0) {
        this.state = 'air'
        this.edge = null
        this.peak = this.y
        this.airTime = 0
      }
      return
    }
    if (this.edge) {
      const e = this.edge
      this.timer += dt
      const t = Math.min(1, this.timer / e.duration)
      const across = this.state === 'vault'
      const lift =
        this.state === 'step' ? smooth((t - 0.21) / 0.56) : smooth(t / (across ? 0.31 : 0.7))
      const advance = across
        ? smooth(t)
        : this.state === 'step'
          ? smooth((t - 0.22) / 0.78)
          : smooth((t - 0.34) / 0.66)
      this.y = e.start + (e.height - e.start) * lift
      if (across)
        this.y += 0.09 * Math.sin(Math.PI * t) + (e.landing - e.height) * smooth((t - 0.72) / 0.28)
      this[e.axis] = e.from + e.sign * e.distance * advance
      if (t >= 1) {
        this.y = e.landing
        this.state = 'ground'
        this.timer = 0
        this.edge = null
        if (across) this.land(e.height - e.landing)
      }
      return
    }
    if (jump && this.state === 'ground') {
      this.state = 'air'
      this.launched = true
      this.landing = null
      this.vy = this.jump
      this.airTime = 0
      this.peak = this.y
    }
    this.timer += dt
    // Bound spatial and temporal steps even with a custom speed or slow frame.
    const distance = Math.hypot(dx, dz)
    if (distance > 20) {
      dx *= 20 / distance
      dz *= 20 / distance
    }
    const n = Math.max(1, Math.ceil(dt * 120), Math.ceil(Math.min(20, distance) / 0.04))
    const step = dt / n
    for (let i = 0; i < n; i++) {
      this.move('x', dx / n, grab, Math.abs(dx) >= distance * 0.7)
      if (this.edge) break
      this.move('z', dz / n, grab, Math.abs(dz) >= distance * 0.7)
      if (this.edge) break
      const base = this.ground
      if (this.state === 'ground' && this.y - base <= 0.115) {
        this.y = base
        continue
      }
      if (this.state === 'ground') {
        this.peak = this.y
        this.airTime = 0
        this.landing = null
        this.launched = false
      }
      this.state = 'air'
      this.airTime += step
      this.peak = Math.max(this.peak, this.y)
      this.vy -= this.gravity * step
      this.y += this.vy * step
      if (this.y <= base) {
        this.land(this.peak - base)
        this.y = base
        this.vy = 0
        this.state = 'ground'
      }
    }
  }
  land(drop) {
    this.launched = false
    if (drop > 0.12) {
      const impact = Math.min(1, Math.sqrt(Math.max(0, drop / 1.6)))
      this.landing = { drop, impact, time: 0, duration: 0.12 + 0.3 * impact }
    }
  }
}

function smooth(t) {
  t = Math.min(1, Math.max(0, t))
  return t * t * (3 - 2 * t)
}
function clearPath(g, axis, sign, distance, ceiling) {
  const n = Math.ceil(distance / 0.04)
  for (let i = 1; i <= n; i++) {
    const p = g[axis] + (sign * distance * i) / n
    const x = axis === 'x' ? p : g.x,
      z = axis === 'z' ? p : g.z
    if (outside(g.limits, x, z) || floor(g.blocks, x, z) > ceiling + 0.001) return false
  }
  return true
}
