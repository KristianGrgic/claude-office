// The things a session can buy for its room. Every builder returns an object that faces +z with its
// base at y = 0, or its back on the wall for the things that hang.
import * as THREE from 'three'
import { GRID_H, GRID_W, cellCenter, isBlocked, worldToCell, type Cell } from './layout.ts'
import type { Models } from './models.ts'
import { findPath } from './pathfinding.ts'

const lambert = (color: number, options: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true, ...options })
const glow = (color: number) => new THREE.MeshBasicMaterial({ color })

/** Adds a box whose center is at (x, y, z). */
function block(parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  mesh.position.set(x, y, z)
  mesh.castShadow = !(material instanceof THREE.MeshBasicMaterial) && !material.transparent
  parent.add(mesh)
  return mesh
}

/**
 * Gives the parts of a model that use one of its materials another colour. Null = the model's own colour.
 * The kit's desk has the materials wood and metal, its chair has carpet and metalMedium.
 */
export function paint(object: THREE.Object3D, materialName: string, color: number | null) {
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || child.material.name !== materialName) return
    if (child.userData.base === undefined) {
      child.userData.base = child.material.color.getHex()
      child.material = child.material.clone() // the copies of a model share their materials
    }
    child.material.color.setHex(color ?? child.userData.base)
  })
}

/** A tank on a cabinet. Its long side lies along z. */
export function createAquarium() {
  const object = new THREE.Group()
  const wood = lambert(0x3a2a20)
  block(object, 0.5, 0.55, 1.1, wood, 0, 0.275, 0)
  block(object, 0.5, 0.04, 1.1, wood, 0, 1.09, 0)
  const fish = [0xff8a3c, 0xffd23c, 0xff5a6a].map((color, index) => block(object, 0.05, 0.07, 0.14, glow(color), 0, 0.68 + index * 0.12, 0))
  block(object, 0.44, 0.5, 1.04, lambert(0x4fb3e8, { transparent: true, opacity: 0.45 }), 0, 0.82, 0)
  return {
    object,
    tick(time: number) {
      fish.forEach((one, index) => {
        one.position.z = Math.sin(time * (0.6 + index * 0.25) + index * 2) * 0.38
        one.position.x = Math.cos(time * 0.9 + index) * 0.1
      })
    },
  }
}

export function createArcade() {
  const object = new THREE.Group()
  block(object, 0.6, 1.5, 0.55, lambert(0x5b3fa8), 0, 0.75, 0)
  block(object, 0.6, 0.06, 0.25, lambert(0x262a33), 0, 0.8, 0.36)
  block(object, 0.5, 0.12, 0.02, glow(0xf2c94c), 0, 1.4, 0.285)
  const screen = glow(0x4be08a)
  block(object, 0.44, 0.36, 0.02, screen, 0, 1.1, 0.285)
  return { object, tick: (time: number) => screen.color.setHSL((time * 0.15) % 1, 0.8, 0.55) }
}

/** A cabinet with a coffee machine on it. */
export function createCoffeeCorner(models: Models | null) {
  const object = new THREE.Group()
  if (!models) {
    block(object, 0.9, 0.9, 0.6, lambert(0x6b4a34), 0, 0.45, 0)
    block(object, 0.4, 0.5, 0.4, lambert(0x262a33), 0, 1.15, 0)
    return object
  }
  const cabinet = models.furniture('kitchenCabinet')
  const machine = models.furniture('kitchenCoffeeMachine')
  machine.position.y = new THREE.Box3().setFromObject(cabinet).max.y
  return object.add(cabinet, machine)
}

export function createClock() {
  const object = new THREE.Group()
  const disc = (radius: number, depth: number, color: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, 16), lambert(color))
    mesh.rotation.x = Math.PI / 2
    mesh.position.z = depth / 2
    object.add(mesh)
  }
  disc(0.3, 0.04, 0x262a33)
  disc(0.26, 0.05, 0xf4f1ea)
  const hand = (length: number, width: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, length, 0.01).translate(0, length / 2, 0), glow(0x262a33))
    mesh.position.z = 0.06
    object.add(mesh)
    return mesh
  }
  const hour = hand(0.13, 0.035)
  const minute = hand(0.21, 0.022)
  return {
    object,
    tick() {
      const now = new Date()
      const minutes = now.getMinutes() + now.getSeconds() / 60
      minute.rotation.z = (-minutes / 60) * Math.PI * 2
      hour.rotation.z = (-((now.getHours() % 12) + minutes / 60) / 12) * Math.PI * 2
    },
  }
}

