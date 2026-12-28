import * as THREE from 'three'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import { BOSS, agentName, newAgent, sessionName, type SessionState } from '../../../shared/state.ts'
import { now } from '../clock.ts'
import { formatTokens, totalTokens } from '../format.ts'
import { createAwards, employeeOfSession } from './awards.ts'
import { beep } from '../sound.ts'
import {
  createAquarium, createArcade, createCat, createClock, createCoffeeCorner, createConfetti, createGong, createNameplate,
  createNeon, createRoamer, createRobot, createWindow, floorTexture, paint,
} from './extras.ts'
import { createLamp } from './lamp.ts'
import type { ItemId } from '../shop.ts'
import { createBoss } from './boss.ts'
import { DOOR_H, DOOR_W, createDoor } from './door.ts'
import { createEmployee, type Employee, type Hall } from './employee.ts'
import type { FurnitureName, Models } from './models.ts'
import {
  BOSS_DESK, BOSS_OFFICE, BOSS_SEAT, DESKS, DESK_ORDER, DESK_ROWS, DOOR, GRID_H, GRID_W, deskRow,
  MEETING_SPOTS, MEETING_TABLE, AQUARIUM, GONG, STATIONS, STATUE, cellCenter, type Cell,
} from './layout.ts'

/** One office: the room of one session, with its boss and its workers. */
export interface Room {
  /** Everything in the room. Move this group to place the room in the building. */
  group: THREE.Group
  /** Shows the session and the items it bought in the shop. Undefined = an empty office with an idle boss. */
  sync(session: SessionState | undefined, items?: readonly ItemId[]): void
  /** Stores what an agent says to the boss when it is done. Call before the sync that removes it. */
  report(agentId: string, text: string): void
  /** True when one of the room's characters is within `radius` of a point, in the room's own coordinates. */
  anyoneNear(x: number, z: number, radius: number): boolean
  /** Sets how bright the room's lamp is, 0 (day) to 1 (night). */
  setLamp(amount: number): void
  /** Sets how solid the left and the back wall are, 0..1. The building fades a wall that hides the room. */
  fadeWalls(left: number, back: number): void
  tick(time: number, dt: number): void
  dispose(): void
}

export const WALL_H = 2.2
export const WALL_T = 0.15
/** The chair is a little larger than the kit's scale, so the chunky characters fit between the armrests. */
const CHAIR_SCALE = 1.1
/** Workers that start within this time of each other are one batch. It is shorter than the walk from the entrance. */
const BATCH_MS = 4000
/** A door opens when a character is this close to it. */
export const DOOR_REACH = 1.2
const X0 = -GRID_W / 2
const Z0 = -GRID_H / 2

