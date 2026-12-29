import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { createHistory } from '../src/model/history.js'
import { editProject } from '../src/scene/project.js'
import { imagePaths } from '../src/surface/sheets.js'
import { snapshot } from '../src/scene/snapshot.js'
import { instantiate } from '../src/scene/runtime.js'
import { configure } from '../src/scene/nodes.js'
import { checkBatch, createHelp } from '../src/api/commands.js'
import { toolsFor } from '../src/api/webmcp.js'
import { encode } from 'fast-png'
import { sampleMap } from '../src/terrain/maps.js'
import { resolveAssets } from '../src/assets/resolve.js'
import { pack, unpack, importedRecipe } from '../src/assets/package.js'
import { generate, scatter, dominant, heightAt, nearest } from '../src/terrain/field.js'
import { worldSurface } from '../src/terrain/world.js'
import { patchIndex, mapSource } from '../src/terrain/render.js'
import { restoreAsset } from '../src/assets/library.js'

const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
const edit = (rows, state = createHistory(() => 0).state) =>
  editProject(
    state,
    checkBatch(rows),
    rows.map((_, i) => i),
  )
const flat = [
  ['scene', 'Level'],
  ['node', 'ground'],
  ['add', 'ground', 'terrain', { size: 32 }],
]
function mount(state) {
  const graph = instantiate(state, () => null)
  const { entry } = graph.land
  graph.ground = worldSurface(generate(entry.components.terrain, entry.stamp ?? new Map()), graph)
  return graph
}
test('WebMCP terrain walkthrough runs, queries batch and compact export preserves the field', async () => {
  const help = createHelp(guide)
  const { commands } = JSON.parse(help.read('terrain').split('```json')[1].split('```')[0])
  const state = edit(commands.slice(0, -1))
  const g = mount(state).ground
  assert.deepEqual(
    g
      .ground([
        [0, 0],
        [150, 0],
      ])
      .map((v) => v && [v[0], v[2]]),
    [[1, 'dirt'], null],
  )
  assert.deepEqual(mount(edit(snapshot(state))).ground.data, g.data)
  const query = toolsFor((msg) => msg, guide).find((t) => t.name === 'mm_query')
  const points = [[2, 3]],
    from = [0, 5, 0],
    to = [0, 0, 0]
  const queries = [
    { op: 'terrain', id: 'trail' },
    { op: 'ground', points },
    { op: 'ray', from, to },
    { op: 'route', from: points[0], to: [0, 0] },
    { op: 'assets', id: 'P' },
  ]
  assert.deepEqual(await query.execute({ op: 'batch', queries }), [
    ['terrain', 'trail'],
    ['ground', points],
    ['ray', from, to],
    ['route', [2, 3], [0, 0]],
    ['assets', 'P'],
  ])
})

test('keyed edits retain order and cannot mutate an older definition', () => {
  const state = edit([
    ...flat,
    ['stamp', 'ground', 'hill', { at: [4, 0], radius: 1, level: 8 }],
    [
      'stamp',
      'ground',
      'road',
      {
        path: [
          [-4, 0],
          [4, 0],
        ],
        width: 2,
        grade: true,
        material: 'sand',
      },
    ],
  ])
  const changed = edit(
    [
      [
        'stamp',
        'ground',
        'hill',
        {
          box: [
            [3, -1],
            [5, 1],
          ],
          raise: 4,
        },
      ],
    ],
    state,
  )
  const removed = edit([['stamp', 'ground', 'hill', null]], changed)
  assert.deepEqual(
    [state, changed, removed].map((s) => mount(s).ground.height(0, 0)),
    [4, 2, 0],
  )
  assert.equal(mount(state).ground.height(0.5, 0.2), 4.5)
  assert.equal(mount(state).ground.ground([[0, 0]])[0][2], 'sand')
  assert.equal(mount(state).ground.height(-16, -16), 0)
  assert.equal(mount(state).ground.height(16.1, 0), null)
  const smooth = edit([
    ...flat,
    ['stamp', 'ground', 'pit', { at: [0, 0], radius: 0.25, raise: -8 }],
    ['stamp', 'ground', 'soft', { at: [0, 0], radius: 3, smooth: 1 }],
  ])
  assert.equal(mount(smooth).ground.height(0, 0), -4)
})

