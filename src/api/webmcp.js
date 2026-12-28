import { checkBatch, createHelp, isDisplay } from './commands.js'

const tupleList = (description) => ({
  description,
  type: 'array',
  minItems: 1,
  items: { type: 'array', minItems: 1, items: {} },
})
const choices = (...values) => ({ type: 'string', enum: values })
function tool(name, description, properties, required, execute) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    execute,
  }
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
  const help = createHelp(guide)
  async function query({
    op,
    id,
    top,
    kind,
    ids,
    topic = 'start',
    clip,
    time,
    feet,
    floor,
    threshold,
    samples,
  }) {
    if (op === 'components' && (typeof id !== 'string' || !id))
      throw Error('Expected node path in id. Query tree first')
    if (op === 'nodes' || op === 'tree' || op === 'components') return run([op, id])
    if (op === 'playback' || op === 'gamepads') return run(op)
    if (['animation', 'rig', 'pose', 'weights', 'diagnostics'].includes(op))
      return run([op, { id, ids, clip, time, feet, floor, threshold, samples }])
    if (op === 'start') {
      const section = help.read(topic)
      return { ...(await run('start')), guide: section }
    }
    if (op === 'help') return help.read(topic)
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
  }
  return [
    tool(
      'mm_exec',
      'Model, animate or compose scenes atomically. Bare shapes fuse. Use mesh for parts. See help techniques or scenes. Screenshot this tab after edits.',
      {
        commands: tupleList('[["mesh","m","box"],["bev",".",0.15],["frame"]] or [["undo"]] alone.'),
      },
      ['commands'],
      ({ commands }) => {
        const list = checkBatch(commands)
        if (list.length === 1 && list[0].length === 1 && ['undo', 'redo'].includes(list[0][0]))
          return run(list[0][0])
        return run(list)
      },
    ),
    tool(
      'mm_query',
      '{"op":"start"} gives scene + map. Add topic for focused help. {"op":"help","topic":"commands"} for signatures, techniques for workflows. Query nodes + id for controller defaults. Combine reads with {"op":"batch","queries":[{"op":"stats"},{"op":"list"}]}.',
      {
        queries: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'object', required: ['op'] },
        },
        op: choices(
          'start',
          'help',
          'batch',
          'status',
          'list',
          'get',
          'stats',
          'materials',
          'refs',
          'animation',
          'rig',
          'pose',
          'weights',
          'diagnostics',
          'playback',
          'gamepads',
          'nodes',
          'tree',
          'components',
          'recipe',
        ),
        clip: { type: 'string' },
        time: { type: 'number', minimum: 0 },
        feet: { type: 'array', items: { type: 'string' } },
        floor: { type: 'number' },
        threshold: { type: 'number', minimum: 0 },
        samples: { type: 'integer', minimum: 2, maximum: 600 },
        topic: choices(...help.topics),
        id: {
          type: 'string',
          minLength: 1,
          description:
            'Required for get, weights and components. Optional node type for nodes or path for tree.',
        },
        top: { type: 'integer', minimum: 1, maximum: 256, description: 'Stats by triangles.' },
        kind: choices('vertex', 'edge', 'face'),
        ids: {
          type: 'array',
          description: 'Row indices for get or weights.',
          items: { type: 'integer', minimum: 0 },
        },
      },
      ['op'],
      async (input) => {
        if (input.op !== 'batch') return query(input)
        const { queries } = input
        if (!Array.isArray(queries) || !queries.length || queries.length > 8)
          throw Error('Expected 1–8 queries')
        return Promise.all(
          queries.map(async (request, index) => {
            try {
              return await query(request)
            } catch (error) {
              throw Error('#' + (index + 1) + ' ' + error.message)
            }
          }),
        )
      },
    ),
    tool(
      'mm_view',
      'Preview only. Send view, camera, guides, reset or playback alone. See help view, refs, playback or controller.',
      {
        commands: tupleList(
          '[["controller"]] for Play Mode or [["shade","all","clay"],["overlay","all",true]].',
        ),
      },
      ['commands'],
      ({ commands }) => {
        const list = checkBatch(commands, true)
        const [first] = list
        if (list.length === 1 && !isDisplay(first))
          return run(first[0] === 'reset' ? 'reset' : first)
        return run(list)
      },
    ),
    tool(
      'mm_export',
      'Download animated GLB/glTF or editable recipe JSON. Omit extension. Verify download.',
      {
        format: choices('glb', 'gltf', 'recipe'),
        name: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,80}$' },
      },
      ['format'],
      (input) => exportFile(run, save, input),
    ),
  ]
}

export async function registerWebMCP(run, guide, host = window, painted) {
  const tools = toolsFor(run, guide)
  // Older Chromium builds and embedded browsers use ModelContext.
  for (const api of ['document.modelContext', 'navigator.modelContext', 'toolManager']) {
    const controller = new AbortController()
    const registered = []
    let registry,
      ready = false
    try {
      registry = api.split('.').reduce((value, k) => value?.[k], host)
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
        await registry.registerTool(
          {
            ...definition,
            execute: async (input) => {
              try {
                if (!ready)
                  throw Error('MiniMesh tools are unavailable. Rediscover tools in this tab.')
                const value = await execute(input)
                if (name === 'mm_exec' || name === 'mm_view') await painted?.()
                if (modern) return { result: value }
                const text = typeof value === 'string' ? value : JSON.stringify(value)
                return { content: [{ type: 'text', text }] }
              } catch (err) {
                if (modern) throw err
                return { isError: true, content: [{ type: 'text', text: err.message }] }
              }
            },
          },
          { signal: controller.signal },
        )
        registered.push(name)
      }
      ready = true
      return { api, tools: registered }
    } catch (err) {
      // Current registries honor the signal. Older implementations use unregisterTool.
      controller.abort()
      if (registry?.unregisterTool) {
        await Promise.allSettled(registered.map(async (name) => registry.unregisterTool(name)))
      }
      console.warn('MiniMesh WebMCP registration:', api, err)
    }
  }
  return { api: null, tools: [] }
}
