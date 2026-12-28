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
  return [
    tool(
      'mm_exec',
      'Model, rig or animate in one atomic batch. See help animation for clips. Bare shapes fuse. Use res for field density and freeze for editable triangles. Use mesh for separate parts. Returns {n,tri}. Screenshot this tab after each pass. See mm_query help topics commands or techniques.',
      {
        commands: tupleList(
          'Example [["mesh","body","box"],["bev",".",0.15],["sub",".",2],["frame"]]. "." targets the last part. Frame last. Undo/redo alone, e.g. [["undo",2]].',
        ),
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
      'Start here with {"op":"start"} for scene status, command map and first example. {"op":"help","topic":"commands"} lists tuple signatures. Use techniques to choose a workflow. list gives IDs, get reads one part or cage rows, stats reports geometry costs.',
      {
        op: choices(
          'animation',
          'rig',
          'pose',
          'weights',
          'diagnostics',
          'playback',
          'start',
          'status',
          'stats',
          'materials',
          'list',
          'get',
          'refs',
          'recipe',
          'help',
        ),
        clip: { type: 'string', description: 'Clip name for animation, pose or diagnostics.' },
        time: { type: 'number', minimum: 0, description: 'Pose time in seconds.' },
        feet: {
          type: 'array',
          items: { type: 'string' },
          description: 'Diagnostic contact markers.',
        },
        floor: { type: 'number' },
        threshold: { type: 'number', minimum: 0 },
        samples: { type: 'integer', minimum: 2, maximum: 600 },
        topic: { ...choices(...help.topics), description: 'One help section. Defaults to start.' },
        id: {
          type: 'string',
          minLength: 1,
          description:
            'Part or rig node. Required for get and weights. Optional for pose, rig, stats or materials.',
        },
        top: {
          type: 'integer',
          minimum: 1,
          maximum: 256,
          description: 'Scene stats only. Rank by triangle count.',
        },
        kind: choices('vertex', 'edge', 'face'),
        ids: {
          type: 'array',
          description: 'Zero-based get rows with kind, or 1–128 render vertex indices for weights.',
          items: { type: 'integer', minimum: 0 },
        },
      },
      ['op'],
      async ({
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
      }) => {
        if (op === 'playback') return run('playback')
        if (['animation', 'rig', 'pose', 'weights', 'diagnostics'].includes(op))
          return run([op, { id, ids, clip, time, feet, floor, threshold, samples }])
        if (op === 'start') return { ...(await run('status')), guide: help.read() }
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
      },
    ),
    tool(
      'mm_view',
      'Try controller for gamepad or keyboard Play Mode. Send controller, play, pause, stop, seek, sheet or debug alone (help playback). Run view, camera, guides or reset alone. Batch shade, overlay, ref, fitrefs, pan, zoom, ortho and optional final frame. See help topics view and refs.',
      {
        commands: tupleList(
          'Example [["view","quad",true]] to frame, or [["shade","all","clay"],["overlay","all",true]] to inspect edges.',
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
      'Download GLB/glTF with baked animation clips or editable recipe JSON before reload. Name omits extension. Returns filename and size. Verify download in the browser.',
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
