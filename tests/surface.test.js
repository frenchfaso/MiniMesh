import { checkSurfaces, inspectMap } from '../src/surface/check.js'
import { addSheet, projectionMaterial } from '../src/surface/sheets.js'
import { inspectionMap } from '../src/viewport/inspection.js'
import { projectUV } from '../src/model/uv.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BoxGeometry,
  PlaneGeometry,
  SphereGeometry,
  Matrix4,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  Group,
  PerspectiveCamera,
} from 'three'
import { bakeMaps } from '../src/surface/bake.js'
import { remapAtlas } from '../src/surface/atlas.js'
import { resolveMaterial } from '../src/surface/recipe.js'
import { relief, shader } from '../src/surface/sample.js'
import { apply, inspect } from '../src/model/model.js'
import { texturePaths, describeMaterials } from '../src/model/materials.js'
import { buildAsset } from '../src/assets/build.js'
import { assetOptions } from '../src/assets/options.js'
import { createAssets, placement } from '../src/assets/runtime.js'
import { toolsFor } from '../src/api/webmcp.js'
import { checkBatch } from '../src/api/commands.js'

const data = (g) => ({
  position: g.attributes.position.array,
  normal: g.attributes.normal.array,
  index: g.index.array,
})
const input = (g, options = {}) => ({
  high: data(g),
  low: data(g),
  matrix: new Matrix4().toArray(),
  mapping: ['auto'],
  bake: true,
  effects: [],
  base: resolveMaterial({ type: 'paint' }),
  ...options,
})
const bitmap = (...color) => ({ width: 1, height: 1, data: new Uint8ClampedArray([...color, 255]) })
const run = (parts, images = new Map()) => bakeMaps({ parts, images, size: 128 })
function readPixel(result, name, index = 0, face = 0, weights = [0.33, 0.33, 0.34]) {
  const { uv, index: ix } = result.charts[index]
  const point = (k) =>
    Math.floor(128 * weights.reduce((sum, w, j) => sum + w * uv[ix[face * 3 + j] * 2 + k], 0))
  const off = 4 * (point(0) + (127 - point(1)) * 128)
  return [...result.output[name].slice(off, off + 3)]
}
test('surface commands preserve earlier states and do not echo embedded bitmaps', () => {
  const commands = checkBatch([
    ['sphere', 'a'],
    ['mat', 'coat', { type: 'paint', heightMap: 'h', variation: 0.1 }],
    ['paint', 'a', 'coat'],
    ['uv', 'a', 'triplanar', 2],
    ['layer', 'a', 'steel', { mask: 'mask', edge: 0.4 }],
    ['project', 'a', 'left', 'logo', { size: 0.3 }],
    ['sphere', 'b'],
  ])
  for (const command of commands) texturePaths(command, (p) => 'data:image/png;base64,' + p)
  const a = apply([], commands)
  assert.deepEqual(a.items[1].effects, a.items[0].effects)
  assert.equal(a.items[0].effects[0].mask.mask, 'data:image/png;base64,mask')
  assert.ok(!JSON.stringify(inspect(a.items, 'a')).includes('base64'))
  assert.ok(!JSON.stringify(describeMaterials(a.items, a.palette, 'b')).includes('base64'))
  const b = apply(a.items, [['layer', 'b', null]], a.palette)
  assert.equal(b.items[0].effects.length, 1)
  assert.equal(a.items[0].effects.length, 2)
  const next = apply(b.items, [['project', 'a', null]], b.palette)
  assert.ok(!next.items[1].effects)
  for (const bad of [
    ['layer', 'a', 'x', {}],
    ['layer', 'a', 'dirt', { edge: 2 }],
    ['layer', 'a', 'steel', { box: [1] }],
    ['project', 'a', 'front', 'img', { pbr: 1 }],
    ['mat', 'coat', { normalScale: -1 }],
    ['project', 'a', 'wrong', 'img'],
    ['project', 'a', 'right', 'img', { size: -1 }],
    ['mat', 'coat', { type: 'invented' }],
    ['mat', 'coat', { variation: 1.1 }],
  ])
    assert.throws(() => apply(a.items, [bad], a.palette), /#1/)
})
test('image, diagnostic light and baking are exposed via the four original WebMCP tools', async () => {
  const calls = []
  const tools = toolsFor(
    (msg) => {
      calls.push(msg)
      return { data: new ArrayBuffer(4), textures: 512 }
    },
    '## Start\nTools',
    () => {},
  )
  assert.equal(tools.length, 4)
  const [exec, query, view, download] = tools
  await query.execute({ op: 'images' })
  await view.execute({ commands: [['image', 'plate', './plate.png']] })
  await view.execute({ commands: [['light', 'soft']] })
  assert.deepEqual(calls, ['images', ['image', 'plate', './plate.png'], ['light', 'soft']])
  assert.throws(() => exec.execute({ commands: [['image', 'a', 'b']] }), /mm_view/)
  assert.equal((await download.execute({ format: 'glb', textures: 512 })).textures, 512)
  assert.deepEqual(calls.at(-1), ['file', 'glb', { textures: 512, lods: 1 }])
  assert.throws(() => assetOptions({ textures: 255 }))
  await assert.rejects(download.execute({ format: 'recipe', textures: 512 }))
})
test('explicit roughness, normal and packed ORM have priority over derived channels', async () => {
  const g = new PlaneGeometry()
  const base = resolveMaterial({
    type: 'steel',
    map: 'color',
    orm: 'packed',
    roughnessMap: 'rough',
    normalMap: 'normal',
    heightMap: 'color',
    variation: 1,
  })
  const images = new Map([
    ['color', bitmap(150, 80, 10)],
    ['packed', bitmap(210, 24, 31)],
    ['rough', bitmap(0, 120, 0)],
    ['normal', bitmap(128, 128, 255)],
  ])
  const result = await run([input(g, { base })], images)
  assert.deepEqual(readPixel(result, 'color'), [150, 80, 10])
  assert.deepEqual(readPixel(result, 'orm'), [210, 120, 31])
  assert.deepEqual(readPixel(result, 'normal'), [128, 128, 255])
  const slope = {
    width: 3,
    height: 1,
    data: new Uint8Array([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255]),
  }
  const [x, y] = relief(slope, 0.5, 0.5, 1)
  assert.ok(x < -0.95 && Math.abs(y) < 1e-6)
})
test('visible projection is depth tested across parts and respects masks and ordered layers', async () => {
  const g = new PlaneGeometry()
  const front = { view: 'front', image: 'red', size: 2 }
  const effects = [{ project: [front] }]
  const back = input(g, { base: resolveMaterial({ color: '#0000ff' }), effects })
  const near = input(g, {
    matrix: new Matrix4().makeTranslation(0, 0, 0.2).toArray(),
    effects: [
      ...effects,
      {
        layer: resolveMaterial({ color: '#00ff00' }),
        mask: {
          box: [
            [-1, -1, 0],
            [1, 1, 1],
          ],
          opacity: 0.5,
        },
      },
    ],
  })
  const result = await run([back, near], new Map([['red', bitmap(255, 0, 0)]]))
  assert.deepEqual(readPixel(result, 'color'), [0, 0, 255])
  assert.deepEqual(readPixel(result, 'color', 1), [188, 188, 0])
  assert.ok(readPixel(result, 'orm')[0] < 255)
})
test('flat faces retain paint between exposed steel edges', async () => {
  const result = await run([
    input(new BoxGeometry(), {
      flat: true,
      effects: [{ layer: resolveMaterial({ type: 'steel' }), mask: { edge: 0.75 } }],
    }),
  ])
  assert.equal(readPixel(result, 'orm')[2], 0)
  assert.ok(result.output.orm.some((v, i) => i % 4 === 2 && v > 50))
})
test('triplanar sampling and luminance variation survive a repeatable UV bake', async () => {
  const img = {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([10, 10, 10, 255, 240, 240, 240, 255]),
  }
  const spec = () =>
    input(new BoxGeometry(), {
      mapping: ['triplanar', [2, 2]],
      flat: true,
      base: resolveMaterial({ map: 'tile', variation: 0.4, bump: 0.4 }),
    })
  const images = new Map([['tile', img]])
  const a = await run([spec()], images),
    b = await run([spec()], images)
  assert.deepEqual(a.output.color, b.output.color)
  const rough = a.output.orm.filter((_, i) => i % 4 === 1 && a.output.orm[i + 2])
  assert.ok(Math.max(...rough) - Math.min(...rough) > 140)
})
test('high-to-low normal transfer adds detail and UV seams retain skin, morph and tangent data', async () => {
  const g = new SphereGeometry(1, 28, 18)
  const v = new Vector3()
  for (let i = 0; i < g.attributes.position.count; i++) {
    v.fromBufferAttribute(g.attributes.position, i)
    v.multiplyScalar(1 + 0.045 * Math.sin(v.y * 24))
    g.attributes.position.setXYZ(i, ...v.toArray())
  }
  g.computeVertexNormals()
  const mesh = new Mesh(g)
  const [low] = (await buildAsset([mesh], { triangles: 420 })).levels[0]
  const count = low.attributes.position.count
  low.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(
      Array.from({ length: count }, (_, i) => [i / count, 1 - i / count, 0, 0]).flat(),
      4,
    ),
  )
  low.setAttribute(
    'skinIndex',
    new Float32BufferAttribute(Array.from({ length: count }, () => [0, 1, 0, 0]).flat(), 4),
  )
  low.morphAttributes.position = [low.attributes.position.clone()]
  low.morphTargetsRelative = true
  const baked = await run([input(g, { low: data(low) })])
  const chart = baked.charts[0]
  assert.ok(baked.output.normal.some((v, i) => i % 4 === 0 && v && Math.abs(v - 128) > 8))
  const mapped = remapAtlas(low, chart)
  assert.equal(mapped.index.count, low.index.count)
  assert.ok(mapped.attributes.uv.array.every((v) => v >= 0 && v <= 1))
  assert.ok(mapped.attributes.tangent.array.every(Number.isFinite))
  assert.ok(mapped.morphTargetsRelative)
  chart.xref.forEach((v, i) => {
    assert.equal(mapped.attributes.skinWeight.getX(i), low.attributes.skinWeight.getX(v))
    assert.equal(mapped.morphAttributes.position[0].getX(i), low.attributes.position.getX(v))
  })
  const lod = await buildAsset([new Mesh(mapped)], { lods: 2 })
  assert.ok(lod.levels[1][0].attributes.uv)
  const source = mesh.material,
    m = new MeshStandardMaterial(),
    parent = new Group()
  parent.add(mesh)
  const runtime = createAssets()
  runtime.install([placement({ ...lod, materials: [m] }, [mesh], parent)])
  runtime.draw(new PerspectiveCamera(), () => assert.equal(mesh.material, m))
  assert.equal(mesh.material, source)
})

