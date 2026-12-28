# MiniMesh

MiniMesh is a browser-based 3D modeler for AI agents. An agent edits a scene through WebMCP and checks the result in four synchronized views. People can inspect the same model with the mouse and keyboard.

The renderer uses Three.js with WebGPU and a WebGL2 fallback. Each tab owns an independent, in-memory scene. Reloading the page clears it.

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite in your agent's integrated browser. A blank workspace is expected. To test the WebGL2 fallback, append `?webgl` to the URL in a fresh tab.

## Give the agent a task

> Use MiniMesh in this tab to model a rounded desk lamp. Inspect the scene first, keep the shade and base separate, and check the shape from all four views. Save the editable recipe and a GLB.

The [agent guide](minimesh.md) is available in the app through `mm_query`. Start with `{"op":"start"}`. MiniMesh exposes browser-native WebMCP tools. A separate MCP server is unnecessary. Hosts without WebMCP can use the JavaScript API or the local development CLI described in [Fallback](minimesh.md#fallback).

## Inspect the scene

Drag in perspective to orbit. Drag in an orthographic view to pan. Middle or right drag pans in any view. Scroll to zoom. Orthographic pan and zoom stay linked. Drag the dividers to resize quadrants. Double-click a view to maximize or restore it.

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

## Save and reopen

Ask the agent to export a **recipe** to continue editing later. A recipe starts with a scene clear. Replay it in a fresh tab and keep any external image URLs available. References and preview settings are separate. GLB and glTF bake the visible geometry, materials and UVs for other applications.

## Development

- `npm test` runs geometry, command, documentation and WebMCP tests.
- `npm run build` creates a static app in `dist/`. Serve it over HTTPS or loopback HTTP. Only the Vite development server provides the local CLI bridge.
- `./mm help` prints CLI usage and available guide topics without a running server. The CLI uses a local Unix socket.
- Keep generated assets and personal recipes in `outputs/` or `work/`. Both directories are ignored by Git.
