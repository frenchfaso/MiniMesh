import { registerWebMCP } from './webmcp.js'
import guide from './minimesh.md?raw'
import { isDisplay } from './references.js'
import {
  refState,
  prepareDisplay,
  setup,
  frame,
  layout,
  guides,
  cameraPose,
  reset,
  status,
  world,
} from './views.js'
import { describeMaterials, texturePaths } from './materials.js'
import { prepareImages, queryStats, rebuild } from './objects.js'
import { apply, inspect } from './model.js'

let webmcp = null
let state = { items: [], recipe: [], palette: new Map(), images: new Map() },
  tri = 0
const undo = [],
  redo = []
const stats = () => ({ n: state.items.length, tri })

function history(from, to) {
  if (from.length) {
    tri = rebuild(from.at(-1))
    to.push(state)
    state = from.pop()
  }
  return stats()
}

async function exportModel(binaryFormat) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const buf = await new GLTFExporter().parseAsync(world, { binary: binaryFormat })
  if (!binaryFormat) return buf
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { glb: btoa(binary) }
}

function command(msg, assets) {
  if (msg === 'refs') return structuredClone(refState())
  if (msg === 'materials') return describeMaterials(state.items, state.palette)
  if (msg === 'list') return inspect(state.items)
  if (msg === 'stats') return queryStats(state.items)
  if (msg === 'status') return { ...status(), ...stats(), webmcp: webmcp?.api ?? null }
  if (msg === 'recipe') return [['clear'], ...structuredClone(state.recipe)]
  if (msg === 'glb' || msg === 'gltf') return exportModel(msg === 'glb')
  if (msg === 'undo') return history(undo, redo)
  if (msg === 'redo') return history(redo, undo)
  if (msg === 'reset') {
    reset()
    return 'ok'
  }
  if (msg === 'frame') {
    frame()
    return 'ok'
  }
  if (!Array.isArray(msg) || !msg.length) throw Error('Expected tuple or batch')
  const [op, ...args] = msg
  if (op === 'materials') return describeMaterials(state.items, state.palette, args[0])
  if (op === 'stats') return queryStats(state.items, args[0] ?? undefined, args[1])
  if (op === 'get') return structuredClone(inspect(state.items, ...args))
  if (op === 'view') {
    layout(...args)
    return 'ok'
  }
  if (op === 'guides') {
    guides(...args)
    return 'ok'
  }
  if (op === 'camera') {
    cameraPose(...args)
    return 'ok'
  }
  const batch = structuredClone(Array.isArray(op) ? msg : [msg])
  const fit = batch.at(-1)?.[0] === 'frame' ? batch.pop() : null
  const margin = fit?.[1] ?? 1.28
  if (!Number.isFinite(margin) || margin < 1 || margin > 100) throw Error('Invalid margin')
  const display = batch.filter(isDisplay),
    edits = batch.filter((c) => !isDisplay(c))
  if (assets?.length)
    for (const c of edits)
      texturePaths(c, (path) => assets.find((a) => a.name === path)?.data ?? path)
  const pending = edits.length ? apply(state.items, edits, state.palette) : null
  const images = pending && prepareImages(pending.items, pending.palette, state.images)
  function commit(loaded, show) {
    if (pending) {
      const { items, palette } = pending
      const cut = edits.findLastIndex((c) => c[0] === 'clear')
      const recipe = cut >= 0 ? edits.slice(cut + 1) : state.recipe.concat(edits)
      const next = { items, palette, images: loaded, recipe }
      tri = rebuild(next)
      undo.push(state)
      if (undo.length > 48) undo.shift()
      redo.length = 0
      state = next
    }
    show?.()
    if (fit) frame(margin)
    return stats()
  }
  if (display.length || images instanceof Promise)
    return Promise.all([images, display.length ? prepareDisplay(display, assets) : null]).then(
      ([loaded, show]) => commit(loaded, show),
    )
  return commit(images)
}

function painted() {
  return new Promise((resolve) => {
    // Hidden browser tabs can suspend animation frames.
    const timer = setTimeout(resolve, 600)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer)
        resolve()
      }),
    )
  })
}
async function boot() {
  await setup()
  let queued = null
  function dispatch(msg, assets) {
    const job = queued ? queued.then(() => command(msg, assets)) : command(msg, assets)
    if (job instanceof Promise) {
      const tail = job
        .catch(() => {})
        .then(() => {
          if (queued === tail) queued = null
        })
      queued = tail
    }
    return job
  }
  window.mm = dispatch
  webmcp = await registerWebMCP(async (msg) => {
    const result = await dispatch(msg)
    if (
      (Array.isArray(msg) && !['get', 'stats', 'materials'].includes(msg[0])) ||
      msg === 'reset' ||
      msg === 'undo' ||
      msg === 'redo'
    )
      await painted()
    return result
  }, guide)
  const hot = import.meta.hot
  if (!hot) return
  const id = crypto.randomUUID().slice(0, 6)
  hot.on('mm:command', async ({ key, msg, assets }) => {
    let result
    try {
      result = await dispatch(msg, assets)
    } catch (e) {
      result = { error: e.message }
    }
    await painted()
    hot.send('mm:reply', { key, result })
  })
  hot.send('mm:ready', { id })
}
boot().catch((err) => {
  document.title = 'MiniMesh · Renderer error'
  console.error(err)
})
