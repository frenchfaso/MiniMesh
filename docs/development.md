# Working with MiniMesh

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite in your agent's integrated browser. A blank workspace is expected. To test the WebGL2 fallback, append `?webgl` to the URL in a fresh tab.

## Inspect the scene

Drag in perspective to orbit. Drag in an orthographic view to pan. Middle or right drag pans in any view. Shift-drag pans in perspective. Scroll to zoom. Orthographic pan and zoom stay linked. Drag the dividers to resize quadrants. Double-click a view to maximize or restore it.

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
| `Shift+arrows` | Orbit in perspective |

## Play Mode

With a character and animation clips loaded, press **Enter**, press **Start** on a standard gamepad, or click the gamepad icon. Focus the tab and press a controller button to let the browser detect it. Press **Esc** to return to your original view. The preview treats the scene as one character and works best with in-place clips.

| Gamepad | Keyboard or mouse | Action |
| --- | --- | --- |
| Left stick / D-pad | WASD | Walk, run at full stick deflection |
| Right stick | Drag | Orbit the follow camera |
| RT / LT | Shift / C | Sprint / slow motion |
| A / B / X / Y | Space / K / J / L | Jump / dodge / attack / interact |
| LB / RB | Q / E | Try the previous or next clip |

Actions depend on available clips. With Idle, Walk and Wave, press A or Space to wave. See [playback](minimesh.md#playback) for custom bindings.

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
