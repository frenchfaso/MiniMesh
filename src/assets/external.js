import { AnimationMixer, Box3, LoadingManager, Vector3, LoopOnce } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { check, xyz } from '../animation/schema.js'

function bytes(url) {
  check(typeof url === 'string' && /^data:[^,]*;base64,/.test(url), 'Expected embedded model bytes')
  const raw = atob(url.slice(url.indexOf(',') + 1))
  const data = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i)
  return data.buffer
}
export function localDependency(url, files) {
  if (
    /^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|webp|jpeg|bmp));base64,/i.test(
      url,
    ) ||
    url.startsWith('blob:')
  )
    return url
  const name = decodeURIComponent(url).split(/[\\/]/).at(-1)
  const value = files.get(name)
  check(value && /^data:[^,]*;base64,/.test(value), 'Missing local dependency ' + name)
  return value
}
export async function loadModel({ name, data, files = [] }) {
  const format = name.split('.').pop().toLowerCase()
  const resources = new Map(files),
    used = new Set()
  const manager = new LoadingManager()
  let error
  manager.setURLModifier((url) => {
    try {
      const path = localDependency(url, resources)
      if (path !== url) used.add(decodeURIComponent(url).split(/[\\/]/).at(-1))
      return path
    } catch (e) {
      error = e
      throw e
    }
  })
  manager.onError = () => {
    error ??= Error('Could not decode a model dependency')
  }
  let root, clips
  const binary = bytes(data)
  const text = (buffer) => new TextDecoder().decode(buffer)
  if (['glb', 'gltf'].includes(format)) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js')
    const gltf = await new GLTFLoader(manager)
      .setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(binary, '')
    root = gltf.scene
    clips = gltf.animations
  } else {
    const ready = new Promise((resolve) => (manager.onLoad = resolve))
    manager.itemStart('model')
    if (format === 'obj') {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js')
      const loader = new OBJLoader(manager),
        source = text(binary)
      const mtl = source.match(/^mtllib[ \t]+(.+)$/m)?.[1].trim()
      if (mtl) {
        const { MTLLoader } = await import('three/addons/loaders/MTLLoader.js')
        const material = new MTLLoader(manager).parse(text(bytes(manager.resolveURL(mtl))), '')
        loader.setMaterials(material)
      }
      root = loader.parse(source)
    } else if (format === 'fbx') {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')
      root = new FBXLoader(manager).parse(binary, '')
    } else throw Error('Expected GLB, glTF, OBJ or FBX')
    manager.itemEnd('model')
    await ready
    clips = root.animations
  }
  if (error) throw error
  check(root, 'No default scene')
  const surfaces = [],
    unique = new Set()
  let vertices = 0,
    triangles = 0,
    rigged = false
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (!o.isMesh) return
    const g = o.geometry
    check(g.attributes.position, 'Missing model positions')
    vertices += g.attributes.position.count * (o.count ?? 1)
    triangles += ((g.index?.count ?? g.attributes.position.count) / 3) * (o.count ?? 1)
    rigged ||= !!(o.isSkinnedMesh || o.morphTargetInfluences)
    surfaces.push(o)
  })
  check(
    surfaces.length && triangles >= 1 && triangles <= 5000000,
    'Expected 1 to 5,000,000 triangles',
  )
  for (const [i, c] of clips.entries()) {
    if (!c.name || unique.has(c.name)) c.name = 'Clip' + (i + 1)
    while (unique.has(c.name)) c.name += '_'
    unique.add(c.name)
  }
  const bounds = new Box3().setFromObject(root)
  const size = xyz(bounds.getSize(new Vector3()))
  check(size.every(Number.isFinite), 'Invalid model bounds')
  const info = { format, vertices, triangles, size, rigged, clips: [...unique] }
  const localMatrices = surfaces.map((o) => o.matrixWorld.clone())
  function dispose() {
    const resources = new Set()
    for (const o of surfaces) {
      resources.add(o.geometry)
      if (o.skeleton) resources.add(o.skeleton)
      if (o.isInstancedMesh) resources.add(o)
      for (const m of [o.material].flat()) {
        resources.add(m)
        for (const t of Object.values(m)) if (t?.isTexture) resources.add(t)
      }
    }
    for (const obj of resources) {
      obj.dispose()
      if (obj.isTexture) obj.image?.close?.()
    }
  }
  return { root, clips, info, used, surfaces, bounds, localMatrices, dispose }
}

