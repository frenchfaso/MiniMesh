import { MeshoptSimplifier as optimizer } from 'three/addons/libs/meshopt_simplifier.module.js'

// Treat disconnected islands as separate parts even inside a single SDF group.
// UV splits at the same position still belong to the same island.
function islands(index, position) {
  const roots = optimizer.generatePositionRemap(position, 3)
  function find(i) {
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]]
      i = roots[i]
    }
    return i
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = find(index[i])
    roots[find(index[i + 1])] = a
    roots[find(index[i + 2])] = a
  }
  const sizes = new Map()
  for (let i = 0; i < index.length; i += 3) {
    const id = find(index[i])
    sizes.set(id, (sizes.get(id) ?? 0) + 1)
  }
  const minimum = [...sizes.values()].reduce((sum, n) => sum + Math.min(4, n), 0)
  return {
    minimum,
    intact(output) {
      if (sizes.size === 1) return output.length >= 3 * minimum
      const counts = new Map()
      for (let i = 0; i < output.length; i += 3) {
        const id = find(output[i])
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
      for (const [id, n] of sizes) if ((counts.get(id) ?? 0) < Math.min(4, n)) return false
      return true
    },
  }
}

function prepare({ index, position, normal, uv, joints, skin, morphs }) {
  const count = index.length / 3,
    vertices = position.length / 3
  const components = islands(index, position)
  const flags = skin || morphs.length ? ['Regularize'] : []
  // Joint IDs are categorical. Pin each joint's strongest influence so
  // a small moving part cannot lose all of its weights at a lower level.
  const lock = skin || morphs.length ? new Uint8Array(vertices) : null
  if (skin) {
    const strongest = new Map()
    for (let i = 0; i < skin.length; i++) {
      if (!skin[i]) continue
      const previous = strongest.get(joints[i])
      if (previous === undefined || skin[i] > skin[previous]) strongest.set(joints[i], i)
    }
    for (const i of strongest.values()) lock[Math.floor(i / 4)] = 1
  }
  const streams = []
  if (normal) streams.push([normal, 3, 0.25])
  if (uv) streams.push([uv, 2, 0.5])
  // Keep the strongest displacement of each expression, including a one-
  // vertex correction. Targets beyond the 32 scalar limit lock affected rows.
  for (const [k, delta] of morphs.entries()) {
    if (k < 9) streams.push([delta, 3, 1])
    let peak = 0
    let best = -1
    for (let i = 0; i < vertices; i++) {
      const d = delta[3 * i] ** 2 + delta[3 * i + 1] ** 2 + delta[3 * i + 2] ** 2
      if (k >= 9 && d) lock[i] = 1
      if (d > peak) {
        best = i
        peak = d
      }
    }
    if (best >= 0) lock[best] = 1
  }
  const weights = streams.flatMap(([, n, w]) => Array(n).fill(w))
  const stride = weights.length,
    attrs = new Float32Array(stride * vertices)
  let offset = 0
  for (const [array, n] of streams) {
    for (let i = 0; i < vertices; i++)
      for (let j = 0; j < n; j++) attrs[stride * i + offset + j] = array[n * i + j]
    offset += n
  }
  return {
    count,
    minimum: components.minimum,
    reduce(target, error) {
      if (target >= count) return index
      const [out] = optimizer.simplifyWithAttributes(
        index,
        position,
        3,
        attrs,
        stride,
        weights,
        lock,
        3 * target,
        error,
        flags,
      )
      return components.intact(out) ? out : index
    },
  }
}

// Redistribute unmet quotas from constrained parts (UV seams, small pieces)
// to the other surfaces. Always reduce from source, never compound LOD errors.
function fit(parts, budget, level, previous) {
  const error = Math.min(0.2, 0.05 * 2 ** level)
  const result = previous.slice(),
    free = new Set(parts.keys())
  const total = () => result.reduce((sum, ix) => sum + ix.length / 3, 0)
  for (let pass = 0; pass < 6 && total() > budget && free.size; pass++) {
    let room = 0
    for (const i of free) room += result[i].length / 3 - parts[i].minimum
    if (!room) break
    const ratio = Math.max(0, 1 - (total() - budget) / room)
    for (const i of free) {
      const { minimum, reduce } = parts[i]
      const count = result[i].length / 3
      const target = minimum + Math.floor((count - minimum) * ratio)
      const next = reduce(target, error)
      if (next.length < result[i].length) result[i] = next
      if (next.length / 3 > target || next.length / 3 === minimum || next.length / 3 >= count)
        free.delete(i)
    }
  }
  if (level === 0 && total() > budget)
    throw Error(
      'Triangle budget ' +
        budget +
        ' too low. Reached ' +
        total() +
        '. Raise triangles or simplify the source',
    )
  if (level > 0 && total() >= previous.reduce((s, ix) => s + ix.length / 3, 0))
    throw Error(
      'No smaller LOD ' + level + '. Request ' + level + ' level(s) or increase the base budget',
    )
  return result
}

export async function simplify(inputs, { triangles, lods }) {
  if (!optimizer.supported) throw Error('WebAssembly is required for mesh optimization')
  await optimizer.ready
  const parts = inputs.map(prepare)
  const levels = []
  let indices = inputs.map((input) => input.index)
  let target = triangles ?? parts.reduce((sum, p) => sum + p.count, 0)
  for (let level = 0; level < lods; level++) {
    const previous = indices
    indices = fit(parts, target, level, previous)
    target = Math.floor(indices.reduce((sum, ix) => sum + ix.length / 3, 0) / 2)
    levels.push(
      indices.map((ix, i) => {
        if (ix === previous[i]) return null
        const index = new Uint32Array(ix)
        const [remap, count] = optimizer.compactMesh(index)
        return { index: count < 65536 ? new Uint16Array(index) : index, remap, count }
      }),
    )
  }
  return levels
}
