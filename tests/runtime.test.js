import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { compileGame } from '../src/viewport/compile.js'
import { gameWorld } from '../src/runtime/world.js'
import { simulation } from '../src/runtime/simulation.js'
import { createPlayer } from '../src/runtime/player.js'
import { createHistory } from '../src/model/history.js'
import { editProject } from '../src/scene/project.js'
import { checkBatch } from '../src/api/commands.js'
import { generate, heightAt } from '../src/terrain/field.js'

const edit = (rows) =>
  editProject(
    createHistory(() => 0).state,
    checkBatch(rows),
    rows.map((_, i) => i),
  )
const view = {
  position: [0, 0, 5],
  rotation: [0, 0, 0, 1],
  target: [0, 0, 0],
  fov: 42,
  near: 0.01,
  far: 1000,
  lights: [new T.DirectionalLight().toJSON().object],
  intensity: 1,
  yaw: 0,
}
function model() {
  const map = new T.DataTexture(new Uint8Array([128, 200, 127, 255]), 1, 1)
  const obj = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ map, roughness: 0.7 }))
  obj.name = 'body'
  return { cache: new Map([['m:body', { obj }]]) }
}
async function level(source, script = false) {
  const state = edit([
    ['scene', 'Car'],
    ['mesh', 'body', 'box'],
    ['scene', 'Level'],
    ['instance', 'Car', 'a'],
    ['instance', 'Car', 'b', [2, 0, 0]],
  ])
  if (script)
    state.scenes.get('Level').modules = {
      behaviors: [{ name: '@Test', js: 'export default () => ({})' }],
    }
  const current = { cache: new Map(), byDef: new Map([[state.scenes.get('Car'), source]]) }
  const packet = await compileGame(state, current, null, view)
  return structuredClone(packet)
}

function installGlobals(t, globals) {
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
  }
}

test('Play shares resources across instances and keeps live editor buffers intact', async () => {
  const source = model()
  const packet = await level(source)
  assert.equal(packet.defs.size, 2)
  assert.equal(Object.keys(packet.meta.geometries).length, 1)
  assert.equal(packet.images.size, 1)
  const { scene, graph, assets } = gameWorld(packet)
  assert.ok(scene.children.find((o) => o.isDirectionalLight).target.matrixWorld.isMatrix4)
  const [a, b] = ['a', 'b'].map((id) => graph.nodes.get(id).object.children[0])
  assert.equal(a.geometry, b.geometry)
  assert.equal(a.material, b.material)
  assert.equal(a.material.map.image.data[0], 128)
  assert.equal(a.material.roughness, 0.7)
  assert.deepEqual(assets.stats().instancing, { surfaces: 2, batches: 1 })
  a.geometry.attributes.position.setX(0, 7)
  assert.notEqual(source.cache.get('m:body').obj.geometry.attributes.position.getX(0), 7)
  assert.throws(() => gameWorld({ version: 99 }), /Unsupported/)
})

test('scripts work directly on visible Three objects including sibling meshes and buffers', async () => {
  const { scene, graph, camera } = gameWorld(await level(model(), true))
  const object = graph.nodes.get('b').object
  const mesh = object.children[0]
  assert.equal(mesh.visible, true)
  const game = simulation(T, scene, camera, new Map([['b', object]]), [
    {
      name: '@Test',
      object: graph.root,
      factory: ({ THREE, assets, scene }) => ({
        update() {
          const sibling = assets.get('b')
          sibling.position.y = 3
          const child = sibling.children[0]
          child.material = new THREE.MeshPhysicalMaterial({ clearcoat: 1 })
          child.geometry.attributes.position.setX(1, 42)
          scene.add(new THREE.PointLight())
        },
      }),
    },
  ])
  game.tick(0.01, {})
  assert.equal(mesh.material.clearcoat, 1)
  assert.equal(mesh.geometry.attributes.position.getX(1), 42)
  assert.equal(scene.children.at(-1).isPointLight, true)
  assert.deepEqual(graph.components('b').p, [2, 3, 0])
  game.dispose()
})

