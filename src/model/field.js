import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js'
import { Box3, Matrix4, BufferGeometry, BufferAttribute } from 'three'
import { vec, rot } from './topology.js'
const length = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z)
function sdf(type, x, y, z) {
  if (type === 'sphere') return length(x, y, z) - 1
  const r = type === 'box' ? 0 : length(x, z),
    h = Math.abs(y)
  if (type === 'capsule') return length(r, Math.max(h - 0.77, 0)) - 0.58
  if (type === 'torus') return length(r - 0.72, y) - 0.28
  if (type === 'cone') return Math.max((r + 0.5 * y - 0.5) / 1.118034, -y - 1)
  const a = type === 'box' ? Math.abs(x) - 1 : r - 1,
    b = h - 1,
    c = type === 'box' ? Math.abs(z) - 1 : -1
  return length(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0)
}
function distance(o) {
  const m = new Matrix4()
    .makeRotationFromEuler(rot(o.r))
    .scale(vec(o.s))
    .setPosition(...o.p)
    .invert().elements
  const s = Math.min(...o.s)
  return (x, y, z) =>
    s *
    sdf(
      o.shape,
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    )
}
export const levels = [32, 64, 96, 128, 192]
export const resolution = (field) => levels[field?.res] ?? 76

let mc,
  capacity = 0
export function surface(objects, res = resolution(objects[0])) {
  const nodes = objects.slice().sort((a, b) => Number(a.subtract) - Number(b.subtract))
  if (!nodes.length || nodes[0].subtract) return null
  const bounds = new Box3()
  let pad = 0
  for (const o of nodes) {
    if (o.subtract) continue
    const b =
      o.shape === 'capsule' ? [0.58, 1.35, 0.58] : o.shape === 'torus' ? [1, 0.28, 1] : [1, 1, 1]
    bounds.union(
      new Box3(vec(b).negate(), vec(b)).applyMatrix4(
        new Matrix4()
          .makeRotationFromEuler(rot(o.r))
          .scale(vec(o.s))
          .setPosition(...o.p),
      ),
    )
    pad = Math.max(pad, o.blend)
  }
  const center = bounds.getCenter(vec([0, 0, 0])),
    side = Math.max(...bounds.getSize(vec([0, 0, 0])).toArray())
  const radius = ((side / 2 + pad * 0.55) * res) / (res - 6)
  const needed = res > 128 ? 600000 : res > 96 ? 300000 : 200000
  if (capacity !== needed) {
    mc = new MarchingCubes(res, undefined, false, false, needed)
    capacity = needed
  }
  if (mc.resolution !== res) mc.init(res)
  const step = (2 * radius) / res,
    origin = center.clone().addScalar(-radius)
  mc.isolation = 0
  for (const [index, o] of nodes.entries()) {
    const seed = index === 0,
      dist = distance(o),
      k = o.blend,
      sign = o.subtract ? -1 : 1
    let i = 0
    for (let z = 0; z < res; z++)
      for (let y = 0; y < res; y++)
        for (let x = 0; x < res; x++, i++) {
          const b = -dist(origin.x + x * step, origin.y + y * step, origin.z + z * step)
          if (seed) {
            mc.field[i] = b
            continue
          }
          const a = sign * mc.field[i]
          const h = k - Math.abs(a - b)
          mc.field[i] = sign * (Math.max(a, b) + (h > 0 ? (h * h) / (4 * k) : 0))
        }
  }
  mc.update()
  if (mc._overflow)
    throw Error('Surface capacity exceeded. Lower the group resolution or split the fields')
  const count = mc.geometry.drawRange.count
  if (!count) return null
  const g = new BufferGeometry()
  for (const key of ['position', 'normal'])
    g.setAttribute(
      key,
      new BufferAttribute(mc.geometry.attributes[key].array.slice(0, mc._vertexCount * 3), 3),
    )
  // Copy only the live portion of the shared marching-cubes buffers.
  const Index = mc._vertexCount < 65536 ? Uint16Array : Uint32Array
  g.setIndex(new BufferAttribute(new Index(mc.geometry.index.array.subarray(0, count)), 1))
  return g.scale(radius, radius, radius).translate(...center.toArray())
}

// Keep the group origin and texture projection. Collapse coincident grid
// intersections before turning the indexed surface into an editable cage.
export function freezeGroup(fields, id) {
  const geometry = surface(fields)
  if (!geometry) throw Error('Cannot freeze an empty field group')
  try {
    const { position } = geometry.attributes
    const index = geometry.index.array
    const vertices = [],
      faces = [],
      unique = new Map()
    const ids = new Uint32Array(position.count)
    for (let i = 0; i < position.count; i++) {
      const v = [position.getX(i), position.getY(i), position.getZ(i)]
      const key = v.join(',')
      if (!unique.has(key)) unique.set(key, vertices.push(v) - 1)
      ids[i] = unique.get(key)
    }
    for (let i = 0; i < index.length; i += 3) {
      const a = ids[index[i]],
        b = ids[index[i + 1]],
        c = ids[index[i + 2]]
      if (a !== b && b !== c && c !== a) faces.push([a, b, c])
    }
    if (!faces.length) throw Error('No editable triangles in group')
    const result = {
      id,
      mode: 'mesh',
      shape: 'frozen',
      vertices,
      faces,
      sub: 0,
      p: [0, 0, 0],
      s: [1, 1, 1],
      r: [0, 0, 0],
    }
    for (const k of ['mat', 'map', 'uv', 'effects'])
      if (fields[0][k] !== undefined) result[k] = fields[0][k]
    return result
  } finally {
    geometry.dispose()
  }
}
