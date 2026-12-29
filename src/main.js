import { prepareSandbox } from './runtime/host.js'
import { authored, hasTrust, inspectScripts, trustKey } from './runtime/permissions.js'
import {
  assets as listAssets,
  readAsset,
  storeAssets,
  savedProject,
  savedBehavior,
  inspectBehavior,
  materialData,
  clipData,
} from './assets/library.js'
import { updatedLinks, attachLinks, linkInfo } from './assets/links.js'
import { project, projects, useProject, watchProjects } from './assets/projects.js'
import { resolveAssets } from './assets/resolve.js'
import { setupLibrary } from './viewport/library.js'
import { snapshot } from './scene/snapshot.js'
import { cellPath, compactRecipe } from './surface/sheets.js'
import { checkSurfaces } from './surface/check.js'
import {
  selection,
  armTransfer,
  setupImport,
  imagePath,
  inventory,
  registerImage,
} from './viewport/images.js'
import { playbackOps } from './animation/schema.js'
import { inspectGamepads } from './viewport/gamepads.js'
import { inspectMotion } from './animation/inspect.js'
import { exportScene } from './animation/bake.js'
import { createHistory } from './model/history.js'
import {
  commandError,
  checkBatch,
  createHelp,
  previewBatch,
  isPreview,
  isDisplay,
} from './api/commands.js'
import { registerWebMCP } from './api/webmcp.js'
import guide from '../docs/slopstudio.md?raw'
import {
  invalidate,
  gameAssets,
  gameView,
  playback,
  refState,
  projectionView,
  setLight,
  prepareDisplay,
  setup,
  frame,
  layout,
  guides,
  cameraPose,
  reset,
  status,
  thumbnail,
  modelThumbnail,
  materialThumbnail,
  world,
} from './viewport/views.js'
import { describeMaterials, texturePaths } from './model/materials.js'
import {
  importedModel,
  terrainQuery,
  geometryWarnings,
  prepareImages,
  queryStats,
  rebuild,
  captureGame,
  graphQuery,
  exportAsset,
} from './viewport/objects.js'
import { catalog, isLevel } from './scene/nodes.js'
import { editProject } from './scene/project.js'
import { inspect } from './model/model.js'

const help = createHelp(guide)
let webmcp = null
let linkError, deferred
async function syncLinks() {
  const state = history.state
  if (!state.links?.size) {
    linkError = null
    return
  }
  if (playback.playing) {
    deferred = true
    return
  }
  try {
    const next = await updatedLinks(state)
    if (next) {
      next.images = await prepareImages(next, state.images)
      if (playback.playing) {
        deferred = true
        return
      }
      await history.refresh(next)
    }
    linkError = null
  } catch (e) {
    if (playback.playing) deferred = true
    else linkError = e.message
  }
}
const history = createHistory(rebuild)

async function exportModel(binaryFormat, settings, file = false) {
  if (isLevel(history.state))
    throw Error(
      'Use slopstudio or recipe for a level. For GLB/glTF query tree and switch to the model with scene. See help export',
    )
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const imported = importedModel()
  if (imported) {
    if (settings) throw Error('Open as editable before optimization')
    const { loadModel } = await import('./assets/external.js')
    const source = await loadModel(history.state.source)
    try {
      const data = await new GLTFExporter().parseAsync(source.root, {
        binary: binaryFormat,
        animations: source.clips,
      })
      if (file) return { data }
      if (!binaryFormat) return data
      return encodeGLB(data)
    } finally {
      source.dispose()
    }
  }
  const asset = await exportAsset(settings)
  let buf
  try {
    buf = await exportScene(
      new GLTFExporter(),
      world,
      playback.animation?.rig.source,
      history.state.motion,
      binaryFormat,
      asset,
    )
  } finally {
    if (settings) asset?.dispose()
  }
  if (file) return { data: buf, triangles: asset?.triangles, textures: asset?.textures }
  if (!binaryFormat) return buf
  return encodeGLB(buf)
}
function encodeGLB(buf) {
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { glb: btoa(binary) }
}

