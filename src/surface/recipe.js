// Named defaults are applied at evaluation time, so changing type keeps only
// the agent's explicit overrides. Color maps default to a neutral multiplier.
const presets = {
  paint: ['#ececec', 0.3],
  steel: ['#b8bdc2', 0.34, 1],
  aluminum: ['#e8ebee', 0.29, 1],
  chrome: ['#d4d7da', 0.08, 1],
  copper: ['#f4af89', 0.32, 1],
  gold: ['#ffd782', 0.24, 1],
  plastic: ['#e4e4e4', 0.4],
  rubber: ['#27272b', 0.76],
  wood: ['#a77348', 0.6],
  concrete: ['#96948f', 0.85],
  leather: ['#734733', 0.54],
  fabric: ['#b5b3ac', 0.88],
  dirt: ['#574234', 0.95],
  dust: ['#c2b9a7', 0.96],
  rust: ['#984524', 0.88],
}
export const isPreset = (name) => typeof name === 'string' && Object.hasOwn(presets, name)
export function resolveMaterial(spec = {}) {
  const { type, orm, ...props } = spec
  const [tint, roughness, metalness = 0] = (isPreset(type) ? presets[type] : null) ?? [
    '#ffffff',
    0.5,
  ]
  return {
    color: props.map ? '#ffffff' : tint,
    roughness: orm || props.roughnessMap ? 1 : roughness,
    metalness: orm || props.metalnessMap ? 1 : metalness,
    ...(orm && { aoMap: orm, roughnessMap: orm, metalnessMap: orm }),
    ...props,
  }
}
const unit = (x) => Number.isFinite(x) && x >= 0 && x <= 1
const vector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite)
const bitmap = (x) => typeof x === 'string' && !!x.trim()
const positive = (x) => Number.isFinite(x) && x > 0
const box = (x) =>
  Array.isArray(x) &&
  x.length === 2 &&
  x.every((a) => vector(a, 3)) &&
  x[1].every((v, i) => v > x[0][i])
const masks = {
  channels: (v) =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((k) => ['color', 'normal', 'roughness', 'metalness', 'ao', 'emissive'].includes(k)),
  feather: positive,
  edge: unit,
  cavity: unit,
  up: unit,
  noise: unit,
  opacity: unit,
  mask: bitmap,
  box,
  height: (v) => vector(v, 2) && v[1] > v[0],
}
const projection = {
  at: (v) => vector(v, 3),
  size: positive,
  opacity: unit,
  pbr: (v) => typeof v === 'boolean',
  flip: (v) => typeof v === 'boolean',
  crop: (v) =>
    vector(v, 4) && v.every(Number.isInteger) && v[0] >= 0 && v[1] >= 0 && v[2] > 0 && v[3] > 0,
}
export const axes = {
  front: [1, 2, 3],
  back: [-1, 2, -3],
  left: [3, 2, -1],
  right: [-3, 2, 1],
  top: [1, -3, 2],
  bottom: [1, 3, -2],
}
function validate(value, checks) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected options')
  for (const [k, v] of Object.entries(value))
    if (!Object.hasOwn(checks, k) || !checks[k](v)) throw Error('Invalid surface option ' + k)
}
export function addEffect(palette, selected, [op, , name, value, options]) {
  let effect
  if (name === null) {
    if (value !== undefined || options !== undefined) throw Error('Use null alone to clear')
  } else if (op === 'layer') {
    if (!palette.has(name) && !isPreset(name)) throw Error('Unknown material ' + name)
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw Error('Expected layer options')
    const { uv, ...mask } = value
    validate(mask, masks)
    if (mask.feather && !mask.box && !mask.height) throw Error('feather needs box or height')
    effect = { layer: name, mask, ...(uv && { uv }) }
  } else {
    const views = typeof name === 'string' ? [{ view: name, image: value, ...options }] : name
    if (!Array.isArray(views) || !views.length || views.length > 6)
      throw Error('Expected 1–6 projections')
    if (typeof name === 'string') validate(options ?? {}, projection)
    else if (value !== undefined) throw Error('Expected a list of views alone')
    for (const entry of views)
      validate(entry, {
        ...projection,
        view: (x) => typeof x === 'string' && Object.hasOwn(axes, x),
        image: bitmap,
      })
    if (views.some((x) => !x.view || !x.image)) throw Error('Expected view and image')
    effect = { project: views }
  }
  for (const o of selected) {
    const stack = o.effects ?? []
    o.effects = effect ? [...stack, effect] : stack.filter((x) => !(op in x))
    if (!o.effects.length) delete o.effects
  }
}
export function shortEffects(effects) {
  const short = (s) => (s.startsWith('data:') ? 'embedded' : s)
  const result = effects.map((e) => {
    if (e.project) return { project: e.project.map((p) => ({ ...p, image: short(p.image) })) }
    return e.mask.mask ? { ...e, mask: { ...e.mask, mask: short(e.mask.mask) } } : e
  })
  return structuredClone(result)
}
