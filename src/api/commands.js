import { stations } from '../animation/gym.js'
import { animationGroups, playbackOps, playbackCommands, isMotion } from '../animation/schema.js'
// Tuple signatures power both validation and compact, on-demand agent help.
// Each trailing argument marked with ? is optional.
export const shapes = ['sphere', 'box', 'capsule', 'cylinder', 'cone', 'torus']
const groups = {
  meta: [
    'shape id P? S? blend? sign? R? group?',
    'blend id width sign?',
    'res group level',
    'freeze group newId?',
  ],
  mesh: [
    'mesh id shapeOrCage P? S? R?',
    'loft id sections options?',
    'ex id faces distance',
    'edit id kindOrBrush ids? move? rotate? scale?',
    'bev id width kind? ids?',
    'sub id level',
  ],
  transform: [
    'set id P S? R?',
    'move id P',
    'rotate id R',
    'scale id S',
    'copy id newId offset?',
    'mirror id newId axis?',
    'array id total offset rotationStep?',
    'del id',
    'clear',
  ],
  materials: [
    'mat name colorOrProperties roughness? metalness?',
    'pbr name colorMap normalMap? roughness? metalness?',
    'paint target nameOrNull',
    'layer target materialOrNull mask?',
  ],
  textures: [
    'atlas id imageOrChannels columnsOrCrops? names?',
    'project target viewOrListOrNull image? {crop,at,size,flip,opacity,pbr}?',
    'map target imageOrNull projection? repeat? offset? degrees?',
    'uv target projection repeat? offset? degrees?',
  ],
  export: ['asset optionsOrNull'],
  scenes: [
    'scene name',
    'instance scene id P? parent?',
    'node id parent? P?',
    'add id component options?',
    'on id event action',
    'remove id component?',
    'unload scene',
  ],
  ...animationGroups,
  playback: playbackCommands,
  refs: ['ref view imageOrPatchOrNull height? opacity? options?', 'fitrefs margin?'],
  preview: [
    'light presetOrHDR yawDegrees?',
    'image id urlOrNull',
    'lod levelOrNull',
    'view layout fit?',
    'camera eye target? fov?',
    'guides grid? axes?',
    'reset',
  ],
  recovery: ['undo steps?', 'redo steps?'],
  view: [
    'ortho center height',
    'pan view XYZorLocalUV',
    'zoom view factor',
    'shade view mode opacity?',
    'overlay view boolean',
    'frame margin?',
  ],
}
const specs = new Map()
for (const [topic, entries] of Object.entries(groups)) {
  for (const signature of entries) {
    const parts = signature.split(' ')
    const min = parts.filter((p) => !p.endsWith('?')).length
    for (const op of parts[0] === 'shape' ? shapes : [parts[0]]) {
      specs.set(op, {
        topic: topic === 'preview' ? 'view' : topic,
        preview: topic === 'preview' || playbackOps.has(op),
        display: (topic === 'view' || topic === 'refs') && op !== 'frame',
        signature: [op, ...parts.slice(1)].join(' '),
        min,
        max: parts.length,
      })
    }
  }
}

const commandHelp = [
  'mm_exec takes {"commands":[["mesh","m","box"],["frame"]]}. One line per tuple. ? means optional. Use null to skip P, S or R.',
  'P = XYZ position, S = scale (scalar or XYZ), R = XYZ degrees. "." = last object in this batch.',
  'shape = ' + shapes.join(' | '),
  ...Object.entries(groups).map(([topic, entries]) => topic + '\n' + entries.join('\n')),
  'Batch preview and playback in order via mm_view. Use explicit IDs in motion commands. Run undo or redo alone via mm_exec. In mm_exec frame goes last.',
  'controller gym accepts true, false or a station (' +
    Object.keys(stations).join(', ') +
    '). See help controller.',
].join('\n\n')

export function commandError(index, tuple, reason) {
  const op = tuple[0]
  const spec = specs.get(op)
  const topic = ['controller', 'pbr'].includes(op) ? op : op === 'image' ? 'textures' : spec?.topic
  const hint = spec ? spec.signature + ' (help: ' + topic + ')' : 'help: commands'
  return Error('#' + (index + 1) + ' ' + op + ' — ' + reason + '. ' + hint)
}

export const isDisplay = (tuple) => specs.get(tuple[0])?.display === true

export const isPreview = (tuple) => Array.isArray(tuple) && specs.get(tuple[0])?.preview

