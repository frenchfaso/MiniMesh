// Maintainer-only generator. All runtime data is bundled with SlopStudio.
// Run from the repository root. Pass a directory of cached inputs for offline rebuilds.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { gzipSync } from 'node:zlib'

const sources = [
  [
    'mdqinc/SDL_GameControllerDB',
    'ad9777100860e892d4970b7061e0efddd08f9f8a',
    'gamecontrollerdb.txt',
    'LICENSE',
  ],
  [
    'libsdl-org/SDL',
    '75af700f6e3c28a3939ec16dce2d61d2031ca987',
    'src/joystick/SDL_gamepad_db.h',
    'LICENSE.txt',
  ],
  [
    'ensemblejs/gamepad-api-mappings',
    '528d8bbf67717232b5b622a8344e2276a7242258',
    'src/mapping.json',
    'LICENSE',
  ],
  [
    'Hocti/gamepad_standardizer',
    '573d621ba359d93ccd0d9e9045a0cb70c8243fa8',
    'src/db/local_override.txt',
    'LICENSE',
  ],
]
async function read(repo, revision, path) {
  if (process.argv[2]) return readFileSync(join(process.argv[2], repo, basename(path)), 'utf8')
  const response = await fetch(
    'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + path,
  )
  if (!response.ok) throw Error(path + ' ' + response.status)
  return response.text()
}
const input = []
let notice =
  'SlopStudio gamepad profiles\n\nAdapted and deduplicated from the following sources. The resulting data is modified.\n'
for (const [repo, revision, path, license] of sources) {
  input.push(await read(repo, revision, path))
  const text = await read(repo, revision, license)
  if (!text.includes('Copyright')) throw Error('Missing license for ' + repo)
  notice +=
    '\nhttps://github.com/' +
    repo +
    '/blob/' +
    revision +
    '/' +
    path +
    '\n\n' +
    text.replace(/[ \t]+$/gm, '').trimEnd() +
    '\n'
}

// Match core buttons and both sticks first. View is optional for lane changes.
const controls =
  'a b x y leftshoulder rightshoulder lefttrigger righttrigger start dpup dpdown dpleft dpright leftx lefty rightx righty'.split(
    ' ',
  )
const platforms = { Windows: 'w', 'Mac OS X': 'm', Linux: 'l', Android: 'a' }
const candidates = new Map()
let imported = 0,
  invalid = 0
function add(key, fields) {
  // SlopStudio tests axis buttons as digital inputs, so +aN and aN are equivalent.
  const values = controls.map((k) =>
    (fields[k] || '_').replace(/^\+a/, 'a').replace(/^(a\d+)~$/, (_, axis) => '-' + axis),
  )
  if (
    !fields.a ||
    !(
      (fields.leftx && fields.lefty) ||
      (fields.dpup && fields.dpdown && fields.dpleft && fields.dpright)
    )
  )
    return
  imported++
  const channels = values.filter((t) => t !== '_')
  const invalidPair = [13, 15].some((i) => (values[i] === '_') !== (values[i + 1] === '_'))
  const buttons =
    1 + Math.max(-1, ...values.filter((t) => t.startsWith('b')).map((t) => Number(t.slice(1))))
  const axes =
    1 + Math.max(-1, ...values.filter((t) => t.includes('a')).map((t) => Number(t.split('a')[1])))
  const hat = values.some((t) => t.startsWith('h'))
  if (
    invalidPair ||
    new Set(channels).size !== channels.length ||
    !values.every(
      (t, i) => t === '_' || (i >= 13 ? /^-?a\d+$/.test(t) : /^(b\d+|-?a\d+|h0\.[1248])$/.test(t)),
    )
  ) {
    invalid++
    return
  }
  // Resolve each possible browser axis count separately. A conventional hat is
  // the last axis. Windows HID can reserve axis 9. Linux can split X and Y.
  function record(count, tokens) {
    if (!candidates.has(key)) candidates.set(key, new Map())
    const shapes = candidates.get(key)
    if (!shapes.has(count)) shapes.set(count, new Map())
    const variants = shapes.get(count)
    const layout = tokens.join(' ')
    // Never discard a working profile over a missing or conflicting View button.
    const back =
      /^b\d+$/.test(fields.back) && +fields.back.slice(1) < buttons && !tokens.includes(fields.back)
        ? fields.back
        : '_'
    const prior = variants.get(layout)
    if (!prior) variants.set(layout, { min: buttons, back })
    else if (prior.back !== back) prior.back = '_'
  }
  record(axes + Number(hat), values)
  if (hat && key.startsWith('w') && axes <= 6) record(10, values)
  if (hat && key.startsWith('l')) {
    const split = {
      'h0.1': '-a' + (axes + 1),
      'h0.4': 'a' + (axes + 1),
      'h0.8': '-a' + axes,
      'h0.2': 'a' + axes,
    }
    record(
      axes + 2,
      values.map((t) => split[t] ?? t),
    )
  }
}
function pairs(line) {
  return Object.fromEntries(
    line
      .split(',')
      .filter((s) => s.includes(':'))
      .map((s) => s.trim().split(':')),
  )
}
function sdl(line, os) {
  const [guid] = line.split(',')
  // Name hashes, XInput aliases and opaque mobile IDs are not browser USB IDs.
  if (!/^(03|05|06|19)000000[0-9a-f]{4}0000[0-9a-f]{4}0000[0-9a-f]{8}$/.test(guid)) return
  const fields = pairs(line)
  os ??= platforms[fields.platform]
  if (!os || (fields.hint && !fields.hint.startsWith('!SDL_GAMECONTROLLER_USE_BUTTON_LABELS')))
    return
  const word = (i) => guid.slice(i + 2, i + 4) + guid.slice(i, i + 2)
  if (word(8) !== '0000') add(os + word(8) + word(16), fields)
}
for (const line of input[0].split('\n')) sdl(line)
let platform
for (const line of input[1].split('\n')) {
  if (line.startsWith('#if'))
    platform = [
      ['SDL_JOYSTICK_DINPUT', 'w'],
      ['SDL_PLATFORM_MACOS', 'm'],
      ['SDL_JOYSTICK_LINUX', 'l'],
      ['SDL_PLATFORM_ANDROID', 'a'],
    ].find(([symbol]) => line.includes(symbol))?.[1]
  if (line.startsWith('#endif')) platform = undefined
  if (platform && line.trim().startsWith('"')) sdl(line.trim().slice(1, -2), platform)
}