function command(msg, assets) {
  const { state } = history
  if (msg === 'projects') return projects()
  if (msg === 'assets') return listAssets(state)
  if (msg === 'scripts') return inspectScripts(graphQuery('scripts'))
  if (msg === 'nodes') return catalog()
  if (msg === 'tree') return { ...graphQuery(msg), ...linkInfo(state) }
  if (msg === 'playback') return playback.info()
  if (msg === 'gamepads') return inspectGamepads()
  if (msg === 'animation' || msg === 'rig') return inspectMotion(playback.animation, msg)
  if (msg === 'help') return help.read()
  if (msg === 'start') return help.start(command('status'), state.items, playback.animation?.clips)
  if (msg === 'check') return checkSurfaces(state, undefined, geometryWarnings())
  if (msg === 'images')
    return inventory().then((files) =>
      files.concat(
        Array.from(state.sheets ?? [], ([id, s]) => ({
          id: '$' + id + '.full',
          cells: [...s.cells.keys()],
          channels: Object.keys(s.sources),
        })),
      ),
    )
  if (msg === 'refs') return structuredClone(refState())
  if (msg === 'materials') return describeMaterials(state.items, state.palette)
  if (msg === 'list') return inspect(state.items)
  if (msg === 'stats') return queryStats(state.items)
  if (msg === 'status')
    return {
      ...status(),
      ...history.stats(),
      ...gameAssets.summary(),
      ...history.counts(),
      project,
      projectTrusted: hasTrust(),
      ...(linkError && state.links?.size && { linkError }),
      webmcp: webmcp?.api ?? null,
      ...(playback.animation && { clips: playback.animation.clips.size }),
      ...((playback.animation || isLevel(state)) && { playback: playback.info() }),
    }
  if (msg === 'recipe') return compactRecipe(state.recipe)
  if (msg === 'glb' || msg === 'gltf') return exportModel(msg === 'glb')
  if (msg === 'undo' || msg === 'redo') return history.step(msg)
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
  if (
    Array.isArray(op) &&
    (msg.some(isPreview) || msg.slice(0, -1).some((c) => c?.[0] === 'frame'))
  )
    return previewBatch(msg, (tuple) => command(tuple, assets))
  if (op === 'recipe' && args[0] === 'compact') return snapshot(state)
  if (op === 'file' && args[0] === 'game') return captureGame(state, gameView(), true)
  if (op === 'file' && (args[0] === 'glb' || args[0] === 'gltf'))
    return exportModel(args[0] === 'glb', args[1], true)
  if (op === 'glb' || op === 'gltf') {
    if (args.length !== 1) throw Error('Expected export options')
    return exportModel(op === 'glb', args[0])
  }
  if (op === 'files') {
    checkBatch([msg], true)
    return armTransfer()
  }
  if (
    (op === 'light' && args[0]?.startsWith?.('@')) ||
    (op === 'image' && args[1]?.startsWith?.('@'))
  )
    return resolveAssets([structuredClone(msg)], state).then((rows) => command(rows[0]))
  if (op === 'image' || op === 'light') {
    checkBatch([msg], true)
    const resolve = (path) => assets?.find((a) => a.name === path)?.data ?? imagePath(path)
    return op === 'image'
      ? registerImage(args[0], resolve(args[1]))
      : setLight(resolve(args[0]), args[0], args[1])
  }
  if (op === 'lod') {
    checkBatch([msg], true)
    gameAssets.preview(args[0])
    invalidate()
    return 'ok'
  }
  if (
    ['animation', 'rig', 'pose', 'weights', 'diagnostics'].includes(op) &&
    (args.length === 0 ||
      (args.length === 1 &&
        typeof args[0] === 'object' &&
        args[0] !== null &&
        !Array.isArray(args[0])))
  )
    return playback.playing && op === 'pose' && !args[0]?.clip
      ? playback.query([op, args[0]])
      : inspectMotion(playback.animation, op, args[0])
  if (playbackOps.has(op)) {
    checkBatch([msg], true)
    return playback.command(msg)
  }
  if (op === 'assets') return listAssets(state, args[0], args[1], false, args[2], args[3])
  if (['terrain', 'ground', 'route', 'ray'].includes(op))
    return playback.playing ? playback.query([op, ...args]) : terrainQuery(op, ...args)
  if (op === 'scripts') return inspectScripts(graphQuery('scripts'), args[1], args[0])
  if (op === 'nodes')
    return typeof args[0] === 'string' && args[0].startsWith('@')
      ? inspectBehavior(args[0], args[1])
      : catalog(args[0], args[1])
  if (op === 'tree') return { ...graphQuery(op, args[0]), ...linkInfo(state) }
  if (op === 'components')
    return playback.playing ? playback.query([op, args[0]]) : graphQuery(op, args[0])
  if (op === 'help')
    return typeof args[0] === 'object' ? help.discover(args[0]) : help.read(args[0], args[1])
  if (op === 'materials') return describeMaterials(state.items, state.palette, args[0])
  if (op === 'stats')
    return queryStats(state.items, args[0] ?? undefined, args[1] ?? undefined, args[2])
  if (op === 'get') return structuredClone(inspect(state.items, ...args))
  if (['view', 'guides', 'camera', 'reset'].includes(op)) checkBatch([msg], true)
  if (op === 'reset') return command('reset')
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
  checkBatch(batch)
  if (batch[0][0] === 'useProject') {
    const previous = project
    return useProject(batch[0][1], batch[0][2]).then((result) => {
      if (previous !== project) {
        playback.leave()
        playback.refresh()
      }
      return result
    })
  }
  if (batch[0][0] === 'import')
    return import('./assets/import.js').then(async ({ importSelection }) =>
      importSelection(await selection(), batch[0][1] ?? false, modelThumbnail),
    )
  if (batch[0][0] === 'save') {
    const [, name, opts = false] = batch[0]
    const {
      material,
      clip,
      behavior,
      ifRev,
      replace = false,
    } = typeof opts === 'boolean' ? { replace: opts } : (opts ?? {})
    if (
      typeof opts !== 'boolean' &&
      (!opts ||
        typeof opts !== 'object' ||
        Array.isArray(opts) ||
        Object.keys(opts).some(
          (k) => !['material', 'clip', 'behavior', 'replace', 'ifRev'].includes(k),
        ) ||
        [material, clip, behavior].filter((v) => v !== undefined).length > 1)
    )
      throw Error('Use ifRev or replace and at most one of material, clip, behavior')
    if (behavior !== undefined)
      return savedBehavior(name, behavior)
        .then((entry) => storeAssets([entry], replace, false, ifRev))
        .then(([row]) => {
          if (behavior.js) authored(behavior.js)
          return row
        })
    const entry =
      material !== undefined
        ? { name, kind: 'material', data: materialData(state, material) }
        : clip !== undefined
          ? { name, kind: 'animation', data: clipData(playback.animation, clip), clips: [clip] }
          : savedProject(state, name, thumbnail())
    if (entry.kind === 'material') {
      entry.channels = Object.keys(entry.data).filter(
        (k) => k === 'map' || k === 'orm' || k.endsWith('Map'),
      )
      entry.preview = materialThumbnail(state.palette.get(material), state.images)
    }
    if (entry.kind === 'model') {
      const stats = queryStats(state.items)
      entry.triangles = stats.triangles
      if (stats.bounds)
        entry.size = stats.bounds[1].map((x, i) => +(x - stats.bounds[0][i]).toFixed(4))
      entry.clips = [...(playback.animation?.clips.keys() ?? [])]
    }
    return storeAssets([entry], replace, false, ifRev).then(([row]) => row)
  }
  if (batch[0][0] === 'open')
    return readAsset(batch[0][1], state, batch[0][2], batch[0][3]).then((rows) => command(rows))
  const indices = []
  const links = new Map(state.links)
  for (const row of batch) {
    if (row[0] === 'clear') break
    if (
      (row[0] === 'scene' || row[0] === 'unload') &&
      [...links.values()].some((link) => link.scenes.has(row[1]))
    )
      throw Error('Linked source. Open the asset in another tab or use override on the instance')
  }
  const expanded = resolveAssets(batch, state, undefined, indices, links)
  if (expanded instanceof Promise)
    return expanded.then((rows) => applyBatch(checkBatch(rows), assets, indices, links))
  return applyBatch(batch, assets, undefined, links)
}

