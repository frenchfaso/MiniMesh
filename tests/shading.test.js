import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { drawView, registerPolygons } from '../src/viewport/shading.js'

test('quad overlay omits diagonals and restores mesh even when rendering fails', () => {
  const scene = new T.Scene(),
    world = new T.Group()
  scene.add(world)
  const geometry = new T.PlaneGeometry()
  registerPolygons(geometry, [[0, 1, 3, 2]])
  const original = new T.MeshStandardMaterial({ color: 0xff0000 })
  const obj = new T.Mesh(geometry, original)
  obj.position.x = 2
  world.add(obj)
  let edges,
    disposed = false
  const renderer = {
    render() {
      assert.equal(scene.children.length, 2)
      assert.equal(world.children.length, 1)
      assert.equal(obj.material.polygonOffset, true)
      assert.notEqual(obj.material.color.getHex(), 0xff0000)
      const wire = scene.children[1]
      assert.equal(wire.geometry.index.count, 8)
      assert.equal(wire.matrix.elements[12], 2)
      edges = wire.geometry
      edges.addEventListener('dispose', () => (disposed = true))
      throw Error('render interrupted')
    },
  }
  assert.throws(
    () => drawView(renderer, scene, world, { style: { mode: 'clay', opacity: 1, overlay: true } }),
    /interrupted/,
  )
  assert.equal(scene.children.length, 1)
  assert.equal(obj.material, original)
  assert.equal(original.polygonOffset, false)
  drawView(
    {
      render() {
        assert.equal(world.visible, false)
        assert.equal(scene.children[1].geometry, edges)
        assert.equal(scene.children[1].material.opacity, 0.3)
      },
    },
    scene,
    world,
    { style: { mode: 'wireframe', opacity: 0.3 } },
  )
  assert.equal(world.visible, true)
  geometry.dispose()
  assert.equal(disposed, true)
})

test('instances share line buffers but keep separate transforms and respect hidden parents', () => {
  const scene = new T.Scene(),
    world = new T.Group(),
    hidden = new T.Group()
  const a = new T.Mesh(new T.BoxGeometry()),
    b = a.clone()
  a.position.x = -3
  b.position.x = 3
  hidden.visible = false
  hidden.add(a.clone())
  world.add(a, b, hidden)
  scene.add(world)
  const renderer = {
    render() {
      const lines = scene.children.filter((n) => n.isLineSegments)
      assert.equal(lines.length, 2)
      assert.equal(lines[0].geometry, lines[1].geometry)
      assert.deepEqual(
        lines.map((l) => l.matrix.elements[12]),
        [-3, 3],
      )
    },
  }
  for (const mode of ['wireframe', 'solid'])
    drawView(renderer, scene, world, { style: { mode, opacity: 1, overlay: true } })
  assert.deepEqual(scene.children, [world])
})
