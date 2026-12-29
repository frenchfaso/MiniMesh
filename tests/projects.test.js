import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project, projects, useProject, transaction } from '../src/assets/projects.js'
import { assets, lookup, storeAssets } from '../src/assets/library.js'
import { importedRecipe, pack } from '../src/assets/package.js'
import { importSelection } from '../src/assets/import.js'
import { toolsFor } from '../src/api/webmcp.js'

const item = (name, data = name) => ({ name, data, kind: 'texture' })
const delta = (since, id = '') => assets({}, id, undefined, false, 0, since)

test('project selection isolates names, dependencies and the original library', async () => {
  await transaction('readwrite', (index, recipes) => {
    index.put({ name: 'Shared', kind: 'texture' }, 'Shared')
    recipes.put('legacy', 'Shared')
  })
  assert.equal((await assets({}, '@Shared')).rev, 0)
  assert.deepEqual(await useProject('  A  '), { project: 'A', rev: 0 })
  await assert.rejects(lookup('Shared'), /Unknown asset/)
  const data = 'data:image/png;base64,ZW1wdHk='
  await storeAssets([item('Shared', data), item('Other', data)])
  await storeAssets([item('Shared', 'replacement')], false, false, 1)
  assert.equal((await lookup('Other')).data, data)
  await useProject('B')
  await storeAssets([item('Shared', 'different')])
  assert.deepEqual(await projects(), { project: 'B', projects: ['A', 'B'] })
  for (const invalid of ['', ' ', 'a'.repeat(65), 2, {}, undefined])
    await assert.rejects(useProject(invalid), /project name/)
  assert.equal(project, 'B')
  assert.equal((await lookup('Shared')).data, 'different')
  assert.equal((await useProject('A')).rev, 3)
  assert.equal((await lookup('Shared')).data, 'replacement')
  assert.equal((await useProject(null)).rev, 0)
  assert.equal((await lookup('Shared')).data, 'legacy')
  await storeAssets([item('Shared', 'new')], true)
  assert.equal((await lookup('Shared')).data, 'new')
})

test('two writers cannot overwrite the same revision or partially commit an import', async () => {
  await useProject('Parallel')
  const [first] = await storeAssets([item('Rock')])
  const results = await Promise.allSettled(
    ['red', 'blue'].map((data) => storeAssets([item('Rock', data)], false, false, first.rev)),
  )
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.match(results.find((r) => r.status === 'rejected').reason.message, /Stale asset/)
  const current = await lookup('Rock')
  assert.equal(current.rev, 2)
  await assert.rejects(storeAssets([item('Rock')], true), /ifRev/)
  await assert.rejects(storeAssets([item('New')], false, false, 0), /Omit ifRev for the first save/)
  await assert.rejects(lookup('New'), /Unknown asset/)
  await assert.rejects(storeAssets([item('Lost'), item('Rock')], false, true), /Name in use/)
  await assert.rejects(lookup('Lost'), /Unknown asset/)
  const [same] = await storeAssets([item('Rock', current.data)], false, true)
  assert.equal(same.rev, 2)
  assert.deepEqual(await delta(2), { saved: [], rev: 2 })
})

test('asset deltas page by committed revision through imports and concurrent saves', async () => {
  await useProject('Pages')
  await storeAssets(
    Array.from({ length: 42 }, (_, i) => item('file' + i)),
    false,
    true,
  )
  const first = await delta(0)
  assert.equal(first.rev, 40)
  assert.equal(first.more, true)
  assert.equal(first.saved.length, 40)
  await Promise.all([storeAssets([item('newA')]), storeAssets([item('newB')])])
  const last = await delta(first.rev)
  assert.equal(last.rev, 44)
  assert.deepEqual(last.saved.map((r) => r[0]).sort(), ['file40', 'file41', 'newA', 'newB'])
  assert.deepEqual(await delta(40, 'file41'), { saved: [['file41', 'texture']], rev: 44 })
  await assert.rejects(delta(45), /ahead/)
  await assert.rejects(delta(-1), /since/)
})

