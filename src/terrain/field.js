// Editor, physics and renderer share the same +X/+Z grid and triangle split.
export const natural = [
  ['grass', 4],
  ['rock', 3, { slope: [24, 46] }],
  ['dirt', 2],
  ['sand', 3],
]
const clamp = (t) => Math.max(0, Math.min(1, t))
const smooth = (t) => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t
export function hash(x, z, seed) {
  let h = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(z, 0x5f356495) ^ seed
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function noise(x, z, seed) {
  const a = Math.floor(x),
    b = Math.floor(z),
    u = smooth(x - a),
    v = smooth(z - b)
  return (
    lerp(
      lerp(hash(a, b, seed), hash(a + 1, b, seed), u),
      lerp(hash(a, b + 1, seed), hash(a + 1, b + 1, seed), u),
      v,
    ) *
      2 -
    1
  )
}
// Both height and surface weights interpolate across the same two triangles.
function sample(d, x, z, material) {
  const { n, cell, size, h } = d
  const u = (x + size / 2) / cell,
    v = (z + size / 2) / cell
  if (u < 0 || v < 0 || u > n || v > n) return null
  const i = Math.min(n - 1, Math.floor(u)),
    j = Math.min(n - 1, Math.floor(v)),
    a = u - i,
    b = v - j
  const k = j * (n + 1) + i,
    l = k + n + 1
  const first = a + b <= 1
  const p = first ? k : l + 1,
    q = k + 1,
    r = l
  const u1 = first ? a : 1 - b,
    v1 = first ? b : 1 - a
  if (!material) return h[p] + u1 * (h[q] - h[p]) + v1 * (h[r] - h[p])
  const w = d.weights
  let best = 0,
    max = -1
  for (let i = 0; i < d.surface.length; i++) {
    const value = (1 - u1 - v1) * w[4 * p + i] + u1 * w[4 * q + i] + v1 * w[4 * r + i]
    if (value > max) {
      best = i
      max = value
    }
  }
  return d.surface[best][0]
}
export const heightAt = (d, x, z) => sample(d, x, z, false)
export const dominant = (d, x, z) => sample(d, x, z, true)
export function nearest(d, x, z) {
  return Math.round((z + d.size / 2) / d.cell) * (d.n + 1) + Math.round((x + d.size / 2) / d.cell)
}

function stamp(d, s, paint, budget) {
  const { n, cell, size, h, clear } = d
  const { path, box, at, radius = s.width / 2, feather = 0 } = s
  const points = path ?? box ?? [at]
  const r = (box ? 0 : radius) + Math.max(feather, s.clear ?? 0)
  const index = (v) => Math.max(0, Math.min(n, (v + size / 2) / cell))
  const [x0, z0] = [0, 1].map((a) => Math.floor(index(Math.min(...points.map((p) => p[a])) - r)))
  const [x1, z1] = [0, 1].map((a) => Math.ceil(index(Math.max(...points.map((p) => p[a])) + r)))
  // Bound large, overlapping paths before the worker enters the inner loop.
  budget.remaining -= (x1 - x0 + 1) * (z1 - z0 + 1) * (s.smooth ?? 1) * (path ? path.length - 1 : 1)
  if (budget.remaining < 0)
    throw Error('Terrain edit too heavy. Increase cell size or simplify paths')
  const row = s.material === undefined ? -1 : d.surface.findIndex(([m]) => m === s.material)
  if (s.material !== undefined && row < 0) throw Error('Unknown surface ' + s.material)
  const levels =
    s.grade &&
    path.map(([x, z]) => {
      const y = heightAt(d, x, z)
      if (y === null) throw Error('Graded path control point outside terrain')
      return y
    })
  const stride = n + 1
  const src = s.smooth ? new Float32Array(h.length) : null
  for (let pass = 0; pass < (s.smooth ?? 1); pass++) {
    if (src) {
      const start = Math.max(0, z0 - 1) * stride
      src.set(h.subarray(start, (z1 + 2) * stride), start)
    }
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) {
        const k = j * stride + i,
          x = i * cell - size / 2,
          z = j * cell - size / 2
        let dist = Infinity,
          target = s.level
        if (at) dist = Math.hypot(x - at[0], z - at[1]) - radius
        else if (box)
          dist = Math.hypot(
            Math.max(box[0][0] - x, 0, x - box[1][0]),
            Math.max(box[0][1] - z, 0, z - box[1][1]),
          )
        else
          for (let m = 1; m < path.length; m++) {
            const [a, b] = path[m - 1],
              dx = path[m][0] - a,
              dz = path[m][1] - b
            const t = clamp(((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1))
            const distance = Math.hypot(x - a - dx * t, z - b - dz * t) - radius
            if (distance < dist) {
              dist = distance
              if (levels) target = lerp(levels[m - 1], levels[m], t)
            }
          }
        if (s.clear !== undefined && dist <= s.clear) clear[k] = 1
        const alpha = dist <= 0 ? 1 : feather ? smooth(clamp(1 - dist / feather)) : 0
        if (!alpha) continue
        if (src)
          target =
            (src[k - (i ? 1 : 0)] +
              src[k + (i < n ? 1 : 0)] +
              src[k - (j ? stride : 0)] +
              src[k + (j < n ? stride : 0)] +
              4 * src[k]) /
            8
        h[k] = lerp(h[k], target ?? h[k] + (s.raise ?? 0), alpha)
        if (row >= 0 && pass === 0) {
          for (let l = 0; l < 4; l++) paint[k * 4 + l] *= 1 - alpha
          paint[k * 4 + row] += alpha
        }
      }
  }
}

export function generate(
  { size, cell, seed, relief, scale, surface = natural },
  stamps,
  maps = {},
) {
  const n = size / cell,
    count = (n + 1) ** 2
  const h = new Float32Array(count),
    slope = new Float32Array(count),
    clear = new Uint8Array(count)
  const weights = new Uint8Array(count * 4),
    paint = new Float32Array(count * 4)
  const d = { n, size, cell, h, slope, clear, weights, surface, seed }
  if (maps.heightmap) {
    const { samples, info } = maps.heightmap
    d.heightmap = info
    for (let k = 0; k < count; k++) h[k] = samples[k] * relief
  } else if (relief)
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = (i * cell - size / 2) / scale,
          z = (j * cell - size / 2) / scale
        let value = 0
        for (let f = 1; f <= 16; f *= 2) value += noise(x * f, z * f, seed + f) / f
        h[j * (n + 1) + i] = (value * relief) / 1.9375
      }
  // RGB paints layers 2–4. Unused weight belongs to the base. Explicit
  // paint stamps are composited last, exactly as on procedural surfaces.
  if (maps.splatmap) {
    const { samples, info } = maps.splatmap
    d.splatmap = info
    for (let k = 0; k < count; k++) {
      let sum = 0
      for (let l = 1; l < surface.length; l++) sum += samples[3 * k + l - 1]
      paint[4 * k] = Math.max(0, 1 - sum)
      for (let l = 1; l < surface.length; l++)
        paint[4 * k + l] = samples[3 * k + l - 1] / Math.max(1, sum)
    }
  }
  const budget = { remaining: 64000000 }
  for (const [key, s] of stamps) {
    try {
      stamp(d, s, paint, budget)
    } catch (error) {
      throw Error('Stamp ' + key + ': ' + error.message)
    }
  }
  const w = [0, 0, 0, 0]
  let min = Infinity,
    max = -Infinity
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const k = j * (n + 1) + i
      min = Math.min(min, h[k])
      max = Math.max(max, h[k])
      const [dx, dz] = gradient(d, i, j)
      slope[k] = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI
      if (maps.splatmap) {
        let total = 0,
          assigned = 0
        for (let l = 0; l < surface.length; l++) {
          total += paint[4 * k + l]
          const next = Math.round(255 * total)
          weights[4 * k + l] = next - assigned
          assigned = next
        }
        continue
      }
      w.fill(0)
      w[0] = 1
      for (let l = 1; l < surface.length; l++) {
        const rule = surface[l][2]
        if (!rule?.height && !rule?.slope) continue
        let a = 1
        if (rule.height)
          a *= smooth(clamp((h[k] - rule.height[0]) / (rule.height[1] - rule.height[0])))
        if (rule.slope)
          a *= smooth(clamp((slope[k] - rule.slope[0]) / (rule.slope[1] - rule.slope[0])))
        for (let b = 0; b < l; b++) w[b] *= 1 - a
        w[l] = a
      }
      let remaining = 1
      for (let l = 0; l < 4; l++) remaining -= paint[k * 4 + l]
      for (let l = 0; l < 4; l++)
        weights[k * 4 + l] = Math.round(255 * clamp(w[l] * remaining + paint[k * 4 + l]))
    }
  return { ...d, min, max }
}
export function gradient({ n, h, cell }, i, j) {
  const k = j * (n + 1) + i,
    s = n + 1
  return [
    (h[k + (i < n ? 1 : 0)] - h[k - (i ? 1 : 0)]) / ((i === 0 || i === n ? 1 : 2) * cell),
    (h[k + (j < n ? s : 0)] - h[k - (j ? s : 0)]) / ((j === 0 || j === n ? 1 : 2) * cell),
  ]
}

export function scatter(d, key, { spacing, maxSlope = 90, material, scale = [1, 1], density = 1 }) {
  if (material !== undefined && !d.surface.some(([m]) => m === material))
    throw Error('Unknown surface ' + material)
  let seed = d.seed
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  const step = 1.5 * spacing,
    n = Math.ceil(d.size / step)
  if (n * n > 65536) throw Error('Increase scatter spacing. Limit 65536 candidate cells per rule')
  const result = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (hash(i, j, seed) > density || density === 0) continue
      const x = (i - (n - 1) / 2) * step + (hash(i, j, seed + 1) - 0.5) * spacing * 0.5
      const z = (j - (n - 1) / 2) * step + (hash(i, j, seed + 2) - 0.5) * spacing * 0.5
      const y = heightAt(d, x, z)
      if (y === null) continue
      const k = nearest(d, x, z)
      if (
        d.clear[k] ||
        d.slope[k] > maxSlope ||
        (material !== undefined && dominant(d, x, z) !== material)
      )
        continue
      result.push([
        x,
        y,
        z,
        hash(i, j, seed + 3) * Math.PI * 2,
        lerp(...scale, hash(i, j, seed + 4)),
      ])
    }
  return result
}
