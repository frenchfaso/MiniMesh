import { readPolicy } from '../runtime/standard.js'
import { terrainOptions, range, collider } from '../terrain/schema.js'
import { slots } from '../animation/controller.js'
import { check, identifier, record, finite } from '../animation/schema.js'
import { stations } from '../animation/gym.js'

// [default, minimum, maximum]. The same table powers validation, runtime and WebMCP.
const base = {
  input: ['Normalized gamepad and keyboard. Deadzone is radial.', { deadzone: [0.16, 0, 0.9] }],
  motor: [
    'Character turn response /s, jump in heights/s and gravity in heights/s². Step and mantle are rise limits in body heights. Vault crosses narrow obstacles up to its rise limit. Roll sets the minimum drop for a running landing roll. Zero disables each assist.',
    {
      slope: [45, 1, 89],
      turn: [16, 0.1, 100],
      jump: [3.15, 0.1, 15],
      gravity: [7.5, 0.1, 50],
      step: [0.24, 0, 0.35],
      mantle: [0.6, 0, 0.85],
      vault: [0.7, 0, 0.9],
      roll: [1.1, 0, 10],
    },
  ],
  animator: [
    'Match clips by name. Optional speed in units/s defaults to Walk stride or 0.9 × height. Set a slot to null to disable it.',
    {},
  ],
  orbit: [
    'Follow pivot. Distance in body heights, vertical FOV in degrees, sensitivity multiplier.',
    { distance: [3.55, 0.5, 50], fov: [49, 10, 120], sensitivity: [1, 0.1, 10] },
  ],
  eyes: [
    'First person. Height from feet as fraction of body, FOV in degrees, sensitivity multiplier.',
    { height: [0.9, 0, 2], fov: [75, 10, 120], sensitivity: [1, 0.1, 10] },
  ],
  flight: [
    'Free flight speed in units/s, boost multiplier, velocity response /s.',
    { speed: [8, 0.01, 1000], boost: [3, 1, 20], response: [7, 0.1, 100] },
  ],
  drive: [
    'Arcade car. Forward/reverse limits in units/s, acceleration, brake and coast in units/s², steering in rad/s.',
    {
      speed: [16, 0.01, 1000],
      reverse: [6, 0.01, 500],
      accel: [8, 0.01, 500],
      brake: [18, 0.01, 500],
      coast: [3, 0, 500],
      steer: [2.2, 0.1, 10],
    },
  ],
  trigger: [
    'Sphere centered on this node. Emits enter/exit when the player center crosses radius in scene units.',
    { radius: [1, 0.001, 1e5] },
  ],
  terrain: [
    'Local XZ in meters. Optional heightmap (black to white = 0 to relief, default 32 m), splatmap (RGB → layers 2–4), surface rows [material,meters,rule?]. See terrain_maps.',
    range,
  ],
  snap: ['Place node on ground, adding local Y as height offset.', {}],
  collider: ['Static box with full XYZ dimensions and optional local center offset.', {}],
  gym: ['Height-scaled course. Station selects the spawn lane.', {}],
}
export const presets = {
  thirdPerson: [
    'Camera-relative character. Left moves, right orbits, full tilt runs, east jumps, left trigger strafes.',
    { input: {}, motor: {}, animator: {}, orbit: {} },
  ],
  firstPerson: [
    'Eye camera. Left strafes and walks, right looks, full tilt runs, east jumps. Body hidden in play.',
    { input: {}, motor: {}, animator: {}, eyes: {} },
  ],
  fly: [
    'Free flight. Left moves relative to view, right looks, shoulders descend/ascend (Q/E), south boosts (Shift). No collisions.',
    { input: {}, flight: {}, orbit: {} },
  ],
  car: [
    'Chase camera. Left steers, right orbits, RT drives, LT brakes then reverses (WASD). South brakes (Space).',
    { input: {}, drive: {}, orbit: {} },
  ],
}
export const motors = ['motor', 'flight', 'drive']
export const cameras = ['orbit', 'eyes']
export const isComponent = (name) => typeof name === 'string' && Object.hasOwn(base, name)
export const isPreset = (name) => typeof name === 'string' && Object.hasOwn(presets, name)
function defaults(type) {
  check(isComponent(type), 'Unknown component. Query nodes')
  if (type === 'gym') return { station: 'start' }
  return Object.fromEntries(Object.entries(base[type][1]).map(([k, [v]]) => [k, v]))
}
export function configure(type, options = {}) {
  check(record(options), 'Expected component options')
  if (isPreset(type)) return configureParts(presets[type][1], options)
  const params = defaults(type)
  if (type === 'terrain') return terrainOptions(options, params)
  if (type === 'collider') return collider(options)
  for (const [k, v] of Object.entries(options)) {
    const range = Object.hasOwn(base[type][1], k) && base[type][1][k]
    const valid =
      type === 'animator'
        ? k === 'speed'
          ? finite(v) && v > 0
          : slots.includes(k) && (v === null || identifier(v))
        : type === 'gym'
          ? k === 'station' && typeof v === 'string' && Object.hasOwn(stations, v)
          : range && finite(v) && v >= range[1] && v <= range[2]
    check(valid, 'Invalid ' + type + ' option ' + k + '. Query nodes with id ' + type)
    params[k] = v
  }
  return { [type]: params }
}
// Presets and library behaviors use identical components and validation.
// A short field such as speed is valid only when it has a single owner.
export function configureParts(parts, options = {}) {
  check(record(options), 'Expected behavior options')
  const result = {}
  for (const [type, spec] of Object.entries(parts)) {
    check(Object.hasOwn(base, type) && record(spec), 'Unknown or invalid component ' + type)
    const patch = options[type]
    check(patch === undefined || record(patch), 'Expected options for ' + type)
    result[type] = { ...spec, ...patch }
  }
  for (const [key, value] of Object.entries(options)) {
    if (Object.hasOwn(result, key)) continue
    const owners = Object.keys(result).filter(
      (type) =>
        Object.hasOwn(base[type][1], key) ||
        (type === 'animator' && (key === 'speed' || slots.includes(key))) ||
        (type === 'gym' && key === 'station') ||
        (type === 'collider' && ['box', 'offset'].includes(key)),
    )
    check(
      owners.length === 1,
      'Unknown or ambiguous option ' +
        key +
        '. Use nested options for ' +
        Object.keys(parts).join(', '),
    )
    const type = owners[0]
    check(!Object.hasOwn(options[type] ?? {}, key), 'Duplicate option ' + key)
    result[type][key] = value
  }
  for (const [type, spec] of Object.entries(result)) result[type] = configure(type, spec)[type]
  return result
}

