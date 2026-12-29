import { rectangles, compactRecipe } from '../src/surface/sheets.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { readFileSync } from 'node:fs'
import { editProject } from '../src/scene/project.js'
import { instantiate } from '../src/scene/runtime.js'
import { createHistory } from '../src/model/history.js'
import { checkBatch } from '../src/api/commands.js'
import { toolsFor } from '../src/api/webmcp.js'
import { input } from '../src/animation/controller.js'
import { catalog, configure } from '../src/scene/nodes.js'
import { Vehicle } from '../src/scene/vehicle.js'
import { Gym } from '../src/animation/gym.js'

const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
const initial = () => createHistory(() => 0).state
function edit(commands, state = initial()) {
  return editProject(
    state,
    checkBatch(structuredClone(commands)),
    commands.map((_, i) => i),
  )
}
const rig = [
  ['mesh', 'body', 'box'],
  ['clip', 'Idle', 1],
]
const demo = [
  ...rig,
  ['scene', 'Hero'],
  ['scene', 'Gym'],
  ['node', 'course'],
  ['add', 'course', 'gym'],
  ['scene', 'Demo'],
  ['instance', 'Gym', 'level'],
  ['node', 'player'],
  ['add', 'player', 'motor', { turn: 10, jump: 4, gravity: 5 }],
  ['node', 'pad', 'player'],
  ['add', 'pad', 'input', { deadzone: 0.3 }],
  ['instance', 'Hero', 'model', null, 'player'],
  ['add', 'model', 'animator'],
  ['node', 'pivot', 'player', [0, 0.2, 0]],
  ['add', 'pivot', 'orbit', { distance: 4 }],
]
function mount(def, parent) {
  if (def.motion?.length) return { clips: new Map([['Idle', 1]]), parent }
}
test('base components resolve to the right scene instance and live Three.js nodes', () => {
  const state = edit(demo)
  const g = instantiate(state, mount)
  assert.equal(g.actor.animation.parent.parent, g.body.object)
  assert.equal(g.course.object.parent.name, 'level')
  assert.equal(g.course.object.parent.parent, g.root)
  assert.equal(g.config.motor.turn, 10)
  assert.equal(g.config.orbit.distance, 4)
  assert.deepEqual(g.eye.toArray(), [0, 0.2, 0])
  assert.deepEqual(g.tree('level').nodes, [
    ['level', null, 'Gym'],
    ['level/course', 'level', null, 'gym'],
  ])
  assert.deepEqual(
    g.tree('player').nodes.map((r) => r[0]),
    ['player', 'pad', 'model', 'pivot'],
  )
  assert.deepEqual(input({ axes: [0, 0.25], buttons: [] }, new Set(), g.config.input).move, [0, 0])
  const course = new Gym('start', g.config.motor)
  course.tick(0.1, 0, 0, true, false)
  assert.ok(Math.abs(course.vy - 3.5) < 1e-6)
  const params = g.components('pad')
  params.input.deadzone = 0
  assert.equal(g.config.input.deadzone, 0.3)
})
test('scene recipe replays, reopens definitions and propagates edits across independent instances', () => {
  const state = edit([
    ...rig,
    ['scene', 'Hero'],
    ['scene', 'Duo'],
    ['instance', 'Hero', 'one'],
    ['instance', 'Hero', 'two', [2, 0, 0]],
  ])
  const updated = edit(
    [
      ['scene', 'Hero'],
      ['move', '.', [0, 2, 0]],
      ['scene', 'Duo'],
    ],
    state,
  )
  assert.deepEqual(updated.scenes.get('Hero').items[0].p, [0, 2, 0])
  assert.deepEqual(state.scenes.get('Hero').items[0].p, [0, 0, 0])
  const replay = edit([['clear'], ...updated.recipe])
  const g = instantiate(replay, mount)
  assert.equal(g.actors.length, 2)
  assert.notEqual(g.actors[0].animation, g.actors[1].animation)
  g.actors[0].object.position.x = 12
  assert.deepEqual(g.components('two').p, [2, 0, 0])
  assert.equal(edit([['clear']], state).scenes.size, 0)
})
test('scene history is atomic across graph edits, undo, redo, rejected switches and unload', () => {
  const history = createHistory((state) => {
    if (state.active) instantiate(state, mount)
    return 0
  })
  const run = (commands) => history.commit(edit(commands, history.state))
  run(demo)
  const old = history.state
  assert.throws(
    () =>
      run([
        ['add', 'pad', 'input', { deadzone: 0.1 }],
        ['scene', 'Hero'],
        ['instance', 'Demo', 'self'],
      ]),
    /#3 .*cycle/,
  )
  assert.throws(() => run([['instance', 'Other', 'bad']]), /Unknown scene/)
  assert.throws(() => run([['unload', 'Gym']]), /Used in Demo/)
  assert.throws(() => run([['add', 'pivot', 'orbit', { fov: 500 }]]), /Invalid orbit/)
  assert.throws(() => run([['remove', 'pivot']]), /needs orbit/)
  assert.equal(history.state, old)
  assert.equal(old.nodes.get('pad').components.input.deadzone, 0.3)
  run([
    ['remove', 'player'],
    ['unload', 'Hero'],
  ])
  assert.equal(history.state.nodes.size, 1)
  history.step('undo')
  assert.equal(history.state, old)
  assert.equal(history.state.nodes.size, 5)
  history.step('redo')
  assert.equal(history.state.scenes.size, 2)
})
test('native signals act once per transition, and leaving play restores node state', () => {
  const graph = instantiate(
    edit([
      ...demo,
      ['node', 'door'],
      ['node', 'zone'],
      ['add', 'zone', 'trigger', { radius: 2 }],
      ['on', 'zone', 'enter', ['move', 'door', [0, 3, 0]]],
      ['on', 'zone', 'exit', ['move', 'door', [0, -3, 0]]],
      ['on', 'player', 'jump', ['show', 'door', false]],
      ['on', 'player', 'land', ['show', 'door', true]],
    ]),
    mount,
  )
  const p = new Vector3()
  graph.update(p, 'ground', 'ground')
  graph.update(p, 'ground', 'air', true)
  assert.deepEqual(graph.components('door'), { p: [0, 3, 0], visible: false })
  graph.update(p.set(4, 0, 0), 'air', 'ground')
  assert.deepEqual(graph.components('door'), { p: [0, 0, 0], visible: true })
  graph.update(p.set(0, 0, 0), 'ground', 'air')
  graph.reset()
  assert.deepEqual(graph.components('door'), { p: [0, 0, 0], visible: true })
})
test('WebMCP scene help runs as one atomic batch and tree reads are scoped', async () => {
  let graph
  const [exec, query, view] = toolsFor((msg) => {
    if (msg[0] === 'tree' || msg[0] === 'components') return graph[msg[0]](msg[1])
    graph = instantiate(edit(msg.slice(0, -1), edit(rig)), mount)
  }, guide)
  const help = await query.execute({ op: 'help', topic: 'scenes' })
  await exec.execute(JSON.parse(help.match(/\x60{3}json\n(.*?)\n/)[1]))
  const [tree, player] = await query.execute({
    op: 'batch',
    queries: [
      { op: 'tree', id: 'player' },
      { op: 'components', id: 'player' },
    ],
  })
  assert.equal(tree.nodes.length, 1)
  assert.deepEqual(graph.config, configure('thirdPerson'))
  assert.deepEqual(player.motor, {
    slope: 45,
    turn: 16,
    jump: 3.15,
    gravity: 7.5,
    step: 0.24,
    mantle: 0.6,
    vault: 0.7,
    roll: 1.1,
  })
  assert.throws(() => view.execute({ commands: [['scene', 'test']] }), /mm_exec/)
})

