import { isDisplay } from './references.js'

const commands = { type: 'array', minItems: 1, items: { type: 'array', minItems: 1, items: {} } }
const choices = (...values) => ({ type: 'string', enum: values })
function tool(name, description, properties, required, execute) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    execute,
  }
}

function batch(input) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    !input.every((c) => Array.isArray(c) && typeof c[0] === 'string')
  )
    throw Error('Expected commands as an array of tuples')
  return input
}

function download(name, blob) {
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(blob)
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 60000)
}

async function exportFile(run, save, { format, name = 'MiniMesh' }) {
  if (!['glb', 'gltf', 'recipe'].includes(format)) throw Error('Unknown format')
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(name))
    throw Error('Use a filename stem with letters, digits, _ or -')
  const file = name + '.' + (format === 'recipe' ? 'json' : format)
  const data = await run(format)
  const blob =
    format === 'glb'
      ? new Blob([Uint8Array.from(atob(data.glb), (c) => c.charCodeAt(0))], {
          type: 'model/gltf-binary',
        })
      : new Blob([JSON.stringify(data)], {
          type: format === 'recipe' ? 'application/json' : 'model/gltf+json',
        })
  await save(file, blob)
  return { downloadRequested: file, bytes: blob.size }
}

export function toolsFor(run, guide, save = download) {
  const sections = new Map(
    guide
      .split(/^## /m)
      .slice(1)
      .map((part) => {
        const [heading, ...lines] = part.split('\n')
        return [heading.trim().toLowerCase(), lines.join('\n').trim()]
      }),
  )
  return [
    tool(
      'mm_exec',
      'Model in this tab. One atomic batch per pass, e.g. [["sphere","a"],["frame"]]. See mm_query help topics techniques, materials (mat/paint), textures (map/uv). Undo/redo run alone.',
      { commands },
      ['commands'],
      ({ commands }) => {
        const list = batch(commands)
        if (list.length === 1 && ['undo', 'redo'].includes(list[0][0])) return run(list[0][0])
        return run(list)
      },
    ),
    tool(
      'mm_query',
      'Inspect MiniMesh. stats gives vertices, triangles, bounds and cage counts for scene or id. Use top for the heaviest surfaces. get with id and kind/ids reads cage rows. Help returns one topic (default start). Choose techniques for workflows and examples.',
      {
        op: choices('status', 'stats', 'materials', 'list', 'get', 'refs', 'recipe', 'help'),
        topic: choices(...sections.keys()),
        id: { type: 'string' },
        top: {
          type: 'integer',
          minimum: 1,
          maximum: 256,
          description: 'Scene stats only. Rank by triangle count.',
        },
        kind: choices('vertex', 'edge', 'face'),
        ids: { type: 'array', items: { type: 'integer', minimum: 0 } },
      },
      ['op'],
      async ({ op, id, top, kind, ids, topic = 'start' }) => {
        if (op === 'help') {
          if (!sections.has(topic)) throw Error('Unknown help topic')
          return sections.get(topic)
        }
        if (op === 'materials') return run(['materials', id])
        if (op === 'stats') return run(['stats', id, top])
        if (op === 'get') {
          if (typeof id !== 'string' || !id) throw Error('Expected id')
          if (kind !== undefined && !['vertex', 'edge', 'face'].includes(kind))
            throw Error('Unknown component kind')
          if (
            ids !== undefined &&
            (!kind || !Array.isArray(ids) || !ids.every((i) => Number.isInteger(i) && i >= 0))
          )
            throw Error('Expected kind and row indices')
          return run(['get', id, kind, ids])
        }
        if (!['status', 'list', 'refs', 'recipe'].includes(op)) throw Error('Unknown query')
        return run(op)
      },
    ),
    tool(
      'mm_view',
      'Adjust MiniMesh view. Use [["view","quad",true]], camera, guides, reset or frame alone. Batch ref, shade (solid, wireframe, clay, xray), overlay (target, boolean), pan, zoom, ortho and fitrefs.',
      { commands },
      ['commands'],
      ({ commands }) => {
        const list = batch(commands)
        const [first] = list
        if (list.length === 1 && ['view', 'camera', 'guides', 'frame', 'reset'].includes(first[0]))
          return run(first[0] === 'reset' ? 'reset' : first)
        if (!list.every(isDisplay))
          throw Error('Expected display commands only. Use layout, guides or camera alone.')
        return run(list)
      },
    ),
    tool(
      'mm_export',
      'Request a browser download of baked geometry or editable JSON. Optional name is a filename without extension.',
      {
        format: choices('glb', 'gltf', 'recipe'),
        name: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,80}$' },
      },
      ['format'],
      (input) => exportFile(run, save, input),
    ),
  ]
}

export async function registerWebMCP(run, guide, host = window) {
  const result = { api: null, tools: [] }
  const tools = toolsFor(run, guide)
  // Older Chromium builds and embedded browsers use ModelContext.
  for (const api of ['document.modelContext', 'navigator.modelContext', 'toolManager']) {
    try {
      const registry = api.split('.').reduce((value, k) => value?.[k], host)
      if (!registry?.registerTool) continue
      const modern = api === 'toolManager'
      for (const { execute, name, description, inputSchema } of tools) {
        const readOnly = name === 'mm_query'
        const definition = modern
          ? {
              name,
              naturalLanguageProperties: {
                description,
                inputSchema,
                outputSchema: { type: 'object' },
                annotations: { effectHint: readOnly ? 'none' : 'modifies' },
              },
            }
          : { name, description, inputSchema, annotations: { readOnlyHint: readOnly } }
        await registry.registerTool({
          ...definition,
          execute: async (input) => {
            try {
              const value = await execute(input)
              if (modern) return { result: value }
              const text = typeof value === 'string' ? value : JSON.stringify(value)
              return { content: [{ type: 'text', text }] }
            } catch (err) {
              if (modern) throw err
              return { isError: true, content: [{ type: 'text', text: err.message }] }
            }
          },
        })
        result.api = api
        result.tools.push(name)
      }
    } catch (err) {
      console.warn('MiniMesh WebMCP registration:', api, err)
    }
    if (result.tools.length) break
  }
  return result
}