test('WebMCP exposes project discovery without overloading projection or recipe playback', async () => {
  const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
  const [edit, query, , , help] = toolsFor((msg) => msg, guide)
  assert.equal(await query.execute({ op: 'projects' }), 'projects')
  assert.deepEqual(await query.execute({ op: 'assets', since: 0 }), [
    'assets',
    undefined,
    undefined,
    0,
    0,
  ])
  for (const fields of [
    { since: -1 },
    { since: 1.5 },
    { since: 0, id: '@x' },
    { since: 0, offset: 1 },
  ])
    await assert.rejects(query.execute({ op: 'assets', ...fields }), /since/)
  const commands = [['useProject', 'Island']]
  assert.deepEqual(edit.execute({ commands }), commands)
  assert.throws(() => edit.execute({ commands: [...commands, ['clear']] }), /alone/)
  assert.throws(() => importedRecipe(commands, 'unsafe'), /Only model/)
  assert.match(help.execute({ search: 'share a project between agents' }), /^useProject/)
  assert.match(help.execute({ topic: 'projects' }), /ifRev/)
  assert.match(help.execute({ commands: 'project' }), /textures/)
})

test('a draft label or opt-out belongs to the selected project in one tab', async () => {
  const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
  const [edit, , , , help] = toolsFor((msg) => msg, guide)
  const commands = [['useProject', 'Valley', 'Props']]
  assert.deepEqual(edit.execute({ commands }), commands)
  assert.match(help.execute({ commands: 'useProject' }), /draftLabelOrFalse/)
  assert.match(help.execute({ search: 'live drafts' }), /multi_agent/)
  assert.deepEqual(await useProject('Valley', ' Props '), {
    project: 'Valley',
    rev: 0,
    draftLabel: 'Props',
  })
  for (const invalid of ['', ' ', 'a'.repeat(41), 'a\nb', {}, true, null])
    await assert.rejects(useProject('Other', invalid), /draft label/)
  assert.equal(project, 'Valley')
  await useProject('Valley', false)
  assert.equal((await useProject('Valley')).draftLabel, false)
  assert.deepEqual(await useProject('Mountain'), { project: 'Mountain', rev: 0 })
  await useProject(null)
})

test('embedded bitmap storage preserves user-defined behavior parameters', async () => {
  await useProject('Bitmap params')
  const data = {
    js: 'export default () => ({})',
    params: {
      texture: 'data:image/png;base64,ZW1wdHk=',
      user: { __mm: 0 },
      nested: [{ __mm: 42, text: 'keep' }],
    },
  }
  await storeAssets([{ name: 'Material', kind: 'behavior', data }])
  assert.deepEqual((await lookup('Material')).data, data)
})

test('updating an asset scans the catalog only when it drops a shared file', async (t) => {
  await useProject('Shared files')
  const texture = 'data:image/png;base64,ZW1wdHk='
  const scans = t.mock.method(IDBObjectStore.prototype, 'getAll')
  const blobCount = () =>
    transaction('readonly', (_, recipes) => {
      const count = recipes.count(IDBKeyRange.bound(['blob'], ['blob', []]))
      return () => count.result
    })
  const [a, b] = await storeAssets([item('A', texture), item('B', texture)])
  const [edited] = await storeAssets([item('A', { texture, scale: 2 })], false, false, a.rev)
  assert.equal(scans.mock.callCount(), 0)
  assert.equal(await blobCount(), 1)
  await storeAssets([item('A', 'plain')], false, false, edited.rev)
  assert.equal((await lookup('B')).data, texture)
  assert.equal(await blobCount(), 1)
  await storeAssets([item('B', 'plain')], false, false, b.rev)
  assert.equal(await blobCount(), 0)
})

test('both generations of portable projects import into the same local library', async () => {
  await useProject('Archive compatibility')
  const commands = [['mesh', 'part', 'box']]
  const raw = new Blob([JSON.stringify({ minimesh: 1, commands })])
  const legacy = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob()
  const current = await pack(commands)
  const manifest = await new Response(
    current.stream().pipeThrough(new DecompressionStream('gzip')),
  ).json()
  assert.deepEqual(manifest, { slopstudio: 1, commands })
  const files = [new File([legacy], 'Old.minimesh'), new File([current], 'New.slopstudio')]
  const result = await importSelection(
    files.map((file) => ({ file })),
    false,
  )
  assert.deepEqual(result, [
    ['Old', 'model'],
    ['New', 'model'],
  ])
  assert.deepEqual((await lookup('Old')).data, (await lookup('New')).data)
})
