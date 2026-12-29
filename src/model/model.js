import { brush } from './brush.js'
import { loft } from './loft.js'
import { shortEffects } from '../surface/recipe.js'
import { cellMaterial } from '../surface/sheets.js'
import { freezeGroup, levels, resolution } from './field.js'
import { isMotion } from '../animation/schema.js'
import { primitive, edit, extrude, bevel, edgeRows } from './topology.js'
import { assignSurface, inheritSurface, materialCommand } from './materials.js'
import { commandError, shapes } from '../api/commands.js'
export { shapes }
const zero = [0, 0, 0]
const check = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const finite = (n) => Number.isFinite(n) && Math.abs(n) < 1e6
const triple = (a) => Array.isArray(a) && a.length === 3 && a.every(finite)
const size = (s) => (finite(s) ? [s, s, s] : s)
const add = (a, b) => {
  check(triple(b), 'Expected XYZ triple')
  return a.map((v, i) => v + b[i])
}
function cage({ vertices, faces, flow, shape }) {
  check(
    [...shapes, 'loft', 'frozen'].includes(shape) &&
      Array.isArray(vertices) &&
      vertices.length > 2 &&
      vertices.length <= 1800000 &&
      vertices.every(triple),
    'Invalid cage vertices',
  )
  check(
    Array.isArray(faces) &&
      faces.length > 0 &&
      faces.length <= (shape === 'frozen' ? 600000 : 100000) &&
      faces.every(
        (f) =>
          Array.isArray(f) &&
          f.length >= 3 &&
          f.length <= 1024 &&
          new Set(f).size === f.length &&
          f.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length),
      ),
    'Invalid cage faces',
  )
  if (flow !== undefined)
    check(
      Array.isArray(flow) &&
        flow.length === faces.length &&
        flow.every(
          (row, i) =>
            row === null ||
            (Array.isArray(row) &&
              row.length === faces[i].length &&
              row.every((uv) => Array.isArray(uv) && uv.length === 2 && uv.every(finite))),
        ),
      'Invalid cage UVs',
    )
  return { vertices: vertices.slice(), faces: faces.slice(), ...(flow && { flow }) }
}
export function apply(
  state,
  input,
  materials = new Map(),
  indices,
  previousMotion = [],
  sheets,
  last = state.at(-1)?.id,
) {
  let motion = previousMotion.slice()
  const palette = new Map(materials)
  const commands = Array.isArray(input?.[0]) ? input : [input]
  // History shares immutable cages. Only topology commands need private arrays.
  // Transforms, materials and UVs replace properties on the staged descriptors.
  const items = state.map((o) => ({ ...o }))
  const shared = new Set(items)
  const byId = new Map(items.map((o) => [o.id, o]))
  const get = (id) => {
    const obj = byId.get(id)
    check(obj, 'Unknown id ' + id)
    return obj
  }
  function validate(o) {
    check(triple(o.p) && triple(o.r) && triple(o.s) && o.s.every((n) => n > 0), 'Invalid transform')
    if (o.mode === 'meta')
      check(finite(o.blend) && o.blend >= 0 && typeof o.group === 'string', 'Invalid blend/group')
  }
  const insert = (o) => {
    check(
      o.id !== '.' && typeof o.id === 'string' && /^[\w.-]{1,60}$/.test(o.id) && !byId.has(o.id),
      'Invalid or duplicate id ' + o.id,
    )
    check(items.length < 256, 'Scene limit: 256 objects')
    validate(o)
    inheritSurface(o, items)
    byId.set(o.id, o)
    items.push(o)
    last = o.id
    return o
  }
  for (const [index, c] of commands.entries()) {
    try {
      check(Array.isArray(c), 'Expected command tuple')
      const [op, name, a, b, d, e, f, g] = c,
        id = name === '.' ? last : name
      if (op === 'clear') {
        items.length = 0
        byId.clear()
        palette.clear()
        motion = []
        last = undefined
        continue
      }
      if (isMotion(op)) {
        if (op === 'unrig') motion = []
        else motion.push({ tuple: c, index: indices?.[index] ?? index })
        continue
      }
      if (op === 'res' || op === 'freeze') {
        const fields = items.filter((o) => o.mode === 'meta' && o.group === name)
        check(fields.length, 'Unknown field group ' + name)
        if (op === 'res') {
          check(
            a === null || (Number.isInteger(a) && a >= 0 && a < levels.length),
            'Expected level 0–4 or null for the original resolution',
          )
          if (resolution(fields[0]) !== resolution({ res: a })) {
            check(
              !motion.some(
                ({ tuple: [cmd, target] }) =>
                  target === '@' + name && ['weights', 'morph'].includes(cmd),
              ),
              'Set resolution before weights or morphs, or unrig first',
            )
          }
          for (const field of fields) {
            if (a === null) delete field.res
            else field.res = a
          }
        } else {
          const frozen = freezeGroup(fields, a ?? name)
          for (const field of fields) {
            byId.delete(field.id)
            items.splice(items.indexOf(field), 1)
          }
          insert(frozen)
        }
        continue
      }
      if (op === 'mat' || op === 'pbr') {
        materialCommand(palette, items, c)
        continue
      }
      if (['paint', 'map', 'uv', 'project', 'layer'].includes(op)) {
        if ((op === 'paint' || op === 'layer') && !palette.has(a)) {
          const spec = cellMaterial(sheets, a)
          if (spec) palette.set(a, spec)
        }
        const targets = id === '*' ? items : (Array.isArray(id) ? id : [id]).map(get)
        check(targets.length, 'Expected one or more objects')
        assignSurface(palette, items, targets, c)
        last = targets.at(-1).id
        continue
      }
      if (op === 'loft') {
        if (b?.from !== undefined) {
          const target = get(id)
          Object.assign(target, loft(a, b, target))
          last = id
        } else
          insert({ id, shape: 'loft', mode: 'mesh', p: zero, s: [1, 1, 1], r: zero, ...loft(a, b) })
        continue
      }
      if (shapes.includes(op) || op === 'mesh') {
        const mesh = op === 'mesh',
          custom = mesh && a && typeof a === 'object',
          shape = mesh ? (custom ? a.shape : a) : op
        check(custom || shapes.includes(shape), 'Expected ' + shapes.join(', '))
        insert({
          id,
          shape,
          mode: mesh ? 'mesh' : 'meta',
          p: (mesh ? b : a) ?? zero,
          s: size((mesh ? d : b) ?? 1),
          r: (mesh ? e : f) ?? zero,
          ...(mesh
            ? { ...(custom ? cage(a) : primitive(shape)), sub: 0 }
            : { blend: d ?? 0.4, subtract: e === '-', group: g ?? 'main' }),
        })
        if (!mesh) check(e == null || e === '-' || e === '+', 'Expected + or -')
      } else {
        const o = get(id)
        last = id
        if (op === 'del') {
          byId.delete(id)
          items.splice(items.indexOf(o), 1)
          last = items.at(-1)?.id
        } else if (op === 'copy') insert({ ...structuredClone(o), id: a, p: add(o.p, b ?? zero) })
        else if (op === 'array') {
          check(
            Number.isInteger(a) && a > 0 && a <= 256 && triple(b) && triple(d ?? zero),
            'Expected total count, offset',
          )
          for (let i = 1; i < a; i++)
            insert({
              ...structuredClone(o),
              id: id + i,
              p: add(
                o.p,
                b.map((v) => v * i),
              ),
              r: add(
                o.r,
                (d ?? zero).map((v) => v * i),
              ),
            })
        } else if (op === 'mirror') {
          const axis = ['x', 'y', 'z'].indexOf(b ?? 'x')
          check(axis >= 0 && axis < 3, 'Invalid axis')
          const t = insert({ ...structuredClone(o), id: a })
          t.p[axis] *= -1
          t.r = t.r.map((v, i) => (i === axis ? v : -v))
          if (t.mode === 'mesh') {
            t.vertices.forEach((v) => (v[axis] *= -1))
            t.faces.forEach((f) => f.reverse())
            t.flow?.forEach((uv) => uv?.reverse())
          }
        } else if (op === 'move') o.p = add(o.p, a)
        else if (op === 'rotate') o.r = add(o.r, a)
        else if (op === 'scale') {
          check(triple(size(a)), 'Invalid scale')
          o.s = o.s.map((v, i) => v * size(a)[i])
        } else if (op === 'set') {
          o.p = a ?? o.p
          o.s = size(b ?? o.s)
          o.r = d ?? o.r
        } else if (op === 'blend' && o.mode === 'meta') {
          o.blend = a
          if (b != null) {
            check(['+', '-'].includes(b), 'Invalid operation')
            o.subtract = b === '-'
          }
        } else {
          check(o.mode === 'mesh', 'Requires a polygon mesh. Create one with ["mesh",id,shape]')
          if (op !== 'sub' && shared.delete(o)) {
            // edit, ex and bev append rows or replace them, never mutate an existing row.
            o.vertices = o.vertices.slice()
            o.faces = o.faces.slice()
          }
          const ids = (x) => (Number.isInteger(x) ? [x] : x)
          if (op === 'sub') {
            check(Number.isInteger(a) && a >= 0 && a <= 3, 'Levels: 0–3')
            o.sub = a
          } else if (op === 'ex') {
            check(finite(b), 'Invalid distance')
            extrude(o, ids(a), b)
            if (o.flow) o.flow = o.faces.map((_, i) => o.flow[i] ?? null)
          } else if (op === 'bev') {
            check((b == null) === (d == null) && finite(a) && a > 0, 'Expected positive width')
            bevel(o, b, ids(d), a)
            delete o.flow
            if (o.uv?.[0] === 'longitudinal') delete o.uv
          } else if (op === 'edit' && a && typeof a === 'object' && !Array.isArray(a)) {
            brush(o, a)
          } else if (op === 'edit') {
            check(
              g == null || (finite(g) && g >= 0),
              'Expected a non-negative radius in local units',
            )
            check(
              triple(d ?? zero) &&
                triple(e ?? zero) &&
                triple(size(f ?? 1)) &&
                size(f ?? 1).every((n) => n > 0),
              'Invalid edit transform',
            )
            edit(o, {
              kind: a,
              ids: ids(b),
              move: d ?? zero,
              rotate: e ?? zero,
              scale: size(f ?? 1),
              radius: g ?? 0,
            })
          } else throw Error('Unknown command ' + op)
          check(
            o.faces.length * 4 ** o.sub <= (o.shape === 'frozen' && !o.sub ? 600000 : 100000),
            'Too many faces. Lower the resolution before freezing or reduce subdivision',
          )
        }
        validate(o)
      }
    } catch (err) {
      throw commandError(indices?.[index] ?? index, c ?? [], err.message)
    }
  }
  return { items, last, palette, motion }
}
export function inspect(items, id, kind, ids, limit = Infinity) {
  if (!id) return items.map((o) => [o.id, o.mode, o.shape])
  const o = items.find((o) => o.id === id)
  if (!o) throw Error('Unknown id ' + id)
  const { faces, vertices, flow, ...info } = o
  if (info.mode === 'meta') info.resolution = resolution(o)
  if (info.effects) info.effects = shortEffects(info.effects)
  if (info.map?.startsWith('data:')) info.map = 'embedded'
  if (!kind) return faces ? { ...info, v: vertices.length, f: faces.length } : info
  if (!faces) throw Error('Mesh required')
  const data = { face: faces, vertex: vertices }[kind]
  if (kind !== 'edge' && !Array.isArray(data)) throw Error('Invalid kind')
  const { rows, count } =
    kind === 'edge' ? edgeRows(o, ids, limit) : { rows: data, count: data.length }
  if (!ids && count > limit)
    return {
      id,
      kind,
      rows: count,
      hint: 'Pass ids:[0,1] for selected rows or inline:true for all.',
    }
  const row = (i) => {
    check(Number.isInteger(i) && i >= 0 && i < count, `Invalid ${kind} index ${i} (0–${count - 1})`)
    return [i, ...rows[i].map((n) => +n.toFixed(5))]
  }
  return ids ? ids.map(row) : rows.map((_, i) => row(i))
}
