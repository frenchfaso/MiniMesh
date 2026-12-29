import { kinds } from '../assets/library.js'
import { jobs } from './jobs.js'
import { assetOptions, maxLevels } from '../assets/options.js'
import { checkBatch, createHelp, isDisplay, queries } from './commands.js'

const background = {
  type: 'boolean',
  description: 'Return a job for heavy work. Poll mm_query status until done or failed.',
}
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

async function exportFile(
  run,
  save,
  { format, name = 'MiniMesh', triangles, lods, textures, density, compact },
) {
  if (!['glb', 'gltf', 'recipe', 'minimesh'].includes(format)) throw Error('Unknown format')
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(name))
    throw Error('Use a filename stem with letters, digits, _ or -')
  const file = name + '.' + (format === 'recipe' ? 'json' : format)
  const custom =
    triangles !== undefined || lods !== undefined || textures !== undefined || density !== undefined
  if (format === 'minimesh') {
    if (custom || compact !== undefined) throw Error('MiniMesh archives use compact scene data')
    const { pack } = await import('../assets/package.js')
    const blob = await pack(await run(['recipe', 'compact']))
    await save(file, blob)
    return { downloadRequested: file, bytes: blob.size }
  }
  if (custom && format === 'recipe')
    throw Error('Use asset to save optimization settings in a recipe')
  if (compact && format !== 'recipe') throw Error('compact requires recipe')
  const options = custom ? assetOptions({ triangles, lods, textures, density }) : undefined
  const output =
    format === 'recipe'
      ? { data: await run(compact ? ['recipe', 'compact'] : 'recipe') }
      : await run(['file', format, options])
  const binary = format === 'glb'
  const blob = new Blob([binary ? output.data : JSON.stringify(output.data)], {
    type: binary
      ? 'model/gltf-binary'
      : format === 'recipe'
        ? 'application/json'
        : 'model/gltf+json',
  })
  await save(file, blob)
  return {
    downloadRequested: file,
    bytes: blob.size,
    ...(output.textures && { textures: output.textures }),
    ...(output.triangles && { triangles: output.triangles }),
  }
}

// Reject large embedded images before allocating a second copy as JSON.
function smallRecipe(recipe) {
  let remaining = 16384 - 1
  function bounded(_key, value) {
    if (typeof value === 'string' && (value.startsWith('data:') || value.length > remaining)) {
      remaining = 0
      return null
    }
    return value
  }
  for (const tuple of recipe) {
    const size = JSON.stringify(tuple, bounded).length
    remaining -= size + 1
    if (remaining < 0) return false
  }
  return true
}

