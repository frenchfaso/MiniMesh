import { Quaternion, Vector3 } from 'three'
import { position } from './rig.js'
import { solve } from './solve.js'
import { tread } from './motor.js'

const smooth = (t) => {
  t = Math.max(0, Math.min(t, 1))
  return t * t * (3 - 2 * t)
}

// Distance along the flight drives alternating contacts. The planted ankle
// stays over one tread while the other clears the intervening edge. Traversing
// the same curve in reverse lowers the foot late on descent.
export function footTarget(index, side, activity, stairs) {
  const treadHeight = (i) => tread(stairs, i)
  const from = Math.floor((index - side + 0.5) / 2) * 2 + side
  const t = Math.max(0, index - from - 0.5)
  const lift = Math.sin(t * Math.PI) ** 2 * stairs.rise * 0.53
  const travel = from + 2 * smooth(t)
  const low = treadHeight(from)
  const y = low + (treadHeight(from + 2) - low) * smooth(t / 0.55) + lift
  const rest = Math.round(index)
  return {
    along: (rest - index + (travel - rest) * activity) * stairs.depth,
    height: treadHeight(rest) + (y - treadHeight(rest)) * activity - treadHeight(index),
  }
}

// Only touch a conventional bilateral hierarchy. All adjustments are made
// after sampling and before the viewport's world transform, never during bake.
export function limb(rig, suffix) {
  for (const [id, node] of rig.nodes) if (node.isBone && id.endsWith(suffix)) return id
}
function biped(rig, height) {
  const name = limb(rig, 'leg_L')
  if (!name) return
  const prefix = name.slice(0, -5)
  const root = rig.nodes.get(prefix + 'root')
  if (!root || root.parent !== rig.root) return
  const legs = []
  for (const suffix of ['_L', '_R']) {
    const path = ['leg', 'knee', 'foot'].map((id) => rig.nodes.get(prefix + id + suffix))
    const [leg, knee, foot] = path
    if (!leg || leg.parent !== root || knee?.parent !== leg || foot?.parent !== knee) return
    const length = knee.position.length() + foot.position.length()
    if (length < height * 0.15) return
    legs.push({ path, length, rest: rig.origins.get(foot.name) })
  }
  return { legs, root, prefix }
}

export function stairSolver(rig, height) {
  const pair = biped(rig, height)
  if (!pair) return
  const { root, legs } = pair
  let activity = 0
  return (index, yaw, dt, dz, stairs) => {
    if (index === null) {
      activity = 0
      return
    }
    const cosine = Math.cos(yaw)
    const weight =
      smooth(index + 1) * smooth(stairs.count + 1 - index) * smooth((Math.abs(cosine) - 0.6) / 0.35)
    if (!weight) return
    activity += (Number(Math.abs(dz) > 1e-7) - activity) * (1 - Math.exp(-dt * 20))
    const targets = []
    let drop = 0
    for (const [side, { path, length, rest }] of legs.entries()) {
      const [leg, , foot] = path
      const step = footTarget(index, side, activity, stairs)
      const goal = rest.clone()
      goal.y += step.height * height
      goal.z -= Math.sign(cosine) * step.along * height
      const hip = position(leg)
      const horizontal = (goal.x - hip.x) ** 2 + (goal.z - hip.z) ** 2
      const reach = Math.sqrt(Math.max(0, length ** 2 - horizontal))
      drop = Math.min(drop, goal.y + reach - hip.y)
      targets.push({ path, goal: position(foot).lerp(goal, weight) })
    }
    root.position.y += Math.max(-height * 0.12, drop) * weight
    for (const { path, goal } of targets) {
      const [leg, , foot] = path
      const orientation = foot.getWorldQuaternion(new Quaternion()).slerp(new Quaternion(), weight)
      const pole = position(leg).add(new Vector3(0, 0, height))
      solve(path, goal, pole)
      foot.quaternion.copy(
        foot.parent.getWorldQuaternion(new Quaternion()).invert().multiply(orientation),
      )
    }
  }
}

const up = new Vector3(0, 1, 0)
const level = new Quaternion()
function orient(foot, orientation) {
  foot.quaternion.copy(
    foot.parent.getWorldQuaternion(new Quaternion()).invert().multiply(orientation),
  )
}

