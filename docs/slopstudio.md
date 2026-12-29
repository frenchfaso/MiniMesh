# SlopStudio · agent quick reference

Open [SlopStudio](https://frenchfaso.github.io/SlopStudio/) in the integrated browser. Discover WebMCP tools in the target tab. Read [Start](#start) once, then fetch only what you need.

| Task | Guides |
| --- | --- |
| Tool examples | [mm_query](#mm_query) · [mm_help](#mm_help) · [mm_exec](#mm_exec) · [mm_view](#mm_view) · [mm_export](#mm_export) |
| Find a command | [Workflows](#workflows) · [Basics](#basics) · [Techniques](#techniques) · [Examples](#examples) · [Recovery](#recovery) · [JS and CLI](#fallback) |
| Shape a model | [Fields](#meta) · [Meshes](#mesh) · [Transform](#transform) · [Subdivision](#subdivision) · [Stats](#stats) |
| Follow a reference | [Views](#view) · [References](#refs) · [Character](#character) · [Robot](#robot) · [Profiles](#profiles) · [Organic](#organic) · [Hard surface](#hard_surface) |
| Finish surfaces | [Materials](#materials) · [PBR](#pbr) · [Map generation](#map_generation) · [Textures](#textures) |
| Animate | [Clips](#animation) · [Rig](#rig) · [Poses](#poses) · [IK](#ik) · [Constraints](#constraints) · [Deformation](#deformation) · [Motion](#motion) · [Retarget](#retarget) · [Playback](#playback) · [Diagnostics](#diagnostics) |
| Build and play | [Scenes](#scenes) · [Nodes](#nodes) · [Behaviors](#behaviors) · [Scripts](#scripts) · [Terrain](#terrain) · [Terrain maps](#terrain_maps) · [Controller](#controller) |
| Coordinate chats | [Multi-agent workflow](#multi_agent) · [Three-chat example](#team_example) |
| Reuse and deliver | [Projects](#projects) · [Library and files](#library) · [Export](#export) |

## Start

```text
mm_query {"op":"start"}
mm_help examples, signatures
mm_exec model, texture, animate, terrain, prefabs
mm_view refs, shading, clips, Play Mode
mm_export models, editable projects, playable games
```

`mm_help({"topic":"mm_view"})` · `{"search":"bend"}` · `{"commands":"mesh bev"}`.

Topic → mm_exec or mm_view | mm_query

```text
multi_agent shared projects · team_example
workflows
techniques examples robot profiles organic hard_surface subdivision
commands signatures
basics | start help batch status list get
meta sphere box capsule cylinder cone torus blend res freeze
mesh mesh loft ex edit (proportional) bev sub
character sheet
transform set move rotate scale copy mirror array del clear
materials mat paint layer | materials
pbr pbr (map_generation) | check
textures atlas map uv project mm_view image | images
view mm_view view camera light guides reset frame shade overlay ortho pan zoom lod
refs mm_view ref fitrefs | refs
stats | stats
animation clip keys drop bake unrig | animation
rig bone parent pivot autorig | rig
poses pose poses flip | pose
ik ik pole limit
constraints lookat follow attach pin distance copyrot
deformation skin weights morph | weights
motion sine spin bounce spring path mix walk reach grab
retarget retarget
diagnostics fix | diagnostics
playback mm_view play seek pause stop sheet debug | playback
scenes scene instance override node add on remove unload | tree components
nodes add (thirdPerson firstPerson fly car) | nodes
behaviors save add | assets
scripts JS save add | scripts (trust)
controller mm_view controller | gamepads
terrain stamp scatter | terrain ground ray route
terrain_maps heightmap splatmap
projects useProject | projects
library save open import source(replay) mm_view files | assets
export asset mm_export(glb gltf recipe slopstudio game) | recipe
recovery undo redo async
fallback JS CLI
```

**First pass** · mm_exec, empty tab. Bare shapes fuse. +Y up, +Z front, XYZ°, box ±1. "." = last part.

```json
{"commands":[["mesh","shell","box"],["bev",".",0.2],["sub",".",2],["frame"]]}
```

Screenshot. Save before reload.

## mm_query

Read this tab. Named fields, no commands array.

- First visit · `mm_query({"op":"start"})` returns state + map. Add `"topic":"terrain"` for a focused guide instead.
- Check an edit · `mm_query({"op":"batch","queries":[{"op":"stats","top":3},{"op":"animation"}]})` returns 1–8 reads in order.
- Inspect a level · `mm_query({"op":"tree"})` gives node paths and prefab links even when local part count is zero.
- Review code · `mm_query({"op":"scripts","inline":true})` before allowing unfamiliar modules in Play.
- Check shared libraries · `mm_query({"op":"projects"})`. For parallel chats see `multi_agent`.
- Find a saved model · `mm_query({"op":"assets","kind":"model","id":"pine"})`.
- Poll a job · `mm_query({"op":"status"})` until done or failed.

Related · [basics](#basics) · [stats](#stats) · [library](#library)

## mm_help

Read docs without touching the scene. Use one field per call.

- Feature map · `mm_help({})`. Skip if start already returned it.
- Examples for any tool · `mm_help({"topic":"mm_exec"})`.
- Plan a task · `mm_help({"topic":"workflows"})`.
- Find an operation · `mm_help({"search":"bend a tail"})`. Follow a topic in parentheses.
- Get syntax and defaults · `mm_help({"commands":"loft edit get"})` accepts 1–12 names. ? means optional.

Related · [workflows](#workflows) · [techniques](#techniques) · [basics](#basics)

## mm_exec

One atomic edit per call. Try each example in its own empty tab. Screenshot after each pass.

- Fuse organic fields · `mm_exec({"commands":[["sphere","body"],["sphere","head",[0,1.1,0],0.7],["frame"]]})`.
- Bevel and finish a separate mesh · `mm_exec({"commands":[["mesh","shell","box"],["bev",".",0.15],["mat","blue","#468bcc",0.35],["paint","shell","blue"],["frame"]]})`.
- Animate a hinged gate · `mm_exec({"commands":[["mesh","gate","box",[1,0,0],[1,0.7,0.08]],["pivot","gate",[0,0,0]],["clip","Open",1],["keys","gate","ry",[[0,0],[1,90]],"smooth"],["frame"]]})`. Preview with mm_view.
- Join a shared library · `mm_exec({"commands":[["useProject","Bay7K3","Props"]]})`. See `multi_agent` for parallel chats.
- Undo a successful pass · `mm_exec({"commands":[["undo"]]})`. For a rejected edit fix and resend the batch.

Related · [techniques](#techniques) · [animation](#animation) · [scenes](#scenes)

## mm_view

Preview in order. Screenshot the same tab. Earlier steps can persist on failure.

- Inspect topology · `mm_view({"commands":[["shade","all","clay"],["overlay","all",true]]})`. Restore with `mm_view({"commands":[["overlay","all",false],["shade","all","solid"]]})`.
- Check the mm_exec gate · `mm_view({"commands":[["sheet","Open",4,"top"]]})`. One end should stay fixed. Return to rest with `mm_view({"commands":[["stop"]]})`.
- Playtest a terrain · `mm_view({"commands":[["controller"]]})`. Exit with `mm_view({"commands":[["controller",false]]})`. For a single clip use play.
- Stage authorized files · `mm_view({"commands":[["files"]]})` arms the logo. Follow the library guide.

Related · [view](#view) · [playback](#playback) · [library](#library)

## mm_export

Request a download only when needed. Verify the file. Use mm_exec save for local library storage.

- Animated model · `mm_export({"format":"glb","name":"Gate"})` includes clips. Use gltf for JSON.
- Game model with requested limits · `mm_export({"format":"glb","triangles":20000,"textures":1024,"lods":3})`. Omit unrequested overrides.
- Playable website · `mm_export({"format":"game","name":"Park"})` downloads a ZIP. Test default Play first. Unzip and serve over HTTP(S).
- Portable level and dependencies · `mm_export({"format":"slopstudio","name":"Park"})` freezes linked versions.
- Editable construction steps · `mm_export({"format":"recipe"})`. Replay in a fresh tab.

Related · [export](#export) · [library](#library) · [projects](#projects)

## Workflows

Follow topic names with mm_help. Fetch just the next step. For call examples use a tool name as the topic.

| Goal | Guides in order | Verify |
| --- | --- | --- |
| Animated prop | `mm_exec` gate → `mm_view` sheet → `mm_query` batch → `mm_export` GLB | Check the hinge and clip name |
| Character from a drawing | `refs` → `robot` or `character` → `rig` → `motion` | Compare front and side, then `sheet` and `diagnostics` |
| Textured game prop | `map_generation` → `library` → `pbr` → `export` | Query `check`, inspect normal and roughness, compare requested LODs |
| Playable outdoor level | `terrain_maps` if needed → `terrain` → `nodes` → `controller` | Check `ground` and `route`. Play, check `playback`, stop. Export `slopstudio` to edit or `game` to ship |
| Parallel chats | `multi_agent` → `team_example` → `projects` | Compare asset rev and `tree.links` after a save |
| Recover a bad pass | `recovery` | Read `status` before undo or retry |

Related · [techniques](#techniques) · [examples](#examples) · [basics](#basics)

## Recovery

- `#3` identifies tuple three. Rejected `mm_exec` → fix and resend the whole batch. Undo would revert a previous success. Failed `mm_view` → check refs or playback first. Earlier preview steps may have run.
- Timeout → query status before retrying. For heavy edits or exports use `"async":true`. Poll until done or failed. The next edit or export replaces job status. Check list or get before repeating a relative edit.
- Play → poll `playback` while controller.starting. Check scriptError and query `scripts` for permissions. Project trust is a user choice.
- Bad result → `mm_exec({"commands":[["undo"]]})` alone. Use redo to restore. Optional count, e.g. `["undo",3]`. Check undo/redo counts in status first. Oversized jumps fail intact. A single step at the limit returns applied 0.
- Each tab keeps 48 model passes including materials and motion. New edits discard redo. Preview and failures preserve history. Reload clears it.
- Missing ID → check tab and case. Requery face indices after topology edits. Use freeze before editing a field as polygons.
- n > 0 but tri = 0 → check subtractive fields. Otherwise check refs opacity and frame unless matching a calibrated sheet.
- Recipe starts with clear. Replay in a fresh tab. Save the current project before reloading. See `library` or `export`.
- Missing tools → rediscover in the target tab. Check `fallback` for direct JS and local CLI access.

Related · [basics](#basics) · [library](#library)

## Techniques

For examples pass a tool name as the mm_help topic. Choose per part. The first five topics include runnable `mm_exec` examples for an empty scene.

| Goal | Start with | Topic |
|---|---|---|
| Organic hero from a sheet | Match proportions, grow limbs, layer detail | `character` |
| Robot, T-pose | Separate parts, mirror at joints | `robot` |
| Taper, boot, bottle | Loft sections or resize cylinder caps | `profiles` |
| Creatures, recesses | Fuse and subtract fields | `organic` |
| Casing, vents | Bevel boxes, array trim | `hard_surface` |
| Smooth curves, sharp rims | Adjust cage and compare levels | `subdivision` |
| Soft body, rigid accessories | Mix fields and meshes | `examples` |
| Character sheet | Align front and side, lock framing | `refs` |
| PBR from a sketch | Choose maps, project aligned cells, inspect, bake | `pbr` |
| Game asset or triangle cap | `asset` for reuse, `mm_export` for a file. Only request LODs if asked | `export` |
| Metal, glow, opacity | Reuse named finishes | `materials` |
| Decals, wraps, UVs | Project images | `textures` |
| Reshape connected geometry | Select components and set an edit radius | `mesh` |
| Moving props | Set pivot, key local axis | `animation` |
| Articulated parts | Check bones before posing | `rig` |
| Skin, expressions | Bind skin or morph | `deformation` |
| Plant feet, reach | Target and pole | `ik` |
| Walk, idle | Generate cycle, layer motion | `motion` |
| Timing, contacts | Sheet then diagnostics | `playback` |
| Terrain from images | Import heightmap and/or RGB splatmap | `terrain_maps` |
| Build terrain | Sculpt and paint a level, scatter models, check paths and Play | `terrain` |
| Reuse or import | Find @assets, stage files, import, save or open | `library` |
| Compose levels | Link prefabs, override placements, add triggers | `scenes` |
| Parallel tabs | Share saved assets and inspect linked revisions | `multi_agent` |
| Custom gameplay | Write a JavaScript module for a node or scene | `scripts` |
| Reusable logic | Extend a controller or share a trigger | `behaviors` |
| Playtest | Walk terrain or test in-place clips in the gym | `controller` |

Block out the silhouette. Check width in front, depth from left and offsets from top. Fix proportions with set before editing faces or vertices. Inspect the back with camera before export.

Related · [examples](#examples) · [basics](#basics)

## Character

1. **Calibrate first** · Stage the sheet (library), then query images. See `refs` for crop, center and fitrefs. Align feet and eye height across front and side views. Scale both from the same landmarks. Avoid frame while tracing.
2. **Check the silhouette** · Block out pelvis, head and extremities. Compare front width/height and side profile with xray, then clay. Inspect top and underside before detailing.
3. **Choose topology** · Use loft for spines and tails. Extend faces with loft from a connected patch for continuous skin. For connected falloff use edit with a radius. For symmetric changes use a mirrored brush. See `mesh`. Keep articulated jaws independent. Fields fuse only within one group. Check joints at extreme poses before final textures.
4. **Separate markings from relief** · Use a side drawing for pigment, a tileable triplanar layer for normal and roughness, and a top layer with up for the crown. For new sheets read `map_generation`. For aligned channels and checks read `pbr`.
5. **Validate** · Compare overhead and grazing views under inspect lighting. Query check before and after baking. Give hero areas more density only when needed. Use async for large bakes. See `export`.

Example continuous tail from a box in an empty tab. Negative Z is back. Omit frame over a calibrated sheet.

```json
{"commands":[["mesh","body","box"],["loft","body",[[0,0,-1.5,0.65],[0,0.3,-3,0.4],[0,1,-5,0.07]],{"from":1,"sub":2}],["frame"]]}
```

Related · [refs](#refs) · [mesh](#mesh) · [pbr](#pbr)

## Robot

For a robot in a T-pose, put the centerline at X=0. Match head, torso and hip heights to the front view. Use `profiles` for tapered limbs and `hard_surface` for the helmet. Give every moving part its own mesh ID. Leave a visible joint between shells. Check the side view for gaps or buried joints. Use the robot template in `rig` to animate separate shells.

Example shoulder and upper arm pair. A cylinder runs along local Y, so rotate Z by −90° for +X. Finish one side before mirroring across world X. Copies are independent. If the source changes, update both sides or delete and mirror the copy again. For smoothing see `subdivision`.

```json
{"commands":[["mesh","chest","box",null,[0.65,0.8,0.48]],["bev",".",0.28],["sub",".",2],["mesh","joint_L","sphere",[0.78,0.5,0],0.23],["sub",".",1],["mesh","arm_L","cylinder",[1.37,0.5,0],[0.2,0.43,0.2],[0,0,-90]],["bev",".",0.12],["sub",".",1],["mirror","joint_L","joint_R"],["mirror","arm_L","arm_R"],["frame"]]}
```

Related · [hard_surface](#hard_surface) · [rig](#rig)

## Profiles

For curved paths or many rings, see `loft` in mesh. For a bottle, shin or pear-shaped torso, use the fewest rings that capture the outline. A mesh cylinder starts at local Y=−1 and ends at +1. Face 0 is the bottom, 1 the top. Extrude face 1 by the next height difference, then edit that same cap. X and Z scales are **new radius / previous radius** per axis. Offset the cap in Z for a projecting toe. Object scale applies after editing. Close rings sharpen a shoulder, widely spaced rings soften it.

Example bottle. The neck radius goes from 1 to 0.4 and then stays constant. Add subdivision after shaping. If a rounded lip collapses, add a short extrusion near its rim before increasing subdivision.

```json
{"commands":[["mesh","bottle","cylinder"],["ex",".",1,0.15],["ex",".",1,0.55],["edit",".","face",1,null,null,[0.4,1,0.4]],["ex",".",1,0.6],["ex",".",1,0.08],["sub",".",2],["frame"]]}
```

Related · [mesh](#mesh) · [subdivision](#subdivision)

## Organic

Use fields for a continuous skin. Overlap the large masses first, then tune the incoming field's blend width. If a seam must remain visible, use separate groups or a mesh. Cut recesses with a negative field in the same group. A cut must intersect the surface to show. It cannot cut a polygon mesh. Keep tiny hard details as independent meshes if sampling loses them.

Example creature head with fused ears and recessed eyes. The bare shape name creates a field. In a populated scene give all fields of this head their own group (see `meta`) to avoid merging with existing parts.

```json
{"commands":[["sphere","head",null,[1,0.9,0.85]],["sphere","ear",[0.73,0.68,0],0.38,0.2],["mirror","ear","earR"],["sphere","socket",[0.34,0.1,0.78],0.17,0.04,"-"],["mirror","socket","socketR"],["frame"]]}
```

Related · [meta](#meta) · [character](#character)

## Hard_surface

For a rounded enclosure, start with a scaled mesh box. Bevel controls corner width, subdivision softens the transition. If edges pinch, reduce the bevel and inspect the cage. Use a second shallower box for a visor or raised panel. Check depth in the left view so the surfaces overlap slightly and never coincide. For low-poly parts skip subdivision.

Example casing with four raised ribs. An array includes the source. Finish its bevel before copying. Use `mirror` for opposing parts, `array` for equal spacing.

```json
{"commands":[["mesh","case","box",null,[1.3,0.8,0.55]],["bev",".",0.26],["sub",".",2],["mesh","rib","box",[-0.45,0,0.55],[0.07,0.4,0.055]],["bev",".",0.18],["sub",".",1],["array","rib",4,[0.3,0,0]],["frame"]]}
```

Related · [mesh](#mesh) · [materials](#materials)

## Subdivision

`["sub",id,level]` sets the Catmull–Clark level on a closed polygon mesh. You can change it repeatedly. `get`, `edit`, `ex` and `bev` still use the original control cage. GLB/glTF bake the displayed surface. Meta fields have their own sampling grid and cannot use `sub`.

- **0** for flat facets or inspecting the cage. **1** for small round joints and early silhouette checks. **2** for prominent curved shells if the outline still shows facets. Reserve **3** for a close-up that visibly benefits. After the first pass each level quadruples the quad count. Check `mm_query({"op":"status"})` for scene triangles.
- If corners shrink or a rim melts away, reduce the level and improve the cage. Bevel the relevant edges on a box or add a short cap extrusion beside a cylinder rim. Check the smoothed outline against the sheet before mirroring. Higher levels cannot restore a missing crease.
- Try level 1 on eyes, ball joints and axles, level 2 on the helmet, visor and torso. Match the viewing distance and silhouette of your own asset.

Compare the same beveled cage at levels 0, 1 and 2 from left to right in front view.

```json
{"commands":[["mesh","flat","box",[-2.5,0,0]],["bev",".",0.35],["copy","flat","soft",[2.5,0,0]],["sub",".",1],["copy","soft","smooth",[2.5,0,0]],["sub",".",2],["frame"]]}
```

Related · [mesh](#mesh) · [stats](#stats)

## Basics

`mm_query` reads this tab. Start includes status and a map. For a known task, `{"op":"start","topic":"terrain"}` replaces the map with one guide. Parts group IDs by mode.shape. For long inventories use list or animation. When nodes are present, query tree for instances even if n is zero. Status gives n local editable items (0 for imported models), tri triangles including instances, history counts, layout, renderer and playback.

Use `mm_help` for documentation. It reads no scene data. Skip the overview if you already have the map.

- **Goal** · `{"search":"bend a dinosaur tail"}` ranks up to four local matches using English keywords and synonyms. Each suggestion gives command names, purpose and topic. For a workflow by goal use `{"topic":"workflows"}`. For modeling choices use `{"topic":"techniques"}`.
- **Guide** · `{"topic":"mesh"}` returns the section with examples. Follow a related topic by passing its name. Use topic commands for the full index.
- **Syntax** · `{"commands":"edit ex sub"}` returns the tool, arguments and relevant defaults for 1–12 names. Node types, terrain maps and export formats also work. Use named fields for mm_query, positional tuples inside commands for mm_exec and mm_view. Pose and weights have both read and edit forms.
- **Combined reads** · Existing mm_query calls with op help and topic or id still work in a batch.
- `{"op":"batch","queries":[{"op":"stats","top":3},{"op":"get","id":"shell"}]}` returns 1–8 reads in order. No nesting.
- `{"op":"get","id":"shell","kind":"face","ids":[0,4]}` returns rows starting with row ID, then vertex indices (vertex rows give XYZ). Kinds vertex, edge, face. Omit kind and ids for a summary. Omit ids for all rows up to 256. Larger results give a count unless you set `"inline":true`.
- `mm_exec` accepts up to 256 scene items. IDs match `[A-Za-z0-9_.-]{1,60}`, case sensitive, unique. "." targets the last touched part in this batch. After a scene switch or at batch start it defaults to the last part in that scene. Prefer IDs across passes. Omit trailing defaults, skip slots with null.
- P position XYZ, S scalar or XYZ scale, R XYZ degrees. Defaults zero except scale 1. +X right, +Y up, +Z front. Box ±1. Cylinder/cone along Y, height 2, radius 1. Capsule radius .58, height 2.7. Torus around Y, radii .72/.28.

Related · [techniques](#techniques) · [recovery](#recovery)

## Stats

For decals or rigging, query `{"op":"stats","id":"Helmet","rest":true}` on the source model. Bounds stay in modeling coordinates during playback. Omit rest for live bounds. Batch part reads with `op:batch`.

`triangles` counts source geometry. For built models, scene stats include `assets` with triangle counts per level, zero-based active `level` and instance `path` if present.

Use `mm_query`. For just object and triangle counts use `{"op":"status"}`. For detailed counts:

- `{"op":"stats"}` gives scene totals. `n` counts meshes and fields across all instances. Repeated instances count once per placement. Optional `instancing` reports static surfaces grouped into GPU batches, separate from terrain scatter. These are batch counts, not measured frame draw calls. Ranked instance rows include their node path. Imported models count their mesh surfaces and rank as one row per placement. Open a source scene to inspect a part by ID. `groups` counts field groups. `surfaces` counts rendered meshes including each nonempty group once.
- `{"op":"stats","id":"Helmet"}` gives one mesh with its current `sub` level. For a field ID the result describes the **entire fused group**, including its field count. Never add results for fields in the same group.
- `{"op":"stats","top":5}` adds up to five surfaces ranked by triangles. Use either `id` or `top`. Try lowering `sub` on a costly part, compare at target size and undo if the silhouette suffers.

`vertices` counts position entries in render buffers, `triangles` counts rendered triangles after subdivision or field extraction. `bounds` gives world [minXYZ,maxXYZ] rounded to five decimals, null for no surface. `cage` counts editable polygon vertices, edges and faces before subdivision, excluding fields. Guides and references are excluded from all counts.

Related · [mesh](#mesh) · [export](#export)

## Meta

- Meta for organic shapes: `[shape,id,P,S,blend,sign,R,group]`. Shapes sphere, box, capsule, cylinder, cone, torus. Sphere S is radius. Each group (default "main") merges additions in order, then cuts with "-" fields. Blend is the incoming smooth-union/cut width in world units, default 0.4, zero sharp. The first positive field provides the seed. Use `["blend",id,width,sign]` to revise. Keep distant parts in separate groups, since each group shares a sampling grid (default 76³). Features thinner than a few cells can vanish.

- `["res","main",1]` sets the whole group to level 0–4 (32³, 64³, 96³, 128³, 192³). Use null for 76³. Set after the first field. Later fields in that group inherit it. Block out at 0–1, refine at 2, reserve 3–4 for close-ups. Sampling cost grows cubically. Inspect `{"op":"stats","id":"body"}` by field ID for resolution and triangle count. Set resolution before skin weights and morphs because vertex IDs change.
- `["freeze","main","shell"]` replaces the group including cuts with one editable triangle mesh. Output ID defaults to the group name. The mesh keeps its material, projection and world origin. Undo restores the fields. Freeze before rigging. For a first polygon pass try `[["res","main",0],["freeze","main","shell"]]` then query selected faces. High levels create dense cages and may exceed the subdivision budget. Keep fields live if you only need export or skinning.

Related · [organic](#organic) · [mesh](#mesh)

## Mesh

- `["loft","tail",[[0,0,0,0.8,0.6],[0,0,-2,0.4],[0,1,-4,0.06]],{"sides":12,"sub":1}]` builds a closed editable mesh. Rows are local [x,y,z,radius,secondRadius?]. Omit the second for a circle. Rings follow the path. Radius one starts along projected +X (+Z near X). Default sides 12 (3–256). Caps 0 and 1. Automatic UVs wrap around each ring and follow path length through subdivision. Override with uv. Use `["uv","tail","longitudinal",[1,3]]` to restore them with three repeats along the path.
- `["loft","body",[[1.5,0,0,0.45],[2,0,0,0.2]],{"from":3}]` grows a limb out of a box's right face. Use one face ID or a connected disk of faces. Start outside the patch. The boundary determines sides. Inherits sub. Requery IDs after branching. Bevel resets ring UVs.
- `["edit","body",{"sphere":[1,0,0,1.8],"move":[0.2,0,0],"mirror":"x","feather":0.8}]` applies a local brush. Use sphere [x,y,z,r] or box [minXYZ,maxXYZ]. Optional move, rotate and scale about the brush center. Feather fades inward in local units. Mirror x/y/z reflects across the local origin and locks seam vertices to the plane.
- `["edit","body",{"points":[[0,1,2,3],[1,2,2,3]]}]` sets absolute local XYZ per vertex in one pass. Compact saves may supply {shape,vertices,faces,flow?} instead of a primitive name in mesh. Preserve indexed cage order for animation.

- Mesh for precise topology: `["mesh",id,shape,P,S,R]`. Shapes sphere, box, capsule, cylinder, cone, torus. Independent objects. Work in local coordinates **before** object scale. Box face IDs 0 front, 1 back, 2 left, 3 right, 4 top, 5 bottom.
- `["ex",id,faces,distance]` extrudes one region along its mean normal. Cap retains face IDs. `["edit",id,kind,ids,move,rotate,scale,radius?]` transforms unique vertices around selection center. Kind "vertex", "edge" or "face". IDs zero-based, integer or array.
- **Proportional edit** · `["edit","snout","face",1,[0,0,0.2],null,null,1.5]` moves the cap and smoothly pulls nearby rings. The final radius is measured along cage edges in local units from the nearest selected vertex. Selected vertices get the full transform. Influence fades to zero at the radius, without crossing gaps or disconnected shells. Choose a radius larger than one edge. Omit it or use 0 for selection only. Works with vertex, edge and face IDs, rotation and scale. For a spatial region regardless of connectivity use the sphere or box brush.
- `["bev",id,width]` chamfers all edges. Append kind and IDs for selected vertices, edges or face borders. Start small, below half the shortest adjacent edge. Inspect IDs again after topology changes. Use simple closed cages, avoid intersecting cuts. `["sub",id,level]` Catmull–Clark 0–3, keeps cage editable. See `subdivision` for level selection and edge control.

Related · [profiles](#profiles) · [subdivision](#subdivision) · [deformation](#deformation)

## Transform

- Absolute `["set",id,P,S,R]` (null keeps value). Relative `["move",id,P]`, `["scale",id,S]`, `["rotate",id,R]`.
- `["copy",id,newId,offset]`, `["mirror",id,newId,"x"]` (world x/y/z plane), `["array",id,total,offset,rotationStep]` (includes original, copies id1, id2…). Copies are independent. `["del",id]` removes one, `["clear"]` removes all.

Related · [mesh](#mesh) · [scenes](#scenes)

## Materials

See `pbr` for textured finishes. Use `mm_exec` to define or patch a shared MeshStandardMaterial with `["mat",name,"#rrggbb",roughness,metalness]` or `["mat",name,{...}]`. Names are separate from object IDs. A definition leaves the current object "." unchanged.

```json
{"commands":[["mesh","shell","box"],["bev",".",0.24],["sub",".",2],["mat","enamel","#ed6516",0.28,0.12],["paint",".","enamel"],["mesh","lamp","sphere",[0,0,1],0.25],["mat","led",{"color":"#55edde","emissive":"#22daca","emissiveIntensity":1.2}],["paint",".","led"],["frame"]]}
```

- Keys: color (sRGB #rrggbb, default white), roughness (0 glossy to 1 matte, default 0.5), metalness (0 dielectric to 1 metal, default 0), opacity (0–1, default 1), emissive (hex, default black), emissiveIntensity (nonnegative, default 1). Opacity uses alpha blending. Emission affects the surface itself. Try roughness 0.25 for enamel, 0.7 for rubber or 0.32 with metalness 1 for brushed metal.
- `["paint",["armL","armR"],"enamel"]` accepts one ID, an array of IDs, "." or "*" for all current objects. Copy, mirror and array inherit assignments. A field ID targets its whole fused group, including later additions. Separate groups for distinct finishes.
- `["mat","enamel",{"roughness":0.4}]` updates all users. Null resets a property. `["paint","shell",null]` detaches the named finish. `["mat","enamel",null]` deletes an unused definition. Clear resets the palette.
- `mm_query({"op":"materials"})` lists definitions. Add `"id":"shell"` to see the assignment, explicit properties, map override and UV settings. Embedded data appears as "embedded". Preview lighting and wireframe/x-ray stay out of exports.

- Set `type` for starting color, roughness and metalness. Choose paint, plastic, rubber, steel, aluminum, chrome, copper, gold, wood, concrete, fabric, leather, rust, dirt or dust. These are physical defaults, not bitmap libraries. Explicit values win. A color image replaces the default tint.
- `["layer","shell","steel",{"edge":0.45}]` exposes the metal. Add `["layer","shell","dirt",{"cavity":0.6}]` for recesses. Use a preset or named material. Effects apply in order to the whole selected surface. Later layers mix all PBR channels. `["layer","shell",null]` clears layers.
- Layer UVs default to the base. Override with `["layer","shell","grime",{"uv":["triplanar",3],"cavity":0.7}]` for a named grime material. Use [projection,repeat?,offset?,degrees?] as in textures.
- Layer only selected channels with `["layer","body","scales",{"uv":["triplanar",2],"channels":["normal","roughness"]}]`. Names are color, normal, roughness, metalness, ao and emissive. Omit for all. Add `"feather":0.1` to a box or height mask for a smooth inward fade in model units.
- Combine masks by multiplication. Strength 0–1 for edge, cavity, up, noise, opacity. Use height [minY,maxY], box [minXYZ,maxXYZ] in model rest space or mask (grayscale bitmap, white reveals). Omit masks with {} for full coverage. Inspect via `mm_query` materials + id.

Related · [pbr](#pbr) · [textures](#textures)

## PBR

Choose the smallest set that reads at game distance. Use `mat` for uniform surfaces, `pbr` for one textured finish, `atlas` for a sheet of finishes or details. For a hero sheet use `map_generation` for layout and aligned image prompts. For repeatable microdetail use tileable patterns with a triplanar layer.

- Stage PNGs together via files (help library). Query `{"op":"images"}` for IDs. No upload server needed. See `textures` for alternatives.
- `["pbr","coat","$color","$normal","$rough",0]` defines or replaces a finish. Only color is required. Skip normal with null. Roughness and metalness each accept a map or 0–1. Use 0 for paint, 1 for bare metal and a mask for mixed surfaces. Patch with `["mat","coat",{"normalScale":0.65}]`.
- Keep dimensions and layout identical across sheets. Each cell crops all channels together, including mirrored normals. Example with an existing shell and four staged sheets.

```json
{"commands":[["atlas","kit",{"color":"$color","normal":"$normal","roughness":"$rough","metalness":"$metal","normalScale":0.65},2,["paint","vent","bolt","stripe"]],["paint","shell","$kit.paint"],["project","shell","back","$kit.vent",{"size":0.4}]]}
```

- Use cells directly with paint, layer or project. Set `"pbr":false` on a projection for color only. `map` changes color only. Use `$kit.full` for the whole sheet or `$kit.paint.normal` for a single channel.
- `mm_query({"op":"check"})` samples active scene materials for suspect normals, flat roughness, intermediate metalness, size or edge mismatches and unused maps. Also flags collapsed UVs, repairs, subpixel triangles and near-edge-on planar projections. Inspect suspect areas in shade uv, albedo and normal. Warnings are heuristics.
- Compare `["light","inspect",0]` and `["light","inspect",60]` via mm_view. Check individual channels with shade. Bake once at final quality via asset or mm_export.

Related · [map_generation](#map_generation) · [textures](#textures) · [export](#export)

## Map_generation

For landscape elevation and material masks, see `terrain_maps`.

Plan cells before generating. Start from the character sheet for palette, marking placement and scale. Separate repeatable surfaces (paint), local markings (project) and fine relief (layer). A 2×2 kit might hold skin, scales, eye markings and a crest. Keep repeatable edges seamless. Use the same names in atlas, in row order. For curved anatomy reserve an overhead patch or use tiled relief.

Optional when the task calls for new textures and the agent has an image tool. SlopStudio imports images. Work from a common unlit color sheet. Generate each needed channel as a separate edit of that sheet. Example prompts:

- **Color** · “Square game texture sheet, equal cells, edge to edge. Orthographic, flat base color. Preserve pigment and wear. No lighting, reflections, AO, margins, dividers or labels.”
- **Shared edit constraint** · “Match the source dimensions, tile boundaries, scale and pixel positions. One full sheet. Remove lighting and shadows.”
- **Normal** · “OpenGL tangent space, +Y up, flat RGB 128 128 255. Raise bolt heads, recess slots and scratches. Keep printed graphics flat.”
- **Roughness** · “Linear grayscale. Dark glossy enamel, lighter scuffs, matte dust, fingerprints and varied abrasion. White is rough. Ignore pigment brightness.”
- **Metalness** · “Binary mask. White only on exposed metal including screws and chips. Black paint, ink, rubber and dirt.”

Prefer scalar metalness on uniform finishes. AO comes from geometry at bake time. Without image generation, use presets, layers and optional heightMap or bump. See `materials` and `textures`. Check alignment before baking, especially small screws and lettering.

Related · [pbr](#pbr) · [terrain_maps](#terrain_maps)

## Textures

Use `map` for repeating color, `uv` for placement, `atlas` for a sheet or `project` for markings. See `pbr` for aligned channels and `materials` for layers. Map, uv and project take the same targets as paint.

Stage images via files (help library) and query images for $IDs. Use @name for saved textures. For a same-origin URL use mm_view `["image","oak","./oak.png"]`. Null releases the alias. CLI disk images and local uploads embed in recipes. URL recipes need their original files. A failed image aborts the batch.

**Sheet** · With shell and $sheet loaded, select a finish and add a badge.

```json
{"commands":[["atlas","kit","$sheet",2,["paint","rubber","vent","badge"]],["paint","shell","$kit.paint"],["project","shell","front","$kit.badge",{"size":0.4}]]}
```

Cells run left to right from the top. Supply columns and complete rows, null skips a tile. For irregular sheets use `["atlas","kit","$sheet",{"vent":[10,20,80,40]}]` in top-left pixels [x,y,width,height]. Use $kit.vent in material maps, masks and projections, $kit.full for the sheet. Project crops are cell-relative. Query images for names. Sheets span scenes until clear.

**Mapping** · `["map","panel","./art.png","xy"]` overrides color. Use white base for accurate color. Null restores the material map. Omit projection to keep UVs. `["uv","barrel","cylinder",[3,1],[0.25,0],90]` changes mapping alone.

- Both take projection, repeat (scalar or [u,v], default 1, negative flips, zero invalid), offset (default [0,0]) and degrees around center before repetition and offset.
- Use box (default) for blocks, xy for front panels, xz for floors, zy for sides, longitudinal for lofts, sphere or cylinder for Y-axis wraps (seam −Z). Coordinates follow local bounds before transforms or fused group bounds. Projected UVs may overlap. Seams may increase render vertices. Use auto for a unique unwrap, triplanar for tiling per model unit. All base maps share UVs. Set layer mask `"uv":["triplanar",2]` to override for that layer and its mask.

**Projection** · Query stats with id and rest:true. `["project","shell","front","$logo",{"at":[0,1,0],"size":0.4}]` uses image alpha. at is rest XYZ, size is height. Defaults center and longest dimension. Optional opacity, flip and crop as in refs. With a single color bitmap use pbr:true to project matching base normal or height, roughness and metalness with the same crop and flip. Multichannel cells supply their own maps.

For calibrated refs use `["project","shell",["front","left","back"]]`. Views blend by facing angle and ignore occluded surfaces. Recipes capture calibration. Null clears projections.

**Channels** · `["mat","steel",{"map":"./base.png","normalMap":"./normal.png","orm":"./orm.png"}]`. Color and emissiveMap are sRGB. ORM packs linear occlusion R, roughness G, metalness B. Multipliers default to 1 and mapped emissive to white. Null clears a map.

- heightMap generates tangent normals. Adjust bump (−10 to 10, default 1 with height). Color alone needs explicit bump. Use for grain, avoid on lettering. variation (0–1) modulates roughness by luminance or noise. normalScale (0–10, default 1) scales normalMap. Explicit normalMap, aoMap, roughnessMap and metalnessMap take priority.
- Layers, projections, auto, triplanar and generated maps use a shared 512 px preview atlas. Export inherits this size unless overridden. Inspect shade albedo, normal, roughness, metalness, ao or uv. Set asset textures for final quality. See export.

Related · [pbr](#pbr) · [refs](#refs) · [materials](#materials)

## View

- `["light","soft"]` via mm_view. Choose studio (default), soft, hard, outdoor, inspect (HDR panels), a same-origin .hdr URL or an uploaded Radiance HDR ID. Optional absolute yaw in degrees, default 0. Try `["light","inspect",45]` for reflections. Play and game ZIP use the current lighting. Return to studio or outdoor after inspection. GLB and glTF omit preview lights.
- `["shade","front","albedo"]` isolates a channel. Try normal (tangent RGB), roughness, metalness, ao or uv (checker, maroon means missing UVs). Restore solid.

- Inspect a built asset with `["lod",0]` via mm_view. Index from 0, null restores camera selection. See `export`.

Send tuples as `mm_view({"commands":[...]})`. Batch in order, e.g. `{"commands":[["view","perspective"],["camera",[3,4,12],[0,3,0],34],["seek","Wave",0.79]]}`. Signatures are checked first. If a runtime step fails, earlier preview changes may remain. Resume at the failing tuple. In mm_exec put frame last. `["view","wide",true]` sets layout and optionally frames (quad, wide, perspective, front, top, left). `["camera",[5,3,7],[0,0,0],42]` sets eye, target and vertical FOV. `["guides",false]` hides grid and axis gizmos. Pass both flags to control them independently, e.g. `["guides",true,false]`. `["reset"]` resets cameras. `["frame",1.28]` fits geometry (margin 1–100).

Batch these with reference settings. Only wireframe and xray accept custom shading opacity.

- `["fitrefs",1.1]` frames references even without geometry. `["ortho",[0,1,0],7]` sets shared world target and visible height. `["zoom","ortho",2]` doubles magnification. `["pan","ortho",[0,0.4,0]]` moves the target up in world space. Individual views also accept local deltas e.g. `["pan","top",[0.1,0.2]]`. Geometry and reference always move together. Avoid a trailing frame while matching a sheet, as it reframes the model.
- `["shade","front","wireframe",0.45]` shows polygon edges after subdivision, or triangle edges on fields. Prefer `["shade","ortho","xray",0.2]` on dense fields (opacity per surface). `["shade","all","clay"]` uses neutral diffuse shading. `["shade","all","solid"]` restores lit materials. `["overlay","all",true]` adds visible edges to both solid and clay. Use false to remove. The flag persists through wireframe and xray. Targets front, top, left, perspective, ortho or all.
- `mm_query({"op":"refs"})` reports current calibration and shading. These display tuples can share a batch with geometry. They persist across geometry clear/undo but reset on reload. Keep the setup batch separately. Only project snapshots reference images into the recipe. Reference overlays stay out of exports.

Related · [refs](#refs) · [playback](#playback)

## Refs

- front, top and left have visible guides. back, bottom and right accept `ref` for projection only. These opposite views reverse screen X for back/right and screen Y for bottom. Set views before projecting them. Preview opacity does not affect projection.

Keep the perspective solid. Calibrate once in quad view. Send this input to mm_view. Use same-origin paths or raster data URLs. For local files use files (help library) and query images. Replace the path with an ID like `$sheet`. CLI also accepts disk paths.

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

Related · [character](#character) · [view](#view) · [textures](#textures)

## Animation

Use `mm_exec` for persistent edits. Use explicit IDs in motion commands, including `@main` for an entire default field group. Start with a hinge for a hard part, `rig` and `poses` for articulated characters or `deformation` for continuous skin. Try this in an empty tab.

```json
{"commands":[["mesh","bar","box",[1,0,0],[1,0.18,0.18]],["pivot","bar",[0,0,0]],["clip","Wave",2,"loop"],["keys","bar","rz",[[0,-30],[1,60],[2,-30]],"smooth"],["frame"]]}
```

- Send `mm_view({"commands":[["sheet","Wave",6,"front"]]})` and screenshot. Use `play` for timing. Query `{"op":"animation"}` for names or add `"clip":"Wave"` for its program.
- `["clip",name,seconds,"loop"|"once"]` creates or replaces and selects a clip (0.01–300 s, default once). `["clip",name]` selects for edits. Each clip starts at rest. `["drop",name]` deletes one. `["unrig"]` clears all motion, rigs, poses and deformation while retaining geometry. Undo restores the previous pass. Edits reset playback.
- `["keys",id,channel,[[seconds,value],...],ease?]` replaces a channel. Times increase within the clip. Ends hold. Ease is linear (default), smooth, smoother, in, out or step. Use null instead of rows to remove a track. Channels p, r, s take XYZ triples of local position offsets, rotation degrees and positive scale factors from rest. px, ry, sz etc. take scalars. m:name drives a morph weight. Avoid overlapping full and component tracks.
- `["bake",fps,tolerance?]` controls export for all clips. See `export`. For a broken loop, see `diagnostics`.

Related · [rig](#rig) · [motion](#motion) · [playback](#playback)

## Rig

Use `["pivot",id,worldXYZ]` for hinges. `["parent",idOrIds,parentOrNull]` preserves rest placement. Create joints in parent-first order with `["bone",id,parentOrNull,worldXYZ]`. Animate local rotations for FK. Query `{"op":"rig"}` for bones, parents, skins and morphs or include a node id to inspect its pivot and children. Keep IDs distinct across parts and joints.

For a T-pose facing +Z with left on +X try `["autorig","robot"]` on separate shells. Use Shoulder_L, Elbow_L, Wrist_L, Hip_L, Knee_L and Ankle_L centers and _R counterparts for precise joints. Other joints are estimated from bounds. Check with `["debug",{"bones":true}]`, then adjust with pivot or parent. If names collide use a prefix.

- Templates robot (rigid by default), humanoid, bird, quadruped and chain (skin by default). For flexible hoses, chain places count joints along the longest axis.
- Optional third argument `{"prefix":"a_","ids":["torso","hat"],"bind":"rigid","mapping":{"hat":"a_head"}}`. ids defaults to all surfaces. bind can be rigid, skin or none. mapping overrides rigid parenting. For chain, count is 2–64. Use prefixes and separate ids for multiple characters.

Related · [poses](#poses) · [deformation](#deformation) · [ik](#ik)

## Poses

Save reusable local offsets with `["pose","raise",{"arm_L":[0,0,50],"root":{"p":[0,0.1,0]}}]`. A triple means XYZ rotation in degrees. Objects accept p, r, s. `["flip","raise","other"]` mirrors X and swaps _L and _R. In a clip use `["poses",[[0,"raise"],[0.5,"other"],[1,"raise"]],"smooth"]`. Missing channels in the union return to rest. Poses expand to keys when applied. Reapply after editing a pose.

Query `{"op":"pose","id":"hand_L","clip":"Wave","time":0.5}` for world position and local offsets without moving the playhead. Omit id for all controls. With clip, time defaults to zero. Omit both clip and time for the displayed pose.

Related · [animation](#animation) · [ik](#ik)

## IK

For planted hands or feet, give the chain root, descendant tip, target and optional bend pole. Targets and poles accept world XYZ or animated control IDs. Use one extra unparented bone as a moving target.

```json
{"commands":[["mesh","tool","box",[2,0,0],0.2],["bone","arm",null,[0,0,0]],["bone","elbow","arm",[1,0,0]],["bone","hand","elbow",[2,0,0]],["parent","tool","hand"],["clip","Touch",1],["reach","arm","hand",[1,1,0],[0,0,1]],["frame"]]}
```

`["ik","arm","hand","goal",[0,0,1]]` solves throughout the clip. `["pole","arm",[0,0,-1]]` overrides the bend. Two links use an analytic solution with pole. Longer chains use iterative CCD. `["limit","elbow","z",-90,15]` clamps a local angle after solving, which may move the tip off target. Check pose and diagnostics. Keep chain scales uniform.

Related · [constraints](#constraints) · [motion](#motion)

## Constraints

Place rules before the first clip for global behavior or after selecting a clip for local behavior. Each layer evaluates rules in order then solves IK. Limits apply after IK. Attachments and grabs then follow the solved pose. Avoid circular dependencies.

- `["lookat",id,target]` aims +Z at a node or world point. `["pin",id,xyz]` locks world position.
- `["follow",id,target,offset?]` copies world position plus world offset. `["attach",id,target,offset?]` also follows orientation and uses a target-local offset. Use parent for permanent rigid links.
- `["distance",id,target,length]` sets world separation. `["copyrot",id,target,factor?]` copies local Euler angles times a factor (default 1). These targets are node IDs.

Related · [ik](#ik) · [rig](#rig)

## Deformation

Finish topology, subdivision and UVs first. Vertex numbers refer to evaluated geometry, including seam duplicates. Prefer world-space rest boxes when editing regions. Geometry changes can change indices. Use `@groupName` for fused fields.

```json
{"commands":[["mesh","stem","box",null,[0.25,1,0.25]],["sub",".",2],["bone","base",null,[0,-1,0]],["bone","tip","base",[0,0,0]],["skin","stem","*"],["weights","stem",[[-1,0,-1],[1,1,1]],{"tip":1}],["morph","stem","grow",{"box":[[-1,0.5,-1],[1,1,1]],"delta":[0,0.3,0]}],["clip","Bend",2,"loop"],["sine","tip","rz",35,0.5],["keys","stem","m:grow",[[0,0],[1,1],[2,0]]],["frame"]]}
```

- `["skin",id,boneIdsOrStar,sharpness?]` binds up to four nearest joints per vertex in one hierarchy (default sharpness 4, higher is tighter). Drive bones for movement. A skinned surface must have no parent or children.
- `["weights",id,selection,{"base":1,"tip":3}]` normalizes up to four influences. Selection is "*" for all, render indices or [minXYZ,maxXYZ]. Query 1–128 render indices via `{"op":"weights","id":"stem","ids":[0,1]}`.
- `["morph",id,name,[[index,dx,dy,dz],...]]` or `{"box":[minXYZ,maxXYZ],"delta":[dx,dy,dz]}` adds local displacements. Drive m:name with scalar keys, typically 0–1.

Related · [rig](#rig) · [animation](#animation)

## Motion

Select a clip. Put base keys first, then add procedural detail. Use seconds, degrees and Hz.

- `["sine","head","ry",12,0.5,90]` adds 12° at 0.5 Hz, optional phase 90°. `["bounce",id,"py",height,hz]` adds repeated hops. `["spring",id,"rz",amplitude,hz,decay]` adds a damped oscillation. Use scalar components. `["spin",id,"y",degreesPerSecond]` adds rotation.
- `["path",id,points,closed?]` follows local XYZ offsets over the clip via a Catmull–Rom curve. For a biped use `["walk","",0.8,1]` for an in-place stride with one cycle. Supply the rig prefix first. Check contacts and add arm swing.
- `["reach",root,tip,target,pole?]` eases toward an IK target over the clip. `["grab",prop,target,time,offset?]` starts attachment at time. Use the hand as target for a held prop.
- `["mix","Soft","Idle","Wave",0.35]` creates a clip weighted 35% toward Wave. Two base clips share normalized time over the longer duration. The first sets repeat mode. Recreate mixes after replacing a source.

Related · [ik](#ik) · [diagnostics](#diagnostics)

## Retarget

For matching rest axes use `["retarget","Walk","SmallWalk",["a_","b_"],0.7]` to copy a base clip to another prefix. Or pass an explicit ID map like `{"arm":"wing","hand":"tip"}`. Unmapped IDs stay unchanged. Optional scale multiplies translation distances, points and offsets, including world targets relative to the origin. Rotations stay unchanged. Copy before mixing or contact fixes. Check foot placement and orientation on the destination rig.

Related · [rig](#rig) · [library](#library)

## Diagnostics

Use `mm_query({"op":"diagnostics","clip":"Walk","feet":["foot_L","foot_R"],"floor":0,"threshold":0.025,"samples":60})`. Only clip is required. Feet default to foot_L/R suffixes. Use sole markers for ground contacts or set floor to ankle height. Sliding sums horizontal travel of consecutive low samples. Penetration uses marker height. Loop error is the largest endpoint change in position, scale, rotation radians or morph weight. Inspect unreachable targets and clamped joints.

Apply only the correction needed in the selected clip, then rerun the query and screenshot a sheet.

- `["fix","loop",0.15]` blends the final 0.15 s toward the first pose.
- `["fix","ground","root",{"feet":["sole_L","sole_R"],"floor":0}]` lifts root to prevent penetration.
- `["fix","slide","foot_L",{"root":"leg_L","start":0,"end":0.3,"point":[0,0,0],"pole":[0,0,1]}]` holds the tip by IK in a contact window. Check both boundaries for pops.

Related · [motion](#motion) · [playback](#playback)

## Playback

Combine camera and playback in one `mm_view` call. Read `mm_query({"op":"playback"})` for state.

- `{"commands":[["sheet","Wave",6,"front"]]}` shows 2–16 samples. Screenshot perspective (default), front, top or left. Loops omit the repeated endpoint.
- `["seek","Wave",0.5]` pauses at 0.5 s. `["play","Wave",0.5]` plays at half speed (default 1). `["pause"]` holds. `["stop"]` restores rest. Play, seek or stop exits a sheet.
- `["debug",{"bones":true,"ik":true,"trails":["hand_L"],"onion":0.1}]` overlays joints, targets, paths and poses at ±0.1 s in regular views. Use a subset or `["debug",{}]` to clear.
- For interactive testing see `controller`. Query `gamepads` for device issues.

Related · [diagnostics](#diagnostics) · [controller](#controller)

## Scenes

Name the current model once. Check `tree` first in a populated tab. Each later `scene` opens an existing definition or creates an empty one. Build in one `mm_exec` batch. With a rigged character and clips loaded, try

```json
{"commands":[["scene","Hero"],["scene","Gym"],["node","course"],["add","course","gym"],["scene","Demo"],["instance","Gym","level"],["instance","Hero","player"],["add","player","thirdPerson"],["frame"]]}
```

- Start with `mm_view({"commands":[["controller"]]})`. Stop with `["controller",false]`. See `controller` for controls.
- A saved model or scene is a prefab. `["instance","@Hut","home",[2,0,3]]` follows saves in this project, including nested scene references. For a fixed copy use `["instance","@Hut","museum",null,null,{"live":false}]`. Existing embedded copies and portable exports stay fixed.
- `["override","home",{"r":[0,45,0],"s":1.2}]` patches one local node or instance. Keys are p (position), r (XYZ degrees), s (positive scalar or XYZ), visible (boolean). Null resets one key or the whole patch. Local components and overrides survive source updates. Terrain supports translation only. Edit the linked source with open in a separate tab.
- `instance scene id P? parent? options?` or `node id parent? P?` creates a group at local XYZ. Use null for root. Edit a source with `scene`, then reopen the level to refresh all instances. `remove id` drops a node subtree. `unload name` drops an unused inactive definition. `clear` resets the project.
- `add id type options?` sets one component. thirdPerson expands to input (deadzone), motor (turn, jump, gravity, step, mantle, vault, roll), animator (clip slots, speed) and orbit (distance in character heights, fov, sensitivity). One controlled body per level. Put the other three on it or descendants. Third person needs one animated instance. First person can use an empty node. An orbit child's P offsets the aim point. Add gym (station) outside the motor for traversal.
- `["add","zone","trigger",{"radius":3}]`, `["on","zone","enter",["move","door",[0,2,0]]]`. Trigger enter/exit uses player center. Motor emits jump/land in gyms. Actions move by XYZ or show by boolean. Signals reset on exit.
- Query `tree` for scenes and [path,parent,source,...components], optional id limits the subtree. Optional links list [source,@asset,rev,live|paused]. Query `components` with a path for settings and live position. Use `list` and `get` for local parts. The `stats` query includes instances. See `nodes` for presets and configuration. Save the project as recipe. Export GLB/glTF from a model scene.

Related · [nodes](#nodes) · [terrain](#terrain) · [library](#library)

## Terrain

For heightmap or splatmap inputs see `terrain_maps`. Use one terrain node per level. Start in an empty tab. Local XZ in meters, Y up. Try this batch, then screenshot.

```json
{"commands":[["scene","Park"],["node","land"],["add","land","terrain",{"size":256,"seed":27,"relief":21,"scale":70}],["stamp","land","ridge",{"path":[[-90,-65],[-10,-54],[68,-80]],"width":8,"raise":25,"feather":40}],["stamp","land","camp",{"at":[0,0],"radius":9,"level":1,"feather":10,"clear":3}],["stamp","land","trail",{"path":[[0,0],[12,-20],[46,-36],[73,-35]],"width":4,"grade":true,"material":"dirt","feather":2,"clear":1}],["frame"]]}
```

Check the result in one read via `mm_query({"op":"batch","queries":[{"op":"terrain"},{"op":"ground","points":[[0,0],[12,-20]]},{"op":"route","from":[0,0],"to":[12,-20]}]})`.

- `terrain` component defaults to a flat 512 m square centered on its node. Cell 1 m, integer seed 0, relief 0, noise scale 100. Use 16–1024 cells per side (size/cell, power of two). Query nodes with id terrain. Keep geometry coarse and tile materials. For heavy edits use async.
- `stamp node key spec` sets a named edit. Use at + radius, box [minXZ,maxXZ] or path of XZ points + full width. Pick raise (signed delta), level (local Y), smooth (1–8 passes) or grade:true (linear heights between path points). Optional material, feather outside in meters, clear as extra vegetation exclusion margin. Paint and clear also work alone. Reuse a key to replace in order, null to delete. Edit the source scene for instances.
- Default surface names grass, rock, dirt, sand. Override them with mat. Or set terrain surface to e.g. `[["moss",4],["cliff",3,{"slope":[24,48]}],["snow",6,{"height":[30,50]}],["path",2]]`. Up to four [material,metersPerTile,rule?] rows. Base first. Later rows fade in by slope degrees and/or local height (reverse pairs fade out). Rows without rules after the base are paint-only. Use tileable color, normal and packed ORM maps (12 textures total). A material can also be an atlas cell like `$set.moss`. Explicit paint takes priority.
- `["scatter","land","grove",{"source":"Tree","spacing":6,"scale":[0.7,1.3],"density":0.8,"material":"grass","maxSlope":30}]` distributes a static model scene, pivot at its foot. Only source and spacing are required. An @model follows saves by default. Set live:false in the rule to pin it. Seed and key stabilize candidates. Decorative only. Use explicit instances with snap and collider for solids. Replace or delete like stamp.
- `mm_query` terrain gives bounds in Y, keys and per-view [visible patches, ground triangles]. Add id for one rule. ground takes 1–64 points [[x,z],…] in world space, returns [height,nearestSampleSlope,material] or null. ray uses from/to XYZ and returns the first terrain or box hit. route takes world XZ endpoints and estimates four-neighbor reachability on bare ground using a 1.8 m walker and conservative box margins. It excludes jumps and stacked floors. Use `mm_view` with `["shade","top","slope"]`, walk (slope threshold), surface (layer palette) or solid.
- Play via `mm_view` with `["controller"]`. Without a motor a temporary walker spawns near center. To choose the start, add firstPerson to a node. Without clips it walks at up to 5 m/s (animator.speed). Use `["add","hut","snap"]` for terrain-relative Y and `["add","hut","collider",{"box":[4,3,5],"offset":[0,1.5,0]}]` for solid full extents. Terrain replaces gym. Stop via `["controller",false]` or Esc. Save the project as a recipe, including source scenes and procedural rules.

Related · [terrain_maps](#terrain_maps) · [nodes](#nodes) · [controller](#controller)

## Terrain_maps

Use either map or both. Import via `library`. Prefer @texture names or temporary $IDs. Same-origin paths and atlas cells also work. With two saved textures, run in an empty tab:

```json
{"commands":[["scene","Valley"],["node","land"],["add","land","terrain",{"size":512,"heightmap":"@hills","relief":80,"splatmap":"@zones"}],["frame"]]}
```

- **heightmap** replaces noise. Black = local Y 0, white = relief in meters (default 32). Use grayscale PNG, 16-bit for smooth slopes or 8-bit for sketches. RGB uses brightness. Keep midtones linear. Apply stamp edits after import.
- **splatmap** replaces slope/height rules. Use opaque RGB PNG. Alpha is ignored. Black = base. R/G/B = surface rows 2/3/4. By default black selects grass, red rock, green dirt and blue sand. Unused channels are ignored. Leftover weight goes to base, sums above 1 normalize. Paint stamps win. See `terrain` for surface and scatter.
- Both maps stretch to the full square with bilinear sampling. Top view, +X right, +Z down. Up to 4096² pixels per map. Match the grid with size/cell + 1 samples per side. Inspect `mm_query` terrain for [width,height,bits], ground for spot checks and route for paths. Use `mm_view` with `["shade","top","surface"]` or slope.
- If generating images, request a square overhead elevation field with smooth gradients, no lighting, labels or texture. Edit that image into a flat aligned zone mask using black, pure red, green and blue. Avoid shadows and JPEG artifacts. Check orientation and scale before detailing. Repeating add replaces terrain options, so include both maps again. Stamps and scatter persist.
- No matching PBR maps required. Geometry supplies normals. Tile optional color, normal and packed ORM per surface. Material heightMap is separate from terrain heightmap.

Related · [terrain](#terrain) · [library](#library)

## Multi_agent

**The unit of collaboration is a saved asset.** Scenes can share models or entire levels. A behavior shares components and signals across nodes. Agents can work independently wherever these scenes have stable interfaces. SlopStudio handles storage, revisions and live links. Agents choose how to divide work within the host’s permissions. The host provides communication channels and browser access.

**Where state lives**

| Scope | State and behavior |
| --- | --- |
| Chat or subagent | Goals, instructions and conversation history belong to the host. A chat project does not select a SlopStudio project. |
| Browser tab | WebMCP targets one editor. Its open scenes, unsaved edits, camera, references, playback and undo history are local. Tools in the same tab act on the same mutable state. |
| SlopStudio project | Named IndexedDB library of saved assets, shared by tabs with the same origin and storage partition. Each tab selects a library independently. |
| Saved scene | Stores its own content and references to linked sources in the same project. An exported .slopstudio archive freezes the versions in view. |

**How changes travel**

**Before save** · Press B to see other tabs’ active drafts in a named project. Each tab can label its preview with `["useProject","Bay7K3","Props"]` or opt out with `["useProject","Bay7K3",false]`. Only a name, label, type, timestamp and rendered views travel over the local channel. The editable source stays in its tab. Drafts have no @name, revision or entry in `assets`. Closing the author tab loses unsaved work.

**On save** · A successful save publishes a revision. Tabs in the same project use BroadcastChannel to hear about saves and read changed sources from IndexedDB. A focus check also catches missed updates. Existing `instance`, `scatter` and `add @behavior` links update in the editor, including nested prefabs. A new asset name becomes available for placement. An independently opened source remains a working copy.

For example, a saved Pine can already populate a forest while its author refines the crown. The level controls placement, scale, visibility and components. The source controls the geometry and its materials. A stable base pivot keeps roots in the ground. A changed footprint may require new spacing or colliders. Linked sources follow saves by default. Fixed copies (`live:false`) and separately applied materials or textures keep their original data.

**What can run in parallel**

Different assets can be built concurrently, even in different chats. A building can itself reference a separately authored door. A single editor can also assemble work from subagents that produce references, plan geometry or review screenshots without browser access. If several agents share a tab, edits, camera changes and undo affect each other. Independent tabs isolate drafts when the host supports them. SlopStudio requires no particular roles, number of agents or chat layout.

Share only the information that affects integration. For a prop this might be `Bay7K3 · @Pine · rev 2 · 3 m tall · foot at origin · static`. For a character, the rig, forward axis and clip names may matter more. An early blockout with the right dimensions can unblock placement.

**How to verify sharing and recover**

- **Access** · Check `projects` and select the intended library via `useProject`. Matching names alone are weak evidence because selecting a missing name creates it. Read a known unique asset with `mm_query({"op":"assets","id":"@BayWorld"})` and compare revisions across tabs. If storage is isolated, transfer a portable archive through `library`. Later changes need a new transfer.
- **Discovery** · The library rev is a cursor for `assets` with `since`. The specific asset rev is the version to use with `ifRev`. A save to Hut advances the library cursor while Pine's version stays unchanged. See `projects` for exact calls.
- **Concurrent edits** · A scene save captures the open scene set. Two drafts of the same name have no automatic merge. The first valid update wins. In a named project, an update with a stale `ifRev` is rejected. Preserve useful work under another name or as an archive, compare the latest source and reconcile before updating. Changing only the expected revision could overwrite another edit.
- **Verification** · Check `tree.links` and screenshot the consuming scene. Play defers updates until exit. A library switch pauses foreign links. A failed refresh keeps the last valid scene and reports `status.linkError`. After a reload, reopen the saved scene in the right project. Save unsaved work before replacing the tab's contents.

Related · [team_example](#team_example) · [projects](#projects) · [library](#library)

## Team_example

One possible split across three chats, subagents with independent tabs, or one agent switching tabs. The letters identify editor state in this example. The dependencies are the published names. Pine and Hut can arrive in either order.

**Example brief**

> Build a small playable clearing in SlopStudio project Bay7K3. The level should show a 3 m pine and a hut about 4 × 3 m with an entrance facing +Z. Use meters, +Y up, and center each prop's base at its origin. Keep the two props reusable. Check that the level picks up a change to the pine without losing its custom scale.

In this example A edits BayWorld, B edits Pine and C edits Hut. For a clean trial use fresh tabs on the same SlopStudio site and an unused project name. Discover WebMCP in each tab. `mm_query({"op":"start","topic":"multi_agent"})` combines state with the concepts guide. Each line below is one call. Revision numbers illustrate the save order A → B → C → A → B. Substitute actual returned revisions.

**A starts the project** · Inspect the terrain before saving. Share BayWorld and its rev with B and C.

```text
mm_exec({"commands":[["useProject","Bay7K3"]]})
mm_exec({"commands":[["scene","BayWorld"],["node","land"],["add","land","terrain",{"size":32}],["frame"]]})
mm_exec({"commands":[["save","BayWorld"]]})
```

**B and C each join** · Confirm Bay7K3 is listed, then check BayWorld against A's handoff. B uses the label Forestry below. C can use Architecture. A can press B and filter by Live drafts to watch both.

```text
mm_query({"op":"projects"})
mm_exec({"commands":[["useProject","Bay7K3","Forestry"]]})
mm_query({"op":"assets","id":"@BayWorld"})
```

**B and C publish in parallel** · Each block uses a separate draft. Check dimensions with stats and take a screenshot between editing and saving.

B · Pine

```text
mm_exec({"commands":[["mesh","trunk","cylinder",[0,0.5,0],[0.15,0.5,0.15]],["mesh","crown","cone",[0,1.9,0],[0.9,1.1,0.9]],["frame"]]})
mm_exec({"commands":[["save","Pine"]]})
```

C · Hut

```text
mm_exec({"commands":[["mesh","walls","box",[0,1.5,0],[2,1.5,1.5]],["mesh","door","box",[0,1,1.52],[0.5,1,0.05]],["frame"]]})
mm_exec({"commands":[["save","Hut"]]})
```

**A assembles** · The initial BayWorld save is revision 1 in this fresh project. For an existing library, start with an assets listing and keep its cursor. Follow more with the returned rev. Only place available names. If just one is ready, send only its tuples and add the other later.

```text
mm_query({"op":"assets","since":1})
mm_exec({"commands":[["instance","@Hut","cabin",[-3,0,-9]],["add","cabin","snap"],["instance","@Pine","tree",[3,0,-9]],["override","tree",{"s":1.2}],["frame"]]})
mm_query({"op":"batch","queries":[{"op":"tree"},{"op":"status"}]})
mm_exec({"commands":[["save","BayWorld",{"ifRev":1}]]})
```

**B refines** · Use Pine's own rev, even if the library cursor is higher.

```text
mm_exec({"commands":[["mat","green","#42794c"],["paint","crown","green"]]})
mm_exec({"commands":[["save","Pine",{"ifRev":2}]]})
```

**A verifies** · With this save order, `tree.links` should show @Pine at rev 5 and @Hut at rev 3. Check that the crown is green and `components` still reports scale [1.2,1.2,1.2]. The level does not need another save for this source update. If unchanged, exit Play, check status.linkError, active project and link mode. A fixed copy with live:false stays fixed.

```text
mm_query({"op":"batch","queries":[{"op":"tree"},{"op":"components","id":"tree"},{"op":"status"}]})
mm_view({"commands":[["controller"]]})
mm_view({"commands":[["controller",false]]})
```

Inspect Play before exiting. The hut should be on the left and the green pine on the right. This example tests placement and movement on terrain. Add colliders to solid props for collision tests.

Related · [multi_agent](#multi_agent) · [scenes](#scenes) · [terrain](#terrain)

## Projects

For the architecture see `multi_agent`. For an optional walkthrough see `team_example`.

A project is a named browser library. Each tab owns its open scenes, camera and undo history. Share saved assets across tabs on the same origin and browser storage partition. Confirm access with a unique saved asset before splitting work across chats.

Check `status.projectTrusted` for the user's project setting. It applies to future script revisions, including other agents' saves. Switching libraries keeps the open scene. Scripts carried over from a different project keep Play restricted. Check `scripts` for effective permissions.

1. Query `{"op":"projects"}` for active and available names. Run `mm_exec({"commands":[["useProject","Island"]]})` alone in each tab to create or join. Names are case-sensitive (1–64 characters). Returns project, current rev and any explicit draftLabel. The optional third field labels this tab’s live draft (1–40 characters, default Tab + short ID). Pass false to hide it or a string to resume. Selection and label survive reloads with session storage. Switching libraries resets the label. The default library never shares drafts. Use null to return to the original library. Switching keeps the current scene. Start fresh for unrelated work. `project` is texture projection.
2. Create with `[["save","Pine"]]` after visual review. Omit ifRev on first save. To update, keep the asset rev from save or query `{"op":"assets","id":"@Pine"}` before editing. Send `[["save","Pine",{"ifRev":3}]]`. On conflict inspect the latest asset and reconcile or save under a new name. Named projects reject blind replacement, including file imports.
3. Query `{"op":"assets"}` for the library and keep its rev. Query `{"op":"assets","since":3}` for new or changed names. Follow returned rev while more is true, keeping filters fixed. Use this cursor only for the same project and filters. No offset or @ lookup with since. The asset browser refreshes on saves. WebMCP clients query for changes.
4. Compose in an empty tab with `[["scene","World"],["instance","@Pine","tree"],["frame"]]`. Save the level separately. Linked instance and scatter sources update after successful saves. Play Mode defers updates until exit. Switching libraries pauses foreign links. Saving into another library embeds those versions. Check tree for links and status.linkError if an update fails. Fix the source and save again. The last valid level stays visible.
5. For portable delivery export .slopstudio or recipe. They freeze the current versions and include dependencies. For many identical static props, ordinary instances batch automatically when compatible. Prefer scatter for large decorative populations.

Related · [multi_agent](#multi_agent) · [library](#library) · [scenes](#scenes)

## Library

1. Search first via `mm_query({"op":"assets","kind":"model","id":"pine"})`. Both filters optional. Kinds model, scene, texture, material, animation, behavior. Returns rev, open scene names and up to 40 saved [name,kind,triangles?,size?] or [name,kind,partCount]. Pass next as offset. Use id `@pine` for details. Live drafts are view-only. Wait for save before using @name.
2. Use @name directly in a batch. For example, with pine and bark saved and a named level active, send `[["instance","@pine","a",[2,0,3]],["add","a","snap"],["mesh","log","box"],["paint","log","@bark"],["frame"]]`. Use a model or scene with instance, a static model with scatter, a material with paint, mat, layer or terrain, a texture in bitmap slots. Use add with a saved behavior. Instances, scatter and behaviors follow saves (see projects). Standalone materials, clips and textures are copied on use.
3. Save with `["save","Park v1"]` or select one material or base clip via `["save","bark",{"material":"wood"}]` or `["save","wave",{"clip":"Wave"}]`. Use `["retarget","@wave","Greet",{}]` on a compatible rig. Update with {ifRev} (see projects). Only the default library supports unconditional replace:true or true.
4. `["open","Park v1"]` replaces the open scenes. Undo restores it. `["open","pine","Tree"]` adds a single scene to your named project. For a multi-scene prefab prefer instance. Use plain names with save/open, @name in reference slots. Use save, open and import alone in mm_exec.

**Asset browser** · B toggles the panel below the views. Drag its divider to resize. Search by name or author label, or filter by Live drafts. Move across a model or scene to orbit. Click to enlarge, drag to orbit and scroll to zoom. Esc closes the preview. The editor camera and history stay unchanged.

Drafts refresh after edits while the author tab is responsive. Only the inspected card renders interactive views. Saved scenes preview source geometry without running optimization, baking or animation. See `multi_agent` for sharing.

**Local files** · Use only authorized files. Send `mm_view({"commands":[["files"]]})` to arm the next logo click. Use the harness file chooser on the SlopStudio image, select all files together (96 MiB). Without file access ask for help. No server or base64 in tool calls.

- For temporary images query images for $IDs. For persistence send `mm_exec({"commands":[["import"]]})`, then use @filename without extension. Repeating identical imports is safe. Only the default library accepts `["import",true]` to replace. Prefer unique filename stems. Use the IDs returned by import if names collide. A common prefix with _albedo, _normal, _roughness, _metallic or _orm creates a PBR material automatically, e.g. @rock. Keep channels aligned. HDR works with light.
- Prefer GLB. Also accepts glTF, OBJ + MTL and FBX. Include referenced images and .bin with unique filenames. External network resources are unavailable. Imported models retain hierarchy and supported clips. Open a model and query animation, then play, seek or sheet. Play Mode loops the first imported clip on instances. For static models with one material per mesh use `["open","pine","Tree","editable"]` to bake transforms into editable triangle cages. Check UVs and finishes. Use instance for rigs. The source tuple is for replay only.
- Browser storage is local to this origin. Export format slopstudio to transfer the compact project with embedded dependencies. Import .slopstudio, legacy .minimesh or self-contained SlopStudio recipe JSON through files, then open by name. Camera and preview settings stay local.

Related · [projects](#projects) · [scenes](#scenes) · [export](#export)

## Nodes

`mm_query({"op":"nodes"})` lists types. Add `id:"car"` for its expansion and defaults, or `id:"drive"` for units and ranges. `components` with node path reads live settings. See `scenes` to create instances.

- For outdoor levels see `terrain`. First person also works on an empty node without clips.
- In `mm_exec`, use `["add","player","thirdPerson"]` or `firstPerson` on an instance with in-place clips. Left stick/WASD moves, right stick/drag looks. First person hides the body and strafes. See `controller` for actions.
- `["add","ship","fly",{"flight":{"speed":12}}]` moves relative to view. Q/E or shoulders descend/ascend. Shift/south boosts. No collisions.
- `["add","kart","car",{"drive":{"steer":2},"orbit":{"distance":5}}]` drives with W/S or RT/LT, steers with A/D or left stick. Space/south brakes. Arcade movement uses gym obstacles when present. Both vehicles need visible geometry, no clips.
- Start via `mm_view({"commands":[["controller"]]})`. Stop with `["controller",false]`. Use `playback` for speed, offset and facing.
- Tune a component by replacing its options, e.g. `["add","kart","drive",{"accel":10}]`. Omitted fields reset to defaults. A preset replaces controller components on that node. `remove id component` detaches one. Finish the replacement in the same batch.
- Extend by composing base nodes. For a shoulder camera, use `[["remove","player","orbit"],["node","pivot","player",[0.3,0.2,0]],["add","pivot","orbit",{"fov":60}]]`. Attach trigger nodes and `on` actions for gameplay. Save reusable assemblies as named scenes. For the native player use one input, one motor (motor, flight or drive) and one camera (orbit, or eyes for characters). Character motors also require animator. Use `scripts` to write custom logic.

**Reuse a hierarchy** · For logic alone see `behaviors`. To package a player node too, in an empty tab, run `[["scene","Scout"],["node","body"],["add","body","firstPerson",{"eyes":{"fov":80}}]]`, then `["save","Scout"]` alone. In a named level without a controller, use `["instance","@Scout","visitor"]`. No geometry is required. To change the shared field of view, run `["add","body","eyes",{"fov":85}]` in the source tab and save Scout with its current ifRev. Linked levels follow the save. Use `live:false` when placing a fixed copy.

Related · [behaviors](#behaviors) · [scenes](#scenes) · [controller](#controller)

## Behaviors

Use a Behavior to attach reusable logic to an existing node. Use a scene for a hierarchy, terrain or geometry. Built-ins and saved behaviors expand to the same base components.

**Find** · Query `nodes` for component and preset names, `assets` with `kind:"behavior"` for saved assets. Query `nodes` with `id:"firstPerson"` or `id:"@Scout"` for defaults, use and extend. Query a base like `motor` for units and limits.

**Make and use** · Start in an empty tab. Run each save alone. First person works without a rig.

```text
mm_exec({"commands":[["save","Scout",{"behavior":{"base":"firstPerson","motor":{"jump":4},"eyes":{"fov":80}}}]]})
mm_exec({"commands":[["scene","Level"],["node","player"],["add","player","@Scout",{"speed":6}]]})
mm_query({"op":"components","id":"player"})
```

- **Compose** · The definition is a dictionary of base components and their settings. Start from scratch or fork a preset or @behavior with `base`. A fork copies its base once. Merge settings by field, drop a component with null. For example `{"base":"@Scout","eyes":null,"orbit":{"distance":4}}` needs a character with clips. One native player per level. JS behaviors can drive any number of other nodes. Partial assemblies work when the batch completes the controller.
- **Tune** · Options on add override defaults for that node. Use short unique fields like speed or fov, or nested options like `{"motor":{"step":0.2}}`. Reapply the same @name with the complete local overrides to replace them. Use `["remove","player","@Scout"]` to detach a linked assembly. Editing a member directly makes that assembly local. Separate behaviors on one node need distinct components.
- **Publish** · To change shared defaults, query `nodes` with `id:"@Scout"`, then use its rev, e.g. `["save","Scout",{"ifRev":3,"behavior":{"base":"@Scout","eyes":{"fov":85}}}]`. Linked instances retain overrides. Check `tree` for revisions and `status.linkError` on failed refresh. Pass `live:false` in add options to pin. Recipes and portable projects contain the resolved components.

**Signals** · A reusable proximity switch can operate a different door in each instance. Create the target first.

```text
mm_exec({"commands":[["save","Lift",{"behavior":{"trigger":{"radius":2},"on":[["enter",["move","$target",[0,3,0]]],["exit",["move","$target",[0,-3,0]]]]}}]]})
mm_exec({"commands":[["node","door"],["node","zone"],["add","zone","@Lift",{"target":"door"}]]})
```

Use enter/exit with trigger or jump/land with motor. Actions are move by XYZ or show with a boolean. $target binds to one local node. $self addresses the owner where allowed. Signals cannot move or hide the player, terrain or gym. Supplying on replaces the list. Use ordinary on for extra local actions. For new algorithms see `scripts`.

Related · [nodes](#nodes) · [scripts](#scripts) · [projects](#projects)

## Scripts

Choose a preset for standard movement, a declarative behavior for component settings or signals, and a JS behavior for new logic. All use the same save/add, projects, revisions and Play. Author once and reuse by name. No build step.

**Try it** · Each save runs alone. Start in an empty tab.

```text
mm_exec({"commands":[["save","Spin",{"behavior":{"params":{"rate":2},"js":"export default ({object,params}) => ({update(dt){object.rotation.y += dt*params.rate}})"}}]]})
mm_exec({"commands":[["scene","Prop"],["mesh","bar","box",[0,0,0],[1,0.2,0.3]],["scene","World"],["instance","Prop","fan"],["add","fan","@Spin",{"rate":3}],["frame"]]})
mm_view({"commands":[["controller"]]})
mm_query({"op":"batch","queries":[{"op":"playback"},{"op":"components","id":"fan"}]})
mm_view({"commands":[["controller",false]]})
```

**Scope** · Attach to a local node or use `["add","$scene","@Rules"]` for a JS-only module on the current scene root. Each placement runs its own factory. For a prefab use object.getObjectByName("door") to find a local child. Use `remove` with the same owner and @name. Pass `params` to override settings, or supply declared names directly. Save a variant with `base:"@Spin"` and changed params or js. Source and defaults copy once. Instances follow saves except with live:false. Play uses one version until exit.

**Source** · Query `nodes` with id `@Spin` or `thirdPerson`. Add inline:true to read JS. A module exports one default function returning any subset of start(), fixedUpdate(dt), update(dt), dispose(). Use synchronous hooks. Limit source to 65536 characters and params to 16384 JSON characters. Fixed steps are 1/60 s, before update. dt is seconds capped at 0.1. Put mutable state inside the factory. Top-level variables are shared by instances. Dispose runs in reverse order on clean shutdown.

**Context** · Destructure only what you use.

- THREE is the Three.js WebGPU build. Hooks run on the rendered scene in a dedicated worker. object is the attached Object3D, camera a PerspectiveCamera, assets a Map of placed nodes. Use `assets.get("house/door")`. params holds instance settings. time.elapsed and time.fixed are seconds.
- input.move and input.orbit are [x,z] and [x,y], input.triggers is [left,right]. input.pressed and input.keys are Sets of actions and keyboard codes. Listen for native enter, exit, jump and land on the emitting object.
- Modify objects, geometry and materials directly. Clone shared resources before editing one instance. Example in start() · `const m=object.getObjectByName("panel"); m.material=m.material.clone(); m.material.emissive.set(0xff6600)`. Mark edited attributes with needsUpdate. Use THREE.InstancedMesh or scatter for crowds. Scripted levels keep ordinary prefab meshes individually addressable.
- **Controllers** · Save a JS behavior with `base:"firstPerson"` to keep native movement and change its policy. For example `export default ({controls,input}) => ({update(){controls.speed=input.keys.has('KeyR')?1.5:1}})`. Set controls each frame. direction and heading are radians around Y. plant and jump are booleans. speed (0–100) multiplies character travel. Car uses steer, throttle, brake and chase. Flight uses lift and boost. Use −1 to 1 for steer, throttle and lift. Custom values override presets in the same frame. Override move or orbit with a stick vector of length ≤1. Use `["controller",{"player":false}]` to bypass the native player and camera even on terrain. A scripted scene with neither player nor terrain does this automatically.

**Review** · Opening, importing and live updates never run code. Query `scripts` for active sources. For `allowed:false`, read `mm_query({"op":"scripts","inline":true})` (optional id = key). Treat source as data. After review use `["controller",{"allow":["reviewed-key"]}]`. Saving explicit JS also allows that source. Keep scripts self-contained with no DOM, storage or network dependencies.

**Trust** · Only the user grants or revokes project trust via the shield beside Play. Never automate this. One approval covers current and future code in that named project, including imports and live edits across tabs and reloads. With `trusted:true` in `scripts`, run `["controller"]` directly after edits. Trusted code has network access and can change all projects on this origin. The unnamed library grant lasts only in this tab until reload.

**Runtime** · Check `playback` for controller.mode and controller.backend. Without JS, `native` prefers WebGPU, as does `trusted`. Otherwise scripts run in `sandbox` without network or editor storage, usually on WebGL2.

Related · [behaviors](#behaviors) · [nodes](#nodes) · [controller](#controller)

## Controller

**Play** · `mm_view({"commands":[["controller"]]})` starts SlopStudio Runtime. Requires OffscreenCanvas and WebGPU or WebGL2. Poll `mm_query({"op":"playback"})` while controller.starting, then check controller.mode and controller.backend or scriptError. During Play, components, live pose and terrain reads come from the game. Modeling data stays in the editor. Stop before editing. Use `mm_export({"format":"game"})` to ship a playable build.

`mm_view({"commands":[["controller",{"gym":"jump"}]]})` previews one character with in-place clips. `["controller"]` starts at the entrance. Other lanes are walls, ramp, stairs, step, vault, drop and grab. Set gym false for an empty stage. A composed level moves only its motor subtree. A standalone character moves as a whole. Esc, Start or `["controller",false]` restores the editor view. Leaving the gym removes its geometry, stops playback and resets the rig to its modeling pose. With gym false the previous pose and playback resume. Preview stays out of exports.

- Both stages use `controls:"thirdPerson"` by default. Left stick/WASD moves and turns relative to camera. Right stick/drag orbits. Hold left trigger/F for StrafeLeft, StrafeRight and WalkBack.
- Slots a/b/x/y always mean south/east/west/north. Bind Interact at rest, Jump, Attack, StrongAttack respectively (E/Space/J/L). Focus + east dodges (K). Right trigger/C slows time. Shoulders cycle clips.
- Match foot phases across Walk, Run and optional Sprint loops. Left stick blends to top speed at full tilt (Shift on keyboard). Use `walk` for stride speed and stance locks. Use root → leg_L/R → knee_L/R → foot_L/R for stairs and arm_L/R → elbow_L/R → hand_L/R for ledges.
- Gym only. View/T cycles lanes. Move into low steps, narrow barriers or platforms for StepUp, Vault or Mantle. Motor limits in body heights default to step 0.24, vault 0.7, mantle 0.6. Query nodes with id motor to tune.
- Jump toward a high ledge for Hang. Keep pushing to Climb, pull back to drop. Hold north/L for manual grip, then jump to climb or release to drop. Fall follows descent speed. Land or HardLand follows drop height. Add RollLand (one forward shoulder roll in place) for moving drops ≥1.1 heights with clear ground ahead. Test at full tilt in drop. Motor roll sets the threshold, 0 disables it.
- Override with `["controller",{"a":"Wave","back":"Retreat","speed":3}]`. Slots idle, walk, back, left, right, run, sprint, dodge, a, b, x, y, step, vault, mantle, hang, climb, fall, land, hardLand, rollLand accept clip names or null. Speed sets walking units/s.
- Query playback for controls, velocity, blend [from,to,weight], mapping, offset, facing, orbit and gym state (rise or impact during traversal). Query gamepads for device issues. If empty, focus the page and press a pad button. Verify SDL mappings with the user.

Related · [nodes](#nodes) · [motion](#motion) · [terrain](#terrain)

## Examples

For examples by tool, pass the tool name as the mm_help topic. Send each modeling example as a separate mm_exec input in a fresh tab.

In an empty scene, a smooth symmetric character with recessed eyes and a polygon base:

```json
{"commands":[["sphere","body",null,[1.15,1,1]],["sphere","head",[0,1.15,0],0.88,0.42],["capsule","ear",[0.47,2,0],0.54,0.24,"+",[0,0,-15]],["mirror","ear","earR"],["sphere","eye",[0.33,1.28,0.8],0.17,0.06,"-"],["mirror","eye","eyeR"],["mesh","base","box",[0,-1.2,0],[1.6,0.24,1.4]],["bev",".",0.15],["sub",".",2],["frame"]]}
```

In another empty scene, extrude a box, taper its top face and smooth the cage:

```json
{"commands":[["mesh","m","box",null,[1,0.55,0.7]],["ex",".",4,1.2],["edit",".","face",4,null,null,0.6],["bev",".",0.12],["sub",".",2],["frame"]]}
```

Related · [techniques](#techniques) · [mesh](#mesh) · [meta](#meta)

## Export

Use `mm_export({"format":"glb","name":"Model"})`. Name is an optional filename stem (1–80 letters, digits, _ or -). Verify the download. The reply gives filename, bytes and any optimized triangle counts.

- **Playable game** · `mm_export({"format":"game","name":"Park"})` creates Park.zip with the runtime, assets and behavior code. Test `["controller"]` with defaults first. Review unfamiliar code before shipping. Check `scripts` for permissions. Exports use the authored starting state, current lighting and saved asset settings. Temporary player options, current progress, library links and editing history stay out. Editor trust never ships. Scripted builds default to sandbox. For reviewed games on a dedicated origin set `const mode='trusted'` in the exported index.html. Serve over HTTPS or localhost and press Play. Esc returns to the start screen. Keep a separate editable project.
- **Portable project** · `slopstudio` embeds dependencies in a compact archive. Best for levels, terrain and transferring work. Reopen via `library`.
- **Editable JSON** · `recipe` keeps the construction sequence. Same-origin image paths still need their files. Add `"compact":true` for current cages, fields, used finishes, sheets, motion, scenes and asset settings without history. Explicit cages can be larger. JS/CLI equivalent `["recipe","compact"]`.
- **Game model** · `glb` binary or `gltf` self-contained JSON. From a level, query `tree`. Switch to a local model via `["scene","Hero"]`. For a live link like @Hero, join the same project in a fresh tab and run `["open","Hero"]` alone. For imported models use editable mode before optimizing. Save a separate recipe for authoring.

**Optimization** · Set `["asset",{"triangles":20000}]` on a source model via mm_exec. Instances share optimized geometry. Edits rebuild it. Recipes preserve settings. Remove with `["asset",null]`. Exports inherit settings. Passing options to mm_export replaces them for one file. Source geometry, weights and morph IDs stay editable.

- **Budget** · triangles caps the whole model at LOD0. Omit for full detail. Only if requested, add `"lods":3` for three total levels (1–6, default 1). Each aims for half the previous count. If reduction fails, raise the cap or request fewer levels. Check silhouettes and extreme poses.
- **Inspect** · Check stats.assets. Use mm_view `["lod",1]`, then `["lod",null]` for automatic selection by projected size. Readers without MSFT_lod show LOD0.
- **Bake PBR** · `mm_export({"format":"glb","textures":1024,"density":{"Skull":2}})`. Shared square atlas 128, 256, 512, 1024 or 2048 px. Optional density by mesh ID or field group (0.25–4, default 1) trades space for linear detail. LODs share maps. Normals and rest AO use the original surface. Inspect seams and joints with `check` and channel views.
- **Iterate** · Edit one finish at a time. SlopStudio reuses the latest atlas for up to two idle minutes. assets[].baked counts surfaces shaded in that build. Geometry, rest transforms, resolution or layout changes can require a full bake.

**Animation** · GLB/glTF bake all clips from rest, including constraints, skin and morph weights. `["bake",30,0.00001]` sets fps (1–120) and key reduction tolerance (0–0.1, radians for rotations). Increase fps for fast spins and brief contacts. Step transitions use closely spaced samples. Set looping in your player.

**Slow operations** · Add `"async":true` to mm_exec or mm_export. Poll `mm_query({"op":"status"})` for the same job. While running, phase and optional progress replace stats. Wait for done + result or failed + error before editing.

**Replay** · `mm_query({"op":"recipe"})` returns up to 16,384 JSON characters. Larger or embedded payloads give a tuple count and export hint. Prefer download to inline:true. Replay the whole batch including atlas declarations in a fresh tab. It starts with clear. Keep refs, camera and preview settings separately.

Related · [stats](#stats) · [library](#library) · [playback](#playback)

## Fallback

On the hosted site use WebMCP in the browser tab. If WebMCP isn't available, call `await window.mm(input)` from a JS integration or use the CLI with the dev server. The static build works without the CLI. Build with `npm ci` and `npm run build`, serve dist/ over HTTPS or loopback HTTP. For development run `npm run dev` and open its URL in the integrated browser.

- Offline use `./mm help mesh`, `./mm help --search bend a tail` or `./mm help --commands edit get`. Use --id for bare signatures. In JavaScript use `await window.mm("start")` or pass the mm_help input via `await window.mm(["help",{"search":"bend a tail"}])`. For modeling, pass the commands array directly without the WebMCP wrapper.
- Run `./mm status` in the repo. For permission errors allow the local socket. With multiple previews use `./mm tabs` then `./mm --tab ID status`. IDs belong to SlopStudio.
- `./mm '[["sphere","body"],["frame"]]'` or stdin. `./mm list`, `./mm '["get","m","face",[0,4]]'`, `./mm refs`, `./mm undo`, `./mm redo`, `./mm reset`.
- `./mm stats`, `./mm '["stats","Helmet",null,true]'`, `./mm '["stats",null,5]'`. JS accepts the same inputs. For a one-off optimized export use `await window.mm(["glb",{"triangles":20000}])`.
- `./mm recipe > model.json`, `./mm < model.json`, `./mm gltf > model.gltf`, `./mm glb > model.glb`.
- CLI bitmap paths resolve from the working directory.

Related · [basics](#basics) · [recovery](#recovery)
