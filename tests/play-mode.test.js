import { createPlayer } from '../src/runtime/player.js'
import { generate } from '../src/terrain/field.js'
import { worldSurface } from '../src/terrain/world.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { Animation } from '../src/animation/animation.js'
import { editProject } from '../src/scene/project.js'
import { instantiate } from '../src/scene/runtime.js'
import { createPlayMode } from '../src/viewport/play-mode.js'

// Drive the actual viewport controller with a standard-layout pad and frame clock.
test('gamepad Start, sticks, action, disconnection, remap and exit restore scene and camera', (t) => {
  const frames = []
  const elements = Object.fromEntries(
    ['#controller', '#playing', '#keys'].map((key) => [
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
  let project
  const mode = createPlayMode({
    session: createPlayer,
    graph: () => project,
    views: [{ camera, target }],
    world,
    layout: (key) => (layout = key),
    status: () => ({ view: layout }),
    invalidate() {},
    animation: () => a,
    onExit() {},
  })
  const tick = () => {
    clock += 50
    mode.tick()
  }
  // Start pressed in a modal must not leak into Play, even if held on close.
  elements['dialog[open]'] = {}
  pad.buttons[9].pressed = true
  frames.shift()()
  delete elements['dialog[open]']
  frames.shift()()
  assert.equal(layout, 'quad')
  pad.buttons[9].pressed = false
  frames.shift()()
  pad.buttons[9].pressed = true
  frames.shift()()
  tick()
  assert.equal(layout, 'perspective')
  assert.equal(mode.info().clip, 'Idle')
  pad.buttons[9].pressed = false
  assert.throws(() => mode.start({ gym: 'missing' }), /Expected gym/)
  assert.equal(mode.info().gym.station, 'start')
  const behind = () => {
    const { facing, orbit } = mode.info()
    return Math.cos(((orbit - facing) * Math.PI) / 180) < -0.9999
  }
  assert.ok(behind())
  assert.equal(mode.info().controls, 'thirdPerson')
  for (const controls of ['classic', 'explore', 'other'])
    assert.throws(() => mode.start({ controls }), /thirdPerson/)
  for (const [x, z, facing] of [
    [0, 1, 0],
    [1, 0, 90],
    [-1, 0, -90],
    [1, -1, 135],
  ]) {
    mode.start()
    pad.axes = [x, z, 0, 0]
    for (let i = 0; i < 20; i++) tick()
    const info = mode.info()
    assert.ok(Math.cos(((info.facing - facing) * Math.PI) / 180) > 0.999)
    assert.ok(Math.abs(info.orbit) < 0.001)
    assert.ok(info.offset[0] * x + info.offset[2] * z > 0)
  }
  mode.start()
  pad.axes = [0, -1, 1, 0]
  for (let i = 0; i < 10; i++) tick()
  assert.ok(mode.info().offset[0] > 0.1)
  assert.ok(mode.info().orbit < -50)
  mode.start()
  pad.buttons[6].pressed = true
  pad.axes = [1, 0, 0, 0]
  for (let i = 0; i < 12; i++) tick()
  assert.equal(mode.info().facing, 180)
  assert.ok(mode.info().focus)
  assert.ok(mode.info().offset[0] > 0)
  pad.buttons[6].pressed = false
  for (const gym of [false, true]) {
    mode.start({ gym })
    assert.equal(mode.info().controls, 'thirdPerson')
    pad.buttons[6].pressed = true
    pad.axes = [0, 1, 0, 0]
    for (let i = 0; i < 20; i++) tick()
    assert.equal(mode.info().clip, 'Walk')
    assert.ok(mode.info().offset[2] > 0)
    assert.equal(mode.info().facing, 180)
    assert.ok(Math.abs(mode.info().orbit) < 1e-6)
    assert.ok(behind())
  }
  pad.buttons[6].pressed = false
  const elevation = camera.position.y - target.y
  pad.axes = [0, 0, 0, -1]
  tick()
  assert.ok(camera.position.y - target.y < elevation)
  pad.axes = [0, 0, 0, 1]
  tick()
  tick()
  assert.ok(camera.position.y - target.y > elevation)
  mode.start()
  // Orbit at rest must never rotate the rig or alter its position.
  pad.axes = [0, 0, 1, 0.3]
  for (let i = 0; i < 8; i++) tick()
  assert.ok(Math.abs(mode.info().orbit) > 30)
  assert.equal(mode.info().facing, 180)
  assert.deepEqual(mode.info().offset, [0, 0, 0])
  const idleOrbit = mode.info().orbit
  pad.axes = [0, 0, 0, 0]
  for (let i = 0; i < 30; i++) tick()
  assert.equal(mode.info().orbit, idleOrbit)
  // Orbit steers held movement on either stage. Releasing the right stick
  // leaves the camera bearing alone, even during sideways travel.
  for (const gym of [false, true]) {
    mode.start({ gym, controls: 'thirdPerson' })
    assert.equal(!!mode.info().gym, gym)
    pad.axes = [0, -1, 1, 0]
    for (let i = 0; i < 12; i++) tick()
    const { orbit, offset } = mode.info()
    assert.ok(orbit < -80 && offset[0] > 0.1 && offset[2] < 0)
    pad.axes = [1, 0, 0, 0]
    for (let i = 0; i < 20; i++) tick()
    assert.equal(mode.info().orbit, orbit)
    assert.ok(!behind())
    pad.buttons[6].pressed = true
    pad.axes = [0.7, 0.7, 0, 0]
    for (let i = 0; i < 12; i++) tick()
    assert.ok(behind())
    pad.buttons[6].pressed = false
  }
  mode.start()
  pad.axes = [0, 0, 0, 0]
  pad.buttons[8].pressed = true
  tick()
  assert.equal(mode.info().velocity, 0)
  assert.equal(mode.info().clip, 'Idle')
  const lane = mode.info().gym.station
  assert.notEqual(lane, 'start')
  tick()
  assert.equal(mode.info().gym.station, lane)
  pad.buttons[8].pressed = false
  mode.start({ gym: 'vault', speed: 2 })
  pad.axes = [0, -1, 0, 0]
  pad.buttons[1].pressed = true
  tick()
  assert.equal(mode.info().gym.state, 'air')
  pad.buttons[8].pressed = true
  tick()
  assert.equal(mode.info().gym.state, 'ground')
  assert.equal(mode.info().velocity, 0)
  assert.equal(mode.info().speed, 2)
  pad.buttons[1].pressed = pad.buttons[8].pressed = false
  mode.start({ gym: 'jump' })
  assert.equal(mode.info().gym.jump, 'b')
  pad.axes = [0, -1, 0, 0]
  pad.buttons[1].pressed = true
  tick()
  assert.equal(mode.info().gym.state, 'air')
  pad.buttons[1].pressed = false
  for (let i = 0; i < 17; i++) tick()
  assert.equal(mode.info().gym.state, 'ground')
  assert.equal(mode.info().offset[1], 0.3)
  // During a jump the same buttons control traversal and one-shot actions.
  const ledgeClips = ['Jump', 'Interact', 'Hang', 'Climb']
  for (const name of ledgeClips) a.clips.set(name, { ...a.clip('Wave'), name })
  mode.start({ gym: 'grab' })
  pad.buttons[1].pressed = true
  tick()
  assert.equal(mode.info().clip, 'Jump')
  pad.buttons[1].pressed = false
  pad.buttons[3].pressed = true
  tick()
  assert.equal(mode.info().clip, 'Jump')
  for (let i = 0; i < 12; i++) tick()
  assert.equal(mode.info().clip, 'Hang')
  pad.axes = [0, 0, 0, 0]
  pad.buttons[1].pressed = true
  tick()
  assert.equal(mode.info().clip, 'Climb')
  pad.buttons[1].pressed = false
  for (let i = 0; i < 12; i++) tick()
  assert.equal(mode.info().gym.state, 'ground')
  assert.equal(mode.info().clip, 'Idle')
  pad.buttons[3].pressed = false
  tick()
  pad.buttons[0].pressed = true
  tick()
  assert.equal(mode.info().clip, 'Interact')
  pad.buttons[0].pressed = false
  for (const name of ledgeClips) a.clips.delete(name)
  mode.start()
  pad.axes = [0.6, 0, 1, 0]
  const eye = camera.position.clone().sub(target)
  tick()
  assert.equal(mode.info().clip, 'Walk')
  assert.ok(world.position.length() > 0)
  assert.ok(eye.distanceTo(camera.position.clone().sub(target)) > 0.01)
  pad.axes = [0, 0, 0, 0]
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
  assert.equal(a.pose(['body']).body.p[1], 0)
  a.sample('Wave', 0.4)
  mode.start({ gym: false })
  mode.start(false)
  assert.equal(a.pose(['body']).body.p[1], 0.4)

  // The same viewport drives each authored controller. Keep siblings still,
  // honor camera settings, and restore the original player and view on exit.
  pad.buttons[9].pressed = pad.buttons[0].pressed = false
  document.createElement = () => ({
    getContext: () => ({
      scale() {},
      translate() {},
      fillRect() {},
      strokeRect() {},
      createRadialGradient: () => ({ addColorStop() {} }),
    }),
  })
  for (const name of ['thirdPerson', 'firstPerson', 'car', 'fly']) {
    const character = name.endsWith('Person')
    const commands = [
      ['scene', 'Model'],
      ['scene', 'Gym'],
      ['node', 'course'],
      ['add', 'course', 'gym'],
      ['scene', 'Level'],
      ['instance', 'Gym', 'level'],
      ['node', 'prop', null, [8, 0, 5]],
      ['instance', 'Model', 'player', [2, 0, 0]],
      ['add', 'player', name],
    ]
    const state = editProject(
      { items: [], recipe: [], palette: new Map() },
      commands,
      commands.map((_, i) => i),
    )
    project = instantiate(state, (def, parent) => {
      if (def === state.scenes.get('Model')) {
        if (character) {
          parent.add(a.rig.root)
          return a
        }
        parent.add(new Mesh(new BoxGeometry()))
      }
    })
    world.clear()
    world.add(project.root)
    const course = project.course.object
    assert.equal(course.children.length, 0)
    if (character) a.sample('Wave', 0.4)
    mode.start()
    assert.equal(course.children.length, 1)
    let disposed = false
    course.children[0].children[0].geometry.addEventListener('dispose', () => {
      disposed = true
    })
    assert.equal(mode.info().controls, name)
    assert.equal(project.body.object.visible, name !== 'firstPerson')
    assert.equal(camera.fov, name === 'firstPerson' ? 75 : 49)
    pad.axes = [0, -1, 0, 0]
    for (let i = 0; i < 5; i++) tick()
    assert.ok(project.body.object.position.z < 0)
    assert.deepEqual(project.components('prop').p, [8, 0, 5])
    assert.equal(world.position.length(), 0)
    if (character) {
      window.closest = () => null
      window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Escape' }))
      assert.equal(a.pose(['body']).body.p[1], 0)
    } else mode.start(false)
    assert.equal(mode.active, false)
    assert.equal(disposed, true)
    assert.equal(course.children.length, 0)
    mode.start()
    assert.equal(course.children.length, 1)
    mode.exit()
    assert.equal(course.children.length, 0)
    assert.equal(project.body.object.visible, true)
    assert.deepEqual(project.components('player').p, [2, 0, 0])
    assert.deepEqual(camera.position.toArray(), [1, 2, 3])
    assert.equal(camera.fov, 45)
  }
  for (const authored of [false, true]) {
    const rows = [
      ['scene', 'Level'],
      ['node', 'ground'],
      ['add', 'ground', 'terrain', { size: 32 }],
      ['stamp', 'ground', 'base', { at: [0, 0], radius: 7, level: 2 }],
    ]
    if (authored) rows.push(['node', 'player', null, [1, 0, 0]], ['add', 'player', 'firstPerson'])
    const state = editProject(
      { items: [], recipe: [], palette: new Map() },
      rows,
      rows.map((_, i) => i),
    )
    project = instantiate(state, () => null)
    const { entry } = project.land
    project.ground = worldSurface(generate(entry.components.terrain, entry.stamp), project)
    world.clear()
    world.add(project.root)
    const tree = project.tree()
    mode.refresh()
    assert.equal(elements['#controller'].hidden, false)
    pad.axes = [0, 0, 0, 0]
    mode.start()
    assert.equal(mode.info().player, authored ? 'player' : '@visitor')
    assert.deepEqual(mode.info().terrain.position, [authored ? 1 : 0, 2.9, 0])
    pad.buttons[1].pressed = true
    tick()
    assert.equal(mode.info().terrain.state, 'air')
    pad.buttons[1].pressed = false
    for (let i = 0; i < 30; i++) tick()
    assert.equal(mode.info().terrain.state, 'ground')
    pad.axes = [0, -1, 0, 0]
    tick()
    assert.ok(mode.info().terrain.position[2] < 0)
    mode.exit()
    assert.deepEqual(project.tree(), tree)
    if (authored) assert.deepEqual(project.components('player').p, [1, 0, 0])
    assert.deepEqual(camera.position.toArray(), [1, 2, 3])
    assert.equal(layout, 'quad')
  }
})
