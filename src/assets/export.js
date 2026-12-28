import { Mesh } from 'three'

// Add alternate meshes to the detached scene for Three's normal serialization.
// Move them out of the default scene in the final glTF, retaining the original
// pivot hierarchy, skin and animation samplers. Readers without MSFT_lod see L0.
export function attachLevels(exporter, scene, meshes, asset) {
  const alternatives = new Map()
  meshes.forEach((mesh, i) => {
    mesh.geometry = asset.levels[0][i]
    if (asset.materials) mesh.material = asset.materials[i]
    const others = []
    for (const level of asset.levels.slice(1)) {
      const alt = new Mesh(level[i], mesh.material)
      scene.add(alt)
      others.push(alt)
    }
    if (others.length) alternatives.set(mesh, others)
  })
  if (!alternatives.size) return
  exporter.register((writer) => ({
    afterParse() {
      const { json, nodeMap } = writer,
        hidden = new Set(),
        links = new Map()
      for (const [mesh, others] of alternatives) {
        const index = nodeMap.get(mesh)
        const base = json.nodes[index]
        const ids = others.map((obj, i) => {
          const id = nodeMap.get(obj)
          hidden.add(id)
          json.nodes[id] = {
            ...base,
            mesh: json.nodes[id].mesh,
            name: mesh.name + '_LOD' + (i + 1),
          }
          return id
        })
        links.set(index, ids)
        base.extensions = { ...base.extensions, MSFT_lod: { ids } }
      }
      const root = json.scenes[0]
      root.nodes = root.nodes.filter((id) => !hidden.has(id))
      for (const anim of json.animations ?? []) {
        for (const channel of anim.channels.slice()) {
          for (const node of links.get(channel.target.node) ?? [])
            anim.channels.push({ ...channel, target: { ...channel.target, node } })
        }
      }
      writer.extensionsUsed.MSFT_lod = true
    },
  }))
}
