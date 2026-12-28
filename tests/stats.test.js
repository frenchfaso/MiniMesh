import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, BufferGeometry, Float32BufferAttribute, Mesh } from 'three'
import { apply } from '../src/model/model.js'
import { subdivide, triangles } from '../src/model/topology.js'
import { surface } from '../src/model/field.js'
import { geometryStats } from '../src/model/stats.js'
import { toolsFor } from '../src/api/webmcp.js'

test('stats for an empty scene and an empty field group', () => {
  const empty = geometryStats([], new Map())
  assert.equal(empty.bounds, null)
  assert.equal(empty.vertices, 0)
  assert.equal(empty.triangles, 0)
  const { items } = apply([], [['sphere', 'cut', null, 1, 0, '-']])
  const cache = new Map([['g:main', { obj: null }]])
  const result = geometryStats(items, cache, undefined, 4)
  assert.equal(result.groups, 1)
  assert.equal(result.surfaces, 0)
  assert.deepEqual(result.top, [])
  assert.deepEqual(geometryStats(items, cache, 'cut'), {
    id: 'cut',
    group: 'main',
    fields: 1,
    resolution: 76,
    vertices: 0,
    triangles: 0,
    bounds: null,
  })
})

test('WebMCP stats distinguish cage and evaluated geometry, even with a matching group name', async () => {
  const { items } = apply(
    [],
    [
      ['mesh', 'main', 'box', [5, 0, 0]],
      ['sub', '.', 1],
      ['sphere', 'head'],
      ['res', 'main', 0],
      ['sphere', 'ear', [0.75, 0.8, 0], 0.5],
    ],
  )
  const m = subdivide(items[0])
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(m.vertices.flat(), 3))
  geometry.setIndex(m.faces.flatMap((f) => triangles(m, f).flat()))
  const box = new Mesh(geometry)
  box.position.set(...items[0].p)
  const field = new Mesh(surface(items.slice(1), 32))
  const cache = new Map([
    ['m:main', { obj: box }],
    ['g:main', { obj: field }],
  ])
  const query = toolsFor(([op, id, top]) => {
    assert.equal(op, 'stats')
    return geometryStats(items, cache, id, top)
  }, '## Start\nTest').find((t) => t.name === 'mm_query')
  const stats = (options) => query.execute({ op: 'stats', ...options })
  const part = await stats({ id: 'main' })
  assert.deepEqual(part, {
    id: 'main',
    sub: 1,
    cage: { vertices: 8, edges: 12, faces: 6 },
    vertices: 26,
    triangles: 48,
    bounds: [
      [4, -1, -1],
      [6, 1, 1],
    ],
  })
  const all = await stats({ top: 1 })
  assert.equal(all.n, 3)
  assert.equal(all.meshes, 1)
  assert.equal(all.fields, 2)
  assert.equal(all.groups, 1)
  assert.equal(all.surfaces, 2)
  assert.equal(all.bounds[1][0], 6)
  assert.deepEqual(all.cage, part.cage)
  const head = await stats({ id: 'head' })
  assert.deepEqual(await stats({ id: 'ear' }), { ...head, id: 'ear' })
  assert.equal(all.triangles, part.triangles + head.triangles)
  assert.equal(all.vertices, part.vertices + head.vertices)
  assert.deepEqual(all.top, [
    {
      group: 'main',
      fields: 2,
      resolution: 32,
      vertices: head.vertices,
      triangles: head.triangles,
    },
  ])
  await assert.rejects(stats({ id: 'missing' }), /Unknown id/)
  await assert.rejects(stats({ top: 0 }), /top/)
  await assert.rejects(stats({ id: 'main', top: 1 }), /top/)
})

test('scene stats count each placement and disambiguate ranked parts by instance path', () => {
  const { items } = apply([], ['mesh', 'panel', 'box'])
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(items[0].vertices.flat(), 3))
  geometry.setIndex(items[0].faces.flatMap((f) => triangles(items[0], f).flat()))
  const instances = ['left', 'pair/right'].map((path, i) => {
    const obj = new Mesh(geometry)
    obj.position.x = i ? 3 : -3
    return { path, items, cache: new Map([['m:panel', { obj }]]) }
  })
  const stats = geometryStats([], new Map(), undefined, 2, instances)
  assert.equal(stats.n, 2)
  assert.equal(stats.triangles, 24)
  assert.deepEqual(stats.cage, { vertices: 16, edges: 24, faces: 12 })
  assert.deepEqual(stats.bounds, [
    [-4, -1, -1],
    [4, 1, 1],
  ])
  assert.deepEqual(
    stats.top.map((row) => [row.path, row.id]),
    [
      ['left', 'panel'],
      ['pair/right', 'panel'],
    ],
  )
  assert.throws(() => geometryStats([], new Map(), 'panel', undefined, instances), /Unknown id/)
})

test('rest bounds ignore the live parent transform without interrupting playback', () => {
  const { items } = apply([], [['mesh', 'hand', 'box']])
  const obj = new Mesh(new BoxGeometry()),
    root = new Group()
  root.add(obj)
  root.position.y = 7
  obj.position.x = 2
  root.updateMatrixWorld(true)
  const cache = new Map([['m:hand', { obj }]])
  assert.deepEqual(geometryStats(items, cache, 'hand', undefined, [], true).bounds, [
    [1.5, -0.5, -0.5],
    [2.5, 0.5, 0.5],
  ])
  assert.equal(geometryStats(items, cache, 'hand').bounds[0][1], 6.5)
  assert.equal(obj.parent, root)
})