// Validate all signatures before changing the view. Runtime actions are ordered,
// so a later image, camera or seek can depend on a preceding action.
export async function previewBatch(commands, run) {
  checkBatch(commands, true)
  let result
  for (const [index, tuple] of commands.entries()) {
    try {
      result = await run(tuple)
    } catch (error) {
      if (error.message.startsWith('#1 ')) throw Error('#' + (index + 1) + error.message.slice(2))
      throw commandError(index, tuple, error.message)
    }
  }
  return result
}

export function checkBatch(commands, viewOnly = false) {
  if (!Array.isArray(commands) || !commands.length)
    throw Error('Expected {"commands":[["sphere","body"],["frame"]]}')
  for (const [i, c] of commands.entries()) {
    if (!Array.isArray(c) || typeof c[0] !== 'string')
      throw Error('#' + (i + 1) + ' Expected a tuple inside commands, e.g. [["sphere","body"]]')
    const op = c[0]
    const spec = specs.get(op)
    const fail = (reason) => {
      throw commandError(i, c, reason)
    }
    if (!spec) fail('Unknown command')
    if (viewOnly && !['view', 'refs', 'playback'].includes(spec.topic))
      fail('Use mm_exec for modeling')
    if (spec.preview && !viewOnly) fail('Use mm_view')
    if (spec.topic === 'recovery') {
      if (commands.length !== 1) fail('Run alone')
      if (c.length > 1 && (!Number.isInteger(c[1]) || c[1] < 1))
        fail('Expected a positive step count')
    }
    if (c.length < spec.min || c.length > spec.max) fail('Wrong argument count')
    if (
      op === 'edit' &&
      (typeof c[2] === 'string'
        ? c.length < 4
        : c.length !== 3 || !c[2] || Array.isArray(c[2]) || typeof c[2] !== 'object')
    )
      fail('Expected selection and IDs or brush object')
    if (op === 'light' && c.length === 3 && !Number.isFinite(c[2])) fail('Expected yaw in degrees')
    if (op === 'guides' && c.slice(1).some((v) => typeof v !== 'boolean'))
      fail('Expected boolean flags')
    if (op === 'view' && c.length === 3 && typeof c[2] !== 'boolean') fail('Expected boolean fit')
    if (op === 'frame') {
      if (!viewOnly && i !== commands.length - 1) fail('Place frame last')
      const margin = c[1] ?? 1.28
      if (!Number.isFinite(margin) || margin < 1 || margin > 100) fail('Margin must be 1–100')
    }
  }
  return commands
}

export function createHelp(guide) {
  const sections = new Map(
    guide
      .split(/^## /m)
      .slice(1)
      .map((part) => {
        const [heading, ...lines] = part.split('\n')
        return [heading.trim().toLowerCase(), lines.join('\n').trim()]
      }),
  )
  sections.set('commands', commandHelp)
  const topics = [...sections.keys()]
  function read(topic = 'start') {
    if (!sections.has(topic)) throw Error('Unknown help topic. Choose ' + topics.join(', '))
    return sections.get(topic)
  }
  function start(status, items, clips) {
    const result = { ...status, guide: read() }
    if (status.nodes)
      result.hint =
        'n counts local parts. Query tree for instances. Open the source scene to edit parts or export glTF.'
    // Keep discovery bounded even for scenes with long part or clip names.
    if (items.length) {
      const parts = {}
      for (const { id, mode, shape } of items) {
        const key = mode + '.' + shape
        parts[key] = parts[key] ? parts[key] + ' ' + id : id
      }
      result.parts = JSON.stringify(parts).length <= 1000 ? parts : 'Use list'
    }
    if (clips?.size) {
      const names = [...clips.keys()]
      result.clipNames = JSON.stringify(names).length <= 300 ? names : 'Use animation'
    }
    return result
  }
  return { topics, read, start }
}

// Resolve a leading shorthand before flattening successive passes into a recipe.
// Otherwise a previous pass that ended by editing a different ID changes replay.
export function appendRecipe(state, edits, last = state.items.at(-1)?.id) {
  const cut = edits.findLastIndex((c) => c[0] === 'clear')
  if (cut >= 0) return edits.slice(cut + 1)
  const first = edits.find((c) => !['mat', 'pbr', 'res'].includes(c[0]) && !isMotion(c[0]))
  if (first?.[1] === '.' && last) first[1] = last
  return state.recipe.concat(edits)
}