test('WebMCP lists real controller expansions, units and limits', async () => {
  const [, query] = toolsFor(([op, id]) => {
    assert.equal(op, 'nodes')
    return catalog(id)
  }, guide)
  const nodes = (id) => query.execute({ op: 'nodes', id })
  const { controllers, base } = await nodes()
  assert.deepEqual(controllers, ['thirdPerson', 'firstPerson', 'fly', 'car'])
  for (const id of controllers) {
    const info = await nodes(id)
    const state = edit([
      ...rig,
      ['scene', 'Body'],
      ['scene', 'Game'],
      ['instance', 'Body', 'player'],
      info.use,
    ])
    const graph = instantiate(state, mount)
    assert.equal(graph.controls, id)
    assert.deepEqual(info.defaults, graph.config)
    for (const key of Object.keys(info.defaults)) assert.ok(base.includes(key))
  }
  for (const id of base) {
    const { defaults, ranges } = await nodes(id)
    for (const [k, [min, max]] of Object.entries(ranges ?? {})) {
      assert.ok(defaults[k] >= min && defaults[k] <= max)
      assert.throws(() => configure(id, { [k]: max + 1 }), /Invalid/)
    }
  }
  await assert.rejects(nodes('missing'), /Unknown component/)
})
test('extend presets with a separate pivot and swap between eye and orbit cameras', () => {
  const state = edit([
    ...rig,
    ['scene', 'Body'],
    ['scene', 'Game'],
    ['instance', 'Body', 'player'],
    ['add', 'player', 'firstPerson', { eyes: { height: 0.86 } }],
  ])
  const graph = instantiate(state, mount)
  assert.equal(graph.config.eyes.height, 0.86)
  const next = edit(
    [
      ['remove', 'player', 'eyes'],
      ['node', 'pivot', 'player', [0.5, 0, 0]],
      ['add', 'pivot', 'orbit', { fov: 67 }],
    ],
    state,
  )
  const after = instantiate(next, mount)
  assert.equal(after.config.orbit.fov, 67)
  assert.equal(after.controls, 'thirdPerson')
  assert.equal(after.eye.x, 0.5)
  assert.throws(() => edit([['add', 'player', 'car', { motor: {} }]], state), /nested/)
})
test('car accelerates, steers, brakes through zero before reversing and stops on command', () => {
  const car = new Vehicle(configure('car', { drive: { speed: 12 } }))
  const out = new Vector3()
  let yaw = Math.PI
  const step = (...keys) =>
    (yaw = car.step(0.1, input(null, new Set(keys), {}, true), null, yaw, null, out))
  for (let i = 0; i < 20; i++) step('KeyW')
  assert.equal(car.velocity, 12)
  assert.ok(out.z < 0)
  step('KeyW', 'KeyD')
  assert.ok(yaw < Math.PI && out.x > 0)
  for (let i = 0; i < 7; i++) step('KeyS')
  assert.equal(car.velocity, 0)
  step('KeyS')
  assert.ok(car.velocity < 0)
  step('Space')
  assert.equal(car.velocity, 0)
})
test('flight uses camera bearing, shoulder lift and boost independently', () => {
  const ship = new Vehicle(configure('fly', { flight: { response: 100 } }))
  const out = new Vector3()
  function step(...keys) {
    ship.step(1, input(null, new Set(keys), {}, true), null, 0, new Vector3(1, 0, 0), out)
  }
  step('KeyW')
  assert.equal(out.x, 8)
  step('KeyE')
  assert.equal(out.y, 8)
  step('KeyQ', 'ShiftLeft')
  assert.equal(out.y, -24)
  step()
  assert.equal(out.length(), 0)
})

