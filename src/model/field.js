import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js'
import { Box3, Matrix4, BufferGeometry, Float32BufferAttribute } from 'three'
import { vec, rot } from './topology.js'
const length = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z)
function sdf(type, x, y, z) {
  const r = length(x, z),
    h = Math.abs(y)
  if (type === 'sphere') return length(x, y, z) - 1
  if (type === 'capsule') return length(r, Math.max(h - 0.77, 0)) - 0.58
  if (type === 'torus') return length(r - 0.72, y) - 0.28
  if (type === 'cone') return Math.max((r + 0.5 * y - 0.5) / 1.118034, -y - 1)
  const a = type === 'box' ? Math.abs(x) - 1 : r - 1,
    b = h - 1,
    c = type === 'box' ? Math.abs(z) - 1 : -1
  return length(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0)
}
export function distance(o) {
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
let mc
export function surface(objects, res = 72) {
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
  if (!mc) mc = new MarchingCubes(res, undefined, false, false, 200000)
  if (mc.resolution !== res) mc.init(res)
  const step = (2 * radius) / res,
    origin = center.clone().addScalar(-radius)
  mc.field.fill(-1e10)
  mc.isolation = 0
  for (const o of nodes) {
    const dist = distance(o),
      k = o.blend,
      sign = o.subtract ? -1 : 1
    let i = 0
    for (let z = 0; z < res; z++)
      for (let y = 0; y < res; y++)
        for (let x = 0; x < res; x++, i++) {
          const a = sign * mc.field[i],
            b = -dist(origin.x + x * step, origin.y + y * step, origin.z + z * step)
          const h = Math.max(k - Math.abs(a - b), 0)
          mc.field[i] = sign * (Math.max(a, b) + (k ? (h * h) / (4 * k) : 0))
        }
  }
  mc.update()
  if (mc._overflow) throw Error('Surface capacity exceeded')
  const count = mc.geometry.drawRange.count
  if (!count) return null
  const g = new BufferGeometry()
  for (const key of ['position', 'normal'])
    g.setAttribute(
      key,
      new Float32BufferAttribute(
        mc.geometry.attributes[key].array.slice(0, mc._vertexCount * 3),
        3,
      ),
    )
  g.setIndex(Array.from(mc.geometry.index.array.subarray(0, count)))
  return g.scale(radius, radius, radius).translate(...center.toArray())
}
