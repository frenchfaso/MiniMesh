# MiniMesh · agent quick reference

## Start

Discover tools on this tab. `mm_query({"op":"start"})` gives status and this map. If n > 0, list IDs first. Reload clears work. Ask `{"op":"help","topic":"mesh"}` for one topic.

| Topic | Operations |
| --- | --- |
| basics | mm_query status list get help start |
| meta | fuse sphere box capsule cylinder cone torus blend res freeze |
| mesh | mesh ex edit bev sub |
| transform | set move rotate scale copy mirror array del clear |
| materials | mat paint materials |
| textures | map uv |
| view | mm_view view camera guides reset frame shade overlay ortho pan zoom |
| refs | ref fitrefs refs |
| stats | stats |
| animation | clip keys drop bake unrig |
| rig | bone parent pivot autorig |
| poses | pose poses flip |
| ik | ik pole limit |
| constraints | lookat follow attach pin distance copyrot |
| deformation | skin weights morph |
| motion | sine spin bounce spring path mix walk reach grab |
| retarget | retarget |
| diagnostics | fix |
| playback | play seek pause stop sheet debug controller |
| export | mm_export recipe glb gltf |
| recovery | undo redo |

**First pass** · +Y up, +Z front, XYZ degrees. Unit box spans −1 to +1. Unique IDs. "." targets the last part in a batch. Empty scene example for `mm_exec`

```json
{"commands":[["mesh","shell","box",null,[1,0.65,0.5]],["bev",".",0.2],["sub",".",2],["frame"]]}
```

Batch one visual pass. Result {n,tri} counts editable items and triangles. Screenshot this tab. Compare perspective, front, top and left. Adjust by ID. Read `techniques` for workflow or `commands` for signatures. Check stats before export. Save recipe for edits and glb for delivery.

## Recovery

- An invalid tuple aborts the batch. `#3` means the third tuple including preview commands. Fix it and resend the complete failed batch. Undo would revert a previous success.
- A timeout has an unknown outcome. Check `mm_query({"op":"list"})` or `{"op":"get","id":"shell"}` before retrying. Repeating a relative edit can move a part twice.
- If a successful pass looks wrong, send `mm_exec({"commands":[["undo"]]})` alone. Redo works the same way. History tracks up to 48 model passes per tab. Edits to geometry, materials, UVs and motion share a history. A new successful edit discards redo. Preview changes and rejected batches leave history intact. Reload loses history.
- Read `undo` and `redo` in start or status before jumping several passes. `{"commands":[["undo",3]]}` goes back three passes in one rebuild. `{"commands":[["redo",3]]}` restores them. A multi-step request exceeding the available count fails without changes. A single step at the limit returns `applied:0`. Results include applied steps, remaining undo/redo counts, n and tri.
- If an ID is missing, check the tab, spelling and case. Query face IDs again after topology edits. A field cannot be beveled or subdivided. Use a mesh for those operations.
- If `n` is positive but `tri` is zero, check for a field group with only cuts or a cut that removed the entire surface. If triangles exist, inspect `{"op":"refs"}` for opacity, then frame the model unless matching a calibrated sheet.
- Avoid requesting the entire recipe for inspection. It can contain embedded bitmaps. Use list, get, stats or materials instead. Replay a recipe in a fresh tab because it begins with clear.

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
| Doors, props, rotating mechanisms | Set a pivot, then key one local axis | `animation` |
| Articulated character | Match joints, check bones, key poses | `rig` |
| Flexible body or expressions | Bind skin or define morph targets | `deformation` |
| Plant a foot or reach for an object | Use a target and pole | `ik` |
| In-place walk or idle | Generate the base cycle and add secondary movement | `motion` |
| Inspect timing and contacts | Compare a motion sheet, then check diagnostics | `playback` |

Spend commands where the silhouette changes. Block out the largest shapes, check a screenshot, then add joints and details. Fix proportions with `set`, then face or edge selections. Use individual vertex edits only for residual contour errors. Compare front for width, left for depth, top for offsets. Inspect the back with `camera` before export.

## Robot

For a robot in a T-pose, put the centerline at X=0. Match head, torso and hip heights to the front view. Use `profiles` for tapered limbs and `hard_surface` for the helmet. Give every moving part its own mesh ID. Leave a visible joint between shells. Check the side view for gaps or buried joints. Use the robot template in `rig` to animate separate shells.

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

