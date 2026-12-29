import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Group } from 'three'
import { assetFilter } from '../src/assets/library.js'
import { geometryStats } from '../src/model/stats.js'
import { inspectMotion } from '../src/animation/inspect.js'
import { toolsFor } from '../src/api/webmcp.js'
import { createHistory } from '../src/model/history.js'
import { editProject } from '../src/scene/project.js'
import { instantiate } from '../src/scene/runtime.js'
import { checkBatch } from '../src/api/commands.js'
import { resolveAssets } from '../src/assets/resolve.js'
import { groupMaterials } from '../src/assets/import.js'
import { pack, unpack, importedRecipe } from '../src/assets/package.js'
import { externalModel, editable, localDependency } from '../src/assets/external.js'
import { snapshot } from '../src/scene/snapshot.js'

const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
const edit = (commands, state = createHistory(() => 0).state) =>
  editProject(
    state,
    checkBatch(commands),
    commands.map((_, i) => i),
  )
const url = (bytes) =>
  'data:application/octet-stream;base64,' + Buffer.from(bytes).toString('base64')
const obj = { name: 'rock.obj', data: url('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n') }
const model = {
  name: 'Pine',
  kind: 'model',
  hash: 'abc',
  scene: 'Pine',
  data: [
    ['scene', 'Pine'],
    ['mesh', 'pine', 'cone'],
  ],
}
test('one lookup per version, namespaced dependencies, portable native replay', async () => {
  const state = edit([
    ['scene', 'Pine'],
    ['mesh', 'old', 'box'],
    ['scene', 'Park'],
  ])
  let reads = 0
  const rows = await resolveAssets(
    [
      ['instance', '@Pine', 'a'],
      ['instance', '@Pine', 'b'],
      ['node', 'ground'],
      ['add', 'ground', 'terrain'],
      ['scatter', 'ground', 'trees', { source: '@Pine', spacing: 10 }],
    ],
    state,
    () => {
      reads++
      return model
    },
  )
  assert.equal(reads, 1)
  const result = edit(rows, state)
  assert.equal(result.active, 'Park')
  assert.equal(result.scenes.size, 3)
  assert.equal(result.scenes.get('Pine').items[0].id, 'old')
  assert.equal(result.nodes.get('ground').scatter.get('trees').source, result.nodes.get('a').source)
  assert.deepEqual(
    instantiate(edit(snapshot(result)), () => null).tree(),
    instantiate(result, () => null).tree(),
  )
  const repeat = await resolveAssets([['instance', '@Pine', 'c']], result, () => model)
  assert.equal(repeat.length, 1)
  assert.equal(state.scenes.size, 2)
  const nested = { kind: 'scene', scene: 'Park', hash: 'nested', data: result.recipe }
  const parent = edit(
    await resolveAssets(
      [
        ['scene', 'Main'],
        ['instance', '@park', 'level'],
      ],
      {},
      () => nested,
    ),
  )
  assert.equal(instantiate(parent, () => null).land.entry.path, 'level/ground')
})
test('library references are scoped to asset slots and cannot switch a project on failure', async () => {
  const rows = [
    ['mesh', 'body', 'box'],
    ['paint', 'body', '@oak'],
    ['map', 'body', '@decal'],
    ['retarget', '@bob', 'Wave', { a: 'body' }],
  ]
  const index = {
    oak: { kind: 'material', hash: 'abc', data: { roughness: 0.7 } },
    decal: { kind: 'texture', data: './a.png' },
    bob: {
      kind: 'animation',
      data: [
        ['clip', 'Bob', 1, 'loop'],
        [
          'keys',
          'a',
          'py',
          [
            [0, 0],
            [1, 1],
          ],
        ],
      ],
    },
  }
  const edits = await resolveAssets(rows, {}, (id) => index[id])
  const state = edit(edits)
  assert.equal(state.items[0].map, './a.png')
  assert.equal(state.palette.get(state.items[0].mat).roughness, 0.7)
  assert.deepEqual(
    state.motion.map((m) => m.tuple[1]),
    ['Wave', 'body'],
  )
  assert.deepEqual(resolveAssets([['paint', '@main', 'wood']], {}), [['paint', '@main', 'wood']])
  await assert.rejects(
    resolveAssets([['paint', 'body', '@decal']], state, (id) => index[id]),
    /Expected material/,
  )
})
test('automatic PBR grouping recognizes aligned channels and ignores orphan masks', () => {
  const rows = [
    'steel_Base_Color',
    'steel_normalGL',
    'steel_roughness',
    'steel_metallic',
    'orphan_ao',
  ].map((name, i) => ({ name, data: i + 1 }))
  const [m] = groupMaterials(rows)
  assert.equal(m.name, 'steel')
  assert.deepEqual(m.data, { map: 1, normalMap: 2, roughnessMap: 3, metalnessMap: 4 })
  assert.throws(() => groupMaterials([...rows, { name: 'steel_color' }]), /Duplicate/)
})
test('project archives round-trip embedded sources and reject actions or remote paths', async () => {
  const recipe = [['clear'], ['scene', 'Prop'], ['source', obj]]
  const file = await pack(recipe)
  const commands = await unpack(file)
  assert.deepEqual(commands, recipe)
  assert.deepEqual(importedRecipe(commands, 'Prop').data, recipe.slice(1))
  for (const op of [
    ['save', 'overwrite', true],
    ['undo'],
    ['files'],
    ['open', 'x'],
    ['import'],
    ['mat', 'foo', { map: 'https://example.com/oak' }],
  ])
    assert.throws(() => importedRecipe([op], 'unsafe'))
  assert.throws(
    () => localDependency('https://example.com/private.png', new Map()),
    /Missing local dependency/,
  )
  assert.equal(localDependency('textures/a.png', new Map([['a.png', url('a')]])), url('a'))
})
test('OBJ instancing shares geometry. Explicit static conversion yields an editable cage', async () => {
  const source = await externalModel(obj)
  const a = new Group(),
    b = new Group()
  source.mount(a, false)
  source.mount(b, true)
  assert.equal(source.info.triangles, 1)
  assert.equal(a.children[0].children[0].geometry, b.children[0].children[0].geometry)
  source.dispose()
  const state = edit(await editable(obj))
  assert.equal(state.items[0].faces.length, 1)
  assert.equal(edit([['move', 'part1', [1, 0, 0]]], state).items[0].p[0], 1)
})
test('agent tools expose transfer, typed search and portable export', async () => {
  let file
  const tools = toolsFor(
    (msg) => (Array.isArray(msg) && msg[0] === 'recipe' ? [['mesh', 'm', 'box']] : msg),
    guide,
    (_, data) => (file = data),
  )
  assert.ok(tools.some((t) => t.name === 'mm_help'))
  const { mm_view, mm_query, mm_exec, mm_export } = Object.fromEntries(
    tools.map((t) => [t.name, t]),
  )
  assert.deepEqual(await mm_view.execute({ commands: [['files']] }), ['files'])
  assert.deepEqual(await mm_query.execute({ op: 'assets', kind: 'texture', offset: 40 }), [
    'assets',
    undefined,
    'texture',
    40,
  ])
  assert.throws(() => mm_exec.execute({ commands: [['import'], ['clear']] }), /alone/)
  const result = await mm_export.execute({ format: 'slopstudio' })
  assert.equal(result.downloadRequested, 'SlopStudio.slopstudio')
  assert.deepEqual(await unpack(file), [['mesh', 'm', 'box']])
})
test('the gallery has search and previews only', () => {
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8')
    .split('<aside id="library"')[1]
    .split('</aside>')[0]
  assert.match(html, /type="search"/)
  assert.match(html, /role="separator"/)
  assert.match(html, /value="draft">Live drafts/)
  assert.match(html, /select aria-label="Asset type"/)
  assert.doesNotMatch(html, /Save|Import|<form|type="file"/)
})
test('animated GLB instances sample their own clip and survive an archive transfer', async () => {
  const bytes = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 2, 0])
  const header = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Marker', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bytes.byteLength }],
    bufferViews: [
      { buffer: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 8 },
      { buffer: 0, byteOffset: 44, byteLength: 24 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        type: 'VEC3',
        count: 3,
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5126, type: 'SCALAR', count: 2, min: [0], max: [1] },
      { bufferView: 2, componentType: 5126, type: 'VEC3', count: 2 },
    ],
    animations: [
      {
        name: 'Lift',
        channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
        samplers: [{ input: 1, output: 2 }],
      },
    ],
  }
  const json = JSON.stringify(header),
    text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const le = (...values) => Buffer.from(new Uint32Array(values).buffer)
  const file = Buffer.concat([
    le(0x46546c67, 2, 28 + text.length + bytes.byteLength, text.length, 0x4e4f534a),
    text,
    le(bytes.byteLength, 0x004e4942),
    Buffer.from(bytes.buffer),
  ])
  const recipe = [
    ['scene', 'A'],
    ['source', { name: 'lift.glb', data: url(file) }],
  ]
  const state = edit(await unpack(await pack(snapshot(edit(recipe)))))
  const m = await externalModel(state.source)
  try {
    const first = new Group(),
      second = new Group()
    const a = new Map(),
      b = new Map()
    m.mount(first, false, a)
    m.mount(second, true, b)
    const stats = geometryStats([], a, undefined, 1, [], false, m)
    assert.equal(stats.triangles, 1)
    assert.equal(stats.vertices, 3)
    assert.equal(stats.meshes, 1)
    assert.deepEqual(stats.bounds, [
      [0, 0, 0],
      [1, 1, 0],
    ])
    const placements = [a, b].map((cache, i) => ({ path: String(i), cache, imported: m }))
    const both = geometryStats([], new Map(), undefined, 2, placements)
    assert.equal(both.triangles, 2)
    assert.deepEqual(
      both.top.map((row) => row.path),
      ['0', '1'],
    )
    assert.throws(
      () => inspectMotion(m.animation, 'animation', { clip: 'missing' }),
      /Unknown imported clip/,
    )
    m.animation.sample('Lift', 0.5)
    assert.equal(first.getObjectByName('Marker').position.y, 1)
    assert.equal(geometryStats([], a, undefined, 1, [], false, m).bounds[0][1], 1)
    assert.equal(geometryStats([], new Map(), undefined, 1, [], true, m).bounds[0][1], 0)
    assert.equal(second.getObjectByName('Marker').position.y, 0)
    m.animation.reset()
    assert.equal(first.getObjectByName('Marker').position.y, 0)
    await assert.rejects(editable(state.source), /animated/)
    assert.throws(() => edit([['box', 'x']], state), /read-only/)
  } finally {
    m.dispose()
  }
})

