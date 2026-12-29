import { progress } from '../api/jobs.js'
import { BufferAttribute, BufferGeometry } from 'three'
import { assetOptions } from './options.js'

async function reduce(inputs, options) {
  progress('simplifying')
  if (import.meta.env?.SSR ?? typeof Worker === 'undefined') {
    const { simplify } = await import('./simplify.js')
    return simplify(inputs, options)
  }
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || 'Asset worker failed'))
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error(data.error)) : resolve(data.levels)
      // Structured clone keeps editor and undo buffers attached.
      worker.postMessage({ inputs, options })
    })
  } finally {
    worker.terminate()
  }
}

function compact(g, { index, remap, count }) {
  function scatter(a) {
    const n = a.itemSize,
      src = a.array
    const dst = new src.constructor(count * n)
    for (let i = 0; i < remap.length; i++) {
      const to = remap[i]
      if (to === 0xffffffff) continue
      for (let j = 0; j < n; j++) dst[to * n + j] = src[i * n + j]
    }
    const attr = new BufferAttribute(dst, n, a.normalized)
    attr.name = a.name
    return attr
  }
  const out = new BufferGeometry()
  out.setIndex(new BufferAttribute(index, 1))
  for (const [name, attr] of Object.entries(g.attributes)) out.setAttribute(name, scatter(attr))
  out.morphTargetsRelative = g.morphTargetsRelative
  for (const [name, attrs] of Object.entries(g.morphAttributes))
    out.morphAttributes[name] = attrs.map(scatter)
  return out
}

// Input order is the model's surface order, identical for all instances and
// for the detached export rig. Keep untouched source geometries borrowed.
export async function buildAsset(meshes, settings, context) {
  const options = assetOptions(settings)
  if (!options.textures && !context?.recipes.some((p) => p.auto))
    return geometryLevels(meshes, options)
  if (!context) throw Error('Missing material inputs for baking')
  // Allocate UVs after reducing LOD0. Derive lower levels from the mapped
  // surface, so every level can sample the very same textures.
  const base = await geometryLevels(meshes, { triangles: options.triangles, lods: 1 })
  let atlas
  try {
    const { makeAtlas } = await import('../surface/atlas.js')
    atlas = await makeAtlas(meshes, base.levels[0], context, options.textures, options.density)
    const lods = await geometryLevels(
      atlas.geometries.map((geometry) => ({ geometry })),
      { lods: options.lods },
    )
    return {
      ...lods,
      materials: atlas.materials,
      textures: atlas.size,
      baked: atlas.baked,
      repaired: atlas.charts,
      dispose() {
        lods.dispose()
        atlas.dispose()
        base.dispose()
      },
    }
  } catch (error) {
    atlas?.dispose()
    base.dispose()
    throw error
  }
}
async function geometryLevels(meshes, settings) {
  const options = assetOptions(settings)
  if (!meshes.length) throw Error('An asset needs visible geometry')
  const source = meshes.map((m) => m.geometry)
  const inputs = source.map((g) => ({
    index: g.index.array,
    position: g.attributes.position.array,
    normal: g.attributes.normal?.array,
    uv: g.attributes.uv?.array,
    joints: g.attributes.skinIndex?.array,
    skin: g.attributes.skinWeight?.array,
    morphs: (g.morphAttributes.position ?? []).map((a) => a.array),
  }))
  const original = inputs.reduce((n, x) => n + x.index.length / 3, 0)
  const plans =
    options.lods === 1 && (options.triangles ?? original) >= original
      ? [source.map(() => null)]
      : await reduce(inputs, options)
  const owned = new Set()
  let previous = source
  const levels = plans.map((plan) => {
    previous = plan.map((step, i) => {
      if (!step) return previous[i]
      const g = compact(source[i], step)
      owned.add(g)
      return g
    })
    return previous
  })
  const triangles = levels.map((gs) => gs.reduce((n, g) => n + g.index.count / 3, 0))
  return {
    levels,
    triangles,
    dispose() {
      for (const g of owned) g.dispose()
    },
  }
}