Use `mm_query` with `{"op":"start"}` once for status and command discovery. Use `{"op":"status"}` for compact counts (`n` items, `tri` triangles), available undo and redo counts, layout, guides, renderer and WebMCP availability. Use `{"op":"help","topic":"mesh"}` to read one section.

Use `mm_exec` for all modeling tuples. Ask for the `commands` help topic for every signature. Omit trailing defaults, use null to skip positions. At most 256 items. Unique case-sensitive IDs of 1–60 letters (ASCII), digits, underscores, dots or hyphens. A single dot is reserved. Within a batch "." targets the last touched or created object. P = [x,y,z], S = scalar or triple, R = XYZ Euler degrees. Defaults P,R zero, S one. +Y up, +X right, +Z toward front viewer. Unit box spans −1…1. Cylinder/cone along Y, height 2, radius 1. Capsule radius .58, full height 2.7. Torus around Y, major/minor .72/.28.

Inspect with `mm_query`: `{"op":"list"}` returns IDs. `{"op":"get","id":"m"}` gives a summary. Add `"kind":"face","ids":[0,4]` to select rows. Kinds vertex, edge, face. Omit ids for all rows. Vertex rows give coordinates. Edge and face rows give vertex indices. First column is row ID.

## Stats

Use `mm_query`. For just object and triangle counts use `{"op":"status"}`. For detailed counts:

- `{"op":"stats"}` gives scene totals. `n` counts editable items (meshes + fields). `groups` counts field groups. `surfaces` counts rendered meshes including each nonempty group once.
- `{"op":"stats","id":"Helmet"}` gives one mesh with its current `sub` level. For a field ID the result describes the **entire fused group**, including its field count. Never add results for fields in the same group.
- `{"op":"stats","top":5}` adds up to five surfaces ranked by triangles. Use either `id` or `top`. Try lowering `sub` on a costly part, compare at target size and undo if the silhouette suffers.

`vertices` counts position entries in render buffers, `triangles` counts rendered triangles after subdivision or field extraction. `bounds` gives world [minXYZ,maxXYZ] rounded to five decimals, null for no surface. `cage` counts editable polygon vertices, edges and faces before subdivision, excluding fields. Guides and references are excluded from all counts.

## Meta

- Meta for organic shapes: `[shape,id,P,S,blend,sign,R,group]`. Shapes sphere, box, capsule, cylinder, cone, torus. Sphere S is radius. Each group (default "main") merges additions in order, then cuts with "-" fields. Blend is the incoming smooth-union/cut width in world units, default 0.4, zero sharp. The first positive field provides the seed. Use `["blend",id,width,sign]` to revise. Keep distant parts in separate groups, since each group shares a sampling grid (default 76³). Features thinner than a few cells can vanish.

- `["res","main",1]` sets the whole group to level 0–4 (32³, 64³, 96³, 128³, 192³). Use null for 76³. Set after the first field. Later fields in that group inherit it. Block out at 0–1, refine at 2, reserve 3–4 for close-ups. Sampling cost grows cubically. Inspect `{"op":"stats","id":"body"}` by field ID for resolution and triangle count. Set resolution before skin weights and morphs because vertex IDs change.
- `["freeze","main","shell"]` replaces the group including cuts with one editable triangle mesh. Output ID defaults to the group name. The mesh keeps its material, projection and world origin. Undo restores the fields. Freeze before rigging. For a first polygon pass try `[["res","main",0],["freeze","main","shell"]]` then query selected faces. High levels create dense cages and may exceed the subdivision budget. Keep fields live if you only need export or skinning.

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

For a quick color image use `mm_exec({"commands":[["map","panel","./art.png","xy"]]})`. Omit projection to keep current UV settings (default box). Base color multiplies the image, so use white for accurate color. `["map","panel",null]` removes the override and reveals any named material map.

- `["map",target,url,projection,repeat,offset,degrees]` and `["uv",target,projection,repeat,offset,degrees]` use the same targets as paint. One UV set for all maps on each mesh or fused group. Example `["uv","barrel","cylinder",[3,1],[0.25,0],90]`. Nonzero repeat is a scalar or [u,v] (default 1), offset defaults to [0,0]. UVs rotate about the center before repetition and offset. A negative repeat flips the axis.
- Use box for blocks, xy for front panels, xz for floors, zy for side prints, sphere for balls or cylinder for Y-axis wraps. Sphere and cylinder put the seam at −Z. Coordinates follow final local bounds before object transforms, or group bounds for fields. Projected UVs may overlap. Use a separate thin panel for a single printed face. Check seams after reshaping.
- For a shared PBR set use `["mat","steel",{"map":"./base.png","normalMap":"./normal.png","roughnessMap":"./orm.png","metalnessMap":"./orm.png"}]` then `["paint","shell","steel"]`. Color map and emissiveMap use sRGB. Normal, green roughness and blue metalness use linear data. Map multipliers default to 1 and emissive defaults to white when its map is present. Use null to clear a map.
- Supply same-origin image URLs or raster data URLs. CLI disk images are embedded in recipes. URL recipes need their original assets. GLB/glTF embed images and UVs. Mapping seams can increase rendered vertices without changing the editable cage. A failed image aborts the batch.

