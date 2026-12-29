import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AnimationMixer, BoxGeometry, Mesh, Vector3 } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { checkBatch, createHelp } from '../src/api/commands.js'
import { apply } from '../src/model/model.js'
import { createHistory } from '../src/model/history.js'
import { Animation } from '../src/animation/animation.js'
import { bake, exportScene } from '../src/animation/bake.js'
import { diagnose, inspectMotion } from '../src/animation/inspect.js'
import { position } from '../src/animation/rig.js'
import { toolsFor } from '../src/api/webmcp.js'

const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
function box(x = 0, y = 0, z = 0) {
  const mesh = new Mesh(new BoxGeometry())
  mesh.position.set(x, y, z)
  return mesh
}
const program = (commands) => checkBatch(commands).map((tuple, index) => ({ tuple, index }))
const run = (commands, sources = [['part', box()]]) => new Animation(sources, program(commands))
const at = (a, id, clip, time) => inspectMotion(a, 'pose', { id, clip, time })[id]
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} != ${b}`)
const chain = [
  ['bone', 'base', null, [0, 0, 0]],
  ['bone', 'mid', 'base', [1, 0, 0]],
  ['bone', 'tip', 'mid', [2, 0, 0]],
]

test('pivot and FK preserve rest placement, queries and bakes restore the playhead', () => {
  const a = run(
    [
      ['pivot', 'part', [0, 0, 0]],
      ['clip', 'Wave', 1],
      [
        'keys',
        'part',
        'rz',
        [
          [0, 0],
          [1, 90],
        ],
        'smooth',
      ],
    ],
    [['part', box(2)]],
  )
  const p = () => position(a.rig.meshes.get('part'))
  close(p().x, 2)
  a.sample('Wave', 1)
  close(p().y, 2)
  close(at(a, 'part', 'Wave', 0.25).r[2], 14.0625)
  bake(a)
  close(p().y, 2)
  assert.throws(() => a.sample('Wave', 1.1), /outside/)
  assert.throws(() => run([...chain, ['parent', 'base', 'tip']]), /#4.*cycle/)
  assert.throws(
    () =>
      run([
        ['clip', 'Move', 1],
        [
          'keys',
          'part',
          'py',
          [
            [1, 2],
            [0, 1],
          ],
        ],
      ]),
    /#2.*increasing/,
  )
})

test('IK, pole override, grabbing after solving, reach and limits', () => {
  const a = run([
    ...chain,
    ['clip', 'Pick', 1],
    ['ik', 'base', 'tip', [1, 1, 0]],
    ['pole', 'base', [0, 0, 1]],
    ['grab', 'part', 'tip', 0.5],
    ['clip', 'Reach', 1],
    ['reach', 'base', 'tip', [0, 2, 0]],
    ['clip', 'Clamp', 1],
    ['keys', 'mid', 'rx', [[0, 50]]],
    ['limit', 'mid', 'x', -20, 20],
    ['clip', 'Far', 1],
    ['ik', 'base', 'tip', [8, 0, 0]],
  ])
  assert.deepEqual(at(a, 'part', 'Pick', 0.4).world, [0, 0, 0])
  assert.deepEqual(at(a, 'part', 'Pick', 0.5).world, [1, 1, 0])
  assert.ok(at(a, 'mid', 'Pick', 0).world[2] > 0.6)
  assert.deepEqual(at(a, 'tip', 'Reach', 0).world, [2, 0, 0])
  assert.deepEqual(at(a, 'tip', 'Reach', 1).world, [0, 2, 0])
  assert.equal(at(a, 'mid', 'Clamp', 0.4).r[0], 20)
  assert.deepEqual(diagnose(a, 'Clamp').jointLimitViolations, ['mid'])
  assert.deepEqual(diagnose(a, 'Far').unreachableTargets, ['tip'])
  const long = run([
    ...chain,
    ['bone', 'end', 'tip', [3, 0, 0]],
    ['clip', 'Long', 1],
    ['ik', 'base', 'end', [1, 2, 0]],
  ])
  assert.deepEqual(diagnose(long, 'Long').unreachableTargets, [])
})

test('poses mirror, blend, retarget, replace and drop', () => {
  const a = run([
    ['bone', 'arm_L', null, [1, 0, 0]],
    ['bone', 'arm_R', null, [-1, 0, 0]],
    ['pose', 'up', { arm_L: { p: [1, 0, 0], r: [0, 0, 30] } }],
    ['flip', 'up', 'other'],
    ['clip', 'Raise', 1],
    [
      'poses',
      [
        [0, 'up'],
        [1, 'other'],
      ],
    ],
    ['clip', 'Still', 1],
    ['mix', 'Half', 'Raise', 'Still', 0.5],
    ['retarget', 'Raise', 'Tiny', { arm_L: 'arm_R', arm_R: 'arm_L' }, 0.3],
    ['clip', 'Tiny'],
    ['keys', 'arm_R', 'py', [[0, 2]]],
    ['clip', 'Temp', 2],
    ['drop', 'Temp'],
  ])
  assert.equal(a.clips.size, 4)
  assert.equal(at(a, 'arm_R', 'Raise', 1).r[2], -30)
  close(at(a, 'arm_L', 'Half', 0).r[2], 15)
  assert.deepEqual(at(a, 'arm_R', 'Tiny', 0).p, [0.3, 2, 0])
})

test('procedural drivers, attachment, pin, copy and follow use local or world space as specified', () => {
  const a = run([
    ...chain,
    ['clip', 'Move', 1],
    [
      'path',
      'base',
      [
        [0, 0, 0],
        [0, 2, 0],
      ],
    ],
    ['spin', 'mid', 'y', 90],
    ['follow', 'part', 'base', [1, 2, 3]],
    ['copyrot', 'part', 'mid', 0.5],
    ['clip', 'Hold', 1],
    ['pin', 'base', [0, 0, 2]],
    ['attach', 'part', 'tip', [0, 1, 0]],
    ['clip', 'Jump', 1],
    ['bounce', 'part', 'py', 2, 1],
    ['spring', 'part', 'px', 1, 1, 2],
    ['sine', 'part', 'rz', 10, 1],
    ['clip', 'Aim', 1],
    ['distance', 'part', 'tip', 1],
    ['lookat', 'part', 'tip'],
  ])
  assert.deepEqual(at(a, 'part', 'Move', 1).world, [1, 4, 3])
  close(at(a, 'part', 'Move', 1).r[1], 45)
  assert.deepEqual(at(a, 'part', 'Hold', 0).world, [2, 1, 2])
  close(at(a, 'part', 'Jump', 0.25).p[0], Math.exp(-0.5))
  close(at(a, 'part', 'Jump', 0.25).r[2], 10)
  close(at(a, 'part', 'Jump', 0.5).p[1], 2)
  assert.deepEqual(at(a, 'part', 'Aim', 0).world, [1, 0, 0])
})

test('templates, named mechanical parts, in-place gait and prefixed retargeting', () => {
  const a = run(
    [
      ['autorig', 'robot'],
      ['clip', 'Walk', 1, 'loop'],
      ['walk', '', 0.4, 1],
    ],
    [
      ['Forearm_L', box(2)],
      ['Ear_L', box(1)],
      ['Shoulder_L', box(0.75)],
    ],
  )
  assert.equal(a.rig.parents.get('Forearm_L'), 'elbow_L')
  assert.equal(a.rig.parents.get('Ear_L'), 'head')
  assert.equal(a.rig.origins.get('arm_L').x, 0.75)
  assert.equal(diagnose(a, 'Walk').loopError, 0)
  for (const name of ['humanoid', 'quadruped', 'bird', 'chain']) {
    const b = run([['autorig', name]])
    assert.ok(b.rig.meshes.get('part').isSkinnedMesh)
  }
  const b = run([
    ['autorig', 'chain', { prefix: 'a_', bind: 'none' }],
    ['autorig', 'chain', { prefix: 'b_', bind: 'none' }],
    ['clip', 'A', 1],
    ['spin', 'a_link0', 'z', 30],
    ['retarget', 'A', 'B', ['a_', 'b_']],
  ])
  close(at(b, 'b_link0', 'B', 1).r[2], 30)
})

test('contact diagnostics detect drift and penetration, then verify fixes', () => {
  const rows = [
    ...chain,
    ['clip', 'A', 1],
    [
      'keys',
      'base',
      'p',
      [
        [0, [0, 0, 0]],
        [1, [0.1, -0.2, 0]],
      ],
    ],
  ]
  const before = diagnose(run(rows), 'A', { feet: ['tip'] })
  close(before.footSliding, 0.1)
  close(before.groundPenetration, 0.2)
  const after = run([...rows, ['fix', 'ground', 'base', { feet: ['tip'] }], ['fix', 'loop', 0.2]])
  assert.equal(diagnose(after, 'A', { feet: ['tip'] }).groundPenetration, 0)
  assert.equal(diagnose(after, 'A').loopError, 0)
  const held = run([
    ...rows,
    ['fix', 'slide', 'tip', { root: 'base', start: 0, end: 1, point: [1, 0, 0] }],
  ])
  assert.equal(diagnose(held, 'A', { feet: ['tip'] }).footSliding, 0)
})

test('history and recipe replay include motion, unrig preserves parts, clear resets both', () => {
  const h = createHistory(({ motion, items }) => {
    if (motion?.length)
      new Animation(
        items.map((o) => [o.id, box()]),
        motion,
      )
    return 0
  })
  const edit = (commands) =>
    h.commit(apply(h.state.items, checkBatch(commands), undefined, undefined, h.state.motion))
  edit([
    ['mesh', 'p', 'box'],
    ['clip', 'A', 1],
    ['spin', 'p', 'y', 90],
  ])
  assert.throws(() => edit([['parent', 'p', 'missing']]), /missing/)
  assert.equal(h.counts().undo, 1)
  edit([['unrig']])
  assert.equal(h.state.motion.length, 0)
  assert.equal(h.state.items.length, 1)
  h.step('undo')
  assert.equal(h.state.motion.length, 2)
  h.step('redo')
  edit([['clear']])
  assert.deepEqual(h.state.items, [])
  assert.deepEqual(h.state.motion, [])
})

test('WebMCP motion examples compile, queries are routed and playback batches in preview', async () => {
  for (const topic of ['animation', 'ik', 'deformation']) {
    const { commands } = JSON.parse(
      createHelp(guide).read(topic).split('```json')[1].split('```')[0],
    )
    const { items, motion } = apply([], checkBatch(commands).slice(0, -1))
    const a = new Animation(
      items.map((o) => [o.id, box()]),
      motion,
    )
    assert.equal(bake(a).length, 1)
  }
  const seen = []
  const [, q, v] = toolsFor((msg) => seen.push(msg), guide)
  await q.execute({ op: 'pose', clip: 'A', time: 0.25, id: 'head' })
  assert.equal(seen[0][1].time, 0.25)
  v.execute({ commands: [['sheet', 'A', 4, 'front']] })
  assert.deepEqual(seen[1], ['sheet', 'A', 4, 'front'])
  assert.throws(() => checkBatch([['play', 'A']]), /mm_view/)
  assert.doesNotThrow(() => checkBatch([['pause'], ['stop']], true))
})

const motion = [
  ...chain,
  ['skin', 'part', '*'],
  ['weights', 'part', '*', { base: 1, mid: 3 }],
  ['morph', 'part', 'lift', [[0, 0, 1, 0]]],
  ['clip', 'Bend', 1],
  [
    'keys',
    'mid',
    'rz',
    [
      [0, 0],
      [1, 90],
    ],
  ],
  [
    'keys',
    'part',
    'm:lift',
    [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
  ],
  ['clip', 'Spin', 1],
  ['spin', 'base', 'y', 360],
]
test('skin weights normalize, field groups bind, invalid skeletons and selections fail', () => {
  const a = run(motion)
  assert.deepEqual(inspectMotion(a, 'weights', { id: 'part', ids: [0] }), [
    [0, { base: 0.25, mid: 0.75 }],
  ])
  assert.throws(() => run([...motion, ['weights', 'part', [500], { mid: 1 }]]), /indices/)
  assert.throws(
    () => run([...chain, ['bone', 'other', null, [1, 1, 0]], ['skin', 'part', '*']]),
    /hierarchy/,
  )
  const field = run([...chain, ['skin', '@main', '*']], [['@main', box()]])
  assert.equal(field.rig.meshes.get('@main').skeleton.bones.length, 3)
})

test('baking preserves subframe steps, full revolutions and reduces linear keys', () => {
  const a = run([
    ['clip', 'A', 1],
    [
      'keys',
      'part',
      'px',
      [
        [0, 0],
        [1, 1],
      ],
    ],
    [
      'keys',
      'part',
      'sy',
      [
        [0, 1],
        [0.423, 2],
      ],
      'step',
    ],
    ['spin', 'part', 'z', 360],
  ])
  const [clip] = bake(a)
  const track = (name) => clip.tracks.find((t) => t.name.endsWith(name))
  assert.equal(track('position').times.length, 2)
  assert.ok(track('quaternion').times.length >= 3)
  assert.ok(track('scale').times.some((t) => t === Math.fround(0.423)))
})

test('mix baking preserves normalized step events between grid samples', () => {
  const a = run([
    ['clip', 'Quick', 1],
    [
      'keys',
      'part',
      'px',
      [
        [0, 0],
        [0.423, 2],
      ],
      'step',
    ],
    ['clip', 'Hold', 2],
    ['mix', 'Both', 'Quick', 'Hold', 0.5],
  ])
  const track = bake(a).at(-1).tracks[0]
  assert.ok(track.times.some((t) => t === Math.fround(0.846)))
  close(track.createInterpolant().evaluate(0.845)[0], 0)
  close(track.createInterpolant().evaluate(0.847)[0], 1)
})

// The browser exporter uses FileReader and the loader reports progress on data URIs.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((data) => {
      this.result = data
      this.onloadend?.()
    })
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((data) => {
      this.result = 'data:application/octet-stream;base64,' + Buffer.from(data).toString('base64')
      this.onloadend?.()
    })
  }
}
globalThis.ProgressEvent ??= class {
  constructor(type, values) {
    Object.assign(this, values, { type })
  }
}
for (const binary of [false, true])
  test(`${binary ? 'GLB' : 'glTF'} round-trip plays skin and morph together without recipe data`, async () => {
    const a = run(motion)
    a.sample('Bend', 0.5)
    const point = (mesh) => mesh.getVertexPosition(0, new Vector3())
    const expected = point(a.rig.meshes.get('part'))
    const result = await exportScene(
      new GLTFExporter(),
      null,
      a.rig.source,
      program(motion),
      binary,
    )
    const json = binary
      ? JSON.parse(Buffer.from(result, 20, new DataView(result).getUint32(12, true)).toString())
      : result
    assert.doesNotMatch(JSON.stringify(json), /recipe|\["clip",/)
    assert.deepEqual(
      json.animations.map((c) => c.name),
      ['Bend', 'Spin'],
    )
    assert.equal(json.skins.length, 1)
    const loaded = await new GLTFLoader().parseAsync(result, '')
    const mixer = new AnimationMixer(loaded.scene)
    mixer.clipAction(loaded.animations[0]).play()
    mixer.setTime(0.5)
    loaded.scene.updateMatrixWorld(true)
    const mesh = loaded.scene.getObjectByName('part')
    close(mesh.morphTargetInfluences[0], 1)
    close(point(mesh).distanceTo(expected), 0)
    close(point(a.rig.meshes.get('part')).distanceTo(expected), 0)
  })

test('retargeting preserves gait phase and scales travel on the destination rig', () => {
  const a = run([
    ['autorig', 'robot', { prefix: 'a_', bind: 'none' }],
    ['autorig', 'robot', { prefix: 'b_', bind: 'none' }],
    ['clip', 'Walk', 1, 'loop'],
    ['walk', 'a_', 0.2, 2],
    ['retarget', 'Walk', 'Run', ['a_', 'b_'], 1.5],
  ])
  const clip = a.clip('Run')
  close(clip.walkSpeed, 1.2)
  assert.equal(clip.walkCycles, 2)
  assert.deepEqual(
    clip.walkLegs.map((row) => row.slice(0, 3).map((j) => j.name)),
    [
      ['b_leg_L', 'b_knee_L', 'b_foot_L'],
      ['b_leg_R', 'b_knee_R', 'b_foot_R'],
    ],
  )
})

test('automatic skinning matches a stable nearest-four sort including equal distances', () => {
  const centers = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
    [1, 0, 0],
  ]
  for (const n of [1, 3, 7]) {
    const bones = centers.slice(0, n).map((p, i) => ['bone', 'b' + i, i ? 'b0' : null, p])
    const a = run([...bones, ['skin', 'part', '*', 3]])
    const { position, skinIndex, skinWeight } = a.rig.meshes.get('part').geometry.attributes
    const radius = Math.max(1e-6, Math.sqrt(n === 1 ? 0 : n === 3 ? 3 : 12) * 0.02)
    for (let i = 0; i < position.count; i++) {
      const p = new Vector3().fromBufferAttribute(position, i)
      const rows = bones
        .map((row, j) => [j, p.distanceToSquared(new Vector3(...row[3])) + radius ** 2])
        .sort((a, b) => a[1] - b[1])
        .slice(0, 4)
      const weights = rows.map(([, d]) => (rows[0][1] / d) ** 1.5)
      const sum = weights.reduce((s, v) => s + v, 0)
      for (let k = 0; k < 4; k++) {
        assert.equal(skinIndex.getComponent(i, k), rows[k]?.[0] ?? 0)
        assert.equal(skinWeight.getComponent(i, k), Math.fround(Math.fround(weights[k] ?? 0) / sum))
      }
    }
    a.rig.dispose()
  }
})
