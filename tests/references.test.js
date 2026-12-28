import test from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { bitmapRect, defaultStyle, planDisplay, reference } from '../src/viewport/references.js'

function views() {
  return ['perspective', 'front', 'top', 'left'].map((key) => ({
    key,
    el: { hidden: false },
    w: 800,
    h: 600,
    span: 9,
    target: new Vector3(),
    camera: { zoom: 1 },
    style: defaultStyle(),
    ref: null,
  }))
}
const img = { naturalWidth: 1800, naturalHeight: 800 }
const panel = (key, x) => ['ref', key, 'sheet.png', 8, 0.55, { crop: [x, 0, 600, 800] }]
const load = async () => img
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)
test('one decode for three panels, common scale and independent layer settings', async () => {
  const v = views()
  let calls = 0
  const commands = [
    panel('front', 0),
    panel('left', 600),
    panel('top', 1200),
    ['ref', 'top', { flip: true, opacity: 0.2, layer: 'front' }],
    ['fitrefs'],
    ['shade', 'ortho', 'xray', 0.23],
    ['shade', 'left', 'wireframe'],
  ]
  const result = await planDisplay(
    v,
    commands,
    [{ name: 'sheet.png', data: 'file content' }],
    async (src) => {
      assert.equal(src, 'file content')
      calls++
      return img
    },
  )
  assert.equal(calls, 1)
  assert.equal(result[0].ref, null)
  assert.equal(result[0].style.mode, 'solid')
  for (const d of result.slice(1)) near(d.height, 8.8)
  assert.equal(result[2].ref.options.crop[0], 1200)
  assert.equal(result[2].ref.options.layer, 'front')
  assert.equal(result[2].ref.options.flip, true)
  assert.equal(result[2].ref.options.opacity, 0.2)
  assert.equal(result[3].ref.options.opacity, 0.55)
  assert.equal(result[1].style.opacity, 0.23)
  assert.equal(result[3].style.mode, 'wireframe')
  assert.ok(v.every((d) => !d.ref && d.style.mode === 'solid'))
})
test('absolute calibration, shared world pan and local zoom include hidden views', async () => {
  const v = views()
  v[2].el.hidden = true
  const d = await planDisplay(v, [
    ['ortho', [1, 2, 3], 12],
    ['zoom', 'ortho', 1.5],
    ['pan', 'ortho', [1, -2, 1]],
    ['pan', 'top', [1, 2]],
    ['zoom', 'left', 2],
  ])
  assert.deepEqual(d[0].center.toArray(), [0, 0, 0])
  assert.deepEqual(d[1].center.toArray(), [2, 0, 4])
  assert.deepEqual(d[2].center.toArray(), [3, 0, 2])
  assert.deepEqual(d[3].center.toArray(), [2, 0, 4])
  assert.deepEqual(
    d.map((o) => o.height),
    [9, 8, 8, 4],
  )
})
// Each landmark lies inside the non-square crop, 1 unit right and .5 up from its center.
for (const [key, eye, point] of [
  ['front', [0, 0, 100], [2, 2.5, -4]],
  ['top', [0, 100, 0], [2, 3, -2.5]],
  ['left', [-100, 0, 0], [7, 2.5, 2]],
])
  test(key + ' landmark tracks the projected mesh under zoom, pan and resize', () => {
    const { options } = reference(img, 'sheet.png', {
      height: 8,
      center: [1, 2],
      crop: [600, 0, 600, 800],
    })
    for (const [w, h, zoom, pan] of [
      [640, 360, 1, [0, 0, 0]],
      [414, 451, 2.5, [1.2, -0.4, 1]],
      [1100, 230, 0.7, [-2, 1, 3]],
    ]) {
      const cam = new OrthographicCamera((-4 * w) / h, (4 * w) / h, 4, -4, 0.01, 10000)
      const target = new Vector3(...pan)
      cam.position.set(...eye).add(target)
      if (key === 'top') cam.up.set(0, 0, -1)
      cam.lookAt(target)
      cam.zoom = zoom
      cam.updateProjectionMatrix()
      cam.updateMatrixWorld()
      const [x, y, width, height] = bitmapRect(key, options, cam, w, h)
      const p = new Vector3(...point).project(cam)
      near(x + (width * 4) / 6, ((p.x + 1) * w) / 2)
      near(y + (height * 3.5) / 8, ((1 - p.y) * h) / 2)
      near(width / height, 0.75)
    }
  })
test('bad batch never changes active reference or camera, removal releases the source', async () => {
  const v = views()
  v[1].ref = reference(img, 'sheet.png', {})
  for (const c of [
    ['ref', 'front', { crop: [1201, 0, 600, 800] }],
    ['ref', 'front', { opacity: -0.2 }],
    ['ref', 'front', { height: 0 }],
    ['ref', 'front', { layer: 'over' }],
    ['zoom', 'ortho', 0],
    ['pan', 'left', [1]],
    ['shade', 'front', 'xray', 2],
    ['ref', 'perspective', 'sheet.png'],
    ['ortho', [0, 0, 0], -1],
    ['shade', 'ortho', 'unknown'],
  ]) {
    await assert.rejects(
      planDisplay(
        v,
        [['pan', 'ortho', [1, 1, 1]], ['ref', 'front', { opacity: 0.7 }], c],
        [],
        load,
      ),
    )
    assert.equal(v[1].ref.options.opacity, 0.5)
    assert.deepEqual(v[1].target.toArray(), [0, 0, 0])
  }
  const cleared = await planDisplay(v, [['ref', 'ortho', null]])
  assert.ok(cleared.every((d) => d.ref === null))
  await assert.rejects(
    planDisplay(v, [panel('top', 0)], [], async () => {
      throw Error('decode')
    }),
    /decode/,
  )
})

test('overlay is independent of shading and validated per target', async () => {
  const v = views()
  const draft = await planDisplay(v, [
    ['overlay', 'all', true],
    ['shade', 'all', 'wireframe'],
    ['shade', 'ortho', 'clay'],
    ['overlay', 'front', false],
    ['shade', 'perspective', 'solid'],
  ])
  assert.deepEqual(draft[0].style, { mode: 'solid', opacity: 1, overlay: true })
  assert.deepEqual(draft[1].style, { mode: 'clay', opacity: 1 })
  assert.deepEqual(draft[2].style, { mode: 'clay', opacity: 1, overlay: true })
  for (const invalid of [
    ['overlay', 'all', 1],
    ['shade', 'all', 'clay', 0.25],
  ]) {
    await assert.rejects(planDisplay(v, [['overlay', 'all', true], invalid]))
  }
  for (const view of v) assert.deepEqual(view.style, defaultStyle())
})

test('mixed passes report the original tuple position for invalid view bounds', async () => {
  await assert.rejects(
    planDisplay(views(), [['zoom', 'front', 1e9]], [], load, [3]),
    /#4 zoom.*help: view/,
  )
})

test('only wireframe and x-ray accept translucent shading', async () => {
  for (const mode of ['albedo', 'normal', 'roughness', 'metalness', 'ao', 'uv'])
    await assert.rejects(planDisplay(views(), [['shade', 'all', mode, 0.3]]), /opacity/)
})
