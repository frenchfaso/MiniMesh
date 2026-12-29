// Short task descriptions and synonyms are indexed locally on the first search.
// Each row links to a guide and uses real operation names for follow-up lookups.
// prettier-ignore
export const tasks = [
  ['mesh', 'loft', 'Build a curved, tapered mesh from rings', 'bend dinosaur tail tube pipe hose spine sweep path'],
  ['mesh', 'edit', 'Reshape a connected region with a radius', 'bend tail proportional brush soft selection move vertices edges faces points falloff sculpt'],
  ['deformation', 'skin weights', 'Bind flexible geometry to bones', 'bend tail rig joints influence paint weights'],
  ['ik', 'ik pole', 'Pose a joint chain against a target', 'bend tail reach hand plant feet inverse kinematics'],
  ['mesh', 'mesh ex', 'Extrude a polygon face or region', 'extend extrusion cap box cylinder prism geometry'],
  ['subdivision', 'sub', 'Smooth a control cage with subdivision', 'organic curves subsurf catmull clark facets'],
  ['hard_surface', 'bev', 'Round sharp edges with a bevel', 'chamfer corners casing helmet hard surface'],
  ['meta', 'sphere blend', 'Fuse organic shapes or cut recesses', 'smooth merge union subtract holes metaballs metameshes soft blobs'],
  ['meta', 'res freeze', 'Set field resolution or convert to an editable mesh', 'density detail polygons triangles metaballs'],
  ['profiles', 'loft ex', 'Shape a bottle, boot or tapered limb', 'section profile rings shin'],
  ['transform', 'move rotate scale set', 'Position and resize parts', 'translate transform units absolute relative'],
  ['transform', 'copy mirror array', 'Repeat or reflect a part', 'duplicate symmetric symmetry copies pattern'],
  ['basics', 'list get', 'Find part IDs and inspect cage rows', 'select vertices edges faces indices coordinates topology'],
  ['stats', 'stats', 'Measure triangles, vertices and bounds', 'count dimensions size bounding box budget'],
  ['character', 'ref loft', 'Match an organic character to a sheet', 'creature animal silhouette anatomy reference'],
  ['robot', 'mesh mirror', 'Make articulated shells in a T-pose', 'robot mechanical symmetry modeling'],
  ['refs', 'ref fitrefs', 'Align reference images in orthographic views', 'trace bitmap sheet calibration blueprint opacity'],
  ['view', 'view camera frame', 'Frame the model and set the camera', 'orbit rotate perspective quad orthographic layout reset zoom pan'],
  ['view', 'light', 'Inspect reflections under studio lighting', 'hdr lights relight rotate environment shadows'],
  ['view', 'shade overlay', 'Inspect edges or material channels', 'wireframe xray clay grid uv normals'],
  ['materials', 'mat paint', 'Apply a named surface finish', 'metal glass glow glowing emissive color opacity transparent'],
  ['materials', 'layer', 'Add wear or dirt with a mask', 'rust cavity scratches edges grime'],
  ['pbr', 'pbr check', 'Set and check aligned PBR channels', 'normal roughness metalness albedo maps reflections'],
  ['map_generation', 'atlas', 'Plan and generate aligned texture sheets', 'prompt images normal roughness metalness maps'],
  ['textures', 'mat', 'Generate surface normals from a height map', 'bump texture material relief detail'],
  ['textures', 'project atlas', 'Project a decal or atlas cell', 'sticker label logo badge wrap texture'],
  ['textures', 'uv map', 'Unwrap or tile a texture', 'coordinates mapping triplanar repeat seam stretching'],
  ['animation', 'clip keys pivot', 'Animate a part with keyframes', 'rotate hinge wave timing loop'],
  ['rig', 'autorig bone parent', 'Rig rigid or skinned characters', 'connect robot skeleton bones joints hierarchy'],
  ['poses', 'pose poses flip', 'Store and mirror poses', 'stance keyframes'],
  ['constraints', 'pin attach lookat', 'Constrain one object to another', 'lock target follow aim copy rotation prop'],
  ['deformation', 'morph', 'Animate vertex offsets', 'expressions face smile blink blendshape shape keys'],
  ['motion', 'walk sine path', 'Generate procedural motion', 'walking stride idle bounce cycle spin animation'],
  ['retarget', 'retarget', 'Reuse a clip on another rig', 'transfer animation skeleton'],
  ['diagnostics', 'diagnostics fix', 'Detect and fix foot sliding or loop errors', 'feet skating slipping contacts penetration'],
  ['playback', 'play seek sheet', 'Preview a clip or motion sheet', 'animation samples frames scrub pause timeline'],
  ['scenes', 'instance override tree', 'Link a prefab or customize one copy', 'live sync refresh revision pinned frozen rotation scale visibility gpu batching'],
  ['scenes', 'scene instance tree', 'Compose a level from reusable models', 'prefab scene graph hierarchy design'],
  ['nodes', 'nodes add components', 'Configure components and controller presets', 'defaults parameters first person third person fly car camera fps tps'],
  ['behaviors', 'save add nodes', 'Compose reusable behaviors or extend a controller', 'behaviour custom preset fork logic signal trigger door switch interaction components'],
  ['scripts', 'save add scripts', 'Write JavaScript for a node or scene', 'js scripting source code script module custom logic update fixedUpdate lifecycle game gameplay threejs program worker webgpu sandbox trust permissions restricted'],
  ['scripts', 'scripts playback', 'Check project trust and runtime permissions', 'sandbox restricted webgpu worker backend grant revoke'],
  ['recovery', 'status', 'Check a long-running job before retrying', 'timeout async background progress failure slow bake'],
  ['controller', 'controller playback', 'Play a game and check the runtime backend', 'playtest test game engine launch'],
  ['controller', 'controller gamepads', 'Playtest movement in the gym', 'play mode joystick controller gamepad input jump stairs traversal'],
  ['terrain', 'add stamp', 'Sculpt and paint terrain', 'landscape mountain smooth paths roads hills slopes'],
  ['terrain_maps', 'heightmap splatmap', 'Use elevation and surface masks', 'terrain landscape height map png import rgb zones image grayscale elevation'],
  ['terrain', 'scatter', 'Distribute vegetation on terrain', 'trees rocks grass forest foliage'],
  ['terrain', 'ground ray route', 'Check heights, collisions and reachable paths', 'walkable navigation raycast obstacles'],
  ['multi_agent', 'useProject save assets', 'Share assets across chats or subagents', 'multi agent multiagent subagent multiple live drafts previews gallery collaboration shared project parallel coordinator codex team handoff conflicts architecture'],
  ['projects', 'useProject projects assets', 'Share a project library across tabs', 'new workspace team parallel agents collaborate collaboration shared level sync changes revisions since conflicts'],
  ['library', 'files import', 'Stage local files and import assets', 'load upload external images textures models glb obj fbx'],
  ['library', 'assets save open', 'Find, store or reopen local projects', 'library reuse persist search browser'],
  ['export', 'game', 'Ship a playable game ZIP', 'standalone runtime site deploy hosting publish browser web build'],
  ['export', 'slopstudio recipe', 'Export an editable level or portable project', 'backup transfer download json archive world scene'],
  ['export', 'glb gltf', 'Export an animated game model', 'download bake baking texture atlas animation'],
  ['export', 'asset lod', 'Optimize triangle budgets and preview levels', 'reduce count simplify decimate lods game low poly meshoptimizer'],
  ['recovery', 'undo redo', 'Recover a previous edit', 'revert rollback history timeout error failed'],
  ['start', 'start', 'See all tools and features', 'capabilities overview map discovery available list'],
  ['workflows', 'workflows', 'Choose guides for a task', 'examples workflow walkthrough use cases tutorial getting started'],
  ['examples', 'mesh sphere', 'Try runnable modeling examples', 'example modeling tutorial mixed'],
  ['team_example', 'useProject instance override', 'Try a shared level in three tabs', 'multi agent subagents multiagent team chats example tutorial handoff prompts walkthrough'],
  ['fallback', 'status', 'Connect through JS or the local CLI', 'offline javascript socket missing tools'],
]