test('clear respects earlier edits in the batch and removes prior scene definitions on replay', () => {
  const state = edit([...rig, ['scene', 'Robot']])
  const next = edit([['move', 'body', [1, 2, 3]], ['clear'], ['sphere', 'part']], state)
  assert.deepEqual(next.recipe, [['sphere', 'part']])
  assert.equal(next.scenes.size, 0)
  assert.equal(next.active, undefined)
  assert.deepEqual(edit(next.recipe).items, next.items)
  assert.deepEqual(state.items[0].p, [0, 0, 0])
})

test('atlas grids and pixel crops survive scene switches, clear, history and recipe replay', () => {
  const history = createHistory(() => 0)
  const model = edit([
    ['atlas', 'kit', 'sheet.png', 2, ['orange', null, 'vent', 'mark']],
    ['scene', 'A'],
    ['mesh', 'a', 'box'],
    ['map', 'a', '$kit.orange'],
    ['scene', 'B'],
    ['atlas', 'extras', 'sheet.png', { bolt: [1, 3, 7, 5] }],
  ])
  history.commit(model)
  assert.deepEqual(
    [...rectangles(model.sheets.get('kit'), 21, 10)],
    [
      ['orange', [0, 0, 11, 5]],
      ['vent', [0, 5, 11, 5]],
      ['mark', [11, 5, 10, 5]],
    ],
  )
  assert.throws(() => rectangles(model.sheets.get('extras'), 7, 10), /outside/)
  assert.deepEqual(edit(compactRecipe(model.recipe)).sheets, model.sheets)
  assert.throws(() => edit([['atlas', 'kit', 'other']], model), /unique/)
  assert.throws(() => edit([['atlas', 'a', 's', 2, ['x', 'x']]]), /duplicate/)
  assert.throws(() => edit([['atlas', 'a', 's', 2, ['x']]]), /complete/)
  history.commit(edit([['clear']], model))
  assert.equal(history.state.sheets.size, 0)
  history.step('undo')
  assert.equal(history.state.sheets.size, 2)
})

