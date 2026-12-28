# MiniMesh · agent quick reference

## Start

Prefer WebMCP in the current MiniMesh tab. Discover tools in that document and use the exact returned names (some harnesses append IDs). Rediscover after navigation. A fresh tab starts empty.

- Inspect first with `mm_query({"op":"status"})`. Need a modeling strategy? Ask `mm_query({"op":"help","topic":"techniques"})` or jump to `robot`, `profiles`, `organic`, `hard_surface` or `subdivision`. For syntax use `basics`, `meta`, `mesh`, `transform`, `view`, `refs` or `export`. See also `examples` and `fallback`.
- `mm_exec({"commands":[["sphere","body"],["frame"]]})` creates a field and frames it. Always nest tuples in an array. One batch per pass, one geometry undo, compact counts. Invalid geometry aborts the pass. Run `[["undo"]]` or `[["redo"]]` alone.
- `mm_view({"commands":[["view","quad",true]]})` controls the preview. Take a screenshot of the same tab. Check perspective/front above top/left. Fix silhouette, gaps and alignment by ID. Keep framing stable.
- `mm_query({"op":"stats","top":3})` shows geometry totals and the three most expensive surfaces. See `stats` for single parts.
- Use `materials` for shared PBR finishes and `textures` for automatic UV mapping. Send these tuples through `mm_exec` in the same batch as modeling.
- `mm_export({"format":"glb","name":"Model"})` requests a browser download. Save before reload. No autosave.

## Techniques

Choose per part. Fetch only the relevant topic with `mm_query({"op":"help","topic":"profiles"})`, replacing `profiles` as needed. Each of the first five topics includes an `mm_exec` input for an empty scene.

| Goal | Start with | Topic |
|---|---|---|
| Robot, articulated toy, T-pose | Separate mesh IDs, joint spheres, mirror finished parts | `robot` |
| Tapered torso, boot, bottle, cuff | Cylinder, extrude and resize cap at silhouette changes | `profiles` |
| Soft creature, branching forms, recessed eyes | Overlapping positive fields and small subtractive fields | `organic` |
| Helmet, casing, vent, panel | Beveled box, separate trim, array for repeats | `hard_surface` |
| Smooth curves, preserve rims, reduce triangles | Compare Catmull–Clark levels and adjust the cage | `subdivision` |
| Soft body with rigid accessories | Meta body and independent polygon pieces | `examples` |
| Character sheet | Align front and side first, check depth from top, lock framing | `refs` |
| Triangle budget | Rank surfaces, test one lower subdivision level and compare screenshots | `stats` |
| Paint, metal, glass-like opacity, glowing features | Name a finish, assign it to multiple IDs | `materials` |
| Printed panels, tiles, wraps and PBR images | Apply a bitmap and choose an automatic projection | `textures` |

Spend commands where the silhouette changes. Block out the largest shapes, check a screenshot, then add joints and details. Fix proportions with `set`, then face or edge selections. Use individual vertex edits only for residual contour errors. Compare front for width, left for depth, top for offsets. Inspect the back with `camera` before export.

## Robot

For a robot in a T-pose, put the centerline at X=0. Match head, torso and hip heights to the front view. Use `profiles` for tapered limbs and `hard_surface` for the helmet. Give every moving part its own mesh ID. Leave a visible joint between shells. Check the side view for gaps or buried joints. MiniMesh exports separate parts without bones or skinning.

Example shoulder and upper arm pair. A cylinder runs along local Y, so rotate Z by −90° for +X. Finish one side before mirroring across world X. Copies are independent. If the source changes, update both sides or delete and mirror the copy again. For smoothing see `subdivision`.

```json
{"commands":[["mesh","chest","box",null,[0.65,0.8,0.48]],["bev",".",0.28],["sub",".",2],["mesh","joint_L","sphere",[0.78,0.5,0],0.23],["sub",".",1],["mesh","arm_L","cylinder",[1.37,0.5,0],[0.2,0.43,0.2],[0,0,-90]],["bev",".",0.12],["sub",".",1],["mirror","joint_L","joint_R"],["mirror","arm_L","arm_R"],["frame"]]}
```

## Profiles

