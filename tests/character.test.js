import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, inspect } from '../src/model/model.js'
import { subdivide, edges } from '../src/model/topology.js'
import { checkBatch } from '../src/api/commands.js'
import { createHistory } from '../src/model/history.js'
import { editProject } from '../src/scene/project.js'
import { describeMaterials } from '../src/model/materials.js'
import { snapshot } from '../src/scene/snapshot.js'
import { toolsFor } from '../src/api/webmcp.js'
import { progress } from '../src/api/jobs.js'
import { readFileSync } from 'node:fs'

const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
const edit = (commands) =>
  editProject(
    createHistory(() => 0).state,
    checkBatch(commands),
    commands.map((_, i) => i),
  )
const tail = [
  'loft',
  'tail',
  [
    [0, 0, 0, 0.7, 0.5],
    [0, 0, -1, 0.4],
    [0, 1, -3, 0.1],
  ],
  { sides: 8, sub: 2 },
]
function closed(o) {
  const list = edges(o)
  assert.equal(o.vertices.length - list.length + o.faces.length, 2)
  for (const {
    ends: [a, b],
    faces,
  } of list) {
    assert.equal(faces.length, 2)
    const f = o.faces[faces[1]]
    assert.equal(f[(f.indexOf(b) + 1) % f.length], a)
  }
}
test('loft wraps at one seam, follows arc length and stays welded after subdivision', () => {
  const o = edit([tail]).items[0]
  assert.equal(o.vertices.length, 24)
  assert.equal(o.faces.length, 18)
  assert.equal(o.flow[2][2][1], 1 / (1 + Math.sqrt(5)))
  assert.deepEqual(o.flow[9][1], [1, 0])
  assert(!('flow' in inspect([o], 'tail')))
  assert.deepEqual(describeMaterials([o], new Map(), o.id).uv, ['longitudinal'])
  closed(o)
  const next = subdivide(subdivide(o))
  assert.equal(next.flow.length, next.faces.length)
  assert(next.flow.every((row) => row.length === 4))
  closed(next)
})
test('loft mapping can be restored and tiled after a projection override', () => {
  const commands = [tail, ['uv', 'tail', 'xy'], ['uv', 'tail', 'longitudinal', [1, 3]]]
  const state = edit(commands)
  assert.deepEqual(state.items[0].uv, ['longitudinal', [1, 3], [0, 0], 0])
  assert.deepEqual(edit(snapshot(state)).items, state.items)
  assert.throws(
    () =>
      edit([
        ['mesh', 'm', 'box'],
        ['uv', 'm', 'longitudinal'],
      ]),
    /loft rings/,
  )
  const [shaped] = edit([...commands, ['bev', 'tail', 0.01]]).items
  assert(!shaped.uv && !shaped.flow)
})
test('branch shares one border, rejects holes and does not change the previous cage', () => {
  const base = edit([['mesh', 'm', 'box']]).items
  const branch = apply(base, [
    'loft',
    'm',
    [
      [0, 0, 2, 0.8],
      [0, 1, 4, 0.1],
    ],
    { from: 0 },
  ]).items[0]
  assert.equal(base[0].faces.length, 6)
  assert.equal(branch.faces.length, 14)
  closed(branch)
  closed(subdivide(branch))
  const joined = apply(base, ['loft', 'm', [[2, 0, 2, 0.8]], { from: [0, 3] }]).items[0]
  closed(joined)
  for (const from of [1, [0, 1], [0, 1, 2, 3], [], 99])
    assert.throws(() => apply(base, ['loft', 'm', [[0, 0, 2, 0.1]], { from }]))
  for (const sections of [
    [],
    [[0, 0, 0, 1]],
    [
      [0, 0, 0, 1],
      [0, 0, 0, 2],
    ],
    [
      [0, 0, 0, 1],
      [0, 1, 0, 0],
    ],
  ])
    assert.throws(() => edit([['loft', 'm', sections]]))
})
test('brush symmetry, inward falloff, point edits and rejected batches preserve undo', () => {
  const prev = edit([['mesh', 'm', 'box']]).items
  const next = apply(prev, [
    'edit',
    'm',
    { sphere: [1, 1, 1, 0.5], move: [1, 1, 0], mirror: 'x', feather: 1 },
  ]).items
  assert.deepEqual(next[0].vertices.slice(6), [
    [1.5, 1.5, 1],
    [-1.5, 1.5, 1],
  ])
  const moved = apply(next, [
    'edit',
    'm',
    {
      box: [
        [0, 0, 0],
        [2, 2, 2],
      ],
      move: [0, 0, 0.25],
    },
  ]).items
  assert.deepEqual(moved[0].vertices[6], [1.5, 1.5, 1.25])
  const points = [
    [0, 1, 2, 3],
    [1, 3, 2, 1],
  ]
  const absolute = apply(prev, ['edit', 'm', { points }]).items
  assert.deepEqual(
    absolute[0].vertices.slice(0, 2),
    points.map((p) => p.slice(1)),
  )
  assert.throws(() => apply(prev, ['edit', 'm', { points: [...points, [9, 1, 2, 3]] }]))
  assert.deepEqual(prev[0].vertices[0], [-1, -1, -1])
  assert.throws(() => checkBatch([['edit', 'm', 'face']]))
})
test('snapshot prunes obsolete images, operations and objects, retaining scenes, UVs and motion', () => {
  const unused = 'data:image/png;base64,' + 'A'.repeat(30000)
  const state = edit([
    ['atlas', 'old', unused],
    ['atlas', 'kit', { color: 'base.png', normal: 'normal.png' }, 2, ['a', null]],
    ['mesh', 'old', 'box'],
    ['paint', 'old', '$old.full'],
    ['del', 'old'],
    tail,
    ['paint', 'tail', '$kit.a'],
    ['layer', 'tail', 'steel', { channels: ['metalness'], height: [0, 2], feather: 0.1 }],
    ['sphere', 'nose'],
    ['res', 'main', 1],
    ['sphere', 'chin'],
    ['mat', 'red', '#aa1020'],
    ['paint', 'nose', 'red'],
    ['clip', 'Idle', 1],
    ['sine', 'tail', 'rz', 10, 1],
    ['asset', { textures: 128 }],
    ['asset', { textures: 256, density: { main: 2 } }],
    ['scene', 'A'],
    ['scene', 'B'],
    ['instance', 'A', 'a'],
    ['node', 'door'],
    ['add', 'door', 'trigger'],
    ['on', 'door', 'enter', ['show', 'a', false]],
  ])
  const recipe = snapshot(state)
  assert(!JSON.stringify(recipe).includes(unused))
  assert(JSON.stringify(recipe).length < JSON.stringify(state.recipe).length)
  assert.equal(recipe.filter((row) => row[0] === 'asset').length, 1)
  const restored = edit(JSON.parse(JSON.stringify(recipe)))
  assert.equal(restored.active, state.active)
  assert.deepEqual(restored.nodes, state.nodes)
  const src = state.scenes.get('A'),
    dest = restored.scenes.get('A')
  assert.deepEqual(dest.items, src.items)
  assert.deepEqual(dest.asset, src.asset)
  assert.deepEqual(
    dest.motion.map((m) => m.tuple),
    src.motion.map((m) => m.tuple),
  )
  assert.deepEqual(restored.sheets.get('kit'), state.sheets.get('kit'))
  assert.deepEqual(snapshot(restored), recipe)
})
test('background WebMCP work reports progress without queueing status or duplicating edits', async () => {
  let resolve, begin
  const started = new Promise((r) => (begin = r))
  const calls = [],
    downloads = []
  const run = (op) => {
    calls.push(op)
    if (op === 'status') return { n: 1 }
    if (op[0] === 'recipe') return [['clear']]
    return new Promise((r) => {
      resolve = r
      progress('baking', 0.3)
      begin()
    })
  }
  const [exec, query, view, save] = toolsFor(run, guide, (name) => downloads.push(name))
  const status = () => query.execute({ op: 'status' })
  const ticket = exec.execute({ commands: [tail], async: true })
  await started
  assert.deepEqual(await status(), {
    job: ticket.job,
    state: 'running',
    phase: 'baking',
    progress: 0.3,
  })
  assert.throws(() => view.execute({ commands: [['frame']] }), /running/)
  assert.throws(() => exec.execute({ commands: [tail] }), /running/)
  assert.equal(calls.length, 1)
  resolve({ n: 1 })
  await new Promise((r) => setImmediate(r))
  assert.equal((await status()).state, 'done')
  const next = save.execute({ format: 'recipe', compact: true, async: true })
  assert.equal(next.job, 2)
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual(calls.at(-1), ['recipe', 'compact'])
  assert.equal((await status()).result.downloadRequested, downloads[0])
  save.execute({ format: 'glb', compact: true, async: true })
  await new Promise((r) => setTimeout(r, 5))
  assert.match((await status()).error, /compact/)
  await save.execute({ format: 'recipe', compact: true })
  assert.deepEqual(await status(), { n: 1 })
})