/** onSelect gets the key of a clicked character (an agent id, or BOSS), or null for a click on the room sign. */
export function createRoom(models: Models | null, hall: Hall, onSelect: (key: string | null) => void): Room {
  const group = new THREE.Group()
  // Every row of desks after the first is a group of its own, so it can appear and disappear.
  const deskRows = Array.from({ length: DESK_ROWS }, (_, row) => {
    if (row === 0) return group
    const extra = new THREE.Group()
    extra.visible = false
    group.add(extra)
    return extra
  })
  let parent: THREE.Object3D = group

  /** Adds a box whose center is at (x, y, z). */
  function box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, glass = false): THREE.Mesh {
    const material = new THREE.MeshLambertMaterial({ color, flatShading: true, transparent: glass, opacity: glass ? 0.3 : 1 })
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = !glass
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  /** Adds a furniture model with its base center at (x, y, z). */
  function put(name: FurnitureName, x: number, y: number, z: number, turn = 0, stretchX = 1, scale = 1) {
    const model = models!.furniture(name)
    model.position.set(x, y, z)
    model.rotation.y = turn
    model.scale.set(scale * stretchX, scale, scale)
    parent.add(model)
    return model
  }

  // Floor, boss rug, back walls.
  const floor = box(GRID_W, 0.2, GRID_H, 0xcfd4dc, 0, -0.1, 0).material as THREE.MeshLambertMaterial
  box(BOSS_OFFICE.w, 0.02, BOSS_OFFICE.h, 0x7c8aa5, X0 + BOSS_OFFICE.w / 2, 0.01, Z0 + BOSS_OFFICE.h / 2)
  const leftWall = box(WALL_T, WALL_H, GRID_H + WALL_T, 0xe9e4da, X0 - WALL_T / 2, WALL_H / 2, -WALL_T / 2).material as THREE.MeshLambertMaterial
  // The back wall has an opening for the door: a part on each side of it and a part above it.
  const doorX = cellCenter(DOOR).x
  const wallZ = Z0 - WALL_T / 2
  const beforeDoor = doorX - DOOR_W / 2 - X0
  const afterDoor = X0 + GRID_W - (doorX + DOOR_W / 2)
  const backParts = [
    box(beforeDoor, WALL_H, WALL_T, 0xe9e4da, X0 + beforeDoor / 2, WALL_H / 2, wallZ),
    box(afterDoor, WALL_H, WALL_T, 0xe9e4da, X0 + GRID_W - afterDoor / 2, WALL_H / 2, wallZ),
    box(DOOR_W, WALL_H - DOOR_H, WALL_T, 0xe9e4da, doorX, (WALL_H + DOOR_H) / 2, wallZ),
  ]
  const backWall = backParts[0].material as THREE.MeshLambertMaterial
  for (const part of backParts) part.material = backWall
  leftWall.transparent = backWall.transparent = true

  // The door stands in the opening. It swings open when somebody comes near.
  const door = createDoor(models)
  door.object.position.set(doorX, 0, wallZ)
  group.add(door.object)
  if (models) {
    put('pottedPlant', X0 + GRID_W - 0.6, 0, Z0 + 0.6)
    put('pottedPlant', X0 + 0.6, 0, Z0 + GRID_H - 0.6)
  }

  // Glass partitions of the boss office, with a doorway in the front one.
  const frontZ = Z0 + BOSS_OFFICE.h
  const sideX = X0 + BOSS_OFFICE.w
  const glassH = 1.6
  const leftW = BOSS_OFFICE.doorwayX
  const rightW = BOSS_OFFICE.w - BOSS_OFFICE.doorwayX - 1
  box(leftW, glassH, 0.06, 0x9fd3e6, X0 + leftW / 2, glassH / 2, frontZ, true)
  box(rightW, glassH, 0.06, 0x9fd3e6, sideX - rightW / 2, glassH / 2, frontZ, true)
  box(0.06, glassH, BOSS_OFFICE.h, 0x9fd3e6, sideX, glassH / 2, Z0 + BOSS_OFFICE.h / 2, true)

  // Stations: bookshelf (reading) and server rack (commands) at the back wall, globe (web) at the left wall.
  for (const cell of STATIONS.books.cells) {
    const p = cellCenter(cell)
    if (models) put('bookcaseOpen', p.x, 0, Z0 + 0.3)
    else box(0.8, 1.7, 0.4, 0x8a6a4a, p.x, 0.85, Z0 + 0.25)
  }
  const rack = cellCenter(STATIONS.server.cells[0])
  box(0.8, 1.8, 0.6, 0x2a2f3a, rack.x, 0.9, Z0 + 0.35)
  const rackLights = [0, 1, 2, 3, 4].map((row) => box(0.5, 0.05, 0.02, 0x4be08a, rack.x, 0.4 + row * 0.3, Z0 + 0.66))
  for (const light of rackLights) light.material = new THREE.MeshBasicMaterial({ color: 0x4be08a })
  const globeCell = cellCenter(STATIONS.web.cells[0])
  box(0.5, 0.7, 0.5, 0x6b4a34, X0 + 0.4, 0.35, globeCell.z)
  const globe = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.34, 1),
    new THREE.MeshLambertMaterial({ color: 0x3f8fd0, flatShading: true }),
  )
  globe.position.set(X0 + 0.4, 1.12, globeCell.z)
  globe.castShadow = true
  group.add(globe)

  // The whiteboard in the boss office, and the standing table where workers that start together meet.
  box(1.7, 1.1, 0.04, 0x4a5261, X0 + 4, 1.3, Z0 + 0.02)
  box(1.6, 1, 0.04, 0xffffff, X0 + 4, 1.3, Z0 + 0.04)
  const tableX = (cellCenter(MEETING_TABLE[0]).x + cellCenter(MEETING_TABLE[1]).x) / 2
  const tableZ = cellCenter(MEETING_TABLE[0]).z
  if (models) put('tableRound', tableX, 0, tableZ, 0, 1, 0.8)
  else box(1, 0.8, 0.8, 0xb89a72, tableX, 0.4, tableZ)
  // Awards: a trophy shelf on the back wall next to the door, and a picture on the left wall of the boss office.
  const awards = createAwards()
  awards.shelf.position.set(X0 + 10.85, 1.15, Z0)
  awards.picture.position.set(X0, 1.35, Z0 + 2)
  awards.picture.rotation.y = Math.PI / 2 // face into the room
  group.add(awards.shelf, awards.picture)
  // Shop items: one group each. It shows when the session has bought the item.
  const item = () => {
    const upgrade = new THREE.Group()
    upgrade.visible = false
    group.add(upgrade)
    return upgrade
  }
  const upgrades = {
    plants: item(), rug: item(), lamp: item(), painting: item(), statue: item(), clock: item(), window: item(), coffee: item(),
    aquarium: item(), arcade: item(), neon: item(), pet: item(), nameplate: item(), 'boss-window': item(), gong: item(), robot: item(),
  } satisfies Partial<Record<ItemId, THREE.Group>>
  // Two more plants, next to the bookshelf and in the front corner.
  parent = upgrades.plants
  if (models) {
    put('pottedPlant', X0 + 5.5, 0, Z0 + 0.5)
    put('pottedPlant', X0 + GRID_W - 0.6, 0, Z0 + GRID_H - 0.6)
  }
  // A rug under the meeting table.
  parent = upgrades.rug
  box(4, 0.02, 3, 0xa8504a, tableX, 0.01, tableZ).castShadow = false
  box(3.6, 0.02, 2.6, 0xc8755f, tableX, 0.012, tableZ).castShadow = false
  // A painting on the back wall, right of the server rack.
  parent = upgrades.painting
  const paintingX = X0 + GRID_W - 0.55
  box(0.9, 1.1, 0.05, 0x6b4a34, paintingX, 1.4, Z0 + 0.025)
  box(0.78, 0.98, 0.02, 0x8fc4e8, paintingX, 1.4, Z0 + 0.055)
  box(0.78, 0.4, 0.02, 0x5c9a58, paintingX, 1.11, Z0 + 0.06)
  box(0.2, 0.2, 0.02, 0xf2c94c, paintingX + 0.18, 1.65, Z0 + 0.06)
  // A gold statue between the bookshelf and the door.
  parent = upgrades.statue
  const statueSpot = cellCenter(STATUE)
  box(0.5, 0.6, 0.5, 0x3a2a20, statueSpot.x, 0.3, statueSpot.z)
  const statue = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.3),
    new THREE.MeshLambertMaterial({ color: 0xe6b422, flatShading: true }),
  )
  statue.position.set(statueSpot.x, 1, statueSpot.z)
  statue.castShadow = true
  upgrades.statue.add(statue)
  // A floor lamp in the back corner of the boss office.
  const floorLamp = createLamp('standing', 8, 8)
  floorLamp.object.position.set(X0 + 0.45, 0, Z0 + 0.45)
  upgrades.lamp.add(floorLamp.object)
  // A clock on the back wall, between the whiteboard and the bookshelf.
  const clock = createClock()
  clock.object.position.set(X0 + 5.5, 1.75, Z0)
  upgrades.clock.add(clock.object)
  // A window in the left wall in front of the token board, and a wide one in the back wall behind the boss.
  const sideWindow = createWindow(1.1, 0.9)
  sideWindow.object.position.set(X0, 1.45, Z0 + 9.2)
  sideWindow.object.rotation.y = Math.PI / 2
  upgrades.window.add(sideWindow.object)
  const bossWindow = createWindow(2, 1)
  bossWindow.object.position.set(X0 + 1.7, 1.35, Z0)
  upgrades['boss-window'].add(bossWindow.object)
  // The coffee machine and the arcade machine face the cell where a worker stands.
  const place = (object: THREE.Object3D, cell: Cell, turn: number, into: THREE.Group) => {
    const p = cellCenter(cell)
    object.position.set(p.x, 0, p.z)
    object.rotation.y = turn
    into.add(object)
  }
  place(createCoffeeCorner(models), STATIONS.machine.cells[0], -Math.PI / 2, upgrades.coffee)
  const arcade = createArcade()
  place(arcade.object, STATIONS.arcade.cells[0], Math.PI / 2, upgrades.arcade)
  const aquarium = createAquarium()
  place(aquarium.object, AQUARIUM, 0, upgrades.aquarium)
  const gong = createGong()
  place(gong.object, GONG, 0, upgrades.gong)
  // The session title in neon above the back wall, right of the boss office.
  const neon = createNeon()
  neon.object.position.set(X0 + 9.5, WALL_H + 0.5, wallZ)
  upgrades.neon.add(neon.object)
  // The cat and the cleaning robot walk around on their own.
  const cat = createCat()
  const catWalk = createRoamer(cat.object, 1.4, [5, 16])
  upgrades.pet.add(cat.object)
  const robot = createRobot()
  const robotWalk = createRoamer(robot, 1, [0.5, 2])
  upgrades.robot.add(robot)
  let night = 0
  const confetti = createConfetti()
  group.add(confetti.object)
  parent = group
  // A sheet on the boss desk: the last report. It lies there for a moment.
  const bossDesk = cellCenter(BOSS_DESK)
  const report = box(0.3, 0.02, 0.4, 0xffffff, bossDesk.x + 0.7, 0.78, bossDesk.z - 0.05)
  report.visible = false
  let reportTimer: ReturnType<typeof setTimeout> | undefined
  // A warm lamp for the evening and the night.
  const lamp = createLamp('hanging', 14, 16)
  lamp.object.position.set(0, 2.7, 0)
  group.add(lamp.object)

  /** A desk with a monitor, and a chair at the seat cell behind it. */
  function desk(deskCell: Cell, seatCell: Cell, width: number, color: number) {
    const d = cellCenter(deskCell)
    const s = cellCenter(seatCell)
    if (models) {
      // The kit's models face +z. The sitter is on the -z side, so desk and screen turn around.
      const top = put('desk', d.x, 0, d.z, Math.PI, width / 1.46)
      put('computerScreen', d.x, 0.76, d.z + 0.12, Math.PI)
      return { top, chair: put('chairDesk', s.x, 0, s.z, 0, 1, CHAIR_SCALE) }
    }
    box(width, 0.08, 0.8, color, d.x, 0.75, d.z)
    for (const side of [-1, 1]) box(0.08, 0.71, 0.7, color, d.x + side * (width / 2 - 0.08), 0.355, d.z)
    box(0.5, 0.34, 0.04, 0x262a33, d.x, 1.03, d.z + 0.15)
    box(0.06, 0.1, 0.06, 0x262a33, d.x, 0.84, d.z + 0.15)
    box(0.5, 0.08, 0.5, 0x4a5261, s.x, 0.45, s.z)
    box(0.5, 0.55, 0.08, 0x4a5261, s.x, 0.72, s.z - 0.25)
    return null // the plain boxes have no parts to paint
  }
  const bossSet = desk(BOSS_DESK, BOSS_SEAT, 2.6, 0x6b4a34)
  const workerDesks = DESKS.map((d, index) => {
    parent = deskRows[deskRow(index)]
    return desk(d.desk, d.seat, 1.5, 0xb89a72)?.top
  })
  const nameplate = createNameplate()
  nameplate.position.set(bossDesk.x - 0.75, 0.77, bossDesk.z + 0.26)
  upgrades.nameplate.add(nameplate)
  parent = group

  // The styles of the shop: the floor, the wall colour and the wood of the worker desks.
  const FLOORS = { 'floor-carpet': 0x5f7a8c, 'floor-wood': 'wood', 'floor-marble': 'marble' } as const
  const WALLS = { 'walls-blue': 0xb9cfe0, 'walls-green': 0xbcd6bf, 'walls-brick': 0xc98a72 } as const
  const DESK_WOOD = { 'desks-dark': 0x5a4636, 'desks-white': 0xf0ede6 } as const
  const textures: Partial<Record<'wood' | 'marble', THREE.Texture>> = {}
  let owned: readonly ItemId[] = []
  const has = (id: ItemId) => owned.includes(id)
  const pick = <T,>(choices: Record<string, T>): T | undefined => Object.entries(choices).find(([id]) => has(id as ItemId))?.[1]

  /** Shows what the session has bought. */
  function applyItems() {
    for (const [id, upgrade] of Object.entries(upgrades)) upgrade.visible = has(id as ItemId)
    const floorStyle = pick<number | 'wood' | 'marble'>(FLOORS)
    const map = typeof floorStyle === 'string' ? (textures[floorStyle] ??= floorTexture(floorStyle)) : null
    if (floor.map !== map) floor.needsUpdate = true
    floor.map = map
    floor.color.setHex(typeof floorStyle === 'number' ? floorStyle : map ? 0xffffff : 0xcfd4dc)
    leftWall.color.setHex(pick<number>(WALLS) ?? 0xe9e4da)
    backWall.color.setHex(pick<number>(WALLS) ?? 0xe9e4da)
    for (const top of workerDesks) if (top) paint(top, 'wood', pick<number>(DESK_WOOD) ?? null)
    if (bossSet) {
      paint(bossSet.top, 'wood', has('boss-desk') ? 0x4a2a1c : null)
      paint(bossSet.chair, 'carpet', has('boss-chair') ? 0x3a2418 : null)
      bossSet.chair.scale.setScalar(has('boss-chair') ? 1.3 : CHAIR_SCALE)
    }
  }

  // A screen on the left wall: the tokens and the run time of everyone in the room.
  const BOARD_W = 4
  const BOARD_H = 1.9
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 304
  const boardTexture = new THREE.CanvasTexture(canvas)
  boardTexture.colorSpace = THREE.SRGBColorSpace
  const board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), new THREE.MeshBasicMaterial({ map: boardTexture }))
  board.position.set(X0 + 0.01, 1.2, Z0 + 6.1)
  board.rotation.y = Math.PI / 2 // face into the room
  group.add(board)
  let shown: SessionState | undefined
  let boardTime = 0

  function drawBoard() {
    const ctx = canvas.getContext('2d')!
    const { width: w, height: h } = canvas
    ctx.fillStyle = '#14161a'
    ctx.fillRect(0, 0, w, h)
    ctx.textBaseline = 'middle'
    const row = (y: number, name: string, tokens: string, time: string, color: string, size: number) => {
      ctx.fillStyle = color
      ctx.font = `600 ${size}px system-ui, sans-serif`
      ctx.textAlign = 'left'
      ctx.fillText(name, 20, y, w * 0.5)
      ctx.textAlign = 'right'
      ctx.fillText(tokens, w * 0.74, y)
      ctx.fillText(time, w - 20, y)
    }
    row(26, shown ? 'WHO' : 'NO SESSION', shown ? 'TOKENS' : '', shown ? 'TIME' : '', '#8a8f99', 22)
    if (shown) {
      const minutes = (from: number) => `${Math.max(0, Math.round((now() - from) / 60_000))}m`
      const { agents, usage, left } = shown
      const rows = Object.entries(agents).map(([key, agent]) => ({
        name: agentName(key, agent),
        tokens: usage[key] ? formatTokens(totalTokens(usage[key])) : '–',
        time: minutes(agent.startedAt),
        color: '#e6e6e6',
      }))
      // Workers that left: one row per role, the role that spent the most first.
      const gone = new Map<string, { count: number; tokens: number }>()
      for (const [key, role] of Object.entries(left)) {
        const group = gone.get(role) ?? { count: 0, tokens: 0 }
        gone.set(role, { count: group.count + 1, tokens: group.tokens + totalTokens(usage[key]) })
      }
      for (const [role, group] of [...gone].sort((a, b) => b[1].tokens - a[1].tokens)) {
        rows.push({ name: `${role} ×${group.count}`, tokens: formatTokens(group.tokens), time: 'left', color: '#8a8f99' })
      }
      // The rows shrink when there are many. The last row is the session total.
      const step = Math.min(46, (h - 52 - 56) / rows.length)
      rows.forEach(({ name, tokens, time, color }, index) => row(52 + step * (index + 0.5), name, tokens, time, color, step * 0.72))
      const total = Object.values(shown.usage).reduce((sum, usage) => sum + totalTokens(usage), 0)
      ctx.fillStyle = '#3a404c'
      ctx.fillRect(20, h - 56, w - 40, 2)
      row(h - 27, 'Session total', formatTokens(total), '', '#8c9aff', 34)
    }
    boardTexture.needsUpdate = true
  }

  // A sign at the middle of the front edge with the project name. It is clear of the bubbles and the lounge there.
  const sign = document.createElement('div')
  sign.addEventListener('click', () => onSelect(null))
  const signObject = new CSS2DObject(sign)
  signObject.position.set(0, 0, Z0 + GRID_H)
  signObject.center.set(0.5, -0.4)
  group.add(signObject)

  const boss = createBoss(models, () => onSelect(BOSS))
  group.add(boss.character.group)

  const employees = new Map<string, Employee>() // agents that are present
  const leaving = new Set<Employee>() // done agents on their way out
  const reports = new Map<string, string>()
  let first = true
  let bossWas: string | undefined
  let turnErrors = 0
  let births: number[] = [] // when the last workers walked in
  const meetingTaken = new Set<number>()

  /** What a new worker needs from the room. */
  function lifeFor(born: number) {
    return {
      onReport() {
        boss.read()
        report.visible = true
        clearTimeout(reportTimer)
        reportTimer = setTimeout(() => (report.visible = false), 6000)
      },
      // One worker fits at each place: the first desk goes to the coffee machine, the second to the arcade machine.
      breakPlace(desk: number) {
        const order = DESK_ORDER.indexOf(desk)
        return order === 0 && has('coffee') ? ('machine' as const) : order === 1 && has('arcade') ? ('arcade' as const) : null
      },
      joinMeeting() {
        // A meeting needs at least two workers that started within a few seconds of each other.
        if (births.filter((t) => Math.abs(t - born) < BATCH_MS).length < 2) return null
        const index = MEETING_SPOTS.findIndex((_, i) => !meetingTaken.has(i))
        if (index < 0) return null
        meetingTaken.add(index)
        const cell = MEETING_SPOTS[index]
        const p = cellCenter(cell)
        return { cell, face: Math.atan2(tableX - p.x, tableZ - p.z), leave: () => meetingTaken.delete(index) }
      },
    }
  }

  function remove(employee: Employee) {
    group.remove(employee.character.group)
    employee.dispose()
  }

  function sync(session: SessionState | undefined, items: readonly ItemId[] = []) {
    const agents = session?.agents ?? {}
    shown = session
    drawBoard()
    awards.update(session)
    if (items.join() !== owned.join()) {
      owned = items
      applyItems()
    }
    neon.setText(session ? sessionName(session) : '')
    // Agents that are already there when the room appears are seated without a walk-in.
    const instant = first
    first = false

    const waiting = Object.values(agents).some((agent) => agent.status === 'waiting')
    sign.className = `sign${waiting ? ' waiting' : ''}`
    const errors = session?.errors ? ` · ✕ ${session.errors}` : ''
    sign.textContent = session ? `${waiting ? '! ' : ''}${sessionName(session)}${errors}` : 'No active sessions'

    boss.update(agents[BOSS] ?? newAgent(null, 0))
    // Confetti when the boss finishes a turn in which no call failed.
    const bossNow = agents[BOSS]?.status
    const errorsNow = session?.errors ?? 0
    if (bossNow === 'working' && bossWas !== 'working') turnErrors = errorsNow
    if (bossWas === 'working' && bossNow === 'idle' && errorsNow === turnErrors && has('party')) confetti.burst()
    bossWas = bossNow
    const star = has('crown') ? employeeOfSession(session)?.role : undefined
    for (const [id, employee] of employees) {
      if (agents[id]) continue
      employees.delete(id)
      if (has('gong')) {
        gong.swing()
        beep([196, 147], 0.9)
      }
      leaving.add(employee)
      employee.finish(reports.get(id) ?? '', () => {
        leaving.delete(employee)
        remove(employee)
      })
      reports.delete(id)
    }
    for (const [id, agent] of Object.entries(agents)) {
      if (id === BOSS) continue
      let employee = employees.get(id)
      if (!employee) {
        const taken = new Set([...employees.values(), ...leaving].map((e) => e.desk))
        const free = DESK_ORDER.find((index) => !taken.has(index))
        if (free === undefined) continue // more agents than desks: not shown
        const born = performance.now()
        if (!instant) {
          births = [...births.filter((t) => born - t < BATCH_MS), born]
          boss.visit(free)
        }
        employee = createEmployee(free, instant, models, () => onSelect(id), hall, lifeFor(born))
        group.add(employee.character.group)
        employees.set(id, employee)
      }
      employee.update(agent)
      employee.character.wear(star && agent.role === star ? 'crown' : has('hats') ? 'cap' : null)
    }
    const rowsInUse = new Set([...employees.values(), ...leaving].map((e) => deskRow(e.desk)))
    deskRows.forEach((row, index) => (row.visible = index === 0 || rowsInUse.has(index)))
  }

  function anyoneNear(x: number, z: number, radius: number) {
    return [boss, ...employees.values(), ...leaving].some(({ character }) => {
      const p = character.group.position
      return Math.hypot(p.x - x, p.z - z) < radius
    })
  }

  return {
    group,
    sync,
    report: (agentId, text) => reports.set(agentId, text),
    anyoneNear,
    setLamp(amount) {
      night = amount
      lamp.set(amount)
      floorLamp.set(amount)
      sideWindow.set(amount)
      bossWindow.set(amount)
    },
    fadeWalls(left, back) {
      leftWall.opacity = left
      backWall.opacity = neon.material.opacity = back
    },
    tick(time, dt) {
      // The run times on the board go on while nothing else changes.
      if (time - boardTime > 10) {
        boardTime = time
        drawBoard()
      }
      door.tick(anyoneNear(doorX, wallZ, DOOR_REACH), dt)
      awards.tick(dt)
      boss.character.tick(time, dt)
      globe.rotation.y = time * 0.5
      statue.rotation.y = time * 0.8
      if (has('clock')) clock.tick()
      if (has('aquarium')) aquarium.tick(time)
      if (has('arcade')) arcade.tick(time)
      if (has('pet')) {
        catWalk.tick(dt, true)
        cat.tick(time, catWalk.moving())
      }
      if (has('robot')) robotWalk.tick(dt, night > 0.5)
      gong.tick(dt)
      confetti.tick(dt)
      rackLights.forEach((light, row) => (light.visible = Math.sin(time * 3 + row * 1.7) > -0.3))
      for (const employee of [...employees.values(), ...leaving]) employee.character.tick(time, dt)
    },
    dispose() {
      for (const employee of [...employees.values(), ...leaving]) employee.dispose()
      boss.dispose()
      clearTimeout(reportTimer)
      sign.remove()
      boardTexture.dispose()
      awards.dispose()
      neon.dispose()
      for (const texture of Object.values(textures)) texture.dispose()
      group.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose()
          object.material.dispose()
        }
      })
    },
  }
}
