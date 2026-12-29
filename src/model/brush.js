import { vec, rot } from './topology.js'
const finite = (n) => Number.isFinite(n) && Math.abs(n) < 1e6
const triple = (a) => Array.isArray(a) && a.length === 3 && a.every(finite)
const fail = () => {
  throw Error(
    'Use points [[index,x,y,z],…] or sphere/box with move, rotate, scale, feather and mirror',
  )
}

export function brush(mesh, options) {
  const {
    points,
    sphere,
    box,
    mirror,
    feather = 0,
    move = [0, 0, 0],
    rotate = [0, 0, 0],
    scale = 1,
  } = options
  const vertices = mesh.vertices
  if (points) {
    if (Object.keys(options).length !== 1 || !Array.isArray(points) || !points.length) fail()
    for (const row of points) {
      if (
        !Array.isArray(row) ||
        !Number.isInteger(row[0]) ||
        !vertices[row[0]] ||
        !triple(row.slice(1))
      )
        fail()
      vertices[row[0]] = row.slice(1)
    }
    return
  }
  const factor = typeof scale === 'number' ? [scale, scale, scale] : scale
  const axis = ['x', 'y', 'z'].indexOf(mirror)
  if (
    Object.keys(options).some(
      (k) => !['sphere', 'box', 'mirror', 'feather', 'move', 'rotate', 'scale'].includes(k),
    ) ||
    !!sphere === !!box ||
    !triple(move) ||
    !triple(rotate) ||
    !triple(factor) ||
    factor.some((n) => n <= 0) ||
    (mirror !== undefined && axis < 0) ||
    !Number.isFinite(feather) ||
    feather < 0
  )
    fail()
  let center, distance
  if (sphere) {
    if (!Array.isArray(sphere) || sphere.length !== 4 || !sphere.every(finite) || sphere[3] <= 0)
      fail()
    center = vec(sphere)
    distance = (p) => sphere[3] - center.distanceTo(p)
  } else {
    if (
      !Array.isArray(box) ||
      box.length !== 2 ||
      !box.every(triple) ||
      box[0].some((v, i) => v >= box[1][i])
    )
      fail()
    center = vec(box[0]).lerp(vec(box[1]), 0.5)
    distance = (p) =>
      Math.min(
        p.x - box[0][0],
        p.y - box[0][1],
        p.z - box[0][2],
        box[1][0] - p.x,
        box[1][1] - p.y,
        box[1][2] - p.z,
      )
  }
  const flip = (p) => p.setComponent(axis, -p.getComponent(axis))
  const delta = vec(move),
    rotation = rot(rotate),
    size = vec(factor)
  let count = 0
  vertices.forEach((v, i) => {
    const p = vec(v)
    const reflected = axis >= 0 && v[axis] * (center.getComponent(axis) || 1) < 0
    if (reflected) flip(p)
    const d = distance(p)
    if (d < 0) return
    const t = feather ? Math.min(1, d / feather) : 1
    if (!t) return
    const target = p.clone().sub(center).multiply(size).applyEuler(rotation).add(center).add(delta)
    p.lerp(target, t * t * (3 - 2 * t))
    if (reflected) flip(p)
    if (axis >= 0 && v[axis] === 0) p.setComponent(axis, 0)
    vertices[i] = p.toArray()
    if (!triple(vertices[i])) fail()
    count++
  })
  if (!count) throw Error('Empty brush. Use local cage coordinates')
}
