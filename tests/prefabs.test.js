import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { checkBatch } from '../src/api/commands.js'
import { useProject } from '../src/assets/projects.js'
import { storeAssets, savedProject, readAsset, lookup } from '../src/assets/library.js'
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
