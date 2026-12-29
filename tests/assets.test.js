import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AnimationMixer,
  BoxGeometry,
  Group,
  Mesh,
  PerspectiveCamera,
  SphereGeometry,
  Vector3,
} from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildAsset } from '../src/assets/build.js'
import { createAssets, placement } from '../src/assets/runtime.js'
import { Animation } from '../src/animation/animation.js'
import { exportScene } from '../src/animation/bake.js'
import { editProject } from '../src/scene/project.js'
import { createHistory } from '../src/model/history.js'
import { checkBatch } from '../src/api/commands.js'
import { toolsFor } from '../src/api/webmcp.js'
import { surface } from '../src/model/field.js'
import { apply } from '../src/model/model.js'
import { projectUV } from '../src/model/uv.js'

const ball = () => new Mesh(new SphereGeometry(1, 32, 24))
const settings = { triangles: 600, lods: 3 }
function edit(state, commands) {
  return editProject(
    state,
    checkBatch(commands),
    commands.map((_, i) => i),
  )
}
test('assets and LODs are opt-in, per model and replayable, including removal', () => {
  const empty = createHistory(() => 0).state
  const mesh = edit(empty, [['sphere', 'ball']])
  assert.equal(mesh.asset, undefined)
  const capped = edit(mesh, [['asset', { triangles: 600 }]])
  assert.deepEqual(capped.asset, { triangles: 600, lods: 1 })
  const level = edit(capped, [
    ['scene', 'Orb'],
    ['asset', settings],
    ['scene', 'Test'],
    ['instance', 'Orb', 'far'],
  ])
  assert.equal(level.asset, undefined)
  assert.deepEqual(level.scenes.get('Orb').asset, settings)
  const replay = edit(empty, level.recipe)
  assert.deepEqual(replay.scenes.get('Orb').asset, settings)
  assert.deepEqual(replay.scenes.get('Test').nodes, level.scenes.get('Test').nodes)
  assert.throws(() => edit(level, [['asset', settings]]), /source model/)
  const moved = edit(level, [
    ['scene', 'Orb'],
    ['move', 'ball', [1, 0, 0]],
  ])
  assert.deepEqual(moved.asset, settings)
  assert.equal(edit(moved, [['clear']]).asset, undefined)
  assert.equal(edit(moved, [['asset', null]]).asset, undefined)
  for (const bad of [
    {},
    { triangles: 0 },
    { lods: 0 },
    { lods: 7 },
    { triangles: 2.5 },
    { level: 2 },
    true,
  ])
    assert.throws(() => edit(mesh, [['asset', bad]]), /#1 asset/)
  assert.throws(() => checkBatch([['asset', settings]], true), /mm_exec/)
})
test('budget is across surfaces. Keep small parts, geometry and mapping seams intact', async () => {
  const g = surface(
    apply(
      [],
      [
        ['sphere', 'large'],
        ['sphere', 'small', [1.65, 0, 0], 0.25, 0.04],
      ],
    ).items,
  )
  projectUV(g)
  const original = g.index.array.slice()
  const cube = new Mesh(new BoxGeometry())
  const one = await buildAsset([cube, new Mesh(g)], { triangles: 1300 })
  assert.equal(one.levels.length, 1)
  assert.ok(one.triangles[0] <= 1300)
  const [detail, reduced] = one.levels[0]
  assert.equal(detail.index.count, 36)
  const attr = reduced.attributes
  assert.ok(attr.position.count < g.attributes.position.count)
  assert.equal(attr.uv.count, attr.position.count)
  assert.ok(attr.position.array.some((x, i) => i % 3 === 0 && x > 1.5))
  assert.deepEqual(original, g.index.array)
  let freed = 0
  reduced.addEventListener('dispose', () => freed++)
  cube.geometry.addEventListener('dispose', assert.fail)
  one.dispose()
  assert.equal(freed, 1)
})
test('a joint with a tiny region of influence survives reduction', async () => {
  const rig = new Animation(
    [['body', ball()]],
    [
      ['bone', 'main', null, [0, 0, 0]],
      ['bone', 'detail', 'main', [0, 0, 1]],
      ['skin', 'body', '*'],
      ['weights', 'body', '*', { main: 1 }],
      ['weights', 'body', [170], { detail: 1 }],
    ].map((tuple, index) => ({ tuple, index })),
  ).rig
  const mesh = rig.meshes.get('body')
  const asset = await buildAsset([mesh], settings)
  for (const [level] of asset.levels) {
    const { skinIndex, skinWeight } = level.attributes
    assert.ok(skinIndex.array.some((j, i) => j === 1 && skinWeight.array[i] === 1))
  }
})

test('a sparse corrective morph survives every reduction', async () => {
  const mesh = ball()
  const g = mesh.geometry
  const delta = g.attributes.position.clone()
  delta.array.fill(0)
  delta.setX(170, 0.001)
  g.morphAttributes.position = [delta]
  g.morphTargetsRelative = true
  const asset = await buildAsset([mesh], settings)
  for (const [level] of asset.levels)
    assert.ok(level.morphAttributes.position[0].array.includes(delta.getX(170)))
})

test('failed async build preserves the scene, undo cursor and redo branch', async () => {
  const history = createHistory(async (s) => {
    if (s.asset) await buildAsset([ball()], s.asset)
    return 32
  })
  const before = edit(history.state, [
    ['sphere', 'ball'],
    ['asset', settings],
  ])
  await history.commit(before)
  await history.commit(edit(before, [['asset', null]]))
  await history.step('undo')
  await assert.rejects(history.commit(edit(before, [['asset', { triangles: 1 }]])), /budget/)
  assert.equal(history.state, before)
  assert.deepEqual(history.counts(), { undo: 1, redo: 1 })
  await history.step('redo')
  assert.equal(history.state.asset, undefined)
  await assert.rejects(buildAsset([new Mesh(new BoxGeometry())], { lods: 3 }), /No smaller LOD/)
})
test('shared levels, independent camera selection, preview override, source restored on render errors', async () => {
  const a = ball(),
    b = a.clone(),
    original = a.geometry
  const asset = await buildAsset([a], { lods: 3 })
  assert.equal(asset.levels[0][0], original)
  const near = new Group(),
    far = new Group()
  near.add(a)
  far.add(b)
  near.position.z = -3
  far.position.z = -50
  const camera = new PerspectiveCamera(60, 1)
  const runtime = createAssets()
  runtime.install([placement(asset, [a], near, 'near'), placement(asset, [b], far, 'far')])
  runtime.draw(camera, () => {
    assert.equal(a.geometry, original)
    assert.equal(b.geometry, asset.levels[2][0])
  })
  assert.deepEqual(
    runtime.stats().assets.map((p) => p.level),
    [0, 2],
  )
  runtime.preview(1)
  assert.throws(
    () =>
      runtime.draw(camera, () => {
        assert.equal(a.geometry, asset.levels[1][0])
        assert.equal(b.geometry, a.geometry)
        throw Error('abort')
      }),
    /abort/,
  )
  assert.equal(b.geometry, original)
  assert.equal(a.geometry, original)
  runtime.preview(null)
  assert.throws(() => runtime.preview(3), /LOD unavailable/)
  camera.position.z = 100
  runtime.draw(camera, () => assert.equal(a.geometry, b.geometry))
})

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
globalThis.ProgressEvent ??= class {}
const parse = (data) =>
  data instanceof ArrayBuffer
    ? JSON.parse(
        new TextDecoder().decode(new Uint8Array(data, 20, new DataView(data).getUint32(12, true))),
      )
    : data
const count = (json, node) => json.accessors[json.meshes[node.mesh].primitives[0].indices].count / 3

test('static GLB keeps its only visible mesh, omits LOD extensions unless requested', async () => {
  const world = new Group(),
    mesh = ball()
  mesh.position.x = 4
  world.add(mesh)
  for (const options of [undefined, { triangles: 600 }, settings]) {
    const asset = options && (await buildAsset([mesh], options))
    const glb = await exportScene(new GLTFExporter(), world, null, [], true, asset)
    const json = parse(glb)
    const base = json.nodes.find((n) => n.mesh !== undefined)
    assert.equal(count(json, base), asset?.triangles[0] ?? mesh.geometry.index.count / 3)
    const ids = base.extensions?.MSFT_lod?.ids ?? []
    assert.equal(ids.length, options?.lods === 3 ? 2 : 0)
    ids.forEach((id, i) => {
      assert.deepEqual(json.nodes[id].matrix.slice(12, 15), [4, 0, 0])
      assert.equal(count(json, json.nodes[id]), asset.triangles[i + 1])
      assert.ok(!json.scenes[0].nodes.includes(id))
    })
    const { scene } = await new GLTFLoader().parseAsync(glb, '')
    const visible = []
    scene.traverse((o) => {
      if (o.isMesh) visible.push(o)
    })
    assert.equal(visible.length, 1)
    assert.equal(visible[0].position.x, 4)
  }
})
const program = [
  ['bone', 'base', null, [0, -1, 0]],
  ['bone', 'elbow', 'base', [0, 0, 0]],
  ['skin', 'body', '*'],
  [
    'morph',
    'body',
    'lift',
    {
      box: [
        [-2, 0.4, -2],
        [2, 2, 2],
      ],
      delta: [0, 0.2, 0],
    },
  ],
  ['clip', 'Bend', 1],
  [
    'keys',
    'elbow',
    'rz',
    [
      [0, 0],
      [1, 90],
    ],
  ],
  [
    'keys',
    'body',
    'm:lift',
    [
      [0, 0],
      [1, 1],
    ],
  ],
].map((tuple, index) => ({ tuple, index }))

for (const binary of [true, false])
  test(
    (binary ? 'GLB' : 'glTF') +
      ' preserves joints, UVs and morph animation across all requested levels',
    async () => {
      const a = new Animation([['body', ball()]], program)
      const original = a.rig.meshes.get('body')
      a.sample('Bend', 0.5)
      const asset = await buildAsset([original], settings)
      const data = await exportScene(new GLTFExporter(), null, a.rig.source, program, binary, asset)
      const json = parse(data)
      assert.equal(json.animations.length, 1)
      assert.equal(json.skins.length, 1)
      assert.ok(json.extensionsUsed.includes('MSFT_lod'))
      assert.ok(!json.extensionsRequired?.includes('MSFT_lod'))
      const first = json.nodes.findIndex((n) => n.extensions?.MSFT_lod)
      const ids = [first, ...json.nodes[first].extensions.MSFT_lod.ids]
      assert.equal(ids.length, 3)
      for (const [i, id] of ids.entries()) {
        const n = json.nodes[id]
        assert.equal(n.skin, 0)
        assert.equal(count(json, n), asset.triangles[i])
        const prim = json.meshes[n.mesh].primitives[0]
        const len = json.accessors[prim.attributes.POSITION].count
        for (const attr of ['TEXCOORD_0', 'WEIGHTS_0', 'JOINTS_0'])
          assert.equal(json.accessors[prim.attributes[attr]].count, len)
        assert.equal(json.accessors[prim.targets[0].POSITION].count, len)
        assert.ok(
          json.animations[0].channels.some(
            (c) => c.target.node === id && c.target.path === 'weights',
          ),
        )
        // Select this level as a reader would, play one sample and compare every
        // retained vertex with the full-resolution skinned and morphed source.
        const decoded = await new GLTFLoader().parseAsync(data, '')
        const obj = await decoded.parser.getDependency('node', id)
        const base = await decoded.parser.getDependency('node', first)
        if (i) {
          base.removeFromParent()
          decoded.scene.add(obj)
        }
        const mixer = new AnimationMixer(decoded.scene)
        const clip = decoded.animations[0]
        clip.tracks = clip.tracks.filter(
          (t) => !t.name.endsWith('morphTargetInfluences') || t.name.startsWith(obj.name + '.'),
        )
        mixer.clipAction(clip).play()
        mixer.setTime(0.5)
        decoded.scene.updateMatrixWorld(true)
        assert.equal(obj.morphTargetInfluences[0], 0.5)
        const pos = (g, j) =>
          new Vector3().fromBufferAttribute(g.attributes.position, j).toArray().join()
        const vertices = new Map()
        for (let j = 0; j < original.geometry.attributes.position.count; j++)
          vertices.set(pos(original.geometry, j), j)
        for (let j = 0; j < len; j++) {
          const src = vertices.get(pos(obj.geometry, j))
          assert.ok(
            original
              .getVertexPosition(src, new Vector3())
              .distanceTo(obj.getVertexPosition(j, new Vector3())) < 1e-5,
          )
        }
      }
      assert.equal(original.morphTargetInfluences[0], 0.5)
      asset.dispose()
    },
  )
test('WebMCP requests exactly the configured levels and only returns compact export metadata', async () => {
  const calls = [],
    files = []
  const tools = toolsFor(
    (msg) => {
      calls.push(msg)
      return { data: new ArrayBuffer(12), triangles: [500] }
    },
    '## Export\nAssets',
    (name, blob) => files.push([name, blob.size]),
  )
  const x = tools.find((t) => t.name === 'mm_export')
  const result = await x.execute({ format: 'glb', triangles: 500 })
  assert.deepEqual(calls[0], ['file', 'glb', { triangles: 500, lods: 1 }])
  assert.deepEqual(result, { downloadRequested: 'SlopStudio.glb', bytes: 12, triangles: [500] })
  await x.execute({ format: 'glb', lods: 3 })
  assert.deepEqual(calls[1], ['file', 'glb', { lods: 3 }])
  await assert.rejects(x.execute({ format: 'recipe', triangles: 100 }))
  await assert.rejects(x.execute({ format: 'glb', lods: -1 }))
  assert.equal(files.length, 2)
})
