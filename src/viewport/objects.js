import * as T from 'three/webgpu'
import { instantiate } from '../scene/runtime.js'
import { bindings } from '../animation/controller.js'
import { Animation } from '../animation/animation.js'
import { world, invalidate, studioMap, playback } from './views.js'
import { subdivide, triangles, vec, rot } from '../model/topology.js'
import { registerPolygons } from './shading.js'
import { surface } from '../model/field.js'
import { geometryStats } from '../model/stats.js'
import { maps } from '../model/materials.js'
import { projectUV } from '../model/uv.js'
import { decode } from './references.js'

function polygon(o) {
  let m = o
  for (let i = 0; i < o.sub; i++) m = subdivide(m)
  const g = new T.BufferGeometry(),
    indices = []
  g.setAttribute('position', new T.Float32BufferAttribute(m.vertices.flat(), 3))
  for (const f of m.faces) for (const t of triangles(m, f)) indices.push(...t)
  g.setIndex(indices)
  g.computeVertexNormals()
  registerPolygons(g, m.faces)
  return g
}

// Keep decoded images in the undo state. A failed bitmap never changes the scene.
export function prepareImages(state, previous) {
  const paths = new Set()
  for (const { items, palette } of state.active ? state.scenes.values() : [state]) {
    for (const m of palette.values()) for (const k of maps) if (m[k]) paths.add(m[k])
    for (const o of items) if (o.map) paths.add(o.map)
  }
  const images = new Map(),
    pending = []
  for (const path of paths) {
    if (previous.has(path)) images.set(path, previous.get(path))
    else pending.push(decode(path).then((img) => images.set(path, img)))
  }
  return pending.length ? Promise.all(pending).then(() => images) : images
}

let current, graph
export function graphQuery(op, id) {
  if (!graph && op === 'tree' && !id) return { scenes: [], nodes: [] }
  if (!graph) throw Error('Name a scene first')
  return graph[op](id)
}
export function queryStats(items, id, top) {
  return geometryStats(items, current?.mounted ?? new Map(), id, top, current?.instances)
}

function disposeUnused(old, live) {
  for (const [key, entry] of old)
    if (live.get(key)?.obj?.geometry !== entry.obj?.geometry) entry.obj?.geometry.dispose()
}

function disposeResources(old, live) {
  for (const [key, value] of old) if (live.get(key) !== value) value.dispose()
}