## View

Send tuples as `mm_view({"commands":[...]})`. Use view, camera, guides and reset individually. Frame can also end a batch. `["view","wide",true]` sets layout and optionally frames (quad, wide, perspective, front, top, left). `["camera",[5,3,7],[0,0,0],42]` sets eye, target and vertical FOV. `["guides",false]` hides grid and axis gizmos. Pass both flags to control them independently, e.g. `["guides",true,false]`. `["reset"]` resets cameras. `["frame",1.28]` fits geometry (margin 1–100).

Batch the following with each other or reference settings:

- `["fitrefs",1.1]` frames references even without geometry. `["ortho",[0,1,0],7]` sets shared world target and visible height. `["zoom","ortho",2]` doubles magnification. `["pan","ortho",[0,0.4,0]]` moves the target up in world space. Individual views also accept local deltas e.g. `["pan","top",[0.1,0.2]]`. Geometry and reference always move together. Avoid a trailing frame while matching a sheet, as it reframes the model.
- `["shade","front","wireframe",0.45]` shows polygon edges after subdivision, or triangle edges on fields. Prefer `["shade","ortho","xray",0.2]` on dense fields (opacity per surface). `["shade","all","clay"]` uses neutral diffuse shading. `["shade","all","solid"]` restores lit materials. `["overlay","all",true]` adds visible edges to both solid and clay. Use false to remove. The flag persists through wireframe and xray. Targets front, top, left, perspective, ortho or all.
- `mm_query({"op":"refs"})` reports current calibration and shading. These display tuples can share a batch with geometry. They persist across geometry clear/undo but reset on reload. Keep the setup batch separately. References and preview shading never enter the recipe or glTF/GLB.

## Refs

Keep the perspective solid. Calibrate once in quad view. Send this input to mm_view. Use same-origin paths or raster data URLs. Browser tools cannot open arbitrary local paths. For files on disk use the CLI fallback.

Example for a 3072×1024 PNG with square front, left and top panels. The same image is sent and decoded once per batch.

```json
{"commands":[
  ["ref","front","sheet.png",6,0.65,{"crop":[0,0,1024,1024]}],
  ["ref","left","sheet.png",6,0.65,{"crop":[1024,0,1024,1024]}],
  ["ref","top","sheet.png",6,0.65,{"crop":[2048,0,1024,1024]}],
  ["fitrefs"],["shade","ortho","xray",0.22]
]}
```

- `["ref",view,path,height,opacity,options]`. CLI reads local PNG/JPEG/WebP/BMP (24 MiB combined). JS accepts same-origin paths or raster data URLs. Default height 6 world units, opacity 0.5. Crop [x,y,width,height] in source pixels from upper left, default full image. Aspect preserved. Height applies to the whole crop including padding.
- `["ref","left",{"center":[0,1],"flip":true,"layer":"front","opacity":0.35}]` patches only these fields without reloading. Center [right,up] in scene units defaults to [0,0]. Front uses X,Y. Left uses Z,Y. Top uses X,−Z. Flip mirrors horizontally. Layer "back" (default) or "front" draws behind or over the mesh. Opacity 0 hides it. `["ref","ortho",null]` unloads all.
- Align feet and eye line in front/left and shoulders in front/top before sculpting. For a character H units tall covering p pixels of a crop h pixels high, set height to H×h/p. Take a screenshot, correct center/height, then leave calibration fixed.

## Animation

Use `mm_exec` for persistent edits. Use explicit IDs in motion commands, including `@main` for an entire default field group. Start with a hinge for a hard part, `rig` and `poses` for articulated characters or `deformation` for continuous skin. Try this in an empty tab.

```json
{"commands":[["mesh","bar","box",[1,0,0],[1,0.18,0.18]],["pivot","bar",[0,0,0]],["clip","Wave",2,"loop"],["keys","bar","rz",[[0,-30],[1,60],[2,-30]],"smooth"],["frame"]]}
```