test('connected falloff uses the nearest selected vertex for all component kinds', () => {
  const base = edit([['mesh', 'm', 'box', null, [4, 2, 1]]]).items
  const transform = (kind, id, radius) =>
    apply(base, ['edit', 'm', kind, id, [0, 1, 0], null, null, radius]).items[0].vertices
  for (const [kind, id, selected] of [
    ['vertex', 4, [4]],
    ['edge', 0, [4, 5]],
    ['face', 0, [4, 5, 6, 7]],
    ['vertex', [4, 5, 5], [4, 5]],
  ]) {
    const moved = transform(kind, id, 4)
    for (const i of selected) assert.equal(moved[i][1], base[0].vertices[i][1] + 1)
    assert.equal(moved[0][1], -0.5)
    assert.equal(transform(kind, id, 2)[0][1], -1)
    assert.deepEqual(
      transform(kind, id, 0),
      apply(base, ['edit', 'm', kind, id, [0, 1, 0]]).items[0].vertices,
    )
  }
  assert.equal(transform('vertex', 4, 4)[6][1], 1) // no diagonal across a quad
  assert.equal(transform('vertex', 4, 8)[0][1], -0.15625)
  assert.equal(base[0].vertices[4][1], -1)
})
test('proportional edits follow connected edges around folds and never cross shells', () => {
  const shape = {
    shape: 'frozen',
    vertices: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 0.01],
      [1, 0, 0.01],
      [0, 0.1, 0],
      [1, 0.1, 0],
      [0, 0.1, 1],
    ],
    faces: [
      [0, 1, 2, 3],
      [3, 2, 5, 4],
      [6, 7, 8],
    ],
  }
  const before = edit([['mesh', 'm', shape]]).items
  const after = apply(before, ['edit', 'm', 'vertex', 0, [0, 0, 1], null, null, 1.8]).items[0]
  assert.ok(after.vertices[3][2] > 0)
  assert.equal(after.vertices[4][2], 0.01)
  assert.deepEqual(after.vertices.slice(6), shape.vertices.slice(6))
  const wide = apply(before, ['edit', 'm', 'vertex', 0, [0, 0, 1], null, null, 10]).items[0]
  assert.ok(wide.vertices[4][2] > 0.01)
  assert.deepEqual(wide.vertices.slice(6), shape.vertices.slice(6))
})
test('angle and scale fall off around the selection pivot and replay preserves the cage', () => {
  const rows = [
    ['mesh', 'm', 'box'],
    ['edit', 'm', 'vertex', 0, null, [0, 0, 180], 2, 4],
  ]
  const state = edit(rows)
  const [x, y, z] = state.items[0].vertices[1]
  assert.ok(Math.abs(x + 1) < 1e-10 && Math.abs(y - 2) < 1e-10 && z === -1)
  assert.deepEqual(edit(snapshot(state)).items, state.items)
  assert.deepEqual(edit(state.recipe).items, state.items)
  const prev = JSON.stringify(state.items)
  for (const radius of [-1, Infinity, '2', {}, true]) {
    assert.throws(
      () =>
        apply(state.items, [
          ['move', 'm', [1, 1, 1]],
          ['edit', 'm', 'edge', 0, null, null, 2, radius],
        ]),
      /#2 edit.*radius/,
    )
    assert.equal(JSON.stringify(state.items), prev)
  }
})
test('WebMCP advertises and executes proportional edits before subdivision', async () => {
  const tools = toolsFor((commands) => edit(commands).items, guide)
  const query = tools.find((t) => t.name === 'mm_query')
  assert.match(await query.execute({ op: 'help', id: 'edit' }), /scale\? radius\?/)
  assert.match(await query.execute({ op: 'help', topic: 'mesh' }), /Proportional edit/)
  const commands = [
    [
      'loft',
      'snout',
      [
        [0, 0, 0, 1],
        [0, 0, 1, 1],
        [0, 0, 2, 1],
        [0, 0, 3, 1],
      ],
      { sides: 8, sub: 2 },
    ],
    ['edit', 'snout', 'face', 1, [0, 0, 1], null, null, 2],
  ]
  const [mesh] = await tools.find((t) => t.name === 'mm_exec').execute({ commands })
  assert.deepEqual(
    [0, 8, 16, 24].map((i) => mesh.vertices[i][2]),
    [0, 1, 2.5, 4],
  )
  assert.equal(mesh.sub, 2)
  closed(subdivide(mesh))
})
