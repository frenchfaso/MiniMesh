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

test('imported GLTF scenes retain their hierarchy, skin and animation per instance', async () => {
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
  const { mixers, graph } = gameWorld(await level({ external: true, root, clips }))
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
  for (const [name, value] of Object.entries({
    document: dom,
    location: { search: '' },
    devicePixelRatio: 1,
    OffscreenCanvas: class {},
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() =>
      before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name],
    )
  }
  t.mock.method(globalThis, 'fetch', async () => new Response('runtime'))
  const session = runtimeSession({
    graph: () => ({ scripts: [{}] }),
    animation: () => null,
    label: {},
    fail: assert.fail,
    capture: () => ({ images: new Map() }),
  })
  session.start({})
  t.after(() => session.exit())
  const query = ['components', 'fan']
  assert.deepEqual(await session.query(query), query)
  for (let i = 0; i < 5; i++) session.tick(0.016, null, new Set(['KeyW']), [0, 0], 0)
  assert.deepEqual(await session.query(['ground', [[0, 0]]]), ['ground', [[0, 0]]])
  assert.equal(frames.length, 1)
  assert.deepEqual(Object.keys(frames[0]).sort(), ['drag', 'dt', 'keys', 'pad', 'size', 'zoom'])
  session.exit()
})
