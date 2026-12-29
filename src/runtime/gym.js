import {
  BoxGeometry,
  CanvasTexture,
  Color,
  BackSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { blocks, limits } from '../animation/gym.js'
import { top } from '../animation/motor.js'

// Course coordinates are measured in character heights.
function texture(w, h, paint) {
  const canvas =
    typeof OffscreenCanvas === 'undefined'
      ? document.createElement('canvas')
      : new OffscreenCanvas(w, h)
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d'))
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 8
  return map
}
function floorMap() {
  return texture(2048, 2048, (c) => {
    c.scale(128, 128)
    c.translate(8, 8)
    c.fillStyle = '#6c7279'
    c.fillRect(-8, -8, 16, 16)
    for (let i = -8; i <= 8; i += 0.5) {
      c.fillStyle = Number.isInteger(i) ? '#84898e' : '#747a80'
      c.fillRect(i, -8, 0.009, 16)
      c.fillRect(-8, i, 16, 0.009)
    }
    for (const b of blocks) {
      c.fillStyle = '#1d222844'
      c.shadowColor = '#15181d'
      c.shadowBlur = 22
      c.fillRect(b.x - b.width / 2, b.z - b.depth / 2, b.width, b.depth)
      c.shadowBlur = 0
    }
    c.strokeStyle = '#afb4ba'
    c.lineWidth = 0.016
    c.strokeRect(-6.88, -7.88, 13.76, 13.76)
  })
}
export function createGymView(scene, center, scale) {
  const group = new Group()
  group.position.set(center.x, center.y - scale / 2, center.z)
  group.scale.setScalar(scale)
  scene.add(group)
  const resources = new Set()
  function mesh(geometry, material, x, y, z, parent = group) {
    const obj = new Mesh(geometry, material)
    obj.position.set(x, y, z)
    parent.add(obj)
    resources.add(geometry)
    resources.add(material)
    if (material.map) resources.add(material.map)
    return obj
  }
  function plane(w, h, map, x, y, z) {
    return mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ map, toneMapped: false, transparent: true, depthWrite: false }),
      x,
      y,
      z,
    )
  }
  const floor = plane(16, 16, floorMap(), 0, -0.003, 0)
  floor.rotation.x = -Math.PI / 2
  floor.material.transparent = false
  floor.material.depthWrite = true
  const shadow = plane(
    0.9,
    0.62,
    texture(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, '#080e23d9')
      g.addColorStop(0.5, '#0b11247a')
      g.addColorStop(1, '#0b112400')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    }),
    0,
    0.004,
    0,
  )
  shadow.rotation.x = -Math.PI / 2
  // Vertex colors keep the scenery consistent across lit, clay and wire previews.
  function painted(geo, color, x, y, z) {
    const p = geo.attributes.position,
      rgb = []
    for (let i = 0; i < p.count; i++)
      rgb.push(...color(p.getX(i), p.getY(i), p.getZ(i), i).toArray())
    geo.setAttribute('color', new Float32BufferAttribute(rgb, 3))
    return mesh(geo, new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), x, y, z)
  }
  const sky = painted(
    new SphereGeometry(70, 32, 32),
    (_, y) => new Color('#c8cbd0').lerp(new Color('#707984'), Math.min(1, Math.max(0, y / 27))),
    0,
    0,
    0,
  )
  sky.material.side = BackSide
  const rim = new MeshBasicMaterial({ color: '#44494f', toneMapped: false })
  for (const z of [limits.far, limits.near])
    mesh(new BoxGeometry(14.16, 0.12, 0.08), rim, 0, 0.06, z)
  for (const x of [limits.left, limits.right])
    mesh(new BoxGeometry(0.08, 0.12, 13.91), rim, x, 0.06, -1)
  const obstacles = []
  for (const b of blocks) {
    const { x, z, width: w, depth: d, height: h, type } = b
    const geo = new BoxGeometry(w, 1, d)
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++)
      pos.setY(i, pos.getY(i) > 0 ? Math.max(0.001, top(b, z + pos.getZ(i))) : 0)
    // One surface per face. The gradient is baked into the block itself.
    const block = painted(
      geo,
      (_, y, localZ, i) => {
        const n = geo.attributes.normal
        if (n.getY(i) > 0)
          return new Color(type === 'ramp' ? '#b3b7bb' : '#bfc2c5').multiplyScalar(
            localZ > 0 ? 1 : 0.88,
          )
        return new Color(n.getX(i) ? '#565e66' : '#737a82').multiplyScalar(y > 0 ? 1 : 0.42)
      },
      x,
      0,
      z,
    )
    obstacles.push({ b, block })
  }
  const eye = new Vector3()
  const ramp = blocks.find((b) => b.type === 'ramp')
  function update(gym, camera) {
    shadow.visible = !!gym
    if (!gym) return
    const ground = gym.ground
    const sloped =
      Math.abs(gym.x - ramp.x) < ramp.width / 2 && Math.abs(gym.z - ramp.z) < ramp.depth / 2
    shadow.rotation.x = -Math.PI / 2 + (sloped ? Math.atan2(ramp.height, ramp.depth) : 0)
    shadow.position.set(gym.x, ground + 0.012, gym.z)
    shadow.material.opacity = Math.max(0.14, 1 - (gym.y - ground) * 0.72)
    group.worldToLocal(eye.copy(camera.position))
    // Cut away any obstacle between the lens and the character.
    for (const { b, block } of obstacles) {
      let clear = true
      for (let i = 1; i <= 28; i++) {
        const t = i / 28,
          x = gym.x + (eye.x - gym.x) * t,
          z = gym.z + (eye.z - gym.z) * t
        if (Math.abs(x - b.x) > b.width / 2 || Math.abs(z - b.z) > b.depth / 2) continue
        if (gym.y + 0.22 + (eye.y - gym.y - 0.22) * t < top(b, z)) {
          clear = false
          break
        }
      }
      block.visible = clear
    }
  }
  return {
    group,
    update,
    dispose() {
      group.removeFromParent()
      for (const resource of resources) resource.dispose()
    },
  }
}
