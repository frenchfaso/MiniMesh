import 'fake-indexeddb/auto'
import { catalog } from '../src/scene/nodes.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { checkBatch } from '../src/api/commands.js'
import { useProject } from '../src/assets/projects.js'
import {
  savedBehavior,
  inspectBehavior,
  storeAssets,
  savedProject,
  readAsset,
  lookup,
} from '../src/assets/library.js'
import { attachLinks, updatedLinks, linkInfo } from '../src/assets/links.js'
import { resolveAssets } from '../src/assets/resolve.js'
import { importedRecipe } from '../src/assets/package.js'
import { staticBatches } from '../src/assets/instances.js'
import { createAssets, placement } from '../src/assets/runtime.js'
import { createHistory } from '../src/model/history.js'
import { snapshot } from '../src/scene/snapshot.js'
import { editProject } from '../src/scene/project.js'
import { instantiate } from '../src/scene/runtime.js'

const empty = () => createHistory(() => 0).state
async function edit(rows, state = empty()) {
  const links = new Map(state.links)
  const commands = await resolveAssets(
    checkBatch(structuredClone(rows)),
    state,
    undefined,
    [],
    links,
  )
  const next = editProject(
    state,
    checkBatch(commands),
    commands.map((_, i) => i),
  )
  return attachLinks(next, links)
}
const save = async (name, state, rev) =>
  (await storeAssets([savedProject(state, name)], false, false, rev))[0].rev
const reopen = async (name) => edit((await readAsset(name, empty())).slice(0, -1))
const box = [['mesh', 'part', 'box']]
const tall = [...box, ['scale', 'part', [1, 3, 1]]]
const place = [
  ['scene', 'World'],
  ['instance', '@Tree', 'pine', [1, 0, 0]],
]
const height = (s, node) => s.scenes.get(s.nodes.get(node).source).items[0].s[1]

test('a linked definition updates every placement, preserves overrides and freezes portable files', async () => {
  await useProject('Live')
  const rev = await save('Tree', await edit(box))
  await save('Twin', await edit(box))
  const scene = await edit([
    ...place,
    ['instance', '@Tree ', 'row'],
    ['instance', '@Twin', 'twin'],
    ['instance', '@Tree', 'fixed', null, null, { live: false }],
    ['override', 'pine', { p: [4, 0, 0], r: [0, 90, 0], s: 2, visible: false }],
  ])
  assert.equal(scene.links.size, 2)
  assert.equal(scene.nodes.get('pine').source, scene.nodes.get('row').source)
  assert.notEqual(scene.nodes.get('pine').source, scene.nodes.get('twin').source)
  await save('Level', scene)
  const archive = importedRecipe(snapshot(scene), 'Level')
  await save('Tree', await edit(tall), rev)
  assert.equal(height(scene, 'pine'), 1)
  for (const s of [await updatedLinks(scene), await reopen('Level')]) {
    assert.equal(height(s, 'pine'), 3)
    assert.equal(height(s, 'row'), 3)
    assert.equal(height(s, 'twin'), 1)
    assert.equal(height(s, 'fixed'), 1)
    const g = instantiate(s, () => null)
    g.reset()
    assert.equal(g.components('pine').visible, false)
    assert.deepEqual(g.components('pine').p, [4, 0, 0])
    assert.deepEqual(g.components('pine').override.s, [2, 2, 2])
    assert.equal(g.components('row').visible, true)
    assert.equal(await updatedLinks(s), undefined)
    assert.equal(height(await edit(s.recipe), 'pine'), 3)
  }
  const offline = await edit(archive.data)
  assert.equal(height(offline, 'pine'), 1)
  assert.equal(offline.links, undefined)
  const mixed = await edit([['instance', '@Tree', 'fresh']], offline)
  assert.equal(height(mixed, 'fresh'), 3)
  assert.equal(height(mixed, 'pine'), 1)
  await save('Tree', await edit(box), (await lookup('Tree')).rev)
  assert.equal(height(await updatedLinks(mixed), 'fresh'), 1)
  await useProject('Other')
  await save('Tree', await edit(tall))
  assert.equal(await updatedLinks(scene), undefined)
  assert.equal(linkInfo(scene).links[0][3], 'paused')
  await save('Snapshot', scene)
  assert.equal(height(await reopen('Snapshot'), 'pine'), 1)
})

