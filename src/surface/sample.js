import { axes } from './recipe.js'

const clamp = (x) => Math.max(0, Math.min(1, x))
const linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const rgb = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255))
const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
const wrap = (y, n) => ((y % n) + n) % n
function sample(image, u, v, k, color = false, clip = false) {
  const { width: w, height: h, data } = image
  const x = u * w - 0.5,
    y = (1 - v) * h - 0.5
  const i = Math.floor(x),
    j = Math.floor(y),
    a = x - i,
    b = y - j
  const pixel = (x, y) => {
    const col = clip ? Math.min(w - 1, Math.max(0, x)) : wrap(x, w)
    const row = clip ? Math.min(h - 1, Math.max(0, y)) : wrap(y, h)
    const n = data[(row * w + col) * 4 + k]
    return color ? rgb[n] : n / 255
  }
  return (
    (pixel(i, j) * (1 - a) + pixel(i + 1, j) * a) * (1 - b) +
    (pixel(i, j + 1) * (1 - a) + pixel(i + 1, j + 1) * a) * b
  )
}
function gray(image, u, v) {
  return (
    0.2126 * sample(image, u, v, 0) +
    0.7152 * sample(image, u, v, 1) +
    0.0722 * sample(image, u, v, 2)
  )
}
export function relief(img, u, v, amount) {
  const dx = 1 / img.width,
    dy = 1 / img.height
  return [
    amount * (gray(img, u - dx, v) - gray(img, u + dx, v)),
    amount * (gray(img, u, v - dy) - gray(img, u, v + dy)),
  ]
}
const tint = (hex) => [1, 3, 5].map((i) => rgb[parseInt(hex.slice(i, i + 2), 16)])
function fetchMaterial(spec, images) {
  const m = {
    ...spec,
    tint: tint(spec.color),
    glow: tint(spec.emissive ?? (spec.emissiveMap ? '#ffffff' : '#000000')),
  }
  for (const k of [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'aoMap',
    'heightMap',
    'emissiveMap',
  ])
    if (m[k]) m[k] = images.get(m[k])
  return m
}
function slopes(m, u, v, clip = false) {
  const { normalMap, heightMap, map, normalScale = 1 } = m
  if (normalMap) {
    const axis = (k) => 2 * sample(normalMap, u, v, k, false, clip) - 1
    const scale = normalScale / Math.max(0.1, axis(2))
    return [axis(0) * scale, axis(1) * scale]
  }
  if (heightMap || (map && m.bump)) return relief(heightMap ?? map, u, v, m.bump ?? 1)
  return [0, 0]
}
// Values stay linear through layer blending. The last two components are
// tangent-space slopes in the destination atlas, not RGB normal colors.
function evaluate(m, coords, ctx) {
  const result = new Float64Array(12)
  for (const [u, v, w, du, dv] of coords) {
    const { map } = m
    for (let k = 0; k < 3; k++) {
      result[k] += w * m.tint[k] * (map ? sample(map, u, v, k, true) : 1)
      result[6 + k] += w * m.glow[k] * (m.emissiveMap ? sample(m.emissiveMap, u, v, k, true) : 1)
    }
    result[3] += w * (m.aoMap ? sample(m.aoMap, u, v, 0) : 1)
    let r = m.roughness
    if (m.roughnessMap) r *= sample(m.roughnessMap, u, v, 1)
    else if (m.variation) r += m.variation * (map ? gray(map, u, v) * 2 - 1 : ctx.noise * 2 - 1)
    result[4] += w * clamp(r)
    result[5] += w * m.metalness * (m.metalnessMap ? sample(m.metalnessMap, u, v, 2) : 1)
    const [x, y] = slopes(m, u, v)
    result[9] += w * (du[0] * x + dv[0] * y)
    result[10] += w * (du[1] * x + dv[1] * y)
    result[11] += w * (map ? sample(map, u, v, 3) : 1)
  }
  return result
}
function opacity(mask, ctx, coords) {
  let alpha = mask.opacity ?? 1
  const { point: p, normal: n, curve, ao, noise } = ctx
  if (mask.edge !== undefined) alpha *= clamp((curve - 0.05) * mask.edge * 2.5)
  if (mask.cavity !== undefined) alpha *= clamp(Math.max(-curve, 1 - ao) * mask.cavity * 4)
  if (mask.up !== undefined) alpha *= Math.max(0, n.y) * mask.up
  if (mask.height && (p.y < mask.height[0] || p.y > mask.height[1])) return 0
  if (
    mask.box &&
    !mask.box[0].every((v, k) => p.getComponent(k) >= v && p.getComponent(k) <= mask.box[1][k])
  )
    return 0
  if (mask.feather) {
    let d = mask.height ? Math.min(p.y - mask.height[0], mask.height[1] - p.y) : Infinity
    if (mask.box)
      for (let k = 0; k < 3; k++) {
        const v = p.getComponent(k)
        d = Math.min(d, v - mask.box[0][k], mask.box[1][k] - v)
      }
    const t = clamp(d / mask.feather)
    alpha *= t * t * (3 - 2 * t)
  }
  if (mask.noise !== undefined) alpha *= clamp(noise * mask.noise * 2)
  if (mask.mask) {
    let a = 0
    for (const [u, v, w] of coords) a += w * gray(mask.mask, u, v)
    alpha *= a
  }
  return alpha
}
const axis = (p, i) => p.getComponent(Math.abs(i) - 1) * Math.sign(i)
function project(list, ctx, out) {
  let dr = 0,
    dm = 0,
    dx = 0,
    dy = 0
  let weight = 0,
    coverage = 0,
    r = 0,
    g = 0,
    b = 0
  for (const { view, image, at, size, flip, crop, finish: base, opacity = 1 } of list) {
    const [x, y, z] = axes[view]
    const dot = axis(ctx.normal, z)
    if (dot <= 0) continue
    const [l, t, w, h] = crop ?? [0, 0, image.width, image.height]
    const u = 0.5 + ((axis(ctx.point, x) - axis(at, x)) * (flip ? -1 : 1) * h) / (size * w)
    const v = 0.5 + (axis(ctx.point, y) - axis(at, y)) / size
    if (u < 0 || u > 1 || v < 0 || v > 1 || !ctx.visible(z)) continue
    const s = (l + u * w) / image.width,
      f = 1 - (t + (1 - v) * h) / image.height
    const a = sample(image, s, f, 3, false, true) * opacity
    const q = dot ** 4
    weight += q
    coverage += q * a
    r += q * a * sample(image, s, f, 0, true, true)
    g += q * a * sample(image, s, f, 1, true, true)
    b += q * a * sample(image, s, f, 2, true, true)
    if (!base) continue
    // Accumulate deltas so color-only views and absent channels preserve the underlying finish.
    const blend = q * a
    if (base.roughnessMap)
      dr += blend * (base.roughness * sample(base.roughnessMap, s, f, 1, false, true) - out[4])
    if (base.metalnessMap)
      dm += blend * (base.metalness * sample(base.metalnessMap, s, f, 2, false, true) - out[5])
    if (base.normalMap || base.heightMap) {
      const [du, dv] = slopes(base, s, f, true)
      const slope = (dir) => axis(dir, x) * (flip ? -du : du) + axis(dir, y) * dv
      dx += blend * (slope(ctx.tangent) - out[9])
      dy += blend * (slope(ctx.bitangent) - out[10])
    }
  }
  if (weight) {
    const remain = 1 - coverage / weight
    out[0] = out[0] * remain + r / weight
    out[1] = out[1] * remain + g / weight
    out[2] = out[2] * remain + b / weight
    out[4] += dr / weight
    out[5] += dm / weight
    out[9] += dx / weight
    out[10] += dy / weight
  }
}
export function shader(part, images) {
  const base = fetchMaterial(part.base, images)
  const stack = part.effects.map((e) => {
    if (e.project)
      return {
        project: e.project.map((p) => {
          const image = images.get(p.image)
          if (
            p.crop &&
            (p.crop[0] + p.crop[2] > image.width || p.crop[1] + p.crop[3] > image.height)
          )
            throw Error('Projection crop outside bitmap')
          return {
            ...p,
            image,
            finish: p.finish ? fetchMaterial(p.finish, images) : p.pbr ? base : null,
            at: part.center.clone().fromArray(p.at ?? part.center.toArray()),
            size: p.size ?? part.span,
          }
        }),
      }
    const mask = { ...e.mask }
    if (mask.mask) mask.mask = images.get(mask.mask)
    const keys = [
      'color',
      'color',
      'color',
      'ao',
      'roughness',
      'metalness',
      'emissive',
      'emissive',
      'emissive',
      'normal',
      'normal',
    ]
    const slots = keys.flatMap((k, i) => (!mask.channels || mask.channels.includes(k) ? [i] : []))
    return { slots, layer: fetchMaterial(e.layer, images), mask, mapping: e.mapping }
  })
  return (ctx, coords, offset, output) => {
    const c = evaluate(base, coords, ctx)
    for (const [index, e] of stack.entries()) {
      if (e.project) {
        project(e.project, ctx, c)
        continue
      }
      const uv = e.mapping ? ctx.layerUV(index) : coords
      const amount = opacity(e.mask, ctx, uv)
      if (!amount) continue
      const next = evaluate(e.layer, uv, ctx),
        a = amount * (e.layer.opacity ?? 1) * next[11]
      for (const j of e.slots) c[j] += (next[j] - c[j]) * a
    }
    for (let k = 0; k < 3; k++) {
      output.color[offset + k] = 255 * srgb(c[k])
      output.orm[offset + k] = 255 * c[3 + k] * (k === 0 ? ctx.ao : 1)
      if (output.glow) output.glow[offset + k] = 255 * srgb(c[6 + k])
    }
    output.color[offset + 3] = 255 * c[11]
    output.orm[offset + 3] = 255
    if (output.glow) output.glow[offset + 3] = 255
    const x = ctx.normal.dot(ctx.tangent) + c[9],
      y = ctx.normal.dot(ctx.bitangent) + c[10],
      z = Math.max(0.01, ctx.normal.dot(ctx.lowNormal))
    const scale = 127.5 / Math.hypot(x, y, z)
    output.normal.set([127.5 + x * scale, 127.5 + y * scale, 127.5 + z * scale, 255], offset)
  }
}