For a bottle, shin or pear-shaped torso, use the fewest rings that capture the outline. A mesh cylinder starts at local Y=−1 and ends at +1. Face 0 is the bottom, 1 the top. Extrude face 1 by the next height difference, then edit that same cap. X and Z scales are **new radius / previous radius** per axis. Offset the cap in Z for a projecting toe. Object scale applies after editing. Close rings sharpen a shoulder, widely spaced rings soften it.

Example bottle. The neck radius goes from 1 to 0.4 and then stays constant. Add subdivision after shaping. If a rounded lip collapses, add a short extrusion near its rim before increasing subdivision.

```json
{"commands":[["mesh","bottle","cylinder"],["ex",".",1,0.15],["ex",".",1,0.55],["edit",".","face",1,null,null,[0.4,1,0.4]],["ex",".",1,0.6],["ex",".",1,0.08],["sub",".",2],["frame"]]}
```

## Organic

Use fields for a continuous skin. Overlap the large masses first, then tune the incoming field's blend width. If a seam must remain visible, use separate groups or a mesh. Cut recesses with a negative field in the same group. A cut must intersect the surface to show. It cannot cut a polygon mesh. Keep tiny hard details as independent meshes if sampling loses them.

Example creature head with fused ears and recessed eyes. The bare shape name creates a field. In a populated scene give all fields of this head their own group (see `meta`) to avoid merging with existing parts.

```json
{"commands":[["sphere","head",null,[1,0.9,0.85]],["sphere","ear",[0.73,0.68,0],0.38,0.2],["mirror","ear","earR"],["sphere","socket",[0.34,0.1,0.78],0.17,0.04,"-"],["mirror","socket","socketR"],["frame"]]}
```

## Hard_surface

For a rounded enclosure, start with a scaled mesh box. Bevel controls corner width, subdivision softens the transition. If edges pinch, reduce the bevel and inspect the cage. Use a second shallower box for a visor or raised panel. Check depth in the left view so the surfaces overlap slightly and never coincide. For low-poly parts skip subdivision.

Example casing with four raised ribs. An array includes the source. Finish its bevel before copying. Use `mirror` for opposing parts, `array` for equal spacing.

```json
{"commands":[["mesh","case","box",null,[1.3,0.8,0.55]],["bev",".",0.26],["sub",".",2],["mesh","rib","box",[-0.45,0,0.55],[0.07,0.4,0.055]],["bev",".",0.18],["sub",".",1],["array","rib",4,[0.3,0,0]],["frame"]]}
```

## Subdivision

`["sub",id,level]` sets the Catmull–Clark level on a closed polygon mesh. You can change it repeatedly. `get`, `edit`, `ex` and `bev` still use the original control cage. GLB/glTF bake the displayed surface. Meta fields have their own sampling grid and cannot use `sub`.

- **0** for flat facets or inspecting the cage. **1** for small round joints and early silhouette checks. **2** for prominent curved shells if the outline still shows facets. Reserve **3** for a close-up that visibly benefits. After the first pass each level quadruples the quad count. Check `mm_query({"op":"status"})` for scene triangles.
- If corners shrink or a rim melts away, reduce the level and improve the cage. Bevel the relevant edges on a box or add a short cap extrusion beside a cylinder rim. Check the smoothed outline against the sheet before mirroring. Higher levels cannot restore a missing crease.
- Try level 1 on eyes, ball joints and axles, level 2 on the helmet, visor and torso. Match the viewing distance and silhouette of your own asset.

Compare the same beveled cage at levels 0, 1 and 2 from left to right in front view.

```json
{"commands":[["mesh","flat","box",[-2.5,0,0]],["bev",".",0.35],["copy","flat","soft",[2.5,0,0]],["sub",".",1],["copy","soft","smooth",[2.5,0,0]],["sub",".",2],["frame"]]}
```

## Basics

Use `mm_exec` for all modeling tuples. Omit trailing defaults, use null to skip positions. Unique string IDs. Within a batch "." targets the last touched or created object. P = [x,y,z], S = scalar or triple, R = XYZ Euler degrees. Defaults P,R zero, S one. +Y up, +X right, +Z toward front viewer. Unit box spans −1…1. Cylinder/cone along Y, height 2, radius 1. Capsule radius .58, full height 2.7. Torus around Y, major/minor .72/.28.

Inspect with `mm_query`: `{"op":"list"}` returns IDs. `{"op":"get","id":"m"}` gives a summary. Add `"kind":"face","ids":[0,4]` to select rows. Kinds vertex, edge, face. Omit ids for all rows. Vertex rows give coordinates. Edge and face rows give vertex indices. First column is row ID.