function compileModel({ items, palette, motion }, images, previous) {
  const { cache = new Map(), finishes = new Map(), textures = new Map() } = previous ?? {}
  let animation = null
  const next = new Map(),
    groups = new Map(),
    nextFinishes = new Map(),
    nextTextures = new Map()
  function texture(path, color) {
    const key = (color ? 'rgb:' : 'data:') + path
    let tex = nextTextures.get(key) ?? textures.get(key)
    if (!tex || tex.image !== images.get(path)) {
      tex = new T.Texture(images.get(path))
      tex.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.needsUpdate = true
    }
    nextTextures.set(key, tex)
    return tex
  }
  function finish(o, spec) {
    const flat = o.mode === 'mesh' && !o.sub && o.shape !== 'frozen'
    const key = JSON.stringify([o.mat, flat, spec])
    if (nextFinishes.has(key)) return nextFinishes.get(key)
    const params = { ...spec }
    for (const k of maps)
      if (params[k]) params[k] = texture(params[k], k === 'map' || k === 'emissiveMap')
    let material = finishes.get(key)
    if (!material || maps.some((k) => params[k] && params[k] !== material[k])) {
      const styled = o.mat || o.map
      const defaults = styled
        ? {
            color: 0xffffff,
            roughness: 0.5,
            metalness: 0,
            envMap: studioMap(),
            envMapIntensity: 0.28,
          }
        : { color: 0xb6b1e6, roughness: 0.52, metalness: 0.08 }
      if (params.emissiveMap) defaults.emissive = 0xffffff
      if (params.metalnessMap) defaults.metalness = 1
      if (params.roughnessMap) defaults.roughness = 1
      const transparent = params.opacity < 1
      material = new T.MeshStandardMaterial({
        ...defaults,
        ...params,
        name: o.mat ?? '',
        flatShading: flat,
        side: T.DoubleSide,
        transparent,
        depthWrite: !transparent,
      })
    }
    nextFinishes.set(key, material)
    return material
  }
  function reuse(key, nodes) {
    const o = nodes[0],
      mesh = o.mode === 'mesh'
    const spec = { ...palette.get(o.mat) }
    if (o.map) spec.map = o.map
    const mapped = maps.some((k) => spec[k])
    const material = finish(o, spec)
    // Polygon transforms are independent of the evaluated cage and UVs.
    // Stage a fresh object so a rejected edit cannot change the live transform.
    const prev = cache.get(key)
    const projection = mapped ? (o.uv ?? ['box']) : null
    const signature = JSON.stringify([
      mesh ? o.sub : nodes.map(({ mat, map, uv, ...field }) => field),
      projection,
    ])
    const reusable =
      prev?.signature === signature &&
      (!mesh || (prev.vertices === o.vertices && prev.faces === o.faces))
    const geometry = reusable ? prev.obj?.geometry : mesh ? polygon(o) : surface(nodes)
    const obj = geometry ? new T.Mesh(geometry, material) : null
    next.set(key, { signature, obj, vertices: o.vertices, faces: o.faces })
    if (!obj) return
    if (mapped && !reusable) projectUV(geometry, o.uv)
    obj.name = mesh ? o.id : o.group
    if (mesh) {
      obj.position.copy(vec(o.p))
      obj.rotation.copy(rot(o.r))
      obj.scale.copy(vec(o.s))
    }
  }
  try {
    for (const o of items) {
      if (o.mode === 'mesh') reuse('m:' + o.id, [o])
      else {
        if (!groups.has(o.group)) groups.set(o.group, [])
        groups.get(o.group).push(o)
      }
    }
    for (const [name, nodes] of groups) reuse('g:' + name, nodes)
    if (motion?.length) {
      // Assemble against staged objects. Invalid rig instructions leave the live scene intact.
      const sources = new Map()
      for (const [key, { obj }] of next)
        if (obj) sources.set(key.startsWith('g:') ? '@' + obj.name : obj.name, obj)
      animation = new Animation(sources, motion)
    }
  } catch (err) {
    disposeUnused(next, cache)
    disposeResources(nextFinishes, finishes)
    disposeResources(nextTextures, textures)
    throw err
  }

  let triangles = 0
  for (const { obj } of next.values()) if (obj) triangles += obj.geometry.index.count / 3
  return {
    animation,
    cache: next,
    finishes: nextFinishes,
    textures: nextTextures,
    triangles,
    mount(parent, copy, mounted) {
      if (animation) {
        const a = copy ? new Animation(animation.rig.source, motion) : animation
        parent.add(a.rig.root)
        for (const [key, { obj }] of next)
          mounted.set(key, {
            obj: obj && a.rig.meshes.get((key.startsWith('g:') ? '@' : '') + obj.name),
          })
        return a
      }
      for (const [key, { obj }] of next) {
        const mesh = copy ? obj?.clone() : obj
        if (mesh) parent.add(mesh)
        mounted.set(key, { obj: mesh })
      }
    },
    dispose(keep) {
      animation?.rig.dispose()
      disposeUnused(next, keep?.cache ?? new Map())
      disposeResources(nextFinishes, keep?.finishes ?? new Map())
      disposeResources(nextTextures, keep?.textures ?? new Map())
    },
  }
}

let release
export function rebuild(state) {
  const models = new Map(),
    copies = []
  let next,
    triangles = 0
  const composed = !!state.nodes?.size
  const instances = []
  function mount(def, parent, path) {
    const copy = models.has(def)
    if (!copy) models.set(def, compileModel(def, state.images, composed ? null : current))
    const model = models.get(def)
    triangles += model.triangles
    if (!parent) return
    const mounted = new Map()
    const a = model.mount(parent, copy, mounted)
    if (path) instances.push({ path, items: def.items, cache: mounted })
    else model.mounted = mounted
    if (copy && a) copies.push(a)
    return a
  }
  function dispose(keep) {
    for (const a of copies) a.rig.dispose()
    for (const model of models.values()) model.dispose(keep)
  }
  const main = state.active ? state.scenes.get(state.active) : state
  try {
    if (composed) {
      next = instantiate(state, mount)
      if (next.actor) bindings([...next.actor.animation.clips.keys()], next.config.animator)
      const bounds = next.body ? new T.Box3().setFromObject(next.body.object, true) : null
      if (bounds?.isEmpty()) throw Error('Controller needs visible geometry under its motor')
    } else {
      mount(main)
      if (state.active) next = instantiate(state, () => null)
    }
  } catch (error) {
    dispose(current)
    throw error
  }
  const model = models.get(main)
  playback.leave()
  world.clear()
  if (composed) world.add(next.root)
  else {
    model.mounted = new Map()
    model.mount(world, false, model.mounted)
  }
  model.instances = instances
  release?.(model)
  release = dispose
  graph = next
  current = model
  world.updateMatrixWorld(true)
  playback.install(next?.actor?.animation ?? model.animation, composed ? next : null)
  invalidate()
  return triangles
}
