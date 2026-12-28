import * as T from 'three/webgpu'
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
export function prepareImages(items, palette, previous) {
  const paths = new Set()
  for (const m of palette.values()) for (const k of maps) if (m[k]) paths.add(m[k])
  for (const o of items) if (o.map) paths.add(o.map)
  const images = new Map(),
    pending = []
  for (const path of paths) {
    if (previous.has(path)) images.set(path, previous.get(path))
    else pending.push(decode(path).then((img) => images.set(path, img)))
  }
  return pending.length ? Promise.all(pending).then(() => images) : images
}

let cache = new Map(),
  finishes = new Map(),
  textures = new Map()
export function queryStats(items, id, top) {
  if (!playback.animation) return geometryStats(items, cache, id, top)
  const meshes = playback.animation.rig.meshes
  const posed = new Map(
    [...cache].map(([key, { obj }]) => [
      key,
      { obj: obj && meshes.get((key.startsWith('g:') ? '@' : '') + obj.name) },
    ]),
  )
  return geometryStats(items, posed, id, top)
}

function disposeUnused(old, live) {
  for (const [key, entry] of old)
    if (live.get(key)?.obj !== entry.obj) entry.obj?.geometry.dispose()
}

function disposeResources(old, live) {
  for (const [key, value] of old) if (live.get(key) !== value) value.dispose()
}

export function rebuild({ items, palette, images, motion }) {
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
    // Material-only changes keep the same evaluated, potentially expensive geometry.
    const signature = JSON.stringify([
      nodes.map(({ mat, map, uv, ...shape }) => shape),
      mapped ? (o.uv ?? ['box']) : null,
    ])
    const prev = cache.get(key)
    if (prev?.signature === signature) {
      next.set(key, { signature, obj: prev.obj, material })
      return
    }
    const geometry = mesh ? polygon(o) : surface(nodes)
    const obj = geometry ? new T.Mesh(geometry, material) : null
    next.set(key, { signature, obj, material })
    if (!obj) return
    if (mapped) projectUV(geometry, o.uv)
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
      for (const [key, { obj, material }] of next) {
        if (!obj) continue
        const mesh = obj.clone()
        mesh.material = material
        sources.set(key.startsWith('g:') ? '@' + obj.name : obj.name, mesh)
      }
      animation = new Animation(sources, motion)
    }
  } catch (err) {
    disposeUnused(next, cache)
    disposeResources(nextFinishes, finishes)
    disposeResources(nextTextures, textures)
    throw err
  }
  world.clear()
  playback.install(animation)
  if (animation) world.add(animation.rig.root)
  disposeUnused(cache, next)
  disposeResources(finishes, nextFinishes)
  disposeResources(textures, nextTextures)
  cache = next
  finishes = nextFinishes
  textures = nextTextures
  let triangles = 0
  for (const { obj, material } of cache.values())
    if (obj) {
      obj.material = material
      if (!animation) world.add(obj)
      triangles += obj.geometry.index.count / 3
    }
  world.updateMatrixWorld(true)
  invalidate()
  return triangles
}
