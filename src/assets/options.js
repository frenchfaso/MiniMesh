export const maxLevels = 6

// Both asset recipes and one-off exports use the same explicit opt-in.
export function assetOptions(options) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    !Object.keys(options).length ||
    Object.keys(options).some(
      (k) => k !== 'triangles' && k !== 'lods' && k !== 'textures' && k !== 'density',
    )
  )
    throw Error('Expected {triangles, lods, textures, density} with at least one setting')
  const { triangles, lods = 1, textures, density } = options
  if (
    density !== undefined &&
    (!textures ||
      !density ||
      typeof density !== 'object' ||
      Array.isArray(density) ||
      !Object.keys(density).length ||
      Object.values(density).some((v) => !Number.isFinite(v) || v < 0.25 || v > 4))
  )
    throw Error('Use density {meshIdOrGroup:0.25–4} with textures')
  if (triangles === undefined && textures === undefined && options.lods === undefined)
    throw Error('Expected asset settings')
  if (textures !== undefined && ![128, 256, 512, 1024, 2048].includes(textures))
    throw Error('Expected textures 128, 256, 512, 1024 or 2048')
  if (triangles !== undefined && (!Number.isSafeInteger(triangles) || triangles < 1))
    throw Error('Expected a positive integer triangle budget')
  if (!Number.isInteger(lods) || lods < 1 || lods > maxLevels)
    throw Error('Expected 1–' + maxLevels + ' total LODs')
  return {
    lods,
    ...(density && { density }),
    ...(triangles !== undefined && { triangles }),
    ...(textures !== undefined && { textures }),
  }
}