## Stats

Use `mm_query`. For just object and triangle counts use `{"op":"status"}`. For detailed counts:

- `{"op":"stats"}` gives scene totals. `n` counts editable items (meshes + fields). `groups` counts field groups. `surfaces` counts rendered meshes including each nonempty group once.
- `{"op":"stats","id":"Helmet"}` gives one mesh with its current `sub` level. For a field ID the result describes the **entire fused group**, including its field count. Never add results for fields in the same group.
- `{"op":"stats","top":5}` adds up to five surfaces ranked by triangles. Use either `id` or `top`. Try lowering `sub` on a costly part, compare at target size and undo if the silhouette suffers.

`vertices` counts position entries in render buffers, `triangles` counts rendered triangles after subdivision or field extraction. `bounds` gives world [minXYZ,maxXYZ] rounded to five decimals, null for no surface. `cage` counts editable polygon vertices, edges and faces before subdivision, excluding fields. Guides and references are excluded from all counts.

## Meta

- Meta for organic shapes: `[shape,id,P,S,blend,sign,R,group]`. Shapes sphere, box, capsule, cylinder, cone, torus. Sphere S is radius. Each group (default "main") merges additions in order, then cuts with "-" fields. Blend is the incoming smooth-union/cut width in world units, default 0.4, zero sharp. The first positive field provides the seed. Use `["blend",id,width,sign]` to revise. Keep distant parts in separate groups, since each group shares a 76³ sampling grid. Features thinner than a few cells can vanish.

## Mesh

- Mesh for precise topology: `["mesh",id,shape,P,S,R]`. Shapes sphere, box, capsule, cylinder, cone, torus. Independent objects. Work in local coordinates **before** object scale. Box face IDs 0 front, 1 back, 2 left, 3 right, 4 top, 5 bottom.
- `["ex",id,faces,distance]` extrudes one region along its mean normal. Cap retains face IDs. `["edit",id,kind,ids,move,rotate,scale]` transforms unique vertices around selection center. Kind "vertex", "edge" or "face". IDs zero-based, integer or array.
- `["bev",id,width]` chamfers all edges. Append kind and IDs for selected vertices, edges or face borders. Start small, below half the shortest adjacent edge. Inspect IDs again after topology changes. Use simple closed cages, avoid intersecting cuts. `["sub",id,level]` Catmull–Clark 0–3, keeps cage editable. See `subdivision` for level selection and edge control.

## Transform

- Absolute `["set",id,P,S,R]` (null keeps value). Relative `["move",id,P]`, `["scale",id,S]`, `["rotate",id,R]`.
- `["copy",id,newId,offset]`, `["mirror",id,newId,"x"]` (world x/y/z plane), `["array",id,total,offset,rotationStep]` (includes original, copies id1, id2…). Copies are independent. `["del",id]` removes one, `["clear"]` removes all.

## Materials

Use `mm_exec`. Define or patch a shared MeshStandardMaterial with `["mat",name,"#rrggbb",roughness,metalness]` or `["mat",name,{...}]`. Names are separate from object IDs. A definition leaves the current object "." unchanged.

```json
{"commands":[["mesh","shell","box"],["bev",".",0.24],["sub",".",2],["mat","enamel","#ed6516",0.28,0.12],["paint",".","enamel"],["mesh","lamp","sphere",[0,0,1],0.25],["mat","led",{"color":"#55edde","emissive":"#22daca","emissiveIntensity":1.2}],["paint",".","led"],["frame"]]}
```