test('surface rules, deterministic scatter, clear margins and source dependencies survive replay', () => {
  const state = edit([
    ['scene', 'Tree'],
    ['mesh', 'leaf', 'sphere'],
    ...flat,
    ['mat', 'snow', '#ffffff'],
    [
      'add',
      'ground',
      'terrain',
      {
        size: 32,
        surface: [
          ['grass', 4],
          ['snow', 2, { height: [1, 3] }],
        ],
      },
    ],
    ['stamp', 'ground', 'peak', { at: [0, 0], radius: 3, raise: 5, clear: 2 }],
    ['scatter', 'ground', 'line', { source: 'Tree', spacing: 2, material: 'grass' }],
  ])
  const result = mount(state).ground
  assert.equal(result.ground([[0, 0]])[0][2], 'snow')
  const spec = state.nodes.get('ground').scatter.get('line')
  const trees = scatter(result.data, 'line', spec)
  assert.ok(trees.length > 20 && trees.every(([x, y, z]) => Math.hypot(x, z) > 4 && y === 0))
  const rows = snapshot(state)
  assert.ok(rows.some((row) => row[0] === 'mat' && row[1] === 'snow'))
  assert.deepEqual(scatter(mount(edit(rows)).ground.data, 'line', spec), trees)
  assert.throws(() => edit([['unload', 'Tree']], state), /Used in Level/)
  assert.throws(
    () => edit([['stamp', 'ground', 'line', { at: [0, 0], radius: 2, clear: 1 }]], state),
    /unique keys/,
  )
  assert.throws(() => scatter(result.data, 'all', { spacing: 0.001 }), /spacing/)
})

test('translated terrain, snaps, triggers, ray hits and walk routes share world coordinates', () => {
  const project = edit([
    ...flat,
    ['scene', 'Play'],
    ['instance', 'Level', 'island', [30, 3, 5]],
    ['node', 'wall', null, [30, 0, 5]],
    ['add', 'wall', 'snap'],
    ['add', 'wall', 'collider', { box: [1, 4, 32], offset: [0, 2, 0] }],
    ['node', 'switch'],
    ['add', 'switch', 'trigger'],
    ['on', 'switch', 'enter', ['show', 'wall', false]],
  ])
  const runtime = mount(project)
  const { ground: g } = runtime
  assert.deepEqual(runtime.components('wall').p, [30, 3, 5])
  assert.deepEqual(g.ray([30, 10, 5], [30, -5, 5]), { id: 'wall', distance: 3, point: [30, 7, 5] })
  assert.equal(g.ray([10, 8, 5], [50, 8, 5]), null)
  assert.equal(g.route([25, 5], [35, 5]).reachable, false)
  assert.ok(Math.abs(g.spawn(45).x - 30) > 0.82)
  const m = g.motor(new Vector3(25, 3.9, 5), 1.8)
  m.tick(0.05, 4, 0, false)
  assert.ok(m.x > 2 && m.x < 2.5)
  runtime.update(new Vector3(), 'ground', 'air', true)
  runtime.update(new Vector3(), 'air', 'ground', false)
  assert.deepEqual(g.ray([30, 10, 5], [30, -5, 5]), {
    id: 'island/ground',
    distance: 7,
    point: [30, 3, 5],
  })
  assert.deepEqual(g.route([25, 5], [35, 5]), { reachable: true, gridDistance: 10 })
  m.tick(0.05, 1, 0, true)
  assert.equal(m.state, 'air')
  for (let i = 0; i < 30; i++) m.tick(0.05, 0, 0, false)
  assert.equal(m.state, 'ground')
  runtime.reset()
  assert.equal(g.route([25, 5], [35, 5]).reachable, false)
  assert.deepEqual(runtime.components('wall').p, [30, 3, 5])
})

test('LOD index fans retain every boundary edge, correct winding and full area', () => {
  for (const n of [16, 64])
    for (const step of [1, 2, 4, 8]) {
      const indices = patchIndex(n, step).array,
        edges = new Map()
      let area = 0
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.subarray(i, i + 3)
        const x = (v) => v % (n + 1),
          z = (v) => Math.floor(v / (n + 1))
        const double = (z(b) - z(a)) * (x(c) - x(a)) - (x(b) - x(a)) * (z(c) - z(a))
        assert.ok(double > 0)
        area += double
        for (const [u, v] of [
          [a, b],
          [b, c],
          [c, a],
        ]) {
          const key = Math.min(u, v) * 10000 + Math.max(u, v)
          edges.set(key, (edges.get(key) ?? 0) + 1)
        }
      }
      assert.equal(area, 2 * n * n)
      assert.equal([...edges.values()].filter((c) => c === 1).length, 4 * n)
      assert.ok([...edges.values()].every((c) => c <= 2))
    }
})

