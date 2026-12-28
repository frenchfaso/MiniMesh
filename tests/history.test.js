import test from 'node:test'
import assert from 'node:assert/strict'
import { createHistory, historyLimit } from '../src/model/history.js'
import { appendRecipe, checkBatch } from '../src/api/commands.js'
import { apply } from '../src/model/model.js'

test('history moves several passes with one rebuild and preserves redo through failures', () => {
  let renders = 0
  const h = createHistory((state) => {
    renders++
    if (state.invalid) throw Error('failed rebuild')
    return state.items.length * 12
  })
  assert.equal(h.step('undo').applied, 0)
  const snapshots = [1, 2, 3].map((n) => ({
    items: Array(n),
    palette: new Map(),
    images: new Map(),
    recipe: [],
  }))
  snapshots.forEach(h.commit)
  assert.deepEqual(h.step('undo', 2), { n: 1, tri: 12, applied: 2, undo: 1, redo: 2 })
  assert.equal(renders, 4)
  assert.equal(h.state, snapshots[0])
  assert.throws(() => h.step('redo', 3), /Only 2/)
  assert.throws(() => h.commit({ invalid: true }), /failed/)
  assert.deepEqual(h.counts(), { undo: 1, redo: 2 })
  assert.equal(h.step('redo', 2).n, 3)
  assert.equal(h.state, snapshots[2])
  h.step('undo')
  h.commit(snapshots[0])
  assert.equal(h.step('redo').applied, 0)
  assert.deepEqual(h.counts(), { undo: 3, redo: 0 })
})
test('history retains the last 48 transitions', () => {
  const h = createHistory((state) => state.i)
  for (let i = 1; i <= 60; i++) h.commit({ i, items: [] })
  assert.equal(h.counts().undo, historyLimit)
  assert.equal(h.step('undo', 48).tri, 12)
  assert.equal(h.step('redo', 48).tri, 60)
})
test('recipe replay resolves a leading dot after a pass editing another object', () => {
  const h = createHistory(() => 0)
  function edit(commands) {
    const previous = h.state
    const next = apply(previous.items, checkBatch(commands), previous.palette)
    h.commit({ ...next, recipe: appendRecipe(previous, commands) })
  }
  edit([
    ['mesh', 'a', 'box'],
    ['mesh', 'b', 'box'],
    ['move', 'a', [1, 0, 0]],
  ])
  edit([
    ['mat', 'red', '#ff0000'],
    ['paint', '.', 'red'],
    ['scale', '.', 2],
  ])
  const replay = apply([], h.state.recipe)
  assert.deepEqual(replay.items, h.state.items)
  assert.equal(replay.items[1].mat, 'red')
  h.step('undo')
  assert.equal(h.state.palette.size, 0)
  h.step('redo')
  assert.deepEqual(h.state.palette, replay.palette)
})