// The rig is sampled in character space. During stance, keep the ankle at
// its touchdown point in world space even as the motor translates or turns.
export function footPlants(rig, height, pivot) {
  const pair = biped(rig, height)
  if (!pair) return
  const { legs, root } = pair
  let previousYaw,
    drop = 0
  function reset() {
    for (const leg of legs) leg.anchor = null
    previousYaw = undefined
    drop = 0
  }
  function update(player, offset, yaw, dt, ground) {
    const clip = player.animation.clips.get(player.current)
    if (!clip?.walkLegs || player.action || !player.velocity) return reset()
    if (previousYaw !== undefined && Math.cos(previousYaw - yaw) < 0.89) reset()
    previousYaw = yaw
    const basis = new Quaternion().setFromAxisAngle(up, yaw)
    const inverse = basis.clone().invert()
    const speed = player.velocity / height
    const fast = smooth((speed - 0.35) / 0.55)
    const half = 0.235 - 0.087 * fast
    const targets = []
    let lowering = 0
    for (const [side, leg] of legs.entries()) {
      const { path, rest, length } = leg
      const [hip, , foot] = path
      const phase = (player.phase * (clip.walkCycles ?? 1) + 0.5 * side) % 1
      const age = Math.min(phase, 1 - phase)
      const weight = smooth((half + 0.052 - age) / 0.052)
      const animated = position(foot)
      const now = animated.clone().sub(pivot).applyQuaternion(basis).add(offset)
      if (!weight) leg.anchor = null
      else if (!leg.anchor) {
        leg.anchor = now.clone()
        leg.bearing = yaw
      }
      const target = leg.anchor ? now.lerp(leg.anchor, weight) : now
      const goal = target.clone().sub(offset).applyQuaternion(inverse).add(pivot)
      const surface = ground?.(target.x, target.z)
      const lift = surface?.lift ?? 0
      const y = rest.y + lift
      const swing = Math.max(0, animated.y - rest.y)
      goal.y = y + swing * (1 - weight)
      const joint = position(hip)
      const horizontal = (goal.x - joint.x) ** 2 + (goal.z - joint.z) ** 2
      if (horizontal > length ** 2 * 0.68 || (leg.anchor && Math.cos(yaw - leg.bearing) < 0.55)) {
        leg.anchor = null
        continue
      }
      if (weight)
        lowering = Math.min(
          lowering,
          (goal.y + Math.sqrt(Math.max(0, length ** 2 - horizontal)) - joint.y) * weight,
        )
      const q = foot.getWorldQuaternion(new Quaternion())
      const slope = surface?.normal
        ? new Quaternion().setFromUnitVectors(up, surface.normal)
        : level
      const flat = inverse
        .clone()
        .multiply(slope)
        .multiply(new Quaternion().setFromAxisAngle(up, leg.bearing ?? yaw))
      targets.push({ path, goal, orientation: q.slerp(flat, weight) })
    }
    drop = Math.max(-height * 0.075, Math.min(lowering, drop + height * dt * 0.36))
    root.position.y += drop
    for (const { path, goal, orientation } of targets) {
      solve(path, goal, position(path[0]).add(new Vector3(0, 0, height)))
      orient(path[2], orientation)
    }
  }
  return { update, reset }
}

// Lock the leading ankle to the top of an isolated riser while the
// trailing leg pushes off. Use the actual edge and body displacement.
export function stepUp(rig, height) {
  const pair = biped(rig, height)
  if (!pair) return
  return (g) => {
    const e = g.edge,
      t = g.timer / e.duration
    const advance = (g[e.axis] - e.from) * e.sign
    const rise = e.height - e.start
    for (const [side, { path, rest }] of pair.legs.entries()) {
      const [hip, , foot] = path
      const u = side ? smooth((t - 0.29) / 0.64) : smooth(t / 0.32)
      const reach = side ? e.distance : e.span + 0.045
      const weight = smooth(t / 0.12) * (1 - smooth((t - (side ? 0.86 : 0.68)) / 0.14))
      if (!weight) continue
      const goal = rest.clone()
      goal.z += height * (reach * u - advance)
      goal.y += height * (rise * u + 0.05 * Math.sin(Math.PI * u) + e.start - g.y)
      const q = foot.getWorldQuaternion(new Quaternion()).slerp(level, weight)
      solve(path, position(foot).lerp(goal, weight), position(hip).add(new Vector3(0, 0, height)))
      orient(foot, q)
    }
  }
}

// Pin the wrists to the lip while the body swings under or pulls over it.
export function ledgeHands(rig, height, pivot) {
  const name = limb(rig, 'arm_L')
  if (!name) return
  const prefix = name.slice(0, -5)
  const arms = ['_L', '_R'].map((side) =>
    ['arm', 'elbow', 'hand'].map((part) => rig.nodes.get(prefix + part + side)),
  )
  if (arms.some(([a, b, c]) => !a || !b || !c || b.parent !== a || c.parent !== b)) return
  return (g, weight) => {
    const e = g.edge
    if (!e || g.state === 'step') return
    const t = e.duration ? g.timer / e.duration : 0
    const w = weight * (1 - smooth((t - 0.26) / 0.27))
    if (!w) return
    for (const path of arms) {
      const [arm, , hand] = path
      const shoulder = position(arm)
      const side = Math.sign(shoulder.x - pivot.x)
      const at = new Vector3(
        pivot.x + side * height * 0.205,
        pivot.y + height * (e.height - g.y - 0.51),
        pivot.z + height * (e.span + 0.015 - (g[e.axis] - e.from) * e.sign),
      )
      const pole = shoulder.clone().add(new Vector3(side * height, -height, -height * 0.5))
      solve(path, position(hand).lerp(at, w), pole)
    }
  }
}
