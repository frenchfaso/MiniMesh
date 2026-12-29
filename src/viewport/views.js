import { setupTheme, theme } from './theme.js'
import { runtimeSession } from './session.js'
import { localURL } from './images.js'
import { inspectionMap } from './inspection.js'
import { createAssets } from '../assets/runtime.js'
import { createPlayback } from './playback.js'
import * as T from 'three/webgpu'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { drawView } from './shading.js'
import { navigation } from './navigation.js'
import { defaultStyle, paintBitmap, planDisplay, planePoint } from './references.js'
import { vec } from '../model/topology.js'
const stage = document.querySelector('main'),
  views = []
const scene = new T.Scene()
export const world = new T.Group()
export const gameAssets = createAssets()
export const playback = createPlayback(stage, views, invalidate)
const sun = new T.DirectionalLight(0xfffaff, 2.1),
  rim = new T.DirectionalLight(0xb1aaff, 2.5)
const sky = new T.HemisphereLight(0xfafaff, 0x9996c7, 1.55)
scene.add(world, sun, rim, sky)
let lightName = 'studio',
  customLight,
  customPath,
  inspection,
  yaw = 0
const lightingPresets = {
  studio: [2.1, 2.5, 1.55, 0.28, [4, 8, 6]],
  outdoor: [3.4, 0.4, 1.8, 0.4, [7, 9, -2]],
  soft: [0.6, 0.6, 1.35, 0.8, [-4, 7, 5]],
  hard: [4, 0.15, 0.25, 0.18, [-6, 3, 4]],
}
export async function setLight(path, label, degrees = 0) {
  if (typeof path !== 'string') throw Error('Expected a lighting preset or Radiance HDR')
  let env, settings
  if (Object.hasOwn(lightingPresets, path)) {
    settings = lightingPresets[path]
    env = studioMap()
  } else if (path === 'inspect') {
    env = inspection ??= inspectionMap()
    settings = [0, 0, 0, 1, [4, 8, 6]]
  } else {
    if (!/\.hdr$/i.test(path) && !path.startsWith('data:application/octet-stream;base64,'))
      throw Error('Use inspect, studio, outdoor, soft, hard or a .hdr file')
    if (customPath === path) env = customLight
    else {
      const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js')
      env = await new HDRLoader().loadAsync(path.startsWith('data:') ? path : localURL(path))
      env.mapping = T.EquirectangularReflectionMapping
    }
    settings = [0, 0, 0, 1, [4, 8, 6]]
  }
  if (customLight !== env) customLight?.dispose()
  customLight = Object.hasOwn(lightingPresets, path) || path === 'inspect' ? null : env
  customPath = customLight ? path : null
  scene.environment = env
  yaw = degrees % 360
  scene.environmentRotation.y = T.MathUtils.degToRad(yaw)
  const [a, b, c, intensity, position] = settings
  sun.intensity = a
  rim.intensity = b
  sky.intensity = c
  scene.environmentIntensity = intensity
  sun.position
    .fromArray(position)
    .applyAxisAngle(new T.Vector3(0, 1, 0), scene.environmentRotation.y)
  rim.position.set(-6, 3, -4).applyAxisAngle(new T.Vector3(0, 1, 0), scene.environmentRotation.y)
  lightName = label.startsWith('data:') ? 'hdr' : label
  invalidate()
  return 'ok'
}
let refreshControls,
  renderer,
  scheduled = false,
  grid = true,
  axes = true,
  current = 'quad'
const toolbar = document.querySelector('nav')
let controlsBox
function measureControls() {
  controlsBox = toolbar.getBoundingClientRect()
  for (const v of views) v.guide = null
  invalidate()
}