test('assets send reduced static levels instead of the modeling surface', async () => {
  const source = model()
  source.asset = {
    levels: [[new T.PlaneGeometry()], [new T.TetrahedronGeometry()]],
    triangles: [2, 4],
    materials: [new T.MeshStandardMaterial({ color: 0xab0012 })],
  }
  const packet = await level(source)
  assert.equal(Object.keys(packet.meta.geometries).length, 2)
  assert.equal(packet.images.size, 0)
  const { assets, camera, graph } = gameWorld(packet)
  const mesh = graph.nodes.get('a').object.children[0]
  assert.equal(mesh.material.color.getHex(), 0xab0012)
  assets.preview(1)
  assets.draw(camera, () => assert.equal(mesh.geometry.attributes.position.count, 12))
  assert.equal(mesh.geometry.index.count, 6)
})

test('compiled character drives the standalone player without the editor', async () => {
  const state = edit([
    ['mesh', 'body', 'box'],
    ['clip', 'Idle', 1],
  ])
  const packet = structuredClone(await compileGame(state, model(), null, view))
  const game = gameWorld(packet)
  const player = createPlayer({
    ...game,
    graph: () => null,
    animation: () => game.animation,
    label: {},
  })
  player.start({ gym: false })
  player.tick(0.05, null, new Set(), [0, 0], 0)
  assert.equal(player.info().clip, 'Idle')
  player.exit()
})

test('terrain runtime uses the compiled field for rendering, spawn and ground queries', async () => {
  const state = edit([
    ['scene', 'Field'],
    ['node', 'land'],
    ['add', 'land', 'terrain', { size: 32 }],
  ])
  const field = generate(state.nodes.get('land').components.terrain, new Map())
  const layers = field.surface.map(() => ({
    meters: 4,
    spec: { color: '#c6d5aa', roughness: 1, metalness: 0 },
  }))
  const graph = { ground: { layer: { field, layers } } }
  const packet = await compileGame(state, { cache: new Map() }, graph, view)
  const game = gameWorld(structuredClone(packet))
  const ground = game.graph.ground
  assert.equal(ground.height(1, 3), heightAt(field, 1, 3))
  const player = createPlayer({
    ...game,
    graph: () => game.graph,
    animation: () => null,
    label: {},
  })
  player.start({})
  assert.equal(player.info().controls, 'firstPerson')
  player.exit()
  ground.dispose()
})

test('imported GLTF scenes retain their hierarchy, skin and animation per instance', async (t) => {
  const root = new T.Group(),
    bone = new T.Bone()
  bone.name = 'shoulder'
  const mesh = new T.SkinnedMesh(new T.BufferGeometry(), new T.MeshStandardMaterial())
  mesh.geometry.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0], 3))
  mesh.geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0], 4))
  mesh.geometry.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0], 4))
  mesh.add(bone)
  mesh.bind(new T.Skeleton([bone]))
  root.add(mesh)
  const clips = [
    new T.AnimationClip('Idle', 1, [
      new T.NumberKeyframeTrack('shoulder.position[x]', [0, 1], [0, 2]),
    ]),
  ]
  const packet = await level({ external: true, root, clips })
  // Another imported model in the same game has its own bones. Loading
  // a Car must not bind or allocate that other model's skeleton.
  const other = new T.Skeleton([new T.Bone()])
  packet.meta.skeletons[other.uuid] = other.toJSON()
  const parse = t.mock.method(T.AnimationClip, 'parse')
  const parseSkeletons = t.mock.method(T.ObjectLoader.prototype, 'parseSkeletons')
  const { mixers, graph } = gameWorld(packet)
  assert.equal(parse.mock.callCount(), 1)
  assert.deepEqual(
    parseSkeletons.mock.calls.filter((c) => c.arguments[0]).map((c) => c.arguments[0].length),
    [1, 1],
  )
  const [a, b] = ['a', 'b'].map((id) => graph.nodes.get(id).object.children[0].children[0])
  assert.notEqual(a.skeleton.bones[0], b.skeleton.bones[0])

  mixers[0].update(0.5)
  assert.equal(a.skeleton.bones[0].position.x, 1)
  assert.equal(b.skeleton.bones[0].position.x, 0)
})