- Keys: color (sRGB #rrggbb, default white), roughness (0 glossy to 1 matte, default 0.5), metalness (0 dielectric to 1 metal, default 0), opacity (0–1, default 1), emissive (hex, default black), emissiveIntensity (nonnegative, default 1). Opacity uses alpha blending. Emission affects the surface itself. Try roughness 0.25 for enamel, 0.7 for rubber or 0.32 with metalness 1 for brushed metal.
- `["paint",["armL","armR"],"enamel"]` accepts one ID, an array of IDs, "." or "*" for all current objects. Copy, mirror and array inherit assignments. A field ID targets its whole fused group, including later additions. Separate groups for distinct finishes.
- `["mat","enamel",{"roughness":0.4}]` updates all users. Null resets a property. `["paint","shell",null]` detaches the named finish. `["mat","enamel",null]` deletes an unused definition. Clear resets the palette.
- `mm_query({"op":"materials"})` lists definitions. Add `"id":"shell"` to see the assignment, explicit properties, map override and UV settings. Embedded data appears as "embedded". Preview lighting and wireframe/x-ray stay out of exports.

## Textures

For a quick color image use `mm_exec({"commands":[["map","panel","/art.png","xy"]]})`. Omit projection to keep current UV settings (default box). Base color multiplies the image, so use white for accurate color. `["map","panel",null]` removes the override and reveals any named material map.

- `["map",target,url,projection,repeat,offset,degrees]` and `["uv",target,projection,repeat,offset,degrees]` use the same targets as paint. One UV set for all maps on each mesh or fused group. Example `["uv","barrel","cylinder",[3,1],[0.25,0],90]`. Nonzero repeat is a scalar or [u,v] (default 1), offset defaults to [0,0]. UVs rotate about the center before repetition and offset. A negative repeat flips the axis.
- Use box for blocks, xy for front panels, xz for floors, zy for side prints, sphere for balls or cylinder for Y-axis wraps. Sphere and cylinder put the seam at −Z. Coordinates follow final local bounds before object transforms, or group bounds for fields. Projected UVs may overlap. Use a separate thin panel for a single printed face. Check seams after reshaping.
- For a shared PBR set use `["mat","steel",{"map":"/base.png","normalMap":"/normal.png","roughnessMap":"/orm.png","metalnessMap":"/orm.png"}]` then `["paint","shell","steel"]`. Color map and emissiveMap use sRGB. Normal, green roughness and blue metalness use linear data. Map multipliers default to 1 and emissive defaults to white when its map is present. Use null to clear a map.
- Supply same-origin image URLs or raster data URLs. CLI disk images are embedded in recipes. URL recipes need their original assets. GLB/glTF embed images and UVs. Mapping seams can increase rendered vertices without changing the editable cage. A failed image aborts the batch.

## View

Send tuples as `mm_view({"commands":[...]})`. Run each of these alone: `["view","wide",true]` sets layout and optionally frames (quad, wide, perspective, front, top, left). `["camera",[5,3,7],[0,0,0],42]` sets eye, target and vertical FOV. `["guides",false]` hides grid and axis gizmos. Pass both flags to control them independently, e.g. `["guides",true,false]`. `["reset"]` resets cameras. `["frame",1.28]` fits geometry (margin 1–100).

Mouse navigation shares the same cameras. Drag to orbit in perspective or pan in an orthographic view. Right or middle drag pans, wheel zooms. Orthographic gestures stay linked. Drag quad dividers to resize. Double-click or use a corner button to maximize/restore. Esc leaves a single view. The reset arrow restores equal quadrants and frames the scene or references.

Keyboard (`?` for help) works across all views. Z cycles lit → wireframe → clay, W toggles edges over lit or clay, G toggles grids and Shift+G toggles axis gizmos. F frames geometry, R resets the layout and cameras. 1–4 select perspective/front/top/left, 0 returns to quad. Hover a viewport for Space (maximize/restore), PgUp/PgDn (resize quadrant), +/- (zoom), arrows (pan) and Shift+arrows (orbit perspective).

Batch the following with each other or reference settings:

- `["fitrefs",1.1]` frames references even without geometry. `["ortho",[0,1,0],7]` sets shared world target and visible height. `["zoom","ortho",2]` doubles magnification. `["pan","ortho",[0,0.4,0]]` moves the target up in world space. Individual views also accept local deltas e.g. `["pan","top",[0.1,0.2]]`. Geometry and reference always move together. Avoid a trailing frame while matching a sheet, as it reframes the model.
- `["shade","front","wireframe",0.45]` shows polygon edges after subdivision, or triangle edges on fields. Prefer `["shade","ortho","xray",0.2]` on dense fields (opacity per surface). `["shade","all","clay"]` uses neutral diffuse shading. `["shade","all","solid"]` restores lit materials. `["overlay","all",true]` adds visible edges to both solid and clay. Use false to remove. The flag persists through wireframe and xray. Targets front, top, left, perspective, ortho or all.
- `mm_query({"op":"refs"})` reports current calibration and shading. These display tuples can share a batch with geometry. They persist across geometry clear/undo but reset on reload. Keep the setup batch separately. References and preview shading never enter the recipe or glTF/GLB.

## Refs

Keep the perspective solid. Calibrate once in quad view. Pass the array as `commands` to mm_view. Use same-origin paths or raster data URLs. Browser tools cannot open arbitrary local paths. For files on disk use the CLI fallback.

Example for a 3072×1024 PNG with square front, left and top panels. The same image is sent and decoded once per batch.

```json
[
  ["ref","front","sheet.png",6,0.65,{"crop":[0,0,1024,1024]}],
  ["ref","left","sheet.png",6,0.65,{"crop":[1024,0,1024,1024]}],
  ["ref","top","sheet.png",6,0.65,{"crop":[2048,0,1024,1024]}],
  ["fitrefs"],["shade","ortho","xray",0.22]
]
```

- `["ref",view,path,height,opacity,options]`. CLI reads local PNG/JPEG/WebP/BMP (24 MiB combined). JS accepts same-origin paths or raster data URLs. Default height 6 world units, opacity 0.5. Crop [x,y,width,height] in source pixels from upper left, default full image. Aspect preserved. Height applies to the whole crop including padding.
- `["ref","left",{"center":[0,1],"flip":true,"layer":"front","opacity":0.35}]` patches only these fields without reloading. Center [right,up] in scene units defaults to [0,0]. Front uses X,Y. Left uses Z,Y. Top uses X,−Z. Flip mirrors horizontally. Layer "back" (default) or "front" draws behind or over the mesh. Opacity 0 hides it. `["ref","ortho",null]` unloads all.
- Align feet and eye line in front/left and shoulders in front/top before sculpting. For a character H units tall covering p pixels of a crop h pixels high, set height to H×h/p. Take a screenshot, correct center/height, then leave calibration fixed.

## Examples

Use the JSON arrays below as the commands field of mm_exec. Shell wrappers are for the CLI fallback.

In an empty scene, a smooth symmetric character with recessed eyes and a polygon base:

```sh
./mm '[["sphere","body",null,[1.15,1,1]],["sphere","head",[0,1.15,0],0.88,0.42],["capsule","ear",[0.47,2,0],0.54,0.24,"+",[0,0,-15]],["mirror","ear","earR"],["sphere","eye",[0.33,1.28,0.8],0.17,0.06,"-"],["mirror","eye","eyeR"],["mesh","base","box",[0,-1.2,0],[1.6,0.24,1.4]],["bev",".",0.15],["sub",".",2],["frame"]]'
```

In another empty scene, extrude a box, taper its top face and smooth the cage:

```sh
./mm '[["mesh","m","box",null,[1,0.55,0.7]],["ex",".",4,1.2],["edit",".","face",4,null,null,0.6],["bev",".",0.12],["sub",".",2],["frame"]]'
```

## Export

`mm_export({"format":"glb","name":"Model"})` requests a local browser download. Use glb for binary, gltf for self-contained glTF 2.0 JSON, recipe for editable JSON. Optional name is a filename stem. The reply contains filename and size, not the file. Verify the browser download. To get commands inline use `mm_query({"op":"recipe"})` and replay via mm_exec (starts with clear). Keep reference setup separately. Camera, guide and preview style settings are excluded.

## Fallback

If WebMCP isn't available, call `await window.mm(input)` from a JS integration or use the CLI with the dev server. The static build works without the CLI. Build with `npm ci` and `npm run build`, serve dist/ over HTTPS or loopback HTTP. For development run `npm run dev` and open its URL in the integrated browser.

- Run `./mm status` in the repo. For permission errors allow the local socket. With multiple previews use `./mm tabs` then `./mm --tab ID status`. IDs belong to MiniMesh.
- `./mm '[["sphere","body"],["frame"]]'` or stdin. `./mm list`, `./mm '["get","m","face",[0,4]]'`, `./mm refs`, `./mm undo`, `./mm redo`, `./mm reset`.
- `./mm stats`, `./mm '["stats","Helmet"]'`, `./mm '["stats",null,5]'`. JS accepts the same inputs.
- `./mm recipe > model.json`, `./mm < model.json`, `./mm gltf > model.gltf`, `./mm glb > model.glb`.
- CLI bitmap paths resolve from the working directory.
