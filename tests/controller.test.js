import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, BoxGeometry } from 'three'
import { Animation } from '../src/animation/animation.js'
import { bindings, input, Controller } from '../src/animation/controller.js'
import { checkBatch } from '../src/api/commands.js'
import { toolsFor } from '../src/api/webmcp.js'

const make = () => {
  const program = ['Idle', 'Walk', 'Run', 'Wave', 'Dodge', 'Attack', 'Interact'].flatMap(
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
      a: 'Jump',
      b: 'Roll',
      x: 'Punch',
      y: 'Use',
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
  const run = c.tick(0.1, read([], [1, 0, 0, 0]))
  assert.equal(c.current, 'Run')
  assert.ok(run > walk)
  assert.equal(c.tick(0.1, read([7, 6, 12])), run * 0.25)
  assert.deepEqual(read([], [0, 0, -1, 0]).orbit, [-1, 0])
  assert.equal(c.tick(0.1, key('KeyW', 'ShiftLeft')), run)
  assert.equal(c.tick(0.1, key()), 0)
  assert.equal(c.current, 'Idle')
})
test('crossfade, one-shot triggers, held buttons, keyboard and clip cycling', () => {
  const c = make()
  c.tick(0.2, key())
  c.tick(0.07, read([0]))
  assert.equal(c.current, 'Wave')
  assert.ok(Math.abs(c.animation.rig.get('body').position.y - 1.5) < 1e-6)
  c.tick(0.94, read([0]))
  c.tick(0.15, read([0, 13]))
  assert.equal(c.current, 'Walk')
  c.tick(0.1, key('KeyJ'))
  assert.equal(c.current, 'Attack')
  c.tick(0.1, key('KeyK'))
  assert.equal(c.current, 'Dodge')
  c.tick(0.1, key('KeyL'))
  assert.equal(c.current, 'Interact')
  c.tick(0.1, key('Space'))
  assert.equal(c.current, 'Wave')
  c.tick(0.1, read([5]))
  assert.equal(c.current, 'Idle')
  c.tick(0.1, read([4]))
  assert.equal(c.current, 'Interact')
  assert.equal(c.tick(0.2, read([4])), 0)
  assert.equal(c.current, 'Interact')
})
test('controller commands are transient single view commands', () => {
  assert.throws(() => checkBatch([['controller']]), /mm_view/)
  assert.throws(() => checkBatch([['controller'], ['stop']], true), /alone/)
  const [, , view] = toolsFor((msg) => msg, '## Start\nTest')
  for (const command of [['controller'], ['controller', { a: 'Wave' }], ['controller', false]])
    assert.deepEqual(view.execute({ commands: [command] }), command)
})

test('walk travel follows procedural stride and stick hysteresis prevents repeated switches', () => {
  const a = make().animation
  a.clip('Walk').walkSpeed = 1.6
  const controller = new Controller(a, {}, 6)
  assert.equal(controller.tick(1, key('KeyW')), 1.6)
  controller.tick(0.1, read([], [1, 0]))
  controller.tick(0.1, read([], [0.83, 0]))
  assert.equal(controller.current, 'Run')
  controller.tick(0.1, read([], [0.71, 0]))
  assert.equal(controller.current, 'Walk')
  controller.tick(0.1, read([], [0.83, 0]))
  assert.equal(controller.current, 'Walk')
  assert.equal(new Controller(a, { speed: 3 }, 6).tick(1, key('KeyW')), 3)
})