test('invalid grids, stamps, colliders and conflicting environments fail early', () => {
  for (const spec of [
    { cell: 0.1 },
    { size: 300 },
    { seed: 1.5 },
    { surface: [['a', 1, { slope: [1, 2] }]] },
    { layers: 4 },
  ])
    assert.throws(() => configure('terrain', spec))
  for (const spec of [
    { at: [0, 0], radius: 2, raise: 1, level: 2 },
    {
      box: [
        [1, 2],
        [0, 3],
      ],
      raise: 1,
    },
    { at: [1, 1], radius: 1, grade: true },
  ]) {
    assert.throws(() => edit([...flat, ['stamp', 'ground', 'oops', spec]]), /#4 stamp/)
  }
  assert.throws(() => configure('collider', { box: [2, -1, 2] }))
  assert.throws(
    () => mount(edit([...flat, ['node', 'other'], ['add', 'other', 'terrain']])),
    /One terrain/,
  )
  assert.throws(
    () => mount(edit([...flat, ['node', 'gym'], ['add', 'gym', 'gym']])),
    /terrain or gym/,
  )
  assert.throws(() => mount(edit([...flat, ['add', 'ground', 'snap']])), /snap terrain/)
})

test('library restore replaces atomically or imports a single scene without dependencies on the save', () => {
  const level = edit(flat)
  const saved = [
    ['scene', 'Tree'],
    ['mesh', 'crown', 'cone'],
  ]
  const restored = edit(restoreAsset(saved, level).slice(0, -1), level)
  assert.deepEqual([...restored.scenes.keys()], ['Tree'])
  const imported = edit(restoreAsset(saved, level, 'Pine'), level)
  assert.equal(imported.active, 'Level')
  assert.equal(imported.scenes.get('Pine').items[0].id, 'crown')
  assert.equal(level.scenes.has('Pine'), false)
  assert.throws(() => restoreAsset(saved, level, 'Level'), /unused/)
  assert.throws(() => restoreAsset([...saved, ['scene', 'Other']], level, 'Oak'), /single scene/)
  assert.throws(() => checkBatch([['save', 'test'], ['frame']]), /Run alone/)
  assert.throws(() => checkBatch([['open', 'test']], true), /mm_exec/)
})

test('terrain-only atlas references keep each channel across compact replay', () => {
  const state = edit([
    ['atlas', 'biome', { color: 'a.png', normal: 'n.png' }, 2, ['grass', 'earth']],
    ['scene', 'Park'],
    ['node', 'land'],
    ['add', 'land', 'terrain', { size: 32, surface: [['$biome.earth', 1]] }],
  ])
  for (const s of [state, edit(snapshot(state))]) {
    assert.deepEqual(
      imagePaths(s),
      new Set(['a.png', 'n.png', '$biome.earth', '$biome.earth.normal']),
    )
  }
})

function png(width, height, channels, values, depth = 8) {
  const data = depth === 16 ? Uint16Array.from(values) : Uint8Array.from(values)
  return (
    'data:image/png;base64,' +
    Buffer.from(encode({ width, height, channels, data, depth })).toString('base64')
  )
}
const heights = png(2, 2, 1, [0, 256, 257, 65535], 16)
const zones = png(2, 2, 3, [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
const map = (url, kind = 'heightmap') => sampleMap({ url }, 16, kind)
test('PNG elevation samples preserve low bits, orientation and world heights after stamps', async () => {
  const heightmap = await map(heights)
  const { terrain } = configure('terrain', { heightmap: heights, size: 16 })
  assert.equal(terrain.relief, 32)
  const field = generate(terrain, [], { heightmap })
  assert.deepEqual(field.heightmap, [2, 2, 16])
  for (const [x, z, sample] of [
    [-8, -8, 0],
    [8, -8, 256],
    [-8, 8, 257],
    [8, 8, 65535],
    [0, 0, (256 + 257 + 65535) / 4],
  ]) {
    assert.ok(Math.abs(heightAt(field, x, z) - (32 * sample) / 65535) < 1e-6)
  }
  const state = edit([
    ['scene', 'A'],
    ['node', 'floor', null, [1, 5, 3]],
    ['add', 'floor', 'terrain', terrain],
  ])
  const graph = instantiate(state, () => null)
  const f = generate(terrain, [['spawn', { at: [0, 0], level: 2, radius: 2 }]], { heightmap })
  const world = worldSurface(f, graph)
  assert.equal(world.ground([[1, 3]])[0][0], 7)
  assert.deepEqual(world.ray([1, 50, 3], [1, -10, 3]).point, [1, 7, 3])
  assert.equal(graph.components('floor').terrain.heightmap, 'embedded')
  assert.equal(state.nodes.get('floor').components.terrain.heightmap, heights)
  const gray = await map(png(2, 1, 1, [0, 255]))
  assert.equal(gray.samples[8], 0.5)
  assert.equal(generate({ ...terrain, relief: 0 }, [], { heightmap }).max, 0)
})
test('splat RGB mixes normalized surface weights, filters scatter and respects paint priority', async () => {
  const splatmap = await map(zones, 'splatmap')
  const { terrain } = configure('terrain', { size: 16, splatmap: zones })
  const field = generate(terrain, [], { splatmap })
  assert.deepEqual(field.splatmap, [2, 2, 8])
  for (const [x, z, mat] of [
    [-8, -8, 'grass'],
    [8, -8, 'rock'],
    [-8, 8, 'dirt'],
    [8, 8, 'sand'],
  ])
    assert.equal(dominant(field, x, z), mat)
  const center = 4 * nearest(field, 0, 0)
  assert.ok(field.weights.slice(center, center + 4).every((v) => Math.abs(v - 64) <= 1))
  const trees = scatter(field, 'trees', { spacing: 1, material: 'rock' })
  assert.ok(trees.length > 0 && trees.every(([x, , z]) => x > 0 && z < 0))
  const white = await map(png(1, 1, 3, [255, 255, 255]), 'splatmap')
  const painted = generate(terrain, [['camp', { at: [0, 0], radius: 1, material: 'grass' }]], {
    splatmap: white,
  })
  assert.deepEqual([...painted.weights.slice(0, 4)], [0, 85, 85, 85])
  assert.deepEqual([...painted.weights.slice(center, center + 4)], [255, 0, 0, 0])
  const custom = generate(
    {
      ...terrain,
      surface: [
        ['stone', 1],
        ['ice', 2],
      ],
    },
    [],
    { splatmap },
  )
  assert.equal(dominant(custom, 8, 8), 'stone')
  assert.equal(dominant(custom, 8, -8), 'ice')
})
test('the terrain map guide resolves @textures and both maps survive portable replay', async () => {
  const help = createHelp(guide)
  assert.match(help.read('start'), /terrain_maps heightmap splatmap/)
  const { commands } = JSON.parse(help.read('terrain_maps').split('```json')[1].split('```')[0])
  const rows = await resolveAssets(commands.slice(0, -1), {}, (id) => ({
    kind: 'texture',
    data: id === 'hills' ? heights : zones,
  }))
  const state = edit(rows)
  const recipe = await unpack(await pack(snapshot(state)))
  const reopened = edit(importedRecipe(recipe, 'hills').data)
  const params = reopened.nodes.get('land').components.terrain
  assert.deepEqual(params, state.nodes.get('land').components.terrain)
  assert.equal(params.heightmap, heights)
  assert.equal(params.splatmap, zones)
  assert.equal(params.relief, 80)
  assert.throws(
    () =>
      importedRecipe(
        [
          ...flat.slice(0, 2),
          ['add', 'ground', 'terrain', { heightmap: 'https://example.com/image.png' }],
        ],
        'bad',
      ),
    /Embed recipe bitmaps/,
  )
})
test('map crops use original 16-bit atlas pixels and survive snapshots', async () => {
  const state = edit([
    ['atlas', 'pair', heights, 2, ['left', 'right']],
    ...flat.slice(0, 2),
    ['add', 'ground', 'terrain', { heightmap: '$pair.right' }],
  ])
  const replay = edit(snapshot(state))
  const source = mapSource(
    '$pair.right',
    new Map([[heights, { naturalWidth: 2, naturalHeight: 2 }]]),
    replay.sheets,
  )
  const { samples, info } = await sampleMap(source, 16, 'heightmap')
  assert.deepEqual(info, [1, 2, 16])
  assert.ok(Math.abs(samples[0] - 256 / 65535) < 1e-8)
  assert.equal(samples.at(-1), 1)
})
test('rejected terrain maps have actionable diagnostics', async () => {
  for (const options of [
    { splatmap: 1 },
    { heightmap: ' ' },
    { heightmap: null },
    { splatmap: zones, surface: [['grass', 3]] },
  ])
    assert.throws(
      () => edit([...flat.slice(0, 2), ['add', 'ground', 'terrain', options]]),
      /#3 add.*help: terrain/,
    )
  await assert.rejects(map(heights, 'splatmap'), /RGB/)
  await assert.rejects(map('data:image/png;base64,AAAA'), /PNG/)
})
