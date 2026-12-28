import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { bridge } from './tools/bridge.js'

const files = {
  'minimesh.md': ['docs/minimesh.md', 'text/markdown'],
  'LICENSE.txt': ['LICENSE', 'text/plain'],
  'THREE-LICENSE.txt': ['node_modules/three/LICENSE', 'text/plain'],
  'GAMEPAD-LICENSES.txt': ['docs/gamepad-licenses.txt', 'text/plain'],
}

export default defineConfig({
  root: 'src',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { strictPort: true },
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  plugins: [
    bridge,
    {
      name: 'site-documents',
      configureServer(server) {
        for (const [file, [source, mime]] of Object.entries(files)) {
          server.middlewares.use('/' + file, (_req, res) => {
            res.setHeader('Content-Type', mime + '; charset=utf-8')
            res.end(readFileSync(source))
          })
        }
      },
      generateBundle() {
        for (const [fileName, [source]] of Object.entries(files)) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(source) })
        }
      },
    },
  ],
})