test('lookup and edit errors identify the original tuple after expanding @assets', async () => {
  const state = edit([['scene', 'Level']])
  const batch = [
    ['instance', '@Pine', 'one'],
    ['move', 'missing', [1, 0, 0]],
  ]
  const indices = []
  const rows = await resolveAssets(batch, state, () => model, indices)
  assert.ok(rows.length > batch.length)
  assert.throws(() => editProject(state, rows, indices), /#2 move/)
  await assert.rejects(
    resolveAssets(
      [
        ['node', 'x'],
        ['instance', '@missing', 'one'],
      ],
      state,
      () => {
        throw Error('Missing asset')
      },
    ),
    /#2 instance.*Missing asset/,
  )
  await assert.rejects(
    resolveAssets([['paint', 'body', '@Pine']], state, () => model),
    /#1 paint.*Expected material/,
  )
})
test('the gallery matches plain names and agent references regardless of case', () => {
  const list = [
    { name: 'Fir', kind: 'model' },
    { name: 'fir_bark', kind: 'material' },
  ]
  assert.deepEqual(list.filter(assetFilter(' @FiR ', 'model')), [list[0]])
  assert.deepEqual(list.filter(assetFilter('fir')), list)
})

test('imported archives count parts in every model and nodes in the level like a library save', () => {
  const rows = [
    ['scene', 'Prop'],
    ['mesh', 'base', 'box'],
    ['mesh', 'cap', 'sphere'],
    ['scene', 'Level'],
    ['node', 'root'],
    ['instance', 'Prop', 'a'],
    ['instance', 'Prop', 'b'],
  ]
  const result = importedRecipe(rows, 'Garden')
  assert.equal(result.scene, 'Level')
  assert.equal(result.kind, 'scene')
  assert.equal(result.parts, 5)
})
