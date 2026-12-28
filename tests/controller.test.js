import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, BoxGeometry } from 'three'
import { Animation } from '../src/animation/animation.js'
import { bindings, input, Controller } from '../src/animation/controller.js'
import { checkBatch } from '../src/api/commands.js'
import { toolsFor } from '../src/api/webmcp.js'

const make = (...extra) => {
  const program = ['Idle', 'Walk', 'Run', 'Wave', 'Dodge', 'Attack', 'Interact', ...extra].flatMap(
    (name, i) => [
      ['clip', name, 1, 'loop'],
      ['keys', 'body', 'py', [[0, i]]],
    ],
  )
  const a = new Animation(
    [['body', new Mesh(new BoxGeometry())]],
    program.map((tuple, index) => ({ tuple, index })),
  )
  return new Controller(a, {}, 2)
}
const pad = (buttons = [], axes = [0, 0, 0, 0]) => ({
  mapping: 'standard',
  connected: true,
  axes,
  buttons: Array.from({ length: 16 }, (_, i) => ({
    pressed: buttons.includes(i),
    value: +buttons.includes(i),
  })),
})
const read = (buttons, axes) => input(pad(buttons, axes), new Set())
const key = (...codes) => input(null, new Set(codes))

test('action defaults use available clips, aliases and explicit overrides', () => {
  assert.deepEqual(bindings(['Idle', 'Walk', 'Wave']), { idle: 'Idle', walk: 'Walk', a: 'Wave' })
  assert.deepEqual(
    bindings(['Bot_Idle01', 'Walking', 'Run_Forward', 'Jump', 'Roll', 'Punch', 'Use']),
    {
      idle: 'Bot_Idle01',
      walk: 'Walking',
      run: 'Run_Forward',
      a: 'Use',
      b: 'Jump',
      dodge: 'Roll',
      x: 'Punch',
    },
  )
  assert.deepEqual(bindings(['Idle', 'Wave', 'Dance'], { a: 'Dance', x: 'Wave', b: null }), {
    idle: 'Idle',
    a: 'Dance',
    x: 'Wave',
    b: null,
  })
  assert.throws(() => bindings(['Idle'], { a: 'Unknown' }), /Unknown clip/)
  assert.throws(() => bindings(['Idle'], { speed: -1 }), /speed/)
  assert.throws(() => bindings([]), /clip/)
})
test('stick dead zone, analog speed, sprint, slow motion and orbit input', () => {
  const c = make()
  assert.equal(c.tick(0.1, read([], [0.1, -0.05, 0, 0])), 0)
  assert.equal(c.current, 'Idle')
  const walk = c.tick(0.1, read([], [0.44, 0, 0, 0]))
  assert.equal(c.current, 'Walk')
  assert.ok(walk > 0 && walk < c.speed * 0.1)
  const run = c.tick(1, read([], [0, -1]))
  assert.equal(c.current, 'Run')
  assert.ok(run > walk * 10)
  assert.equal(c.tick(1, read([7], [0, -1])), run * 0.25)
  assert.deepEqual(read([], [0, 0, -1, 0]).orbit, [-1, 0])
  assert.equal(c.tick(1, key('KeyW', 'ShiftLeft')), run)
  assert.equal(c.tick(1, key()), 0)
  assert.equal(c.current, 'Idle')
})
test('crossfade, one-shot triggers, held buttons, keyboard and clip cycling', () => {
  const c = make('Jump', 'StrongAttack')
  c.tick(0.2, key())
  c.tick(0.07, read([0]))
  assert.equal(c.current, 'Interact')
  assert.ok(Math.abs(c.animation.rig.get('body').position.y - 3) < 1e-6)
  c.tick(0.94, read([0]))
  c.tick(0.15, read([0, 13]))
  assert.equal(c.current, 'Walk')
  for (const [code, clip] of [
    ['KeyJ', 'Attack'],
    ['KeyK', 'Dodge'],
    ['KeyL', 'StrongAttack'],
    ['Space', 'Jump'],
    ['KeyE', 'Interact'],
  ]) {
    c.tick(0.1, key(code))
    assert.equal(c.current, clip)
  }
  c.tick(0.1, read([5]))
  assert.equal(c.current, 'Idle')
  c.tick(0.1, read([4]))
  assert.equal(c.current, 'StrongAttack')
  assert.equal(c.tick(0.2, read([4])), 0)
  assert.equal(c.current, 'StrongAttack')
  assert.ok(Math.abs(c.time - 0.3) < 1e-6)
})
test('controller commands are transient single view commands', () => {
  assert.throws(() => checkBatch([['controller']]), /mm_view/)
  assert.throws(() => checkBatch([['controller'], ['stop']], true), /alone/)
  const [, , view] = toolsFor((msg) => msg, '## Start\nTest')
  for (const command of [['controller'], ['controller', { a: 'Wave' }], ['controller', false]])
    assert.deepEqual(view.execute({ commands: [command] }), command)
})

