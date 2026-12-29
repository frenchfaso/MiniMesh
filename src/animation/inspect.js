import { check, finite, round, xyz } from './schema.js'
import { position } from './rig.js'

export function diagnose(animation, name, options = {}) {
  const { rig } = animation,
    clip = animation.clip(name)
  const {
    feet = [...rig.nodes.keys()].filter((k) => /foot_[LR]$/.test(k)),
    floor = 0,
    threshold = 0.025,
    samples = 60,
  } = options
  check(
    Array.isArray(feet) &&
      finite(floor) &&
      finite(threshold) &&
      threshold >= 0 &&
      Number.isInteger(samples) &&
      samples >= 2 &&
      samples <= 600,
    'Expected feet, floor, threshold and 2–600 samples',
  )
  const markers = feet.map((id) => rig.get(id))
  const saved = animation.capture()
  const last = new Map(),
    limits = new Set(),
    unreachable = new Set()
  let start,
    penetration = 0,
    slide = 0,
    loopError = 0
  try {
    for (let i = 0; i <= samples; i++) {
      const info = animation.sample(name, clip.duration * (i / samples))
      if (!i) start = animation.capture()
      for (const id of info.limits) limits.add(id)
      for (const id of info.unreachable) unreachable.add(id)
      for (const marker of markers) {
        const p = position(marker),
          prev = last.get(marker)
        penetration = Math.max(penetration, floor - p.y)
        if (p.y <= floor + threshold) {
          if (prev) slide += Math.hypot(p.x - prev.x, p.z - prev.z)
          last.set(marker, p)
        } else last.delete(marker)
      }
    }
    for (const [node, p, q, s] of start.transforms)
      loopError = Math.max(
        loopError,
        node.position.distanceTo(p),
        node.quaternion.angleTo(q),
        node.scale.distanceTo(s),
      )
    for (const [w, v] of start.morphs)
      v.forEach((value, i) => (loopError = Math.max(loopError, Math.abs(value - w[i]))))
    return {
      clip: name,
      duration: clip.duration,
      loopError: round(loopError),
      feet,
      footSliding: markers.length ? round(slide) : null,
      groundPenetration: markers.length ? round(penetration) : null,
      jointLimitViolations: [...limits],
      unreachableTargets: [...unreachable],
    }
  } finally {
    animation.restore(saved)
  }
}
export function inspectMotion(animation, op, options = {}) {
  const { clip, time = 0, id, ids } = options
  if (!animation) {
    if (op === 'animation' && clip === undefined) return { clips: [], poses: [] }
    if (op === 'rig') return { bones: [], parents: {}, skins: {}, morphs: {} }
    throw Error('Create a rig or clip first')
  }
  const rig = animation.rig
  if (animation.external) {
    if (op === 'animation')
      return {
        imported: true,
        clips: (clip === undefined ? [...animation.clips.values()] : [animation.clip(clip)]).map(
          ({ name, duration }) => [name, duration],
        ),
      }
    if (op === 'rig')
      return {
        imported: true,
        bones: [...rig.nodes.values()].filter((o) => o.isBone).map((o) => o.name),
      }
    throw Error('Use play, seek or sheet for an imported clip')
  }
  if (op === 'animation') return structuredClone(animation.describe(clip))
  if (op === 'rig') {
    if (!id) return rig.describe()
    const node = rig.get(id)
    return {
      id,
      bone: !!node.isBone,
      parent: rig.parents.get(id) ?? null,
      pivot: xyz(rig.origins.get(id)),
      children: node.children.filter((o) => !o.isMesh).map((o) => o.name),
    }
  }
  if (op === 'diagnostics') return diagnose(animation, clip, options)
  if (op === 'weights') {
    const mesh = rig.meshes.get(id)
    check(
      mesh?.isSkinnedMesh && Array.isArray(ids) && ids.length > 0 && ids.length <= 128,
      'Expected skin id and 1–128 render vertex indices',
    )
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes
    return ids.map((i) => {
      check(Number.isInteger(i) && i >= 0 && i < position.count, 'Invalid vertex index ' + i)
      const result = {}
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i, j)
        if (w) result[mesh.skeleton.bones[skinIndex.getComponent(i, j)].name] = round(w)
      }
      return [i, result]
    })
  }
  if (op === 'pose') {
    const saved = animation.capture()
    try {
      if (clip) animation.sample(clip, time)
      return animation.pose(id ? [id] : [...rig.nodes.keys()])
    } finally {
      animation.restore(saved)
    }
  }
  throw Error('Unknown motion query')
}
