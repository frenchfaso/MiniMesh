export const maxLevels = 6

// Both asset recipes and one-off exports use the same explicit opt-in.
export function assetOptions(options) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    !Object.keys(options).length ||
    Object.keys(options).some((k) => k !== 'triangles' && k !== 'lods' && k !== 'textures')
  )
    throw Error('Expected {triangles, lods, textures} with at least one setting')
  const { triangles, lods = 1, textures } = options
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
    ...(triangles !== undefined && { triangles }),
    ...(textures !== undefined && { textures }),
  }
}
