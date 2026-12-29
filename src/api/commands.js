import { stations } from '../animation/gym.js'
import {
  animationGroups,
  playbackOps,
  playbackCommands,
  isMotion,
  record,
} from '../animation/schema.js'
import { catalog } from '../scene/nodes.js'
import { terrainMaps } from '../terrain/schema.js'
import { defaults, readDefaults, searchIndex } from './discovery.js'
// Tuple signatures power both validation and compact, on-demand agent help.
// Each trailing argument marked with ? is optional.
export const shapes = ['sphere', 'box', 'capsule', 'cylinder', 'cone', 'torus']
export const formats = ['glb', 'gltf', 'recipe', 'slopstudio', 'game']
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
    'edit id kindOrBrush ids? move? rotate? scale? radius?',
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
  terrain: ['stamp node key specOrNull', 'scatter node key specOrNull'],
  projects: ['useProject nameOrNull draftLabelOrFalse?'],
  library: ['save name optionsOrReplace?', 'open name asScene? mode?', 'import replace?'],
  scenes: [
    'scene name',
    'source embeddedModel',
    'instance scene id P? parent? options?',
    'override id patchOrNull',
    'node id parent? P?',
    'add id componentOrBehavior options?',
    'on id event action',
    'remove id componentOrBehavior?',
    'unload scene',
  ],
  ...animationGroups,
  playback: playbackCommands,
  refs: ['ref view imageOrPatchOrNull height? opacity? options?', 'fitrefs margin?'],
  preview: [
    'light presetOrHDR yawDegrees?',
    'image id urlOrNull',
    'files',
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
// Query arguments are named. Share the signatures with discovery and batch validation.
export const queries = new Map()
for (const [topic, rows] of Object.entries({
  basics: [
    'start topic?',
    'help topic? id?',
    'batch queries',
    'status',
    'list',
    'get id kind? ids? inline?',
  ],
  stats: ['stats id? top? rest?'],
  materials: ['materials id?'],
  textures: ['images'],
  pbr: ['check'],
  refs: ['refs'],
  animation: ['animation clip?'],
  rig: ['rig id?'],
  poses: ['pose id? clip? time?'],
  deformation: ['weights id ids'],
  diagnostics: ['diagnostics clip feet? floor? threshold? samples?'],
  playback: ['playback'],
  controller: ['gamepads'],
  nodes: ['nodes id? inline?'],
  scripts: ['scripts id? inline?'],
  terrain: ['terrain id?', 'ground points', 'ray from to', 'route from to'],
  projects: ['projects'],
  library: ['assets id? kind? offset? since?'],
  scenes: ['tree id?', 'components id'],
  export: ['recipe inline?'],
})) {
  for (const signature of rows) {
    const [op, ...fields] = signature.split(' ')
    queries.set(op, {
      topic,
      signature,
      fields: fields.map((k) => k.replace(/\?$/, '')),
      required: fields.filter((k) => !k.endsWith('?')),
    })
  }
}
const topicsByOp = new Map([
  ['controller', 'controller'],
  ['pbr', 'pbr'],
  ['image', 'textures'],
  ['files', 'library'],
  ['source', 'library'],
])
const specs = new Map()
const index = new Map()
for (const [topic, entries] of Object.entries(groups)) {
  for (const signature of entries) {
    const parts = signature.split(' ')
    const min = parts.filter((p) => !p.endsWith('?')).length
    for (const op of parts[0] === 'shape' ? shapes : [parts[0]]) {
      const preview = topic === 'preview' || playbackOps.has(op)
      const display = (topic === 'view' || topic === 'refs') && op !== 'frame'
      const tool = preview || display || op === 'frame' ? 'mm_view' : 'mm_exec'
      const guide = topicsByOp.get(op) ?? (topic === 'preview' ? 'view' : topic)
      const alone = ['library', 'projects', 'recovery'].includes(topic)
      const key = tool + ' ' + guide + (alone ? ' (alone)' : '')
      if (!index.has(key)) index.set(key, new Set())
      index.get(key).add(signature)
      specs.set(op, {
        guide,
        alone,
        tool,
        preview,
        display,
        signature: [op, ...parts.slice(1)].join(' '),
        min,
        max: parts.length,
      })
    }
  }
}

const { base, controllers } = catalog()
const components = new Set([...base, ...controllers])
// These are settings or formats, never standalone tuples.
function relatedHelp(op) {
  if (['trust', 'trusted', 'projectTrusted', 'sandbox', 'webgpu'].includes(op))
    return 'mm_query {"op":"scripts"} for effective permissions. User controls project trust (scripts)'
  if (op === 'async' || op === 'job')
    return 'mm_exec or mm_export with "async":true, then mm_query {"op":"status"} (recovery)'
  if (op === 'js' || op === 'script') return 'mm_help {"topic":"scripts"}'
  if (op === 'behavior' || op === 'behaviour') return 'mm_help {"topic":"behaviors"}'
  if (formats.includes(op)) return 'mm_export {"format":"' + op + '"} (export)'
  if (components.has(op)) return 'mm_query {"op":"nodes","id":"' + op + '"} (nodes)'
  if (terrainMaps.includes(op))
    return 'mm_exec ["add","land","terrain",{"heightmap":"@hills","splatmap":"@zones"}] (terrain_maps, either or both)'
  if (op === 'heightMap') return 'mm_exec ["mat","coat",{"heightMap":"@texture"}] (textures)'
  if (op === 'proportional') return 'mm_exec ' + specs.get('edit').signature + ' (mesh)'
}

function operationHelp(id, sections, detailed = false) {
  const names = typeof id === 'string' ? id.split(/[\s,]+/).filter(Boolean) : []
  const ops = new Set(names.map((name) => (name === 'proportional' ? 'edit' : name)))
  if (!ops.size || ops.size > 12)
    throw Error('Use 1–12 names, e.g. mm_help({"commands":"mesh ex sub"})')
  const noteFor = (value) => (detailed && value ? ' · ' + value : '')
  const rows = []
  for (const op of ops) {
    const spec = specs.get(op)
    const query = queries.get(op)
    const related = relatedHelp(op)
    if (!spec && !query && !related) {
      if (sections?.has(op)) {
        rows.push('mm_help {"topic":"' + op + '"}')
        continue
      }
      throw Error(
        'Unknown operation ' +
          op.slice(0, 60) +
          '. Try mm_help with search or op start for the map',
      )
    }
    if (spec) {
      const note = spec.alone
        ? ', alone'
        : op === 'frame'
          ? ', or last in mm_exec'
          : op === 'source'
            ? ', replay only'
            : ''
      rows.push(
        spec.tool +
          ' ' +
          spec.signature +
          ' (' +
          spec.guide +
          note +
          ')' +
          noteFor(shapes.includes(op) ? defaults.shape : defaults[op]),
      )
    }
    if (query)
      rows.push(
        'mm_query ' + query.signature + ' (' + query.topic + ')' + noteFor(readDefaults[op]),
      )
    if (related) rows.push(related)
  }
  return [...new Set(rows)].join('\n')
}

export function queryHint(op) {
  if (specs.has(op)) return operationHelp(op)
  return relatedHelp(op) ?? 'Use {"op":"start"} for the map'
}

const commandHelp = [
  'mm_exec / mm_view take {"commands":[[...]]}. ? optional. Skip slots with null. Use explicit IDs for motion.',
  'P = XYZ position, S = scale (scalar or XYZ), R = XYZ degrees. "." = last object in this batch.',
  'shape = ' + shapes.join(' | '),
  ...Array.from(index, ([key, entries]) => key + '\n' + [...entries].join('\n')),
  'Put frame last in mm_exec. source is replay only. Use mm_help with topic, commands or search.',
  'controller gym accepts true, false or a station (' +
    Object.keys(stations).join(', ') +
    '). See help controller.',
  'mm_query named fields, e.g. {"op":"stats","top":3}\n' +
    [...queries.values()].map((q) => q.signature).join('\n'),
  'mm_export format (' +
    formats.join(' | ') +
    ') name? async? compact? triangles? lods? textures? density? (export)',
].join('\n\n')

export function commandError(index, tuple, reason) {
  const op = tuple[0]
  const spec = specs.get(op)
  let topic = spec?.guide
  if (
    (op === 'save' && tuple[2]?.behavior !== undefined) ||
    (['add', 'remove'].includes(op) &&
      (typeof tuple[2] === 'string' ? tuple[2].startsWith('@') : tuple[2]?.link))
  )
    topic = 'behaviors'
  if (op === 'add' && tuple[2] === 'terrain')
    topic = terrainMaps.some((k) => tuple[3]?.[k] !== undefined) ? 'terrain_maps' : 'terrain'
  const hint = spec
    ? spec.signature + ' (help: ' + topic + ')'
    : queries.has(op)
      ? operationHelp(op)
      : (relatedHelp(op) ?? 'help: commands')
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
  const example = viewOnly ? '[["view","quad"]]' : '[["sphere","body"],["frame"]]'
  if (!Array.isArray(commands) || !commands.length)
    throw Error('Expected {"commands":' + example + '}')
  for (const [i, c] of commands.entries()) {
    if (!Array.isArray(c) || typeof c[0] !== 'string')
      throw Error('#' + (i + 1) + ' Expected a tuple inside commands, e.g. ' + example)
    const op = c[0]
    const spec = specs.get(op)
    const fail = (reason) => {
      throw commandError(i, c, reason)
    }
    if (!spec) fail(queries.has(op) ? 'Use mm_query' : 'Unknown command')
    if (viewOnly && spec.tool !== 'mm_view') fail('Use mm_exec for modeling')
    if (spec.preview && !viewOnly) fail('Use mm_view')
    if (spec.alone && commands.length !== 1) fail('Run alone')
    if (spec.guide === 'recovery') {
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
  let search
  function discover(input = {}) {
    const keys = record(input) ? Object.keys(input) : null
    if (
      !keys ||
      keys.length > 1 ||
      (keys.length && !['topic', 'commands', 'search'].includes(keys[0]))
    )
      throw Error('Use mm_help({}) or one of topic, commands, search')
    if (!keys.length) return read()
    const key = keys[0],
      text = input[key]
    if (typeof text !== 'string' || !text.trim() || text.length > 160)
      throw Error('Expected ' + key + ' as a non-empty string up to 160 characters')
    const name = text.trim()
    if (key === 'commands') return operationHelp(name, sections, true)
    if (key === 'topic') {
      if (!sections.has(name)) {
        if (specs.has(name) || queries.has(name) || relatedHelp(name))
          throw Error('Unknown topic. Use mm_help({"commands":"' + name + '"})')
        throw Error('Unknown topic. Try mm_help with search or {} for the map')
      }
      return read(name)
    }
    if (specs.has(name) || queries.has(name) || relatedHelp(name))
      return operationHelp(name, sections, true)
    search ??= searchIndex(sections)
    return search(name)
  }
  function read(topic = 'start', id) {
    if (id !== undefined) {
      if (!['start', 'commands'].includes(topic))
        throw Error('Use topic for a guide or id for signatures')
      return operationHelp(id, sections)
    }
    if (!sections.has(topic)) {
      if (specs.has(topic) || queries.has(topic) || relatedHelp(topic))
        throw Error('Unknown help topic. Use {"op":"help","id":"' + topic + '"}')
      throw Error('Unknown help topic. Use {"op":"start"} or topic techniques for workflows')
    }
    return sections.get(topic)
  }
  function start(status, items, clips) {
    const result = { ...status, guide: read() }
    if (status.imported)
      result.hint =
        'Imported model. Query stats or animation. Use instance for reuse or open editable for static meshes (help library).'
    else if (status.nodes)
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
  return { topics, read, start, discover }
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
