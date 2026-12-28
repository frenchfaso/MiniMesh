import { defineConfig } from 'vite'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, unlinkSync, lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
export default defineConfig({
  base: './',
  server: { strictPort: true },
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  plugins: [
    {
      name: 'agent-guide',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'minimesh.md',
          source: readFileSync('minimesh.md'),
        })
      },
    },
    {
      name: 'minimesh-local-bridge',
      configureServer(server) {
        const path = resolve('.minimesh.sock')
        const clients = new Map(),
          pending = new Map()
        server.ws.on('mm:ready', ({ id }, client) => {
          clients.set(id, client)
          client.socket.once('close', () => {
            if (clients.get(id) === client) clients.delete(id)
          })
        })
        server.ws.on('mm:reply', ({ key, result }, client) => {
          const p = pending.get(key)
          if (p && client === p.client) p.send(result)
        })
        const ipc = createServer((s) => {
          s.setEncoding('utf8')
          let buf = ''
          s.on('error', () => {})
          s.on('data', (data) => {
            buf += data
            if (buf.length > 36 * 1024 * 1024) return s.destroy()
            if (!data.includes('\n')) return
            try {
              const { tab, msg, assets } = JSON.parse(buf)
              if (msg === 'tabs') return s.end(JSON.stringify([...clients.keys()]))
              const client = tab
                ? clients.get(tab)
                : clients.size === 1
                  ? [...clients.values()][0]
                  : null
              if (!client)
                return s.end(
                  JSON.stringify({
                    error: clients.size
                      ? 'Specify --tab ID: ' + [...clients.keys()].join(' ')
                      : 'Open the MiniMesh preview first',
                  }),
                )
              const key = randomUUID(),
                send = (r) => {
                  clearTimeout(timer)
                  pending.delete(key)
                  s.end(JSON.stringify(r))
                }
              const timer = setTimeout(
                () => send({ error: 'Preview timeout. Check state before retrying.' }),
                30000,
              )
              pending.set(key, { client, send })
              client.send('mm:command', { key, msg, assets })
            } catch {
              s.end('{"error":"Invalid request"}')
            }
          })
        })
        ipc.on('error', (e) => console.warn('MiniMesh bridge:', e.message))
        server.httpServer.once('listening', () => {
          if (existsSync(path)) {
            if (!lstatSync(path).isSocket()) return
            unlinkSync(path)
          }
          ipc.listen(path, () => chmodSync(path, 0o600))
        })
        server.httpServer.once('close', () => {
          if (ipc.listening) ipc.close()
        })
      },
    },
  ],
})
