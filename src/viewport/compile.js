import { AnimationClip } from 'three'
import { isLevel } from '../scene/nodes.js'

// The editor is the compiler. Send reachable definitions once, with typed
// buffers instead of JSON number arrays, no cages, recipes or project links.
function attribute(a) {
  if (a.isInterleavedBufferAttribute) a = a.clone()
  return { array: a.array, itemSize: a.itemSize, normalized: a.normalized, name: a.name }
}
const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]))

// Project identity belongs to the editor only.
function runtimeNode(node) {
  if (!node?.behaviors) return node
  const behaviors = node.behaviors.map(({ scope, ...binding }) => binding)
  return { ...node, behaviors }
}

export async function compileGame(state, current, graph, view) {
  const meta = {
    geometries: {},
    textures: {},
    materials: {},
    images: {},
    animations: {},
    skeletons: {},
    shapes: {},
  }
  const images = new Map(),
    defs = new Map()
  function geometry(g) {
    if (!meta.geometries[g.uuid])
      meta.geometries[g.uuid] = {
        attributes: mapValues(g.attributes, attribute),
        index: g.index && attribute(g.index),
        morph: mapValues(g.morphAttributes, (as) => as.map(attribute)),
        relative: g.morphTargetsRelative,
        groups: g.groups,
        drawRange: g.drawRange,
      }
    return g.uuid
  }
  function texture(t) {
    meta.images[t.source.uuid] = { uuid: t.source.uuid }
    images.set(t.source.uuid, t.image)
    return t.toJSON(meta).uuid
  }
  function material(m) {
    if (!meta.materials[m.uuid]) {
      for (const value of Object.values(m)) if (value?.isTexture) texture(value)
      meta.materials[m.uuid] = m.toJSON(meta)
    }
    return m.uuid
  }
  function encode(model, def) {
    if (model.external) {
      const hidden = []
      model.root.traverse((o) => {
        if (o.geometry) geometry(o.geometry)
        if (o.material) for (const m of [o.material].flat()) material(m)
        if (graph?.batches?.hidden(o)) hidden.push(o)
      })
      // Undo the editor's draw-only batching in the serialized hierarchy.
      for (const o of hidden) o.visible = true
      try {
        return {
          external: model.root.toJSON(meta).object,
          clips: model.clips.map((c) => AnimationClip.toJSON(c)),
        }
      } finally {
        for (const o of hidden) o.visible = false
      }
    }
    const parts = [],
      asset = model.asset
    for (const [key, { obj }] of model.cache) {
      if (!obj) continue
      obj.updateMatrix()
      parts.push([
        key.startsWith('g:') ? '@' + obj.name : obj.name,
        obj.name,
        obj.matrix.toArray(),
        geometry((!def.motion?.length && asset?.levels[0][parts.length]) || obj.geometry),
        material(asset?.materials?.[parts.length] ?? obj.material),
      ])
    }
    return {
      parts,
      motion: def.motion,
      asset: asset && {
        levels: asset.levels.map((level) => level.map(geometry)),
        triangles: asset.triangles,
      },
    }
  }
  function visit(name) {
    if (defs.has(name)) return
    const def = state.active ? state.scenes.get(name) : state
    const model = name === state.active ? current : current.byDef.get(def)
    const nodes = new Map()
    defs.set(name, { ...encode(model, def), nodes, modules: runtimeNode(def.modules) })
    for (const [key, node] of def.nodes ?? []) {
      const { terrain, ...components } = node.components
      if (terrain) {
        components.terrain = { ...terrain }
        for (const key of ['heightmap', 'splatmap'])
          if (terrain[key]?.startsWith('data:')) components.terrain[key] = 'embedded'
      }
      nodes.set(key, { ...runtimeNode(node), components })
      if (node.source) visit(node.source)
      for (const rule of node.scatter?.values() ?? []) visit(rule.source)
    }
  }
  visit(state.active)
  let land
  if (graph?.ground) {
    const { field, layers } = graph.ground.layer
    const terrainImages = new Map()
    land = {
      field,
      layers: layers.map(({ meters, spec }) => {
        const { color, metalness, roughness, normalScale } = spec
        const copy = { color, metalness, roughness, normalScale }
        for (const key of ['map', 'normalMap', 'metalnessMap', 'roughnessMap', 'aoMap']) {
          if (!spec[key]) continue
          // Keep the shared sampler for packed ORM, even across layers.
          const image = state.images.get(spec[key])
          if (!image) throw Error('Missing terrain bitmap for ' + key)
          if (!terrainImages.has(image)) {
            const id = 'land' + terrainImages.size
            terrainImages.set(image, id)
            images.set(id, image)
          }
          copy[key] = terrainImages.get(image)
        }
        return { meters, spec: copy }
      }),
    }
  }
  const environment = view.environment && texture(view.environment)
  const bitmaps = new Map()
  try {
    for (const [id, source] of images) {
      if (source?.data) continue
      if (!bitmaps.has(source))
        bitmaps.set(
          source,
          await createImageBitmap(source, {
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          }),
        )
      images.set(id, bitmaps.get(source))
    }
  } catch (error) {
    for (const bitmap of bitmaps.values()) bitmap.close()
    throw error
  }
  return {
    version: 1,
    active: state.active,
    composed: isLevel(state),
    defs,
    meta,
    images,
    land,
    view: { ...view, environment },
  }
}
