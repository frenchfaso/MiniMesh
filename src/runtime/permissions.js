// Approvals belong to a tab and a project. No trust bit is stored in assets,
// recipes or snapshots. Revisions with different source require a new review.
import { digest } from '../assets/library.js'
import { project } from '../assets/projects.js'

const approved = new Map()
const reviewed = new Map()

export function authored(js) {
  if (!approved.has(project)) approved.set(project, new Set())
  approved.get(project).add(js)
}

export async function inspectScripts(scripts, inline = false, id) {
  const scope = project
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
      return { ...info, key, allowed: !!approved.get(scope)?.has(js), ...(inline && { js }) }
    }),
  )
  if (id && !rows.some(Boolean)) throw Error('Unknown script key. Query scripts for current keys')
  return rows.filter(Boolean)
}

export function authorize(scripts, allow = []) {
  if (!Array.isArray(allow)) throw Error('Expected allow array of reviewed script keys')
  const sources = new Set(scripts.map((s) => s.js))
  const pending = new Set([...sources].filter((js) => !approved.get(project)?.has(js)))
  for (const key of allow) {
    const row = reviewed.get(key)
    if (!row || row.scope !== project || !sources.has(row.js))
      throw Error('Unknown or stale key. Review scripts with inline:true')
    pending.delete(row.js)
  }
  if (pending.size) throw Error('Review scripts with inline:true before Play. See help scripts')
  for (const js of sources) authored(js)
}