test('walk travel follows procedural stride unless speed is overridden', () => {
  const a = make().animation
  a.clip('Walk').walkSpeed = 1.6
  const controller = new Controller(a, {}, 6)
  assert.equal(controller.tick(1, key('KeyW')), 1.6)
  assert.equal(new Controller(a, { speed: 3 }, 6).tick(1, key('KeyW')), 3)
})

test('backpedal reverses the gait continuously unless a dedicated clip exists', () => {
  const c = make()
  const step = c.tick(0.25, key('KeyF', 'KeyW'))
  assert.equal(c.tick(0.5, key('KeyF', 'KeyS', 'ShiftLeft')), 2 * step)
  assert.equal(c.current, 'Walk')
  assert.equal(c.time, 0.75)
  c.tick(0.125, key('KeyF', 'KeyW'))
  assert.equal(c.time, 0.875)
  const custom = make('WalkBack')
  custom.tick(0.25, read([6], [0.7, 0.7]))
  assert.equal(custom.current, 'WalkBack')
  assert.equal(custom.time, 0.25)
  custom.tick(0.1, read([6], [0.83, 0.55]))
  assert.equal(custom.current, 'WalkBack')
  custom.tick(0.5, read([], [0, -1]))
  assert.equal(custom.current, 'Run')
})

test('lateral input uses side clips or walks at a steady speed without sprinting', () => {
  const c = make('StrafeLeft', 'Strafe_R')
  assert.equal(c.tick(1, read([6, 0], [-1, 0])), c.speed)
  assert.equal(c.current, 'StrafeLeft')
  c.tick(0.1, key('KeyF', 'KeyD'))
  assert.equal(c.current, 'Strafe_R')
  c.tick(0.1, read([6, 14]))
  assert.equal(c.current, 'StrafeLeft')
  const fallback = make()
  fallback.tick(0.1, read([6], [1, 0]))
  assert.equal(fallback.current, 'Walk')
})

test('procedural strafing redirects leg swing only during Play Mode', () => {
  const program = [
    ['autorig', 'robot'],
    ['clip', 'Walk', 1, 'loop'],
    ['walk', '', 0.4],
  ]
  const a = new Animation(
    [['body', new Mesh(new BoxGeometry())]],
    program.map((tuple, index) => ({ tuple, index })),
  )
  const leg = a.rig.get('leg_L'),
    foot = a.rig.get('foot_L')
  a.sample('Walk', 0.25)
  const swing = leg.rotation.x
  assert.ok(swing > 0)
  for (const x of [-1, 1]) {
    new Controller(a, {}, 1).tick(0.25, read([6], [x, 0]))
    assert.ok(Math.abs(leg.rotation.x) < 1e-6)
    assert.ok(Math.abs(leg.rotation.z - swing * (x + 1) * 0.5) < 1e-6)
    assert.ok(Math.abs(leg.rotation.z + foot.rotation.z) < 1e-6)
  }
  a.sample('Walk', 0.25)
  assert.equal(leg.rotation.x, swing)
  assert.ok(Math.abs(leg.rotation.z) < 1e-6)
})

