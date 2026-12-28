import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import type { OfficeState } from '../../../shared/state.ts'
import type { Hall } from './employee.ts'
import { DOOR, GRID_H, GRID_W, cellCenter, type Cell } from './layout.ts'
import { loadModels, type FurnitureName, type Models } from './models.ts'
import { DOOR_H, DOOR_W, createDoor } from './door.ts'
import { DOOR_REACH, WALL_H, WALL_T, createRoom, type Room } from './room.ts'
import { createLamp } from './lamp.ts'
import { BUILDING, type ItemId } from '../shop.ts'

/** The building: one room per session, the camera and the lights. */
export interface OfficeScene {
  /** Shows every session in its own room, with the items it bought in the shop. */
  sync(state: OfficeState, bought: Record<string, ItemId[]>): void
  /** Moves the camera to the room of a session. Null = the first room. */
  focus(sessionId: string | null): void
  /** Removes all rooms. The next sync builds them again with everyone already in place. */
  reset(): void
  /** Moves and zooms the camera so the whole building is in view. */
  showAll(): void
  /** Stores what an agent says to the boss when it is done. Call before the sync that removes it. */
  report(sessionId: string, agentId: string, text: string): void
  dispose(): void
}

// One building: rooms stand in rows of two. A strip runs between the two columns, and a hallway runs behind
// each row, where the doors are. Where the strip crosses the hallway between the first two rows, the hallway
// is deeper: that is the plaza with the lounge. A room keeps its place until its session ends.
const COLUMNS = 2
const HALLWAY = 3
const PLAZA_D = 7 // the depth of the hallway between the first two rows
const STRIP_W = 7
const PITCH_X = GRID_W + STRIP_W + WALL_T
const PITCH_Z = GRID_H + WALL_T + HALLWAY
/** The z of the middle of the rooms in a row. */
const rowZ = (row: number) => row * PITCH_Z + (row >= 1 ? PLAZA_D - HALLWAY : 0)
const slotPosition = (slot: number) => new THREE.Vector3((slot % COLUMNS) * PITCH_X, 0, rowZ(Math.floor(slot / COLUMNS)))
// The building's back corner.
const MIN_X = -GRID_W / 2 - WALL_T * 2
const MIN_Z = -GRID_H / 2 - WALL_T - HALLWAY
const STRIP_X0 = GRID_W / 2 // the left edge of the strip
/** Walkers use the side of a hallway that is next to the doors, and the left side of the strip. */
const walkZ = (row: number) => rowZ(row) - GRID_H / 2 - WALL_T - 0.6
const LANE_X = STRIP_X0 + 0.7
const HALL_FLOOR_Y = -0.03
/** The entrance is in the outer back wall, at the end of the strip. Workers appear on the step outside it. */
const ENTRANCE = { x: STRIP_X0 + STRIP_W / 2, z: MIN_Z - 0.9 }
/** Just inside the entrance. Walkers go straight through the door before they turn. */
const LOBBY = { x: ENTRANCE.x, z: MIN_Z + 0.6 }
// The plaza is the middle of the first four rooms. Two sofas face each other across a coffee table.
// The coffee bar stands in front of them and faces the camera.
const PLAZA_Z0 = GRID_H / 2
const PLAZA_Z1 = PLAZA_Z0 + PLAZA_D
const PLAZA = { x: STRIP_X0 + STRIP_W / 2, z: PLAZA_Z0 + PLAZA_D / 2 }
const SOFA_Z = PLAZA.z - 1
const SOFA_DX = 1.4 // from the table to the middle of a sofa
const BAR_Z = PLAZA.z + 1.3
const SOFA_ENTRY_Z = SOFA_Z - 1.5 // workers walk in between the sofas from the back
/** Lounge spots with the way to them from the lane. face = rotation around y. sit = a sofa seat. */
const COFFEE_SPOTS = [
  // Two seats on each sofa.
  ...[-1, 1].flatMap((side) =>
    [-0.42, 0.42].map((dz) => ({
      x: PLAZA.x + side * SOFA_DX,
      z: SOFA_Z + dz,
      face: (-side * Math.PI) / 2,
      sit: true,
      via: [
        { x: LANE_X, z: SOFA_ENTRY_Z },
        { x: PLAZA.x + side * 0.75, z: SOFA_ENTRY_Z },
        { x: PLAZA.x + side * 0.75, z: SOFA_Z + dz },
      ],
    })),
  ),
  // Three standing spots in front of the bar.
  ...[-0.9, 0, 0.9].map((dx) => ({
    x: PLAZA.x + dx,
    z: BAR_Z + 0.8,
    face: Math.PI,
    sit: false,
    via: [{ x: LANE_X, z: BAR_Z + 0.8 }],
  })),
]

