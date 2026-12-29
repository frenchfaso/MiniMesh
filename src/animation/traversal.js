import { Vector3 } from 'three'
import { footPlants, ledgeHands, stairSolver, limb, stepUp } from './steps.js'

const clamp = (t) => Math.max(0, Math.min(1, t))
function smooth(t) {
  t = clamp(t)
  return t * t * (3 - 2 * t)
}

// Playback follows the physical event, never the other way round. Stretch
// the authored motion to the measured ascent, contact or recovery time.
export function traversalPose(g, map) {
  if (g.edge) {
    const t = g.edge.duration ? clamp(g.timer / g.edge.duration) : 0
    const pullUp = g.state === 'climb' && g.edge.caught
    const weight = pullUp ? 1 : smooth((g.timer + 0.016) / 0.08)
    if (g.state === 'hang') return { clip: map.hang ?? map.idle, phase: clamp(g.timer), weight }
    let clip = map[g.state]
    if (g.state === 'climb' && !pullUp) clip = map.mantle ?? clip
    if (clip) return { clip, phase: t, weight }
    if (map.climb) return { clip: map.climb, phase: 0.28 + 0.72 * t, weight }
    return { clip: map.b ?? map.idle, phase: t, weight }
  }
  if (g.state === 'air') {
    if (g.vy < 0 && map.fall)
      return { clip: map.fall, phase: clamp(-g.vy / 4), weight: smooth(-g.vy / 1.2) }
    if (map.b)
      return {
        clip: map.b,
        phase: clamp(0.44 - 0.31 * Math.max(-1, g.vy / g.jump)),
        weight: smooth(g.airTime / 0.1),
      }
  }
  const impact = g.landing
  if (!impact) return
  const t = impact.time / impact.duration
  if (g.state === 'roll' && map.rollLand)
    return { clip: map.rollLand, phase: t, weight: 1 - smooth((t - 0.85) / 0.15) }
  const clip = impact.drop >= 0.95 ? (map.hardLand ?? map.land) : map.land
  if (clip)
    return {
      clip,
      phase: t,
      weight: (0.35 + 0.65 * impact.impact) * (1 - smooth((t - 0.48) / 0.52)),
    }
  if (map.b) return { clip: map.b, phase: 0.76 + 0.24 * t, weight: impact.impact * (1 - t) }
}

// A lightweight procedural fallback for characters without a dedicated
// airborne clip. Rig-specific clips always win.
function brace(rig, g, height) {
  const key = limb(rig, 'leg_L')
  if (!key) return
  const prefix = key.slice(0, -5),
    node = (name) => rig.nodes.get(prefix + name)
  const root = node('root')
  if (!root) return
  const impact = g.landing
  const amount = impact
    ? impact.impact * Math.sin((Math.PI * impact.time) / impact.duration)
    : smooth(g.airTime / 0.19)
  const bend = amount * (impact ? 0.53 : 0.24)
  for (const [suffix, side] of [
    ['_L', 1],
    ['_R', -1],
  ]) {
    const leg = node('leg' + suffix),
      knee = node('knee' + suffix),
      foot = node('foot' + suffix),
      arm = node('arm' + suffix)
    if (!leg || !knee || !foot) continue
    leg.rotation.x -= bend
    knee.rotation.x += 2 * bend
    foot.rotation.x -= bend
    if (arm) arm.rotation.z += side * amount * 0.52
  }
  if (impact) root.position.y -= height * 0.04 * amount
}

export function terrainAnimation(player, height, pivot) {
  const a = player.animation
  const stairs = stairSolver(a.rig, height)
  const plants = footPlants(a.rig, height, pivot)
  const step = stepUp(a.rig, height)
  const hands = ledgeHands(a.rig, height, pivot)
  let pose,
    last,
    fade = 0
  return (g, offset, origin, yaw, dt, dz) => {
    const motion = g && traversalPose(g, player.map)
    let preview
    if (motion?.clip) {
      const time = a.clip(motion.clip).duration * motion.phase
      if (motion.weight < 1) pose = a.capture(pose)
      a.sample(motion.clip, time)
      if (motion.weight < 1) a.restore(pose, 1 - motion.weight)
      preview = { name: motion.clip, time }
    } else if (g && (g.state === 'air' || g.landing)) brace(a.rig, g, height)
    if (g?.edge) {
      if (g.state === 'step') step?.(g)
      else hands?.(g, motion?.weight ?? 1)
      last = a.capture(last)
      fade = 0.1
    } else if (fade > 0) {
      fade = Math.max(0, fade - dt)
      a.restore(last, smooth(fade / 0.1))
    }
    const index = g?.stairIndex ?? null
    if (!player.action && index !== null) stairs?.(index, yaw, dt, dz, g.stairs)
    else stairs?.(null, yaw, dt, dz)
    if (index !== null || player.action || motion || (g && g.state !== 'ground')) plants?.reset()
    else
      plants?.update(
        player,
        offset,
        yaw,
        dt,
        g
          ? (x, z) => {
              const sample = g.support((x - origin.x) / height, (z - origin.z) / height)
              return {
                lift: (sample.height - g.walkHeight) * height,
                normal:
                  sample.normal ??
                  (sample.grade ? new Vector3(0, 1, sample.grade).normalize() : null),
              }
            }
          : null,
      )
    return preview
  }
}