// The runtime chooses the motor and lens from the expanded components alone.
export function controllerType(motor, camera) {
  const pair = Object.entries(presets).find(
    ([, [, parts]]) => Object.hasOwn(parts, motor) && Object.hasOwn(parts, camera),
  )
  check(pair, 'Incompatible motor and camera')
  return { name: pair[0], parts: Object.keys(pair[1][1]) }
}

export function isLevel(model) {
  return !!(model.nodes?.size || model.modules?.behaviors?.length)
}

export function catalog(id, inline) {
  if (id === undefined)
    return {
      base: Object.keys(base),
      controllers: Object.keys(presets),
      help: 'Query nodes by type or @behavior. List saved behaviors via assets kind behavior. See help behaviors or scripts. Use inline:true for JS.',
    }
  if (isPreset(id))
    return {
      use: ['add', 'player', id],
      description: presets[id][0],
      ...(inline && { js: readPolicy(id) }),
      defaults: configure(id),
      extend: ['save', 'Custom', { behavior: { base: id } }],
    }
  if (id === 'collider')
    return {
      use: ['add', 'id', 'collider', { box: [1, 1, 1] }],
      description: base.collider[0],
      defaults: { offset: [0, 0, 0] },
    }
  const params = defaults(id)
  return {
    use: ['add', 'id', id],
    description: base[id][0],
    defaults: params,
    ...(id === 'gym'
      ? { stations: Object.keys(stations) }
      : id === 'animator'
        ? { slots: [...slots] }
        : {
            ranges: Object.fromEntries(
              Object.entries(base[id][1]).map(([k, [, min, max]]) => [k, [min, max]]),
            ),
          }),
  }
}