- Send `mm_view({"commands":[["sheet","Wave",6,"front"]]})` and screenshot. Use `play` for timing. Query `{"op":"animation"}` for names or add `"clip":"Wave"` for its program.
- `["clip",name,seconds,"loop"|"once"]` creates or replaces and selects a clip (0.01–300 s, default once). `["clip",name]` selects for edits. Each clip starts at rest. `["drop",name]` deletes one. `["unrig"]` clears all motion, rigs, poses and deformation while retaining geometry. Undo restores the previous pass. Edits reset playback.
- `["keys",id,channel,[[seconds,value],...],ease?]` replaces a channel. Times increase within the clip. Ends hold. Ease is linear (default), smooth, smoother, in, out or step. Use null instead of rows to remove a track. Channels p, r, s take XYZ triples of local position offsets, rotation degrees and positive scale factors from rest. px, ry, sz etc. take scalars. m:name drives a morph weight. Avoid overlapping full and component tracks.
- `["bake",fps,tolerance?]` controls export for all clips. See `export`. For a broken loop, see `diagnostics`.

## Rig

Use `["pivot",id,worldXYZ]` for hinges. `["parent",idOrIds,parentOrNull]` preserves rest placement. Create joints in parent-first order with `["bone",id,parentOrNull,worldXYZ]`. Animate local rotations for FK. Query `{"op":"rig"}` for bones, parents, skins and morphs or include a node id to inspect its pivot and children. Keep IDs distinct across parts and joints.

For a T-pose facing +Z with left on +X try `["autorig","robot"]` on separate shells. Use Shoulder_L, Elbow_L, Wrist_L, Hip_L, Knee_L and Ankle_L centers and _R counterparts for precise joints. Other joints are estimated from bounds. Check with `["debug",{"bones":true}]`, then adjust with pivot or parent. If names collide use a prefix.

- Templates robot (rigid by default), humanoid, bird, quadruped and chain (skin by default). For flexible hoses, chain places count joints along the longest axis.
- Optional third argument `{"prefix":"a_","ids":["torso","hat"],"bind":"rigid","mapping":{"hat":"a_head"}}`. ids defaults to all surfaces. bind can be rigid, skin or none. mapping overrides rigid parenting. For chain, count is 2–64. Use prefixes and separate ids for multiple characters.

## Poses

Save reusable local offsets with `["pose","raise",{"arm_L":[0,0,50],"root":{"p":[0,0.1,0]}}]`. A triple means XYZ rotation in degrees. Objects accept p, r, s. `["flip","raise","other"]` mirrors X and swaps _L and _R. In a clip use `["poses",[[0,"raise"],[0.5,"other"],[1,"raise"]],"smooth"]`. Missing channels in the union return to rest. Poses expand to keys when applied. Reapply after editing a pose.

Query `{"op":"pose","id":"hand_L","clip":"Wave","time":0.5}` for world position and local offsets without moving the playhead. Omit id for all controls, or omit clip to inspect the displayed pose.

## IK

For planted hands or feet, give the chain root, descendant tip, target and optional bend pole. Targets and poles accept world XYZ or animated control IDs. Use one extra unparented bone as a moving target.

```json
{"commands":[["mesh","tool","box",[2,0,0],0.2],["bone","arm",null,[0,0,0]],["bone","elbow","arm",[1,0,0]],["bone","hand","elbow",[2,0,0]],["parent","tool","hand"],["clip","Touch",1],["reach","arm","hand",[1,1,0],[0,0,1]],["frame"]]}
```

`["ik","arm","hand","goal",[0,0,1]]` solves throughout the clip. `["pole","arm",[0,0,-1]]` overrides the bend. Two links use an analytic solution with pole. Longer chains use iterative CCD. `["limit","elbow","z",-90,15]` clamps a local angle after solving, which may move the tip off target. Check pose and diagnostics. Keep chain scales uniform.

## Constraints

Place rules before the first clip for global behavior or after selecting a clip for local behavior. Each layer evaluates rules in order then solves IK. Limits apply after IK. Attachments and grabs then follow the solved pose. Avoid circular dependencies.

- `["lookat",id,target]` aims +Z at a node or world point. `["pin",id,xyz]` locks world position.
- `["follow",id,target,offset?]` copies world position plus world offset. `["attach",id,target,offset?]` also follows orientation and uses a target-local offset. Use parent for permanent rigid links.
- `["distance",id,target,length]` sets world separation. `["copyrot",id,target,factor?]` copies local Euler angles times a factor (default 1). These targets are node IDs.

