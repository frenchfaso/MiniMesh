import { commandError } from '../api/commands.js'
import { authorize } from '../runtime/permissions.js'
import { validatePlay } from '../runtime/options.js'
import { compileGame } from './compile.js'
import { isLevel } from '../scene/nodes.js'
import { uvWarnings } from '../surface/check.js'
import { cellPath, channelPath, imagePaths, rectangles } from '../surface/sheets.js'
import { resolveMaterial } from '../surface/recipe.js'
import { buildAsset } from '../assets/build.js'
import { staticBatches } from '../assets/instances.js'
import { placement } from '../assets/runtime.js'
import * as T from 'three/webgpu'
import { instantiate } from '../scene/runtime.js'
import { bindings } from '../animation/controller.js'
import { Animation } from '../animation/animation.js'
import { world, invalidate, playback, gameAssets } from './views.js'
import { subdivide, triangles, vec, rot } from '../model/topology.js'
import { registerPolygons } from './shading.js'
import { surface } from '../model/field.js'
import { geometryStats } from '../model/stats.js'
import { maps } from '../model/materials.js'
import { projectUV } from '../model/uv.js'
import { decode } from './references.js'

function polygon(o, mapped) {
  let m = o
  for (let i = 0; i < o.sub; i++) m = subdivide(m)
  const g = new T.BufferGeometry(),
    indices = []
  g.setAttribute('position', new T.Float32BufferAttribute(m.vertices.flat(), 3))
  const flow = m.flow && (!o.uv || o.uv[0] === 'longitudinal') ? [] : null
  m.faces.forEach((face, i) => {
    for (const t of triangles(m, face)) {
      indices.push(...t)
      if (flow) flow.push(m.flow[i] ? t.map((v) => m.flow[i][face.indexOf(v)]) : null)
    }
  })
  g.setIndex(indices)
  g.computeVertexNormals()
  registerPolygons(g, m.faces)
  if (mapped || flow) projectUV(g, o.uv, false, flow)
  return g
}

// Keep decoded images in the undo state. A failed bitmap never changes the scene.
export function prepareImages(state, previous) {
  const paths = imagePaths(state)
  const images = new Map(),
    pending = []
  const sheets = state.sheets ?? new Map()
  for (const path of paths) {
    if (cellPath(path)) continue
    if (previous.has(path)) images.set(path, previous.get(path))
    else pending.push(decode(path).then((img) => images.set(path, img)))
  }
  function finish() {
    for (const [id, sheet] of sheets) {
      const source = images.get(sheet.path)
      const prefix = '$' + id + '.'
      const rects = rectangles(sheet, source.naturalWidth, source.naturalHeight)
      for (const [channel, path] of Object.entries(sheet.sources)) {
        const bitmap = images.get(path)
        if (
          bitmap.naturalWidth !== source.naturalWidth ||
          bitmap.naturalHeight !== source.naturalHeight
        )
          throw Error(
            'Atlas ' + id + ' needs matching dimensions. Check ' + channel + ' against color',
          )
        images.set(channelPath(prefix + 'full', channel), bitmap)
        for (const [name, [x, y, w, h]] of rects) {
          const key = channelPath(prefix + name, channel)
          if (!paths.has(key)) continue
          let image = previous.get(key)
          if (!image || image.sheet !== sheet || previous.get(path) !== bitmap) {
            image = document.createElement('canvas')
            image.width = w
            image.height = h
            image.getContext('2d').drawImage(bitmap, x, y, w, h, 0, 0, w, h)
            image.sheet = sheet
          }
          images.set(key, image)
        }
      }
    }
    for (const path of paths)
      if (!images.has(path)) throw Error('Unknown atlas cell ' + path + '. Query images')
    return images
  }
  return pending.length ? Promise.all(pending).then(finish) : finish()
}

