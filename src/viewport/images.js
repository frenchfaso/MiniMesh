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
    const message = failure
    failure = null
    throw Error(message)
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
function add(list) {
  pending = pending
    .then(async () => {
      failure = null
      if (list.reduce((sum, f) => sum + f.size, 0) > 24 * 1024 * 1024)
        throw Error('Import up to 24 MiB at a time')
      const staged = new Map()
      for (const f of list) {
        const stem =
          f.name
            .replace(/\.[^.]*$/, '')
            .replace(/[^A-Za-z0-9_-]/g, '_')
            .slice(0, 54) || 'image'
        let id = stem
        for (let n = 2; files.has(id) || staged.has(id); n++) id = stem + '_' + n
        staged.set(id, await entry(id, await read(f)))
      }
      for (const [id, value] of staged) files.set(id, value)
    })
    .catch((e) => {
      failure = e.message
    })
}
export function setupImport() {
  const picker = document.querySelector('#images')
  picker.onchange = () => {
    add([...picker.files])
    picker.value = ''
  }
  window.addEventListener('dragover', (e) => e.preventDefault())
  window.addEventListener('drop', (e) => {
    e.preventDefault()
    add([...e.dataTransfer.files])
  })
}