// Compact reminders alongside signatures. Full options and limits stay in the guide.
export const defaults = {
  shape: 'P=R=0 S=1 blend=0.4 sign=+ group=main',
  blend: 'sign unchanged',
  freeze: 'newId=group',
  mesh: 'P=R=0 S=1 sub=0',
  loft: 'sides=12 sub=1, from inherits boundary and sub',
  edit: 'move=rotate=0 scale=1 radius=0',
  bev: 'all edges',
  set: 'null keeps value',
  copy: 'offset=0',
  mirror: 'axis=x',
  array: 'rotationStep=0',
  mat: 'new color material roughness=0.5 metalness=0',
  pbr: 'normal off, roughness=0.5 metalness=0',
  uv: 'repeat=1 offset=0 degrees=0',
  map: 'keep UVs',
  layer: 'full surface',
  project: 'center, longest dimension',
  atlas: 'whole image',
  useProject:
    'named library shares draft previews by tab. Label optional, false hides drafts. Keeps open scene',
  save: 'new name, {ifRev} to update, {behavior:{base:...}} for logic (behaviors)',
  open: 'replace open scenes',
  import: 'replace=false',
  add: 'query nodes by type or @behavior for defaults and overrides (behaviors)',
  node: 'root P=0',
  instance: 'P=0 root, @asset live by default. {live:false} pins',
  override: 'local {p,r,s,visible}. null resets',
  remove: 'node subtree',
  clip: 'select existing or create with seconds, repeat=once',
  keys: 'linear',
  poses: 'smooth',
  autorig: 'all surfaces, robot rigid, others skin, chain count=5',
  follow: 'offset=0',
  attach: 'offset=0',
  grab: 'offset=0',
  sine: 'phase=0',
  walk: 'cycles=1',
  path: 'closed=false',
  skin: 'sharpness=4',
  copyrot: 'factor=1',
  retarget: 'scale=1',
  bake: 'tolerance=0.00001',
  play: 'speed=1',
  sheet: 'count=8 perspective',
  controller: 'start Play Mode, false stops. Query playback for mode and backend',
  light: 'yaw=0',
  view: 'fit=false',
  guides: 'grid=true axes=grid',
  camera: 'target=0 fov=42',
  frame: 'margin=1.28',
  ref: 'height=6 opacity=0.5',
  fitrefs: 'margin=1.1',
  shade: 'opacity=1, xray=0.32',
  undo: 'steps=1',
  redo: 'steps=1',
}
export const readDefaults = {
  start: 'topic=start',
  help: 'topic=start',
  get: 'summary, inline=false',
  stats: 'scene rest=false',
  materials: 'list',
  animation: 'all clips',
  rig: 'whole rig',
  pose: 'all controls, live or clip time=0',
  diagnostics: 'floor=0 threshold=0.025 samples=60',
  nodes: 'catalog, id=type or @behavior for defaults, inline for JS',
  scripts: 'active modules and trust, id=key, inline for review',
  status: 'projectTrusted, scene counts and latest job',
  tree: 'whole scene',
  terrain: 'summary',
  assets: 'all kinds offset=0 or since=rev',
  recipe: 'inline=false',
}