test('nested links, scatter, cycle checks and last-user cleanup share one source', async () => {
  await useProject('Village')
  const rev = await save('Tree', await edit(box))
  await save('Garden', await edit(place))
  const world = await edit([
    ['scene', 'Game'],
    ['instance', '@Garden', 'park'],
    ['node', 'ground'],
    ['add', 'ground', 'terrain', { size: 32 }],
    ['scatter', 'ground', 'forest', { source: '@Tree', spacing: 6 }],
  ])
  const field = world.nodes.get('ground').scatter.get('forest')
  const nested = world.scenes.get(world.nodes.get('park').source)
  assert.equal(nested.nodes.get('pine').source, field.source)
  assert.equal(world.links.size, 2)
  await assert.rejects(save('Tree', world, rev), /cycle/)
  assert.equal((await lookup('Tree')).rev, rev)
  await save('Tree', await edit(tall), rev)
  const next = await updatedLinks(world)
  assert.equal(next.scenes.get(field.source).items[0].s[1], 3)
  assert.equal(next.scenes.get('Game'), world.scenes.get('Game'))
  const trimmed = await edit([['remove', 'park']], next)
  assert.equal(trimmed.links.size, 1)
  const none = await edit([['scatter', 'ground', 'forest', null]], trimmed)
  assert.equal(none.links.size, 0)
  assert.equal(none.scenes.size, 1)
  assert.equal((await edit(none.recipe)).scenes.size, 1)
  assert.equal(world.scenes.size, 3)
})

test('an external refresh preserves undo/redo and rolls back a failed rebuild', async () => {
  await useProject('Timeline')
  const rev = await save('Tree', await edit(box))
  let fail = false
  const h = createHistory((s) => {
    if (fail) throw Error('rejected')
    return s.items.length
  })
  h.commit(await edit(place))
  h.commit(await edit([['override', 'pine', { s: 2 }]], h.state))
  h.step('undo')
  await save('Tree', await edit(tall), rev)
  const next = await updatedLinks(h.state)
  fail = true
  assert.throws(() => h.refresh(next), /rejected/)
  assert.equal(height(h.state, 'pine'), 1)
  fail = false
  h.refresh(next)
  assert.deepEqual(h.counts(), { undo: 1, redo: 1 })
  h.step('redo')
  h.refresh(await updatedLinks(h.state))
  assert.equal(height(h.state, 'pine'), 3)
  assert.deepEqual(h.state.nodes.get('pine').override.s, [2, 2, 2])
  const reset = await edit([['override', 'pine', null]], h.state)
  assert.equal(reset.nodes.get('pine').override, undefined)
  for (const patch of [{ r: [1] }, { s: 0 }, { visible: 1 }, { other: true }])
    await assert.rejects(edit([['override', 'pine', patch]], reset))
  await assert.rejects(edit([['instance', '@Tree', 'test', null, null, { live: 'no' }]], reset))
})

test('GPU batches group compatible leaves by cell, preserve LOD and ignore signal targets and actors', () => {
  const geometry = new BoxGeometry(),
    coarse = new BoxGeometry(),
    material = new MeshStandardMaterial()
  const root = new Group(),
    dynamic = new Set(),
    instances = []
  function add(x, mat = material, animated = false) {
    const parent = new Group(),
      obj = new Mesh(geometry, mat)
    root.add(parent)
    parent.position.x = x
    parent.add(obj)
    instances.push({ animated, cache: new Map([['m', { obj }]]) })
    return obj
  }
  const a = add(1),
    b = add(2),
    far = add(100),
    actor = add(3, material, true),
    target = add(4),
    glass = add(5, new MeshStandardMaterial({ transparent: true }))
  dynamic.add(target.parent)
  const batch = staticBatches({ root, dynamic }, instances)
  assert.deepEqual(batch.stats(), { instancing: { surfaces: 2, batches: 1 } })
  assert.equal(a.visible, false)
  for (const m of [far, actor, target, glass]) assert.ok(m.visible)
  const asset = { levels: [[geometry], [coarse]], triangles: [12, 12] }
  const assets = createAssets()
  assets.install(
    [a, b].map((o) => placement(asset, [o], o.parent)),
    batch,
  )
  assets.preview(1)
  assets.draw(new PerspectiveCamera(), () => {
    const group = root.children.find((o) => o.isInstancedMesh)
    assert.equal(group.geometry, coarse)
    assert.equal(group.count, 2)
    assert.equal(new Vector3().fromArray(group.instanceMatrix.array, 12).x, 1)
  })
  assert.equal(a.geometry, geometry)
  batch.dispose()
  assert.equal(root.children.length, 6)
  assert.ok(a.visible && b.visible)
})
test('a pinned nested prefab takes the child revision at placement time', async () => {
  await useProject('Pinned')
  const rev = await save('Tree', await edit(box))
  await save('Garden', await edit(place))
  const pin = (id) => ['instance', '@Garden', id, null, null, { live: false }]
  const a = await edit([['scene', 'Game'], pin('before')])
  await save('Tree', await edit(tall), rev)
  const b = await edit([pin('after')], a)
  const size = (id) => height({ ...b, nodes: b.scenes.get(b.nodes.get(id).source).nodes }, 'pine')
  assert.equal(size('before'), 1)
  assert.equal(size('after'), 3)
  assert.equal(b.links, undefined)
})

