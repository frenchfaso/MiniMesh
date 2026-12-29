import {
  BufferGeometry,
  BufferAttribute,
  Vector3,
  Matrix4,
  Triangle,
  Ray,
  DoubleSide,
  Box3,
} from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import createAtlas from 'xatlas-wasm'
import { repairCharts } from './coverage.js'
import { shader } from './sample.js'

let library
const vec = () => new Vector3()
function geometry(data, matrix) {
  const g = new BufferGeometry()
  g.setIndex(new BufferAttribute(data.index, 1))
  for (const name of ['position', 'normal'])
    g.setAttribute(name, new BufferAttribute(data[name].slice(), 3))
  g.applyMatrix4(matrix)
  return g
}
async function unwrap(parts, size) {
  const wasm = await (library ??= createAtlas())
  const atlas = wasm.createAtlas()
  try {
    // Normalize the whole model to reduce precision loss on tiny islands.
    const span = parts.reduce((max, p) => Math.max(max, p.span), 0) || 1
    for (const { low: g, center, density } of parts) {
      const positions = g.attributes.position.array.slice()
      const origin = center.toArray(),
        scale = (100 * (density ?? 1)) / span
      for (let i = 0; i < positions.length; i++)
        positions[i] = (positions[i] - origin[i % 3]) * scale
      const code = atlas.addMesh({
        positions,
        indices: g.index.array,
        meshCountHint: parts.length,
      })
      if (code !== 0) throw Error(wasm.addMeshErrorString(code))
    }
    atlas.generate(
      { fixWinding: true },
      { resolution: size, padding: Math.max(3, Math.floor(size / 256)) },
    )
    if (atlas.atlasCount !== 1 || !atlas.width || !atlas.height)
      throw Error('UV unwrap failed. Check for empty or degenerate faces')
    const charts = parts.map((part, i) => {
      const { vertices, indices } = atlas.getMesh(i)
      const uv = new Float32Array(vertices.length * 2),
        xref = new Uint32Array(vertices.length)
      vertices.forEach((v, j) => {
        xref[j] = v.xref
        uv[j * 2] = v.uv[0] / atlas.width
        uv[j * 2 + 1] = v.uv[1] / atlas.height
      })
      return { uv, xref, index: vertices.length < 65536 ? new Uint16Array(indices) : indices }
    })
    repairCharts(charts, size)
    return charts
  } finally {
    atlas.destroy()
  }
}

function occluders(parts) {
  const positions = new Float32Array(parts.reduce((n, p) => n + p.high.index.count * 3, 0))
  let k = 0
  for (const { high } of parts)
    for (const i of high.index.array) {
      const p = high.attributes.position.array
      for (let j = 0; j < 3; j++) positions[k++] = p[3 * i + j]
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(positions, 3))
  return new MeshBVH(g)
}

// Smooth surfaces use change in normal per unit length. A fixed angle
// per vertex would produce stronger wear whenever the mesh was decimated.
function curvature(g, span) {
  const p = g.attributes.position,
    n = g.attributes.normal
  const sum = new Float32Array(p.count),
    count = new Uint32Array(p.count),
    ix = g.index.array
  const d = vec(),
    dn = vec(),
    tmp = vec()
  for (let i = 0; i < ix.length; i++) {
    const a = ix[i],
      b = ix[i % 3 === 2 ? i - 2 : i + 1]
    d.fromBufferAttribute(p, a).sub(tmp.fromBufferAttribute(p, b))
    dn.fromBufferAttribute(n, a).sub(tmp.fromBufferAttribute(n, b))
    const s = (d.dot(dn) * span) / Math.max(1e-14, d.lengthSq())
    sum[a] += s
    sum[b] += s
    count[a]++
    count[b]++
  }
  return sum.map((s, i) => {
    const v = s / Math.max(1, count[i])
    return (Math.sign(v) * Math.max(0, Math.abs(v) - 2.5)) / 8
  })
}