## Deformation

Finish topology, subdivision and UVs first. Vertex numbers refer to evaluated geometry, including seam duplicates. Prefer world-space rest boxes when editing regions. Geometry changes can change indices. Use `@groupName` for fused fields.

```json
{"commands":[["mesh","stem","box",null,[0.25,1,0.25]],["sub",".",2],["bone","base",null,[0,-1,0]],["bone","tip","base",[0,0,0]],["skin","stem","*"],["weights","stem",[[-1,0,-1],[1,1,1]],{"tip":1}],["morph","stem","grow",{"box":[[-1,0.5,-1],[1,1,1]],"delta":[0,0.3,0]}],["clip","Bend",2,"loop"],["sine","tip","rz",35,0.5],["keys","stem","m:grow",[[0,0],[1,1],[2,0]]],["frame"]]}
```

- `["skin",id,boneIdsOrStar,sharpness?]` binds up to four nearest joints per vertex in one hierarchy (default sharpness 4, higher is tighter). Drive bones for movement. A skinned surface must have no parent or children.
- `["weights",id,selection,{"base":1,"tip":3}]` normalizes up to four influences. Selection is "*" for all, render indices or [minXYZ,maxXYZ]. Query `{"op":"weights","id":"stem","ids":[0,1]}`.
- `["morph",id,name,[[index,dx,dy,dz],...]]` or `{"box":[minXYZ,maxXYZ],"delta":[dx,dy,dz]}` adds local displacements. Drive m:name with scalar keys, typically 0–1.

## Motion

Select a clip. Put base keys first, then add procedural detail. Use seconds, degrees and Hz.

- `["sine","head","ry",12,0.5,90]` adds 12° at 0.5 Hz, optional phase 90°. `["bounce",id,"py",height,hz]` adds repeated hops. `["spring",id,"rz",amplitude,hz,decay]` adds a damped oscillation. Use scalar components. `["spin",id,"y",degreesPerSecond]` adds rotation.
- `["path",id,points,closed?]` follows local XYZ offsets over the clip via a Catmull–Rom curve. For a biped use `["walk","",0.8,1]` for an in-place stride with one cycle. Supply the rig prefix first. Check contacts and add arm swing.
- `["reach",root,tip,target,pole?]` eases toward an IK target over the clip. `["grab",prop,target,time,offset?]` starts attachment at time. Use the hand as target for a held prop.
- `["mix","Soft","Idle","Wave",0.35]` creates a clip weighted 35% toward Wave. Two base clips share normalized time over the longer duration. The first sets repeat mode. Recreate mixes after replacing a source.

## Retarget

For matching rest axes use `["retarget","Walk","SmallWalk",["a_","b_"],0.7]` to copy a base clip to another prefix. Or pass an explicit ID map like `{"arm":"wing","hand":"tip"}`. Unmapped IDs stay unchanged. Optional scale multiplies translation distances, points and offsets, including world targets relative to the origin. Rotations stay unchanged. Copy before mixing or contact fixes. Check foot placement and orientation on the destination rig.

## Diagnostics

Use `mm_query({"op":"diagnostics","clip":"Walk","feet":["foot_L","foot_R"],"floor":0,"threshold":0.025,"samples":60})`. Only clip is required. Feet default to foot_L/R suffixes. Use sole markers for ground contacts or set floor to ankle height. Sliding sums horizontal travel of consecutive low samples. Penetration uses marker height. Loop error is the largest endpoint change in position, scale, rotation radians or morph weight. Inspect unreachable targets and clamped joints.

Apply only the correction needed in the selected clip, then rerun the query and screenshot a sheet.

- `["fix","loop",0.15]` blends the final 0.15 s toward the first pose.
- `["fix","ground","root",{"feet":["sole_L","sole_R"],"floor":0}]` lifts root to prevent penetration.
- `["fix","slide","foot_L",{"root":"leg_L","start":0,"end":0.3,"point":[0,0,0],"pole":[0,0,1]}]` holds the tip by IK in a contact window. Check both boundaries for pops.

## Playback

Send one tuple per `mm_view` call. Preview is transient. Use `mm_query({"op":"playback"})` to read state.