test('a scene can publish a reusable controller without any geometry', async () => {
  await useProject('Controllers')
  const source = await edit([
    ['scene', 'Scout'],
    ['node', 'body'],
    ['add', 'body', 'firstPerson', { eyes: { fov: 80 } }],
  ])
  const rev = await save('Scout', source)
  const scene = await edit([
    ['scene', 'Valley'],
    ['instance', '@Scout', 'visitor'],
  ])
  const graph = instantiate(scene, () => null)
  assert.equal(graph.controls, 'firstPerson')
  assert.equal(graph.config.eyes.fov, 80)
  await save('Scout', await edit([['add', 'body', 'eyes', { fov: 85 }]], source), rev)
  const refreshed = instantiate(await updatedLinks(scene), () => null)
  assert.equal(refreshed.config.eyes.fov, 85)
  assert.equal(graph.config.eyes.fov, 80)
})

const saveBehavior = async (name, spec, rev) =>
  (await storeAssets([await savedBehavior(name, spec)], false, false, rev))[0].rev

test('linked behaviors refresh with local overrides, survive save and freeze for export', async () => {
  await useProject('Behavior-test')
  const spec = { base: 'firstPerson', motor: { jump: 4 }, eyes: { fov: 70 } }
  const rev = await saveBehavior('Scout', spec)
  const info = await inspectBehavior('@Scout')
  assert.equal(info.rev, rev)
  assert.equal(info.defaults.motor.jump, 4)
  assert.equal(info.defaults.eyes.fov, 70)
  const scene = await edit([
    ['scene', 'Level'],
    ['node', 'p'],
    ['add', 'p', '@Scout', { fov: 85, speed: 6 }],
  ])
  const config = (s) => instantiate(s, () => null).config
  const verify = (s, jump) => {
    const parts = config(s)
    assert.equal(parts.motor.jump, jump)
    assert.equal(parts.eyes.fov, 85)
    assert.equal(parts.animator.speed, 6)
  }
  verify(scene, 4)
  await save('Level', scene)
  const pinned = await edit([
    ['scene', 'Game'],
    ['instance', '@Level', 'p', null, null, { live: false }],
  ])
  const nest = await edit([
    ['scene', 'Game'],
    ['instance', '@Level', 'p'],
  ])
  assert.equal(nest.links.size, 2)
  assert.equal(pinned.links, undefined)
  const archived = importedRecipe(snapshot(scene), 'Offline')
  assert.ok(!JSON.stringify(scene.recipe).includes('@Scout'))
  assert.ok((await lookup('Level')).data.some((row) => row[2] === '@Scout'))
  const nextRev = await saveBehavior('Scout', { base: '@Scout', motor: { jump: 5 } }, rev)
  for (const s of [await updatedLinks(scene), await updatedLinks(nest), await reopen('Level')]) {
    verify(s, 5)
    assert.equal(await updatedLinks(s), undefined)
  }
  for (const s of [pinned, scene, await edit(archived.data), await edit(scene.recipe)]) verify(s, 4)
  await saveBehavior('Scout', { trigger: {} }, nextRev)
  await assert.rejects(updatedLinks(scene), /option/)
  verify(scene, 4)
  await useProject('Unrelated')
  assert.equal(await updatedLinks(scene), undefined)
  await save('Copy', scene)
  verify(await reopen('Copy'), 4)
})

