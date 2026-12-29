import { isLevel } from '../scene/nodes.js'
import { slots } from './resolve.js'
import { check } from '../animation/schema.js'
import { checkBatch, isDisplay } from '../api/commands.js'
import { texturePaths } from '../model/materials.js'
import { cellPath } from '../surface/sheets.js'
import { editProject } from '../scene/project.js'

const limit = 192 * 1024 * 1024
// A .minimesh file is a gzip-compressed, versioned JSON project. Source
// models and texture bytes are embedded so library IDs never need a server.
export async function pack(commands) {
  const paths = new Map()
  for (const row of commands)
    texturePaths(row, (path) => {
      if (!path.startsWith('data:') && !cellPath(path) && !paths.has(path)) paths.set(path, null)
      return path
    })
  for (const path of paths.keys()) {
    const url = new URL(path, location.href)
    check(
      url.origin === location.origin && /^https?:$/.test(url.protocol),
      'Expected a local bitmap',
    )
    const response = await fetch(url, { redirect: 'error' })
    check(response.ok, 'Missing project bitmap')
    const file = await response.blob()
    check(/^image\/(png|jpeg|webp|bmp)$/i.test(file.type), 'Expected a project bitmap')
    paths.set(
      path,
      await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => resolve(reader.result)
        reader.readAsDataURL(file)
      }),
    )
  }
  for (const row of commands) texturePaths(row, (path) => paths.get(path) ?? path)
  const json = JSON.stringify({ minimesh: 1, commands })
  const raw = new Blob([json])
  check(raw.size <= limit, 'Project exceeds 192 MiB unpacked')
  const result = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob()
  check(result.size <= 96 * 1024 * 1024, 'Project exceeds 96 MiB compressed')
  return result
}
export async function unpack(file) {
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      check(size <= limit, 'Project exceeds 192 MiB unpacked')
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  const manifest = JSON.parse(await new Blob(chunks).text())
  check(manifest?.minimesh === 1, 'Unsupported MiniMesh version')
  return manifest.commands
}
export function importedRecipe(commands, name) {
  checkBatch(commands)
  // Imported files contain definitions only. Never dispatch an untrusted
  // library, history, file-transfer or view operation from a saved project.
  const rows = commands.slice(commands[0][0] === 'clear' ? 1 : 0)
  if (rows.at(-1)?.[0] === 'frame') rows.pop()
  check(rows.length, 'Empty recipe')
  for (const row of rows) {
    check(
      !isDisplay(row) &&
        !['clear', 'useProject', 'save', 'open', 'import', 'undo', 'redo', 'frame'].includes(
          row[0],
        ),
      'Only model and scene commands in imported recipes',
    )
    const local = (value) => {
      check(
        typeof value !== 'string' || !value.startsWith('@'),
        'Embed referenced assets before importing',
      )
      return value
    }
    if (row[0] === 'add') local(row[2])
    if (['mat', 'retarget'].includes(row[0])) local(row[row[0] === 'mat' ? 2 : 1])
    slots(row, local, local, (path) => {
      check(
        cellPath(path) || /^data:image\/(png|jpeg|webp|bmp);base64,/i.test(path),
        'Embed recipe bitmaps before importing',
      )
      return path
    })
  }
  const state = editProject(
    { items: [], recipe: [], palette: new Map() },
    rows,
    rows.map((_, i) => i),
  )
  return {
    name,
    kind: isLevel(state) ? 'scene' : 'model',
    scene: state.active ?? null,
    parts: state.items.length + (isLevel(state) ?? 0),
    data: state.recipe,
  }
}