test('the shipping package preserves binary data, maps, script params and unbounded draw ranges', async () => {
  const { encodeGame, decodeGame } = await import('../src/runtime/package.js')
  const packet = await level(model(), true)
  const params = { nested: ['map', ['undefined'], null], flag: false }
  packet.defs.get('Level').modules.behaviors[0].params = params
  const loaded = await decodeGame(await encodeGame(packet))
  const { graph } = gameWorld(loaded)
  assert.deepEqual(graph.scripts[0].params, params)
  const mesh = graph.nodes.get('a').object.children[0]
  assert.equal(mesh.geometry.drawRange.count, Infinity)
  assert.ok(mesh.geometry.attributes.position.array instanceof Float32Array)
  assert.equal(mesh.material.map.image.data[0], 128)
})

test('editor forwards one query tuple during startup and bounds the frame queue', async (t) => {
  const { runtimeSession } = await import('../src/viewport/session.js')
  const { authored } = await import('../src/runtime/permissions.js')
  const js = 'export default () => ({})'
  authored(js)
  const frames = []
  let port, control
  const screen = { transferFromImageBitmap() {} }
  const frame = {
    postMessage(msg, origin, ports) {
      ;[control, port] = ports
      control.onmessage = () => {
        port.close()
        control.close()
      }
      port.onmessage = ({ data }) => {
        if (data.packet) return port.postMessage({ ready: true, info: { time: 0 }, title: 'Play' })
        if (data.query) return port.postMessage({ id: data.id, result: data.query })
        if (data.stop) return port.postMessage({ done: true })
        frames.push(data)
      }
      port.postMessage({ boot: true })
    },
  }
  const dom = {
    body: { append: (el) => el.onload() },
    createElement: () => ({
      contentWindow: frame,
      setAttribute() {},
      getContext: () => screen,
      remove() {},
      clientHeight: 100,
      clientWidth: 100,
    }),
    querySelector: () => ({ after() {} }),
  }
  installGlobals(t, {
    document: dom,
    location: { search: '' },
    devicePixelRatio: 1,
    OffscreenCanvas: class {},
  })
  t.mock.method(globalThis, 'fetch', async () => new Response('runtime'))
  const session = runtimeSession({
    graph: () => ({ scripts: [{ js, scope: null }] }),
    animation: () => null,
    label: {},
    fail: assert.fail,
    capture: () => ({ images: new Map() }),
  })
  session.start({})
  assert.equal(session.info().mode, 'sandbox')
  t.after(() => session.exit())
  const query = ['components', 'fan']
  assert.deepEqual(await session.query(query), query)
  for (let i = 0; i < 5; i++) session.tick(0.016, null, new Set(['KeyW']), [0, 0], 0)
  assert.deepEqual(await session.query(['ground', [[0, 0]]]), ['ground', [[0, 0]]])
  assert.equal(frames.length, 1)
  assert.equal(session.info().mode, 'sandbox')
  assert.deepEqual(Object.keys(frames[0]).sort(), ['drag', 'dt', 'keys', 'pad', 'size', 'zoom'])
  session.exit()
})

test('native and trusted Play use direct workers, pin source at startup and terminate on exit', async (t) => {
  const { runtimeSession } = await import('../src/viewport/session.js')
  const { trustProject } = await import('../src/runtime/permissions.js')
  const script = { js: 'export default () => ({})', scope: null }
  const graph = { ground: {}, scripts: [] }
  let packet, terminated
  class Worker {
    constructor(url) {
      assert.equal(url, './slopstudio-runtime.js')
    }
    postMessage(_, [port]) {
      this.port = port
      port.onmessage = ({ data }) => {
        if (data.packet) {
          packet = data
          port.postMessage({ ready: true, info: { backend: 'WebGPU' } })
        }
        if (data.query) port.postMessage({ id: data.id, result: 'ok' })
        if (data.stop) port.postMessage({ done: true })
      }
      port.postMessage({ boot: true })
    }
    terminate() {
      this.port.close()
      terminated.resolve()
    }
  }
  const document = {
    createElement(tag) {
      assert.equal(tag, 'canvas')
      return {
        getContext: () => ({ transferFromImageBitmap() {} }),
        remove() {},
        clientWidth: 80,
        clientHeight: 40,
      }
    },
    querySelector: () => ({ after() {} }),
  }
  const globals = {
    document,
    Worker,
    devicePixelRatio: 1,
    OffscreenCanvas: class {},
    location: { search: '' },
  }
  installGlobals(t, globals)
  t.mock.method(globalThis, 'fetch', assert.fail)
  const session = runtimeSession({
    graph: () => graph,
    animation: () => null,
    label: {},
    fail: assert.fail,
    capture: () => ({ images: new Map() }),
  })
  t.after(() => {
    session.exit()
    trustProject(false)
  })
  for (const mode of ['native', 'trusted']) {
    terminated = Promise.withResolvers()
    session.start({})
    assert.equal(session.info().mode, mode)
    graph.scripts = [{ js: 'changed during startup' }]
    assert.equal(await session.query(['components', 'root']), 'ok')
    assert.deepEqual(session.info(), { backend: 'WebGPU', mode })
    assert.deepEqual([...packet.allowed], mode === 'native' ? [] : [script.js])
    session.exit()
    await terminated.promise
    graph.scripts = [script]
    trustProject(true)
  }
})