/** The lounge spots that are in use. All rooms share this list, so no two workers get the same spot. */
const takenSpots = new Set<number>()

/** The hallway routes for the room in a slot, as cells of that room's grid. */
function hallFor(slot: number): Hall {
  const room = slotPosition(slot)
  const row = Math.floor(slot / COLUMNS)
  const local = (p: { x: number; z: number }): Cell => ({ x: p.x - room.x + GRID_W / 2 - 0.5, z: p.z - room.z + GRID_H / 2 - 0.5 })
  const outsideDoor = { x: room.x + cellCenter(DOOR).x, z: walkZ(row) }
  const lane = { x: LANE_X, z: walkZ(row) }
  return {
    fromEntrance: [ENTRANCE, LOBBY, { x: LANE_X, z: walkZ(0) }, lane, outsideDoor].map(local),
    toCoffee() {
      const index = COFFEE_SPOTS.findIndex((_, i) => !takenSpots.has(i))
      if (index < 0) return null
      takenSpots.add(index)
      const spot = COFFEE_SPOTS[index]
      return {
        route: [outsideDoor, lane, ...spot.via, spot].map(local),
        face: spot.face,
        sit: spot.sit,
        release: () => takenSpots.delete(index),
      }
    },
  }
}

/** The key of the empty room that is shown while there is no session. */
const EMPTY = ''

const CAMERA_OFFSET = new THREE.Vector3(60, 60, 60) // the isometric direction
const SUN_OFFSET = new THREE.Vector3(12, 28, 20)
/**
 * How much daylight there is at an hour of the day, from 0 (night) to 1 (day).
 * The sun comes up between 5:30 and 8:00 and goes down between 18:30 and 21:00.
 */
const daylight = (hour: number) => THREE.MathUtils.clamp(Math.min((hour - 5.5) / 2.5, (21 - hour) / 2.5), 0, 1)
const SKY_NIGHT = new THREE.Color(0x0b0d12)
const SKY_DAY = new THREE.Color(0x1b1e24)
const SUN_LOW = new THREE.Color(0xff9a5a)
const SUN_HIGH = new THREE.Color(0xfff2dd)
/** ?hour=22 in the address shows the office at that hour, to look at the night lighting. */
const fixedHour = Number(new URLSearchParams(location.search).get('hour') ?? NaN)

/** How solid a wall is when it stands between the camera and the rooms. */
const WALL_FADED = 0.12

