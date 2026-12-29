import { commandError } from '../api/commands.js'
import { Vector3 } from 'three'

// Screen right and screen up as signed world axes. Left looks down +X.
const planes = {
  front: [0, 1, 1],
  top: [0, 2, -1],
  left: [2, 1, 1],
  back: [0, 1, 1, -1],
  right: [2, 1, 1, -1],
  bottom: [0, 2, 1],
}
const vector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite)
const positive = (x) => Number.isFinite(x) && x > 0
const alpha = (x) => Number.isFinite(x) && x >= 0 && x <= 1
const viewNames = ['perspective', 'front', 'top', 'left']
export const defaultStyle = () => ({ mode: 'solid', opacity: 1 })

export function planePoint(key, u, v) {
  const [x, y, sign, horizontal = 1] = planes[key]
  return new Vector3().setComponent(x, horizontal * u).setComponent(y, sign * v)
}

export async function decode(src) {
  const url = new URL(src, location.href)
  if (
    !/^data:image\/(png|jpeg|webp|bmp);base64,/i.test(src) &&
    (url.origin !== location.origin || !/^https?:$/.test(url.protocol))
  )
    throw Error('Use a same-origin bitmap or a raster data URL')
  const img = new Image()
  img.src = url.href
  try {
    await img.decode()
  } catch {
    throw Error(
      url.protocol === 'data:'
        ? 'Cannot decode embedded bitmap'
        : 'Cannot decode bitmap ' + url.pathname.slice(-100),
    )
  }
  return img
}

export function reference(img, source, options) {
  const { naturalWidth: w, naturalHeight: h } = img
  const opt = {
    height: 6,
    opacity: 0.5,
    center: [0, 0],
    crop: [0, 0, w, h],
    layer: 'back',
    flip: false,
    ...options,
  }
  for (const k of Object.keys(opt))
    if (!['height', 'opacity', 'center', 'crop', 'layer', 'flip'].includes(k))
      throw Error('Unknown reference option ' + k)
  const { height, opacity, center, crop, layer, flip } = opt
  if (
    !positive(height) ||
    !alpha(opacity) ||
    !vector(center, 2) ||
    !['front', 'back'].includes(layer) ||
    typeof flip !== 'boolean'
  )
    throw Error('Invalid reference dimensions, opacity, center, layer or flip')
  if (
    !vector(crop, 4) ||
    crop.some((x) => !Number.isInteger(x)) ||
    crop[0] < 0 ||
    crop[1] < 0 ||
    crop[2] <= 0 ||
    crop[3] <= 0 ||
    crop[0] + crop[2] > w ||
    crop[1] + crop[3] > h
  )
    throw Error('Crop outside bitmap ' + w + 'x' + h)
  return { img, source, options: structuredClone(opt) }
}

// Use the same view/projection matrix as the mesh, including off-center framing.
export function bitmapRect(key, options, camera, w, h) {
  const {
    height,
    crop,
    center: [u, v],
  } = options
  const width = (height * crop[2]) / crop[3]
  const p = planePoint(key, u - width / 2, v + height / 2).project(camera)
  const q = planePoint(key, u + width / 2, v - height / 2).project(camera)
  return [((1 + p.x) * w) / 2, ((1 - p.y) * h) / 2, ((q.x - p.x) * w) / 2, ((p.y - q.y) * h) / 2]
}
export function paintBitmap(v, ctx) {
  const ref = v.ref
  if (!ref || !ref.options.opacity) return
  const { img, options } = ref
  const [x, y, w, h] = bitmapRect(v.key, options, v.camera, v.w, v.h)
  ctx.save()
  ctx.globalAlpha = options.opacity
  ctx.translate(options.flip ? x + w : x, y)
  if (options.flip) ctx.scale(-1, 1)
  ctx.drawImage(img, ...options.crop, 0, 0, w, h)
  ctx.restore()
}

function selected(draft, key, allowPerspective) {
  if (key === 'ortho') return draft.slice(1)
  if (allowPerspective && key === 'all') return draft
  if (!viewNames.includes(key) || (!allowPerspective && key === 'perspective'))
    throw Error('Expected orthographic view or ortho')
  return draft.filter((v) => v.key === key)
}
function fitRefs(draft, margin = 1.1) {
  if (!positive(margin) || margin < 1 || margin > 100) throw Error('Invalid reference margin')
  const bounds = [[], [], []]
  for (const v of draft.slice(1)) {
    if (!v.ref) continue
    const { height, crop, center } = v.ref.options
    const [x, y, sign, horizontal = 1] = planes[v.key]
    const width = (height * crop[2]) / crop[3]
    bounds[x].push(horizontal * center[0] - width / 2, horizontal * center[0] + width / 2)
    bounds[y].push(sign * center[1] - height / 2, sign * center[1] + height / 2)
  }
  if (!bounds.some((a) => a.length)) throw Error('No references to frame')
  const target = bounds.map((a) => (a.length ? (Math.max(...a) + Math.min(...a)) / 2 : 0))
  const size = bounds.map((a) => (a.length ? Math.max(...a) - Math.min(...a) : 0))
  let span = 0
  for (const v of draft.slice(1)) {
    if (v.hidden) continue
    const [x, y] = planes[v.key]
    span = Math.max(span, (size[x] * v.h) / v.w, size[y])
  }
  if (!span) throw Error('Show an orthographic view first')
  for (const v of draft.slice(1)) {
    v.center = new Vector3(...target)
    v.height = span * margin
  }
}

