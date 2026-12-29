import { isLevel } from '../scene/nodes.js'
import { identifier, check } from '../animation/schema.js'
import { cellPath } from '../surface/sheets.js'
import { project, transaction } from './projects.js'
import { behaviorInfo, defineBehavior } from '../scene/behaviors.js'
import { snapshot } from '../scene/snapshot.js'
import { maps } from '../model/materials.js'

export const kinds = ['scene', 'model', 'texture', 'material', 'animation', 'behavior']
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
export async function storeAssets(entries, replace = false, importing = false, ifRev) {
  check(typeof replace === 'boolean', 'Expected boolean replace')
  check(!replace || project === null, 'Named projects require save with {ifRev} or a new name')
  const guarded = ifRev !== undefined
  check(
    !guarded ||
      (!replace && !importing && entries.length === 1 && Number.isSafeInteger(ifRev) && ifRev >= 0),
    'Use a non-negative asset ifRev without replace',
  )
  const blobs = new Map(),
    names = new Set()
  const rows = []
  for (const { data, preview, ...meta } of entries) {
    meta.name = nameOf(meta.name)
    check(!names.has(meta.name), 'Duplicate asset name ' + meta.name)
    names.add(meta.name)
    const payload = await externalize(data, blobs)
    const hash = await digest([meta.kind, payload])
    rows.push({ meta: { ...meta, hash }, preview, payload })
  }
  return transaction('readwrite', (index, recipes, abort) => {
    // The head and all name checks share one serializable transaction.
    // Allocate a revision per changed name, including multi-file imports.
    const previous = rows.map(({ meta }) => index.get(meta.name))
    const scan = rows.some((r) => r.meta.references?.length) ? index.getAll() : null
    const head = recipes.get(['revision'])
    head.onsuccess = () => {
      // Check the dependency graph under the same writer lock as the update.
      if (scan) {
        const graph = new Map(scan.result.map((row) => [row.name, row.references]))
        for (const { meta } of rows) graph.set(meta.name, meta.references)
        for (const { meta } of rows) {
          const pending = [...(meta.references ?? [])],
            seen = new Set()
          while (pending.length) {
            const id = pending.pop()
            if (id === meta.name) return abort(Error('Prefab cycle via ' + id))
            if (!seen.has(id)) pending.push(...(graph.get(id) ?? []))
            seen.add(id)
          }
        }
      }
      const dropped = new Set()
      let rev = head.result ?? 0
      for (const [i, { meta, preview, payload }] of rows.entries()) {
        const old = previous[i].result
        if (importing && old?.hash === meta.hash) {
          meta.rev = old.rev ?? 0
          meta.updated = old.updated
          continue
        }
        if (guarded && !old)
          return abort(Error('Unknown asset @' + meta.name + '. Omit ifRev for the first save'))
        if (guarded && (old.rev ?? 0) !== ifRev)
          return abort(
            Error('Stale asset ' + meta.name + '. Query assets @' + meta.name + ' and reconcile'),
          )
        if (old && !guarded && !replace)
          return abort(Error('Name in use: ' + meta.name + '. Choose another or check its rev'))
        for (const key of old?.dependencies ?? []) if (!blobs.has(key)) dropped.add(key)
        meta.rev = ++rev
        meta.updated = Date.now()
        index.put({ ...meta, preview, dependencies: payload?.json ? payload.keys : [] }, meta.name)
        recipes.put(payload, meta.name)
      }
      if (rev === (head.result ?? 0)) return
      recipes.put(rev, ['revision'])
      for (const [key, value] of blobs) recipes.put(value, ['blob', key])
      // Avoid reading every preview for an ordinary edit. Only reclaim a
      // removed file once no other asset references it, under this writer lock.
      if (!dropped.size) return
      function prune(catalog) {
        for (const row of catalog) {
          if (names.has(row.name)) continue
          for (const key of row.dependencies ?? []) dropped.delete(key)
          if (!dropped.size) return
        }
        for (const key of dropped) recipes.delete(['blob', key])
      }
      if (scan) prune(scan.result)
      else {
        const catalog = index.getAll()
        catalog.onsuccess = () => prune(catalog.result)
      }
    }
    return () => rows.map(({ meta: { hash, ...m } }) => m)
  })
}
async function externalize(data, blobs) {
  // Substitute each literal before serialization to avoid building a second
  // JSON string containing all model and image bytes.
  const refs = new Map()
  let escaped = false
  const json = JSON.stringify(data, (_, v) => {
    // User parameters can contain the same key as a blob reference. Escape
    // these objects before substituting strings, including nested parameters.
    if (v && typeof v === 'object' && Object.hasOwn(v, '__mm')) {
      escaped = true
      return { __mm: Object.entries(v) }
    }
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
  return { keys, json, ...(escaped && { escaped }) }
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
    data = JSON.parse(raw.json, (_, v) => {
      if (raw.escaped && Array.isArray(v?.__mm)) return Object.fromEntries(v.__mm)
      return Number.isInteger(v?.__mm) && Object.keys(v).length === 1 ? values[v.__mm] : v
    })
  }
  return { ...meta, kind: meta.kind ?? 'scene', hash: meta.hash ?? (await digest(data)), data }
}
async function readBehavior(id) {
  const item = await lookup(id.slice(1))
  check(item.kind === 'behavior', 'Expected behavior for ' + id)
  return item
}
export async function inspectBehavior(id, inline) {
  return behaviorInfo(id, await readBehavior(id), inline)
}
export async function savedBehavior(name, spec) {
  const base = spec?.base
  const parent = typeof base === 'string' && base.startsWith('@') ? await readBehavior(base) : null
  const data = defineBehavior(spec, parent?.data)
  const components = Object.keys(data).filter((key) => key !== 'on' && key !== 'params')
  return { name, kind: 'behavior', components, data }
}
function describe(name, model) {
  return {
    name,
    kind: isLevel(model) ? 'scene' : 'model',
    parts: model.source ? 1 : model.items.length + (model.nodes?.size ?? 0),
  }
}
export function projectInfo(state, name) {
  const info = describe(name, state)
  if (state.active)
    info.parts = [...state.scenes.values()].reduce((sum, def) => sum + describe('', def).parts, 0)
  return { ...info, scene: state.active ?? null }
}
export function savedProject(state, name, preview) {
  check(state.recipe.length, 'Nothing to save')
  const links = new Map([...(state.links ?? [])].filter(([, link]) => link.project === project))
  const data = state.links?.size ? snapshot(state, links).slice(1) : state.recipe
  const refs = new Set()
  for (const row of data) {
    const source =
      row[0] === 'instance'
        ? row[1]
        : row[0] === 'scatter'
          ? row[3]?.source
          : row[0] === 'add'
            ? row[2]
            : null
    if (source?.startsWith('@')) refs.add(source.slice(1))
  }
  return {
    ...projectInfo(state, name),
    data,
    ...(refs.size && { references: [...refs] }),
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
    'Save a base SlopStudio clip or save the entire model',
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
export function localAssets(state, saved) {
  // The library record represents a pinned source. Internal scene IDs
  // remain available through tree when editing an instance.
  const sources = new Set(saved.filter((r) => r.hash).map((r) => 'lib_' + r.hash.slice(0, 20)))
  for (const link of state.links?.values() ?? []) for (const id of link.scenes) sources.add(id)
  return Array.from(state.scenes ?? [], ([name, def]) => describe(name, def)).filter(
    (r) => !sources.has(r.name),
  )
}
export async function assets(state, search = '', kind, previews = false, offset = 0, since) {
  check(
    typeof search === 'string' &&
      (!kind || kinds.includes(kind)) &&
      Number.isSafeInteger(offset) &&
      offset >= 0,
    'Expected name filter, asset kind and non-negative offset',
  )
  const delta = since !== undefined
  check(
    !delta || (Number.isSafeInteger(since) && since >= 0 && !offset && !search.startsWith('@')),
    'Use a non-negative since without offset or @name',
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
    return { kind: 'scene', rev: 0, ...info }
  }
  const match = assetFilter(search, kind)
  const [rev, rows] = await transaction('readonly', (index, recipes) => {
    const head = recipes.get(['revision'])
    const r =
      delta && index.indexNames.contains('rev')
        ? index
            .index('rev')
            .getAll(IDBKeyRange.lowerBound(since, true), search || kind ? undefined : 41)
        : index.getAll()
    return () => [head.result ?? 0, r.result]
  })
  check(
    !delta || since <= rev,
    'Revision ahead of this project. Check project or query assets again',
  )
  const all = rows.map((row) => ({ kind: 'scene', rev: 0, ...row }))
  const matches = all
    .filter((row) => match(row) && (!delta || row.rev > since))
    .sort((a, b) => (delta ? a.rev - b.rev : b.rev - a.rev || b.updated - a.updated))
  const saved = matches
    .slice(offset, offset + 40)
    .map(({ name, kind, triangles, size, parts }) => [
      name,
      kind,
      ...(triangles != null ? [triangles, size] : parts != null ? [parts] : []),
    ])
  if (delta)
    return matches.length > 40 ? { saved, rev: matches[39].rev, more: true } : { saved, rev }
  const visible = localAssets(state, all).filter(match)
  if (previews) return { current: visible, saved: matches, project }
  return {
    rev,
    scenes: visible.map((r) => r.name),
    saved,
    ...(offset + 40 < matches.length && { next: offset + 40 }),
  }
}
