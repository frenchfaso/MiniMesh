import { CharacterMotor } from '../src/animation/motor.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Mesh, Vector3 } from 'three'
import { Animation } from '../src/animation/animation.js'
import { bindings, Controller } from '../src/animation/controller.js'
import { Gym } from '../src/animation/gym.js'
import { position } from '../src/animation/rig.js'
import { terrainAnimation, traversalPose } from '../src/animation/traversal.js'

const map = bindings([
  'Idle',
  'Jump',
  'Hang',
  'Climb',
  'StepUp',
  'Vault',
  'Mantle',
  'Fall',
  'Land',
  'HardLand',
])

test('obstacle size selects the motion and reaches a supported landing across frame rates', () => {
  for (const fps of [30, 60, 120]) {
    for (const [lane, clip, y] of [
      ['vault', 'Vault', 0],
      ['step', 'StepUp', 0.22],
      ['jump', 'Mantle', 0.3],
    ]) {
      const g = new Gym(lane)
      let phase = -1
      for (let i = 0; i < fps * 3; i++) {
        g.tick(1 / fps, 0, -1 / fps)
        if (!g.edge) {
          if (phase >= 0) break
          continue
        }
        const pose = traversalPose(g, map)
        assert.equal(pose.clip, clip)
        assert.ok(pose.phase > phase)
        phase = pose.phase
      }
      assert.ok(phase > 0.9)
      assert.equal(g.state, 'ground')
      assert.equal(g.y, y)
      assert.equal(g.ground, y)
      if (lane === 'vault') assert.ok(g.z < 3.2)
    }
  }
})
test('assist limits and over-height walls block traversal', () => {
  for (const name of ['step', 'vault', 'jump', 'walls']) {
    const g = new Gym(name, { step: 0, mantle: 0, vault: 0 })
    for (let i = 0; i < 200; i++) {
      g.tick(1 / 60, 0, -1 / 60, name === 'walls' && i === 60)
      assert.equal(g.edge, null)
    }
    assert.equal(g.y, 0)
    assert.ok(g.z > (name === 'walls' ? -2 : name === 'jump' ? -1.5 : 3.65))
  }
})
test('a jump can catch a ledge automatically, hold still, climb forward or drop backward', () => {
  for (const dir of [-1, 1]) {
    const g = new Gym('grab')
    for (let i = 0; i < 90 && g.state !== 'hang'; i++) g.tick(1 / 60, 0, -1 / 60, i === 48)
    assert.equal(g.state, 'hang')
    for (let i = 0; i < 40; i++) g.tick(1 / 60, 0, 0)
    assert.equal(traversalPose(g, map).clip, 'Hang')
    g.tick(1 / 60, 0, dir / 60)
    if (dir === -1) {
      assert.equal(traversalPose(g, map).clip, 'Climb')
      assert.equal(traversalPose(g, map).weight, 1)
    } else assert.equal(g.state, 'air')
    for (let i = 0; i < 60; i++) g.tick(1 / 60, 0, 0)
    assert.equal(g.state, 'ground')
    assert.equal(g.y, dir === -1 ? 1.23 : 0)
  }
})
test('fall and recovery track the physical drop, including walking off a high deck', () => {
  for (const [z, y, clip] of [
    [-7.1, 1.2, 'HardLand'],
    [3.5, 0.22, 'Land'],
  ]) {
    const g = new Gym()
    g.z = z
    g.y = y
    let peak = 0
    for (let i = 0; i < 120 && !g.landing; i++) {
      g.tick(1 / 60, 0, -1 / 60)
      if (g.state === 'air') {
        const pose = traversalPose(g, map)
        assert.equal(pose.clip, 'Fall')
        assert.ok(pose.phase >= peak)
        peak = pose.phase
      }
    }
    assert.ok(peak > 0)
    assert.equal(g.y, 0)
    assert.equal(traversalPose(g, map).clip, clip)
    assert.equal(g.landing.drop, y)
    for (let i = 0; i < 30; i++) g.tick(1 / 60, 0, 0)
    assert.equal(g.landing, null)
  }
})
test('stance locks in world coordinates during forward motion and gentle turns', () => {
  const rows = [
    ['autorig', 'robot'],
    ['clip', 'Walk', 1, 'loop'],
    ['walk', '', 0.12],
    ['clip', 'Run', 0.65, 'loop'],
    ['walk', '', 0.18],
  ]
  const a = new Animation(
    [['body', new Mesh(new BoxGeometry())]],
    rows.map((tuple, index) => ({ tuple, index })),
  )
  for (const strength of [0.45, 0.78, 1]) {
    const c = new Controller(a, {}, 1)
    const animate = terrainAnimation(c, 1, new Vector3())
    const offset = new Vector3(),
      up = new Vector3(0, 1, 0)
    let last,
      contacts = 0
    for (let i = 0; i < 240; i++) {
      const dt = 1 / 60,
        yaw = 1 + i * 0.003
      const d = c.tick(dt, { pressed: new Set(), move: [0, -strength] })
      offset.addScaledVector(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), d)
      animate(null, offset, new Vector3(), yaw, dt, d)
      const foot = position(a.rig.get('foot_L')).applyAxisAngle(up, yaw).add(offset)
      if (i > 60 && Math.min(1 - c.phase, c.phase) < 0.14) {
        if (last) {
          assert.ok(last.distanceTo(foot) < 1e-5)
          contacts++
        }
        last = foot
      } else last = null
    }
    assert.ok(contacts > 25)
  }
})

