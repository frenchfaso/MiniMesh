# Working with SlopStudio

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
| `B` | Browse assets, filter by type and search by name |
| `Z`, `W` | Cycle lit, wireframe and clay, or toggle wire overlay |
| `G`, `Shift+G` | Toggle grids or axis gizmos |
| `Space`, `Esc` | Maximize or restore the hovered view, or exit a single view |
| `1`–`4`, `0` | Perspective, front, top, left, or quad |
| `F`, `R` | Frame geometry, or restore four equal views and reset cameras |
| `Page Up`, `Page Down` | Resize the hovered quadrant |
| `+`, `-`, arrows | Zoom or pan under the pointer |
| `Shift+arrows` | Orbit in perspective |

## SlopStudio Runtime

Test default Play and review any JS behaviors before distributing them. Use `mm_export({"format":"game","name":"Demo"})`. Extract Demo.zip and serve the folder over HTTPS or localhost. The archive includes the game code and assets, so check that you can share them. Keep the license files with the build. Keep a separate .slopstudio project for editing.

The exported page loads `slopstudio-player.js`. For a custom page in the same folder, size a canvas with CSS and call `play(canvas, onExit)` from a user gesture. It returns a stop function. For custom input, `launchGame(canvas, bytes, {onError})` takes ownership of a Uint8Array containing game.bin. Call `run.tick(seconds, standardGamepad, keyboardCodes, [dragX, dragY], zoom)` once per animation frame. Drag is in radians. All arguments after seconds are optional. Inspect `run.info`, await `run.query(["components","player"])` or call `run.stop()`. Serve matching versions of both bundles and game.bin together.

Editor Play and standalone games run the same `slopstudio-runtime.js` worker. The editor picks the mode from the current project's active scripts. Built-in scenes use a same-origin worker (`native`) that rejects custom JS. By default, scripts run in an opaque sandbox with network access blocked. Use the shield beside Play to **Trust project** once. The decision is stored in this browser by project name and shared across tabs on the same origin and storage partition. It persists across reloads until **Revoke trust** or clearing site data. The unnamed library grant lasts only in this tab until reload.

Trust covers all current and future project scripts, including edits by other agents and code you import. These scripts can access the network and read, change or delete every project's data on this origin. Use a separate restricted project for unfamiliar code. Changing libraries leaves open scripts attached to their original project. WebMCP can inspect permissions but cannot grant project trust. Restricted projects keep the per-source sandbox review flow.

Standalone pages choose `native` for games without JS and `sandbox` for scripted games. To ship reviewed JS with WebGPU, host on a dedicated origin separate from the editor and set `const mode='trusted'` in the exported index.html. Custom hosts can pass `{mode}` to play as the third argument or to launchGame in its options. Both default to sandbox. Native and trusted workers try WebGPU with WebGL2 fallback. Check `run.info.mode` and `run.info.backend` after startup.

The worker owns the active Three.js scene, controller, scripts, animation and OffscreenCanvas renderer. The host forwards input and presents transferred frames with one in flight. Shipping builds transfer the compressed game once. Editor Play skips compression, copies reachable buffers once and pauses editor rendering. Authoring data stays in memory so Esc and worker failures can restore the scene. The standalone build contains no editor, project database or WebMCP bridge. It requires OffscreenCanvas, ImageBitmap rendering and WebGPU or WebGL2.

## Play Mode

With a character and animation clips loaded, press **Enter**, press **Start** on a supported gamepad, or click Play. A terrain can also be explored without a character. Focus the tab and press a controller button to let the browser detect it. Press **Esc** to return to your original view. Leaving the gym stops playback and restores the modeling pose. The course exists only during the test, so it never affects editor framing. A standalone character uses in-place clips. A composed level moves only the player subtree.

### Scenes and controllers

A project stores named definitions in one recipe. Switch with `scene`, reuse with `instance` and inspect with `tree`. The active definition expands into Three.js groups. Instances share source geometry and materials while keeping their own rigs and transforms. Play Mode resets movement and signal effects on exit. Save the complete recipe before reloading. Switch to a model definition for GLB or glTF.

