import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { useProject } from '../src/assets/projects.js'
import { catalog } from '../src/scene/nodes.js'
import {
  authorize,
  authored,
  inspectScripts,
  runtimePolicy,
  trustProject,
  hasTrust,
} from '../src/runtime/permissions.js'
import { behaviors, simulation } from '../src/runtime/simulation.js'
import { standard } from '../src/runtime/standard.js'
import { scriptTrust } from '../src/viewport/trust.js'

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

function browserStorage(t) {
  const values = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  t.after(() =>
    original
      ? Object.defineProperty(globalThis, 'localStorage', original)
      : delete globalThis.localStorage,
  )
  return storage
}

test('project trust covers new code, survives reload and stays separate from sandbox review', async (t) => {
  browserStorage(t)
  await useProject('Reviewed')
  const a = { scope: 'Reviewed', path: 'a', name: '@Spin', js: 'export default () => ({})' }
  const b = { ...a, js: a.js + ' // changed' }
  assert.equal(runtimePolicy().mode, 'native')
  const [row] = await inspectScripts([a], true)
  assert.equal(authorize([a], [row.key]).mode, 'sandbox')
  trustProject(true)
  const policy = authorize([a, a])
  assert.equal(policy.mode, 'trusted')
  assert.equal(policy.allowed.size, 1)
  const fresh = await import('../src/runtime/permissions.js?reload')
  assert.equal(fresh.authorize([a, b]).mode, 'trusted')
  assert.ok((await fresh.inspectScripts([a, b])).every((s) => s.allowed && s.trusted))
  await useProject('Other')
  assert.equal(hasTrust(), false)
  assert.throws(() => authorize([a]), /Review/)
  trustProject(true)
  assert.equal(runtimePolicy([a]).mode, 'sandbox')
  assert.equal(runtimePolicy([{ ...a, scope: 'Other' }]).mode, 'trusted')
  await useProject('Reviewed')
  assert.equal(authorize([b]).mode, 'trusted')
  fresh.trustProject(false)
  assert.equal(authorize([a]).mode, 'sandbox')
  assert.throws(() => authorize([b]), /Review/)
  for (const { allowed } of [policy, runtimePolicy()]) {
    await assert.rejects(
      behaviors(null, null, null, { scripts: [a, b] }, allowed),
      /scripts changed/,
    )
  }
})

test('the default library grant is tab-local and named projects fail closed without storage', async (t) => {
  const storage = browserStorage(t)
  await useProject(null)
  trustProject(true)
  assert.equal(hasTrust(), true)
  assert.equal((await import('../src/runtime/permissions.js?other')).hasTrust(), false)
  trustProject(false)
  await useProject('No storage')
  storage.getItem = storage.setItem = () => {
    throw Error('Storage disabled')
  }
  assert.equal(hasTrust(), false)
  assert.throws(() => trustProject(true), /disabled/)
})

test('the review dialog rejects stale projects and synthetic clicks and can revoke trust', async (t) => {
  browserStorage(t)
  await useProject('Dialog')
  const button = { setAttribute() {} }
  const grant = {},
    revoke = {}
  const list = { append() {}, replaceChildren() {} }
  const dialog = {
    querySelector: (id) =>
      ({
        '#grant': grant,
        '#revoke': revoke,
        div: list,
        strong: {},
        '#scope': {},
        '#trust-error': {},
      })[id],
    showModal() {
      this.open = true
    },
    close() {
      this.open = false
      this.onclose()
    },
  }
  const previous = globalThis.document
  globalThis.document = {
    querySelector: (id) => (id === '#review' ? dialog : button),
    createElement: () => ({ append() {} }),
  }
  t.after(() => {
    if (previous) globalThis.document = previous
    else delete globalThis.document
  })
  const scripts = [{ scope: 'Dialog', name: '@Spin', js: 'first' }]
  const panel = scriptTrust(() => ({ scripts }))
  panel.refresh()
  button.onclick()
  grant.onclick({ isTrusted: false })
  assert.equal(runtimePolicy(scripts).mode, 'sandbox')
  await useProject('Another')
  grant.onclick({ isTrusted: true })
  assert.equal(hasTrust(), false)
  await useProject('Dialog')
  panel.refresh()
  assert.equal(dialog.open, false)
  button.onclick()
  grant.onclick({ isTrusted: true })
  assert.equal(runtimePolicy(scripts).mode, 'trusted')
  button.onclick()
  assert.equal(grant.hidden, true)
  assert.equal(revoke.hidden, false)
  revoke.onclick({ isTrusted: true })
  assert.equal(runtimePolicy(scripts).mode, 'sandbox')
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