test('incremental bake matches fresh maps and invalidates on occluder, size or layout changes', async () => {
  const parts = [
    input(new BoxGeometry()),
    input(new SphereGeometry(), { matrix: new Matrix4().makeTranslation(3, 0, 0).toArray() }),
    input(new PlaneGeometry(), { bake: false }),
  ]
  const cache = {}
  const bake = (size = 128, c = cache) =>
    bakeMaps({ parts: structuredClone(parts), images: new Map(), size }, c)
  assert.equal((await bake()).baked, 2)
  assert.equal((await bake()).baked, 0)
  parts[0].base.color = '#995501'
  const updated = await bake()
  assert.equal(updated.baked, 1)
  assert.deepEqual(updated.output, (await bake(128, {})).output)
  parts[2].matrix[14] = 1
  assert.equal((await bake()).baked, 2)
  parts[1].high.position[0] += 0.001
  assert.equal((await bake()).baked, 2)
  assert.equal((await bake(256)).baked, 2)
  parts[1].effects = [{ project: [{ image: 'missing', view: 'front', crop: [0, 0, 4, 4] }] }]
  await assert.rejects(bake(256))
  parts[1].effects = []
  assert.equal((await bake(256)).baked, 2)
})

test('a layer can override base UVs without changing its mesh or UV seams', async () => {
  const { items } = apply(
    [],
    [
      ['mesh', 'panel', 'box'],
      ['uv', 'panel', 'auto'],
      ['layer', 'panel', 'steel', { uv: ['xy', [-1, 1]] }],
    ],
  )
  const mapping = items[0].effects[0].uv
  assert.deepEqual(mapping, ['xy', [-1, 1], [0, 0], 0])
  assert.equal(items[0].uv[0], 'auto')
  assert.throws(() => apply(items, [['layer', 'panel', 'steel', { uv: ['box', 0] }]]), /Invalid UV/)
  const g = new PlaneGeometry()
  const uv = projectUV(g, mapping, true)
  assert.equal(uv.length, g.index.count * 2)
  assert.equal(g.attributes.uv.getX(0), 0)
  const bitmap = {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
  }
  const images = new Map([['split', bitmap]])
  const part = input(g, {
    mapping: ['xy'],
    uv: g.attributes.uv.array,
    effects: [{ layer: resolveMaterial({ map: 'split' }), mask: {}, mapping, corners: uv }],
  })
  const result = await run([part], images)
  const p = readPixel(result, 'color', 0, 0, [0.4, 0.35, 0.25])
  assert.ok(p[2] > 240 && p[0] < 25, JSON.stringify(p))
})