const SKY_DAY = new THREE.Color(0x8fc8f2)
const SKY_NIGHT = new THREE.Color(0x0e1730)
const SUN = new THREE.Color(0xffe27a)
const MOON = new THREE.Color(0xe8ecf5)

/** A window with the sky behind it: blue with a sun in the day, dark with a moon at night. */
export function createWindow(w: number, h: number) {
  const object = new THREE.Group()
  const frame = lambert(0xf4f1ea)
  block(object, w + 0.12, h + 0.12, 0.05, frame, 0, 0, 0.025)
  const sky = glow(0x8fc8f2)
  block(object, w, h, 0.02, sky, 0, 0, 0.05)
  const light = glow(0xffe27a)
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.1, 12), light)
  disc.position.set(w * 0.25, h * 0.18, 0.065)
  object.add(disc)
  block(object, 0.04, h, 0.02, frame, 0, 0, 0.07)
  block(object, w, 0.04, 0.02, frame, 0, 0, 0.07)
  return {
    object,
    /** 0 = day, 1 = night. */
    set(night: number) {
      sky.color.lerpColors(SKY_DAY, SKY_NIGHT, night)
      light.color.lerpColors(SUN, MOON, night)
    },
  }
}

export function createCat() {
  const object = new THREE.Group()
  const fur = lambert(0xe08a3c)
  const body = new THREE.Group()
  object.add(body)
  block(body, 0.16, 0.15, 0.36, fur, 0, 0.19, 0)
  block(body, 0.17, 0.15, 0.15, fur, 0, 0.29, 0.22)
  for (const side of [-1, 1]) {
    block(body, 0.05, 0.06, 0.03, fur, side * 0.055, 0.39, 0.22)
    for (const end of [-1, 1]) block(body, 0.04, 0.12, 0.04, fur, side * 0.055, 0.06, end * 0.13)
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.04).translate(0, 0.12, 0), fur)
  tail.position.set(0, 0.24, -0.18)
  body.add(tail)
  return {
    object,
    /** A cat that rests lies down. */
    tick(time: number, moving: boolean) {
      tail.rotation.x = -0.5 + Math.sin(time * (moving ? 6 : 1.5)) * 0.3
      body.position.y = moving ? Math.abs(Math.sin(time * 12)) * 0.02 : -0.08
    },
  }
}

export function createRobot() {
  const object = new THREE.Group()
  const part = (radius: number, height: number, material: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 12), material)
    mesh.position.y = y
    mesh.castShadow = true
    object.add(mesh)
  }
  part(0.22, 0.08, lambert(0x2a2f3a), 0.05)
  part(0.15, 0.02, lambert(0x8a93a3), 0.1)
  block(object, 0.06, 0.02, 0.06, glow(0x4be08a), 0, 0.115, 0.12)
  return object
}

/**
 * Moves an object around the room: it walks to a free cell, rests, and walks again.
 * rest = the shortest and the longest rest in seconds.
 */
export function createRoamer(object: THREE.Object3D, speed: number, rest: [number, number]) {
  const freeCell = (): Cell => {
    for (;;) {
      const cell = { x: Math.floor(Math.random() * GRID_W), z: Math.floor(Math.random() * GRID_H) }
      if (!isBlocked(cell)) return cell
    }
  }
  const start = cellCenter(freeCell())
  object.position.set(start.x, 0, start.z)
  let path: { x: number; z: number }[] = []
  let wait = Math.random() * rest[0]
  return {
    moving: () => path.length > 0,
    /** active = false: it finishes its walk and then stays where it is. */
    tick(dt: number, active: boolean) {
      const target = path[0]
      if (!target) {
        wait -= dt
        if (wait > 0 || !active) return
        path = findPath(worldToCell(object.position.x, object.position.z), freeCell()).map(cellCenter)
        wait = rest[0] + Math.random() * (rest[1] - rest[0])
        return
      }
      const dx = target.x - object.position.x
      const dz = target.z - object.position.z
      const distance = Math.hypot(dx, dz)
      const step = speed * dt
      if (distance <= step) {
        object.position.x = target.x
        object.position.z = target.z
        path.shift()
      } else {
        object.position.x += (dx / distance) * step
        object.position.z += (dz / distance) * step
        object.rotation.y = Math.atan2(dx, dz)
      }
    },
  }
}