// On a plain cube every vertex is a corner. Measure distance to actual
// creases instead of smearing corner weights over the entire face.
function creases(g, span) {
  const p = g.attributes.position,
    ix = g.index.array,
    edges = new Map()
  const points = Array.from({ length: p.count }, (_, i) => vec().fromBufferAttribute(p, i))
  const keys = points.map((p) => p.toArray().join())
  const rates = new Float32Array(ix.length)
  for (let i = 0; i < ix.length; i += 3) {
    const n = Triangle.getNormal(points[ix[i]], points[ix[i + 1]], points[ix[i + 2]], vec())
    for (let j = 0; j < 3; j++) {
      const a = ix[i + j],
        b = ix[i + ((j + 1) % 3)],
        c = ix[i + ((j + 2) % 3)]
      const key = keys[b] < keys[c] ? keys[b] + '|' + keys[c] : keys[c] + '|' + keys[b]
      const side = vec().subVectors(points[a], points[b])
      const width =
        side.clone().cross(vec().subVectors(points[c], points[b])).length() /
        Math.max(1e-12, points[b].distanceTo(points[c]))
      const rate = width / (span * 0.035)
      const other = edges.get(key)
      if (other) {
        if (other.n.dot(n) > 0.995) continue
        const sign = other.n.dot(side) < 0 ? 1 : -1
        rates[i + j] = rate * sign
        rates[other.index] = other.rate * sign
      } else edges.set(key, { n, rate, index: i + j })
    }
  }
  return (i, w) => {
    let v = 0
    for (let j = 0; j < 3; j++) {
      const r = rates[i + j]
      const proximity = Math.sign(r) * Math.max(0, 1 - Math.abs(r) * w.getComponent(j))
      if (Math.abs(proximity) > Math.abs(v)) v = proximity
    }
    return v
  }
}

function ambient(g, bvh, span) {
  const p = g.attributes.position,
    n = g.attributes.normal,
    ray = new Ray(),
    t = vec(),
    b = vec(),
    normal = vec()
  const samples = 12
  return Float32Array.from({ length: p.count }, (_, i) => {
    ray.origin.fromBufferAttribute(p, i)
    normal.fromBufferAttribute(n, i).normalize()
    t.set(0, 1, 0)
    if (Math.abs(normal.y) > 0.9) t.set(1, 0, 0)
    t.cross(normal).normalize()
    b.crossVectors(normal, t)
    let occ = 0
    for (let k = 0; k < samples; k++) {
      const r = Math.sqrt((k + 0.5) / samples),
        a = k * 2.39996323
      ray.direction
        .copy(normal)
        .multiplyScalar(Math.sqrt(1 - r * r))
        .addScaledVector(t, r * Math.cos(a))
        .addScaledVector(b, r * Math.sin(a))
      const hit = bvh.raycastFirst(ray, DoubleSide, span * 0.0001, span * 0.3)
      if (hit) occ += 1 - hit.distance / (span * 0.3)
    }
    return 1 - occ / samples
  })
}