Use [scenes](slopstudio.md#scenes) and [nodes](slopstudio.md#nodes) for examples. The four presets expand into ordinary components. One player can control a level. Third person requires an animated SlopStudio character. First person also works on an empty node. The car uses arcade steering and the gym's collision solver. Free flight ignores obstacles.

To extend a controller, replace a component or attach a child pivot, trigger or signal through WebMCP. To implement a new behavior in source, define its parameters in `src/scene/nodes.js`, compose it in `src/scene/runtime.js` and connect its simulation in `src/runtime/player.js`. Keep device profiles separate from movement rules. Cover defaults, overrides, reset and recipe replay in tests.

### Third-person controls

Play Mode uses one third-person layout based on The Witcher 3. The gym and the empty stage share it. The same physical positions perform the same actions across controllers, even when the button labels differ.

Move relative to the camera. Push lightly to walk and farther to run. Pull back to turn and approach the camera. Hold focus to face away from the camera while strafing, backpedaling or dodging. SlopStudio uses focus to test combat movement without a target.

| Action | Position | Xbox | PlayStation | 8BitDo Lite 2 | Keyboard / mouse |
| --- | --- | --- | --- | --- | --- |
| Move | Left stick | LS | LS | LS | WASD |
| Orbit | Right stick | RS | RS | RS | Drag |
| Run at top speed | Full tilt | LS | LS | LS | Shift + WASD |
| Interact at rest | South | A | × | B | E |
| Jump or climb | East | B | ○ | A | Space or V |
| Focus | Hold left trigger | LT | L2 | ZL | F |
| Dodge | Focus + east | LT + B | L2 + ○ | ZL + A | K |
| Fast / strong attack | West / north | X / Y | □ / △ | Y / X | J / L |
| Grab in midair | Hold north | Y | △ | X | L |
| Slow motion | Right trigger | RT | R2 | ZR | C |
| Previous / next clip | Shoulders | LB / RB | L1 / R1 | L / R | [ / ] |
| Next lane | Select if mapped | View | Share / Create | − | T |
| Toggle Play Mode | Start | Menu | Options | + | Enter |

Approach a step, narrow barrier or platform head-on for automatic traversal. Jump toward a high ledge and keep moving forward to climb. Center the stick to hang or pull back to drop. For manual grip hold north in the air, then release to drop or jump again to climb.

For a high drop, select the drop lane and run forward. With a RollLand clip and sufficient speed the motor checks the entire landing path before committing to a shoulder roll. Low momentum or an obstruction keeps the regular impact recovery.

The reusable `CharacterMotor` in `src/animation/motor.js` takes a course with axis-aligned blocks (`x, z, width, depth, height` in body heights), optional limits and a stair flight. `Gym` supplies the example course and spawn points. The motor selects the action from obstacle height, width and clearance. Play Mode samples clips against progress through that action, descent speed or landing impact. It adjusts compatible biped rigs for stance, slopes, stairs and ledges. Clips are exportable. Course geometry and runtime corrections stay out of GLB and glTF exports.

Use `["controller",{"gym":false}]` for an empty stage. See [controller](slopstudio.md#controller) for clip and speed overrides.

### Controller mappings

Standard controllers use the browser layout directly. For unmapped devices, SlopStudio loads a local catalog once and caches the result for each device shape. Run `./mm gamepads` to see the selected index, raw inputs, profile and any mismatch. The 8BitDo Lite 2 Bluetooth layout was measured on macOS. Other browser-specific layouts and platform-specific SDL candidates come from [four pinned sources](gamepad-licenses.txt).

SDL numbering can differ from the browser even when control counts match. Treat SDL profiles as best effort. Unknown IDs, incompatible layouts and ambiguous matches fall back to keyboard controls. To add a verified exception, record the browser ID, button count, axes and physical controls, then add a narrow match in `src/viewport/pad-profiles.js` and a regression fixture.

Run `node tools/gamepads.js` to refresh the checked-in catalog and notices after reviewing source revisions. The generator alone needs network access. For offline regeneration pass a cache directory containing `owner/repo/filename` for each input and license. Tests and normal builds use the checked-in data.

## Save and reopen

Press **B** for read-only previews. Ask your agent to save to the local library and open by name. Library storage belongs to this browser profile and site. For backups or transfers, export a `.slopstudio` project with embedded assets. See the [library guide](slopstudio.md#library) for supported imports.

Use a **recipe** to keep the construction sequence as JSON. A recipe starts with a scene clear. Replay it in a fresh tab and keep any external image URLs available. References and preview settings are separate. GLB and glTF include geometry, materials, UVs, skins, morph targets and baked animation clips. Keep the editable recipe separately.

## Development

- `npm test` runs geometry, animation, export round-trip, command, documentation and WebMCP tests.
- `npm run build` creates a static app in `dist/`. Serve it over HTTPS or loopback HTTP. Only the Vite development server provides the local CLI bridge.
- `./mm help` lists [guide topics](slopstudio.md). Try `./mm help --search bend a tail` and `./mm help --commands edit get` for the same results as mm_help. Help works offline. Other CLI commands use a local Unix socket.
- Keep generated assets and personal recipes in `outputs/` or `work/`. Both directories are ignored by Git.

### Release checks

After a clean `npm ci`, run the tests and build, then use `npm exec -- vite preview` to test the static site. Use a fresh project for these checks.

1. In two tabs on the same origin, query `start` and follow the [parallel example](slopstudio.md#team_example). Check the live draft in **B** and the saved revision in `tree.links`.
2. Run Play on a terrain. Save a changed prefab in the second tab. The running game keeps its version. After **Esc**, check the new revision, save the level and reopen it.
3. Check `playback` after startup. Try a native scene, the [script example](slopstudio.md#scripts) without project trust, and the WebGL2 fallback. Stop and restart each. Check the console and the restored editor view.
4. Export a game ZIP. Serve the extracted folder separately, press Play and return with **Esc**. Reopen an editable archive and compare scene counts. For character changes, load an exported animated GLB and check the clips.

## Layout

- `src/api/` contains the command vocabulary and WebMCP tools.
- `src/model/` owns geometry, materials, UVs, metrics and history.
- `src/animation/` compiles rigs and clips, solves poses and bakes animation tracks.
- `src/scene/` composes reusable scenes, nodes and behaviors.
- `src/assets/` manages projects, imports, linked assets and game exports.
- `src/terrain/` builds heightfields, surface layers and terrain queries.
- `src/runtime/` runs the game in a worker for editor Play and standalone builds.
- `src/viewport/` renders views and handles camera controls and references.
- `src/main.js` dispatches commands from WebMCP, JavaScript and the development bridge.
- `docs/slopstudio.md` powers both in-app help and the hosted agent guide.
- `tools/bridge.js` connects the local `./mm` CLI to the Vite development server.
- `tests/` includes executable examples from the agent guide.

## Deploy

Every push to `main` runs the tests and verifies the production build. GitHub Actions deploys only `dist/` to [GitHub Pages](https://frenchfaso.github.io/SlopStudio/). Pull requests run the same checks without publishing.

To verify a deployment, open a fresh tab, discover WebMCP tools and call `mm_query` with `{"op":"start"}`. Try `mm_help({"search":"bend a dinosaur tail"})` and follow a topic. The [hosted agent guide](https://frenchfaso.github.io/SlopStudio/slopstudio.md) should match `docs/slopstudio.md`.

## Game assets

Use `asset` on a model definition to build shared render geometry for its instances. No extra LODs are generated unless you request them. For a one-off file, use the same options on `mm_export`. See [Export](slopstudio.md#export).

The worker runs Three.js's bundled meshoptimizer after subdivision, UV projection, skin binding and morph setup. It reduces each level from full detail, remaps all attributes together, and keeps each surface separate. The first level has a hard model-wide triangle cap. Later levels target half the previous count. A failed build leaves the current model and undo cursor intact. The simplifier's error score is a heuristic. Check silhouettes, UVs and extreme poses at the intended screen size.

Instances select a shared level by projected rest size using the first visible camera. A small hysteresis band prevents flicker. Editor queries use the full source. GLB and glTF store requested alternatives via [MSFT_lod](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Vendor/MSFT_lod/README.md). Reader support varies. LOD0 is the default scene.

## Texture baking

`src/surface/` evaluates material layers and calibrated projections in model rest space. The preview uses 512 px for surfaces with generated maps. An explicit `textures` size packs all model surfaces into a shared atlas. Source UVs remain available for sampling. Named sheet cells are cropped on demand and share decoded images through history. Recipes replace repeated embedded bitmaps with one atlas declaration per bitmap. A worker retains the last bake for two idle minutes. Each new job compares rest geometry and transforms for all occluders, reuses charts when compatible, then shades only changed surfaces and refreshes padding. The asset summary reports this count as `baked`.

The worker uses xatlas (WASM) to unwrap the optimized base mesh and three-mesh-bvh to find the nearest high-resolution surface, test projection visibility and sample ambient occlusion. Normal transfer uses the original part. AO and projection occluders include the entire model. Inspect thin shells and moving contacts where a nearest point or a static shadow can be misleading. Keep an unlit color source and prefer supplied data maps over estimates from color.

The browser bakes base color, tangent-space normals, packed ORM and optional emission into ordinary textures. UV splits copy skin and morph data. With baking enabled, the simplified base and its new UVs become the input for every explicitly requested lower level. The recipe retains the editable instructions. Drop local images into the tab, then query `images`. The built site needs no file server beyond its static host.

### Texture workflow smoke test

Open a fresh tab. Import an aligned color, OpenGL normal, roughness and metalness sheet together through the agent file transfer described in the library guide. Use WebMCP help topic `pbr` with the IDs from `images`. Apply a cell to a beveled box and project a different cell onto its front. Compare metalness and normal views, rotate the inspect environment and run `check`. Verify undo, redo, recipe replay and a textured GLB. Keep test images and exports outside Git.
