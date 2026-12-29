import test from 'node:test'
import assert from 'node:assert/strict'
import { draftFeed } from '../src/assets/drafts.js'

const draft = { name: 'Hut', kind: 'model', author: 'Architecture' }
const image = 'data:image/webp;base64,AAAA'

function network(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 100000 })
  const tabs = new Set(),
    messages = []
  class Channel {
    constructor(name) {
      this.name = name
      tabs.add(this)
    }
    postMessage(data) {
      messages.push(data)
      for (const tab of tabs) if (tab !== this && this.name === tab.name) tab.onmessage({ data })
    }
    close() {
      tabs.delete(this)
    }
  }
  function tab(name, draw = () => image) {
    const rows = new Map()
    const feed = draftFeed(
      name,
      draw,
      (items) => {
        rows.clear()
        for (const [id, row] of items) rows.set(id, row)
      },
      Channel,
    )
    t.after(() => feed?.close())
    return { feed, rows }
  }
  return { tab, messages, tick: (ms) => t.mock.timers.tick(ms) }
}

test('drafts stay in a named project and draw only on demand, coalescing edits', (t) => {
  const { tab, messages, tick } = network(t)
  assert.equal(tab(null).feed, undefined)
  let draws = 0
  const author = tab('Bay', () => {
    draws++
    return image
  })
  const other = tab('Island'),
    viewer = tab('Bay')
  other.feed.watch(true)
  author.feed.update({ ...draft, recipe: 'private' })
  tick(1000)
  assert.equal(draws, 0)
  viewer.feed.watch(true)
  tick(1)
  assert.equal(draws, 1)
  assert.equal(other.rows.size, 0)
  assert.equal(viewer.rows.size, 1)
  const [row] = viewer.rows.values()
  assert.equal(row.author, draft.author)
  assert.equal(row.preview, image)
  assert.ok(!JSON.stringify(messages).includes('private'))
  author.feed.update(draft)
  author.feed.update({ ...draft, name: 'Tower' })
  tick(600)
  assert.equal(draws, 1)
  tick(100)
  assert.equal(draws, 2)
  assert.equal(viewer.rows.get(row.id).name, 'Tower')
  for (let i = 0; i < 5; i++) tick(20000)
  assert.equal(viewer.rows.size, 1)
  assert.equal(messages.filter((m) => m.type === 'draft').length, 2)
  viewer.feed.watch(false)
  author.feed.update(draft)
  tick(1000)
  assert.equal(draws, 2)
})

test('orbit frames reach only the requester and disappear with the draft', (t) => {
  const { tab, tick } = network(t)
  const viewer = tab('Bay'),
    second = tab('Bay')
  viewer.feed.watch(true)
  second.feed.watch(true)
  const poses = []
  const author = tab('Bay', (pose) => {
    if (pose) poses.push(pose)
    return image
  })
  author.feed.update(draft)
  tick(1)
  const [id] = viewer.rows.keys()
  assert.ok(id)
  const pose = [0.2, 1, 2],
    frames = []
  second.feed.orbit(id, [NaN, 0, 0], () => assert.fail('unexpected frame'))
  viewer.feed.orbit(id, pose, (...args) => frames.push(args))
  assert.deepEqual(poses, [pose])
  assert.deepEqual(frames, [[id, image]])
  author.feed.update(null)
  assert.equal(viewer.rows.size, 0)
  assert.equal(second.rows.size, 0)
  tick(1000)
  viewer.feed.orbit(id, pose, () => assert.fail('draft withdrawn'))
  assert.deepEqual(poses, [pose])
  author.feed.update({ ...draft, author: undefined })
  tick(1)
  assert.match(viewer.rows.get(id).author, /^Tab /)
  author.feed.close()
  assert.equal(viewer.rows.size, 0)
})
