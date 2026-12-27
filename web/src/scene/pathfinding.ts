import { crossesGlass, isBlocked, type Cell } from './layout.ts'

const STEPS = [
  { x: 1, z: 0 },
  { x: -1, z: 0 },
  { x: 0, z: 1 },
  { x: 0, z: -1 },
]

/**
 * A* on the office grid, four directions. Returns the cells to walk, without the start
 * and with the goal. Start and goal may be furniture cells (a seat). No route: just the goal.
 */
export function findPath(start: Cell, goal: Cell): Cell[] {
  const key = (c: Cell) => `${c.x},${c.z}`
  const distance = (c: Cell) => Math.abs(c.x - goal.x) + Math.abs(c.z - goal.z)
  const goalKey = key(goal)

  const cost = new Map<string, number>([[key(start), 0]])
  const cameFrom = new Map<string, Cell>()
  const open: Cell[] = [start]

  while (open.length) {
    // The grid is small, so a linear scan for the best cell is enough.
    let best = 0
    for (let i = 1; i < open.length; i++) {
      if (cost.get(key(open[i]))! + distance(open[i]) < cost.get(key(open[best]))! + distance(open[best])) best = i
    }
    const current = open.splice(best, 1)[0]
    if (key(current) === goalKey) {
      const path: Cell[] = []
      for (let c: Cell | undefined = current; c && key(c) !== key(start); c = cameFrom.get(key(c))) path.unshift(c)
      return path
    }
    for (const step of STEPS) {
      const next = { x: current.x + step.x, z: current.z + step.z }
      const nextKey = key(next)
      if ((isBlocked(next) && nextKey !== goalKey) || crossesGlass(current, next)) continue
      const nextCost = cost.get(key(current))! + 1
      if (nextCost < (cost.get(nextKey) ?? Infinity)) {
        cost.set(nextKey, nextCost)
        cameFrom.set(nextKey, current)
        if (!open.some((c) => key(c) === nextKey)) open.push(next)
      }
    }
  }
  return [goal]
}
