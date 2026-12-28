import { CatmullRomCurve3, Vector3 } from 'three'
import { check, finite, triple, record, rad } from './schema.js'

const easing = {
  linear: (t) => t,
  step: () => 0,
  smooth: (t) => t * t * (3 - 2 * t),
  in: (t) => t * t,
  out: (t) => t * (2 - t),
  smoother: (t) => t * t * t * (t * (t * 6 - 15) + 10),
}
export function curve(rows, mode, duration, valid) {
  check(Object.hasOwn(easing, mode), 'Expected linear, smooth, smoother, in, out or step')
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 10000, 'Expected 1–10000 keys')
  let last = -1
  for (const row of rows) {
    check(
      Array.isArray(row) &&
        row.length === 2 &&
        finite(row[0]) &&
        row[0] >= 0 &&
        row[0] <= duration &&
        row[0] > last &&
        valid(row[1]),
      'Expected increasing [seconds,value] keys inside the clip',
    )
    last = row[0]
  }
  return (time) => {
    let l = 0,
      h = rows.length - 1
    if (time <= rows[l][0]) return rows[l][1]
    if (time >= rows[h][0]) return rows[h][1]
    while (h - l > 1) {
      const m = (l + h) >> 1
      if (time < rows[m][0]) h = m
      else l = m
    }
    const [a, x] = rows[l],
      [b, y] = rows[h]
    const t = easing[mode]((time - a) / (b - a))
    return Array.isArray(x) ? x.map((v, i) => v + (y[i] - v) * t) : x + (y - x) * t
  }
}
export function poseMap(rig, input) {
  check(record(input), 'Expected a pose keyed by node')
  const result = new Map()
  for (const [id, value] of Object.entries(input)) {
    rig.get(id)
    const channels = Array.isArray(value) ? { r: value } : value
    check(record(channels), 'Expected rotation or {p,r,s}')
    for (const [channel, v] of Object.entries(channels)) {
      check(
        ['p', 'r', 's'].includes(channel) &&
          triple(v) &&
          (channel !== 's' || v.every((n) => n > 0)),
        'Expected pose XYZ triples and positive scales',
      )
      result.set(id + ':' + channel, v)
    }
  }
  return result
}
export function flipPose(rig, source) {
  const mirrored = new Map()
  for (const [key, value] of source) {
    const [id, channel] = key.split(':')
    const other = id.replace(/_([LR])$/, (_, s) => (s === 'L' ? '_R' : '_L'))
    rig.get(other)
    const [x, y, z] = value
    mirrored.set(
      other + ':' + channel,
      channel === 'r' ? [x, -y, -z] : channel === 'p' ? [-x, y, z] : value,
    )
  }
  return mirrored
}
export function poseKeys(rows, poses) {
  check(
    Array.isArray(rows) &&
      rows.length &&
      rows.every((r) => Array.isArray(r) && r.length === 2 && poses.has(r[1])),
    'Expected [time,poseName] rows',
  )
  const all = new Set(rows.flatMap(([, name]) => [...poses.get(name).keys()]))
  return [...all].map((key) => {
    const [id, ch] = key.split(':')
    return [
      id,
      ch,
      rows.map(([t, name]) => [
        t,
        poses.get(name).get(key) ?? (ch === 's' ? [1, 1, 1] : [0, 0, 0]),
      ]),
    ]
  })
}

export function driver(rig, clip, row) {
  const [op, id, ch, data, mode, phase] = row
  const { duration } = clip
  const mesh = rig.meshes.get(id)
  if (op === 'keys' && typeof ch === 'string' && ch.startsWith('m:')) {
    const name = ch.slice(2)
    check(
      mesh?.morphTargetDictionary && Object.hasOwn(mesh.morphTargetDictionary, name),
      'Unknown morph ' + name,
    )
    const i = mesh.morphTargetDictionary[name]
    const sample = curve(data, mode ?? 'linear', duration, finite)
    return (t) => {
      mesh.morphTargetInfluences[i] = sample(t)
    }
  }
  const node = rig.get(id),
    rest = rig.rest.get(id)
  if (op === 'path') {
    check(
      Array.isArray(ch) &&
        ch.length >= 2 &&
        ch.every(triple) &&
        (data === undefined || typeof data === 'boolean'),
      'Expected two or more XYZ points',
    )
    const path = new CatmullRomCurve3(
      ch.map((p) => new Vector3(...p)),
      data,
    )
    return (t) => node.position.copy(rest).add(path.getPointAt(t / duration))
  }
  if (op === 'spin') {
    check(['x', 'y', 'z'].includes(ch) && finite(data), 'Expected axis and degrees/sec')
    return (t) => {
      node.rotation[ch] += rad * data * t
    }
  }
  check(
    typeof ch === 'string' && /^[prs][xyz]?$/.test(ch),
    'Expected p, r, s, a component such as rz, or m:name',
  )
  const [attr, axis] = ch
  const property = { p: 'position', r: 'rotation', s: 'scale' }[attr]
  const set = (key, n) => {
    node[property][key] = attr === 'p' ? rest[key] + n : attr === 'r' ? rad * n : n
  }
  if (op === 'keys') {
    const valid = (v) => finite(v) && (attr !== 's' || v > 0)
    const sample = curve(
      data,
      mode ?? 'linear',
      duration,
      axis ? valid : (v) => triple(v) && v.every(valid),
    )
    return (t) => {
      const v = sample(t)
      if (axis) set(axis, v)
      else for (let j = 0; j < 3; j++) set('xyz'[j], v[j])
    }
  }
  check(
    axis && finite(data) && finite(mode) && mode > 0 && finite(phase ?? 0),
    'Expected scalar channel, amplitude, frequency and optional phase/decay',
  )
  check(op !== 'spring' || (phase ?? 0) >= 0, 'Decay must be nonnegative')
  check(attr !== 's' || Math.abs(data) < 1, 'Scale amplitude must stay below 1')
  return (t) => {
    const angle = Math.PI * 2 * mode * t
    const factor =
      op === 'spring'
        ? Math.sin(angle) * Math.exp(-(phase ?? 4) * t)
        : op === 'bounce'
          ? Math.abs(Math.sin(angle * 0.5))
          : Math.sin(angle + rad * (phase ?? 0))
    node[property][axis] += factor * data * (attr === 'r' ? rad : 1)
  }
}
