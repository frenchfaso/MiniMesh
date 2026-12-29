// Compact adjacency for large frozen cages. Shared edges occur twice, which
// costs less memory than a JS Set of all edges. Only indexed neighbors count.
function adjacency({ vertices, faces }) {
  const offset = new Uint32Array(vertices.length + 1)
  for (const face of faces) for (const i of face) offset[i + 1] += 2
  for (let i = 1; i < offset.length; i++) offset[i] += offset[i - 1]
  const next = offset.slice(),
    neighbors = new Uint32Array(offset.at(-1))
  for (const face of faces) {
    let a = face.at(-1)
    for (const b of face) {
      neighbors[next[a]++] = b
      neighbors[next[b]++] = a
      a = b
    }
  }
  return { offset, neighbors }
}

// Multi-source Dijkstra, stopping at radius. The queue holds only the active
// frontier. Measure all lengths before moving any cage vertices.
export function falloff(mesh, selected, radius) {
  const { vertices } = mesh
  const { offset, neighbors } = adjacency(mesh)
  const distance = new Float64Array(vertices.length).fill(radius)
  const heap = []
  function push(index, d) {
    if (d >= distance[index]) return
    distance[index] = d
    let i = heap.length
    while (i) {
      const parent = (i - 1) >> 1
      if (heap[parent].d <= d) break
      heap[i] = heap[parent]
      i = parent
    }
    heap[i] = { index, d }
  }
  function pop() {
    const first = heap[0],
      last = heap.pop()
    if (heap.length) {
      let i = 0
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1
        if (child + 1 < heap.length && heap[child + 1].d < heap[child].d) child++
        if (heap[child].d >= last.d) break
        heap[i] = heap[child]
        i = child
      }
      heap[i] = last
    }
    return first
  }
  for (const id of selected) push(id, 0)
  while (heap.length) {
    const { index, d } = pop()
    if (d !== distance[index]) continue
    const a = vertices[index]
    for (let p = offset[index]; p < offset[index + 1]; p++) {
      const j = neighbors[p]
      if (distance[j] <= d) continue
      const b = vertices[j]
      push(j, d + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))
    }
  }
  return distance
}