function frame(points, uv) {
  const [a, b, c] = points
  const d = vec().subVectors(b, a),
    e = vec().subVectors(c, a)
  const [u, v, s, t, x, y] = uv
  const sign = Math.sign((s - u) * (y - v) - (t - v) * (x - u)) || 1
  return [
    d
      .clone()
      .multiplyScalar(y - v)
      .addScaledVector(e, v - t)
      .normalize()
      .multiplyScalar(sign),
    e
      .clone()
      .multiplyScalar(s - u)
      .addScaledVector(d, u - x)
      .normalize()
      .multiplyScalar(sign),
  ]
}
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1)
function coordinates(part, ctx, atlasU, atlasV, original, sourceFrame) {
  const [mode, repeat = [1, 1], shift = [0, 0], degrees = 0] = part.mapping
  const axes = (d) => [d.dot(ctx.tangent), d.dot(ctx.bitangent)]
  if (original) return [[...original, 1, ...sourceFrame.map(axes)]]
  const r = (degrees * Math.PI) / 180,
    cos = Math.cos(r),
    sin = Math.sin(r)
  function plane(x, y, w, du, dv) {
    const a = axes(du),
      b = axes(dv)
    return [
      (x * cos - y * sin + 0.5) * repeat[0] + shift[0],
      (x * sin + y * cos + 0.5) * repeat[1] + shift[1],
      w,
      a.map((v, k) => (cos * v - sin * b[k]) * Math.sign(repeat[0])),
      b.map((v, k) => (sin * a[k] + cos * v) * Math.sign(repeat[1])),
    ]
  }
  if (mode !== 'triplanar')
    return [plane(atlasU - 0.5, atlasV - 0.5, 1, ctx.tangent, ctx.bitangent)]
  const { x, y, z } = ctx.point,
    n = ctx.normal
  const a = n.x ** 4,
    b = n.y ** 4,
    c = n.z ** 4,
    sum = a + b + c || 1
  return [plane(z, y, a / sum, Z, Y), plane(x, z, b / sum, X, Z), plane(x, y, c / sum, X, Y)]
}