test('old recipes embed repeated bitmap data once across materials, masks, atlases and projects', () => {
  const path = 'data:image/png;base64,abc'
  const source = edit([
    ['atlas', 'img1', path, { logo: [0, 0, 2, 2] }],
    ['mesh', 'part', 'box'],
    ['mat', 'base', { map: path, orm: path }],
    ['layer', 'part', 'base', { mask: path }],
    ['map', 'part', path],
    ['project', 'part', [{ view: 'front', image: path }]],
  ])
  const recipe = compactRecipe(source.recipe)
  assert.equal(JSON.stringify(recipe).split(path).length, 2)
  assert.equal(source.palette.get('base').map, path)
  const restored = edit(recipe)
  assert.equal(restored.sheets.get('img1').path, path)
  assert.equal(restored.palette.get('base').map, '$img2.full')
  assert.deepEqual(compactRecipe(restored.recipe), recipe)
})

test('PBR guide cells share channels across paint, layers, projections and recipe replay', async () => {
  const [, query] = toolsFor((msg) => msg, guide)
  const text = await query.execute({ op: 'help', topic: 'pbr' })
  const { commands } = JSON.parse(text.split('```json')[1].split('```')[0])
  const state = edit([
    ['mesh', 'shell', 'box'],
    ...commands,
    ['scene', 'first'],
    ['scene', 'second'],
    ['mesh', 'arm', 'box'],
    ['layer', 'arm', '$kit.stripe', {}],
  ])
  assert.equal(
    state.scenes.get('first').palette.get('$kit.paint').roughnessMap,
    '$kit.paint.roughness',
  )
  assert.deepEqual(state.palette.get('$kit.stripe'), {
    map: '$kit.stripe',
    normalMap: '$kit.stripe.normal',
    roughnessMap: '$kit.stripe.roughness',
    metalnessMap: '$kit.stripe.metalness',
    normalScale: 0.65,
  })
  const replay = edit(compactRecipe(state.recipe))
  assert.deepEqual(replay.palette, state.palette)
  assert.deepEqual(replay.sheets, state.sheets)
  for (const bad of [
    { metalness: 'm' },
    { color: 'c', normal: 1 },
    { color: 'c', wrong: 'z' },
    { color: 'c', normalScale: 1 },
  ])
    assert.throws(() => edit([['atlas', 'a', bad]]), /#1/)
  assert.throws(() => edit([['paint', 'arm', '$kit.unknown']], state), /Unknown material/)
})

test('PBR shorthand resets old properties and disk paths compact once per bitmap', () => {
  const path = 'data:image/png;base64,abc'
  const state = edit([
    ['mat', 'metal', '#aa0000', 0.25, 1],
    ['pbr', 'metal', path, null, 'r', 0],
    ['atlas', 'kit', { color: path, normal: 'n' }],
  ])
  assert.deepEqual(state.palette.get('metal'), { map: path, roughnessMap: 'r', metalness: 0 })
  const recipe = compactRecipe(state.recipe)
  assert.equal(JSON.stringify(recipe).split(path).length, 2)
  const restored = edit(recipe)
  assert.equal(restored.sheets.get('kit').path, path)
  assert.deepEqual(compactRecipe(restored.recipe), recipe)
})

test('dot follows the last edit across project commands only within its batch and scene', () => {
  const first = edit([
    ['mesh', 'a', 'box'],
    ['mesh', 'b', 'box'],
    ['move', 'a', [1, 0, 0]],
    ['asset', { triangles: 24 }],
    ['sub', '.', 1],
    ['atlas', 'sheet', './sheet.png'],
    ['mat', 'red', '#ff0000'],
    ['atlas', 'second', './second.png'],
    ['paint', '.', 'red'],
  ])
  assert.equal(first.items[0].sub, 1)
  assert.equal(first.items[0].mat, 'red')
  assert.equal(first.items[1].mat, undefined)
  assert.deepEqual(edit(first.recipe).items, first.items)
  const next = edit(
    [
      ['scale', '.', 2],
      ['scene', 'A'],
      ['scene', 'B'],
      ['mesh', 'x', 'box'],
      ['scene', 'A'],
      ['move', '.', [0, 1, 0]],
    ],
    first,
  )
  assert.deepEqual(next.items[1].s, [2, 2, 2])
  assert.deepEqual(next.items[1].p, [0, 1, 0])
  assert.deepEqual(edit(next.recipe).items, next.items)
})