test('custom signals stay local to each instance and refresh without duplicate handlers', async () => {
  await useProject('Behavior-signals')
  const make = (distance) => ({
    trigger: { radius: 2 },
    on: [
      ['enter', ['move', '$target', [0, distance, 0]]],
      ['exit', ['move', '$target', [0, -distance, 0]]],
    ],
  })
  const rev = await saveBehavior('Lift', make(2))
  const rows = [
    ['scene', 'Gate'],
    ['node', 'door'],
    ['node', 'zone'],
    ['add', 'zone', '@Lift', { target: 'door', radius: 1 }],
  ]
  const source = await edit(rows)
  await save('Gate', source)
  const world = await edit([
    ['scene', 'World'],
    ['instance', '@Gate', 'a'],
    ['instance', '@Gate', 'b', [10, 0, 0]],
  ])
  const changed = await saveBehavior('Lift', make(3), rev)
  const live = await updatedLinks(world)
  assert.ok(linkInfo(live).links.some(([, name, r]) => name === '@Lift' && r === changed))
  for (const s of [live, await edit(snapshot(live))]) {
    const graph = instantiate(s, () => null)
    graph.update(new Vector3(0, 0, 0))
    assert.deepEqual(graph.components('a/door').p, [0, 3, 0])
    assert.deepEqual(graph.components('b/door').p, [0, 0, 0])
    graph.update(new Vector3(1.5, 0, 0))
    assert.deepEqual(graph.components('a/door').p, [0, 0, 0])
    assert.equal(graph.components('a/zone').on.length, 2)
  }
  const removed = await edit([['remove', 'zone', '@Lift']], source)
  assert.equal(removed.links.size, 0)
  assert.deepEqual(removed.nodes.get('zone').signals, [])
  const detached = await edit([['add', 'zone', 'trigger', { radius: 3 }]], source)
  assert.equal(detached.links.size, 0)
  assert.equal(detached.nodes.get('zone').signals.length, 2)
  const gone = await edit([['remove', 'door']], source)
  assert.equal(gone.links.size, 0)
  assert.deepEqual(gone.nodes.get('zone').signals, [])
  await assert.rejects(edit([...rows.slice(0, -1), ['add', 'zone', '@Lift']]), /target/)
  await assert.rejects(
    edit([...rows.slice(0, -1), ['add', 'zone', '@Lift', { target: 'door', live: 2 }]]),
    /boolean/,
  )
})

test('behavior forks are independent, typed and replaceable', async () => {
  await useProject('Behavior-fork')
  const rev = await saveBehavior('Base', { base: 'thirdPerson', motor: { jump: 4, turn: 25 } })
  await saveBehavior('Fork', { base: '@Base', orbit: null, eyes: { fov: 66 }, motor: { jump: 6 } })
  await saveBehavior('Base', { base: 'car' }, rev)
  const graph = instantiate(
    await edit([
      ['scene', 'Level'],
      ['node', 'hero'],
      ['add', 'hero', '@Fork'],
    ]),
    () => null,
  )
  assert.equal(graph.controls, 'firstPerson')
  assert.equal(graph.config.motor.turn, 25)
  assert.equal(graph.config.motor.jump, 6)
  assert.equal(graph.config.eyes.fov, 66)
  for (const bad of [
    {},
    { base: 'missing' },
    { base: '@missing' },
    { script: {} },
    { motor: { jump: 0 } },
    { base: 'car', flight: {} },
    { trigger: {}, on: [['enter', ['eval', '$self', 1]]] },
  ])
    await assert.rejects(saveBehavior('Invalid', bad))
  const state = await edit([
    ['scene', 'World'],
    ['node', 'hero'],
    ['add', 'hero', '@Base', { live: false, speed: 30 }],
  ])
  assert.equal(state.links, undefined)
  assert.equal(state.nodes.get('hero').components.drive.speed, 30)
  const swap = await edit(
    [
      ['add', 'hero', '@Fork'],
      ['add', 'hero', 'fly', { speed: 10 }],
    ],
    state,
  )
  assert.equal(swap.links.size, 0)
  assert.deepEqual(Object.keys(swap.nodes.get('hero').components), ['input', 'flight', 'orbit'])
  assert.throws(
    () =>
      importedRecipe(
        [
          ['scene', 'World'],
          ['node', 'hero'],
          ['add', 'hero', '@Base'],
        ],
        'Archive',
      ),
    /Embed/,
  )
})

test('every built-in controller is a forkable behavior with the same base defaults', async () => {
  await useProject('Behavior-presets')
  for (const preset of catalog().controllers) {
    const { defaults, extend } = catalog(preset)
    await saveBehavior(preset, extend[2].behavior)
    assert.deepEqual((await inspectBehavior('@' + preset)).defaults, defaults)
    const s = await edit([
      ['scene', 'Game'],
      ['node', 'player'],
      ['add', 'player', '@' + preset, { speed: 7 }],
    ])
    const parts = s.nodes.get('player').components
    assert.deepEqual(Object.keys(parts), Object.keys(defaults))
    assert.equal((parts.animator ?? parts.drive ?? parts.flight).speed, 7)
  }
  await assert.rejects(
    edit([
      ['scene', 'Game'],
      ['node', 'player'],
      ['add', 'player', '@firstPerson', { step: 0.2 }],
    ]),
    /ambiguous/,
  )
})
test('new shared components cannot clobber local settings on refresh', async () => {
  await useProject('Behavior-conflict')
  const rev = await saveBehavior('Zone', { trigger: {} })
  const s = await edit([
    ['scene', 'Game'],
    ['node', 'zone'],
    ['add', 'zone', '@Zone'],
    ['add', 'zone', 'collider', { box: [2, 2, 2] }],
  ])
  await saveBehavior('Zone', { base: '@Zone', collider: { box: [1, 1, 1] } }, rev)
  await assert.rejects(updatedLinks(s), /conflicts with local collider/)
  assert.deepEqual(s.nodes.get('zone').components.collider.box, [2, 2, 2])
})