function raster(part, chart, scene, images, size, output, filled, weights) {
  const maps = Object.values(output)
  const sample = Object.fromEntries(Object.keys(output).map((k) => [k, new Uint8ClampedArray(4)]))
  const channels = Object.values(sample)
  const { low, high, flat, span } = part
  const reduced = low.index.count !== high.index.count
  const tree = reduced ? new MeshBVH(high, { indirect: true }) : null
  const curve = flat ? creases(high, span) : curvature(high, span)
  const ao = ambient(high, scene, span)
  const paint = shader(part, images)
  const ray = new Ray(),
    hit = { point: vec() },
    bary = vec()
  const ctx = {
    point: vec(),
    normal: vec(),
    lowNormal: vec(),
    tangent: vec(),
    bitangent: vec(),
    visible(axis) {
      ray.origin.copy(this.point)
      ray.direction.set(0, 0, 0).setComponent(Math.abs(axis) - 1, Math.sign(axis))
      return !scene.raycastFirst(ray, DoubleSide, span * 0.0001)
    },
  }
  const triangle = new Triangle(),
    tmp = vec()
  const { index, uv, xref } = chart
  for (let f = 0; f < index.length; f += 3) {
    const vi = [index[f], index[f + 1], index[f + 2]]
    const ids = vi.map((i) => xref[i])
    const tex = vi.flatMap((i) => [uv[i * 2], uv[i * 2 + 1]])
    const [u, v, s, t, q, r] = tex
    const det = (s - u) * (r - v) - (t - v) * (q - u)
    if (Math.abs(det) < 1e-14) continue
    const points = ids.map((i) => vec().fromBufferAttribute(low.attributes.position, i))
    const normals = ids.map((i) => vec().fromBufferAttribute(low.attributes.normal, i))
    const face = Triangle.getNormal(...points, vec())
    const [du, dv] = frame(points, tex)
    const author = part.uv && ids.flatMap((i) => [part.uv[2 * i], part.uv[2 * i + 1]])
    const originalFrame = author && frame(points, author)
    const layers = part.effects.map(({ corners }) => {
      if (!corners) return
      const uv = corners.subarray(f * 2, f * 2 + 6)
      return { uv, frame: frame(points, uv) }
    })
    const minY = Math.floor(Math.min(v, t, r) * size),
      maxY = Math.max(v, t, r) * size
    const minX = Math.floor(Math.min(u, s, q) * size),
      maxX = Math.max(u, s, q) * size
    // Four coverage samples, shade once at their centroid. Subpixel
    // triangles get a weak fallback sample if all four miss.
    const bx = (r - v) / det / size,
      by = (u - q) / det / size,
      cx = (v - t) / det / size,
      cy = (s - u) / det / size
    const offsets = [
      [-0.25, -0.25],
      [0.25, -0.25],
      [-0.25, 0.25],
      [0.25, 0.25],
    ].map(([x, y]) => [x * bx + y * by, x * cx + y * cy])
    const tiny = Math.abs(det) * size * size < 4
    for (let y = Math.max(0, minY); y < Math.min(size, maxY); y++)
      for (let x = Math.max(0, minX); x < Math.min(size, maxX); x++) {
        const duv = x + 0.5 - u * size,
          dvv = y + 0.5 - v * size
        const b0 = duv * bx + dvv * by,
          c0 = duv * cx + dvv * cy
        let B = 0,
          C = 0,
          hits = 0
        for (let l = 0; l < 4; l++) {
          const b = b0 + offsets[l][0],
            c = c0 + offsets[l][1]
          if (b >= 0 && c >= 0 && b + c <= 1) {
            hits++
            B += b
            C += c
          }
        }
        if (!hits) {
          if (
            !tiny ||
            x !== Math.floor(((u + s + q) * size) / 3) ||
            y !== Math.floor(((v + t + r) * size) / 3)
          )
            continue
          B = C = 1 / 3
        } else {
          B /= hits
          C /= hits
        }
        const A = 1 - B - C,
          U = u * A + s * B + q * C,
          V = v * A + t * B + r * C
        const pixel = (size - 1 - y) * size + x
        filled[pixel] = 1
        const { point, normal, lowNormal, tangent, bitangent } = ctx
        point
          .copy(points[0])
          .multiplyScalar(A)
          .addScaledVector(points[1], B)
          .addScaledVector(points[2], C)
        if (flat) lowNormal.copy(face)
        else
          lowNormal
            .copy(normals[0])
            .multiplyScalar(A)
            .addScaledVector(normals[1], B)
            .addScaledVector(normals[2], C)
            .normalize()
        tangent.copy(du).addScaledVector(lowNormal, -du.dot(lowNormal)).normalize()
        bitangent.crossVectors(lowNormal, tangent)
        if (bitangent.dot(dv) < 0) bitangent.negate()
        normal.copy(lowNormal)
        let [i, j, k] = ids,
          sourceFace = f
        bary.set(A, B, C)
        if (tree && tree.closestPointToPoint(point, hit)) {
          const n = hit.faceIndex * 3,
            ix = high.index.array
          sourceFace = n
          i = ix[n]
          j = ix[n + 1]
          k = ix[n + 2]
          triangle.setFromAttributeAndIndices(high.attributes.position, i, j, k)
          triangle.getBarycoord(hit.point, bary)
          point.copy(hit.point)
          if (flat) triangle.getNormal(normal)
          else {
            const attr = high.attributes.normal
            normal
              .fromBufferAttribute(attr, i)
              .multiplyScalar(bary.x)
              .addScaledVector(tmp.fromBufferAttribute(attr, j), bary.y)
              .addScaledVector(tmp.fromBufferAttribute(attr, k), bary.z)
              .normalize()
          }
          if (normal.dot(lowNormal) < 0) normal.copy(lowNormal)
        }
        ctx.ao = ao[i] * bary.x + ao[j] * bary.y + ao[k] * bary.z
        ctx.curve = flat
          ? curve(sourceFace, bary)
          : curve[i] * bary.x + curve[j] * bary.y + curve[k] * bary.z
        const noise = Math.sin(point.x * 137.1 + point.y * 251.3 + point.z * 312.7) * 43758.5453
        ctx.noise = noise - Math.floor(noise)
        const interpolate = (author) =>
          author && [
            author[0] * A + author[2] * B + author[4] * C,
            author[1] * A + author[3] * B + author[5] * C,
          ]
        ctx.layerUV = (i) =>
          coordinates(part.effects[i], ctx, U, V, interpolate(layers[i]?.uv), layers[i]?.frame)
        paint(ctx, coordinates(part, ctx, U, V, interpolate(author), originalFrame), 0, sample)
        const prev = weights[pixel],
          weight = hits * 4 || 1
        for (let k = 0; k < maps.length; k++) {
          const map = maps[k],
            color = channels[k]
          for (let l = 0; l < 4; l++) {
            const off = pixel * 4 + l
            map[off] = prev ? (map[off] * prev + color[l] * weight) / (prev + weight) : color[l]
          }
        }
        weights[pixel] = prev + weight
      }
  }
}

