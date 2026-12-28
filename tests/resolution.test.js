import test from 'node:test'
import assert from 'node:assert/strict'
import { surface, resolution } from '../src/model/field.js'
import { apply, inspect } from '../src/model/model.js'
import { edges, subdivide } from '../src/model/topology.js'
import { checkBatch, appendRecipe } from '../src/api/commands.js'

test('all grid levels increase sphere density including 192 cubed and revert to 76', () => {
  let scene = apply([], ['sphere', 'ball']).items
  let previous = 0
  for (const [level, n] of [32, 64, 96, 128, 192].entries()) {
    scene = apply(scene, ['res', 'main', level]).items
    assert.equal(inspect(scene, 'ball').resolution, n)
    const g = surface(scene)
    assert.ok(g.index.count > previous)
    previous = g.index.count
    g.dispose()
  }
  assert.ok(previous / 3 > 200000)
  scene = apply(scene, ['res', 'main', null]).items
  assert.equal(resolution(scene[0]), 76)
  assert.equal(surface(scene).index.count, surface(scene, 76).index.count)
})
test('group resolution survives inserts, copies, deleted seeds and replay', () => {
  const first = checkBatch([
    ['sphere', 'a'],
    ['res', 'main', 0],
    ['sphere', 'b', [1, 0, 0]],
    ['copy', 'b', 'c'],
    ['del', 'a'],
    ['box', 'trim', null, 1, 0, '+', null, 'detail'],
  ])
  const { items } = apply([], first)
  assert.deepEqual(items.map(resolution), [32, 32, 76])
  const next = [
    ['res', 'main', 1],
    ['move', '.', [1, 2, 3]],
  ]
  const recipe = appendRecipe({ items, recipe: first }, next)
  assert.deepEqual(apply([], recipe).items, apply(items, next).items)
  assert.deepEqual(items.map(resolution), [32, 32, 76])
  for (const v of [-1, 1.5, 5, '1']) assert.throws(() => apply(items, ['res', 'main', v]), /level/)
  assert.throws(() => apply(items, ['res', 'missing', 2]), /Unknown field/)
  assert.throws(
    () =>
      apply(items, [
        ['morph', '@main', 'raise', [[0, 0, 0, 1]]],
        ['res', 'main', 3],
      ]),
    /before weights/,
  )
})
test('freezing one group keeps mapping and polygon editing, replay and undo remain compact', () => {
  const rows = checkBatch([
    ['sphere', 'a'],
    ['sphere', 'hole', [0.7, 0, 0], 0.4, 0.1, '-'],
    ['res', 'main', 0],
    ['mat', 'red', '#ff0000'],
    ['paint', 'a', 'red'],
    ['uv', 'a', 'xy'],
    ['mesh', 'other', 'box'],
  ])
  const { items } = apply([], rows)
  const frozen = apply(items, ['freeze', 'main', 'shell'])
  assert.deepEqual(
    frozen.items.map((o) => o.id),
    ['other', 'shell'],
  )
  const m = frozen.items[1]
  assert.equal(m.mat, 'red')
  assert.equal(m.uv[0], 'xy')
  assert.ok(edges(m).every((e) => e.faces.length === 2))
  assert.ok(subdivide(m).faces.length > m.faces.length)
  const edits = [
    ['freeze', 'main', 'shell'],
    ['edit', '.', 'vertex', 0, [0.1, 0, 0]],
  ]
  const result = apply(items, edits).items
  assert.deepEqual(apply([], rows.concat(edits)).items, result)
  assert.notDeepEqual(m.vertices[0], result[1].vertices[0])
  assert.equal(items.length, 3)
  assert.throws(() => apply(items, ['freeze', 'main', 'other']), /duplicate/)
  assert.throws(
    () =>
      apply(
        [],
        [
          ['box', 'cut', null, 1, 0, '-'],
          ['freeze', 'main'],
        ],
      ),
    /empty/,
  )
})
