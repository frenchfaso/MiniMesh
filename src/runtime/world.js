import * as T from 'three/webgpu'
import { Animation } from '../animation/animation.js'
import { instantiate } from '../scene/runtime.js'
import { createAssets, placement } from '../assets/runtime.js'
import { staticBatches } from '../assets/instances.js'
import { makeLayer, mountLandscape } from '../terrain/landscape.js'

function geometry(data) {
  const g = new T.BufferGeometry()
  const attr = (a) =>
    Object.assign(new T.BufferAttribute(a.array, a.itemSize, a.normalized), { name: a.name })
  for (const [key, a] of Object.entries(data.attributes)) g.setAttribute(key, attr(a))
  if (data.index) g.setIndex(attr(data.index))
  for (const [key, list] of Object.entries(data.morph)) g.morphAttributes[key] = list.map(attr)
  g.morphTargetsRelative = data.relative
  g.groups = data.groups
  g.drawRange = data.drawRange
  return g
}

// No editor imports, cache lookups or asset fetches. A world owns its live
// objects and clocks. Each source geometry and texture is decoded just once.
export function gameWorld(packet) {
  if (packet.version !== 1) throw Error('Unsupported runtime package')
  const { active, defs, meta, images, land, view } = packet
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(view.fov, 1, view.near, view.far)
  camera.position.fromArray(view.position)
  camera.quaternion.fromArray(view.rotation)
  const target = new T.Vector3().fromArray(view.target)
  const loader = new T.ObjectLoader(),
    sources = {},
    geometries = {}
  const decoded = new Map()
  for (const [id, image] of images) {
    let data = image
    if (!image.data) {
      if (!decoded.has(image)) {
        const c = new OffscreenCanvas(image.width, image.height)
        c.getContext('2d').drawImage(image, 0, 0)
        decoded.set(image, c)
        image.close()
      }
      data = decoded.get(image)
      images.set(id, data)
    }
    sources[id] = new T.TextureSource(data)
  }
  for (const [id, row] of Object.entries(meta.geometries)) geometries[id] = geometry(row)
  const textures = loader.parseTextures(Object.values(meta.textures), sources)
  const materials = loader.parseMaterials(Object.values(meta.materials), textures)
  const clips = loader.parseAnimations(Object.values(meta.animations))
  const placements = [],
    instances = [],
    mixers = [],
    imports = new Map()
  function mount(def, parent, path) {
    const cache = new Map(),
      surfaces = []
    let animation
    if (def.external) {
      const root = loader.parseObject(def.external, geometries, materials, textures, clips)
      // Share clip data and skeleton definitions. Each copy binds its own
      // bones, without rebuilding every other imported rig in the level.
      if (!imports.has(def)) {
        const ids = new Set()
        root.traverse((o) => {
          if (o.isSkinnedMesh && o.skeleton) ids.add(o.skeleton)
        })
        const first = def.clips[0]
        imports.set(def, {
          skeletons: Array.from(ids, (id) => meta.skeletons[id]),
          clip: first && (clips[first.uuid] ?? T.AnimationClip.parse(first)),
        })
      }
      const { skeletons, clip } = imports.get(def)
      if (skeletons.length) loader.bindSkeletons(root, loader.parseSkeletons(skeletons, root))
      loader.bindLightTargets(root)
      parent.add(root)
      cache.set('source', { obj: root })
      root.traverse((o) => {
        if (o.isMesh) surfaces.push(o)
      })
      if (clip) {
        const mixer = new T.AnimationMixer(root)
        mixer.clipAction(clip).play()
        mixers.push(mixer)
      }
    } else {
      const source = new Map()
      for (const [id, name, matrix, g, m] of def.parts) {
        const obj = new T.Mesh(geometries[g], materials[m])
        obj.name = name
        obj.applyMatrix4(new T.Matrix4().fromArray(matrix))
        source.set(id, obj)
      }
      if (def.motion?.length) {
        animation = new Animation(source, def.motion)
        parent.add(animation.rig.root)
      }
      for (const [id, obj] of animation?.rig.meshes ?? source) {
        if (!animation) parent.add(obj)
        cache.set(id, { obj })
        surfaces.push(obj)
      }
    }
    const asset = def.asset && {
      levels: def.asset.levels.map((level) => level.map((id) => geometries[id])),
      triangles: def.asset.triangles,
    }
    if (path)
      instances.push({
        cache,
        imported: !!def.external,
        animated: !!animation || !!def.clips?.length,
      })
    if (asset) placements.push(placement(asset, surfaces, parent, path))
    return { animation, surfaces, asset }
  }
  const assets = createAssets()
  let graph, animation, world
  if (packet.composed) {
    graph = instantiate(
      { active, scenes: defs },
      (def, parent, path) => mount(def, parent, path).animation,
    )
    world = graph.root
    animation = graph.actor?.animation ?? graph.actors.find((a) => a.object === world)?.animation
    if (land) {
      const scatter = new Map()
      for (const rule of graph.land.entry.scatter?.values() ?? []) {
        if (scatter.has(rule.source)) continue
        const root = new T.Group(),
          source = mount(defs.get(rule.source), root)
        root.updateMatrixWorld(true)
        source.localMatrices = source.surfaces.map((o) => o.matrixWorld.clone())
        scatter.set(rule.source, source)
      }
      graph.ground = mountLandscape(
        graph,
        scatter,
        makeLayer(graph, land.field, land.layers, images, true),
      )
      scene.background = new T.Color(0xb7d4ee)
      scene.fog = new T.FogExp2(scene.background, 0.0035)
    }
    // A hook can move any sibling through scene or assets, even without
    // an attachment on that sibling. Leave those objects independently drawable.
    if (!graph.scripts.length) graph.batches = staticBatches(graph, instances)
  } else {
    world = new T.Group()
    animation = mount(defs.get(active), world).animation
  }
  scene.add(world)
  for (const light of view.lights) scene.add(loader.parse({ object: light }))
  scene.environment = textures[view.environment] ?? null
  scene.environmentIntensity = view.intensity
  scene.environmentRotation.y = view.yaw
  assets.install(placements, graph?.batches)
  return { scene, world, graph, animation, camera, target, assets, mixers }
}