function guide(v) {
  const { ctx, w, h, camera, target } = v
  const { palette, axes: colors } = theme
  // Animation changes the model every frame, but often leaves the guides untouched.
  const prev = (v.guide ??= {
    view: new T.Matrix4(),
    projection: new T.Matrix4(),
    target: new T.Vector3(),
  })
  if (
    prev.palette === palette &&
    prev.grid === grid &&
    prev.axes === axes &&
    prev.ref === v.ref &&
    prev.target.equals(target) &&
    prev.view.equals(camera.matrixWorldInverse) &&
    prev.projection.equals(camera.projectionMatrix)
  )
    return
  prev.palette = palette
  prev.grid = grid
  prev.axes = axes
  prev.ref = v.ref
  prev.view.copy(camera.matrixWorldInverse)
  prev.projection.copy(camera.projectionMatrix)
  prev.target.copy(target)
  ctx.setTransform(ctx.canvas.width / w, 0, 0, ctx.canvas.height / h, 0, 0)
  ctx.clearRect(0, 0, w, h)
  if (v.ref?.options.layer === 'front') {
    if (!v.overlay) {
      const canvas = document.createElement('canvas')
      canvas.style.zIndex = 1
      v.el.append(canvas)
      v.overlay = canvas.getContext('2d')
    }
    const overlay = v.overlay
    if (overlay.canvas.width !== ctx.canvas.width || overlay.canvas.height !== ctx.canvas.height) {
      overlay.canvas.width = ctx.canvas.width
      overlay.canvas.height = ctx.canvas.height
    }
    overlay.setTransform(ctx.getTransform())
    overlay.clearRect(0, 0, w, h)
    paintBitmap(v, overlay)
  } else {
    if (v.overlay) {
      v.overlay.canvas.remove()
      v.overlay = null
    }
    paintBitmap(v, ctx)
  }
  function project(p) {
    p.project(camera)
    p.x = (0.5 + p.x * 0.5) * w
    p.y = (0.5 - p.y * 0.5) * h
  }
  const isP = camera.isPerspectiveCamera
  const span = isP
    ? camera.position.distanceTo(target) * 2 * Math.tan((camera.fov * Math.PI) / 360)
    : v.span / camera.zoom
  const step = Math.pow(2, Math.round(Math.log2((span * 32) / h)))
  const flat = v.name === 'Front' ? [0, 1] : v.name === 'Left' ? [2, 1] : [0, 2]
  const center = target.toArray()
  function line(a, b, color, width = 1) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.stroke()
  }
  if (grid) {
    const dir = isP && camera.getWorldDirection(new T.Vector3())
    const limit = isP && camera.position.dot(dir) + 0.05
    const n = Math.ceil(Math.max(w, h) / 24) * 2
    // Batch the grid by weight and reuse the endpoints across all lines.
    const a = new T.Vector3(),
      b = new T.Vector3()
    const minor = new Path2D(),
      major = new Path2D()
    for (const axis of flat) {
      const other = flat.find((i) => i !== axis)
      const axisLine = new Path2D()
      for (let j = -n; j <= n; j++) {
        const t = Math.round(center[other] / step) + j
        a.set(0, 0, 0).setComponent(other, t * step)
        b.copy(a)
        a.setComponent(axis, center[axis] - n * step)
        b.setComponent(axis, center[axis] + n * step)
        if (isP) {
          const da = a.dot(dir),
            db = b.dot(dir)
          if (Math.max(da, db) <= limit) continue
          if (da <= limit) a.lerp(b, (limit - da) / (db - da))
          else if (db <= limit) b.lerp(a, (limit - db) / (da - db))
        }
        project(a)
        project(b)
        const path = !t ? axisLine : t % 5 ? minor : major
        path.moveTo(a.x, a.y)
        path.lineTo(b.x, b.y)
      }
      ctx.lineWidth = 1.25
      ctx.strokeStyle = colors[axis] + 'a8'
      ctx.stroke(axisLine)
    }
    ctx.lineWidth = 0.9
    ctx.strokeStyle = palette.line + '27'
    ctx.stroke(minor)
    ctx.strokeStyle = palette.line + '46'
    ctx.stroke(major)
    if (isP) {
      const fade = ctx.createLinearGradient(0, 0, 0, h)
      fade.addColorStop(0, '#0000')
      fade.addColorStop(0.33, '#000d')
      fade.addColorStop(0.62, '#000')
      fade.addColorStop(1, '#0009')
      ctx.globalCompositeOperation = 'destination-in'
      ctx.fillStyle = fade
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
    }
    project(a.set(0, 0, 0))
    if (a.z < 1) {
      ctx.beginPath()
      ctx.arc(a.x, a.y, 4, 0, 2 * Math.PI)
      ctx.fillStyle = palette.surface
      ctx.fill()
      ctx.strokeStyle = palette.ink
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
  }
  if (!axes || h < 140 || w < 185) return
  const len = isP ? 29 : 22
  const top = v.el.offsetTop
  const inset =
    v.el.offsetLeft + w - 2 * len - 36 < controlsBox.right
      ? Math.max(0, controlsBox.bottom - top)
      : 0
  if (h < inset + 2 * len + 78) return
  const origin = [w - len - 24, inset + len + 22]
  const dirs = [0, 1, 2]
    .map((i) => ({
      i,
      d: new T.Vector3().setComponent(i, 1).applyQuaternion(camera.quaternion.clone().invert()),
    }))
    .sort((a, b) => a.d.z - b.d.z)
  function dot(p, r, color) {
    ctx.beginPath()
    ctx.arc(...p, r, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()
  }
  for (const { i, d } of dirs) {
    if (Math.abs(d.z) > 0.999) continue
    const p = [origin[0] - d.x * len * 0.8, origin[1] + d.y * len * 0.8]
    line(origin, p, colors[i] + '77', 1.6)
    dot(p, 3, colors[i] + '99')
  }
  for (const { i, d } of dirs) {
    if (Math.abs(d.z) > 0.999) continue
    const p = [origin[0] + d.x * len, origin[1] - d.y * len]
    line(origin, p, colors[i], 1.7)
    dot(p, isP ? 9 : 7.5, colors[i])
    ctx.font = 'bold 10px sans-serif'
    ctx.fillStyle = theme.light ? '#ffffff' : '#151515'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('XYZ'[i], p[0], p[1] + 0.5)
  }
  dot(origin, 3, palette.ink)
}
const specs = [
  ['perspective', [7, 5.5, 9]],
  ['front', [0, 0, 100]],
  ['top', [0, 100, 0]],
  ['left', [-100, 0, 0]],
]
export function status() {
  return {
    backend: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2',
    view: current,
    light: lightName,
    ...(yaw && { yaw }),
    grid,
    axes,
  }
}
// Opposite sides are calibration slots for projection, not extra viewports.
const opposite = ['back', 'right', 'bottom'].map((key) => ({
  key,
  el: { hidden: true },
  target: new T.Vector3(),
  camera: { zoom: 1 },
  span: 9,
  style: defaultStyle(),
}))
export function projectionView(key, draft = [...views, ...opposite]) {
  const ref = draft.find((v) => v.key === key)?.ref
  if (!ref) throw Error('Set ref for ' + key + ' before project')
  const { center, crop, height, flip } = ref.options
  return {
    view: key,
    image: ref.path,
    at: planePoint(key, ...center).toArray(),
    crop,
    size: height,
    flip,
  }
}
export function refState() {
  return Object.fromEntries(
    [...views, ...opposite.filter((v) => v.ref)].map((v) => [
      v.key,
      {
        ...v.style,
        ...(v.key === 'perspective'
          ? {}
          : {
              center: v.target.toArray(),
              span: v.span / v.camera.zoom,
              ref: v.ref ? { source: v.ref.source, ...v.ref.options } : null,
            }),
      },
    ]),
  )
}

export async function prepareDisplay(commands, assets, indices) {
  const slots = [...views, ...opposite]
  const next = await planDisplay(slots, commands, assets, undefined, indices)
  const show = () => {
    slots.forEach((v, i) => {
      const { ref, style, center, height } = next[i]
      v.ref = ref
      v.style = style
      if (!v.camera.isOrthographicCamera) return
      const c = v.camera
      c.position.sub(v.target).add(center)
      v.target.copy(center)
      c.zoom = v.span / height
      c.updateProjectionMatrix()
    })
    refreshControls()
    invalidate()
  }
  show.draft = next
  return show
}

// A frame can run after layout changes but before ResizeObserver fires.
// Never mix the new view offsets with a drawing buffer of the previous size.
let stageWidth, stageHeight
export function materialThumbnail(properties, images) {
  const material = new T.MeshStandardMaterial({
    color: properties.color ?? '#ffffff',
    roughness: properties.roughness ?? 0.6,
    metalness: properties.metalness ?? 0,
  })
  const image = images.get(properties.map)
  if (image) {
    material.map = new T.Texture(image)
    material.map.colorSpace = T.SRGBColorSpace
    material.map.needsUpdate = true
  }
  const geometry = new T.SphereGeometry(1, 32, 20)
  try {
    return modelThumbnail(new T.Mesh(geometry, material))
  } finally {
    material.map?.dispose()
    material.dispose()
    geometry.dispose()
  }
}
// A separate camera on the existing renderer. Never reparent the editor world
// or modify any of the four view cameras to produce a library preview.
export function orbitPreview(model = world) {
  const preview = model === world ? scene : new T.Scene()
  if (preview !== scene) {
    preview.add(model, sun.clone(), rim.clone(), sky.clone())
    preview.environment = scene.environment
    preview.environmentIntensity = 0.45
  }
  const camera = new T.PerspectiveCamera(36, 5 / 3, 0.001, 10000)
  const { center, radius } = new T.Box3().setFromObject(model).getBoundingSphere(new T.Sphere())
  const distance = Math.max(0.01, radius) * 3.35
  camera.near = distance / 100
  camera.far = distance * 10
  camera.updateProjectionMatrix()
  return ([yaw, pitch, zoom] = [0.62, 0.36, 1], width = 360) => {
    camera.position
      .setFromSphericalCoords(
        distance / T.MathUtils.clamp(zoom, 0.35, 3),
        Math.PI / 2 - T.MathUtils.clamp(pitch, -1.55, 1.55),
        yaw,
      )
      .add(center)
    camera.lookAt(center)
    const side = Math.min(width, stageWidth, (stageHeight * 5) / 3)
    if (!side) return null
    try {
      renderer.setScissorTest(false)
      renderer.clear()
      renderer.setViewport(0, 0, side, side * 0.6)
      renderer.render(preview, camera)
      return copyView(0, 0, side, side * 0.6, width)
    } finally {
      render()
    }
  }
}

export function modelThumbnail(model) {
  try {
    return orbitPreview(model)()
  } finally {
    model.removeFromParent()
  }
}
export function thumbnail() {
  // Copy immediately after drawing, before either backend clears its swapchain.
  if (playback.playing) return null
  render()
  const v = views.find((view) => !view.el.hidden)
  if (!v?.w || !v.h) return null
  return copyView(v.el.offsetLeft, v.el.offsetTop, v.w, v.h)
}
function copyView(x, y, w, h, width = 360) {
  const c = document.createElement('canvas'),
    ratio = renderer.getPixelRatio()
  c.width = width
  c.height = width * 0.6
  const ctx = c.getContext('2d')
  // Keep the backdrop transparent so saved previews follow the viewing theme.
  const scale = Math.min(c.width / w, c.height / h)
  ctx.drawImage(
    renderer.domElement,
    x * ratio,
    y * ratio,
    w * ratio,
    h * ratio,
    (c.width - w * scale) / 2,
    (c.height - h * scale) / 2,
    w * scale,
    h * scale,
  )
  return c.toDataURL('image/webp', 0.8)
}
function render() {
  if (!renderer) return
  if (stageWidth !== stage.clientWidth || stageHeight !== stage.clientHeight) resize()
  if (!stageWidth || !stageHeight) return
  playback.begin()
  if (playback.playing) return
  gameAssets.draw(views.find((v) => !v.el.hidden).camera, renderViews)
}
function renderViews() {
  renderer.setScissorTest(false)
  renderer.clear()
  renderer.setScissorTest(true)
  if (playback.drawSheet(renderer, scene, world)) return
  const updatedWires = new Set()
  for (const v of views) {
    const { el, camera, w, h } = v
    if (el.hidden || w <= 0 || h <= 0) continue
    camera.updateMatrixWorld()
    playback.terrainView(v)
    guide(v)
    const x = el.offsetLeft,
      y = el.offsetTop
    // Three r188 uses the upper left on both WebGPU and WebGL2.
    renderer.setViewport(x, y, w, h)
    renderer.setScissor(x, y, w, h)
    playback.onion(renderer, scene, camera)
    drawView(renderer, scene, world, v, updatedWires)
    playback.drawDebug(camera, x, y, w, h)
  }
}
export function invalidate() {
  // Synchronous thumbnails and orbit previews must not consume a pending
  // animation frame. Only its own callback can release the scheduling slot.
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    scheduled = false
    render()
  })
}
function resize() {
  stageWidth = stage.clientWidth
  stageHeight = stage.clientHeight
  renderer.setSize(stageWidth, stageHeight, false)
  renderer.setScissor(0, 0, stageWidth, stageHeight)
  for (const v of views) {
    const { el, ctx, camera, span } = v
    if (el.hidden) continue
    const w = (v.w = Math.min(el.clientWidth, stageWidth - el.offsetLeft)),
      h = (v.h = Math.min(el.clientHeight, stageHeight - el.offsetTop))
    if (w <= 0 || h <= 0) continue
    v.guide = null
    const ratio = renderer.getPixelRatio()
    ctx.canvas.width = w * ratio
    ctx.canvas.height = h * ratio
    if (camera.isPerspectiveCamera) camera.aspect = w / h
    else {
      camera.left = (-span * w) / h / 2
      camera.right = -camera.left
      camera.top = span / 2
      camera.bottom = -span / 2
    }
    camera.updateProjectionMatrix()
  }
  invalidate()
}
export function layout(kind, fit = false) {
  if (!['quad', 'wide', ...specs.map((s) => s[0])].includes(kind)) throw Error('Unknown view')
  playback.leave()
  playback.exitSheet()
  current = kind
  const single = !['quad', 'wide'].includes(kind)
  stage.className = single ? 'single' : kind
  for (const v of views) {
    v.el.hidden = single && v.key !== kind
    v.button.title = single ? 'Restore views' : 'Maximize ' + v.key
    v.button.setAttribute('aria-label', v.button.title)
    v.button.title += ' (Space)'
  }
  refreshControls()
  resize()
  if (fit) frame()
}
export function guides(lines = true, triad = lines) {
  grid = !!lines
  axes = !!triad
  refreshControls()
  invalidate()
}
export function reset() {
  for (const v of views) {
    if (v.camera.isPerspectiveCamera) v.camera.fov = 42
    v.camera.position.copy(v.home)
    v.camera.zoom = 1
    v.target.set(0, 0, 0)
    v.camera.lookAt(v.target)
    v.camera.updateProjectionMatrix()
  }
  invalidate()
}
export function frame(margin = 1.28) {
  if (!Number.isFinite(margin) || margin < 1 || margin > 100)
    throw Error('Frame margin must be 1–100')
  const box = new T.Box3().setFromObject(world, true)
  if (box.isEmpty()) return reset()
  const center = box.getCenter(new T.Vector3()),
    size = box.getSize(new T.Vector3())
  const visibleOrthos = views.slice(1).filter((v) => !v.el.hidden)
  const sharedHeight = Math.max(
    0.001,
    ...visibleOrthos.map((v) => {
      const width = v.key === 'left' ? size.z : size.x
      return Math.max(
        (width * Math.max(1, v.h)) / Math.max(1, v.w),
        v.key === 'top' ? size.z : size.y,
      )
    }),
  )
  for (const v of views) {
    if (v.el.hidden && (v.camera.isPerspectiveCamera || !visibleOrthos.length)) continue
    const { camera: c, target, w, h } = v
    const dir = c.position.clone().sub(target).normalize()
    target.copy(center)
    let distance = Math.max(100, size.length() * 2)
    if (c.isPerspectiveCamera) {
      const half = Math.atan(
        Math.tan((c.fov * Math.PI) / 360) * Math.min(1, Math.max(1, w) / Math.max(1, h)),
      )
      distance = (margin * size.length() * 0.5) / Math.sin(half)
    } else {
      c.zoom = v.span / (margin * sharedHeight)
    }
    c.position.copy(center).addScaledVector(dir, distance)
    c.lookAt(center)
    c.updateProjectionMatrix()
  }
  invalidate()
}
export function cameraPose(position, target = [0, 0, 0], fov = 42) {
  if (
    ![position, target].every(
      (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite),
    ) ||
    !Number.isFinite(fov) ||
    fov < 1 ||
    fov > 160 ||
    vec(position).distanceTo(vec(target)) < 0.01
  )
    throw Error('Invalid camera')
  const v = views[0]
  v.camera.position.copy(vec(position))
  v.target.copy(vec(target))
  v.camera.fov = fov
  v.camera.lookAt(v.target)
  v.camera.updateProjectionMatrix()
  invalidate()
}
let lighting
function studioMap() {
  if (!lighting) {
    const room = new RoomEnvironment()
    const pmrem = new T.PMREMGenerator(renderer)
    try {
      lighting = pmrem.fromScene(room, 0.04)
    } finally {
      pmrem.dispose()
      room.dispose()
    }
  }
  return lighting.texture
}