function applyBatch(batch, assets, indices, links) {
  const { state } = history
  if (batch.length === 1 && ['undo', 'redo'].includes(batch[0][0])) return history.step(...batch[0])
  const fit = batch.at(-1)?.[0] === 'frame' ? batch.pop() : null
  const margin = fit?.[1] ?? 1.28
  // Keep the caller's tuple numbers even when display and modeling are staged separately.
  const display = [],
    edits = [],
    displayIndices = [],
    editIndices = []
  batch.forEach((tuple, i) => {
    if (isDisplay(tuple)) {
      display.push(tuple)
      displayIndices.push(indices?.[i] ?? i)
    } else {
      edits.push(tuple)
      editIndices.push(indices?.[i] ?? i)
    }
  })
  const resolve = (path) => assets?.find((a) => a.name === path)?.data ?? imagePath(path)
  function prepare(tuples, indices, visit) {
    for (const [i, tuple] of tuples.entries()) {
      try {
        visit(tuple)
      } catch (error) {
        throw commandError(indices[i], tuple, error.message)
      }
    }
  }
  prepare(display, displayIndices, (c) => {
    if (c[0] === 'ref' && typeof c[2] === 'string') c[2] = resolve(c[2])
  })
  function stage(show) {
    prepare(edits, editIndices, (c) => {
      if (c[0] === 'project' && Array.isArray(c[2]))
        c[2] = c[2].map((key) => (typeof key === 'string' ? projectionView(key, show?.draft) : key))
      texturePaths(c, (p) => (cellPath(p) ? p : resolve(p)))
    })
    const pending = edits.length ? attachLinks(editProject(state, edits, editIndices), links) : null
    const images = pending && prepareImages(pending, state.images)
    function commit(loaded) {
      const result = pending && history.commit({ ...pending, images: loaded })
      function finish() {
        show?.()
        if (fit) frame(margin)
        return { ...history.stats(), ...gameAssets.summary() }
      }
      return result instanceof Promise ? result.then(finish) : finish()
    }
    return images instanceof Promise ? images.then(commit) : commit(images)
  }
  return display.length ? prepareDisplay(display, assets, displayIndices).then(stage) : stage()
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
  prepareSandbox()
  await setup((view) => captureGame(history.state, view))
  setupImport()
  let queued = null
  function dispatch(msg, assets) {
    const row = Array.isArray(msg) ? (Array.isArray(msg[0]) ? msg[0] : msg) : [msg]
    const execute = () => {
      const before = history.state
      const result = msg === syncLinks ? syncLinks() : command(msg, assets)
      const done = (value) => {
        if (before === history.state && !['useProject', 'save', 'import'].includes(row[0])) return
        try {
          library.update(row, before, value, msg === syncLinks)
        } catch (error) {
          // A preview failure must never turn a committed edit into a failed tool call.
          console.warn('Asset browser update failed', error)
        }
      }
      if (result instanceof Promise) result.then(done, () => {})
      else done(result)
      return result
    }
    const job = queued ? queued.then(execute) : execute()
    if (job instanceof Promise) {
      const tail = job
        .catch(() => {})
        .then(() => {
          if (queued === tail) queued = null
        })
      queued = tail
    }
    if (['undo', 'redo', 'useProject', 'save', 'import', 'open'].includes(row[0]))
      Promise.resolve(job).then(requestSync, () => {})
    return job
  }
  const library = setupLibrary(history)
  let scheduled = false
  function requestSync() {
    if (scheduled || (!queued && !history.state.links?.size)) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      dispatch(syncLinks)
    })
  }
  watchProjects(() => {
    library.refresh()
    requestSync()
  })
  playback.onExit(() => {
    if (deferred) {
      deferred = false
      requestSync()
    }
  })
  window.addEventListener('storage', (event) => {
    if (project === null || (event.key !== null && event.key !== trustKey())) return
    if (!hasTrust() && playback.info().controller?.mode === 'trusted') playback.leave()
    playback.refresh()
  })
  window.addEventListener('focus', requestSync)
  window.mm = dispatch
  webmcp = await registerWebMCP(dispatch, guide, window, painted)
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
  document.title = 'SlopStudio · Startup error'
  const message = document.querySelector('#playing')
  message.textContent =
    'SlopStudio could not start. ' + (err?.message || 'Check WebGPU or WebGL2 support.')
  message.hidden = false
  message.setAttribute('role', 'alert')
  console.error(err)
})