- `{"commands":[["sheet","Wave",6,"front"]]}` shows 2–16 synchronized samples in perspective (default), front, top or left. Screenshot this tab. Loop sheets omit the duplicate endpoint.
- `["seek","Wave",0.5]` pauses at a time. `["play","Wave",0.5]` resumes at half speed. Default speed 1. `["pause"]` holds the pose. `["stop"]` restores rest. Play, seek or stop exits a sheet.
- `["debug",{"bones":true,"ik":true,"trails":["hand_L"],"onion":0.1}]` overlays joints, targets, paths and neighbor poses at ±0.1 s in regular views. Use a subset or `["debug",{}]` to clear.

- `mm_view({"commands":[["controller"]]})` enters Play Mode for a single character. `["controller",false]` exits. Use in-place clips and isolate the character, since the preview moves the whole scene. The camera follows. Input, travel and bindings stay out of recipes and exports. Exiting restores the previous layout, pose and playback.
- Name clips Idle, Walk, Run, Jump, Dodge, Attack and Interact for automatic matching. Other clips fill free actions in order A, X, Y, B. Idle / Walk / Wave maps Wave to A. Buttons trigger once and return to locomotion. Use `["controller",{"a":"Wave","x":"Dance","speed":3}]` to override. Keys idle, walk, run, a, b, x, y accept a clip name or null to disable a slot. Speed is walking units per second. It follows the stride and cycle duration of procedural walk clips or defaults to 0.9 times the model height.
- Query `{"op":"playback"}` for current clip, mapping, speed, offset and standard gamepad availability. Enter or Start toggles Play Mode. WASD or left stick moves, mouse or right stick orbits, Shift or RT sprints, C or LT slows time. Space/K/J/L trigger A/B/X/Y. Q/E or LB/RB cycle clips. Esc exits.

## Examples

Send each example as a separate mm_exec input in a fresh tab.

In an empty scene, a smooth symmetric character with recessed eyes and a polygon base:

```json
{"commands":[["sphere","body",null,[1.15,1,1]],["sphere","head",[0,1.15,0],0.88,0.42],["capsule","ear",[0.47,2,0],0.54,0.24,"+",[0,0,-15]],["mirror","ear","earR"],["sphere","eye",[0.33,1.28,0.8],0.17,0.06,"-"],["mirror","eye","eyeR"],["mesh","base","box",[0,-1.2,0],[1.6,0.24,1.4]],["bev",".",0.15],["sub",".",2],["frame"]]}
```

In another empty scene, extrude a box, taper its top face and smooth the cage:

```json
{"commands":[["mesh","m","box",null,[1,0.55,0.7]],["ex",".",4,1.2],["edit",".","face",4,null,null,0.6],["bev",".",0.12],["sub",".",2],["frame"]]}
```

## Export

All clips are baked into GLB and glTF from rest, including constraints, skinning and morph weights. `["bake",30,0.00001]` sets samples per second (1–120) and key reduction tolerance (0–0.1, radians for rotations). Increase fps for fast spins and brief contacts. Step transitions use closely spaced samples. Set looping in your player. Recipes stay separate and preserve editable controls.

`mm_export({"format":"glb","name":"Model"})` requests a local browser download. Use glb for binary, gltf for self-contained glTF 2.0 JSON, recipe for editable JSON. Optional name is a filename stem. The reply contains filename and size, not the file. Verify the browser download. To get commands inline use `mm_query({"op":"recipe"})` and replay via mm_exec (starts with clear). Keep reference setup separately. Camera, guide and preview style settings are excluded.

## Fallback

On the hosted site use WebMCP in the browser tab. If WebMCP isn't available, call `await window.mm(input)` from a JS integration or use the CLI with the dev server. The static build works without the CLI. Build with `npm ci` and `npm run build`, serve dist/ over HTTPS or loopback HTTP. For development run `npm run dev` and open its URL in the integrated browser.

- Use `./mm help commands` or `./mm help mesh` offline. In JavaScript use `await window.mm("start")` or `await window.mm(["help","mesh"])`. For modeling, pass the commands array directly without the WebMCP wrapper.
- Run `./mm status` in the repo. For permission errors allow the local socket. With multiple previews use `./mm tabs` then `./mm --tab ID status`. IDs belong to MiniMesh.
- `./mm '[["sphere","body"],["frame"]]'` or stdin. `./mm list`, `./mm '["get","m","face",[0,4]]'`, `./mm refs`, `./mm undo`, `./mm redo`, `./mm reset`.
- `./mm stats`, `./mm '["stats","Helmet"]'`, `./mm '["stats",null,5]'`. JS accepts the same inputs.
- `./mm recipe > model.json`, `./mm < model.json`, `./mm gltf > model.gltf`, `./mm glb > model.glb`.
- CLI bitmap paths resolve from the working directory.