test('PBR projections use aligned crops, mirrored slopes and opacity only when requested', () => {
  const part = {
    center: new Vector3(),
    span: 1,
    base: resolveMaterial({
      normalMap: 'n',
      normalScale: 0.5,
      roughnessMap: 'rm',
      metalnessMap: 'rm',
    }),
  }
  const images = new Map([
    ['paint', { width: 2, height: 1, data: new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]) }],
    ['n', { width: 2, height: 1, data: new Uint8Array([128, 128, 255, 255, 255, 128, 255, 255]) }],
    ['rm', { width: 2, height: 1, data: new Uint8Array([0, 200, 0, 255, 0, 20, 240, 255]) }],
  ])
  const normal = new Vector3(0, 0, 1)
  const ctx = {
    point: part.center,
    normal,
    lowNormal: normal,
    tangent: new Vector3(1, 0, 0),
    bitangent: new Vector3(0, 1, 0),
    visible: () => true,
    ao: 1,
  }
  function render(options) {
    const p = { view: 'front', image: 'paint', crop: [1, 0, 1, 1], ...options }
    const result = {
      color: new Uint8ClampedArray(4),
      orm: new Uint8ClampedArray(4),
      normal: new Uint8ClampedArray(4),
    }
    shader({ ...part, effects: [{ project: [p] }] }, images)(
      ctx,
      [[0.25, 0.5, 1, [1, 0], [0, 1]]],
      0,
      result,
    )
    return [result.orm[1], result.orm[2], result.normal[0]]
  }
  assert.deepEqual(render({}), [200, 0, 128])
  assert.deepEqual(render({ pbr: true }), [20, 240, 185])
  assert.deepEqual(render({ pbr: true, flip: true }), [20, 240, 70])
  assert.deepEqual(render({ pbr: true, opacity: 0.5 }).slice(0, 2), [110, 120])
})

