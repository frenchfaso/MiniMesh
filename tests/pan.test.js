import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, OrthographicCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { threeFingerPan } from '../src/viewport/pan.js'

// Model bubbling from a viewport to the document where OrbitControls tracks drags.
function viewport(ortho = false) {
  const el = Object.assign(new EventTarget(), {
    style: {},
    ownerDocument: new EventTarget(),
    clientWidth: 400,
    clientHeight: 400,
    setPointerCapture() {},
    releasePointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
  })
  const camera = ortho ? new OrthographicCamera(-2, 2, 2, -2) : new PerspectiveCamera(60, 1)
  camera.position.z = 5
  const controls = new OrbitControls(camera, el)
  camera.updateMatrixWorld()
  threeFingerPan(el, controls)
  const send = (type, id, x = 0, y = 0, pointerType = 'touch') => {
    const event = Object.assign(new Event('pointer' + type, { bubbles: true }), {
      pointerId: id,
      clientX: x,
      clientY: y,
      pageX: x,
      pageY: y,
      pointerType,
      button: 0,
    })
    el.dispatchEvent(event)
    if (!event.cancelBubble) el.ownerDocument.dispatchEvent(event)
  }
  return { send, controls, camera }
}

for (const ortho of [false, true])
  test(
    'three contacts pan by the centroid with no rotation or zoom in ' +
      (ortho ? 'orthographic' : 'perspective'),
    () => {
      const { send, controls, camera } = viewport(ortho)
      const { controls: expected } = viewport(ortho)
      const start = camera.position.clone()
      for (let i = 1; i <= 3; i++) send('down', i, i * 50, 100)
      for (let i = 1; i <= 3; i++) send('move', i, i * 50 + 30, 85)
      expected.pan(30, -15)
      assert.ok(controls.target.length() > 0)
      assert.ok(controls.target.distanceTo(expected.target) < 1e-8)
      assert.ok(camera.position.clone().sub(controls.target).distanceTo(start) < 1e-8)
      assert.equal(camera.zoom, 1)
      const before = controls.target.clone()
      send('move', 1, 70, 85)
      send('move', 3, 190, 85)
      assert.ok(controls.target.distanceTo(before) < 1e-8)
      assert.equal(camera.zoom, 1)
    },
  )

test('fourth contact suspends pan, lifting fingers does not orbit, next drag works', () => {
  const { send, camera, controls } = viewport()
  const before = camera.position.clone()
  for (let i = 1; i <= 4; i++) send('down', i, i * 20, 0)
  send('move', 1, 45, 0)
  assert.ok(controls.target.equals(new Vector3()))
  send('cancel', 4)
  send('move', 1, 75, 0)
  assert.ok(controls.target.length() > 0)
  const after = camera.position.clone()
  send('up', 3)
  send('move', 2, 100, 100)
  send('up', 2)
  send('move', 1, 40, 40)
  send('up', 1)
  assert.ok(camera.position.distanceTo(after) < 1e-8)
  send('down', 5, 0, 0)
  send('move', 5, 30, 30)
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(before) > 0.01)
})

test('two-touch pinch and ordinary mouse orbit remain available', () => {
  const { send, camera } = viewport()
  send('down', 1, 50, 100)
  send('down', 2, 150, 100)
  send('move', 2, 200, 100)
  assert.ok(camera.position.length() < 5)
  send('up', 2)
  send('up', 1)
  const before = camera.position.clone()
  send('down', 3, 40, 40, 'mouse')
  send('move', 3, 100, 40, 'mouse')
  assert.ok(camera.position.distanceTo(before) > 0.01)
})
