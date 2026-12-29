import { runtime } from './tools/runtime.js'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { bridge } from './tools/bridge.js'

const files = {
  'FAST-PNG-LICENSE.txt': ['node_modules/fast-png/LICENSE', 'text/plain'],
  'IOBUFFER-LICENSE.txt': ['node_modules/iobuffer/LICENSE', 'text/plain'],
  'FFLATE-LICENSE.txt': ['docs/fflate-license.txt', 'text/plain'],
  'XATLAS-LICENSE.txt': ['node_modules/xatlas-wasm/LICENSE', 'text/plain'],
  'XATLAS-NOTICE.txt': ['node_modules/xatlas-wasm/NOTICE', 'text/plain'],
  'BVH-LICENSE.txt': ['node_modules/three-mesh-bvh/LICENSE', 'text/plain'],
  'slopstudio.md': ['docs/slopstudio.md', 'text/markdown'],
  'LICENSE.txt': ['LICENSE', 'text/plain'],
  'THREE-LICENSE.txt': ['node_modules/three/LICENSE', 'text/plain'],
  'MESHOPTIMIZER-LICENSE.txt': ['docs/meshoptimizer-license.txt', 'text/plain'],
  'GAMEPAD-LICENSES.txt': ['docs/gamepad-licenses.txt', 'text/plain'],
}

export default defineConfig({
  root: 'src',
  base: './',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Keep the renderer cacheable across releases of the editor.
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'three', test: /node_modules\/three\/build\// }] },
      },
    },
  },
  optimizeDeps: { exclude: ['xatlas-wasm'] },
  server: { strictPort: true },
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  plugins: [
    bridge,
    runtime(),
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
