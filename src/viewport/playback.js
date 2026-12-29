import { createPlayMode } from './play-mode.js'
import { Box3, Vector3, MeshBasicMaterial, DoubleSide } from 'three/webgpu'
import { check, finite, record, round } from '../animation/schema.js'
import { position, vec } from '../animation/rig.js'
import { drawView } from './shading.js'

const ghosts = [0x629eff, 0xffac76].map(
  (color) =>
    new MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.115,
      side: DoubleSide,
      depthWrite: false,
    }),
)
export function createPlayback(stage, views, invalidate) {
  let afterExit
  let controller,
    runtime,
    imports = [],
    playStart
  let animation = null,
    clip = null,
    time = 0,
    speed = 0,
    stamp = 0,
    sheet = null,
    debug = {},
    trails = []
  const canvas = document.createElement('canvas')
  canvas.className = 'motion-feedback'
  canvas.hidden = true
  document.body.append(canvas)
  const ctx = canvas.getContext('2d')
  function connect(options) {
    controller = createPlayMode({
      ...options,
      views,
      invalidate,
      animation: () => animation,
      graph: () => runtime,
      onExit: (gym) => {
        if (gym) clearPlayback()
        if (afterExit) queueMicrotask(afterExit)
        if (playStart !== undefined) {
          for (const motion of imports) motion.restore(motion.saved)
          playStart = undefined
        }
        stamp = performance.now()
        invalidate()
      },
    })
  }
  function info() {
    const active = controller?.info()
    if (active) return { clip: active.clip, time: active.time, playing: true, controller: active }
    return {
      ...(controller?.error && { scriptError: controller.error }),
      clip: clip?.name ?? null,
      time: round(time),
      playing: !!speed,
      speed,
      ...(sheet ? { sheet: { count: sheet.count, view: sheet.view.key } } : {}),
      debug: structuredClone(debug),
    }
  }
  function exitSheet() {
    sheet = null
    delete stage.dataset.sheet
    invalidate()
  }
  function clearPlayback() {
    exitSheet()
    speed = 0
    clip = null
    time = 0
    trails = []
  }
  function stop() {
    clearPlayback()
    animation?.reset()
  }
  function install(next, graph, motions = []) {
    controller?.exit()
    imports = motions
    runtime = graph
    animation = next
    debug = {}
    stop()
    controller?.refresh()
  }
  function buildTrails() {
    trails = []
    if (!clip || !debug.trails?.length) return
    const saved = animation.capture()
    try {
      trails = debug.trails.map(() => [])
      for (let i = 0; i <= 40; i++) {
        animation.sample(clip.name, clip.duration * (i / 40))
        debug.trails.forEach((id, j) => trails[j].push(position(animation.rig.get(id))))
      }
    } finally {
      animation.restore(saved)
    }
  }
  function command([op, name, a, b]) {
    if (op === 'controller') {
      controller.start(name)
      return info()
    }
    // A rejected seek, sheet or debug request must not interrupt Play Mode.
    if (op === 'stop' || op === 'pause') {
      controller.exit()
      if (op === 'stop') stop()
      else speed = 0
    } else if (op === 'debug') {
      check(
        record(name) &&
          Object.keys(name).every((k) => ['bones', 'ik', 'trails', 'onion'].includes(k)),
        'Expected {bones,ik,trails,onion}',
      )
      for (const key of ['bones', 'ik'])
        check(
          name[key] === undefined || typeof name[key] === 'boolean',
          'Expected boolean debug flag',
        )
      if (name.onion !== undefined)
        check(
          finite(name.onion) && name.onion >= 0 && name.onion <= 300,
          'Expected onion offset in seconds',
        )
      if (name.trails !== undefined)
        check(
          Array.isArray(name.trails) &&
            name.trails.length <= 16 &&
            name.trails.every((id) => animation?.rig.nodes.has(id)),
          'Expected up to 16 trail IDs',
        )
      controller.exit()
      debug = structuredClone(name)
      buildTrails()
    } else {
      check(animation, 'Create an animation first')
      const next = animation.clip(name)
      let start = 0,
        rate = 0,
        tiles = null
      if (op === 'play') {
        rate = a ?? 1
        check(finite(rate) && rate > 0 && rate <= 16, 'Expected playback speed in (0,16]')
        start = clip === next && time < next.duration ? time : 0
      } else if (op === 'seek') {
        check(finite(a) && a >= 0 && a <= next.duration, 'Time outside clip')
        start = a
      } else if (op === 'sheet') {
        const count = a ?? 8,
          view = views.find((v) => v.key === (b ?? 'perspective'))
        check(
          view && Number.isInteger(count) && count >= 2 && count <= 16,
          'Expected 2–16 samples and a view name',
        )
        tiles = { view, count }
      } else throw Error('Unknown playback command')
      controller.exit()
      animation.sample(name, start)
      clip = next
      time = start
      speed = rate
      stamp = performance.now()
      exitSheet()
      sheet = tiles
      if (sheet) stage.dataset.sheet = 'true'
      buildTrails()
    }
    invalidate()
    return info()
  }

  function begin() {
    if (controller?.tick()) {
      if (imports.length) {
        if (playStart === undefined) {
          playStart = performance.now()
          for (const motion of imports) motion.saved = motion.capture()
        }
        const elapsed = (performance.now() - playStart) / 1000
        for (const motion of imports) {
          const c = motion.clips.values().next().value
          motion.sample(c.name, elapsed % (c.duration || 1))
        }
      }
      canvas.hidden = true
      return
    }
    if (speed) {
      const now = performance.now()
      time += (Math.max(0, now - stamp) * speed) / 1000
      stamp = now
      if (time >= clip.duration) {
        if (clip.repeat === 'loop') time %= clip.duration
        else {
          time = clip.duration
          speed = 0
        }
      }
      animation.sample(clip.name, time)
      if (speed) invalidate()
    }
    canvas.hidden = !(sheet || debug.bones || debug.ik || trails.length)
    if (!canvas.hidden) {
      const ratio = Math.min(2, devicePixelRatio)
      const width = Math.floor(stage.clientWidth * ratio)
      const height = Math.floor(stage.clientHeight * ratio)
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, stage.clientWidth, stage.clientHeight)
    }
  }

  function drawDebug(camera, x, y, w, h) {
    if (!animation || canvas.hidden) return
    const rig = animation.rig
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.clip()
    const project = (p) => {
      const v = p.clone().project(camera)
      return [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2]
    }
    function line(points, color, width = 1.5) {
      ctx.beginPath()
      for (const p of points) ctx.lineTo(...project(p))
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
    }
    function dot(p, color, r = 3) {
      ctx.beginPath()
      ctx.arc(...project(p), r, 0, Math.PI * 2)
      ctx.strokeStyle = '#171526'
      ctx.lineWidth = 1.5
      ctx.fillStyle = color
      ctx.fill()
      ctx.stroke()
    }
    for (const trail of trails) line(trail, '#ffb962')
    if (debug.bones) {
      for (const n of rig.nodes.values())
        if (n.isBone) {
          const p = position(n)
          if (n.parent.isBone) line([position(n.parent), p], '#63e1dd', 2.5)
          dot(p, '#bdfffa')
        }
    }
    if (debug.ik) {
      for (const layer of [animation.globals, clip])
        for (const c of layer?.chains ?? []) {
          const target = (v) => (typeof v === 'string' ? position(rig.get(v)) : vec(v))
          const pole = clip?.poles.get(c.path[0].name) ?? layer.poles.get(c.path[0].name) ?? c.pole
          line([...c.path.map(position), target(c.goal)], '#ffa66e')
          dot(target(c.goal), '#ffc04a', 5)
          if (pole) {
            line([position(c.path[1]), target(pole)], '#ee91d5')
            dot(target(pole), '#ee91d5')
          }
        }
    }
    ctx.restore()
  }

  // Three updates each skeleton once per frame. Sheets and onion skins
  // intentionally draw several different poses in a single frame.
  function refreshSkin() {
    for (const id of animation.rig.skins.keys()) animation.rig.meshes.get(id).skeleton.update()
  }

  function onion(renderer, scene, camera) {
    if (controller?.active || !debug.onion || !clip) return
    const pose = animation.capture(),
      previous = scene.overrideMaterial
    try {
      for (const [i, t] of [time - debug.onion, time + debug.onion].entries()) {
        if (t < 0 || t > clip.duration) continue
        animation.sample(clip.name, t)
        refreshSkin()
        scene.overrideMaterial = ghosts[i]
        renderer.render(scene, camera)
      }
    } finally {
      scene.overrideMaterial = previous
      animation.restore(pose)
      refreshSkin()
    }
  }

  // All tiles share one framing computed from the union of the sampled poses.
  function drawSheet(renderer, scene, world) {
    if (!sheet) return false
    const { view, count } = sheet
    const width = stage.clientWidth,
      height = stage.clientHeight
    const cols = Math.max(1, Math.min(count, Math.round(Math.sqrt((count * width) / height))))
    const rows = Math.ceil(count / cols),
      w = Math.floor(width / cols),
      h = Math.floor((height - 48) / rows)
    if (w < 2 || h < 2) return false
    const samples = Array.from(
      { length: count },
      (_, i) => clip.duration * (i / (clip.repeat === 'loop' ? count : count - 1)),
    )
    const box = new Box3(),
      pose = animation.capture()
    try {
      for (const t of samples) {
        animation.sample(clip.name, t)
        box.expandByObject(world, true)
      }
      const center = box.getCenter(new Vector3()),
        size = box.getSize(new Vector3())
      const cam = view.camera.clone(),
        ratio = w / h
      const dir = cam.position.clone().sub(view.target).normalize()
      let distance = Math.max(10, size.length() * 2)
      if (cam.isPerspectiveCamera) {
        cam.aspect = ratio
        distance = Math.max(
          0.1,
          (0.57 * size.length()) /
            Math.sin(Math.atan(Math.tan((cam.fov * Math.PI) / 360) * Math.min(1, ratio))),
        )
      } else {
        const span =
          1.3 *
          Math.max(
            0.01,
            view.key === 'top' ? size.z : size.y,
            (view.key === 'left' ? size.z : size.x) / ratio,
          )
        cam.zoom = 1
        cam.left = (-span * ratio) / 2
        cam.right = -cam.left
        cam.top = span / 2
        cam.bottom = -cam.top
      }
      cam.position.copy(center).addScaledVector(dir, distance)
      cam.lookAt(center)
      cam.updateProjectionMatrix()
      cam.updateMatrixWorld()
      for (const [i, t] of samples.entries()) {
        const x = (i % cols) * w,
          y = 48 + Math.floor(i / cols) * h
        animation.sample(clip.name, t)
        refreshSkin()
        renderer.setViewport(x, y, w, h)
        renderer.setScissor(x, y, w, h)
        drawView(renderer, scene, world, { ...view, camera: cam })
        drawDebug(cam, x, y, w, h)
        ctx.strokeStyle = '#ffffff1c'
        ctx.lineWidth = 1
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
        ctx.fillStyle = '#cec7ef'
        ctx.font = '12px ui-monospace, monospace'
        ctx.fillText(t.toFixed(3) + 's', x + 9, y + h - 10)
      }
      ctx.fillStyle = '#eeeaff'
      ctx.font = '600 13px system-ui'
      ctx.fillText(clip.name + '  ·  ' + view.name, width * 0.55, 31)
    } finally {
      animation.restore(pose)
      refreshSkin()
    }
    return true
  }
  return {
    connect,
    onExit(fn) {
      afterExit = fn
    },
    leave: () => controller?.exit(),
    install,
    command,
    info,
    begin,
    drawSheet,
    onion,
    drawDebug,
    terrainView(v) {
      runtime?.ground?.select(controller?.active ? { ...v, style: { mode: 'solid' } } : v)
    },
    get playing() {
      return controller?.active
    },
    get outdoors() {
      return !!runtime?.ground
    },
    exitSheet,
    get animation() {
      return animation
    },
  }
}
