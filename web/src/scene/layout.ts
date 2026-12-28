// The office floor plan as data. One grid cell is one world unit.
// x grows to the right, z grows toward the camera. The camera looks from the +x +z corner,
// so the back walls are at x = 0 and z = 0.

export interface Cell {
  x: number
  z: number
}

/**
 * The building upgrade "Larger rooms" of the shop: every room is two cells deeper and has a third row of desks.
 * The size is read once, when the page loads. The shop reloads the page when the upgrade is bought or returned.
 */
const LARGE: boolean =
  typeof localStorage !== 'undefined' && !!JSON.parse(localStorage.getItem('claude-office-shop') ?? '{}').building?.includes('large-rooms')

export const GRID_W = 14
export const GRID_H = LARGE ? 12 : 10

/** World position of the center of a cell. The room is centered on the origin. */
export function cellCenter(cell: Cell): { x: number; z: number } {
  return { x: cell.x + 0.5 - GRID_W / 2, z: cell.z + 0.5 - GRID_H / 2 }
}

/** The cell that contains a world position. */
export function worldToCell(x: number, z: number): Cell {
  return { x: Math.floor(x + GRID_W / 2), z: Math.floor(z + GRID_H / 2) }
}

/** The boss office fills the back corner: cells x 0..4, z 0..3. */
export const BOSS_OFFICE = { w: 5, h: 4, doorwayX: 3 }
export const BOSS_DESK: Cell = { x: 2, z: 2 }
export const BOSS_SEAT: Cell = { x: 2, z: 1 }
/** Where an employee stands to report to the boss. */
export const REPORT_SPOT: Cell = { x: 2, z: 3 }

/** The door is in the back wall (z = 0). */
export const DOOR: Cell = { x: 9, z: 0 }
/** Where the boss stands while it waits for the user: just inside the door. */
export const DOOR_STAND: Cell = { x: 9, z: 1 }
/** The whiteboard hangs on the back wall of the boss office. The boss stands here to plan. */
export const BOARD_STAND: Cell = { x: 4, z: 1 }

/**
 * A standing table in the middle of the open floor, between the back wall and the desks.
 * Workers that start together meet there before they sit down.
 */
export const MEETING_TABLE: Cell[] = [{ x: 8, z: 2 }, { x: 9, z: 2 }]
/** The places around the table. A worker there faces the middle of the table. None is a seat of the back row. */
export const MEETING_SPOTS: Cell[] = [
  { x: 7, z: 2 }, { x: 10, z: 2 }, { x: 9, z: 3 }, { x: 8, z: 1 }, { x: 7, z: 3 }, { x: 10, z: 1 },
]

// Things from the shop stand on these cells. Nobody walks through them, with or without the thing.
export const STATUE: Cell = { x: 8, z: 0 }
export const AQUARIUM: Cell = { x: 13, z: 5 }
export const GONG: Cell = { x: 13, z: 8 }

/** The first row of desks is always there. The row behind it, and the row in front of it in a larger room, appear when a session has more workers. */
const ROW_SIZES = LARGE ? [6, 4, 6] : [6, 4]
/** The row a desk is in: 0 = the row that is always there. */
export const deskRow = (desk: number) => ROW_SIZES.findIndex((_, row) => desk < ROW_SIZES.slice(0, row + 1).reduce((sum, size) => sum + size, 0))
export const DESK_ROWS = ROW_SIZES.length
/** Employees sit behind their desk and face the camera. */
export const DESKS = [
  ...[2, 4, 6, 8, 10, 12].map((x) => ({ desk: { x, z: 7 } as Cell, seat: { x, z: 6 } as Cell })),
  ...[6, 8, 10, 12].map((x) => ({ desk: { x, z: 4 } as Cell, seat: { x, z: 3 } as Cell })),
  ...(LARGE ? [2, 4, 6, 8, 10, 12] : []).map((x) => ({ desk: { x, z: 10 } as Cell, seat: { x, z: 9 } as Cell })),
]
/** The order in which desks are given out: every second desk first, so neighbouring name tags do not overlap. */
export const DESK_ORDER = [0, 2, 4, 1, 3, 5, 6, 8, 7, 9, ...(LARGE ? [10, 12, 14, 11, 13, 15] : [])]

/**
 * Places a worker walks to: for certain tools, or for a break at a thing the session bought.
 * It stands on a `stand` cell and turns to `face` (rotation around y).
 */
export type Station = 'books' | 'server' | 'web' | 'machine' | 'arcade'
export const STATIONS: Record<Station, { cells: Cell[]; stand: Cell[]; face: number }> = {
  // At the back wall.
  books: { cells: [{ x: 6, z: 0 }, { x: 7, z: 0 }], stand: [{ x: 6, z: 1 }, { x: 7, z: 1 }], face: Math.PI },
  server: { cells: [{ x: 12, z: 0 }], stand: [{ x: 12, z: 1 }], face: Math.PI },
  // At the left wall in front of the desks, so its bubbles do not cover other bubbles.
  web: { cells: [{ x: 0, z: 8 }], stand: [{ x: 1, z: 8 }], face: -Math.PI / 2 },
  // The coffee machine at the open right side, and the arcade machine against the glass of the boss office.
  machine: { cells: [{ x: 13, z: 2 }], stand: [{ x: 12, z: 2 }], face: Math.PI / 2 },
  arcade: { cells: [{ x: 5, z: 2 }], stand: [{ x: 6, z: 2 }], face: -Math.PI / 2 },
}

/** Where a tool is used. Everything that is not listed happens at the desk. */
export function placeFor(tool: string): Station | 'desk' {
  if (['Read', 'Grep', 'Glob', 'NotebookRead'].includes(tool)) return 'books'
  if (['Bash', 'BashOutput'].includes(tool)) return 'server'
  if (/^Web|browser|chrome/i.test(tool)) return 'web'
  return 'desk'
}

const key = (cell: Cell) => `${cell.x},${cell.z}`

// Furniture cells. A seat is walkable only as the start or the end of a path.
const BLOCKED = new Set<string>([
  ...[1, 2, 3].map((x) => key({ x, z: BOSS_DESK.z })),
  key(BOSS_SEAT),
  ...DESKS.flatMap((d) => [key(d.desk), key(d.seat)]),
  ...Object.values(STATIONS).flatMap((station) => station.cells.map(key)),
  ...MEETING_TABLE.map(key),
  ...[STATUE, AQUARIUM, GONG].map(key),
])

export function isBlocked(cell: Cell): boolean {
  return cell.x < 0 || cell.z < 0 || cell.x >= GRID_W || cell.z >= GRID_H || BLOCKED.has(key(cell))
}

/** True when a step between two neighbouring cells passes through a glass partition. */
export function crossesGlass(a: Cell, b: Cell): boolean {
  const { w, h, doorwayX } = BOSS_OFFICE
  const front = a.x === b.x && a.x < w && a.x !== doorwayX && Math.min(a.z, b.z) === h - 1 && Math.max(a.z, b.z) === h
  const side = a.z === b.z && a.z < h && Math.min(a.x, b.x) === w - 1 && Math.max(a.x, b.x) === w
  return front || side
}