export async function setup(capture) {
  setupTheme(invalidate)
  controlsBox = toolbar.getBoundingClientRect()
  new ResizeObserver(measureControls).observe(toolbar)
  specs.forEach(([key, home], i) => {
    const el = document.createElement('section')
    el.setAttribute('aria-label', key)
    el.innerHTML = '<canvas></canvas>'
    stage.append(el)
    const camera = i
      ? new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 10000)
      : new T.PerspectiveCamera(42, 1, 0.01, 10000)
    if (i === 2) camera.up.set(0, 0, -1)
    views.push({
      key,
      style: defaultStyle(),
      ref: null,
      name: key[0].toUpperCase() + key.slice(1),
      el,
      ctx: el.firstChild.getContext('2d'),
      camera,
      target: new T.Vector3(),
      home: vec(home),
      span: 9,
      w: 1,
      h: 1,
    })
  })
  const r = new T.WebGPURenderer({
    canvas: document.querySelector('#render'),
    antialias: true,
    alpha: true,
    forceWebGL: new URLSearchParams(location.search).has('webgl'),
  })
  await r.init()
  renderer = r
  r.toneMapping = T.NeutralToneMapping
  r.autoClear = false
  await setLight('studio', 'studio')
  r.setPixelRatio(Math.min(2, devicePixelRatio))
  reset()
  refreshControls = navigation(stage, views, {
    frame,
    guides,
    status,
    display: async (command) => (await prepareDisplay([command]))(),
    layout,
    resize,
    invalidate,
    reset: async () => {
      reset()
      frame()
      if (views.some((v) => v.ref)) (await prepareDisplay([['fitrefs']]))()
    },
  })
  layout('quad')
  playback.connect({
    world,
    layout,
    status,
    session: (options) =>
      runtimeSession({ ...options, suspend, capture: () => capture(gameView()) }),
  })
  new ResizeObserver(resize).observe(stage)
}

// Release resident draw resources while the play worker owns the GPU. Keep
// CPU authoring data for instant recovery, including after a worker timeout.
function suspend() {
  const resources = new Set()
  world.traverse((o) => {
    if (o.geometry) resources.add(o.geometry)
    if (o.material)
      for (const m of [o.material].flat()) {
        resources.add(m)
        for (const value of Object.values(m)) if (value?.isTexture) resources.add(value)
      }
  })
  for (const r of resources) {
    r.dispose()
    if (r.isTexture) r.needsUpdate = true
  }
}

export function gameView() {
  const { camera, target } = views[0]
  return {
    position: camera.position.toArray(),
    rotation: camera.quaternion.toArray(),
    fov: camera.fov,
    near: camera.near,
    far: camera.far,
    target: target.toArray(),
    lights: [sun, rim, sky].map((o) => {
      o.updateMatrix()
      return o.toJSON().object
    }),
    environment: scene.environment === lighting?.texture ? null : scene.environment,
    intensity: scene.environmentIntensity,
    yaw: scene.environmentRotation.y,
  }
}
