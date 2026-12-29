import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { useProject } from '../src/assets/projects.js'
import { catalog } from '../src/scene/nodes.js'
import { authorize, authored, inspectScripts } from '../src/runtime/permissions.js'
import { simulation } from '../src/runtime/simulation.js'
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
    objects[0],
    objects[1],
    new Map([['left', objects[2]]]),
    [2, 3].map((index) => ({ object: objects[index], factory, params: { speed: index } })),
  )
  objects[2].dispatchEvent({ type: 'land' })
  assert.deepEqual(game.tick(0.04, { keys: new Set(['KeyA']) }), { speed: 2 })
  assert.deepEqual(objects[2].position.toArray(), [2 / 30, 0.04, 0])
  assert.deepEqual(objects[3].position.toArray(), [0.1, 0.04, 0])
  game.dispose()
  game.dispose()
  assert.deepEqual(order, ['land', 3, 2])
})

test('startup and frame errors identify the module and hook', () => {
  let disposed = 0
  const load = (hooks) =>
    simulation(THREE, null, null, new Map(), [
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