function validateOrtho(targets) {
  for (const v of targets) {
    if (v.key === 'perspective') continue
    if (
      !positive(v.height) ||
      v.height < 0.0001 ||
      v.height > 1e6 ||
      v.center.toArray().some((n) => Math.abs(n) > 1e6)
    )
      throw Error('Invalid ortho target or visible height')
  }
}

// Stage everything, including image decode, before changing any live view.
export async function planDisplay(views, commands, assets = [], load = decode, indices) {
  const draft = views.map((v) => ({
    key: v.key,
    hidden: v.el.hidden,
    w: v.w,
    h: v.h,
    center: v.target.clone(),
    height: v.span / v.camera.zoom,
    ref: v.ref,
    style: v.style,
  }))
  const decoded = new Map()
  for (const [index, tuple] of commands.entries()) {
    try {
      const [op, key, arg, b, c, d] = tuple
      if (op === 'fitrefs') {
        fitRefs(draft, key)
        validateOrtho(draft)
        continue
      }
      const targets =
        op === 'ref' && ['back', 'right', 'bottom'].includes(key)
          ? draft.filter((v) => v.key === key)
          : selected(draft, op === 'ortho' ? 'ortho' : key, op === 'shade' || op === 'overlay')
      for (const v of targets) {
        if (op === 'ref') {
          if (arg === null) {
            v.ref = null
            continue
          }
          if (typeof arg === 'object' && !Array.isArray(arg)) {
            if (!v.ref && key === 'ortho') continue
            if (!v.ref) throw Error('No reference in ' + v.key)
            v.ref = {
              ...reference(v.ref.img, v.ref.source, { ...v.ref.options, ...arg }),
              path: v.ref.path,
            }
            continue
          }
          if (typeof arg !== 'string' || !arg) throw Error('Expected bitmap path, patch or null')
          const asset = assets.find((a) => a.name === arg)
          if (!decoded.has(arg)) decoded.set(arg, await load(asset?.data ?? arg))
          if (d != null && (typeof d !== 'object' || Array.isArray(d)))
            throw Error('Expected reference options')
          v.ref = reference(decoded.get(arg), arg.startsWith('data:') ? 'embedded' : arg, {
            height: b ?? 6,
            opacity: c ?? 0.5,
            ...d,
          })
          v.ref.path = asset?.data ?? arg
        } else if (op === 'shade') {
          if (
            ![
              'solid',
              'clay',
              'wireframe',
              'xray',
              'albedo',
              'normal',
              'roughness',
              'metalness',
              'ao',
              'uv',
              'slope',
              'surface',
              'walk',
            ].includes(arg)
          )
            throw Error('Unknown shading mode. See help view')
          const opacity = b ?? (arg === 'xray' ? 0.32 : 1)
          if (!alpha(opacity) || (!['wireframe', 'xray'].includes(arg) && opacity !== 1))
            throw Error('Invalid shading opacity. Use 0–1 with wireframe or xray only')
          v.style = { ...v.style, mode: arg, opacity }
        } else if (op === 'overlay') {
          if (typeof arg !== 'boolean') throw Error('Expected overlay true or false')
          v.style = { ...v.style }
          if (arg) v.style.overlay = true
          else delete v.style.overlay
        } else if (op === 'ortho') {
          if (!positive(arg)) throw Error('Expected positive visible height')
          if (!vector(key, 3)) throw Error('Expected target [x,y,z]')
          v.center = new Vector3(...key)
          v.height = arg
        } else if (op === 'zoom') {
          if (!positive(arg)) throw Error('Zoom factor must be positive')
          v.height /= arg
        } else if (op === 'pan') {
          if (key !== 'ortho' && vector(arg, 2)) v.center.add(planePoint(v.key, ...arg))
          else if (vector(arg, 3)) v.center.add(new Vector3(...arg))
          else throw Error('Expected world delta [x,y,z] or individual view delta [u,v]')
        } else throw Error('Unknown display command')
      }
      validateOrtho(targets)
    } catch (error) {
      throw commandError(indices?.[index] ?? index, tuple, error.message)
    }
  }
  return draft
}
