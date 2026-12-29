import { digest } from '../assets/library.js'
import { project } from '../assets/projects.js'

const approved = new Map()
const reviewed = new Map()
let defaultTrust = false

// Project trust belongs to this browser, never to a recipe or a game archive.
// The unnamed library has no project boundary, so keep its grant in this tab.
export const trustKey = () => 'minimesh.trust.v1:' + JSON.stringify(project)

export function trustProject(enabled) {
  if (project === null) {
    defaultTrust = enabled
    return
  }
  if (enabled) localStorage.setItem(trustKey(), '1')
  else localStorage.removeItem(trustKey())
}

export function hasTrust() {
  if (project === null) return defaultTrust
  try {
    return localStorage.getItem(trustKey()) === '1'
  } catch {
    return false
  }
}

export function runtimePolicy(scripts = []) {
  const allowed = new Set(scripts.map((s) => s.js))
  if (!allowed.size) return { mode: 'native', allowed }
  const trusted = hasTrust() && scripts.every((s) => s.scope === project)
  return { mode: trusted ? 'trusted' : 'sandbox', allowed }
}

export function authored(js) {
  if (!approved.has(project)) approved.set(project, new Set())
  approved.get(project).add(js)
}

export async function inspectScripts(scripts, inline = false, id) {
  const scope = project
  const trusted = runtimePolicy(scripts).mode === 'trusted'
  const sources = new Map()
  for (const { path, name, js } of scripts) {
    if (!sources.has(js)) sources.set(js, { name, paths: [] })
    sources.get(js).paths.push(path)
  }
  const rows = await Promise.all(
    [...sources].map(async ([js, info]) => {
      const key = (await digest(js)).slice(0, 24)
      if (id && id !== key) return null
      if (inline) reviewed.set(key, { scope, js })
      return {
        ...info,
        key,
        allowed: trusted || !!approved.get(scope)?.has(js),
        trusted,
        ...(inline && { js }),
      }
    }),
  )
  if (id && !rows.some(Boolean)) throw Error('Unknown script key. Query scripts for current keys')
  return rows.filter(Boolean)
}

export function authorize(scripts, allow = []) {
  if (!Array.isArray(allow)) throw Error('Expected allow array of reviewed script keys')
  const policy = runtimePolicy(scripts)
  const { allowed: sources } = policy
  const pending =
    policy.mode === 'trusted'
      ? null
      : new Set([...sources].filter((js) => !approved.get(project)?.has(js)))
  for (const key of allow) {
    const row = reviewed.get(key)
    if (!row || row.scope !== project || !sources.has(row.js))
      throw Error('Unknown or stale key. Review scripts with inline:true')
    pending?.delete(row.js)
  }
  if (!pending) return policy
  if (pending.size) throw Error('Review scripts with inline:true before Play. See help scripts')
  for (const js of sources) authored(js)
  return policy
}