/** onSelect gets the session of the clicked room, and the clicked character's key or null for the room sign. */
export async function createOfficeScene(
  container: HTMLElement,
  onSelect: (sessionId: string | null, key: string | null) => void,
): Promise<OfficeScene> {
  // Without the model files the office falls back to boxes and capsules.
  const models: Models | null = await loadModels().catch(() => null)

  const scene = new THREE.Scene()
  const sky = new THREE.Color()
  scene.background = sky

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  container.appendChild(renderer.domElement)

  const labels = new CSS2DRenderer()
  labels.domElement.className = 'labels'
  container.appendChild(labels.domElement)

  const camera = new THREE.OrthographicCamera()
  camera.near = 1
  camera.far = 400
  camera.position.copy(CAMERA_OFFSET)

  // Left drag moves, right drag rotates, the wheel zooms toward the cursor.
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0.5, 0)
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
  controls.screenSpacePanning = false // move along the floor
  controls.zoomToCursor = true
  controls.minZoom = 0.25
  controls.maxZoom = 6
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = Math.PI * 0.44 // never look from below the floor
  controls.enableDamping = true

  const ambient = new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.6)
  scene.add(ambient)
  // A lamp above the lounge for the evening. Every room has its own.
  const loungeLamp = createLamp('hanging', 14, 14)
  loungeLamp.object.position.set(PLAZA.x, 2.7, PLAZA.z)
  scene.add(loungeLamp.object)
  // The sun follows the camera target, so the shadows stay sharp in the room that is in view.
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.8)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 })
  scene.add(sun, sun.target)

  const rooms = new Map<string, { room: Room; slot: number }>()

  // The building's floor shows as hallway between the rooms. Two outer walls close the back sides.
  const slab = (color: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color, flatShading: true }))
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  const floor = slab(0x8f96a3)
  const outerLeft = slab(0xe9e4da)
  // The back wall has an opening for the entrance: a part on each side of it and a part above it.
  const outerBack = [slab(0xe9e4da), slab(0xe9e4da), slab(0xe9e4da)]
  for (const wall of [outerLeft, ...outerBack]) wall.material.transparent = true
  // How solid the left walls and the back walls are now. They fade when the camera looks from their side.
  const solid = { left: 1, back: 1 }
  /** The building's outline on the floor, for the show all view. */
  const bounds = new THREE.Box3()

  // The entrance door, and the lounge with its coffee bar.
  const fixture = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
    const mesh = slab(color)
    mesh.scale.set(w, h, d)
    mesh.position.set(x, y + h / 2, z)
  }
  fixture(1.8, 0.2, 1.5, 0x8f96a3, ENTRANCE.x, HALL_FLOOR_Y - 0.2, MIN_Z - WALL_T - 0.75) // the step outside
  const entrance = createDoor(models)
  entrance.object.position.set(ENTRANCE.x, HALL_FLOOR_Y, MIN_Z - WALL_T / 2)
  scene.add(entrance.object)
  if (models) {
    const put = (name: FurnitureName, x: number, y: number, z: number, turn = 0) => {
      const model = models.furniture(name)
      model.position.set(x, y, z)
      model.rotation.y = turn
      scene.add(model)
      return new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3())
    }
    // The kit's models face +z. The bar faces the camera, the sofas face the table between them.
    const cabinet = put('kitchenCabinet', PLAZA.x, HALL_FLOOR_Y, BAR_Z)
    put('kitchenCoffeeMachine', PLAZA.x, HALL_FLOOR_Y + cabinet.y, BAR_Z)
    for (const side of [-1, 1]) {
      put('kitchenBar', PLAZA.x + side * cabinet.x, HALL_FLOOR_Y, BAR_Z)
      put('loungeSofa', PLAZA.x + side * SOFA_DX, HALL_FLOOR_Y, SOFA_Z, (-side * Math.PI) / 2)
      put('pottedPlant', PLAZA.x + side * 2.6, HALL_FLOOR_Y, BAR_Z)
    }
    put('tableCoffee', PLAZA.x, HALL_FLOOR_Y, SOFA_Z, Math.PI / 2)
  } else {
    fixture(2.8, 0.9, 0.6, 0x6b4a34, PLAZA.x, HALL_FLOOR_Y, BAR_Z)
    fixture(0.4, 0.5, 0.4, 0x262a33, PLAZA.x, HALL_FLOOR_Y + 0.9, BAR_Z)
    for (const side of [-1, 1]) fixture(0.8, 0.4, 1.8, 0x4a5261, PLAZA.x + side * SOFA_DX, HALL_FLOOR_Y, SOFA_Z)
  }

  // What all sessions buy together for the building. Each thing shows when it is bought.
  const basic = (color: number) => new THREE.MeshBasicMaterial({ color })
  const wood = new THREE.MeshLambertMaterial({ color: 0x3a2a20, flatShading: true })
  const paintOf = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true })
  const shared = () => {
    const part = new THREE.Group()
    part.visible = false
    scene.add(part)
    return part
  }
  /** Adds a box with its base at y above the hall floor. */
  const piece = (into: THREE.Group, w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
    mesh.position.set(x, HALL_FLOOR_Y + y + h / 2, z)
    mesh.castShadow = mesh.receiveShadow = !(material instanceof THREE.MeshBasicMaterial)
    into.add(mesh)
    return mesh
  }
  const buildingItems = { bar: shared(), pool: shared(), garden: shared() } satisfies Partial<Record<ItemId, THREE.Group>>
  // The juice bar stands at the right side of the plaza: a counter, bottles behind it and three stools.
  const BAR_X = STRIP_X0 + STRIP_W - 0.8
  piece(buildingItems.bar, 0.6, 1, 2.4, paintOf(0x6b4a34), BAR_X, 0, SOFA_Z - 1.2)
  piece(buildingItems.bar, 0.7, 0.06, 2.5, paintOf(0xe9e4da), BAR_X, 1, SOFA_Z - 1.2)
  ;[0xff5a6a, 0xf2c94c, 0x4be08a, 0x4f8fd9, 0xd06fa8].forEach((color, index) =>
    piece(buildingItems.bar, 0.12, 0.3, 0.12, basic(color), BAR_X + 0.15, 1.06, SOFA_Z - 2.1 + index * 0.45),
  )
  for (const dz of [-0.8, 0, 0.8]) {
    piece(buildingItems.bar, 0.08, 0.6, 0.08, paintOf(0x4a5261), BAR_X - 0.75, 0, SOFA_Z - 1.2 + dz)
    piece(buildingItems.bar, 0.36, 0.08, 0.36, paintOf(0xd9644f), BAR_X - 0.75, 0.6, SOFA_Z - 1.2 + dz)
  }
  // The pool table and the garden stand in the strip between the first two rooms, right of the walking lane.
  const MID_X = STRIP_X0 + STRIP_W / 2 + 1
  for (const dx of [-0.55, 0.55]) for (const dz of [-1, 1]) piece(buildingItems.pool, 0.14, 0.7, 0.14, wood, MID_X + dx, 0, 2.5 + dz)
  piece(buildingItems.pool, 1.5, 0.18, 2.6, wood, MID_X, 0.7, 2.5)
  piece(buildingItems.pool, 1.26, 0.02, 2.36, paintOf(0x2f8f5b), MID_X, 0.88, 2.5)
  ;[0xffffff, 0xff5a6a, 0xf2c94c, 0x4f8fd9, 0x262a33].forEach((color, index) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), paintOf(color))
    ball.position.set(MID_X - 0.3 + ((index * 37) % 7) * 0.1, HALL_FLOOR_Y + 0.95, 1.7 + index * 0.4)
    buildingItems.pool.add(ball)
  })
  piece(buildingItems.garden, 3, 0.25, 2.4, wood, MID_X, 0, -2.5)
  piece(buildingItems.garden, 2.8, 0.05, 2.2, paintOf(0x5c9a58), MID_X, 0.25, -2.5)
  ;[[-0.9, -0.6, 1.5], [0.8, -0.3, 1.9], [-0.1, 0.6, 1.3]].forEach(([dx, dz, height]) => {
    piece(buildingItems.garden, 0.14, height * 0.45, 0.14, wood, MID_X + dx, 0.3, -2.5 + dz)
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.5, height, 6), paintOf(0x3f8f4f))
    crown.position.set(MID_X + dx, HALL_FLOOR_Y + 0.3 + height * 0.45 + height / 2, -2.5 + dz)
    crown.castShadow = true
    buildingItems.garden.add(crown)
  })
  piece(buildingItems.garden, 0.4, 0.4, 1.4, paintOf(0xb89a72), MID_X - 2.1, 0, -2.5) // a bench next to the garden

  /** Sizes the building for the number of room rows in use. */
  function layoutBuilding(rows: number) {
    const minX = MIN_X
    const maxX = (COLUMNS - 1) * PITCH_X + GRID_W / 2 + 1
    const minZ = MIN_Z
    // The floor always reaches to the end of the plaza, also when only the first row is in use.
    const maxZ = Math.max(rowZ(rows - 1) + GRID_H / 2 + 1, PLAZA_Z1)
    const midX = (minX + maxX) / 2
    const midZ = (minZ + maxZ) / 2
    floor.scale.set(maxX - minX, 0.2, maxZ - minZ)
    floor.position.set(midX, -0.13, midZ) // just below the room floors
    outerLeft.scale.set(WALL_T, WALL_H, maxZ - minZ)
    outerLeft.position.set(minX + WALL_T / 2, WALL_H / 2, midZ)
    const wallZ = minZ - WALL_T / 2
    const doorLeft = ENTRANCE.x - DOOR_W / 2
    const doorRight = ENTRANCE.x + DOOR_W / 2
    outerBack[0].scale.set(doorLeft - minX, WALL_H, WALL_T)
    outerBack[0].position.set((minX + doorLeft) / 2, WALL_H / 2, wallZ)
    outerBack[1].scale.set(maxX - doorRight, WALL_H, WALL_T)
    outerBack[1].position.set((doorRight + maxX) / 2, WALL_H / 2, wallZ)
    outerBack[2].scale.set(DOOR_W, WALL_H - DOOR_H, WALL_T)
    outerBack[2].position.set(ENTRANCE.x, (WALL_H + DOOR_H) / 2, wallZ)
    bounds.min.set(minX, 0, minZ)
    bounds.max.set(maxX, WALL_H, maxZ)
  }

  function addRoom(key: string) {
    const taken = new Set([...rooms.values()].map((entry) => entry.slot))
    let slot = 0
    while (taken.has(slot)) slot++
    const room = createRoom(models, hallFor(slot), (agentKey) => onSelect(key === EMPTY ? null : key, agentKey))
    room.group.position.copy(slotPosition(slot))
    scene.add(room.group)
    rooms.set(key, { room, slot })
    return room
  }

  function removeRoom(key: string) {
    const entry = rooms.get(key)
    if (!entry) return
    scene.remove(entry.room.group)
    entry.room.dispose()
    rooms.delete(key)
  }

  function sync(state: OfficeState, bought: Record<string, ItemId[]>) {
    for (const [id, part] of Object.entries(buildingItems)) part.visible = !!bought[BUILDING]?.includes(id as ItemId)
    for (const key of [...rooms.keys()]) {
      if (key !== EMPTY && !state[key]) removeRoom(key)
    }
    const sessions = Object.values(state)
    if (!sessions.length) {
      ;(rooms.get(EMPTY)?.room ?? addRoom(EMPTY)).sync(undefined)
      resizeBuilding()
      return
    }
    removeRoom(EMPTY)
    for (const session of sessions) {
      ;(rooms.get(session.sessionId)?.room ?? addRoom(session.sessionId)).sync(session, bought[session.sessionId])
    }
    resizeBuilding()
  }

  function resizeBuilding() {
    const lastSlot = Math.max(0, ...[...rooms.values()].map((entry) => entry.slot))
    layoutBuilding(Math.floor(lastSlot / COLUMNS) + 1)
  }

  // The camera glides to the focused room. A drag by the user cancels the glide.
  let goal: THREE.Vector3 | undefined
  let zoomGoal: number | undefined
  controls.addEventListener('start', () => (goal = zoomGoal = undefined))

  function showAll() {
    goal = bounds.getCenter(new THREE.Vector3()).setY(0.5)
    // The zoom at which every corner of the building is inside the view, with a margin.
    const view = camera.matrixWorldInverse.clone().setPosition(0, 0, 0)
    let halfW = 0
    let halfH = 0
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          const corner = new THREE.Vector3(x, y, z).sub(goal).applyMatrix4(view)
          halfW = Math.max(halfW, Math.abs(corner.x))
          halfH = Math.max(halfH, Math.abs(corner.y))
        }
      }
    }
    zoomGoal = THREE.MathUtils.clamp(0.85 * Math.min(camera.right / halfW, camera.top / halfH), controls.minZoom, controls.maxZoom)
  }

  function focus(sessionId: string | null) {
    const entry = rooms.get(sessionId ?? EMPTY) ?? [...rooms.values()][0]
    if (!entry) return
    goal = slotPosition(entry.slot).setY(0.5)
    if (camera.zoom < 1) zoomGoal = 1 // from an overview, zoom in to the room
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = container
    if (!w || !h) return
    renderer.setSize(w, h)
    labels.setSize(w, h)
    const aspect = w / h
    const halfH = Math.max(7.4, 11 / aspect) * (GRID_H / 10) // at zoom 1 one whole room is in view, with some of the hall around it
    Object.assign(camera, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH })
    camera.updateProjectionMatrix()
  }

  // A click on a character selects it. A drag is not a click.
  const raycaster = new THREE.Raycaster()
  const pressed = new THREE.Vector2()
  renderer.domElement.addEventListener('pointerdown', (event) => pressed.set(event.clientX, event.clientY))
  renderer.domElement.addEventListener('click', (event) => {
    if (pressed.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 4) return
    const rect = renderer.domElement.getBoundingClientRect()
    const point = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    )
    raycaster.setFromCamera(point, camera)
    const hit = raycaster.intersectObjects(scene.children).find((h) => h.object.userData.onClick)
    hit?.object.userData.onClick()
  })

  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  let lastTime = 0
  renderer.setAnimationLoop((ms) => {
    const time = ms / 1000
    const dt = Math.min(time - lastTime, 0.1) // a background tab must not cause a jump
    lastTime = time

    if (goal) {
      const step = goal.clone().sub(controls.target)
      if (step.length() < 0.01) goal = undefined
      step.multiplyScalar(Math.min(1, dt * 6))
      controls.target.add(step)
      camera.position.add(step)
    }
    if (zoomGoal) {
      camera.zoom += (zoomGoal - camera.zoom) * Math.min(1, dt * 6)
      if (Math.abs(zoomGoal - camera.zoom) < 0.001) zoomGoal = undefined
      camera.updateProjectionMatrix()
    }
    controls.update()

    // The light follows the clock: less sun and a darker sky toward the night, and the lamps come on.
    const now = new Date()
    const day = daylight(Number.isNaN(fixedHour) ? now.getHours() + now.getMinutes() / 60 : fixedHour)
    sky.lerpColors(SKY_NIGHT, SKY_DAY, day)
    sun.intensity = 1.8 * day
    sun.color.lerpColors(SUN_LOW, SUN_HIGH, day)
    ambient.intensity = 0.45 + 1.15 * day
    loungeLamp.set(1 - day)
    for (const { room } of rooms.values()) room.setLamp(1 - day)

    // A wall fades when the camera looks at the rooms from behind it.
    const ease = Math.min(1, dt * 8)
    solid.left += ((camera.position.x < controls.target.x ? WALL_FADED : 1) - solid.left) * ease
    solid.back += ((camera.position.z < controls.target.z ? WALL_FADED : 1) - solid.back) * ease
    outerLeft.material.opacity = solid.left
    for (const wall of outerBack) wall.material.opacity = solid.back
    for (const { room } of rooms.values()) room.fadeWalls(solid.left, solid.back)

    // The entrance opens for a worker of any room. A room knows its workers in its own coordinates.
    const atEntrance = [...rooms.values()].some(({ room, slot }) => {
      const origin = slotPosition(slot)
      return room.anyoneNear(ENTRANCE.x - origin.x, MIN_Z - origin.z, DOOR_REACH)
    })
    entrance.tick(atEntrance, dt)
    sun.position.copy(controls.target).add(SUN_OFFSET)
    sun.target.position.copy(controls.target)

    for (const { room } of rooms.values()) room.tick(time, dt)
    renderer.render(scene, camera)
    labels.render(scene, camera)
  })

  return {
    sync,
    focus,
    reset: () => [...rooms.keys()].forEach(removeRoom),
    showAll,
    report: (sessionId, agentId, text) => rooms.get(sessionId)?.room.report(agentId, text),
    dispose() {
      renderer.setAnimationLoop(null)
      for (const key of [...rooms.keys()]) removeRoom(key)
      for (const mesh of [floor, outerLeft, ...outerBack]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      controls.dispose()
      observer.disconnect()
      renderer.dispose()
      renderer.domElement.remove()
      labels.domElement.remove()
    },
  }
}
