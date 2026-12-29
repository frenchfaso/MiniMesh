import { Vector3, Quaternion } from 'three'
import { vec, normal } from './topology.js'

const check = (ok, message) => {
  if (!ok) throw Error(message)
}
const number = (x) => Number.isFinite(x) && Math.abs(x) < 1e6

// Extract one oriented border. Reject holes, disconnected selections and
// pinched vertices before touching the cage.
function border(mesh, from) {
  const ids = new Set(Array.isArray(from) ? from : [from])
  const next = new Map(),
    edges = new Map(),
    verts = new Set()
  for (const id of ids) {
    check(Number.isInteger(id) && mesh.faces[id], 'Invalid loft face')
    const face = mesh.faces[id]
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length]
      verts.add(a)
      const k = Math.min(a, b) * mesh.vertices.length + Math.max(a, b)
      if (!edges.has(k)) edges.set(k, [a, b])
      else edges.set(k, null)
    })
  }
  const msg = 'Select one connected disk of faces'
  check(verts.size - edges.size + ids.size === 1, msg)
  for (const pair of edges.values())
    if (pair) {
      check(!next.has(pair[0]), msg)
      next.set(...pair)
    }
  const ring = []
  let v = next.keys().next().value
  while (next.has(v)) {
    ring.push(v)
    const w = next.get(v)
    next.delete(v)
    v = w
  }
  check(!next.size && v === ring[0] && ring.length >= 3, msg)
  return { ids, ring }
}

export function loft(sections, options = {}, mesh) {
  check(
    options &&
      typeof options === 'object' &&
      !Array.isArray(options) &&
      Object.keys(options).every((k) => ['from', 'sides', 'sub'].includes(k)),
    'Expected loft options from, sides or sub',
  )
  const { from, sub = mesh?.sub ?? 1 } = options
  check(
    Array.isArray(sections) && sections.length >= (mesh ? 1 : 2) && sections.length <= 1024,
    'Expected sections [x,y,z,radius,secondRadius?]',
  )
  check(Number.isInteger(sub) && sub >= 0 && sub <= 3, 'Expected sub 0–3')
  const centers = sections.map((row) => {
    check(
      Array.isArray(row) &&
        [4, 5].includes(row.length) &&
        row.every(number) &&
        row[3] > 0 &&
        (row[4] ?? 1) > 0,
      'Expected XYZ and positive radii',
    )
    return vec(row.slice(0, 3))
  })
  const vertices = mesh ? mesh.vertices.slice() : [],
    faces = [],
    flow = []
  let previous, removed
  if (mesh) {
    check(
      mesh.mode === 'mesh' && options.sides === undefined,
      'Branch from mesh faces without sides',
    )
    const { ring, ids } = border(mesh, from)
    previous = ring
    removed = ids
    const origin = ring
      .reduce((p, i) => p.add(vec(vertices[i])), new Vector3())
      .divideScalar(ring.length)
    check(
      normal(mesh, ring).dot(centers[0].clone().sub(origin)) > 0,
      'First section must extend out of the selected faces',
    )
    centers.unshift(origin)
  }
  const n = previous?.length ?? options.sides ?? 12
  check(Number.isInteger(n) && n >= 3 && n <= 256, 'Use 3–256 sides')
  check(
    ((mesh?.faces.length ?? 0) + n * (centers.length - 1) + 2) * 4 ** sub <= 100000,
    'Too many faces. Reduce sections, sides or sub',
  )
  const distances = [0],
    directions = []
  for (let i = 1; i < centers.length; i++) {
    const d = centers[i].clone().sub(centers[i - 1])
    check(d.length() > 1e-6, 'Separate adjacent sections')
    distances.push(distances.at(-1) + d.length())
    directions.push(d.normalize())
  }
  const axis = directions[0]
  const right = Math.abs(axis.x) < 0.95 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)
  right.addScaledVector(axis, -axis.dot(right)).normalize()
  const first = previous && vec(vertices[previous[0]]).sub(centers[0])
  const phase = first ? Math.atan2(first.dot(axis.clone().cross(right)), first.dot(right)) : 0
  if (mesh) {
    mesh.faces.forEach((face, i) => {
      if (!removed.has(i)) {
        faces.push(face)
        flow.push(mesh.flow?.[i] ?? null)
      }
    })
  }
  let tangent = axis
  const cap = (ring, reverse) => {
    const coords = ring.map((_, j) => [
      0.5 + 0.5 * Math.cos((j * 2 * Math.PI) / n),
      0.5 + 0.5 * Math.sin((j * 2 * Math.PI) / n),
    ])
    faces.push(reverse ? ring.slice().reverse() : ring)
    flow.push(reverse ? coords.reverse() : coords)
  }
  for (let i = mesh ? 1 : 0; i < centers.length; i++) {
    const t = (directions[i - 1] ?? axis)
      .clone()
      .add(directions[i] ?? directions.at(-1))
      .normalize()
    check(t.lengthSq() > 0.9, 'Avoid reversing the path at a section')
    right.applyQuaternion(new Quaternion().setFromUnitVectors(tangent, t))
    tangent = t
    const up = t.clone().cross(right)
    const [, , , a, b = a] = sections[i - (mesh ? 1 : 0)]
    const ring = Array.from({ length: n }, (_, j) => {
      const angle = phase + (2 * Math.PI * j) / n
      return (
        vertices.push(
          centers[i]
            .clone()
            .addScaledVector(right, a * Math.cos(angle))
            .addScaledVector(up, b * Math.sin(angle))
            .toArray(),
        ) - 1
      )
    })
    if (!previous) cap(ring, true)
    else
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n,
          u = j / n,
          w = (j + 1) / n,
          v = distances[i - 1] / distances.at(-1),
          h = distances[i] / distances.at(-1)
        faces.push([previous[j], previous[k], ring[k], ring[j]])
        flow.push([
          [u, v],
          [w, v],
          [w, h],
          [u, h],
        ])
      }
    previous = ring
  }
  cap(previous, false)
  if (!mesh) {
    // Keep the usual cap IDs 0 and 1.
    faces.splice(1, 0, faces.pop())
    flow.splice(1, 0, flow.pop())
    return { vertices, faces, flow, sub }
  }
  // Drop interior vertices of the replaced patch. Retain all other row order.
  const keep = new Set(faces.flat()),
    remap = new Map()
  const compact = vertices.filter((_, i) => {
    if (!keep.has(i)) return false
    remap.set(i, remap.size)
    return true
  })
  return { vertices: compact, faces: faces.map((f) => f.map((i) => remap.get(i))), flow, sub }
}
