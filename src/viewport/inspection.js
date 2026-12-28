import {
  DataTexture,
  HalfFloatType,
  RGBAFormat,
  EquirectangularReflectionMapping,
  DataUtils,
  Vector3,
} from 'three'

// Generate a small linear HDR environment once. Wide panels reveal roughness
// changes while narrow strips trace bevels and scratches on polished surfaces.
export function inspectionMap() {
  const panels = [
    [-0.82, 0.81, 1, 0.43, 0.32, 10, [1, 0.92, 0.82]],
    [0.93, 0.4, 0.32, 0.115, 0.61, 6.6, [0.79, 0.9, 1]],
    [0.72, 0.35, -1, 0.27, 0.39, 10, [0.78, 0.87, 1]],
    [-1, 0.21, -0.37, 0.09, 0.63, 7, [1, 0.88, 0.71]],
    [0, 1, -0.38, 0.73, 0.11, 4, [0.96, 0.97, 1]],
    [-0.3, 0.12, 0.98, 0.3, 0.055, 2.1, [0.84, 0.95, 1]],
  ].map(([x, y, z, w, h, p, tint]) => {
    const n = new Vector3(x, y, z).normalize()
    const u = new Vector3(z, 0, -x).normalize()
    const v = new Vector3().crossVectors(n, u)
    return {
      n,
      u: u.divideScalar(w),
      v: v.divideScalar(h),
      color: new Vector3(...tint).multiplyScalar(p),
    }
  })
  const width = 512,
    height = width / 2
  const bytes = new Uint16Array(width * height * 4)
  const ray = new Vector3(),
    rgb = new Vector3()
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const az = ((x + 0.5) / width - 0.5) * Math.PI * 2,
        lat = ((y + 0.5) / height - 0.5) * Math.PI
      ray.set(Math.cos(lat) * Math.cos(az), Math.sin(lat), Math.cos(lat) * Math.sin(az))
      rgb
        .set(0.93, 1, 1.12)
        .multiplyScalar(ray.y < -0.1 ? 0.16 - 0.17 * ray.y : 0.078 + 0.14 * Math.max(0, ray.y))
      for (const { n, u, v, color } of panels) {
        const z = ray.dot(n)
        if (z <= 0) continue
        const s = ray.dot(u) / z,
          t = ray.dot(v) / z
        const edge = Math.max(Math.abs(s), Math.abs(t))
        const weight =
          0.9 * Math.min(1, Math.max(0, (1 - edge) * 15)) + 0.1 * Math.exp(-0.6 * (s * s + t * t))
        rgb.addScaledVector(color, weight)
      }
      const offset = 4 * (y * width + x)
      for (let i = 0; i < 3; i++) bytes[offset + i] = DataUtils.toHalfFloat(rgb.getComponent(i))
      bytes[offset + 3] = DataUtils.toHalfFloat(1)
    }
  const map = new DataTexture(bytes, width, height, RGBAFormat, HalfFloatType)
  map.mapping = EquirectangularReflectionMapping
  map.needsUpdate = true
  return map
}
