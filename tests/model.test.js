import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apply, inspect, shapes } from '../src/model/model.js'
import { edges, subdivide, primitive, normal, triangles, vec } from '../src/model/topology.js'
import { surface } from '../src/model/field.js'

function closed(m) {
  const directed = new Set()
  for (const f of m.faces) {
    assert.equal(new Set(f).size, f.length)
    assert.ok(normal(m, f).length() > 0.99)
    f.forEach((v, i) => directed.add(v + ':' + f[(i + 1) % f.length]))
    for (const t of triangles(m, f)) assert.ok(normal(m, t).dot(normal(m, f)) > 0)
  }
  for (const {
    ends: [x, y],
    faces,
  } of edges(m)) {
    assert.equal(faces.length, 2)
    assert.ok(directed.has(x + ':' + y) && directed.has(y + ':' + x))
  }
}
for (const s of shapes)
  test(s + ' cage, subdivision and field', () => {
    const m = primitive(s)
    closed(m)
    closed(subdivide(m))
    const g = surface(apply([], [s, 'a']).items, 38)
    assert.ok(g.index.count > 0)
    assert.ok(g.attributes.position.array.every(Number.isFinite))
    g.dispose()
  })
const cube = ['mesh', 'm', 'box']
for (const args of [[], ['edge', 0], ['face', 4], ['vertex', [1, 6]], ['edge', [0, 1]]]) {
  test('bevel then extrusion ' + args, () => {
    const m = apply([], [cube, ['bev', '.', 0.15, ...args], ['sub', '.', 2], ['ex', '.', 0, 0.5]])
      .items[0]
    closed(m)
    closed(subdivide(m))
  })
}
test('region extrusion, edge, vertex, face and inspection', () => {
  const m = apply(
    [],
    [
      cube,
      ['ex', '.', [0, 4], 0.5],
      ['edit', '.', 'edge', 0, [0.1, 0, 0]],
      ['edit', '.', 'face', 0, [0, 0, 0.1]],
      ['edit', '.', 'vertex', 0, [0, 0, 0.1]],
    ],
  ).items
  closed(m[0])
  assert.equal(inspect(m, 'm', 'face', [0, 4]).length, 2)
  assert.equal(inspect(m, 'm', 'edge', [0])[0].length, 3)
})
test('atomic errors and symmetry', () => {
  const items = apply(
    [],
    [cube, ['move', '.', [2, 0, 0]], ['mirror', '.', 'r'], ['array', 'r', 3, [0, 0, 4]]],
  ).items
  assert.equal(items[1].p[0], -2)
  assert.equal(items[3].p[2], 8)
  assert.throws(
    () =>
      apply(items, [
        ['move', 'm', [1, 2, 3]],
        ['ex', 'm', 99, 1],
      ]),
    /#2/,
  )
  assert.deepEqual(items[0].p, [2, 0, 0])
  closed(items[1])
})
test('negative sphere removes center', () => {
  const g = surface(
    apply(
      [],
      [
        ['sphere', 'a'],
        ['sphere', 'b', null, 0.5, 0, '-'],
      ],
    ).items,
    46,
  )
  const p = g.attributes.position
  const radii = Array.from({ length: p.count }, (_, i) =>
    vec([0, 0, 0]).fromBufferAttribute(p, i).length(),
  )
  assert.ok(Math.abs(Math.min(...radii) - 0.5) < 0.01)
  assert.ok(Math.abs(Math.max(...radii) - 1) < 0.01)
})
for (const [i, match] of [
  ...readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
    .split('## Examples')[1]
    .matchAll(/^```json\n(.*)\n```/gm),
].entries()) {
  test('guide example ' + i, () => {
    const cmds = JSON.parse(match[1]).commands
    assert.equal(cmds.pop()[0], 'frame')
    const items = apply([], cmds).items
    for (const m of items.filter((o) => o.mode === 'mesh')) {
      closed(m)
      closed(subdivide(m))
    }
    const meta = items.filter((o) => o.mode === 'meta')
    if (meta.length) assert.ok(surface(meta).index.count)
  })
}

test('edits share unchanged cages while isolating topology and failed batches from history', () => {
  const original = apply([], [cube, ['copy', 'm', 'other']]).items
  const saved = structuredClone(original)
  const moved = apply(original, ['move', 'm', [1, 0, 0]]).items
  assert.equal(original[0].vertices, moved[0].vertices)
  for (const op of [
    ['ex', 'm', 0, 1],
    ['bev', 'm', 0.15],
    ['edit', 'm', 'vertex', 1, [0, 1, 0]],
  ]) {
    const edited = apply(moved, op).items
    assert.notEqual(edited[0].vertices, moved[0].vertices)
    assert.equal(edited[1].faces, moved[1].faces)
    assert.throws(() => apply(moved, [op, ['move', 'missing', [0, 0, 0]]]), /Unknown id/)
    assert.deepEqual(original, saved)
  }
  const replaced = apply(moved, [['del', 'm'], ['mesh', 'm', 'torus'], ['clear'], cube]).items
  assert.deepEqual(replaced, [saved[0]])
})
