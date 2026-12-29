import { editProject } from '../scene/project.js'
import { snapshot } from '../scene/snapshot.js'
import { checkBatch } from '../api/commands.js'
import { project, transaction } from './projects.js'
import { resolveAssets } from './resolve.js'

function activeLinks(state) {
  return new Map([...(state.links ?? [])].filter(([, link]) => link.project === project))
}

function drop(state, links, id) {
  const link = links.get(id)
  for (const scene of link.scenes) state.scenes.delete(scene)
  for (const sheet of link.sheets) state.sheets.delete(sheet)
  links.delete(id)
}

// Removing the last placement also removes its private definitions. Other
// instances (including nested prefabs and terrain rules) may still use them.
export function attachLinks(state, links, compact = false) {
  if (!links.size) return state
  const children = new Set()
  for (const link of links.values()) for (const scene of link.scenes) children.add(scene)
  const visited = new Set()
  function visit(name) {
    if (visited.has(name)) return
    visited.add(name)
    if (links.has(name)) for (const id of links.get(name).scenes) visit(id)
    const def = state.scenes.get(name)
    for (const b of def?.modules?.behaviors ?? []) visited.add(b.link)
    for (const node of def?.nodes.values() ?? []) {
      if (node.source) visit(node.source)
      for (const binding of node.behaviors ?? []) visited.add(binding.link)
      for (const rule of node.scatter?.values() ?? []) visit(rule.source)
    }
  }
  for (const name of state.scenes.keys()) if (!children.has(name)) visit(name)
  for (const id of links.keys())
    if (!visited.has(id)) {
      drop(state, links, id)
      compact = true
    }
  if (compact) state.recipe = snapshot(state).slice(1)
  state.links = links
  return state
}

export function linkInfo(state) {
  if (!state.links?.size) return {}
  return {
    links: [...state.links].map(([id, link]) => [
      id,
      '@' + link.name,
      link.rev,
      link.project === project ? 'live' : 'paused',
    ]),
  }
}

export async function updatedLinks(state) {
  const active = activeLinks(state)
  if (!active.size) return
  const changes = await transaction('readonly', (index) => {
    const reads = [...active].map(([id, link]) => [id, link, index.get(link.name)])
    return () => reads.filter(([, link, r]) => !r.result || (r.result.rev ?? 0) !== link.rev)
  })
  if (!changes.length) return
  const links = new Map(state.links)
  const draft = { ...state, scenes: new Map(state.scenes), sheets: new Map(state.sheets) }
  for (const [id] of changes) drop(draft, links, id)
  // Reapply only the affected bindings. The normal edit path revalidates
  // local overrides and leaves the previous graph intact on any failure.
  const edits = []
  if (changes.some(([, link]) => link.behavior)) {
    for (const [scene, def] of draft.scenes) {
      const bindings = []
      for (const node of [def.modules, ...def.nodes.values()])
        for (const b of node?.behaviors ?? [])
          if (b.link && !links.has(b.link)) bindings.push(['add', node.id, b.name, b.options])
      if (bindings.length) edits.push(['scene', scene], ...bindings)
    }
    if (edits.length) edits.push(['scene', draft.active])
  }
  const rows = await resolveAssets(
    edits,
    draft,
    undefined,
    undefined,
    links,
    changes.filter(([, link]) => !link.behavior).map(([, link]) => link.name),
  )
  const next = editProject(
    draft,
    checkBatch(rows),
    rows.map((_, i) => i),
  )
  return attachLinks(next, links, true)
}
