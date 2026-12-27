import type { AgentState } from '../../../shared/state.ts'
import { createCharacter, type Character } from './character.ts'
import { BOARD_STAND, BOSS_SEAT, DESKS, DOOR_STAND, worldToCell, type Cell } from './layout.ts'
import type { Models } from './models.ts'
import { findPath } from './pathfinding.ts'

/** The boss of a room. It sits at its desk, and walks to the whiteboard, to a new worker's desk and to the door. */
export interface Boss {
  character: Character
  update(agent: AgentState): void
  /** A new worker is on its way to a desk: the boss walks there to brief it. */
  visit(desk: number): void
  /** A worker has handed in its report. */
  read(): void
  dispose(): void
}

/** From the start of a visit to the walk back, with the walk to the desk. */
const VISIT_SECONDS = 7
const READ_SECONDS = 2.2
/** The boss stays at least this long at a place it walked to. */
const STAY_SECONDS = 1.5
/** Tools that count as planning. */
const PLAN_TOOLS = /plan|todo|taskcreate|taskupdate/i

/** A place where the boss stands or sits. clip = the animation to play there. */
interface Spot {
  cell: Cell
  face: number
  clip: string | null
}
const SEAT: Spot = { cell: BOSS_SEAT, face: 0, clip: null }
const BOARD: Spot = { cell: BOARD_STAND, face: Math.PI, clip: 'interact-right' }
const DOORWAY: Spot = { cell: DOOR_STAND, face: 0, clip: null }

export function createBoss(models: Models | null, onClick: () => void): Boss {
  const character = createCharacter(true, models, onClick)
  character.sitAt(BOSS_SEAT)
  let last: AgentState | undefined
  let visiting: number | null = null
  let at = SEAT
  let moving = false
  let visitTimer: ReturnType<typeof setTimeout> | undefined
  let stayTimer: ReturnType<typeof setTimeout> | undefined
  let readTimer: ReturnType<typeof setTimeout> | undefined

  /** Waiting for the user comes first, then a new worker, then planning. */
  function wanted(): Spot {
    if (last?.status === 'waiting') return DOORWAY
    if (visiting !== null) {
      const seat = DESKS[visiting].seat
      return { cell: { x: seat.x, z: seat.z - 1 }, face: 0, clip: null } // behind the chair
    }
    if (last?.status === 'working' && last.tool && PLAN_TOOLS.test(last.tool)) return BOARD
    return SEAT
  }

  function decide() {
    if (moving) return
    const spot = wanted()
    if (spot.cell.x === at.cell.x && spot.cell.z === at.cell.z) return
    moving = true
    character.act(null)
    const from = worldToCell(character.group.position.x, character.group.position.z)
    character.walk(findPath(from, spot.cell), () => {
      at = spot
      if (spot === SEAT) {
        character.sitAt(BOSS_SEAT)
        moving = false
        decide()
        return
      }
      character.group.rotation.y = spot.face
      character.act(spot.clip)
      stayTimer = setTimeout(() => {
        moving = false
        decide()
      }, STAY_SECONDS * 1000)
    })
  }

  return {
    character,
    update(agent) {
      last = agent
      character.update(agent)
      decide()
    },
    visit(desk) {
      visiting = desk
      clearTimeout(visitTimer)
      visitTimer = setTimeout(() => {
        visiting = null
        decide()
      }, VISIT_SECONDS * 1000)
      decide()
    },
    read() {
      character.say('Reading the report')
      clearTimeout(readTimer)
      readTimer = setTimeout(() => character.say(null), READ_SECONDS * 1000)
    },
    dispose() {
      clearTimeout(visitTimer)
      clearTimeout(stayTimer)
      clearTimeout(readTimer)
      character.dispose()
    },
  }
}