/** Glowing letters on a clear sheet. */
export function createNeon() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 128
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  const object = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.75), material)
  let shown: string | undefined
  return {
    object,
    material,
    setText(text: string) {
      if (text === shown) return
      shown = text
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.font = '700 70px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.shadowColor = '#ff4fd8'
      ctx.shadowBlur = 26
      ctx.fillStyle = '#ffd6f6'
      // Twice, so the glow around the letters is strong.
      for (let pass = 0; pass < 2; pass++) ctx.fillText(text.length > 30 ? `${text.slice(0, 29)}…` : text, 512, 64, 980)
      texture.needsUpdate = true
    },
    dispose: () => texture.dispose(),
  }
}

/** A gong in a frame. The disc faces x. */
export function createGong() {
  const object = new THREE.Group()
  const wood = lambert(0x3a2a20)
  for (const side of [-1, 1]) block(object, 0.07, 1.35, 0.07, wood, 0, 0.675, side * 0.45)
  block(object, 0.07, 0.07, 1.1, wood, 0, 1.35, 0)
  const pivot = new THREE.Group()
  pivot.position.y = 1.32
  object.add(pivot)
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.04, 16), lambert(0xe6b422))
  disc.rotation.z = Math.PI / 2
  disc.position.y = -0.55
  disc.castShadow = true
  pivot.add(disc)
  let since = Infinity
  return {
    object,
    swing: () => (since = 0),
    tick(dt: number) {
      since += dt
      pivot.rotation.z = since < 6 ? 0.45 * Math.sin(since * 7) * Math.exp(-since * 0.9) : 0
    },
  }
}

const CONFETTI_COLORS = [0xff5a6a, 0xf2c94c, 0x4be08a, 0x4f8fd9, 0xd06fa8]

/** Paper that falls over the whole room for a few seconds. */
export function createConfetti() {
  const object = new THREE.Group()
  const geometry = new THREE.BoxGeometry(0.09, 0.01, 0.06)
  const materials = CONFETTI_COLORS.map(glow)
  const pieces = Array.from({ length: 90 }, (_, index) => {
    const mesh = new THREE.Mesh(geometry, materials[index % materials.length])
    mesh.visible = false
    object.add(mesh)
    return { mesh, speed: 1.2 + Math.random() * 1.2 }
  })
  return {
    object,
    burst() {
      for (const { mesh } of pieces) {
        mesh.position.set((Math.random() - 0.5) * GRID_W * 0.9, 2.5 + Math.random() * 3, (Math.random() - 0.5) * GRID_H * 0.9)
        mesh.visible = true
      }
    },
    tick(dt: number) {
      for (const { mesh, speed } of pieces) {
        if (!mesh.visible) continue
        mesh.position.y -= speed * dt
        mesh.rotation.x += dt * 6
        mesh.rotation.z += dt * 4
        if (mesh.position.y < 0.02) mesh.visible = false
      }
    },
  }
}

export function createNameplate() {
  const object = new THREE.Group()
  block(object, 0.5, 0.13, 0.06, lambert(0x262a33), 0, 0.065, 0)
  block(object, 0.42, 0.07, 0.01, glow(0xe6b422), 0, 0.07, 0.035)
  return object
}

/** A floor pattern drawn on a canvas. One tile of the pattern covers two cells. */
export function floorTexture(kind: 'wood' | 'marble') {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  if (kind === 'wood') {
    ctx.fillStyle = '#b98a5e'
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = '#9c7048'
    for (let row = 0; row < 4; row++) {
      ctx.fillRect(0, row * 32, 128, 2)
      ctx.fillRect(row % 2 ? 40 : 96, row * 32, 2, 32)
    }
  } else {
    ctx.fillStyle = '#f2f0ea'
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = '#d9d6cf'
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillRect(64, 64, 64, 64)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(GRID_W / 2, GRID_H / 2)
  return texture
}
