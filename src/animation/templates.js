import { Box3, Vector3 } from 'three'
import { check, record, identifier } from './schema.js'

// World-space joint guesses stay inspectable and editable via pivot/parent.
export function autoRig(rig, type, options = {}) {
  check(
    record(options) && ['humanoid', 'robot', 'quadruped', 'bird', 'chain'].includes(type),
    'Expected a rig template and options',
  )
  const {
    prefix = '',
    ids = [...rig.source.keys()],
    count = 5,
    bind = type === 'robot' ? 'rigid' : 'skin',
    mapping = {},
  } = options
  check(
    typeof prefix === 'string' &&
      identifier(prefix + 'root') &&
      Array.isArray(ids) &&
      ids.length &&
      record(mapping) &&
      ['rigid', 'skin', 'none'].includes(bind),
    'Invalid rig options',
  )
  const box = new Box3(),
    centers = new Map()
  for (const id of ids) {
    const mesh = rig.source.get(id)
    check(mesh, 'Unknown surface ' + id)
    const b = new Box3().setFromObject(mesh, true)
    box.union(b)
    centers.set(id, b.getCenter(new Vector3()))
  }
  const mid = box.getCenter(new Vector3()),
    size = box.getSize(new Vector3())
  const bones = []
  const name = (s) => prefix + s
  function add(id, parent, x, y, z = 0) {
    const key = name(id)
    const at = [mid.x + x * size.x, box.min.y + y * size.y, mid.z + z * size.z]
    rig.add(key, at)
    if (parent) rig.setParent(key, name(parent))
    bones.push(key)
  }
  if (type === 'chain') {
    check(Number.isInteger(count) && count >= 2 && count <= 64, 'Chain count 2–64')
    const axis = size.x > size.y && size.x > size.z ? 'x' : size.z > size.y ? 'z' : 'y'
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1)
      add(
        'link' + i,
        i ? 'link' + (i - 1) : null,
        axis === 'x' ? u - 0.5 : 0,
        axis === 'y' ? u : 0.5,
        axis === 'z' ? u - 0.5 : 0,
      )
    }
  } else {
    const quad = type === 'quadruped',
      bird = type === 'bird',
      robot = type === 'robot'
    add('root', null, 0, robot ? 0.35 : quad ? 0.55 : 0.48, quad ? -0.25 : 0)
    add('chest', 'root', 0, robot ? 0.51 : 0.68, quad ? 0.23 : 0)
    add('head', 'chest', 0, robot ? 0.6 : 0.83, quad ? 0.38 : 0)
    if (quad || bird) add('tail', 'root', 0, 0.57, -0.44)
    for (const [side, s] of [
      ['_L', 1],
      ['_R', -1],
    ]) {
      const first = bird ? 'wing' : 'arm'
      add(
        first + side,
        'chest',
        s * (quad ? 0.24 : 0.12),
        quad ? 0.54 : robot ? 0.54 : 0.73,
        quad ? 0.26 : 0,
      )
      add(
        'elbow' + side,
        first + side,
        s * (quad ? 0.24 : 0.29),
        quad ? 0.29 : robot ? 0.54 : 0.73,
        quad ? 0.23 : -0.02,
      )
      add(
        'hand' + side,
        'elbow' + side,
        s * (quad ? 0.24 : 0.405),
        quad ? 0.08 : robot ? 0.54 : 0.73,
        quad ? 0.31 : 0,
      )
      add(
        'leg' + side,
        'root',
        s * (quad ? 0.24 : 0.07),
        quad ? 0.52 : robot ? 0.33 : 0.46,
        quad ? -0.25 : 0,
      )
      add(
        'knee' + side,
        'leg' + side,
        s * (quad ? 0.24 : 0.08),
        robot ? 0.2 : 0.26,
        quad ? -0.19 : 0.04,
      )
      add('foot' + side, 'knee' + side, s * (quad ? 0.24 : 0.08), 0.09, quad ? -0.25 : 0)
    }
  }
  const matchers = [
    [/head|helmet|eye|smile|mouth|(?:^|_)ear|antenna|cap|visor|beacon/, 'head'],
    [/pelvis|waist/, 'root'],
    [/chest|body|torso|collar|neck|reactor/, 'chest'],
    [/shoulder|upperarm/, 'arm'],
    [/elbow|forearm/, 'elbow'],
    [/wrist|hand|palm|finger|thumb|index|middle|ring/, 'hand'],
    [/hip|thigh/, 'leg'],
    [/knee|shin/, 'knee'],
    [/boot|sole|foot/, 'foot'],
  ]
  if (type === 'robot') {
    // Prefer named joint centers over proportional guesses on rigid robots.
    for (const [id, p] of centers) {
      const m = /^(shoulder|elbow|wrist|hip|knee|ankle)_([lr])$/i.exec(id)
      if (!m) continue
      const part = {
        shoulder: 'arm',
        elbow: 'elbow',
        wrist: 'hand',
        hip: 'leg',
        knee: 'knee',
        ankle: 'foot',
      }[m[1].toLowerCase()]
      rig.origins.set(name(part + '_' + m[2].toUpperCase()), p.clone())
    }
  }
  for (const [id, center] of centers) {
    if (bind === 'skin') {
      rig.configure(['skin', id, bones])
      continue
    }
    if (bind === 'none') continue
    let best = bones[0]
    for (const bone of bones)
      if (
        center.distanceToSquared(rig.origins.get(bone)) <
        center.distanceToSquared(rig.origins.get(best))
      )
        best = bone
    if (type === 'robot' || type === 'humanoid') {
      const side = /_([LR])$/i.exec(id)?.[1].toUpperCase() ?? (center.x >= mid.x ? 'L' : 'R')
      const part = matchers.find(([re]) => re.test(id.toLowerCase()))?.[1]
      if (part) best = name(part + (['root', 'chest', 'head'].includes(part) ? '' : '_' + side))
    }
    rig.setParent(id, Object.hasOwn(mapping, id) ? mapping[id] : best)
  }
}