test('third person shares foot phase and blends all three speeds without a threshold jump', () => {
  const a = make('Sprint').animation
  for (const [id, speed, duration] of [
    ['Walk', 1.6, 1],
    ['Run', 3.65, 0.68],
    ['Sprint', 5.8, 0.56],
  ]) {
    Object.assign(a.clip(id), { walkSpeed: speed, duration })
  }
  const c = new Controller(a, {}, 6)
  const seen = new Set()
  let prev = 0
  for (let i = 0; i < 100; i++) {
    const phase = c.phase
    const dist = c.tick(1 / 60, read([], [0, -1]))
    assert.ok(c.velocity >= prev && c.velocity - prev < 1)
    if (c.mix) {
      const [from, to, w] = c.mix
      seen.add(from + to)
      const length = (id) => (id === 'Idle' ? 0 : a.clip(id).duration * a.clip(id).walkSpeed)
      assert.ok(
        Math.abs(((c.phase - phase + 1) % 1) * (length(from) * (1 - w) + length(to) * w) - dist) <
          1e-6,
      )
      if (i > 10) {
        const value = (id) =>
          ['Idle', 'Walk', 'Run', 'Wave', 'Dodge', 'Attack', 'Interact', 'Sprint'].indexOf(id)
        assert.ok(
          Math.abs(a.rig.get('body').position.y - (value(from) * (1 - w) + value(to) * w)) < 1e-5,
        )
      }
    }
    prev = c.velocity
  }
  assert.deepEqual([...seen], ['IdleWalk', 'WalkRun', 'RunSprint'])
  assert.equal(c.current, 'Sprint')
  assert.ok(Math.abs(c.velocity - 5.8) < 1e-6)
  for (let i = 0; i < 80; i++) {
    c.tick(1 / 60, key())
    assert.ok(c.velocity <= prev)
    prev = c.velocity
  }
  assert.equal(c.current, 'Idle')
  assert.equal(c.velocity, 0)
})
test('focus accesses directional clips and dodge, leaving free movement camera relative', () => {
  const a = make('Jump', 'WalkBack', 'StrafeLeft', 'StrafeRight', 'StrongAttack').animation
  const c = new Controller(a, {}, 2)
  const tick = (buttons, axes) => c.tick(0.5, read(buttons, axes))
  tick([], [0, 1])
  assert.equal(c.current, 'Run')
  tick([6], [0, 1])
  assert.equal(c.current, 'WalkBack')
  tick([6], [-1, 0])
  assert.equal(c.current, 'StrafeLeft')
  tick([6, 1], [0, 0])
  assert.equal(c.current, 'Dodge')
  tick([1], [0, 0])
  assert.equal(c.current, 'Jump')
  tick([0], [0, 0])
  assert.equal(c.current, 'Interact')
  tick([2], [0, 0])
  assert.equal(c.current, 'Attack')
  tick([3], [0, 0])
  assert.equal(c.current, 'StrongAttack')
})

test('start samples idle before focus and slow steps retain live idle motion', () => {
  const a = make().animation
  a.rig.get('body').position.y = 7
  const c = new Controller(a, {}, 2)
  c.tick(0, key())
  assert.equal(a.rig.get('body').position.y, 0)
  c.tick(0.5, { pressed: new Set(), move: [0, -0.12] })
  assert.deepEqual(c.mix, ['Idle', 'Walk', 0.5])
  assert.ok(Math.abs(a.rig.get('body').position.y - 0.5) < 1e-6)
})

test('full stick reaches the fastest gait without south and a blocked motor stops the feet', () => {
  for (const extra of [[], ['Sprint']]) {
    const c = make(...extra)
    const walk = c.tick(1, read([], [0, -0.5]))
    assert.equal(c.tick(1, read([0], [0, -0.5])), walk)
    const fast = c.tick(1, read([], [0, -1]))
    assert.equal(c.current, extra[0] ?? 'Run')
    assert.ok(fast > walk)
    assert.equal(c.tick(1, read([0], [0, -1])), fast)
    const phase = c.phase
    const distance = c.tick(1 / 60, read([], [0, -1]))
    c.reconcile(distance, 0)
    assert.ok(Math.abs(phase - c.phase) < 1e-8)
    assert.equal(c.current, 'Idle')
  }
})

test('prefixed traversal clips resolve before generic land, roll, walk and grab aliases', () => {
  assert.deepEqual(bindings(['Bot_RollLand', 'Bot_Hard_Land', 'Bot_WalkBack', 'Bot_Ledge_Grab']), {
    rollLand: 'Bot_RollLand',
    hardLand: 'Bot_Hard_Land',
    back: 'Bot_WalkBack',
    hang: 'Bot_Ledge_Grab',
  })
})
