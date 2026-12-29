import { Float32BufferAttribute, Vector3 } from 'three'

// Bake the UV transform into the exported mesh. Split only mapping seams,
// keeping the original smooth normals and the editable cage intact.
export function projectUV(
  geometry,
  [mode, repeat, offset, degrees] = ['box', [1, 1], [0, 0], 0],
  corners = false,
  flow,
) {
  // A branch shares its cage with unwrapped rings and box-mapped body faces.
  if (mode === 'longitudinal') mode = 'box'
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox
  const size = max.clone().sub(min)
  const { position, normal } = geometry.attributes
  const indices = geometry.index.array
  const vertices = [],
    normals = [],
    coords = [],
    faces = [],
    remap = new Map()
  const angle = (degrees * Math.PI) / 180,
    sin = Math.sin(angle),
    cos = Math.cos(angle)
  const axis = (p, k) => (size[k] ? (p[k] - min[k]) / size[k] - 0.5 : 0)
  const points = [new Vector3(), new Vector3(), new Vector3()]
  const delta = new Vector3(),
    n = new Vector3()
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) points[j].fromBufferAttribute(position, indices[i + j])
    const [a, b, c] = points
    n.subVectors(b, a).cross(delta.subVectors(c, a)).normalize()
    let plane = mode
    if (mode === 'box') {
      const x = Math.abs(n.x),
        y = Math.abs(n.y),
        z = Math.abs(n.z)
      plane = x > y && x > z ? 'zy' : y > z ? 'xz' : 'xy'
    } else if (mode === 'cylinder' && Math.abs(n.y) > 0.9999) plane = 'xz'
    const circular = plane === 'sphere' || plane === 'cylinder'
    const uv =
      flow?.[i / 3]?.map(([u, v]) => [u - 0.5, v - 0.5]) ??
      points.map((p) => {
        const x = axis(p, 'x'),
          y = axis(p, 'y'),
          z = axis(p, 'z')
        if (circular) {
          const r = Math.hypot(x, z)
          return [
            r < 1e-8 ? null : Math.atan2(x, z) / (2 * Math.PI),
            plane === 'sphere' ? Math.atan2(y, r) / Math.PI : y,
          ]
        }
        if (plane === 'xy') return [mode === 'box' && n.z < 0 ? -x : x, y]
        if (plane === 'zy') return [mode === 'box' && n.x > 0 ? -z : z, y]
        return [x, mode === 'box' && n.y < 0 ? z : -z]
      })
    if (circular) {
      const us = uv.map((t) => t[0]).filter((u) => u !== null)
      const wraps = Math.max(...us) - Math.min(...us) > 0.5
      const unwrap = (u) => (wraps && u < 0 ? u + 1 : u)
      const pole = us.reduce((s, u) => s + unwrap(u), 0) / (us.length || 1)
      for (const t of uv) t[0] = t[0] === null ? pole : unwrap(t[0])
    }
    for (let j = 0; j < 3; j++) {
      const index = indices[i + j],
        [u, v] = uv[j]
      const x = (u * cos - v * sin + 0.5) * repeat[0] + offset[0],
        y = (u * sin + v * cos + 0.5) * repeat[1] + offset[1]
      if (corners) {
        coords.push(x, y)
        continue
      }
      const key = index + ':' + u + ':' + v
      if (!remap.has(key)) {
        remap.set(key, vertices.length / 3)
        vertices.push(...points[j].toArray())
        normals.push(normal.getX(index), normal.getY(index), normal.getZ(index))
        coords.push(x, y)
      }
      faces.push(remap.get(key))
    }
  }
  if (corners) return Float32Array.from(coords)
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(coords, 2))
  geometry.setIndex(faces)
  return geometry
}
