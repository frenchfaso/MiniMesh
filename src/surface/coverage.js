// Some tiny but valid triangles are returned without a chart. Give each
// its own padded texel in a reserved strip, never the atlas origin.
export function repairCharts(charts, size) {
  const missing = []
  for (const chart of charts) {
    const { index, uv } = chart
    for (let i = 0; i < index.length; i += 3) {
      const a = 2 * index[i],
        b = 2 * index[i + 1],
        c = 2 * index[i + 2]
      const det =
        (uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[c] - uv[a]) * (uv[b + 1] - uv[a + 1])
      if (!(Math.abs(det) > 1e-12)) missing.push([chart, i])
    }
  }
  if (!missing.length) return
  const pitch = 5,
    cols = Math.floor(size / pitch),
    height = Math.ceil(missing.length / cols) * pitch
  if (height > size / 2) throw Error('Too many collapsed UVs. Increase textures or reduce geometry')
  for (const chart of charts) {
    const { uv } = chart
    for (let i = 1; i < uv.length; i += 2) uv[i] *= 1 - height / size
  }
  const fixes = new Map()
  missing.forEach(([chart, i], j) => {
    if (!fixes.has(chart)) fixes.set(chart, [])
    fixes.get(chart).push([i, j])
  })
  for (const [chart, rows] of fixes) {
    const length = chart.xref.length + rows.length * 3
    const uv = new Float32Array(length * 2),
      xref = new Uint32Array(length)
    uv.set(chart.uv)
    xref.set(chart.xref)
    const index = length > 65535 ? new Uint32Array(chart.index) : chart.index
    let next = chart.xref.length
    for (const [i, j] of rows) {
      const x = (j % cols) * pitch + 2.5,
        y = size - height + Math.floor(j / cols) * pitch + 2.5
      for (const [k, [dx, dy]] of [
        [-0.85, -0.75],
        [0.85, -0.75],
        [0, 0.85],
      ].entries()) {
        uv[next * 2] = (x + dx) / size
        uv[next * 2 + 1] = (y + dy) / size
        xref[next] = xref[index[i + k]]
        index[i + k] = next++
      }
    }
    Object.assign(chart, { uv, xref, index, repaired: rows.length })
  }
}
