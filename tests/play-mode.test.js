import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { Animation } from '../src/animation/animation.js'
import { createPlayMode } from '../src/viewport/play-mode.js'

// Drive the actual viewport controller with a standard-layout pad and frame clock.
test('gamepad Start, sticks, action, disconnection, remap and exit restore scene and camera', (t) => {
  const frames = []
  const elements = Object.fromEntries(
    ['#controller', '#playing', 'dialog'].map((key) => [
      key,
      Object.assign(new EventTarget(), { setAttribute() {} }),
    ]),
  )
  const pad = {
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
  }
  let clock = 0,
    layout = 'quad'
  const globals = {
    window: new EventTarget(),
    document: { hasFocus: () => true, querySelector: (key) => elements[key] },
    requestAnimationFrame: (cb) => frames.push(cb),
    performance: { now: () => clock },
    navigator: { getGamepads: () => [null, pad] },
  }
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old)
      else delete globalThis[name]
    })
  }
  const motion = [
    ['clip', 'Idle', 1],
    ['clip', 'Walk', 1],
    ['clip', 'Wave', 1],
    [
      'keys',
      'body',
      'py',
      [
        [0, 0],
        [1, 1],
      ],
    ],
  ]
  const a = new Animation(
    [['body', new Mesh(new BoxGeometry())]],
    motion.map((tuple, index) => ({ tuple, index })),
  )
  const world = new Group()
  world.add(a.rig.root)
  a.sample('Wave', 0.4)
  const camera = new PerspectiveCamera(45, 1)
  camera.position.set(1, 2, 3)
  const target = new Vector3(1, 1, 1)
  const mode = createPlayMode({
    views: [{ camera, target }],
    world,
    layout: (key) => (layout = key),
    status: () => ({ view: layout }),
    invalidate() {},
    animation: () => a,
    resume() {},
  })
  const tick = () => {
    clock += 50
    mode.tick()
  }
  pad.buttons[9].pressed = true
  frames.shift()()
  tick()
  assert.equal(layout, 'perspective')
  assert.equal(mode.info().clip, 'Idle')
  pad.buttons[9].pressed = false
  pad.axes = [0.6, 0, 1, 0]
  const eye = camera.position.clone().sub(target)
  tick()
  assert.equal(mode.info().clip, 'Walk')
  assert.ok(world.position.length() > 0)
  assert.ok(eye.distanceTo(camera.position.clone().sub(target)) > 0.01)
  pad.buttons[0].pressed = true
  tick()
  assert.equal(mode.info().clip, 'Wave')
  pad.connected = false
  window.dispatchEvent(new Event('gamepaddisconnected'))
  tick()
  assert.equal(mode.info().gamepad, false)
  assert.throws(() => mode.start({ x: 'Missing' }), /Unknown clip/)
  assert.equal(mode.info().clip, 'Wave')
  mode.start({ x: 'Wave', speed: 2 })
  assert.equal(mode.info().mapping.x, 'Wave')
  pad.connected = true
  pad.buttons[9].pressed = true
  tick()
  assert.equal(mode.info(), null)
  assert.equal(layout, 'quad')
  assert.deepEqual(camera.position.toArray(), [1, 2, 3])
  assert.deepEqual(target.toArray(), [1, 1, 1])
  assert.equal(world.position.length(), 0)
  assert.equal(world.rotation.y, 0)
  assert.equal(a.pose(['body']).body.p[1], 0.4)
})
