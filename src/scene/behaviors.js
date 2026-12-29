import { project } from '../assets/projects.js'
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

function script(js, params) {
  if (js == null && params === undefined) return {}
  check(
    typeof js === 'string' && js.trim() && js.length <= 65536,
    'Expected a JavaScript module up to 65536 characters',
  )
  check(
    params === undefined || (record(params) && JSON.stringify(params).length <= 16384),
    'Expected params object up to 16384 characters',
  )
  return { js, params: params ?? {} }
}

// A fork stores only explicit settings. Omitted values follow component defaults.
// Presets are plain dictionaries too. The library stores source as data only.
export function defineBehavior(spec, parent = {}) {
  check(record(spec), 'Expected behavior definition. See help behaviors')
  const { base, on: actions, js, params, ...changes } = spec
  if (base !== undefined && !(typeof base === 'string' && base.startsWith('@'))) {
    check(isPreset(base), 'Expected a controller preset or @behavior as base')
    parent = presets[base][1]
  }
  const { on: inherited = [], js: source, params: defaults, ...parts } = parent
  check(params === undefined || (js !== null && record(params)), 'Expected params for a JS module')
  const code =
    js === null
      ? {}
      : script(js ?? source, params === undefined ? defaults : { ...defaults, ...params })
  const on = actions === undefined ? inherited : actions
  for (const [type, patch] of Object.entries(changes)) {
    check(type !== 'terrain', 'Use a scene for terrain')
    if (patch === null && Object.hasOwn(parts, type)) delete parts[type]
    else {
      check(isComponent(type) && record(patch), 'Expected component settings for ' + type)
      parts[type] = { ...parts[type], ...patch }
    }
  }
  check(code.js || Object.keys(parts).length, 'Expected components or js. See help behaviors')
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
  return { ...parts, ...code, ...(on.length && { on }) }
}

export function behaviorInfo(id, { data, rev }, inline) {
  const { on, js, params, ...parts } = data
  const needsTarget = on?.some(([, action]) => action[1] === '$target')
  return {
    rev,
    use: ['add', 'id', id, ...(needsTarget ? [{ target: 'nodeId' }] : [])],
    defaults: configureParts(parts),
    ...(js && { params, js: inline ? js : true }),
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
  for (const b of [...(node.behaviors ?? [])])
    if (b.keys.includes(type)) {
      if (b.js) {
        // Keep the module when the user makes one of its native components local.
        b.keys = []
        b.signals = []
        b.link = undefined
        b.options = { params: b.params }
      } else detach(node, b, false)
    }
}

export function addComponent(node, type, options = {}, nodes) {
  if (type === 'script') {
    check(
      record(options) &&
        typeof options.name === 'string' &&
        /^@.{1,64}$/.test(options.name) &&
        options.js,
      'Expected embedded script with @name and js',
    )
    type = new Behavior(options.name.slice(1), script(options.js, options.params))
    options = {}
  }
  let parts, binding
  const signals = []
  if (type instanceof Behavior) {
    check(record(options), 'Expected behavior options')
    const { on = [], js, params: defaults, ...spec } = type.definition
    const { target, params: custom, ...patch } = options
    check(custom === undefined || (js && record(custom)), 'Expected script params')
    const params = { ...defaults, ...custom }
    for (const k of Object.keys(patch))
      if (js && Object.hasOwn(defaults, k)) {
        params[k] = patch[k]
        delete patch[k]
      }
    if (js) script(js, params)
    const needsTarget = on.some(([, action]) => action[1] === '$target')
    check(
      needsTarget ? identifier(target) && nodes.has(target) : target === undefined,
      needsTarget ? 'Set target to an existing local node' : 'Unexpected target',
    )
    parts = configureParts(spec, patch)
    for (const [event, [action, to, value]] of on)
      signals.push([event, [action, to === '$self' ? node.id : target, value]])
    if (type.link || js)
      binding = {
        name: type.name,
        link: type.link,
        options,
        keys: Object.keys(parts),
        signals,
        ...(js && { js, params, scope: project }),
      }
  } else parts = configure(type, options)

  const keys = Object.keys(parts)
  if (node.id === '$scene') check(binding?.js && !keys.length, 'Use a JS-only behavior on $scene')
  const replace =
    isPreset(type) || (type instanceof Behavior && controller(keys) && keys.includes('input'))
  const previousIndex = node.behaviors?.findIndex((b) => b.name === type.name) ?? -1
  const previous = node.behaviors?.[previousIndex]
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
  if (binding)
    (node.behaviors ??= []).splice(
      previousIndex < 0 ? node.behaviors.length : previousIndex,
      0,
      binding,
    )
}