test('PBR shorthand preserves scalars and normalizes only bitmap arguments', () => {
  const commands = checkBatch([
    ['pbr', 'coat', 'color', 'n', 0.3, 'm'],
    ['atlas', 'a', { color: 'color', normal: 'n', normalScale: 0, roughness: 'r' }],
  ])
  for (const c of commands) texturePaths(c, (p) => './' + p)
  const palette = apply([], commands[0]).palette
  assert.deepEqual(palette.get('coat'), {
    map: './color',
    normalMap: './n',
    roughness: 0.3,
    metalnessMap: './m',
  })
  assert.deepEqual(commands[1][2], {
    color: './color',
    normal: './n',
    normalScale: 0,
    roughness: './r',
  })
  for (const bad of [[null], ['color', 0.4], ['color', null, 2], ['color', 'n', 'r', false]])
    assert.throws(() => apply([], ['pbr', 'bad', ...bad]), /#1/)
})

test('atlas projection carries its own maps onto a different base and can opt out', async () => {
  const sheets = new Map()
  addSheet(sheets, ['atlas', 'kit', { color: 'c', roughness: 'r', metalness: 'm' }, 1, ['bolt']])
  const p = { image: '$kit.bolt', view: 'front' }
  const spec = projectionMaterial(sheets, p)
  assert.equal(projectionMaterial(sheets, { ...p, pbr: false }), undefined)
  const front = { ...p, finish: resolveMaterial(spec) }
  const part = input(new PlaneGeometry(), { effects: [{ project: [front] }] })
  const images = new Map([
    ['$kit.bolt', bitmap(255, 255, 255)],
    ['$kit.bolt.roughness', bitmap(0, 82, 0)],
    ['$kit.bolt.metalness', bitmap(0, 0, 240)],
  ])
  const result = await run([part], images)
  assert.deepEqual(readPixel(result, 'orm').slice(1), [82, 240])
  const check = checkSurfaces(
    { sheets, images, items: [{ effects: part.effects }], palette: new Map() },
    (img) => img.data,
  )
  assert.deepEqual(check, {
    checked: 1,
    warnings: ['$kit.bolt roughnessMap nearly uniform roughness'],
  })
})

test('surface checks are compact and flag suspect data without exposing image payloads', async () => {
  const pixel = (...c) => bitmap(...c).data
  assert.equal(inspectMap(pixel(128, 128, 255), 'normalMap'), undefined)
  assert.match(inspectMap(pixel(128, 128, 128), 'normalMap'), /tangent/)
  assert.match(inspectMap(pixel(0, 0, 123), 'metalnessMap'), /intermediate/)
  const stripe = (x) =>
    Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) =>
      i % 4 === 3 || Math.floor(i / 4) % 64 > x ? 255 : 0,
    )
  assert.equal(inspectMap(stripe(22), 'roughnessMap', stripe(22)), undefined)
  assert.match(inspectMap(stripe(24), 'roughnessMap', stripe(22)), /offset/)
  const state = apply(
    [],
    [
      ['mesh', 'part', 'box'],
      ['pbr', 'coat', 'c', null, 'r'],
      ['paint', 'part', 'coat'],
      ['pbr', 'extra', 'data:image/png;base64,unused'],
    ],
  )
  const result = checkSurfaces(
    {
      ...state,
      images: new Map([
        ['c', bitmap(0, 0, 0)],
        ['r', { ...bitmap(0, 127, 0), width: 2 }],
      ]),
    },
    (img) => img.data,
  )
  assert.equal(result.checked, 1)
  assert.match(result.warnings.join(), /size differs/)
  assert.match(result.warnings.join(), /unused material/)
  assert.doesNotMatch(JSON.stringify(result), /base64/)
  const [, q, v] = toolsFor((msg) => msg, '## Start\nTools')
  assert.equal(await q.execute({ op: 'check' }), 'check')
  assert.deepEqual(v.execute({ commands: [['light', 'inspect', -90]] }), ['light', 'inspect', -90])
  assert.throws(() => checkBatch([['light', 'inspect', '90']], true), /yaw/)
  const map = inspectionMap()
  assert.ok(map.image.data.some((x) => x > 0x3c00))
  map.dispose()
})

