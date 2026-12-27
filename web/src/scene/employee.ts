import type { AgentState } from '../../../shared/state.ts'
import { createCharacter, type Character } from './character.ts'
import type { Models } from './models.ts'
import { DESKS, DOOR, REPORT_SPOT, STATIONS, placeFor, worldToCell, type Cell, type Station } from './layout.ts'
import { findPath } from './pathfinding.ts'

/**
 * enter: building entrance to desk. sit / work: at the desk. errand: at a station or on the way to or from one.
 * out: in the hallway, on the way to or from the lounge. coffee: in the lounge.
 * report: to the boss. leave: to the building entrance.
 */
export type Phase = 'enter' | 'sit' | 'work' | 'errand' | 'out' | 'coffee' | 'report' | 'leave'

/** The hallway routes of one room, as cells in the room's own grid. They lie outside the grid. */
export interface Hall {
  /** From the building entrance to the point outside the room's door. */
  fromEntrance: Cell[]
  /** From the point outside the room's door to a standing spot in the lounge, and the direction to face there. */
  toCoffee(desk: number): { route: Cell[]; face: number; sit: boolean }
}

const REPORT_SECONDS = 2.2
/** A worker that has used no tool for this long takes a coffee break. */
const BREAK_AFTER_MS = 20_000

type Place = Station | 'desk' | 'coffee'

export interface Employee {
  character: Character
  desk: number
  phase(): Phase
  update(agent: AgentState): void
  /** The agent is done: walk to the boss, say the report, walk out. Calls onGone at the entrance. */
  finish(report: string, onGone: () => void): void
  dispose(): void
}

/** instant = already present when the room appeared: no walk-in. */
export function createEmployee(
  desk: number,
  instant: boolean,
  models: Models | null,
  onClick: () => void,
  hall: Hall,
): Employee {
  const character = createCharacter(false, models, onClick)
  const seat = DESKS[desk].seat
  const { route: coffeeRoute, face: coffeeFace, sit: coffeeSit } = hall.toCoffee(desk)
  const coffeeBack = [...coffeeRoute].reverse().slice(1)
  let phase: Phase = 'sit'
  let place: Place = 'desk'
  let last: AgentState | undefined
  let reportTimer: ReturnType<typeof setTimeout> | undefined
  let breakTimer: ReturnType<typeof setTimeout> | undefined
  // A finish that arrived during a walk that must not be interrupted. It runs when that walk ends.
  let pending: (() => void) | undefined

  const currentCell = () => worldToCell(character.group.position.x, character.group.position.z)

  function runPending(): boolean {
    const run = pending
    pending = undefined
    run?.()
    return !!run
  }

  function settle() {
    character.act(null)
    character.sitAt(seat)
    place = 'desk'
    phase = 'sit'
    if (!runPending()) decide(false) // a tool may have started while the character was walking
  }

  /** Walks inside the room to the desk or to a station. */
  function walkInside(target: Station | 'desk') {
    phase = 'errand'
    if (target === 'desk') {
      character.walk(findPath(currentCell(), seat), settle)
      return
    }
    const { stand, face } = STATIONS[target]
    character.walk(findPath(currentCell(), stand[desk % stand.length]), () => {
      character.group.rotation.y = face
      character.act('interact-right')
    })
  }

  /** Walks to a place. The worker stays there until a tool needs another place. */
  function go(target: Place) {
    const from = place
    place = target
    character.act(null)
    if (target === 'coffee') {
      phase = 'out'
      character.walk([...findPath(currentCell(), DOOR), ...coffeeRoute], () => {
        phase = 'coffee'
        character.say('') // no bubble in the lounge, so the labels there overlap less
        if (coffeeSit) {
          character.sitAt(coffeeRoute[coffeeRoute.length - 1], coffeeFace)
        } else {
          character.group.rotation.y = coffeeFace
          character.act('holding-right')
        }
        if (!runPending()) decide(false)
      })
    } else if (from === 'coffee') {
      phase = 'out'
      character.say(null)
      character.walk([...coffeeBack, DOOR], () => {
        phase = 'errand'
        if (runPending()) return
        walkInside(target)
        decide(false)
      })
    } else {
      walkInside(target)
    }
  }

  /** Moves the worker when the agent's state needs another place. resting = the break time has passed. */
  function decide(resting: boolean) {
    if (!last || ['enter', 'out', 'report', 'leave'].includes(phase)) return
    const working = last.status === 'working'
    // Between two tools the worker stays where it is. Waiting: back to the desk.
    const wanted: Place = !working ? 'desk' : last.tool ? placeFor(last.tool) : resting ? 'coffee' : place
    if (wanted !== place) go(wanted)
    else if (phase === 'sit' || phase === 'work') phase = working ? 'work' : 'sit'
  }

  function update(agent: AgentState) {
    last = agent
    character.update(agent)
    clearTimeout(breakTimer)
    if (agent.status === 'working' && !agent.tool) {
      breakTimer = setTimeout(() => decide(true), Math.max(0, agent.ts + BREAK_AFTER_MS - Date.now()))
    }
    decide(false)
  }

  function finish(report: string, onGone: () => void) {
    clearTimeout(breakTimer)
    if (phase === 'enter' || phase === 'out') {
      pending = () => finish(report, onGone)
      return
    }
    const way = phase === 'coffee' ? [...coffeeBack, DOOR, ...findPath(DOOR, REPORT_SPOT)] : findPath(currentCell(), REPORT_SPOT)
    phase = 'report'
    character.act(null)
    character.say('')
    character.walk(way, () => {
      character.group.rotation.y = Math.PI // face the boss
      character.say(report || 'Done')
      reportTimer = setTimeout(() => {
        phase = 'leave'
        character.say('')
        character.walk([...findPath(REPORT_SPOT, DOOR), ...[...hall.fromEntrance].reverse()], onGone)
      }, REPORT_SECONDS * 1000)
    })
  }

  if (instant) {
    settle()
  } else {
    phase = 'enter'
    character.standAt(hall.fromEntrance[0])
    character.walk([...hall.fromEntrance.slice(1), DOOR, ...findPath(DOOR, seat)], settle)
  }

  return {
    character,
    desk,
    phase: () => phase,
    update,
    finish,
    dispose() {
      clearTimeout(reportTimer)
      clearTimeout(breakTimer)
      character.dispose()
    },
  }
}