test('four terrain layers share packed ORM maps in both Play and game.bin', async () => {
  const { encodeGame, decodeGame } = await import('../src/runtime/package.js')
  const state = edit([
    ['scene', 'Island'],
    ['node', 'land'],
    ['add', 'land', 'terrain', { size: 32 }],
  ])
  const field = generate(state.nodes.get('land').components.terrain, new Map())
  state.images = new Map()
  const layers = field.surface.map((_, i) => {
    const spec = { color: '#ffffff', roughness: 1, metalness: 1, emissiveMap: 'unused' }
    for (const [channel, kind] of Object.entries({
      map: 'rgb',
      normalMap: 'normal',
      roughnessMap: 'orm',
      metalnessMap: 'orm',
      aoMap: 'orm',
    })) {
      spec[channel] = kind + i
      state.images.set(kind + i, {
        width: 1,
        height: 1,
        data: new Uint8Array([128, 128, 255, 255]),
      })
    }
    return { meters: 4, spec }
  })
  const graph = { ground: { layer: { field, layers } } }
  const packet = await compileGame(state, { cache: new Map() }, graph, view)
  assert.equal(packet.images.size, 12)
  for (const copy of [structuredClone(packet), await decodeGame(await encodeGame(packet))]) {
    const { spec } = copy.land.layers[0]
    assert.equal(spec.roughnessMap, spec.aoMap)
    assert.equal(spec.metalnessMap, spec.aoMap)
    assert.equal(spec.emissiveMap, undefined)
    const game = gameWorld(copy)
    assert.equal(game.graph.ground.height(0, 0), heightAt(field, 0, 0))
    game.graph.ground.dispose()
  }
})

test('failed worker startup releases each captured bitmap once and rejects queued queries', async (t) => {
  const { launchGame } = await import('../src/runtime/host.js')
  class ImageBitmap {
    closes = 0
    close() {
      this.closes++
    }
  }
  installGlobals(t, {
    ImageBitmap,
    OffscreenCanvas: class {},
    Worker: class {
      constructor() {
        throw Error('Cannot create worker')
      }
    },
  })
  const image = new ImageBitmap()
  const failed = Promise.withResolvers()
  const run = launchGame(
    { getContext: () => ({ transferFromImageBitmap() {} }) },
    () => ({
      images: new Map([
        ['a', image],
        ['b', image],
      ]),
    }),
    { mode: 'native', onError: failed.resolve },
  )
  const rejected = assert.rejects(run.query(['components', 'root']), /Play stopped/)
  assert.equal(await failed.promise, 'Cannot create worker')
  await rejected
  run.stop()
  assert.equal(image.closes, 1)
})

test('interrupted game export releases pending bitmaps without double closing shared images', async (t) => {
  const { encodeGame } = await import('../src/runtime/package.js')
  installGlobals(t, {
    OffscreenCanvas: class {
      getContext() {
        return { drawImage() {} }
      }
      async convertToBlob() {
        throw Error('PNG failed')
      }
    },
  })
  const closed = []
  const a = { close: () => closed.push('a') }
  const b = { close: () => closed.push('b') }
  await assert.rejects(
    encodeGame({
      images: new Map([
        ['first', a],
        ['second', a],
        ['last', b],
      ]),
    }),
    /PNG failed/,
  )
  assert.deepEqual(closed, ['a', 'b'])
})