// Imported scenes retain their hierarchy, skin and original clips. Copies share
// geometry and materials, but each skeleton and animation clock is independent.
function animation(root, source) {
  if (!source.length) return
  const mixer = new AnimationMixer(root),
    nodes = new Map(),
    meshes = new Map()
  root.traverse((o) => {
    nodes.set(o.name || o.uuid, o)
    if (o.isMesh) meshes.set(o.uuid, o)
  })
  const clips = new Map(
    source.map((c) => [
      c.name,
      {
        name: c.name,
        duration: c.duration,
        repeat: 'loop',
        action: mixer.clipAction(c).setLoop(LoopOnce, 1),
      },
    ]),
  )
  let pose
  function clip(id) {
    check(clips.has(id), 'Unknown imported clip ' + id)
    return clips.get(id)
  }
  function reset() {
    mixer.stopAllAction()
    pose = null
    root.updateMatrixWorld(true)
  }
  function sample(name, time) {
    const { action } = clip(name)
    if (pose?.name !== name) {
      reset()
      action.clampWhenFinished = true
      action.play()
    }
    action.time = time
    mixer.update(0)
    root.updateMatrixWorld(true)
    pose = { name, time }
  }
  return {
    external: true,
    clips,
    clip,
    reset,
    sample,
    capture: () => pose,
    restore: (p) => (p ? sample(p.name, p.time) : reset()),
    rig: { nodes, meshes, skins: new Map(), get: (id) => nodes.get(id), root },
    dispose() {
      reset()
      mixer.uncacheRoot(root)
    },
  }
}
export async function externalModel(bundle) {
  const loaded = await loadModel(bundle)
  const { root, clips, info, surfaces } = loaded
  const instances = []
  const model = {
    external: true,
    localMatrices: loaded.localMatrices,
    bounds: loaded.bounds,
    triangles: info.triangles,
    surfaces,
    info,
    instances,
    clips,
    root,
    cache: new Map(),
    textures: new Map(),
    finishes: new Map(),
    context: { recipes: [] },
    mount(parent, copy, mounted) {
      const scene = copy ? clone(root) : root
      parent.add(scene)
      if (mounted) mounted.set('source', { obj: scene })
      const motion = animation(scene, clips)
      instances.push({ scene, motion })
      if (!copy) model.animation = motion
    },
    dispose() {
      for (const { scene, motion } of instances) {
        motion?.dispose()
        if (scene !== root)
          scene.traverse((o) => {
            o.skeleton?.dispose()
            if (o.isInstancedMesh) o.dispose()
          })
      }
      loaded.dispose()
    },
  }
  return model
}

// Explicit conversion only. World transforms and per-corner UVs are baked into
// editable triangle cages. The original source stays untouched in the library.
export async function editable(bundle) {
  const loaded = await loadModel(bundle)
  try {
    check(
      !loaded.clips.length && !loaded.info.rigged,
      'Use instance for a rigged, morphed or animated model',
    )
    const rows = []
    for (const [i, obj] of loaded.surfaces.entries()) {
      check(
        !obj.isInstancedMesh && !Array.isArray(obj.material),
        'Editable import needs one material per mesh',
      )
      const { geometry: g, material: m, matrixWorld: matrix } = obj
      const { position, uv } = g.attributes,
        vertices = [],
        faces = [],
        flow = []
      const v = new Vector3()
      for (let j = 0; j < position.count; j++)
        vertices.push(v.fromBufferAttribute(position, j).applyMatrix4(matrix).toArray())
      const reflected = matrix.determinant() < 0
      for (let j = 0; j < (g.index?.count ?? position.count); j += 3) {
        const face = [j, j + 1, j + 2].map((k) => (g.index ? g.index.getX(k) : k))
        if (reflected) face.reverse()
        if (new Set(face).size < 3) continue
        faces.push(face)
        if (uv) flow.push(face.map((k) => [uv.getX(k), 1 - uv.getY(k)]))
      }
      const id = 'part' + (i + 1)
      const spec = {
        color: '#' + m.color.getHexString(),
        roughness: m.roughness ?? 0.5,
        metalness: m.metalness ?? 0,
      }
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
        const image = m[key]?.image
        if (!image) continue
        const c = document.createElement('canvas')
        c.width = image.width
        c.height = image.height
        const ctx = c.getContext('2d')
        if (m[key].flipY) {
          ctx.translate(0, c.height)
          ctx.scale(1, -1)
        }
        ctx.drawImage(image, 0, 0)
        spec[key] = c.toDataURL()
      }
      rows.push(
        ['mesh', id, { shape: 'frozen', vertices, faces, ...(uv && { flow }) }],
        ['mat', id, spec],
        ['paint', id, id],
      )
    }
    return rows
  } finally {
    loaded.dispose()
  }
}