// The only non-standard browser record in this pinned ensemblejs snapshot.
const xbox = JSON.parse(input[2])['45e-28e-Xbox 360 Wired Controller-']
const fields = {}
for (const [
  i,
  name,
] of 'dpup dpdown dpleft dpright start back leftstick rightstick leftshoulder rightshoulder guide a b x y'
  .split(' ')
  .entries())
  fields[name] = 'b' + i
if (xbox.buttons.length !== 15 || xbox.axes.length !== 6 || xbox.buttons[11] !== 'face-bottom')
  throw Error('Review Xbox profile')
add('firefox045e028e', {
  ...fields,
  leftx: 'a0',
  lefty: 'a1',
  lefttrigger: 'a2',
  rightx: 'a3',
  righty: 'a4',
  righttrigger: 'a5',
})
for (const line of input[3].split('\n')) {
  if (!line.startsWith('name:')) continue
  const row = pairs(line)
  if (platforms[row.platform]) add('web' + platforms[row.platform] + row.vendor + row.product, row)
}

// Browser overrides dominate native guesses. Only store unique layouts reachable
// by at least one device. For each axis count choose the sole fitting layout up
// to the second button threshold. At that threshold the match becomes ambiguous.
const layouts = [],
  selectors = [],
  profiles = {}
const ids = new Set()
let ambiguous = 0,
  usable = 0
for (const key of [...candidates.keys()].sort()) {
  if (candidates.has('web' + key)) continue
  const rules = []
  for (const [count, variants] of candidates.get(key)) {
    const [[core, { min, back }], other] = [...variants].sort((a, b) => a[1].min - b[1].min)
    if (other && min === other[1].min) {
      ambiguous++
      rules.push([count, min, -1])
      continue
    }
    const tokens = core.split(' ')
    tokens.splice(8, 0, back)
    const layout = tokens.join(' ')
    let index = layouts.indexOf(layout)
    if (index < 0) index = layouts.push(layout) - 1
    const rule = [count, min, index]
    if (other) rule.push(other[1].min)
    rules.push(rule)
  }
  if (rules.some((rule) => rule[2] >= 0)) {
    ids.add(key.slice(-8))
    usable++
  }
  const value = JSON.stringify(rules)
  let index = selectors.indexOf(value)
  if (index < 0) index = selectors.push(value) - 1
  profiles[key] = index
}
if (usable < 1000 || !('webl2dc8310b' in profiles)) throw Error('Unexpected gamepad data')
// Group IDs with identical rules. Encode the 18 channels as one printable
// character each. The decoder expands only the layout picked for a new pad.
const dictionary = [...new Set(layouts.flatMap((s) => s.split(' ')))].sort()
if (dictionary.length > 86) throw Error('Gamepad channel dictionary overflow')
const encode = (s) =>
  s
    .split(' ')
    .map((t) => String.fromCharCode(40 + dictionary.indexOf(t)))
    .join('')
const keys = selectors.map(() => [])
for (const [id, index] of Object.entries(profiles)) keys[index].push(id)
const rows = selectors.map((value, i) => {
  const rules = JSON.parse(value).map(([count, min, index, ...limit]) => [
    count,
    min,
    index < 0 ? '' : encode(layouts[index]),
    ...limit,
  ])
  return JSON.stringify([keys[i].join(' '), ...rules])
})
const code =
  '// Generated by tools/gamepads.js. See docs/gamepad-licenses.txt.\n' +
  '// prettier-ignore\nexport const channels = ' +
  JSON.stringify(dictionary) +
  '\n// prettier-ignore\nexport const groups = [\n' +
  rows.join(',\n') +
  '\n]\n'
writeFileSync('src/viewport/pad-data.js', code)
writeFileSync('docs/gamepad-licenses.txt', notice)
console.log({
  imported,
  invalid,
  ambiguous,
  usable,
  devices: ids.size,
  layouts: layouts.length,
  selectors: selectors.length,
  bytes: code.length,
  gzip: gzipSync(code).length,
})
