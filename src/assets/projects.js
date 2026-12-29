// One database per named library. Keep the original database and its keys
// intact so older tabs can continue using it, even during a Pages rollout.
const prefix = 'minimesh-project:'
const sessionKey = 'minimesh.activeProject'
export let project = null,
  draftLabel
try {
  project = globalThis.sessionStorage?.getItem(sessionKey) ?? null
  draftLabel =
    JSON.parse(globalThis.sessionStorage?.getItem(sessionKey + '.label') ?? 'null') ?? undefined
} catch {
  // A restricted browser can still run the editor without persistence.
}

let db, channel
function connect(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name === null ? 'minimesh-library' : prefix + name, 1)
    req.onupgradeneeded = () => {
      const index = req.result.createObjectStore('index')
      if (name !== null) index.createIndex('rev', 'rev', { unique: true })
      req.result.createObjectStore('recipes')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}

export async function projects() {
  const databases = await indexedDB.databases()
  return {
    project,
    projects: databases
      .filter((d) => d.name?.startsWith(prefix))
      .map((d) => d.name.slice(prefix.length))
      .sort(),
  }
}

export async function useProject(name, label) {
  if (label !== undefined && label !== false) {
    if (
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 40 ||
      /[\x00-\x1f]/.test(label)
    )
      throw Error('Expected draft label (1–40 characters) or false')
    label = label.trim()
  }
  if (name !== null) {
    if (typeof name !== 'string' || !name.trim() || name.length > 64 || /[\x00-\x1f]/.test(name))
      throw Error('Expected project name (1–64 characters) or null for the default library')
    name = name.trim()
  }
  // The dispatcher serializes switches with saves, imports and @ lookups.
  // Never publish the new selection if opening it failed.
  if (!db || project !== name) {
    const next = await connect(name)
    db?.close()
    db = next
    if (name !== project) draftLabel = undefined
    project = name
  }
  if (label !== undefined) draftLabel = label
  try {
    if (name === null) globalThis.sessionStorage?.removeItem(sessionKey)
    else globalThis.sessionStorage?.setItem(sessionKey, name)
    if (draftLabel === undefined) globalThis.sessionStorage?.removeItem(sessionKey + '.label')
    else globalThis.sessionStorage?.setItem(sessionKey + '.label', JSON.stringify(draftLabel))
  } catch {
    // Selection remains valid until reload.
  }
  return {
    project,
    ...(draftLabel !== undefined && { draftLabel }),
    rev: await transaction('readonly', (_, recipes) => {
      const head = recipes.get(['revision'])
      return () => head.result ?? 0
    }),
  }
}

export function watchProjects(refresh) {
  if (!globalThis.BroadcastChannel) return
  channel = new BroadcastChannel('minimesh-projects')
  channel.onmessage = ({ data }) => {
    if (data === project) refresh()
  }
}

export async function transaction(mode, work) {
  if (!db) {
    const name = project
    const connection = await connect(name)
    if (name !== project || db) connection.close()
    else db = connection
    if (name !== project) throw Error('Project changed during read')
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['index', 'recipes'], mode)
    let failure
    function abort(error) {
      failure = error
      tx.abort()
    }
    tx.onabort = () => reject(failure ?? tx.error ?? Error('Library write failed'))
    try {
      const done = work(tx.objectStore('index'), tx.objectStore('recipes'), abort)
      tx.oncomplete = () => {
        if (mode === 'readwrite') channel?.postMessage(project)
        resolve(done?.())
      }
    } catch (e) {
      abort(e)
    }
  })
}
