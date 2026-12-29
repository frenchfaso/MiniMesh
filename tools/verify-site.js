import { readFileSync, readdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { gameFiles } from '../src/assets/game.js'

// GitHub Pages serves the app below a project path. Absolute asset paths
// would resolve against the account site and break the first page load.
const root = new URL('../dist/', import.meta.url)
const read = (file) => readFileSync(new URL(file, root), 'utf8')
const page = read('index.html')
for (const [, path] of page.matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (path.startsWith('data:')) continue
  assert.ok(path.startsWith('./') && !path.includes('..'), 'Expected a relative asset: ' + path)
  assert.ok(read(path).length, 'Empty asset: ' + path)
}
for (const file of [
  ...gameFiles.filter((file) => file.endsWith('.txt')),
  'FAST-PNG-LICENSE.txt',
  'IOBUFFER-LICENSE.txt',
  'XATLAS-LICENSE.txt',
  'XATLAS-NOTICE.txt',
  'BVH-LICENSE.txt',
  'MESHOPTIMIZER-LICENSE.txt',
  'minimesh.md',
])
  assert.ok(read(file).length)
assert.equal(
  read('minimesh.md'),
  readFileSync(new URL('../docs/minimesh.md', import.meta.url), 'utf8'),
)
const player = await import(new URL('minimesh-player.js', root))
for (const api of ['play', 'launchGame']) assert.equal(typeof player[api], 'function', api)
for (const file of gameFiles.filter((name) => name.endsWith('.js'))) {
  const code = read(file)
  assert.ok(code.length, 'Empty runtime bundle')
  assert.doesNotMatch(code, /mm_query|mm_exec|indexedDB|mm:command|mm:ready/)
}
const scripts = readdirSync(new URL('assets/', root)).filter((name) => name.endsWith('.js'))
assert.ok(
  scripts.filter((name) => name.startsWith('worker-')).length >= 2,
  'Expected separate geometry and texture workers',
)
assert.ok(!scripts.some((name) => name.startsWith('simplify-')), 'Duplicate meshoptimizer bundle')
assert.ok(
  readdirSync(new URL('assets/', root)).some((name) => /^xatlas-.*\.wasm$/.test(name)),
  'Missing xatlas WASM',
)
const catalog = scripts.find((name) => name.startsWith('pad-profiles-'))
assert.ok(
  catalog && read('assets/' + catalog).includes('webl2dc8310b'),
  'Expected lazy gamepad catalog',
)
const code = scripts.map((name) => read('assets/' + name)).join('\n')
for (const tool of ['mm_help', 'mm_query', 'mm_exec', 'mm_view', 'mm_export'])
  assert.ok(code.includes(tool))
assert.doesNotMatch(code, /mm:command|mm:ready|\.minimesh\.sock/)
console.log(
  'Verified standalone runtime, relative assets, WebMCP tools, agent guide and license files.',
)