test('the same motor traverses an unrelated course and refuses an obstructed landing', () => {
  const rail = { x: 1, z: 0, width: 0.23, depth: 2, height: 0.46 }
  const wall = { x: 1.55, z: 0, width: 0.45, depth: 2, height: 2 }
  for (const blocks of [[rail], [rail, wall]]) {
    const motor = new CharacterMotor({ blocks })
    const states = new Set()
    for (let i = 0; i < 100; i++) {
      motor.advance(1 / 60, 1 / 60, Math.PI / 2, 1, false, false)
      states.add(motor.state)
    }
    assert.equal(states.has('vault'), blocks.length === 1)
    assert.equal(motor.x > rail.x, blocks.length === 1)
    assert.equal(motor.state, 'ground')
    assert.equal(motor.y, 0)
  }
})

test('a running high drop commits to a clear roll and ignores steering until recovery', () => {
  const slots = bindings(['RollLand', 'Roll', 'HardLand'])
  assert.deepEqual(slots, { rollLand: 'RollLand', dodge: 'Roll', hardLand: 'HardLand' })
  for (const fps of [30, 60, 120]) {
    const g = new Gym('drop')
    const dt = 1 / fps
    for (let i = 0; i < fps * 3 && g.state !== 'roll'; i++)
      g.advance(dt, dt * 0.875, Math.PI, 1, false, false, true)
    assert.equal(g.state, 'roll')
    assert.equal(g.y, 0)
    assert.equal(traversalPose(g, slots).clip, 'RollLand')
    const start = g.z
    let last = start
    for (let i = 0; i < fps && g.state === 'roll'; i++) {
      g.advance(dt, dt, 0, 1, true, false, true)
      assert.ok(g.z <= last)
      last = g.z
    }
    assert.ok(start - g.z > 1)
    assert.equal(g.state, 'ground')
    assert.equal(g.landing, null)
  }
})

test('no roll on a short drop, low momentum, a blocked path or without an enabled clip', () => {
  for (const reason of ['low', 'slow', 'wall', 'gap', 'disabled', 'missing']) {
    const blocks = [{ x: 0, z: 0, width: 2, depth: 1, height: reason === 'low' ? 0.5 : 1.55 }]
    if (reason === 'wall') blocks.push({ x: 0, z: -2.45, width: 2, depth: 0.2, height: 1.8 })
    if (reason === 'gap') {
      blocks[0].height = 2.1
      blocks.push({ x: 0, z: -1.55, width: 2, depth: 1.7, height: 0.55 })
    }
    const g = new CharacterMotor({ blocks }, reason === 'disabled' ? { roll: 0 } : {})
    const amount = reason === 'slow' ? 0.54 : 1
    for (let i = 0; i < 320 && !g.landing; i++) {
      g.advance(
        1 / 60,
        (reason === 'slow' ? 0.23 : 0.8) / 60,
        Math.PI,
        amount,
        false,
        false,
        reason !== 'missing',
      )
    }
    assert.ok(g.landing, reason)
    assert.equal(g.state, 'ground', reason)
    assert.equal(traversalPose(g, map).clip, reason === 'low' ? 'Land' : 'HardLand', reason)
  }
})

test('a mesh named Forearm_L never masks the actual arm chain at a ledge', () => {
  const a = new Animation(
    [['Forearm_L', new Mesh(new BoxGeometry())]],
    [
      ['autorig', 'robot'],
      ['clip', 'Idle', 1],
      ['clip', 'Hang', 1],
    ].map((tuple, index) => ({ tuple, index })),
  )
  const g = new Gym('grab')
  for (let i = 0; i < 90 && g.state !== 'hang'; i++) g.tick(1 / 60, 0, -1 / 60, i === 48)
  for (let i = 0; i < 20; i++) g.tick(1 / 60, 0, 0)
  const c = new Controller(a, {}, 1)
  c.tick(0, { pressed: new Set(), move: [0, 0] })
  const animate = terrainAnimation(c, 1, new Vector3())
  animate(g, new Vector3(), new Vector3(), Math.PI, 1 / 60, 0)
  for (const side of ['_L', '_R']) {
    const hand = position(a.rig.get('hand' + side))
    assert.ok(Math.abs(hand.y + 0.5 + g.y - g.edge.height) < 0.035)
    assert.ok(Math.abs(hand.z - g.edge.span) < 0.025)
  }
})

test('the lead foot stays on an isolated step as weight transfers', () => {
  const a = new Animation(
    [['body', new Mesh(new BoxGeometry())]],
    [
      ['autorig', 'robot'],
      ['clip', 'Idle', 1],
      ['clip', 'StepUp', 0.38],
    ].map((tuple, index) => ({ tuple, index })),
  )
  const g = new Gym('step')
  const c = new Controller(a, {}, 1)
  const animate = terrainAnimation(c, 1, new Vector3())
  let count = 0,
    last
  for (let i = 0; i < 200; i++) {
    g.tick(1 / 120, 0, -1 / 120)
    if (g.state !== 'step') continue
    c.tick(1 / 120, { pressed: new Set(), move: [0, 0] })
    animate(g, new Vector3(), new Vector3(), Math.PI, 1 / 120, 0)
    const t = g.timer / g.edge.duration
    if (t > 0.34 && t < 0.6) {
      const f = position(a.rig.get('foot_L'))
      assert.ok(Math.abs(f.y + 0.5 + g.y - 0.09 - g.edge.height) < 0.001)
      if (last !== undefined) assert.ok(Math.abs(g.z - f.z - last) < 0.001)
      last = g.z - f.z
      count++
    }
  }
  assert.ok(count >= 10)
})