// Grow islands into empty texels so bilinear sampling doesn't reveal seams.
function dilate(output, filled, size) {
  const maps = Object.values(output)
  for (let pass = 1; pass <= Math.max(3, size / 256); pass++) {
    for (let i = 0; i < filled.length; i++) {
      if (filled[i]) continue
      const x = i % size
      for (const j of [i - size, i + size, x ? i - 1 : -1, x < size - 1 ? i + 1 : -1]) {
        if (!filled[j] || filled[j] > pass) continue
        for (const map of maps) map.copyWithin(i * 4, j * 4, j * 4 + 4)
        filled[i] = pass + 1
        break
      }
    }
  }
}
// Keep one layout. Every surface, including an unpainted occluder, can affect
// AO and visibility. Only shading changes are local to an island.
function equal(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || a.constructor !== b.constructor)
    return false
  if (ArrayBuffer.isView(a)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
  }
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  )
}

function transform(p) {
  const m = new Matrix4().fromArray(p.matrix)
  const high = geometry(p.high, m),
    low = geometry(p.low, m)
  const bounds = new Box3().setFromBufferAttribute(high.attributes.position)
  const s = bounds.getSize(vec())
  return {
    high,
    low,
    density: p.density,
    center: bounds.getCenter(vec()),
    span: Math.max(s.x, s.y, s.z),
  }
}

export async function bakeMaps({ parts, images, size }, cache = {}, report = () => {}) {
  const layout = parts.map(({ matrix, high, low, bake, density }) => ({
    matrix,
    high,
    low,
    bake,
    density,
  }))
  const active = parts.filter((p) => p.bake)
  const glow = active.some((p) =>
    [p.base, ...p.effects.map((e) => e.layer)].some((m) => m?.emissive || m?.emissiveMap),
  )
  const reuse = cache.size === size && cache.glow === glow && equal(layout, cache.layout)
  report('unwrap', 0)
  const surface = reuse ? cache.surface : layout.map(transform)
  const scene = reuse ? cache.scene : occluders(surface)
  const charts = reuse
    ? cache.charts
    : await unwrap(
        surface.filter((_, i) => parts[i].bake),
        size,
      )
  const pixels = () => new Uint8ClampedArray(size * size * 4)
  const output = reuse
    ? cache.output
    : { color: pixels(), normal: pixels(), orm: pixels(), ...(glow && { glow: pixels() }) }
  const filled = reuse ? cache.filled : new Uint8Array(size * size)
  const weights = new Uint16Array(size * size)
  const styles = parts.map(({ matrix, high, low, bake, ...style }) => style)
  let k = 0,
    baked = 0
  // Invalidate before writing. A failed projection cannot poison a later retry.
  cache.size = null
  const result = parts.map((p, i) => {
    if (!p.bake) return null
    const chart = charts[k++]
    if (!reuse || !equal(styles[i], cache.styles[i])) {
      report('baking', (k - 1) / active.length)
      raster({ ...p, ...surface[i] }, chart, scene, images, size, output, filled, weights)
      baked++
    }
    return chart
  })
  report('padding', 1)
  if (baked) dilate(output, filled.slice(), size)
  Object.assign(cache, { layout, styles, surface, scene, charts, output, filled, size, glow })
  return { charts: result, output, baked }
}