let current, graph
export function geometryWarnings() {
  const warnings = []
  if (graph?.ground && graph.body) {
    const p = graph.body.object.getWorldPosition(new T.Vector3())
    if (graph.ground.height(p.x, p.z) === null) warnings.push('Player outside terrain')
  }
  for (const model of current?.definitions ?? []) {
    if (model.external) continue
    const asset = model.asset
    model.surfaces.forEach((mesh, i) => {
      const g = asset?.levels[0][i] ?? mesh.geometry
      const baked = asset?.materials?.[i] && asset.materials[i] !== mesh.material
      warnings.push(
        ...uvWarnings(
          mesh.name,
          g,
          baked ? asset.textures : null,
          model.context.recipes[i].o.uv?.[0],
          asset?.repaired?.[i],
        ),
      )
    })
  }
  return warnings
}
export function captureGame(state, view, shipping = false) {
  if (shipping) {
    authorize(graph?.scripts ?? [])
    validatePlay(isLevel(state) ? graph : null, playback.animation, {})
  }
  return compileGame(state, current, graph, view)
}
export function graphQuery(op, id) {
  if (op === 'scripts') return graph?.scripts ?? []
  if (!graph && op === 'tree' && !id) return { scenes: [], nodes: [] }
  if (!graph) throw Error('Name a scene first')
  return graph[op](id)
}
export function terrainQuery(op, ...args) {
  if (!graph?.ground) throw Error('Add terrain to the active scene. See help terrain')
  if (op === 'terrain') return graph.ground.info(...args)
  return graph.ground[op](...args)
}
export function queryStats(items, id, top, rest = false) {
  if (typeof rest !== 'boolean') throw Error('Expected boolean rest')
  if (rest && current?.sceneInstances.length) throw Error('Open the source scene for rest bounds')
  const cache = rest ? current?.cache : current?.mounted
  const stats = geometryStats(
    items,
    cache ?? new Map(),
    id,
    top,
    current?.sceneInstances,
    rest,
    importedModel(),
  )
  const land = graph?.ground
  if (land && id === undefined) {
    const b = land.bounds.clone()
    if (stats.bounds) for (const p of stats.bounds) b.expandByPoint(vec(p))
    stats.terrain = land.info()
    stats.bounds = [b.min.toArray(), b.max.toArray()]
    stats.triangles += land.triangles
    stats.vertices += land.vertices
  }
  return id === undefined ? Object.assign(stats, gameAssets.stats()) : stats
}
export function exportAsset(settings) {
  if (!settings) return current?.asset
  return buildAsset(current?.surfaces ?? [], settings, current?.context)
}

function disposeUnused(old, live) {
  for (const [key, entry] of old)
    if (live.get(key)?.obj?.geometry !== entry.obj?.geometry) entry.obj?.geometry.dispose()
}

function disposeResources(old, live) {
  for (const [key, value] of old) if (live.get(key) !== value) value.dispose()
}

