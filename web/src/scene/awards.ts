import * as THREE from 'three'
import type { SessionState } from '../../../shared/state.ts'
import { totalTokens } from '../format.ts'

/** A session earns a trophy at each of these token counts: bronze, silver, gold, and a large cup. */
export const TROPHY_MARKS = [100_000, 500_000, 1_000_000, 5_000_000]
const TROPHY_COLORS = [0xb87333, 0xc0c6cc, 0xe6b422, 0xe6b422]
const TROPHY_SIZES = [1.5, 1.7, 1.9, 2.6]
const SHELF_W = 1.6
const PICTURE_W = 1
const PICTURE_H = 1.3

/** How many trophies a session has earned. */
export const trophyCount = (session: SessionState | undefined) => {
  const total = Object.values(session?.usage ?? {}).reduce((sum, usage) => sum + totalTokens(usage), 0)
  return TROPHY_MARKS.filter((mark) => total >= mark).length
}

/** The role that finished the most tasks in a session, or null when no worker has left yet. The first role wins a tie. */
export function employeeOfSession(session: SessionState | undefined): { role: string; tasks: number } | null {
  const tasks = new Map<string, number>()
  for (const role of Object.values(session?.left ?? {})) tasks.set(role, (tasks.get(role) ?? 0) + 1)
  const best = [...tasks].sort((a, b) => b[1] - a[1])[0]
  return best ? { role: best[0], tasks: best[1] } : null
}

function trophy(color: number): THREE.Group {
  const group = new THREE.Group()
  const part = (geometry: THREE.BufferGeometry, partColor: number, y: number) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: partColor, flatShading: true }))
    mesh.position.y = y
    mesh.castShadow = true
    group.add(mesh)
  }
  part(new THREE.BoxGeometry(0.13, 0.04, 0.13), 0x3a2a20, 0.02)
  part(new THREE.CylinderGeometry(0.018, 0.03, 0.08, 6), color, 0.08)
  part(new THREE.CylinderGeometry(0.075, 0.03, 0.13, 6), color, 0.185)
  return group
}

/**
 * The awards of a room: a shelf whose trophies appear as the session spends tokens, and a framed picture
 * for the role that finished the most tasks. Both face +z, with their origin on the wall.
 */
export function createAwards() {
  const shelf = new THREE.Group()
  const plank = new THREE.Mesh(
    new THREE.BoxGeometry(SHELF_W, 0.05, 0.24),
    new THREE.MeshLambertMaterial({ color: 0x8a6a4a, flatShading: true }),
  )
  plank.position.set(0, -0.025, 0.12)
  plank.castShadow = true
  shelf.add(plank)
  const trophies = TROPHY_MARKS.map((_, index) => {
    const object = trophy(TROPHY_COLORS[index])
    object.position.set(-SHELF_W / 2 + 0.22 + index * 0.37, 0, 0.12)
    object.visible = false
    shelf.add(object)
    return { object, size: TROPHY_SIZES[index], grown: 0 }
  })
  let earned = 0

  const picture = new THREE.Group()
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(PICTURE_W + 0.12, PICTURE_H + 0.12, 0.05),
    new THREE.MeshLambertMaterial({ color: 0x6b4a34, flatShading: true }),
  )
  frame.position.z = 0.025
  picture.add(frame)
  const canvas = document.createElement('canvas')
  canvas.width = 300
  canvas.height = 390
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const print = new THREE.Mesh(new THREE.PlaneGeometry(PICTURE_W, PICTURE_H), new THREE.MeshBasicMaterial({ map: texture }))
  print.position.z = 0.055
  picture.add(print)
  picture.visible = false
  let printed = ''

  function drawPicture(role: string, tasks: number) {
    const ctx = canvas.getContext('2d')!
    const { width: w, height: h } = canvas
    ctx.fillStyle = '#f6efe0'
    ctx.fillRect(0, 0, w, h)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#7a6a55'
    ctx.font = '700 22px system-ui, sans-serif'
    ctx.fillText('EMPLOYEE', w / 2, 40)
    ctx.fillText('OF THE SESSION', w / 2, 68)
    ctx.fillStyle = '#e6b422'
    ctx.font = '150px system-ui, sans-serif'
    ctx.fillText('★', w / 2, 180)
    ctx.fillStyle = '#2a2f3a'
    ctx.font = '700 44px system-ui, sans-serif'
    ctx.fillText(role, w / 2, 290, w - 30)
    ctx.fillStyle = '#7a6a55'
    ctx.font = '600 26px system-ui, sans-serif'
    ctx.fillText(`${tasks} ${tasks === 1 ? 'task' : 'tasks'} done`, w / 2, 345)
    texture.needsUpdate = true
  }

  return {
    shelf,
    picture,
    update(session: SessionState | undefined) {
      earned = trophyCount(session)
      const best = employeeOfSession(session)
      picture.visible = best !== null
      const text = best ? `${best.role} ${best.tasks}` : ''
      if (best && text !== printed) drawPicture(best.role, best.tasks)
      printed = text
    },
    /** A new trophy grows onto the shelf. */
    tick(dt: number) {
      trophies.forEach((item, index) => {
        item.grown += ((index < earned ? 1 : 0) - item.grown) * Math.min(1, dt * 5)
        item.object.visible = item.grown > 0.02
        item.object.scale.setScalar(item.size * item.grown)
      })
    },
    dispose() {
      texture.dispose()
    },
  }
}
