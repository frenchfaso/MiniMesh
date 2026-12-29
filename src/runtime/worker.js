import * as THREE from 'three/webgpu'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { decodeGame } from './package.js'
import { gameWorld } from './world.js'
import { createPlayer } from './player.js'
import { behaviors } from './simulation.js'
import { inspectMotion } from '../animation/inspect.js'

// Standalone classic worker. The port carries one compiled world, then only
// input, a heartbeat and requested reads. Nothing in here depends on the DOM.
self.onmessage = ({ ports: [port] }) => {
  self.onmessage = null
  port.postMessage({ boot: true })
  port.onmessageerror = () => port.postMessage({ error: 'Failed to transfer the game package' })
  const fail = (error) => port.postMessage({ error: String(error?.message ?? error).slice(0, 400) })
  self.addEventListener('unhandledrejection', (e) => fail(e.reason))
  port.onmessage = ({ data }) => {
    port.onmessage = null
    start(port, data, fail).catch(fail)
  }
}
async function start(port, { packet, options, allowed, size, webgl }, fail) {
  port.postMessage({ phase: 'renderer' })
  const canvas = new OffscreenCanvas(...size)
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    alpha: true,
    forceWebGL: webgl,
  })
  renderer.onDeviceLost = () => fail('Graphics device lost. Restart Play.')
  await renderer.init()
  renderer.toneMapping = THREE.NeutralToneMapping
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2'
  port.postMessage({ phase: 'scene' })
  if (packet instanceof Uint8Array) packet = await decodeGame(packet)
  const { scene, world, graph, animation, camera, target, assets, mixers } = gameWorld(packet)
  packet = null
  let width, height
  function resize([w, h]) {
    if (w === width && h === height) return
    width = w
    height = h
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  if (!scene.environment) {
    const room = new RoomEnvironment(),
      pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(room, 0.04).texture
    room.dispose()
    pmrem.dispose()
  }
  resize(size)
  const label = { textContent: '' }
  port.postMessage({ phase: 'behaviors' })
  const modules = await behaviors(THREE, scene, camera, graph, allowed)
  const player = createPlayer({
    world,
    graph: () => graph,
    animation: () => animation,
    camera,
    target,
    modules,
    label,
  })
  player.start(options)
  const view = { camera, key: 'perspective', style: { mode: 'solid' } }
  function draw() {
    camera.updateMatrixWorld()
    view.h = height
    graph?.ground?.select(view)
    assets.draw(camera, () => renderer.render(scene, camera))
  }
  function status() {
    return { info: { ...player.info(), backend }, title: label.textContent }
  }
  function query([op, ...args]) {
    if (op === 'components') {
      if (!graph) throw Error('Name a scene first')
      return graph.components(...args)
    }
    if (op === 'pose') return inspectMotion(animation, op, ...args)
    if (!graph?.ground) throw Error('Add terrain to the active scene. See help terrain')
    if (op === 'terrain') return graph.ground.info(...args)
    if (['ground', 'ray', 'route'].includes(op)) return graph.ground[op](...args)
    throw Error('Unknown runtime query')
  }

  draw()
  function present(data) {
    const bitmap = canvas.transferToImageBitmap()
    port.postMessage({ ...data, bitmap }, [bitmap])
  }
  present({ ready: true, ...status() })
  let last = 0
  port.onmessage = ({ data }) => {
    if (data.query) {
      try {
        port.postMessage({ id: data.id, result: query(data.query) })
      } catch (e) {
        port.postMessage({ id: data.id, failure: e.message })
      }
      return
    }
    try {
      if (data.stop) {
        player.exit()
        renderer.dispose()
        port.postMessage({ done: true })
        return
      }
      resize(data.size)
      player.tick(data.dt, data.pad, data.keys, data.drag, data.zoom)
      for (const mixer of mixers) mixer.update(data.dt)
      draw()
      const now = performance.now()
      if (now - last > 100) {
        present(status())
        last = now
      } else present()
    } catch (error) {
      fail(error)
    }
  }
}
