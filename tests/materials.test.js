import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { apply, inspect } from '../src/model/model.js'
import { triangles, primitive } from '../src/model/topology.js'
import { describeMaterials, texturePaths } from '../src/model/materials.js'
import { projectUV } from '../src/model/uv.js'

test('shared PBR updates are atomic and leave previous batches unchanged', () => {
  const first = apply(
    [],
    [
      ['mesh', 'a', 'box'],
      ['mat', 'red', '#dc3012', 0.32, 0.2],
      ['paint', '.', 'red'],
      ['mirror', 'a', 'b'],
      ['array', 'b', 3, [1, 0, 0]],
    ],
  )
  const change = (batch) => apply(first.items, batch, first.palette)
  assert.ok(first.items.every((o) => o.mat === 'red'))
  const next = change([
    ['mat', 'red', { metalness: 1, roughness: null }],
    ['paint', ['a', 'b'], null],
  ])
  assert.deepEqual(describeMaterials(next.items, next.palette), {
    red: { color: '#dc3012', metalness: 1 },
  })
  assert.equal(describeMaterials(next.items, next.palette, 'a').mat, null)
  assert.equal(describeMaterials(first.items, first.palette, 'a').roughness, 0.32)
  for (const cmd of [
    ['mat', 'red', { opacity: -1 }],
    ['mat', 'red', { metalness: '1' }],
    ['mat', 'red', { unknown: 3 }],
    ['paint', 'a', 'no'],
    ['mat', 'red', null],
    ['uv', 'a', 'bad'],
    ['map', 'a', 'file', 'box', [0, 1]],
  ]) {
    assert.throws(() => change([['paint', 'a', null], cmd]), /#2/)
    assert.equal(first.items[0].mat, 'red')
  }
  assert.equal(
    change([
      ['paint', '*', null],
      ['mat', 'red', null],
    ]).palette.size,
    0,
  )
  assert.equal(change([['clear']]).palette.size, 0)
})

test('one material and mapping per fused group including later additions', () => {
  const { items, palette } = apply(
    [],
    [
      ['sphere', 'a'],
      ['sphere', 'b'],
      ['mat', 'ice', { opacity: 0.65, color: '#33eeff' }],
      ['paint', 'b', 'ice'],
      ['map', 'a', 'test.png', 'sphere', 2],
      ['sphere', 'c'],
      ['sphere', 'd', null, 1, 0, '+', null, 'other'],
      ['del', 'a'],
    ],
  )
  for (const o of items.slice(0, 2)) {
    assert.equal(o.mat, 'ice')
    assert.equal(o.map, 'test.png')
    assert.deepEqual(o.uv, ['sphere', [2, 2], [0, 0], 0])
  }
  assert.equal(items[2].mat, undefined)
  const info = describeMaterials(items, palette, 'c')
  info.uv[1][0] = 42
  assert.equal(items[1].uv[1][0], 2)
})

test('embedded textures are retained for replay and omitted from inspection', () => {
  const direct = ['map', 'panel', 'panel.png']
  const mat = ['mat', 'paper', { normalMap: 'normal.png', map: 'paper.png' }]
  const embed = (s) => 'data:image/png;base64,' + s
  for (const cmd of [direct, mat]) texturePaths(cmd, embed)
  const { items, palette } = apply(
    [],
    [['mesh', 'panel', 'box'], mat, ['paint', '.', 'paper'], direct],
  )
  assert.equal(items[0].map, embed('panel.png'))
  assert.equal(inspect(items, 'panel').map, 'embedded')
  assert.equal(describeMaterials(items, palette).paper.normalMap, 'embedded')
})

function buffer(shape) {
  const m = primitive(shape),
    g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(m.vertices.flat(), 3))
  g.setIndex(m.faces.flatMap((f) => triangles(m, f).flat()))
  g.computeVertexNormals()
  return g
}
for (const [shape, mode] of [
  ['box', 'box'],
  ['box', 'xy'],
  ['box', 'xz'],
  ['box', 'zy'],
  ['sphere', 'sphere'],
  ['cylinder', 'cylinder'],
]) {
  test('UV projection ' + mode + ' keeps the indexed surface and smooth normals', () => {
    const original = buffer(shape)
    const mapped = projectUV(original.clone(), [mode, [1, 1], [0, 0], 0])
    assert.equal(mapped.index.count, original.index.count)
    const uv = mapped.attributes.uv
    assert.ok(uv.array.every(Number.isFinite))
    assert.equal(uv.count, mapped.attributes.position.count)
    for (const key of ['position', 'normal'])
      assert.deepEqual(
        mapped.toNonIndexed().attributes[key].array,
        original.toNonIndexed().attributes[key].array,
      )
    if (mode === 'sphere')
      for (let i = 0; i < mapped.index.count; i += 3) {
        const u = [0, 1, 2].map((j) => uv.getX(mapped.index.getX(i + j)))
        assert.ok(Math.max(...u) - Math.min(...u) <= 0.5)
      }
  })
}
test('UV repeat, rotation and offset are baked into the export coordinates', () => {
  const g = projectUV(buffer('box'), ['xy', [2, 3], [0.25, -0.5], 90])
  const { position, uv } = g.attributes
  for (let i = 0; i < position.count; i++) {
    assert.equal(uv.getX(i), 1 - position.getY(i) + 0.25)
    assert.equal(uv.getY(i), 1.5 * (1 + position.getX(i)) - 0.5)
  }
})
