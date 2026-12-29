import { decode } from './references.js'
const files = new Map()
let pending = Promise.resolve()
let failure
export function imagePath(path) {
  if (typeof path !== 'string' || !path.startsWith('$')) return path
  const entry = files.get(path.slice(1))
  if (!entry) throw Error('Unknown image ' + path + '. Query images')
  return entry.src
}
export function localURL(path) {
  const url = new URL(path, location.href)
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol))
    throw Error('Use a same-origin URL')
  return url.href
}
async function entry(id, src) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(id))
    throw Error('Image ID must use letters, digits, _ or -')
  if (typeof src !== 'string' || !src.trim()) throw Error('Expected bitmap path or null')
  if (/^data:application\/octet-stream;base64,/.test(src) || /\.hdr$/i.test(src)) {
    if (!src.startsWith('data:')) localURL(src)
    return { src, info: { id: '$' + id, hdr: true } }
  }
  const img = await decode(src)
  return { src, info: { id: '$' + id, width: img.naturalWidth, height: img.naturalHeight } }
}
export async function registerImage(id, src) {
  await pending
  if (src === null) {
    files.delete(id)
    return 'ok'
  }
  const value = await entry(id, src)
  files.set(id, value)
  return value.info
}
export async function inventory() {
  await pending
  if (failure) {
    throw Error(failure)
  }
  return Array.from(files.values(), (v) => v.info)
}
function read(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Failed to read bitmap'))
    reader.onload = () =>
      resolve(
        file.name.toLowerCase().endsWith('.hdr')
          ? 'data:application/octet-stream;base64,' + reader.result.split(',')[1]
          : reader.result,
      )
    reader.readAsDataURL(file)
  })
}
let inbox = []
export async function selection() {
  await pending
  if (failure) throw Error(failure)
  return inbox
}
// File access is explicitly staged by the harness. Staging never edits a
// model or persists a library entry. Temporary image IDs stay tab-local.
function add(list) {
  inbox = []
  pending = pending
    .then(async () => {
      failure = null
      if (list.reduce((sum, f) => sum + f.size, 0) > 96 * 1024 * 1024)
        throw Error('Import up to 96 MiB at a time')
      const staged = new Map()
      const batch = []
      for (const f of list) {
        if (!/\.(png|jpe?g|bmp|webp|hdr)$/i.test(f.name)) {
          batch.push({ file: f })
          continue
        }
        const stem =
          f.name
            .replace(/\.[^.]*$/, '')
            .replace(/[^A-Za-z0-9_-]/g, '_')
            .slice(0, 54) || 'image'
        let id = stem
        for (let n = 2; files.has(id) || staged.has(id); n++) id = stem + '_' + n
        const value = await entry(id, await read(f))
        staged.set(id, value)
        batch.push({ file: f, ...value })
      }
      for (const [id, value] of staged) files.set(id, value)
      inbox = batch
    })
    .catch((e) => {
      failure = e.message
    })
}
export function armTransfer() {
  pending = pending.then(() => {
    inbox = []
    failure = null
  })
  const logo = document.querySelector('#logo')
  logo.dataset.transfer = ''
  logo.title = 'Choose files for the agent'
  logo.onclick = () => {
    logo.onclick = null
    delete logo.dataset.transfer
    logo.removeAttribute('title')
    document.querySelector('#images').click()
  }
  return 'Click the SlopStudio logo once with the harness file chooser, then run import or query images.'
}
export function setupImport() {
  const picker = document.querySelector('#images')
  picker.onchange = () => {
    add([...picker.files])
    picker.value = ''
  }
  // Prevent the browser from navigating away if files are dropped by mistake.
  for (const event of ['dragover', 'drop'])
    window.addEventListener(event, (e) => e.preventDefault())
}
