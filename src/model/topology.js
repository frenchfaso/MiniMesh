import { falloff } from './falloff.js'
import { Vector3, Euler, ShapeUtils, Vector2 } from 'three'
export const vec = (a) => new Vector3(...a)
export const rot = (a) => new Euler(...a.map((v) => (v * Math.PI) / 180))
const avg = (points) =>
  points.reduce((s, p) => s.add(vec(p)), new Vector3()).divideScalar(points.length)
const mean = (m, ids) => avg(ids.map((i) => m.vertices[i]))
const key = (a, b) => (a < b ? a + ':' + b : b + ':' + a)
const pairs = (f) => f.map((a, i) => [a, f[(i + 1) % f.length]])
export function edges(m) {
  const map = new Map()
  m.faces.forEach((f, i) =>
    pairs(f).forEach(([a, b]) => {
      const k = key(a, b)
      if (!map.has(k)) map.set(k, { ends: [a, b], faces: [] })
      map.get(k).faces.push(i)
    }),
  )
  return [...map.values()]
}
// Same first-encounter order as edges(), without building face adjacency.
// A dense frozen field can have nearly a million edges.
export function scanEdges({ vertices, faces }, visit) {
  const seen = new Set()
  const n = vertices.length
  for (const f of faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i],
        b = f[(i + 1) % f.length]
      const k = a < b ? a * n + b : b * n + a
      if (seen.has(k)) continue
      seen.add(k)
      if (visit?.(seen.size - 1, a, b) === false) return seen.size
    }
  }
  return seen.size
}
export function normal(m, f) {
  const n = new Vector3()
  for (const [a, b] of pairs(f)) n.add(vec(m.vertices[a]).cross(vec(m.vertices[b])))
  return n.normalize()
}
export function triangles(m, f) {
  if (f.length === 3) return [f]
  const n = normal(m, f)
  const d = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
  const axis = d.indexOf(Math.max(...d))
  const flat = f.map((i) => new Vector2(...m.vertices[i].filter((_, j) => j !== axis)))
  const reverse = ShapeUtils.isClockWise(flat)
  return ShapeUtils.triangulateShape(flat, []).map((t) =>
    (reverse ? t.reverse() : t).map((i) => f[i]),
  )
}
export function primitive(shape) {
  if (shape === 'box')
    return {
      vertices: [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
      ],
      faces: [
        [4, 5, 6, 7],
        [1, 0, 3, 2],
        [0, 4, 7, 3],
        [5, 1, 2, 6],
        [3, 7, 6, 2],
        [0, 1, 5, 4],
      ],
    }
  const vertices = [],
    faces = [],
    rings = [],
    N = 16
  function ring(radius, y) {
    rings.push(
      Array.from({ length: radius < 1e-6 ? 1 : N }, (_, i) => {
        const a = (i * Math.PI * 2) / N
        return vertices.push([radius * Math.cos(a), y, -radius * Math.sin(a)]) - 1
      }),
    )
  }
  if (shape === 'torus') {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5
      ring(0.72 + 0.28 * Math.cos(a), 0.28 * Math.sin(a))
    }
    rings.push(rings[0])
  } else if (shape === 'sphere' || shape === 'capsule') {
    const r = shape === 'sphere' ? 1 : 0.58,
      h = 1.35 - r
    for (let i = -5; i <= 5; i++) {
      const a = (i * Math.PI) / 10
      if (!i && r < 1) ring(r, -h)
      ring(r * Math.cos(a), r * Math.sin(a) + (r === 1 ? 0 : i < 0 ? -h : h))
    }
  } else {
    ring(1, -1)
    ring(shape === 'cone' ? 0 : 1, 1)
    faces.push([...rings[0]].reverse())
    if (shape !== 'cone') faces.push([...rings[1]])
  }
  for (let j = 1; j < rings.length; j++) {
    const a = rings[j - 1],
      b = rings[j]
    for (let i = 0; i < N; i++) {
      const k = (i + 1) % N
      faces.push([...new Set([a[i % a.length], a[k % a.length], b[k % b.length], b[i % b.length]])])
    }
  }
  return { vertices, faces }
}
export function edgeRows(m, ids, limit = Infinity) {
  const wanted = ids && new Set(ids)
  const rows = []
  if (wanted?.size === 0) return { rows, count: 0 }
  const count = scanEdges(m, (i, a, b) => {
    if (wanted ? wanted.delete(i) : i < limit) rows[i] = [a, b]
    return wanted?.size !== 0
  })
  return { rows, count }
}