export function toolsFor(run, guide, save = download, painted) {
  const tasks = jobs(painted)
  const help = createHelp(guide)
  async function query(input) {
    const spec = queries.get(input?.op)
    if (!spec || input.op === 'batch') throw Error('Unknown query. Use op start for the map')
    const extra = Object.keys(input).find((key) => key !== 'op' && !spec.fields.includes(key))
    if (extra)
      throw Error('Unexpected ' + extra + '. Use ' + spec.signature + ' (help: ' + spec.topic + ')')
    const {
      op,
      id,
      top,
      rest,
      inline,
      kind,
      ids,
      topic = 'start',
      clip,
      time,
      feet,
      floor,
      threshold,
      samples,
      offset,
      points,
      from,
      to,
    } = input
    if (op === 'status' && tasks.status()) {
      const job = tasks.status()
      if (job.state === 'running') return job
      return { ...(await run('status')), ...job }
    }
    if (op === 'assets')
      return run(
        kind === undefined && offset === undefined ? ['assets', id] : ['assets', id, kind, offset],
      )
    if (op === 'terrain') return run([op, id])
    if (op === 'ground') return run([op, points])
    if (op === 'ray' || op === 'route') return run([op, from, to])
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
    if (op === 'help') return help.read(topic, id)
    if (op === 'images' || op === 'check') return run(op)
    if (op === 'materials') return run(['materials', id])
    if (op === 'stats') {
      if (rest !== undefined && typeof rest !== 'boolean') throw Error('Expected boolean rest')
      return run(rest ? ['stats', id, top, true] : ['stats', id, top])
    }
    if (op === 'get') {
      if (typeof id !== 'string' || !id) throw Error('Expected id')
      if (kind !== undefined && !['vertex', 'edge', 'face'].includes(kind))
        throw Error('Unknown component kind')
      if (
        ids !== undefined &&
        (!kind || !Array.isArray(ids) || !ids.every((i) => Number.isInteger(i) && i >= 0))
      )
        throw Error('Expected kind and row indices')
      const request = ['get', id, kind, ids]
      if (kind && !ids && inline !== true) request.push(256)
      return run(request)
    }
    if (op === 'recipe') {
      const recipe = await run(op)
      if (inline === true || smallRecipe(recipe)) return recipe
      return {
        tuples: recipe.length,
        hint: 'Use mm_export format recipe or inline:true for full JSON including embedded data.',
      }
    }
    return run(op)
  }
  return [
    tool(
      'mm_exec',
      'Atomic edits. Bare shapes fuse, mesh for parts. Reuse @assets. Run save/open/import/undo/redo alone. See techniques. Screenshot after completion.',
      {
        async: background,
        commands: tupleList('[["mesh","m","box"],["bev",".",0.15],["frame"]] or [["undo"]] alone.'),
      },
      ['commands'],
      ({ commands, async }) => {
        const list = checkBatch(commands)
        return tasks.submit(async, 'editing', () => {
          if (list.length === 1 && list[0].length === 1 && ['undo', 'redo'].includes(list[0][0]))
            return run(list[0][0])
          return run(list)
        })
      },
    ),
    tool(
      'mm_query',
      '{"op":"start"} = state + map. Add topic for a guide (techniques for workflows). {"op":"help","id":"mesh bev stats"} = signatures. Batch 1–8 reads via {"op":"batch","queries":[{"op":"list"},{"op":"stats"}]}.',
      {
        queries: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'object', required: ['op'] },
        },
        op: choices(...queries.keys()),
        points: {
          type: 'array',
          description: 'Ground samples in world XZ.',
          items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
          minItems: 1,
          maxItems: 64,
        },
        from: {
          type: 'array',
          description: 'World XZ for route, XYZ for ray. Same for to.',
          items: { type: 'number' },
        },
        to: { type: 'array', items: { type: 'number' } },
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
            'Part, node path, component type or terrain rule. For assets: filter or @name for details.',
        },
        inline: { type: 'boolean', description: 'Allow large get or recipe replies.' },
        rest: { type: 'boolean', description: 'Stats in modeling pose, e.g. before project.' },
        top: { type: 'integer', minimum: 1, maximum: 256, description: 'Stats by triangles.' },
        kind: choices('vertex', 'edge', 'face', ...kinds),
        offset: { type: 'integer', minimum: 0, description: 'Assets cursor from next.' },
        ids: {
          type: 'array',
          description: 'Row indices for get or weights.',
          items: { type: 'integer', minimum: 0 },
        },
      },
      ['op'],
      async (input) => {
        if (input.op !== 'batch') return query(input)
        if (Object.keys(input).some((k) => k !== 'op' && k !== 'queries'))
          throw Error('Put query fields inside each batch entry')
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
      'Ordered previews, playback and Play Mode. Stage local files via [["files"]] (help library).',
      {
        commands: tupleList(
          '[["controller"]] for Play Mode or [["shade","all","clay"],["overlay","all",true]].',
        ),
      },
      ['commands'],
      ({ commands }) => {
        tasks.guard()
        const list = checkBatch(commands, true)
        const [first] = list
        if (list.length === 1 && !isDisplay(first))
          return run(first[0] === 'reset' ? 'reset' : first)
        return run(list)
      },
    ),
    tool(
      'mm_export',
      'Download GLB/glTF, recipe or minimesh project. Inherit asset settings or override once with triangles, textures or explicit lods. See help export. Verify download.',
      {
        async: background,
        compact: {
          type: 'boolean',
          description:
            'Recipe only. Save editable current state without edit history and unused sheets.',
        },
        density: {
          type: 'object',
          additionalProperties: { type: 'number', minimum: 0.25, maximum: 4 },
          description: 'Relative texel density by mesh ID or field group. Requires textures.',
        },
        format: choices('glb', 'gltf', 'recipe', 'minimesh'),
        textures: {
          type: 'integer',
          enum: [128, 256, 512, 1024, 2048],
          description: 'Bake PBR atlas, size in pixels.',
        },
        triangles: { type: 'integer', minimum: 1, description: 'Whole model LOD0 cap.' },
        lods: {
          type: 'integer',
          minimum: 1,
          maximum: maxLevels,
          description: 'Only if requested. Total levels including LOD0. Default 1.',
        },
        name: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,80}$' },
      },
      ['format'],
      (input) => tasks.submit(input.async, 'exporting', () => exportFile(run, save, input)),
    ),
  ]
}

export async function registerWebMCP(run, guide, host = window, painted) {
  const tools = toolsFor(run, guide, download, painted)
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
                if ((name === 'mm_exec' && !input.async) || name === 'mm_view') await painted?.()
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
