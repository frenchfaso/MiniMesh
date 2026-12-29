import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tasks, defaults, readDefaults } from '../src/api/discovery.js'
import { catalog } from '../src/scene/nodes.js'
import { editProject } from '../src/scene/project.js'
import { createHistory } from '../src/model/history.js'
import { createHelp, previewBatch, queries, shapes } from '../src/api/commands.js'
import { apply, inspect } from '../src/model/model.js'
import { registerWebMCP, toolsFor } from '../src/api/webmcp.js'

const guide = readFileSync(new URL('../docs/slopstudio.md', import.meta.url), 'utf8')
function tools(run = assert.fail, save = assert.fail) {
  return Object.fromEntries(toolsFor(run, guide, save).map((t) => [t.name, t]))
}

test('gamepad diagnostics use the read-only dispatcher without a scene', async () => {
  const { mm_query: q } = tools((msg) => msg)
  assert.ok(q.inputSchema.properties.op.enum.includes('gamepads'))
  assert.equal(await q.execute({ op: 'gamepads' }), 'gamepads')
  assert.match(await q.execute({ op: 'help', topic: 'playback' }), /gamepads/)
})

test('help topics match the agent guide and return just the requested section', async () => {
  const { mm_query: q } = tools()
  const topics = tools().mm_help.inputSchema.properties.topic.enum
  const index = guide.split('## Start')[0]
  const targets = [...index.matchAll(/\]\(#(\w+)\)/g)].map((m) => m[1])
  assert.deepEqual(targets.sort(), topics.filter((t) => t !== 'commands').sort())
  assert.equal(guide.match(/^## /gm).length, targets.length)
  for (const topic of topics) {
    const body = await q.execute({ op: 'help', topic })
    assert.ok(body.length > 50)
    assert.doesNotMatch(body, /^## /m)
  }
  assert.match(await q.execute({ op: 'help' }), /mm_exec/)
  assert.match(await q.execute({ op: 'help', topic: 'mesh' }), /Catmull/)
  await assert.rejects(q.execute({ op: 'help', topic: 'other' }), /Unknown help topic/)
})

test('modeling tools point to techniques and every suggested topic is reachable', async () => {
  const { mm_exec, mm_help } = tools()
  for (const t of [mm_exec, mm_help]) assert.match(t.description, /techniques/)
  const index = await mm_help.execute({ topic: 'techniques' })
  const map = await mm_help.execute({})
  for (const topic of mm_help.inputSchema.properties.topic.enum)
    assert.match(map + '\n' + index, new RegExp('\\b' + topic + '\\b'))
  const topics = [...index.matchAll(/\| `(\w+)` \|$/gm)].map((m) => m[1])
  assert.ok(topics.includes('subdivision'))
  for (const topic of topics) assert.ok(await mm_help.execute({ topic }))
})

for (const [topic, count] of Object.entries({
  start: 1,
  character: 1,
  robot: 5,
  profiles: 1,
  organic: 5,
  hard_surface: 5,
  subdivision: 3,
  materials: 2,
})) {
  test(`WebMCP guide: ${topic} runs as one modeling batch`, async () => {
    const { mm_exec, mm_query } = tools((batch) => {
      assert.deepEqual(batch.at(-1), ['frame'])
      return apply([], batch.slice(0, -1)).items
    })
    const section = await mm_query.execute({ op: 'help', topic })
    const input = JSON.parse(section.match(/```json\n([\s\S]+?)\n```/)[1])
    const items = await mm_exec.execute(input)
    assert.equal(items.length, count)
    assert.ok(items.every((o) => o.mode === (topic === 'organic' ? 'meta' : 'mesh')))
    if (topic === 'subdivision') {
      assert.deepEqual(
        items.map((o) => o.sub),
        [0, 1, 2],
      )
      for (const o of items.slice(1)) {
        assert.deepEqual(o.vertices, items[0].vertices)
        assert.deepEqual(o.faces, items[0].faces)
      }
    }
    if (topic === 'profiles') {
      const { faces, vertices } = items[0]
      assert.ok(
        faces[1].every((i) => Math.abs(Math.hypot(vertices[i][0], vertices[i][2]) - 0.4) < 1e-8),
      )
    }
  })
}

test('one modeling batch, partial cage query and failed batch rollback', async () => {
  let scene = []
  const { mm_exec: e, mm_query: q } = tools((msg) => {
    if (msg[0] === 'get') return inspect(scene, ...msg.slice(1))
    scene = apply(scene, msg).items
    return scene.length
  })
  assert.equal(
    e.execute({
      commands: [
        ['sphere', 'a'],
        ['mesh', 'm', 'box'],
        ['sub', '.', 1],
      ],
    }),
    2,
  )
  const get = { op: 'get', id: 'm', kind: 'face', ids: [4] }
  const rows = await q.execute(get)
  assert.equal(rows.length, 1)
  assert.equal(rows[0][0], 4)
  await assert.rejects(q.execute({ ...get, ids: [6] }), /Invalid face index 6/)
  assert.throws(
    () =>
      e.execute({
        commands: [
          ['del', 'a'],
          ['move', 'missing', [1, 0, 0]],
        ],
      }),
    /#2/,
  )
  assert.equal(scene.length, 2)
})

test('query and view reject modeling operations before dispatch', async () => {
  const seen = []
  const { mm_query: q, mm_view: v, mm_exec: e } = tools((msg) => seen.push(msg))
  await assert.rejects(q.execute({ op: 'undo' }))
  await assert.rejects(q.execute({ op: 'get', id: 'm', ids: [0] }))
  assert.throws(() => v.execute({ commands: [['shade', 'all', 'solid'], ['clear']] }))
  assert.throws(() => e.execute({ commands: ['sphere', 'a'] }))
  v.execute({ commands: [['frame', 1.2]] })
  v.execute({ commands: [['shade', 'all', 'solid'], ['fitrefs']] })
  e.execute({ commands: [['undo']] })
  assert.deepEqual(seen, [['frame', 1.2], [['shade', 'all', 'solid'], ['fitrefs']], 'undo'])
})

test('exports are browser files, with no payload in the tool reply', async () => {
  const models = {
    glb: new TextEncoder().encode('glTF').buffer,
    gltf: { asset: { version: '2.0' } },
    recipe: [['clear']],
  }
  const files = new Map()
  const { mm_export: x } = tools(
    (op) => (op === 'recipe' ? models.recipe : { data: models[op[1]] }),
    (file, blob) => files.set(file, blob),
  )
  for (const format of Object.keys(models)) {
    const file = 'Test.' + (format === 'recipe' ? 'json' : format)
    const result = await x.execute({ format, name: 'Test' })
    const blob = files.get(file)
    assert.deepEqual(result, { downloadRequested: file, bytes: blob.size })
    assert.equal(await blob.text(), format === 'glb' ? 'glTF' : JSON.stringify(models[format]))
  }
  await assert.rejects(x.execute({ format: 'glb', name: '../bad' }))
  assert.equal(files.size, 3)
})

test('discovery via ModelContext, ToolManager or no browser integration', async () => {
  assert.deepEqual(await registerWebMCP(assert.fail, guide, {}), { api: null, tools: [] })
  for (const api of ['document.modelContext', 'navigator.modelContext', 'toolManager']) {
    const registered = {}
    const registry = {
      registerTool: async (t) => {
        registered[t.name] = t
      },
    }
    const modern = api === 'toolManager'
    const host = modern
      ? { toolManager: registry }
      : { [api.split('.')[0]]: { modelContext: registry } }
    const result = await registerWebMCP((op) => ({ op }), guide, host)
    assert.equal(result.api, api)
    assert.deepEqual(result.tools, ['mm_exec', 'mm_query', 'mm_view', 'mm_export', 'mm_help'])
    const discovery = registered.mm_help
    const metadata = modern ? discovery.naturalLanguageProperties : discovery
    assert.ok(
      modern ? metadata.annotations.effectHint === 'none' : metadata.annotations.readOnlyHint,
    )
    const resultHelp = await discovery.execute({ commands: 'edit' })
    assert.match(modern ? resultHelp.result : resultHelp.content[0].text, /radius=0/)
    const query = registered.mm_query
    const info = modern ? query.naturalLanguageProperties : query
    assert.match(info.description, /mm_help/)
    assert.equal(info.inputSchema.type, 'object')
    assert.ok(modern ? info.annotations.effectHint === 'none' : info.annotations.readOnlyHint)
    const status = await query.execute({ op: 'status' })
    assert.deepEqual(modern ? status.result : JSON.parse(status.content[0].text), { op: 'status' })
    if (modern) await assert.rejects(query.execute({ op: 'undo' }))
    else assert.equal((await query.execute({ op: 'undo' })).isError, true)
  }
})

test('start reads a scene snapshot once and maps the command vocabulary to usable topics', async () => {
  const calls = []
  const { mm_query: q, mm_export: x } = tools((op) => {
    calls.push(op)
    return createHelp(guide).start(
      { n: 2, tri: 24, undo: 3, redo: 1 },
      apply(
        [],
        [
          ['mesh', 'head', 'box'],
          ['mesh', 'base', 'box'],
        ],
      ).items,
      new Map([['Idle', {}]]),
    )
  })
  const start = await q.execute({ op: 'start' })
  assert.deepEqual(calls, ['start'])
  assert.deepEqual(start.parts, { 'mesh.box': 'head base' })
  assert.deepEqual(start.clipNames, ['Idle'])
  const focused = await q.execute({ op: 'start', topic: 'mesh' })
  assert.deepEqual(focused, { ...start, guide: await q.execute({ op: 'help', topic: 'mesh' }) })
  assert.equal(start.undo, 3)
  assert.equal(start.guide, await q.execute({ op: 'help' }))
  assert.ok(start.guide.length < 2100)
  const map = start.guide.split('**First pass**')[0]
  const topics = tools().mm_help.inputSchema.properties.topic.enum
  const [overview, commandsMap] = [...map.matchAll(/```text\n([\s\S]+?)\n```/g)].map((m) => m[1])
  assert.deepEqual(
    overview
      .split('\n')
      .map((line) => line.split(' ')[0])
      .sort(),
    Object.keys(tools()).sort(),
  )
  for (const topic of topics) assert.match(map, new RegExp('\\b' + topic + '\\b'))
  const rows = commandsMap.split('\n')
  assert.ok(rows.length >= 20)
  for (const row of rows) {
    const topic = row.split(' ')[0]
    assert.ok(topics.includes(topic), topic)
  }
  const commands = await q.execute({ op: 'help', topic: 'commands' })
  const operations = commands
    .split('\n')
    .filter((line) => /^[a-z]+( |$)/.test(line))
    .map((line) => line.split(' ')[0])
  for (const op of [
    ...operations,
    ...q.inputSchema.properties.op.enum,
    ...x.inputSchema.properties.format.enum,
  ]) {
    if (['shape', 'preview', 'mm_exec'].includes(op)) continue
    assert.match(map, new RegExp('\\b' + op + '\\b'))
  }
})
test('batch diagnostics point to the tuple, signature and recovery topic', () => {
  const { mm_exec: e, mm_view: v } = tools()
  assert.throws(
    () =>
      e.execute({
        commands: [
          ['box', 'a'],
          ['bev', 'a'],
        ],
      }),
    /#2 bev.*bev id width.*mesh/,
  )
  assert.throws(() => e.execute({ commands: [['frame'], ['box', 'a']] }), /#1 frame.*last/)
  assert.throws(
    () => e.execute({ commands: [['extrude', 'a', 0, 1]] }),
    /Unknown command.*commands/,
  )
  assert.throws(() => e.execute({ commands: [['undo'], ['clear']] }), /alone/)
  assert.throws(() => e.execute({ commands: [['undo', 0]] }), /positive step/)
  assert.throws(() => v.execute({ commands: [['guides', 'false']] }), /boolean/)
  assert.throws(() => v.execute({ commands: [['reset', 'all']] }), /argument count/)
  assert.throws(() => v.execute({ commands: [['redo']] }), /mm_exec/)
})
test('a partially registered API rolls back before trying the next registry', async (t) => {
  const live = new Map()
  t.mock.method(console, 'warn', () => {})
  const broken = {
    registerTool(tool, { signal }) {
      if (live.size === 2) throw Error('registration failed')
      live.set(tool.name, tool)
      signal.addEventListener('abort', () => live.delete(tool.name))
    },
  }
  const backup = {
    registerTool(tool) {
      assert.ok(!live.has(tool.name))
      live.set(tool.name, tool)
    },
  }
  const result = await registerWebMCP(assert.fail, guide, {
    document: { modelContext: broken },
    navigator: { modelContext: backup },
  })
  assert.equal(result.api, 'navigator.modelContext')
  assert.deepEqual([...live.keys()], result.tools)
  assert.equal(live.size, 5)
})

test('start keeps empty and very large inventories compact', () => {
  const help = createHelp(guide)
  assert.deepEqual(help.start({ n: 0 }, []), { n: 0, guide: help.read() })
  assert.match(help.start({ n: 0, nodes: 2, tri: 192 }, []).hint, /tree.*source scene/)
  const items = Array.from({ length: 256 }, (_, i) => ({
    id: 'panel_' + i,
    mode: 'mesh',
    shape: 'box',
  }))
  const result = help.start({ n: 256 }, items, new Map(items.map((item) => [item.id, {}])))
  assert.equal(result.parts, 'Use list')
  assert.equal(result.clipNames, 'Use animation')
})

test('batch reads preserve order, identify errors and cannot run edits or nested batches', async () => {
  const seen = []
  const { mm_query: q } = tools((cmd) => {
    seen.push(cmd)
    if (cmd[0] === 'get') throw Error('Unknown id ' + cmd[1])
    return cmd
  })
  const batch = (queries) => q.execute({ op: 'batch', queries })
  assert.deepEqual(
    await batch([{ op: 'stats', top: 3 }, { op: 'help', topic: 'mesh' }, { op: 'playback' }]),
    [['stats', undefined, 3], await q.execute({ op: 'help', topic: 'mesh' }), 'playback'],
  )
  await assert.rejects(batch([{ op: 'get', id: 'lost' }]), /#1 Unknown id lost/)
  seen.length = 0
  for (const op of ['undo', 'clear', 'controller', 'batch', 'glb']) {
    await assert.rejects(batch([{ op: 'help' }, { op }]), /#2 Unknown query/)
  }
  for (const queries of [undefined, [], Array(9).fill({ op: 'status' })])
    await assert.rejects(batch(queries), /1–8/)
  assert.deepEqual(seen, [])
})

test('only visual tools wait for a fresh frame, including after a batch read', async () => {
  const registered = {}
  const host = {
    document: {
      modelContext: {
        registerTool(t) {
          registered[t.name] = t
        },
      },
    },
  }
  const events = []
  await registerWebMCP(
    (msg) => {
      events.push(msg)
      return 'ok'
    },
    guide,
    host,
    () => events.push('paint'),
  )
  await registered.mm_query.execute({ op: 'batch', queries: [{ op: 'animation' }, { op: 'rig' }] })
  await registered.mm_exec.execute({ commands: [['box', 'Body']] })
  await registered.mm_view.execute({ commands: [['reset']] })
  assert.deepEqual(
    events.map((msg) => (Array.isArray(msg) ? msg.flat()[0] : msg)),
    ['animation', 'rig', 'box', 'paint', 'reset', 'paint'],
  )
})

test('components requires a node path and points to tree for discovery', async () => {
  await assert.rejects(tools().mm_query.execute({ op: 'components' }), /tree/)
})

test('preview batches run in order, validate before effects and report runtime indices', async () => {
  const calls = []
  const run = async (tuple) => {
    calls.push(tuple)
    if (tuple[1] === 'missing') throw Error('Unknown clip')
    return tuple[0]
  }
  const { mm_view, mm_exec, mm_query } = tools((list) =>
    list[0] === 'stats' ? list : previewBatch(list, run),
  )
  const commands = [
    ['view', 'perspective'],
    ['camera', [1, 2, 3]],
    ['seek', 'Wave', 0.79],
  ]
  assert.equal(await mm_view.execute({ commands }), 'seek')
  assert.deepEqual(calls, commands)
  assert.throws(() => mm_exec.execute({ commands }), /mm_view/)
  assert.throws(() => mm_view.execute({ commands: [...commands, ['clear']] }), /#4.*mm_exec/)
  assert.equal(calls.length, 3)
  await assert.rejects(
    mm_view.execute({ commands: [['pause'], ['seek', 'missing', 0], ['stop']] }),
    /#2 seek.*Unknown clip/,
  )
  assert.equal(calls.length, 5)
  assert.deepEqual(await mm_query.execute({ op: 'stats', rest: true, id: 'arm' }), [
    'stats',
    'arm',
    undefined,
    true,
  ])
})

test('large WebMCP recipes stay out of context by default, full replay remains opt-in', async () => {
  const recipe = [['clear'], ['atlas', 'i', 'data:image/png;base64,' + 'A'.repeat(18000)]]
  const { mm_query: q } = tools(() => recipe)
  const result = await q.execute({ op: 'recipe' })
  assert.equal(result.tuples, 2)
  assert.match(result.hint, /mm_export/)
  assert.deepEqual(await q.execute({ op: 'recipe', inline: true }), recipe)
  assert.deepEqual(await tools(() => [['clear']]).mm_query.execute({ op: 'recipe' }), [['clear']])
})

test('dense cages return counts by default and preserve edit indices in targeted reads', async () => {
  const { edges } = await import('../src/model/topology.js')
  const { items } = apply(
    [],
    [
      ['sphere', 's'],
      ['res', 'main', 0],
      ['freeze', 'main', 'm'],
    ],
  )
  const { mm_query: q } = tools(([, ...args]) => inspect(items, ...args))
  for (const kind of ['vertex', 'face', 'edge']) {
    const request = { op: 'get', id: 'm', kind }
    const summary = await q.execute(request)
    assert.ok(summary.rows > 256)
    assert.match(summary.hint, /ids.*inline/)
    const all = await q.execute({ ...request, inline: true })
    assert.equal(all.length, summary.rows)
    if (kind === 'edge')
      assert.deepEqual(
        all,
        edges(items[0]).map(({ ends }, i) => [i, ...ends]),
      )
    const ids = [summary.rows - 1, 0, 3, 3]
    assert.deepEqual(
      await q.execute({ ...request, ids }),
      ids.map((i) => all[i]),
    )
    await assert.rejects(q.execute({ ...request, ids: [summary.rows] }), /Invalid .* index/)
  }
})
test('every JSON batch in the guide passes the advertised WebMCP entry point', async () => {
  for (const section of guide.split(/^## /m)) {
    const topic = section.split('\n')[0]
    for (const [, body] of section.matchAll(/```json\n([\s\S]+?)\n```/g)) {
      const input = JSON.parse(body)
      if (topic === 'Refs') {
        await tools((rows) => assert.deepEqual(rows, input.commands)).mm_view.execute(input)
        continue
      }
      // Supply the documented prerequisites. Bitmap decoding and rendering run separately.
      const api = tools((rows) => {
        const edits = rows.filter(([op]) => op !== 'frame')
        if (['PBR', 'Textures'].includes(topic)) edits.unshift(['mesh', 'shell', 'box'])
        if (topic === 'Scenes') edits.unshift(['mesh', 'hero', 'box'], ['clip', 'Idle', 1])
        const replay = (commands) =>
          editProject(
            createHistory(() => 0).state,
            commands,
            commands.map((_, i) => i),
          )
        const state = replay(edits)
        const restored = replay(state.recipe)
        assert.deepEqual(restored.items, state.items, topic)
        assert.deepEqual(restored.scenes, state.scenes, topic)
      })
      await api.mm_exec.execute(input)
    }
  }
  const api = tools()
  assert.throws(() => api.mm_exec.execute({ commands: [['pbr', 'paint']] }), /help: pbr/)
})

test('focused help routes edits, previews and reads without fetching the manual', async () => {
  const { mm_query: q, mm_exec } = tools()
  const lookup = (id) => q.execute({ op: 'help', id })
  const quick = await lookup('mesh bev stats')
  assert.match(quick, /mm_exec mesh id shapeOrCage/)
  assert.match(quick, /mm_query stats id\? top\? rest\?/)
  assert.ok(quick.length < 150)
  assert.equal(quick, await lookup('mesh, bev stats mesh'))
  assert.match(await lookup('pose'), /mm_exec pose .*\nmm_query pose /)
  assert.match(await lookup('files import'), /mm_view files \(library\)\nmm_exec import .*alone/)
  assert.match(await lookup('frame'), /last in mm_exec/)
  await assert.rejects(lookup('missing'), /Unknown operation.*start/)
  await assert.rejects(lookup('   '), /1–12/)
  assert.throws(() => mm_exec.execute({ commands: [['ground']] }), /mm_query ground points/)
  const { op } = q.inputSchema.properties
  const { topic } = tools().mm_help.inputSchema.properties
  for (const name of op.enum) {
    const sig = (await lookup(name))
      .split('\n')
      .find((row) => row.startsWith('mm_query ' + name + ' '))
    assert.ok(sig && topic.enum.includes(sig.match(/\((\w+)\)$/)[1]), name)
  }
})
test('batch mistakes point to the named fields instead of silently ignoring filters', async () => {
  const { mm_query: q } = tools()
  await assert.rejects(
    q.execute({
      op: 'batch',
      queries: [
        { op: 'help', id: 'move' },
        { op: 'assets', type: 'model' },
      ],
    }),
    /#2 Unexpected type.*assets id\? kind\?/,
  )
  await assert.rejects(
    q.execute({ op: 'batch', id: 'a', queries: [{ op: 'list' }] }),
    /inside each/,
  )
  await assert.rejects(q.execute({ op: 'help', id: 'mesh', topic: 'animation' }), /topic.*id/)
})
test('even small embedded models stay out of default recipe responses', async () => {
  const recipe = [
    ['source', { name: 'wedge.obj', data: 'data:application/octet-stream;base64,YQ==' }],
  ]
  const { mm_query: q } = tools(() => recipe)
  const result = await q.execute({ op: 'recipe' })
  assert.equal(result.tuples, 1)
  assert.doesNotMatch(JSON.stringify(result), /base64/)
  assert.deepEqual(await q.execute({ op: 'recipe', inline: true }), recipe)
})

test('all signatures route to a registered tool and a reachable guide', async () => {
  const api = tools()
  const lookup = (id) => api.mm_query.execute({ op: 'help', id })
  const help = createHelp(guide)
  for (const section of help.read('commands').split('\n\n')) {
    const [heading, ...lines] = section.split('\n')
    const tool = heading.split(' ')[0]
    for (const line of lines) {
      const name = line.split(' ')[0]
      for (const op of name === 'shape' ? shapes : [name]) {
        const signature = line.replace(/^shape /, op + ' ')
        const rows = (await lookup(op)).split('\n')
        const row = rows.find((r) => r.startsWith(tool + ' ' + signature + ' ('))
        assert.ok(api[tool] && row, tool + ' ' + signature)
        assert.ok(help.topics.includes(row.match(/\((\w+)/)[1]), row)
      }
    }
  }
  for (const topic of help.topics) {
    assert.ok(await lookup(topic))
    const { mm_query } = tools(() => ({ n: 1 }))
    assert.deepEqual(await mm_query.execute({ op: 'start', topic }), {
      n: 1,
      guide: help.read(topic),
    })
  }
  for (const format of api.mm_export.inputSchema.properties.format.enum)
    assert.ok((await lookup(format)).includes('mm_export ' + JSON.stringify({ format })))
  const { base, controllers } = catalog()
  for (const id of [...base, ...controllers]) {
    assert.ok((await lookup(id)).includes(JSON.stringify({ op: 'nodes', id })))
    assert.equal(catalog(id).use[2], id)
  }
  assert.match(
    await lookup('heightmap splatmap heightMap'),
    /heightmap.*splatmap.*terrain_maps.*\n.*heightMap.*textures/,
  )
  assert.equal(await lookup('proportional edit'), await lookup('edit'))
  const cli = fileURLToPath(new URL('../mm', import.meta.url))
  const offline = (...args) =>
    execFileSync(process.execPath, [cli, 'help', ...args], { encoding: 'utf8' }).trim()
  assert.equal(offline('--id', 'edit', 'get'), await lookup('edit get'))
  assert.equal(offline('mesh'), help.read('mesh'))
  assert.equal(
    offline('--commands', 'edit', 'get'),
    await api.mm_help.execute({ commands: 'edit get' }),
  )
  assert.equal(
    offline('--search', 'bend', 'a', 'tail'),
    await api.mm_help.execute({ search: 'bend a tail' }),
  )
})

test('required query fields and tool boundaries hold even without host validation', async () => {
  const { mm_query: q, mm_export: x, mm_view: v, mm_exec: e } = tools()
  for (const [op, spec] of queries) {
    if (spec.required.length && op !== 'batch') {
      await assert.rejects(q.execute({ op }), new RegExp('Use ' + op + ' '))
      await assert.rejects(
        q.execute({ op: 'batch', queries: [{ op: 'help' }, { op }] }),
        /#2 .*Use /,
      )
    }
  }
  await assert.rejects(q.execute({ op: 'pose', time: 0.2 }), /Specify clip/)
  await assert.rejects(
    q.execute({ op: 'batch', queries: [{ op: 'recipe', inline: 'false' }] }),
    /#1 .*boolean inline/,
  )
  await assert.rejects(q.execute({ op: 'mesh' }), /mm_exec mesh/)
  await assert.rejects(q.execute({ op: 'controller' }), /mm_view controller/)
  await assert.rejects(q.execute({ op: 'glb' }), /mm_export/)
  await assert.rejects(q.execute({ op: 'help', topic: 'edit' }), /"id":"edit"/)
  assert.throws(() => v.execute({ commands: [] }), /view.*quad/)
  assert.throws(() => e.execute({ commands: [['clear']], async: 'false' }), /boolean async/)
  assert.throws(() => e.execute({ commands: [['clear']], dryRun: true }), /Unexpected dryRun/)
  assert.throws(() => x.execute({ format: 'glb', lod: 2 }), /Unexpected lod.*lods/)
  assert.throws(() => e.execute({ commands: [['heightmap', 'hill']] }), /add.*terrain_maps/)
})

test('mm_help reads the manual without touching the scene and all related topics resolve', async () => {
  const { mm_help: h, mm_query: q } = tools()
  assert.deepEqual(h.inputSchema.required, [])
  const { topic, commands, search } = h.inputSchema.properties
  assert.deepEqual(Object.keys(h.inputSchema.properties), ['topic', 'commands', 'search'])
  assert.equal(commands.type, 'string')
  assert.equal(search.type, 'string')
  assert.equal(h.execute({}), await q.execute({ op: 'help' }))
  for (const name of topic.enum) {
    const body = h.execute({ topic: name })
    assert.equal(body, await q.execute({ op: 'help', topic: name }))
    const related = [...body.matchAll(/\[(\w+)\]\(#(\w+)\)/g)]
    if (!['start', 'commands'].includes(name))
      assert.ok(related.length > 0 && related.length <= 3, name)
    for (const [, label, link] of related) {
      assert.equal(label, link)
      assert.notEqual(link, name)
      assert.ok(topic.enum.includes(link), link)
    }
  }
  assert.match(
    h.execute({ commands: 'edit loft frame pose' }),
    /radius=0[\s\S]*sides=12 sub=1[\s\S]*margin=1.28[\s\S]*mm_exec pose[\s\S]*mm_query pose/,
  )
  assert.equal(h.execute({ commands: 'mesh mesh, mesh' }), h.execute({ commands: 'mesh' }))
  assert.equal(h.execute({ commands: 'heightmap splatmap' }).split('\n').length, 1)
  assert.match(h.execute({ commands: 'thirdPerson' }), /mm_query.*nodes/)
  assert.match(h.execute({ commands: 'terrain_maps' }), /mm_help.*topic.*terrain_maps/)
  assert.match(h.execute({ commands: 'glb' }), /mm_export/)
})

test('each registered tool leads to focused examples that pass its own WebMCP entry point', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path) => new Response('data for ' + path))
  const saved = []
  const api = tools(
    (input) => {
      if (input[0] === 'file' && input[1] === 'game') return { images: new Map() }
      if (input[0] === 'file') return { data: new ArrayBuffer(4) }
      if (input === 'recipe' || input[0] === 'recipe') return [['clear']]
      if (['mesh', 'sphere'].includes(input[0]?.[0])) {
        const edits = input.filter(([op]) => op !== 'frame')
        return editProject(
          createHistory(() => 0).state,
          edits,
          edits.map((_, i) => i),
        )
      }
      return {}
    },
    (name) => saved.push(name),
  )
  const help = api.mm_help.execute
  for (const [name, tool] of Object.entries(api)) {
    assert.match(tool.description, new RegExp(name))
    const body = help({ topic: name })
    assert.ok(body.length < 1000)
    assert.ok(help({ search: name + ' examples' }).endsWith('(' + name + ')'))
    const calls = [...body.matchAll(/`(mm_\w+)\((\{.*?\})\)`/g)]
    assert.ok(calls.length >= 3, name)
    for (const [, exampleTool, json] of calls) {
      assert.equal(exampleTool, name)
      await tool.execute(JSON.parse(json))
    }
  }
  assert.deepEqual(saved, [
    'Gate.glb',
    'SlopStudio.glb',
    'Park.zip',
    'Park.slopstudio',
    'SlopStudio.json',
  ])
})

test('multi-agent discovery separates shared state from an optional example', async () => {
  const api = tools(() => ({}))
  const help = api.mm_help.execute
  for (const [topic, searches] of [
    [
      'multi_agent',
      ['parallel chats', 'subagents', 'multi-agent workflow', 'shared project architecture'],
    ],
    ['team_example', ['team example', 'multi-agent prompts']],
    ['projects', ['new project', 'share assets across tabs']],
  ]) {
    for (const search of searches)
      assert.ok(
        help({ search })
          .split('\n')[0]
          .endsWith('(' + topic + ')'),
        search,
      )
  }
  const concepts = help({ topic: 'multi_agent' })
  for (const term of ['storage partition', 'ifRev', 'tree.links', 'team_example'])
    assert.ok(concepts.includes(term))
  const example = help({ topic: 'team_example' })
  const calls = [...example.matchAll(/^(mm_\w+)\((.+)\)$/gm)]
  assert.ok(calls.length >= 15)
  for (const [, name, json] of calls) await api[name].execute(JSON.parse(json))
})

test('mm_help ranks real agent goals with bounded follow-ups', () => {
  const h = tools().mm_help.execute
  for (const [topic, commands] of tasks) {
    assert.ok(h({ topic }))
    assert.ok(h({ commands }))
  }
  for (const name of Object.keys(defaults)) {
    const commands = name === 'shape' ? 'sphere' : name
    assert.ok(h({ commands }).includes(defaults[name]), name)
  }
  for (const commands of Object.keys(readDefaults))
    assert.ok(h({ commands }).includes(readDefaults[commands]), commands)
  const hits = h({ search: 'Bend a dinosaur tail!' })
  assert.deepEqual(
    hits.split('\n').map((l) => l.split(' ')[0]),
    ['loft', 'edit', 'skin', 'ik'],
  )
  for (const [search, first] of [
    ['feature overview', 'start'],
    ['example workflows', 'workflows'],
    ['build a robot', 'mesh'],
    ['level design', 'scene'],
    ['collaborate on a level', 'useProject'],
    ['live prefab', 'instance'],
    ['fps controller', 'nodes'],
    ['play mode', 'controller'],
    ['play a game', 'controller'],
    ['project trust', 'scripts'],
    ['background job', 'status'],
    ['texture baking', 'glb'],
    ['export a level', 'slopstudio'],
    ['smooth organic shape', 'sphere'],
    ['sculpt a nose with proportional falloff', 'edit'],
    ['import a grayscale terrain height map', 'heightmap'],
    ['material height map', 'mat'],
    ['reduce triangle count', 'asset'],
    ['stop sliding feet', 'diagnostics'],
    ['transfer animation between skeletons', 'retarget'],
    ['upload an external model', 'files'],
    ['first person controller', 'nodes'],
    ['wireframe overlay', 'shade'],
    ['export animated glb', 'glb'],
    ['align reference sheet in orthographic views', 'ref'],
  ]) {
    const result = h({ search })
    assert.equal(result.split(' ')[0], first, search + ' → ' + result)
    assert.ok(result.length < 400 && result.split('\n').length <= 4)
    for (const line of result.split('\n')) {
      const [, commands, topic] = line.match(/^(.+?) — .+ \((\w+)\)$/)
      assert.ok(h({ commands }))
      assert.ok(h({ topic }))
    }
  }
  assert.match(h({ commands: 'async job' }), /status/)
  assert.match(h({ commands: 'projectTrusted' }), /scripts/)
  assert.match(h({ search: 'ex' }), /mm_exec ex/)
  assert.match(h({ search: 'luminance' }), /textures/)
  assert.match(h({ search: 'zzzzz' }), /No match.*techniques/)
  assert.equal(h({ search: 'bend bend a dinosaur TAIL!' }), hits)
})

test('mm_help rejects ambiguous and malformed requests with actionable hints', () => {
  const h = tools().mm_help.execute
  for (const bad of [
    { topic: 'mesh', commands: 'edit' },
    { topic: 'mesh', search: 'tail' },
    { commands: 'edit', search: 'tail' },
  ])
    assert.throws(() => h(bad), /one of topic, commands, search/)
  for (const search of [true, [], {}, '', ' ', 'a'.repeat(161)])
    assert.throws(() => h({ search }), /search.*string/)
  for (const input of [{ id: 'edit' }, null, [], 'hello'])
    assert.throws(() => h(input), /one of topic, commands, search/)
  assert.throws(() => h({ commands: 'no_such_operation' }), /Unknown operation.*search/)
  assert.throws(
    () => h({ commands: 'mesh loft ex edit bev sub copy del frame pan zoom camera play' }),
    /1–12/,
  )
  assert.throws(() => h({ topic: 'foo' }), /Unknown topic/)
})

test('behavior discovery reaches saved logic through the same five WebMCP tools', async () => {
  const api = tools((msg) => msg)
  const help = api.mm_help.execute
  assert.ok(api.mm_query.inputSchema.properties.kind.enum.includes('behavior'))
  assert.match(help({ search: 'extend a controller' }), /\(behaviors\)/)
  assert.match(help({ commands: 'behavior' }), /behaviors/)
  assert.match(help({ commands: 'add save nodes' }), /@behavior/)
  assert.match(help({}), /behaviors save add/)
  const examples = [...help({ topic: 'behaviors' }).matchAll(/^(mm_\w+)\((.+)\)$/gm)]
  assert.equal(examples.length, 5)
  for (const [, name, body] of examples) await api[name].execute(JSON.parse(body))
  assert.deepEqual(await api.mm_query.execute({ op: 'nodes', id: '@Lift' }), ['nodes', '@Lift'])
})

test('scripts are discoverable, source reads are opt-in and examples use existing tools', async () => {
  const { mm_query: q, mm_help: h } = tools((row) => row)
  assert.match(JSON.stringify(await h.execute({ search: 'custom JavaScript' })), /scripts/)
  assert.match(JSON.stringify(await h.execute({ search: 'sandbox' })), /scripts/)
  assert.deepEqual(await q.execute({ op: 'scripts', inline: true }), ['scripts', undefined, true])
  assert.deepEqual(await q.execute({ op: 'nodes', id: 'fly', inline: true }), [
    'nodes',
    'fly',
    true,
  ])
  const guide = await h.execute({ topic: 'scripts' })
  assert.match(guide, /trusted:true/)
  assert.match(guide, /future code/)
  assert.match(await h.execute({ topic: 'projects' }), /projectTrusted/)
  const rows = [...guide.matchAll(/^(mm_\w+)\((.+)\)$/gm)].map(([, name, json]) => [
    name,
    JSON.parse(json),
  ])
  assert.equal(rows.length, 5)
  for (const [name, input] of rows) await tools((row) => row)[name].execute(input)
  const recipe = [['add', 'p', 'script', { js: 'export default ()=>({})' }]]
  const { mm_query } = tools(() => recipe)
  assert.equal((await mm_query.execute({ op: 'recipe' })).tuples, 1)
  assert.deepEqual(await mm_query.execute({ op: 'recipe', inline: true }), recipe)
})

test('game export ships the selected runtime and refuses model-only settings', async (t) => {
  const { unzipSync } = await import('three/addons/libs/fflate.module.js')
  const { decodeGame } = await import('../src/runtime/package.js')
  t.mock.method(globalThis, 'fetch', async (path) => new Response('data for ' + path))
  let archive
  const source = 'export default () => ({}) // </script>'
  const { mm_export: x } = tools(
    (msg) => {
      assert.deepEqual(msg, ['file', 'game'])
      const modules = { behaviors: [{ js: source }] }
      return { version: 1, images: new Map(), source, defs: new Map([['A', { modules }]]) }
    },
    (name, file) => {
      archive = file
    },
  )
  await assert.rejects(x.execute({ format: 'game', lods: 2 }), /asset settings/)
  await assert.rejects(x.execute({ format: 'glb', compact: false }), /compact requires recipe/)
  const result = await x.execute({ format: 'game', name: 'Bay' })
  assert.equal(result.downloadRequested, 'Bay.zip')
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()))
  assert.ok(files['slopstudio-runtime.js'] && files['slopstudio-player.js'])
  assert.ok(!new TextDecoder().decode(files['index.html']).includes(source))
  assert.match(new TextDecoder().decode(files['index.html']), /const mode='sandbox'/)
  assert.equal((await decodeGame(files['game.bin'])).source, source)
})
