import { build } from 'vite'

// The sandbox cannot load relative imports. Keep both pieces independent of
// the editor's dependency graph, even on the development server.
const entries = {
  'slopstudio-runtime.js': ['worker', 'iife'],
  'slopstudio-player.js': ['standalone', 'es'],
}
async function bundle([entry, format]) {
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
    build: {
      rolldownOptions: { output: { codeSplitting: false } },
      write: false,
      target: 'es2022',
      lib: { name: 'SlopStudioRuntime', entry: 'src/runtime/' + entry + '.js', formats: [format] },
    },
  })
  const chunks = [result].flat().flatMap((o) => o.output)
  if (chunks.length !== 1 || !chunks[0].code) throw Error('Runtime bundles must be self-contained')
  return chunks[0].code
}
export function runtime() {
  return {
    name: 'slopstudio-runtime',
    configureServer(server) {
      for (const [file, entry] of Object.entries(entries)) {
        let cached
        server.watcher.on('change', () => {
          cached = null
        })
        server.middlewares.use('/' + file, async (req, res, next) => {
          try {
            res.setHeader('Content-Type', 'text/javascript')
            res.end(await (cached ??= bundle(entry)))
          } catch (e) {
            cached = null
            next(e)
          }
        })
      }
    },
    async generateBundle() {
      for (const [fileName, entry] of Object.entries(entries))
        this.emitFile({ type: 'asset', fileName, source: await bundle(entry) })
    },
  }
}
