import { check, identifier, record, triple } from '../animation/schema.js'
import {
  cameras,
  configure,
  configureParts,
  isComponent,
  isPreset,
  motors,
  presets,
} from './nodes.js'

const controllerParts = [...motors, ...cameras, 'input', 'animator']
const controller = (keys) => motors.some((key) => keys.includes(key))

export function checkSignal(event, action) {
  check(['enter', 'exit', 'jump', 'land'].includes(event), 'Expected enter, exit, jump or land')
  check(
    Array.isArray(action) &&
      action.length === 3 &&
      (action[0] === 'move'
        ? triple(action[2])
        : action[0] === 'show' && typeof action[2] === 'boolean'),
    'Expected [move,id,XYZ] or [show,id,boolean]',
  )
}

// A fork stores only explicit settings. Omitted values follow component defaults.
// Presets are plain dictionaries too. No scripts or scene objects enter the library.
export function defineBehavior(spec, parent = {}) {
  check(record(spec), 'Expected behavior definition. See help behaviors')
  const { base, on: actions, ...changes } = spec
  if (base !== undefined && !(typeof base === 'string' && base.startsWith('@'))) {
    check(isPreset(base), 'Expected a controller preset or @behavior as base')
    parent = presets[base][1]
  }
  const { on: inherited = [], ...parts } = parent
  const on = actions === undefined ? inherited : actions
  for (const [type, patch] of Object.entries(changes)) {
    check(type !== 'terrain', 'Use a scene for terrain')
    if (patch === null && Object.hasOwn(parts, type)) delete parts[type]
    else {
      check(isComponent(type) && record(patch), 'Expected component settings for ' + type)
      parts[type] = { ...parts[type], ...patch }
    }
  }
  check(Object.keys(parts).length, 'Expected at least one behavior component')
  configureParts(parts)
  for (const group of [motors, cameras])
    check(
      group.filter((k) => Object.hasOwn(parts, k)).length <= 1,
      'Choose one of ' + group.join(', '),
    )
  check(Array.isArray(on) && on.length <= 32, 'Expected up to 32 signal rows')
  for (const row of on) {
    check(Array.isArray(row) && row.length === 2, 'Expected [event,action]')
    const [event, action] = row
    checkSignal(event, action)
    check(['$self', '$target'].includes(action[1]), 'Use $self or $target in a behavior')
    check(
      ['enter', 'exit'].includes(event) ? parts.trigger : parts.motor,
      'Signal needs matching trigger or motor',
    )
  }
  return { ...parts, ...(on.length && { on }) }
}

export function behaviorInfo(id, { data, rev }) {
  const { on, ...parts } = data
  const needsTarget = on?.some(([, action]) => action[1] === '$target')
  return {
    rev,
    use: ['add', 'id', id, ...(needsTarget ? [{ target: 'nodeId' }] : [])],
    defaults: configureParts(parts),
    ...(on && { on }),
    extend: ['save', 'Custom', { behavior: { base: id } }],
  }
}

// Only the asset resolver creates this temporary value. Recipes flatten it
// into add/on rows, or keep @name on a live project save.
export class Behavior {
  constructor(name, definition, link) {
    this.name = '@' + name
    this.definition = definition
    this.link = link
  }
}

function detach(node, binding, erase) {
  node.behaviors.splice(node.behaviors.indexOf(binding), 1)
  if (erase) {
    for (const type of binding.keys) delete node.components[type]
    node.signals = node.signals.filter((s) => !binding.signals.includes(s))
  }
}

export function removeBehavior(node, name) {
  const found = node.behaviors?.find((b) => b.name === name)
  check(found, 'No linked behavior ' + name)
  detach(node, found, true)
}

// Editing a raw component makes that assembly local. Preserve its other
// components and signal rows, including their order relative to local actions.
export function localize(node, type) {
  for (const b of [...(node.behaviors ?? [])]) if (b.keys.includes(type)) detach(node, b, false)
}

export function addComponent(node, type, options = {}, nodes) {
  let parts, binding
  const signals = []
  if (type instanceof Behavior) {
    check(record(options), 'Expected behavior options')
    const { on = [], ...spec } = type.definition
    const { target, ...patch } = options
    const needsTarget = on.some(([, action]) => action[1] === '$target')
    check(
      needsTarget ? identifier(target) && nodes.has(target) : target === undefined,
      needsTarget ? 'Set target to an existing local node' : 'Unexpected target',
    )
    parts = configureParts(spec, patch)
    for (const [event, [action, to, value]] of on)
      signals.push([event, [action, to === '$self' ? node.id : target, value]])
    if (type.link)
      binding = { name: type.name, link: type.link, options, keys: Object.keys(parts), signals }
  } else parts = configure(type, options)

  const keys = Object.keys(parts)
  const replace =
    isPreset(type) || (type instanceof Behavior && controller(keys) && keys.includes('input'))
  const previous = node.behaviors?.find((b) => b.name === type.name)
  if (previous)
    for (const key of Object.keys(node.components))
      check(
        previous.keys.includes(key) ||
          !(keys.includes(key) || (replace && controllerParts.includes(key))),
        'Behavior update conflicts with local ' + key,
      )
  let insert = node.signals.length
  for (const b of [...(node.behaviors ?? [])]) {
    if (b === previous || (replace && controller(b.keys))) {
      if (b.signals.length) insert = node.signals.indexOf(b.signals[0])
      detach(node, b, true)
    } else if (b.keys.some((k) => keys.includes(k) || (replace && controllerParts.includes(k))))
      check(
        !(type instanceof Behavior) && !replace,
        'Overlapping behavior. Remove ' + b.name + ' first',
      )
  }
  for (const key of keys) localize(node, key)
  if (replace) for (const key of controllerParts) delete node.components[key]
  Object.assign(node.components, parts)
  node.signals.splice(insert, 0, ...signals)
  if (binding) (node.behaviors ??= []).push(binding)
}
