import { maps } from '../model/materials.js'
import { resolveMaterial } from './recipe.js'
import { cellPath, projectionMaterial } from './sheets.js'

// Bounded, on-demand checks. Sample nearest texels so filtering cannot turn
// a binary mask into apparently intermediate metalness.
const samples = new WeakMap()
function sample(image) {
  if (samples.has(image)) return samples.get(image)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, 0, 0, 64, 64)
  const pixels = ctx.getImageData(0, 0, 64, 64).data
  samples.set(image, pixels)
  return pixels
}

// Compare strong edges, not brightness. Only flag a shift when a translated
// match is substantially better. Independent surface detail is normal.
function shifted(color, data, channel) {
  const edges = (p, k) => {
    const a = new Float32Array(p.length / 4)
    for (let i = 0; i < a.length - 65; i++) {
      const j = 4 * i + k
      a[i] = Math.max(Math.abs(p[j] - p[j + 4]), Math.abs(p[j] - p[j + 256]))
    }
    return a
  }
  const a = edges(color, 1),
    b = edges(data, channel)
  function score(offset) {
    let aa = 0,
      bb = 0,
      ab = 0
    for (let y = 4; y < 60; y++)
      for (let i = 64 * y + 4; i < 64 * y + 60; i++) {
        const x = a[i],
          z = b[i + offset]
        aa += x * x
        bb += z * z
        ab += x * z
      }
    return ab / Math.sqrt(aa * bb || 1)
  }
  const threshold = Math.max(0.65, score(0) + 0.25)
  for (let y = -3; y <= 3; y++)
    for (let x = -3; x <= 3; x++) if (score(64 * y + x) > threshold) return true
  return false
}

export function inspectMap(data, key, color) {
  let n = 0,
    bad = 0,
    sum = 0,
    square = 0
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    n++
    if (
      key === 'normalMap' &&
      (b < 120 || Math.abs(Math.hypot(r - 127.5, g - 127.5, b - 127.5) - 127.5) > 28)
    )
      bad++
    if (key === 'metalnessMap' && b > 32 && b < 223) bad++
    sum += g
    square += g * g
  }
  if (!n) return 'fully transparent'
  if (key === 'normalMap' && bad > n * 0.2) return 'check tangent normals'
  if (key === 'metalnessMap' && bad > n * 0.5) return 'mostly intermediate metalness'
  if (key === 'roughnessMap' && square / n - (sum / n) ** 2 < 9) return 'nearly uniform roughness'
  if (
    color &&
    data.length === 64 * 64 * 4 &&
    shifted(color, data, { normalMap: 0, roughnessMap: 1, metalnessMap: 2 }[key])
  )
    return 'possible offset from color'
}

export function checkSurfaces({ items, palette, images, sheets }, read = sample, geometry = []) {
  const sources = new Set(),
    used = new Set(),
    finishes = new Map(),
    warnings = new Set(geometry)
  const track = (key) => {
    if (!cellPath(key)) return
    const [id, , channel = 'color'] = key.slice(1).split('.')
    sources.add(id + '.' + channel)
  }
  for (const item of items) {
    if (item.mat) used.add(item.mat)
    track(item.map)
    for (const effect of item.effects ?? []) {
      if (effect.layer) used.add(effect.layer)
      track(effect.mask?.mask)
      for (const p of effect.project ?? []) {
        track(p.image)
        const m = projectionMaterial(sheets, p)
        if (m) finishes.set(p.image, m)
      }
    }
  }
  for (const [name, spec] of palette) {
    if (used.has(name)) finishes.set(name, spec)
    else if (!cellPath(name) && maps.some((k) => spec[k]))
      warnings.add(name + ' unused material maps')
  }
  for (const [name, raw] of finishes) {
    const spec = resolveMaterial(raw)
    for (const k of maps) track(spec[k])
    const color = images.get(spec.map)
    for (const k of ['normalMap', 'roughnessMap', 'metalnessMap']) {
      const img = images.get(spec[k])
      if (!img) continue
      const label = name + ' ' + k + ' '
      if (color && (color.width !== img.width || color.height !== img.height))
        warnings.add(label + 'size differs from color')
      if (spec[k.slice(0, -3)] === 0 || (k === 'normalMap' && spec.normalScale === 0))
        warnings.add(label + 'zero multiplier')
      const issue = inspectMap(read(img), k, color && read(color))
      if (issue) warnings.add(label + issue)
    }
  }
  for (const [id, s] of sheets ?? [])
    for (const channel of Object.keys(s.sources))
      if (!sources.has(id + '.' + channel)) warnings.add('$' + id + ' unused ' + channel)
  return {
    checked: finishes.size,
    warnings: [...warnings].slice(0, 12),
    ...(warnings.size > 12 && { more: warnings.size - 12 }),
  }
}

// Inspect actual render triangles, independently of source bitmap checks.
// Weight grazing projection by surface area, not tessellation density.
export function uvWarnings(name, geometry, size, projection, repaired = 0) {
  const { position: p, uv } = geometry.attributes
  const index = geometry.index?.array
  if (!index || !uv) return []
  const axis = { zy: 0, xz: 1, xy: 2 }[projection]
  let total = 0,
    grazing = 0,
    small = 0,
    collapsed = 0
  for (let f = 0; f < index.length; f += 3) {
    const a = index[f],
      b = index[f + 1],
      c = index[f + 2]
    const x = p.getX(b) - p.getX(a),
      y = p.getY(b) - p.getY(a),
      z = p.getZ(b) - p.getZ(a)
    const u = p.getX(c) - p.getX(a),
      v = p.getY(c) - p.getY(a),
      w = p.getZ(c) - p.getZ(a)
    const nx = y * w - z * v,
      ny = z * u - x * w,
      nz = x * v - y * u
    const area = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (!area) continue
    total += area
    if (axis != null && Math.abs(axis === 0 ? nx : axis === 1 ? ny : nz) < area * 0.2)
      grazing += area
    const det = Math.abs(
      (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) -
        (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a)),
    )
    if (!(det > 1e-14)) collapsed++
    if (size && det * size * size < 2) small++
  }
  const warnings = []
  if (collapsed) warnings.push(name + ': ' + collapsed + ' collapsed UV triangles')
  if (repaired) warnings.push(name + ': ' + repaired + ' UV triangles repaired')
  if (total && grazing / total > 0.1)
    warnings.push(
      name +
        ': ' +
        Math.round((grazing / total) * 100) +
        '% near edge-on to ' +
        projection +
        '. Check stretching or use triplanar',
    )
  if (small > index.length / 30)
    warnings.push(name + ': ' + small + ' subpixel triangles. Increase density or reduce geometry')
  return warnings
}
