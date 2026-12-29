import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { useProject } from '../src/assets/projects.js'
import { staticBatches } from '../src/assets/instances.js'
import { catalog } from '../src/scene/nodes.js'
import { authorize, authored, inspectScripts } from '../src/runtime/permissions.js'
import { simulation } from '../src/runtime/simulation.js'
import { playBridge } from '../src/runtime/bridge.js'
import { standard } from '../src/runtime/standard.js'

test('review is scoped to exact source and project, and partial approvals do not stick', async () => {
  await useProject('Check-logic')
  const a = { path: 'a', name: '@Test', js: 'export default ()=>({})' }
  const b = { ...a, path: 'b', js: a.js + ' // changed' }
  const [row] = await inspectScripts([a, { ...a, path: 'c' }])
  assert.deepEqual(row.paths, ['a', 'c'])
  assert.equal(row.js, undefined)
  assert.throws(() => authorize([a], [row.key]), /Review/)
  const selected = await inspectScripts([a, b], true, row.key)
  assert.deepEqual(
    selected.map((item) => item.js),
    [a.js],
  )
  await assert.rejects(inspectScripts([b], true, row.key), /Unknown script key/)
  const [other] = await inspectScripts([b])
  assert.throws(() => authorize([b], [other.key]), /stale/)
  assert.throws(() => authorize([a, b], [row.key]), /Review/)
  assert.throws(() => authorize([a]), /Review/)
  authorize([a], [row.key])
  authorize([a])
  assert.throws(() => authorize([b], [row.key]), /stale/)
  authored(b.js)
  authorize([a, b])
  await useProject('Other-logic')
  assert.throws(() => authorize([a, b]), /Review/)
  assert.throws(() => authorize([a], [row.key]), /stale/)
})

test('presets expose self-contained policies with the same input and output as native Play', async () => {
  for (const [name, policy] of Object.entries(standard)) {
    assert.equal(catalog(name).js, undefined)
    const { js } = catalog(name, true)
    const mod = await import('data:text/javascript,' + encodeURIComponent(js))
    const input = {
      move: [0.4, -0.7],
      orbit: [0, 0],
      triggers: [0, 1],
      pressed: new Set(['next', 'fast']),
    }
    const run = (factory) => {
      const controls = {}
      factory({ camera: new THREE.PerspectiveCamera(), input, controls }).update(0.1)
      return controls
    }
    const result = run(mod.default)
    assert.ok(Object.keys(result).length > 0)
    assert.deepEqual(result, run(policy))
  }
})

test('each attachment gets private state, shared events, fixed steps and reverse cleanup', () => {
  const objects = [
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    new THREE.Group(),
    new THREE.Group(),
  ]
  const order = []
  const factory = ({ THREE, object, time, assets, params, input, controls }) => {
    assert.equal(assets.get('left'), objects[2])
    let elapsed = 0
    return {
      start() {
        object.addEventListener('land', () => order.push('land'))
      },
      fixedUpdate(dt) {
        elapsed += dt
      },
      update() {
        assert.ok(input.keys.has('KeyA'))
        object.position.copy(new THREE.Vector3(elapsed * params.speed, time.elapsed, 0))
        controls.speed = 2
      },
      dispose() {
        order.push(params.speed)
      },
    }
  }
  const game = simulation(
    THREE,
    objects,
    new Map([['left', objects[2]]]),
    [2, 3].map((index) => ({ index, factory, params: { speed: index } })),
  )
  assert.deepEqual(game.tick(0.04, { keys: new Set(['KeyA']) }, [[2, 'land']]), { speed: 2 })
  assert.deepEqual(objects[2].position.toArray(), [2 / 30, 0.04, 0])
  assert.deepEqual(objects[3].position.toArray(), [0.1, 0.04, 0])
  game.dispose()
  game.dispose()
  assert.deepEqual(order, ['land', 3, 2])
})

test('startup and frame errors identify the module and hook', () => {
  let disposed = 0
  const load = (hooks) =>
    simulation(THREE, [], new Map(), [
      {
        name: '@Fault on a',
        factory: () => ({
          ...hooks,
          dispose() {
            disposed++
          },
        }),
      },
    ])
  assert.throws(
    () =>
      load({
        start() {
          throw Error('failure')
        },
      }),
    /@Fault on a start: failure/,
  )
  assert.equal(disposed, 1)
  const game = load({ async update() {} })
  assert.throws(() => game.tick(0.01, {}, []), /@Fault on a update: Hooks must be synchronous/)
  game.dispose()
  assert.equal(disposed, 2)
})

const packet = (patch) => ({ updates: [], add: [], remove: [], controls: {}, ...patch })
test('Play mirrors transforms, generated meshes and signals, validates output and reclaims resources', () => {
  const root = new THREE.Group(),
    object = new THREE.Group(),
    camera = new THREE.PerspectiveCamera(42)
  root.add(object)
  const bridge = playBridge(
    { root, nodes: new Map([['a', { object }]]), scripts: [{ object, path: 'a' }] },
    camera,
  )
  assert.equal(bridge.entries[0].index, 2)
  object.dispatchEvent({ type: 'jump' })
  assert.deepEqual(bridge.events, [[2, 'jump']])
  object.position.x = 5
  const [[id, pose]] = bridge.changes()
  assert.equal(id, 2)
  pose[0] = 7
  const geometry = { position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), color: 0xabcdef }
  bridge.receive(packet({ updates: [[2, pose]], add: [[3, 2, geometry]] }))
  assert.equal(object.position.x, 7)
  const mesh = object.children[0]
  assert.equal(mesh.material.color.getHex(), 0xabcdef)
  let disposed = 0
  for (const obj of [mesh.material, mesh.geometry])
    obj.addEventListener('dispose', () => disposed++)
  assert.deepEqual(bridge.changes(), [])
  for (const change of [
    { updates: [[2, [NaN, ...pose.slice(1)]]] },
    { updates: [[1, [...pose, 199, 1]]] },
    { add: [[4, 2, { ...geometry, index: new Uint16Array([0, 1, 42]) }]] },
    { add: [[4, 2, { source: 42 }]] },
    { controls: { steer: Infinity } },
    { controls: { unknown: 1 } },
  ])
    assert.throws(() => bridge.receive(packet(change)))
  bridge.dispose()
  assert.equal(disposed, 2)
  assert.equal(object.position.x, 0)
  assert.equal(object.children.length, 0)
  object.dispatchEvent({ type: 'jump' })
  assert.equal(bridge.events.length, 1)
})

test('only moving branches leave static batches during scripted Play', () => {
  const root = new THREE.Group(),
    graph = { root, nodes: new Map(), scripts: [], dynamic: new Set() }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
  const instances = ['a', 'b', 'c'].map((name) => {
    const object = new THREE.Group(),
      obj = mesh.clone()
    graph.nodes.set(name, { object })
    root.add(object)
    object.add(obj)
    return { cache: new Map([[name, { obj }]]) }
  })
  const batches = (graph.batches = staticBatches(graph, instances))
  const bridge = playBridge(graph, new THREE.PerspectiveCamera())
  const t = bridge.records[2][3].slice()
  t[0] = 4
  bridge.receive(packet({ updates: [[2, t]] }))
  assert.equal(batches.stats().instancing.surfaces, 2)
  assert.equal(graph.nodes.get('a').object.children[0].visible, true)
  assert.deepEqual(bridge.changes(), [])
  bridge.dispose()
  assert.equal(batches.stats().instancing.surfaces, 3)
  assert.equal(graph.nodes.get('a').object.position.x, 0)
  batches.dispose()
})
