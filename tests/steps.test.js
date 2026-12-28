import test from 'node:test'
import assert from 'node:assert/strict'
import { Animation } from '../src/animation/animation.js'
import { position } from '../src/animation/rig.js'
import { stairSolver, footTarget } from '../src/animation/steps.js'
import { Gym, stairs, treadHeight } from '../src/animation/gym.js'

test('body elevation is continuous across solid tread boundaries in both directions', () => {
  const g = new Gym('stairs')
  let last = 0
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 500; i++) {
      g.tick(0.01, 0, sign * 0.01)
      assert.equal(g.state, 'ground')
      assert.ok(Math.abs(g.walkHeight - last) < 0.004)
      last = g.walkHeight
    }
    assert.equal(last, sign === -1 ? 1.2 : 0)
  }
})
test('planted feet stay still while the other foot clears the riser', () => {
  for (let i = 1; i < stairs.count; i++) {
    for (let d = -0.5; d <= 0.5; d += 0.05) {
      const f = footTarget(i + d, i % 2, 1, stairs)
      assert.ok(Math.abs((i + d) * stairs.depth + f.along - i * stairs.depth) < 1e-6)
      assert.ok(Math.abs(treadHeight(i + d) + f.height - treadHeight(i)) < 1e-6)
    }
    assert.ok(footTarget(i, 1 - (i % 2), 1, stairs).height > stairs.rise)
  }
})
test('IK fits short robot legs to steps and leaves the source clip intact', () => {
  const rows = [['bone', 'root', null, [0, 0.35, 0]]]
  for (const [suffix, x] of [
    ['_L', 0.06],
    ['_R', -0.06],
  ]) {
    rows.push(
      ['bone', 'leg' + suffix, 'root', [x, 0.33, 0]],
      ['bone', 'knee' + suffix, 'leg' + suffix, [x, 0.2, 0]],
      ['bone', 'foot' + suffix, 'knee' + suffix, [x, 0.09, 0]],
    )
  }
  rows.push(['clip', 'Walk', 1, 'loop'], ['walk', '', 0.12])
  const a = new Animation(
    [],
    rows.map((tuple, index) => ({ tuple, index })),
  )
  const step = stairSolver(a.rig, 1)
  assert.ok(step)
  a.sample('Walk', 0.25)
  const original = a.pose(['foot_L', 'foot_R'])
  for (const yaw of [0, Math.PI]) {
    for (let i = 0; i < 200; i++) {
      a.sample('Walk', (i % 60) / 60)
      const index = 3.5 + i / 200
      step(index, yaw, 1 / 60, 0.001, stairs)
      const foot = position(a.rig.get('foot_L'))
      assert.ok(
        Math.abs(foot.y - 0.09 + treadHeight(index) - treadHeight(4)) < 0.002,
        JSON.stringify({ index, foot, yaw, expected: 0.09 - treadHeight(index) + treadHeight(4) }),
      )
      assert.ok(Number.isFinite(position(a.rig.get('knee_L')).z))
    }
  }
  a.sample('Walk', 0.25)
  assert.deepEqual(a.pose(['foot_L', 'foot_R']), original)
  assert.equal(stairSolver({ nodes: new Map() }, 1), undefined)
})