const skip = new Set(
  'a an the i my how do can to on of in by use with for from and or is it make create build want need'.split(
    ' ',
  ),
)
function words(text) {
  return new Set(
    (text.toLowerCase().match(/mm_[a-z]+|[a-z0-9]+/g) ?? [])
      .filter((w) => !skip.has(w))
      .map((w) => (w === 'vertices' ? 'vertex' : w.replace(/([^s])s$/, '$1'))),
  )
}

export function searchIndex(sections) {
  const entries = tasks
    .filter(([topic]) => sections.has(topic))
    .map(([topic, commands, description, tags]) => ({
      terms: words([topic, commands, description, tags].join(' ')),
      line: commands + ' — ' + description + ' (' + topic + ')',
    }))
  // Less common vocabulary can still be found in the actual reference.
  const guides = [...sections].map(([topic, text]) => [topic, words(text.split('Related ·')[0])])
  return (text) => {
    const terms = [...words(text)]
    const tool = terms.find((term) => term.startsWith('mm_') && sections.has(term))
    if (tool) return tool + ' — Tool examples (' + tool + ')'
    const score = (set) => terms.filter((word) => set.has(word)).length
    const hits = entries
      .map(({ terms, line }) => ({ line, score: score(terms) }))
      .filter((hit) => hit.score)
      .sort((a, b) => b.score - a.score)
    // A single generic word should not crowd out a closer multi-word match.
    if (hits.length)
      return hits
        .filter((hit) => hit.score >= hits[0].score * 0.6)
        .slice(0, 4)
        .map((hit) => hit.line)
        .join('\n')
    const topics = guides
      .filter(([, set]) => terms.length && terms.every((word) => set.has(word)))
      .slice(0, 4)
    return topics.length
      ? 'Topics: ' + topics.map(([topic]) => topic).join(', ')
      : 'No match. Try shorter English keywords or mm_help({"topic":"techniques"}).'
  }
}