test('collapsed triangles get independent padded UVs while shared corners stay in their original chart', async () => {
  const { repairCharts } = await import('../src/surface/coverage.js')
  const { uvWarnings } = await import('../src/surface/check.js')
  const plane = new PlaneGeometry()
  const chart = {
    uv: new Float32Array([0, 1, 1, 1, 0, 0, 1, 1]),
    index: plane.index.array.slice(),
    xref: new Uint32Array([0, 1, 2, 3]),
  }
  repairCharts([chart], 128)
  assert.equal(chart.repaired, 1)
  assert.deepEqual(
    [...chart.index].map((i) => chart.xref[i]),
    [...plane.index.array],
  )
  const g = remapAtlas(plane, chart)
  assert.deepEqual(uvWarnings('tile', g, 128, null, 1), ['tile: 1 UV triangles repaired'])
  assert.ok(uvWarnings('tile', g, 128, 'zy').some((w) => w.includes('edge-on')))
  assert.ok(g.attributes.tangent.array.every(Number.isFinite))
})
test('density changes packing without changing rest geometry or AO and invalidates the bake', async () => {
  const g = new PlaneGeometry()
  const parts = [input(g), input(g, { matrix: new Matrix4().makeTranslation(3, 0, 0).toArray() })]
  const cache = {}
  const doBake = () =>
    bakeMaps({ parts: structuredClone(parts), images: new Map(), size: 128 }, cache)
  await doBake()
  parts[0].density = 2
  const b = await doBake()
  assert.equal(b.baked, 2)
  const width = ({ uv }) =>
    Math.max(...uv.filter((_, i) => !(i % 2))) - Math.min(...uv.filter((_, i) => !(i % 2)))
  assert.ok(width(b.charts[0]) > width(b.charts[1]) * 1.8)
  assert.equal(cache.surface[0].span, 1)
  assert.equal((await doBake()).baked, 0)
  for (const invalid of [{ density: { a: 1 } }, { textures: 128, density: { a: 5 } }])
    assert.throws(() => assetOptions(invalid), /density/)
})
test('feather and channel masks vary roughness smoothly without changing pigment or metalness', async () => {
  const base = resolveMaterial({ color: '#ff0000', metalness: 1, roughness: 0 })
  const layer = resolveMaterial({ color: '#00ff00', roughness: 1 })
  const mask = { height: [0, 1], feather: 0.5, channels: ['roughness'] }
  const result = await run([input(new PlaneGeometry(), { base, effects: [{ layer, mask }] })])
  const rough = new Set()
  for (let i = 0; i < result.output.color.length; i += 4) {
    if (!result.output.color[i + 3]) continue
    assert.equal(result.output.color[i], 255)
    assert.equal(result.output.color[i + 1], 0)
    assert.equal(result.output.orm[i + 2], 255)
    rough.add(result.output.orm[i + 1])
  }
  assert.ok(rough.size > 24)
  for (const m of [{ feather: 0.2 }, { channels: [] }, { channels: ['invalid'] }])
    assert.throws(() =>
      apply(
        [],
        [
          ['sphere', 's'],
          ['layer', 's', 'steel', m],
        ],
      ),
    )
})
test('dense organic charts cover subpixel triangles and report bake phases', async () => {
  const { surface } = await import('../src/model/field.js')
  const g = surface(
    apply(
      [],
      [
        ['sphere', 'a'],
        ['sphere', 'b', [0.85, 0.1, 0.4], 0.6],
        ['sphere', 'cut', [0, 0.83, 0], 0.4, 0.15, '-'],
      ],
    ).items,
    40,
  )
  const phases = []
  const result = await bakeMaps({ parts: [input(g)], images: new Map(), size: 256 }, {}, (phase) =>
    phases.push(phase),
  )
  const { index, uv } = result.charts[0]
  assert.deepEqual(phases, ['unwrap', 'baking', 'padding'])
  let subpixel = 0
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [index[f] * 2, index[f + 1] * 2, index[f + 2] * 2]
    const area =
      (Math.abs(
        (uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[b + 1] - uv[a + 1]) * (uv[c] - uv[a]),
      ) *
        256 *
        256) /
      2
    assert.ok(area > 0)
    if (area < 1) {
      subpixel++
      const x = Math.floor(((uv[a] + uv[b] + uv[c]) * 256) / 3),
        y = Math.floor(((uv[a + 1] + uv[b + 1] + uv[c + 1]) * 256) / 3)
      assert.ok(result.output.color[(x + (255 - y) * 256) * 4 + 3] > 0)
    }
  }
  assert.ok(subpixel > 100)
})
