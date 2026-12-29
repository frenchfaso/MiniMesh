#!/usr/bin/env node
import { createHelp } from './src/api/commands.js'
import { connect } from 'node:net'
import { readFileSync, statSync } from 'node:fs'
import { texturePaths } from './src/model/materials.js'
import { fileURLToPath } from 'node:url'
const args = process.argv.slice(2)
let tab
if (args[0] === '--tab') {
  args.shift()
  tab = args.shift()
}
if (['help', '--help', '-h'].includes(args[0])) {
  const guide = createHelp(readFileSync(new URL('docs/slopstudio.md', import.meta.url), 'utf8'))
  try {
    const option = args[1]
    const names = args.slice(2).join(' ')
    if (option === '--id') console.log(guide.read('commands', names))
    else if (option === '--commands' || option === '--search')
      console.log(guide.discover({ [option.slice(2)]: names }))
    else console.log(guide.read(option ?? 'fallback'))
    if (!args[1]) console.log('\n./mm help TOPIC — ' + guide.topics.join(', '))
    process.exit(0)
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
const text = args.length ? args.join(' ') : readFileSync(0, 'utf8').trim()
let msg
try {
  msg = /^[a-z]+$/.test(text) ? text : JSON.parse(text)
} catch {
  console.error('Expected JSON tuple or batch')
  process.exit(1)
}
if (msg === 'glb' && process.stdout.isTTY) {
  console.error('Redirect binary output: ./mm glb > model.glb')
  process.exit(1)
}
// Only package explicitly referenced raster files, once per batch. Never expose a filesystem endpoint.
const assets = []
try {
  let total = 0
  const commands = Array.isArray(msg?.[0]) ? msg : [msg]
  function pack(name) {
    if (/^(data:|https?:|@|\$)/i.test(name) || assets.some((a) => a.name === name)) return name
    const info = statSync(name)
    total += info.size
    if (!info.isFile() || total > 24 * 1024 * 1024)
      throw Error('Use regular bitmap files up to 24 MiB combined')
    const bytes = readFileSync(name)
    const head = bytes.subarray(0, 12).toString('hex')
    const mime = head.startsWith('89504e470d0a1a0a')
      ? 'png'
      : head.startsWith('ffd8ff')
        ? 'jpeg'
        : head.startsWith('424d')
          ? 'bmp'
          : /^52494646.{8}57454250$/.test(head)
            ? 'webp'
            : bytes.subarray(0, 10).toString() === '#?RADIANCE'
              ? 'hdr'
              : null
    if (!mime) throw Error('Expected PNG, JPEG, WebP or BMP: ' + name)
    assets.push({
      name,
      data:
        (mime === 'hdr' ? 'data:application/octet-stream' : 'data:image/' + mime) +
        ';base64,' +
        bytes.toString('base64'),
    })
    return name
  }
  for (const c of commands) {
    if (c?.[0] === 'light' && /\.hdr$/i.test(c[1])) pack(c[1])
    else if (['image', 'ref'].includes(c?.[0]) && typeof c[2] === 'string') pack(c[2])
    else if (Array.isArray(c)) texturePaths(c, pack)
  }
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
const s = connect(fileURLToPath(new URL('.slopstudio.sock', import.meta.url)))
s.setEncoding('utf8')
s.on('error', (e) => {
  console.error(
    e.code,
    ['EPERM', 'EACCES'].includes(e.code)
      ? 'Allow ./mm to connect to the local SlopStudio socket'
      : 'Start npm run dev first',
  )
  process.exitCode = 1
})
s.on('connect', () => s.write(JSON.stringify({ tab, msg, assets }) + '\n'))
let out = ''
s.on('data', (d) => (out += d))
s.on('end', () => {
  if (!out) {
    console.error('Disconnected')
    process.exitCode = 1
    return
  }
  const result = JSON.parse(out)
  if (result.error) {
    console.error(result.error)
    process.exitCode = 1
  } else if (result.glb) process.stdout.write(Buffer.from(result.glb, 'base64'))
  else console.log(out)
})
