import { identifier, check } from '../animation/schema.js'
import { cellPath } from '../surface/sheets.js'
import { maps } from '../model/materials.js'

export const kinds = ['scene', 'model', 'texture', 'material', 'animation']
let db
async function transaction(mode, work) {
  if (!db)
    db = new Promise((resolve, reject) => {
      const req = indexedDB.open('minimesh-library', 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore('index')
        req.result.createObjectStore('recipes')
      }
      req.onerror = () => {
        db = null
        reject(req.error)
      }
      req.onsuccess = () => resolve(req.result)
    })
  const connection = await db
  return new Promise((resolve, reject) => {
    const tx = connection.transaction(['index', 'recipes'], mode)
    tx.onabort = () =>
      reject(
        tx.error?.name === 'ConstraintError'
          ? Error('Name in use. Choose another or explicitly replace')
          : (tx.error ?? Error('Library write failed')),
      )
    try {
      const done = work(tx.objectStore('index'), tx.objectStore('recipes'))
      tx.oncomplete = () => resolve(done?.())
    } catch (e) {
      tx.abort()
      reject(e)
    }
  })
}
function nameOf(name) {
  check(
    typeof name === 'string' && name.trim() && name.length <= 64 && !name.trim().startsWith('@'),
    'Use an asset name of 1–64 characters without a leading @',
  )
  return name.trim()
}
export async function digest(value) {
  const bytes = new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}