function selection(m, kind, ids, adjacency) {
  if (!Array.isArray(ids) || !ids.length || ids.some((i) => !Number.isInteger(i) || i < 0))
    throw Error('Invalid component selection')
  if (kind === 'vertex') {
    if (ids.some((i) => i >= m.vertices.length)) throw Error('Invalid component selection')
    return [...new Set(ids)]
  }
  const list =
    kind === 'face'
      ? m.faces
      : kind === 'edge'
        ? (adjacency?.map((e) => e.ends) ?? edgeRows(m, ids).rows)
        : null
  if (!list || ids.some((i) => !list[i])) throw Error('Invalid component selection')
  return [...new Set(ids.flatMap((i) => list[i]))]
}
export function edit(
  m,
  { kind, ids, move = [0, 0, 0], rotate = [0, 0, 0], scale = [1, 1, 1], radius = 0 },
) {
  const vs = selection(m, kind, ids),
    center = mean(m, vs)
  const rotation = rot(rotate),
    size = vec(scale),
    delta = vec(move)
  const position = new Vector3(),
    factor = new Vector3(),
    angles = new Euler()
  function transform(i, weight) {
    // Interpolate the angle, not the rotated position, to avoid collapsing
    // halfway through a 180-degree bend.
    factor.setScalar(1).lerp(size, weight)
    angles.set(rotation.x * weight, rotation.y * weight, rotation.z * weight)
    m.vertices[i] = position
      .fromArray(m.vertices[i])
      .sub(center)
      .multiply(weight === 1 ? size : factor)
      .applyEuler(angles)
      .add(center)
      .addScaledVector(delta, weight)
      .toArray()
  }
  if (!radius) {
    for (const i of vs) transform(i, 1)
    return
  }
  const distance = falloff(m, vs, radius)
  for (let i = 0; i < distance.length; i++) {
    if (distance[i] >= radius) continue
    const t = 1 - distance[i] / radius
    transform(i, t * t * (3 - 2 * t))
  }
}
function compact(m) {
  const keep = [...new Set(m.faces.flat())].sort((a, b) => a - b)
  const map = new Map(keep.map((i, j) => [i, j]))
  m.vertices = keep.map((i) => m.vertices[i])
  m.faces = m.faces.map((f) => f.map((i) => map.get(i)))
}
export function extrude(m, ids, distance) {
  const vs = selection(m, 'face', ids),
    fs = new Set(ids)
  const boundary = edges(m).filter((e) => e.faces.filter((i) => fs.has(i)).length === 1)
  if (!boundary.length) throw Error('Select an open region of faces')
  const lift = avg([...fs].map((i) => normal(m, m.faces[i]).toArray()))
    .normalize()
    .multiplyScalar(distance)
  if (!lift.length()) throw Error('Extrusion needs a direction and distance')
  const next = new Map(
    vs.map((i) => [i, m.vertices.push(vec(m.vertices[i]).add(lift).toArray()) - 1]),
  )
  for (const {
    ends: [x, y],
    faces,
  } of boundary) {
    const [a, b] = fs.has(faces[0]) ? [x, y] : [y, x]
    m.faces.push([a, b, next.get(b), next.get(a)])
  }
  for (const i of fs) m.faces[i] = m.faces[i].map((v) => next.get(v))
  compact(m)
}
// Truncate selected corners and bridge the two new sides of each chamfer.
export function bevel(m, kind, ids, width) {
  const all = edges(m)
  if (!ids) {
    kind = 'edge'
    ids = all.map((_, i) => i)
  }
  const affected = new Set(selection(m, kind, ids, all))
  const cut = new Set(
    kind === 'edge'
      ? ids.map((i) => key(...all[i].ends))
      : kind === 'face'
        ? ids.flatMap((i) => pairs(m.faces[i]).map((e) => key(...e)))
        : [],
  )
  const slides = new Map(),
    sides = new Map()
  function offset(v, w) {
    const d = vec(m.vertices[w]).sub(vec(m.vertices[v]))
    if (d.length() <= width * 2) throw Error('Bevel too wide for an adjacent edge')
    return d.setLength(width)
  }
  function slide(v, w) {
    const k = v + ':' + w
    if (!slides.has(k))
      slides.set(k, m.vertices.push(vec(m.vertices[v]).add(offset(v, w)).toArray()) - 1)
    return slides.get(k)
  }
  const faces = m.faces.map((f) => {
    const corners = f.map((v, i) => {
      if (!affected.has(v)) return [v]
      const a = f.at(i - 1),
        b = f[(i + 1) % f.length],
        left = cut.has(key(v, a)),
        right = cut.has(key(v, b))
      if (left && right)
        return [
          m.vertices.push(vec(m.vertices[v]).add(offset(v, a)).add(offset(v, b)).toArray()) - 1,
        ]
      if (left || right) return [slide(v, left ? b : a)]
      return [slide(v, a), slide(v, b)]
    })
    pairs(f).forEach(([a, b], i) =>
      sides.set(a + ':' + b, [corners[i].at(-1), corners[(i + 1) % f.length][0]]),
    )
    return corners.flat()
  })
  for (const k of cut) {
    const [a, b] = k.split(':')
    faces.push([...sides.get(k), ...sides.get(b + ':' + a)].reverse())
  }
  // Remaining directed boundary loops enclose the vertex caps.
  const open = new Map()
  for (const {
    ends: [a, b],
    faces: adj,
  } of edges({ faces }))
    if (adj.length === 1) open.set(b, a)
  while (open.size) {
    const start = open.keys().next().value,
      cap = []
    let v = start
    do {
      if (!open.has(v)) throw Error('Cannot bevel this selection')
      cap.push(v)
      const w = open.get(v)
      open.delete(v)
      v = w
    } while (v !== start)
    if (cap.length >= 3) faces.push(cap)
  }
  m.faces = faces
  compact(m)
}
export function subdivide(m) {
  const centers = m.faces.map((f) => mean(m, f).toArray())
  const around = m.vertices.map(() => ({ f: [], e: [] })),
    indices = new Map(),
    points = []
  m.faces.forEach((f, i) => f.forEach((v) => around[v].f.push(centers[i])))
  for (const { ends, faces } of edges(m)) {
    if (faces.length !== 2) throw Error('Subdivision requires a closed manifold')
    const mid = mean(m, ends).toArray()
    ends.forEach((v) => around[v].e.push(mid))
    indices.set(key(...ends), m.vertices.length + points.length)
    points.push(avg([...ends.map((i) => m.vertices[i]), ...faces.map((i) => centers[i])]).toArray())
  }
  const vertices = m.vertices.map((v, i) => {
    const { f, e } = around[i],
      n = e.length
    return vec(v)
      .multiplyScalar(n - 3)
      .add(avg(f))
      .addScaledVector(avg(e), 2)
      .divideScalar(n)
      .toArray()
  })
  const base = vertices.length + points.length
  const faces = m.faces.flatMap((f, i) =>
    f.map((v, j) => [
      v,
      indices.get(key(v, f[(j + 1) % f.length])),
      base + i,
      indices.get(key(v, f.at(j - 1))),
    ]),
  )
  return {
    vertices: vertices.concat(points, centers),
    faces,
    ...(m.flow && { flow: splitUV(m.flow, m.faces) }),
  }
}

// Face-varying coordinates keep the UV seam independent of the welded cage.
function splitUV(flow, faces) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  return faces.flatMap((f, i) => {
    const uv = flow[i]
    if (!uv) return f.map(() => null)
    const center = [0, 1].map((k) => uv.reduce((sum, p) => sum + p[k], 0) / f.length)
    return uv.map((p, j) => [p, mid(p, uv[(j + 1) % f.length]), center, mid(p, uv.at(j - 1))])
  })
}
