# Working with MiniMesh

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite in your agent's integrated browser. A blank workspace is expected. To test the WebGL2 fallback, append `?webgl` to the URL in a fresh tab.

## Inspect the scene

Drag in perspective to orbit. Drag in an orthographic view to pan. Middle or right drag pans in any view. Scroll to zoom. Orthographic pan and zoom stay linked. Drag the dividers to resize quadrants. Double-click a view to maximize or restore it.

Drag three fingers together in one view to pan when the browser reports individual touch contacts. Desktop trackpads often send a single mouse drag. On macOS, enable [three-finger drag](https://support.apple.com/en-us/102341) and press **P** in MiniMesh to pan in perspective. A move cursor indicates pan mode. Press **P** again to restore orbit, or hold **Shift** during a drag to temporarily swap actions. Orthographic views already pan on primary drag. Gestures reserved by the operating system stay with the system.

| Keys | Action |
| --- | --- |
| `?` | Show shortcuts |
| `Z`, `W` | Cycle lit, wireframe and clay, or toggle wire overlay |
| `G`, `Shift+G` | Toggle grids or axis gizmos |
| `Space`, `Esc` | Maximize or restore the hovered view, or exit a single view |
| `1`–`4`, `0` | Perspective, front, top, left, or quad |
| `F`, `R` | Frame geometry, or restore four equal views and reset cameras |
| `Page Up`, `Page Down` | Resize the hovered quadrant |
| `+`, `-`, arrows | Zoom or pan under the pointer |
| `P` | Toggle perspective drag between orbit and pan |
| `Shift+arrows` | Orbit in perspective |

## Save and reopen

Ask the agent to export a **recipe** to continue editing later. A recipe starts with a scene clear. Replay it in a fresh tab and keep any external image URLs available. References and preview settings are separate. GLB and glTF include geometry, materials, UVs, skins, morph targets and baked animation clips. Keep the editable recipe separately.

## Development

- `npm test` runs geometry, animation, export round-trip, command, documentation and WebMCP tests.
- `npm run build` creates a static app in `dist/`. Serve it over HTTPS or loopback HTTP. Only the Vite development server provides the local CLI bridge.
- `./mm help` prints CLI usage and available guide topics without a running server. The CLI uses a local Unix socket.
- Keep generated assets and personal recipes in `outputs/` or `work/`. Both directories are ignored by Git.

## Layout

- `src/api/` contains the command vocabulary and WebMCP tools.
- `src/model/` owns geometry, materials, UVs, metrics and history.
- `src/animation/` compiles rigs and clips, solves poses and bakes animation tracks.
- `src/viewport/` renders views and handles camera controls and references.
- `src/main.js` dispatches commands from WebMCP, JavaScript and the development bridge.
- `docs/minimesh.md` powers both in-app help and the hosted agent guide.
- `tools/bridge.js` connects the local `./mm` CLI to the Vite development server.
- `tests/` includes executable examples from the agent guide.

## Deploy

Every push to `main` runs the tests and verifies the production build. GitHub Actions deploys only `dist/` to [GitHub Pages](https://frenchfaso.github.io/MiniMesh/). Pull requests run the same checks without publishing.

To verify a deployment, open a fresh tab, discover WebMCP tools and call `mm_query` with `{"op":"start"}`. The [hosted agent guide](https://frenchfaso.github.io/MiniMesh/minimesh.md) should match `docs/minimesh.md`.