test('JS behaviors survive scene switches, live updates, pins, history and portable snapshots', async () => {
  await useProject('Script-prefabs')
  const js = 'export default ({object})=>({update(){object.rotation.x++}})'
  const rev = await saveBehavior('Spin', { js, params: { rate: 1 } })
  await saveBehavior('Fast', { base: '@Spin', params: { rate: 4 } })
  assert.equal((await inspectBehavior('@Fast')).js, true)
  assert.equal((await inspectBehavior('@Fast', true)).js, js)
  const scene = await edit([
    ['scene', 'Part'],
    ['add', '$scene', '@Spin'],
    ...box,
    ['scene', 'World'],
    ['instance', 'Part', 'a'],
    ['instance', 'Part', 'b'],
    ['add', 'a', '@Fast', { rate: 6 }],
    ['add', 'b', '@Spin', { live: false }],
    ['add', '$scene', '@Spin', { params: { rate: 2 } }],
  ])
  const graph = (s) => instantiate(s, () => null)
  const rates = (s) => Object.fromEntries(graph(s).scripts.map((r) => [r.path, r.params.rate]))
  const old = { $scene: 2, a: 6, 'a/$scene': 1, b: 1, 'b/$scene': 1 }
  assert.deepEqual(rates(scene), old)
  const without = await edit([['remove', '$scene', '@Spin']], scene)
  assert.equal(rates(without).$scene, undefined)
  assert.deepEqual(rates(scene), old)
  assert.deepEqual(graph(scene).tree('b').scripts, [
    ['b', '@Spin'],
    ['b/$scene', '@Spin'],
  ])
  await save('ScriptWorld', scene)
  const archive = importedRecipe(snapshot(scene), 'Offline')
  await saveBehavior('Spin', { base: '@Spin', params: { rate: 5 } }, rev)
  for (const s of [await updatedLinks(scene), await reopen('ScriptWorld')]) {
    assert.deepEqual(rates(s), { ...old, 'a/$scene': 5, 'b/$scene': 5 })
    assert.ok(graph(s).scripts.every((script) => script.scope === 'Script-prefabs'))
    assert.ok(!JSON.stringify(snapshot(s)).includes('Script-prefabs'))
    assert.equal(s.links.size, 2)
  }
  const offline = await edit(archive.data)
  assert.deepEqual(rates(offline), old)
  assert.deepEqual(rates(await edit(scene.recipe)), old)
  assert.equal(offline.links?.size ?? 0, 0)
})

test('custom controller logic composes with the engine and remains local after component edits', async () => {
  await useProject('Script-controller')
  const js = catalog('firstPerson', true).js
  await saveBehavior('Runner', { base: 'firstPerson', js, params: { multiplier: 1 } })
  const s = await edit([
    ['scene', 'Game'],
    ['node', 'p'],
    ['add', 'p', '@Runner', { multiplier: 2, fov: 80 }],
  ])
  const local = await edit([['add', 'p', 'eyes', { fov: 67 }]], s)
  assert.equal(local.links?.size ?? 0, 0)
  for (const draft of [local, await edit(snapshot(local))]) {
    const g = instantiate(draft, () => null)
    assert.equal(g.config.eyes.fov, 67)
    assert.equal(g.scripts[0].js, js)
    assert.equal(g.scripts[0].params.multiplier, 2)
  }
  await assert.rejects(edit([['add', '$scene', '@Runner']], s), /JS-only/)
  await assert.rejects(edit([['add', 'p', '@Runner', { typo: 2 }]], s))
  for (const spec of [
    { js: '' },
    { params: {} },
    { js, params: [] },
    { js: 'x'.repeat(65537) },
    { js, params: { x: 'a'.repeat(16384) } },
  ])
    await assert.rejects(savedBehavior('Bad', spec))
})