// Identical uploads are idempotent. Bitmap and model bytes live once in the
// existing recipe store under array keys, separate from string asset names.
export async function storeAssets(entries, replace = false, importing = false) {
  check(typeof replace === 'boolean', 'Expected boolean replace')
  const blobs = new Map(),
    names = new Set()
  const rows = []
  for (const { data, preview, ...meta } of entries) {
    meta.name = nameOf(meta.name)
    check(!names.has(meta.name), 'Duplicate asset name ' + meta.name)
    names.add(meta.name)
    const payload = await externalize(data, blobs)
    const hash = await digest([meta.kind, payload])
    rows.push({ meta: { ...meta, hash, updated: Date.now() }, preview, payload })
  }
  return transaction('readwrite', (index, recipes) => {
    // Drop unreachable bitmap/model bytes only when a name is overwritten.
    if (replace) {
      const scan = index.getAll()
      scan.onsuccess = () => {
        const old = new Set(),
          live = new Set(blobs.keys())
        for (const row of scan.result) {
          const set = names.has(row.name) ? old : live
          for (const key of row.dependencies ?? []) set.add(key)
        }
        for (const key of old) if (!live.has(key)) recipes.delete(['blob', key])
      }
    }
    for (const [key, value] of blobs) recipes.put(value, ['blob', key])
    for (const { meta, preview, payload } of rows) {
      const req = index.get(meta.name)
      req.onsuccess = () => {
        if (importing && req.result?.hash === meta.hash) return
        const op = replace ? 'put' : 'add'
        index[op]({ ...meta, preview, dependencies: payload?.json ? payload.keys : [] }, meta.name)
        recipes[op](payload, meta.name)
      }
    }
    return () => rows.map(({ meta: { hash, ...m } }) => m)
  })
}
async function externalize(data, blobs) {
  // Substitute each literal before serialization to avoid building a second
  // JSON string containing all model and image bytes.
  const refs = new Map()
  const json = JSON.stringify(data, (_, v) => {
    if (typeof v !== 'string' || !v.startsWith('data:')) return v
    if (!refs.has(v)) refs.set(v, refs.size)
    return { __mm: refs.get(v) }
  })
  if (!refs.size) return data
  const keys = []
  for (const literal of refs.keys()) {
    const key = await digest(literal)
    blobs.set(key, literal)
    keys.push(key)
  }
  return { keys, json }
}
export async function lookup(name) {
  name = nameOf(name)
  // Read the version and all its dependencies in one snapshot. Another tab
  // may replace the asset and reclaim its old blobs as soon as this completes.
  const [meta, raw, values] = await transaction('readonly', (index, recipes) => {
    const a = index.get(name),
      b = recipes.get(name)
    let blobs = []
    b.onsuccess = () => {
      if (b.result?.json && Array.isArray(b.result.keys))
        blobs = b.result.keys.map((key) => recipes.get(['blob', key]))
    }
    return () => [a.result, b.result, blobs.map((r) => r.result)]
  })
  check(meta, 'Unknown asset ' + name + '. Query assets')
  let data = raw
  if (raw?.json && Array.isArray(raw.keys)) {
    check(
      values.every((v) => v !== undefined),
      'Missing library dependency',
    )
    data = JSON.parse(raw.json, (_, v) => (Number.isInteger(v?.__mm) ? values[v.__mm] : v))
  }
  return { ...meta, kind: meta.kind ?? 'scene', hash: meta.hash ?? (await digest(data)), data }
}
function describe(name, model) {
  return {
    name,
    kind: model.nodes?.size ? 'scene' : 'model',
    parts: model.source ? 1 : model.items.length + (model.nodes?.size ?? 0),
  }
}
export function savedProject(state, name, preview) {
  check(state.recipe.length, 'Nothing to save')
  const parts = state.active
    ? [...state.scenes.values()].reduce((sum, def) => sum + describe('', def).parts, 0)
    : state.items.length
  return {
    ...describe(name, state),
    parts,
    scene: state.active ?? null,
    data: state.recipe,
    preview,
  }
}
export function materialData(state, id) {
  const spec = { ...state.palette.get(id) }
  check(Object.keys(spec).length, 'Unknown or empty material ' + id)
  for (const key of maps)
    if (cellPath(spec[key])) {
      const image = state.images.get(spec[key])
      if (!image) throw Error('Missing atlas cell ' + spec[key])
      if (image.toDataURL) spec[key] = image.toDataURL()
      else spec[key] = image.src
    }
  return spec
}
export function clipData(animation, id) {
  const clip = animation?.clip(id)
  check(
    !animation?.external &&
      clip &&
      !clip.mix &&
      !clip.walkLegs &&
      !clip.window &&
      !clip.fixes.length,
    'Save a base MiniMesh clip or save the entire model',
  )
  return [['clip', id, clip.duration, clip.repeat], ...clip.rows]
}
export async function readAsset(name, state, as, mode) {
  const asset = await lookup(name)
  check(
    ['scene', 'model'].includes(asset.kind),
    'Open a scene or model. Use @name for other assets',
  )
  let rows = asset.data
  if (mode !== undefined) {
    check(mode === 'editable' && asset.format, 'Editable conversion requires an imported model')
    const { editable } = await import('./external.js')
    rows = await editable(rows.find((row) => row[0] === 'source')[1])
  }
  return restoreAsset(rows, state, as)
}
export function restoreAsset(recipe, state, as) {
  if (as == null) return [['clear'], ...recipe, ['frame']]
  if (!state.active || !identifier(as) || state.scenes.has(as))
    throw Error('Name the current scene first and choose an unused scene ID')
  const names = new Set(recipe.filter(([op]) => op === 'scene').map((row) => row[1]))
  if (
    names.size > 1 ||
    recipe.some(([op]) => ['clear', 'unload', 'instance', 'scatter'].includes(op))
  )
    throw Error('Import a single scene or open the whole project without an alias')
  return [['scene', as], ...recipe.filter(([op]) => op !== 'scene'), ['scene', state.active]]
}
export function assetFilter(search, kind) {
  const part = search.trim().toLowerCase().replace(/^@/, '')
  return (row) => (!kind || row.kind === kind) && row.name.toLowerCase().includes(part)
}
export async function assets(state, search = '', kind, previews = false, offset = 0) {
  check(
    typeof search === 'string' &&
      (!kind || kinds.includes(kind)) &&
      Number.isSafeInteger(offset) &&
      offset >= 0,
    'Expected name filter, asset kind and non-negative offset',
  )
  if (!previews && search.startsWith('@')) {
    const row = await transaction('readonly', (index) => {
      const req = index.get(search.slice(1))
      return () => req.result
    })
    check(
      row && (!kind || (row.kind ?? 'scene') === kind),
      'Unknown ' + (kind ?? 'asset') + ' ' + search,
    )
    const { preview, hash, dependencies, ...info } = row
    return { kind: 'scene', ...info }
  }
  const match = assetFilter(search, kind)
  const all = (
    await transaction('readonly', (index) => {
      const r = index.getAll()
      return () => r.result
    })
  )
    .map((row) => ({ kind: 'scene', ...row }))
    .sort((a, b) => b.updated - a.updated)
  const current = Array.from(state.scenes ?? [], ([name, def]) => describe(name, def)).filter(match)
  // The pinned source is represented by its library record. Full internal
  // scene IDs remain available through tree when editing an instance.
  const sources = new Set(all.filter((r) => r.hash).map((r) => 'lib_' + r.hash.slice(0, 20)))
  const visible = current.filter((r) => !sources.has(r.name))
  const matches = all.filter(match)
  if (previews) return { current: visible, saved: matches }
  const saved = matches
    .slice(offset, offset + 40)
    .map(({ name, kind, triangles, size, parts }) => [
      name,
      kind,
      ...(triangles != null ? [triangles, size] : parts != null ? [parts] : []),
    ])
  return {
    scenes: visible.map((r) => r.name),
    saved,
    ...(offset + 40 < matches.length && { next: offset + 40 }),
  }
}