function compileModel({ items, palette, motion }, images, previous, sheets) {
  const { cache = new Map(), finishes = new Map(), textures = new Map() } = previous ?? {}
  const recipes = []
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

    const params = { ...spec }
    if (spec.normalScale !== undefined)
      params.normalScale = new T.Vector2().setScalar(spec.normalScale)
    for (const k of ['heightMap', 'bump', 'variation']) delete params[k]
    for (const k of maps)
      if (params[k]) params[k] = texture(params[k], k === 'map' || k === 'emissiveMap')
    const key = JSON.stringify([
      o.mat,
      flat,
      Object.entries(params).map(([k, v]) => [k, v?.isTexture ? v.uuid : v]),
    ])
    if (nextFinishes.has(key)) return nextFinishes.get(key)
    let material = finishes.get(key)
    if (!material || maps.some((k) => params[k] && params[k] !== material[k])) {
      const styled = o.mat || o.map
      const defaults = styled
        ? {
            color: 0xffffff,
            roughness: 0.5,
            metalness: 0,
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
    const raw = { ...palette.get(o.mat) }
    if (o.map) raw.map = o.map
    const spec = o.mat || o.map ? resolveMaterial(raw) : {}
    const auto = !!(
      o.effects ||
      spec.heightMap ||
      spec.bump ||
      spec.variation ||
      ['auto', 'triplanar'].includes(o.uv?.[0])
    )
    const layerTexture = o.effects?.some(
      (e) => !e.uv && (e.mask?.mask || (e.layer && maps.some((k) => palette.get(e.layer)?.[k]))),
    )
    const mapped =
      !['auto', 'triplanar'].includes(o.uv?.[0]) &&
      (o.flow || layerTexture || maps.some((k) => spec[k]))
    const material = finish(o, spec)
    // Polygon transforms are independent of the evaluated cage and UVs.
    // Stage a fresh object so a rejected edit cannot change the live transform.
    const prev = cache.get(key)
    const projection = mapped ? (o.uv ?? [o.flow ? 'longitudinal' : 'box']) : null
    const signature = JSON.stringify([
      mesh ? o.sub : nodes.map(({ mat, map, uv, effects, ...field }) => field),
      projection,
    ])
    const reusable =
      prev?.signature === signature &&
      (!mesh || (prev.vertices === o.vertices && prev.faces === o.faces))
    const geometry = reusable ? prev.obj?.geometry : mesh ? polygon(o, mapped) : surface(nodes)
    const obj = geometry ? new T.Mesh(geometry, material) : null
    next.set(key, { signature, obj, vertices: o.vertices, faces: o.faces })
    if (!obj) return
    if (!mesh && mapped && !reusable) projectUV(geometry, o.uv)
    obj.name = mesh ? o.id : o.group
    if (mesh) {
      obj.position.copy(vec(o.p))
      obj.rotation.copy(rot(o.r))
      obj.scale.copy(vec(o.s))
    }
    obj.updateMatrix()
    recipes.push({
      o,
      spec: resolveMaterial({
        color: '#' + material.color.getHexString(),
        roughness: material.roughness,
        metalness: material.metalness,
        ...spec,
      }),
      matrix: obj.matrix.toArray(),
      auto,
    })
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
      animation = new Animation(sources, motion, commandError)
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
    context: { recipes, palette, images, sheets },
    surfaces: animation
      ? [...animation.rig.meshes.values()]
      : [...next.values()].map((v) => v.obj).filter(Boolean),
    cache: next,
    finishes: nextFinishes,
    textures: nextTextures,
    triangles,
    mount(parent, copy, mounted) {
      if (animation) {
        const a = copy ? new Animation(animation.rig.source, motion, commandError) : animation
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
      this.asset?.dispose()
      animation?.rig.dispose()
      disposeUnused(next, keep?.cache ?? new Map())
      disposeResources(nextFinishes, keep?.finishes ?? new Map())
      disposeResources(nextTextures, keep?.textures ?? new Map())
    },
  }
}

let release
export function importedModel() {
  return current?.external ? current : null
}
// A saved static leaf can change topology without changing its parent graph.
// Stage its meshes once, keep the other nodes, colliders and terrain in place.
// Complex graph/rig/LOD changes use the transactional assembly path below.
function swapLeaf(state, previous, triangles) {
  if (!graph?.batches || state.scenes.size !== previous.scenes.size) return
  const changes = [...state.scenes].filter(([key, def]) => previous.scenes.get(key) !== def)
  if (changes.length !== 1) return
  const [[name, def]] = changes
  const old = previous.scenes.get(name)
  const prior = current.byDef.get(old)
  if (
    !prior ||
    prior === current ||
    prior.animation ||
    prior.asset ||
    prior.external ||
    old.modules ||
    def.modules ||
    old.nodes.size ||
    def.nodes.size ||
    def.asset ||
    def.source ||
    def.motion.length ||
    [...(graph.land?.entry.scatter?.values() ?? [])].some((rule) => rule.source === name)
  )
    return
  const targets = current.sceneInstances.filter((entry) => entry.def === old)
  if (!targets.length || targets.some(({ parent }) => graph.dynamic.has(parent))) return
  const model = compileModel(def, state.images, null, state.sheets)
  if (model.context.recipes.some((p) => p.auto)) {
    model.dispose()
    return
  }
  graph.batches.dispose()
  for (const [i, entry] of targets.entries()) {
    for (const { obj } of entry.cache.values()) obj?.removeFromParent()
    entry.cache.clear()
    model.mount(entry.parent, i > 0, entry.cache)
    entry.items = def.items
    entry.def = def
  }
  current.byDef.delete(old)
  current.byDef.set(def, model)
  current.definitions = [...current.byDef.values()]
  current.sheets = state.sheets
  graph.batches = staticBatches(graph, current.sceneInstances)
  gameAssets.rebatch(graph.batches)
  prior.dispose()
  invalidate()
  return triangles + (model.triangles - prior.triangles) * targets.length
}
export function rebuild(state, previous, triangles) {
  if (previous) {
    const count = swapLeaf(state, previous, triangles)
    if (count !== undefined) return count
  }
  return buildScene(state, previous)
}

// Assemble a separate hierarchy for the asset browser. No editor resources,
// playback state, undo history or optimization jobs are touched.
export function previewScene(state) {
  return buildScene(state, undefined, true)
}
function buildScene(state, previous, preview = false) {
  const defs = new Set()
  function visit(def) {
    if (!def || defs.has(def)) return
    defs.add(def)
    for (const node of def.nodes.values()) {
      if (node.source) visit(state.scenes.get(node.source))
      for (const rule of node.scatter?.values() ?? []) visit(state.scenes.get(rule.source))
    }
  }
  if (state.active) visit(state.scenes.get(state.active))
  const external = [...defs].filter((def) => def.source)
  if (!external.length) return assemble(state, new Map(), previous, preview)
  return import('../assets/external.js').then(async ({ externalModel }) => {
    const ready = new Map()
    try {
      for (const def of external) ready.set(def, await externalModel(def.source))
    } catch (error) {
      for (const m of ready.values()) m.dispose()
      throw error
    }
    return assemble(state, ready, previous, preview)
  })
}
function assemble(state, ready, previousState, preview) {
  const models = new Map(ready),
    copies = [],
    mounts = []
  let next,
    triangles = 0
  const sources = new Map()
  const composed = isLevel(state)
  const instances = []
  // Definitions are immutable. Reuse unchanged static sources and baked LOD
  // buffers, cloning only the placement objects into the staged graph.
  const retained = new Set()
  const reusable =
    !preview &&
    composed &&
    current?.byDef &&
    current.sheets?.size === state.sheets.size &&
    [...state.sheets].every(([id, sheet]) => current.sheets.get(id) === sheet)
  function compiled(def) {
    if (!models.has(def)) {
      const previous = reusable && def !== main && current.byDef.get(def)
      if (previous && !previous.animation && !previous.external && previous !== current) {
        models.set(def, previous)
        retained.add(previous)
      } else
        models.set(
          def,
          compileModel(def, state.images, composed || preview ? null : current, state.sheets),
        )
    }
    return models.get(def)
  }
  function mount(def, parent, path) {
    const copy = ready.has(def) ? !!ready.get(def).instances.length : models.has(def)
    const model = compiled(def)
    triangles += model.triangles
    if (!parent) return
    const mounted = new Map()
    const a = model.mount(parent, copy || retained.has(model), mounted)
    if (retained.has(model)) for (const { obj } of mounted.values()) if (obj) obj.visible = true
    if (!preview && (def.asset || model.context.recipes.some((p) => p.auto)))
      mounts.push({
        model,
        meshes: [...mounted.values()].map((m) => m.obj).filter(Boolean),
        parent,
        path,
      })
    if (path)
      instances.push({
        def,
        parent,
        path,
        items: def.items,
        cache: mounted,
        animated: !!a || !!model.clips?.length || !!model.info?.rigged,
        imported: model.external ? model : null,
      })
    else model.mounted = mounted
    if (copy && a) copies.push(a)
    return a
  }
  function dispose(keep, shared = retained) {
    next?.batches?.dispose()
    next?.ground?.dispose()
    for (const a of copies) a.rig.dispose()
    for (const model of models.values()) {
      if (!shared.has(model)) model.dispose(keep)
      // Release the previous hierarchy only after a successful swap.
      else if (shared !== retained) for (const mesh of model.surfaces) mesh.removeFromParent()
    }
  }
  const main = state.active ? state.scenes.get(state.active) : state
  try {
    if (composed) {
      next = instantiate(state, mount)
      if (next.actor) bindings([...next.actor.animation.clips.keys()], next.config.animator)
      const bounds = next.body ? new T.Box3().setFromObject(next.body.object, true) : null
      if (next.land) {
        for (const rule of next.land.entry.scatter?.values() ?? []) {
          const def = state.scenes.get(rule.source)
          if ((!def?.items.length && !def?.source) || isLevel(def) || def.motion.length)
            throw Error('Scatter needs a static model scene: ' + rule.source)
          const source = compiled(def)
          if (
            source.external &&
            (source.info.rigged ||
              source.clips.length ||
              source.surfaces.some((o) => o.isInstancedMesh))
          )
            throw Error('Scatter requires an unrigged static model')
          if (!source.surfaces.length) throw Error('Empty scatter geometry')
          sources.set(rule.source, source)
        }
      }
      if (bounds?.isEmpty() && next.controls !== 'firstPerson')
        throw Error('Controller needs visible geometry under its motor')
    } else {
      mount(main)
      if (state.active) next = instantiate(state, () => null)
    }
    const assets = preview
      ? []
      : [...models].filter(([def, model]) => def.asset || model.context.recipes.some((p) => p.auto))
    if (assets.length || next?.land) return prepare(assets)
  } catch (error) {
    dispose(current)
    throw error
  }
  return publish([])
  async function prepare(assets) {
    const placements = []
    try {
      for (const [def, model] of assets)
        if (!retained.has(model))
          model.asset = await buildAsset(model.surfaces, def.asset ?? { lods: 1 }, model.context)
      if (next?.land) {
        const { landscape } = await import('../terrain/render.js')
        next.ground = await landscape(
          next,
          sources,
          state.images,
          state.sheets,
          reusable ? graph?.ground?.layer : null,
        )
        triangles += next.ground.triangles
      }
      for (const { model, meshes, parent, path } of mounts)
        placements.push(placement(model.asset, meshes, parent, path))
    } catch (error) {
      dispose(current)
      throw error
    }
    return publish(placements)
  }
  function publish(placements) {
    const model = models.get(main)
    if (preview) {
      const root = composed ? next.root : new T.Group()
      if (!composed) model.mount(root, false, new Map())
      return { root, dispose }
    }
    if (previousState && playback.playing) {
      dispose(current)
      throw Error('Update deferred until Play ends')
    }
    if (composed) next.batches = staticBatches(next, instances)
    playback.leave()
    world.clear()
    if (composed) world.add(next.root)
    else {
      model.mounted = new Map()
      model.mount(world, false, model.mounted)
      if (model.asset) placements.push(placement(model.asset, model.surfaces, world))
    }
    gameAssets.install(placements, next?.batches)
    model.byDef = models
    model.sheets = state.sheets
    model.definitions = [...models.values()]
    model.sceneInstances = instances
    release?.(model, retained)
    release = dispose
    graph = next
    current = model
    world.updateMatrixWorld(true)
    const motions = [...ready.values()]
      .flatMap((m) => m.instances.map((o) => o.motion))
      .filter(Boolean)
    playback.install(
      next?.actor?.animation ?? model.animation ?? (motions.length === 1 ? motions[0] : null),
      composed ? next : null,
    )
    invalidate()
    return triangles
  }
}
