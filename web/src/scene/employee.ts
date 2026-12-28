import type { AgentState } from '../../../shared/state.ts'
import { now } from '../clock.ts'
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
  /**
   * Claims a free spot in the lounge. Null = the lounge is full. route goes from the point outside the room's
   * door to the spot, face is the direction to face there. Call release when the worker leaves the spot.
   */
  toCoffee(): { route: Cell[]; face: number; sit: boolean; release(): void } | null
}

/** What an employee needs from its room. */
export interface RoomLife {
  /** The worker has handed its report to the boss. */
  onReport(): void
  /** Gives a place at the meeting table when other workers started at the same time. Call leave when done. */
  joinMeeting(): { cell: Cell; face: number; leave(): void } | null
  /** Where the worker at a desk takes its break when the room has a place for it. Null = in the lounge. */
  breakPlace(desk: number): Station | null
}

const REPORT_SECONDS = 2.2
const MEET_SECONDS = 4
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
  room: RoomLife,
): Employee {
  const character = createCharacter(false, models, onClick)
  const seat = DESKS[desk].seat
  // The lounge spot of the current break, and the way back from it.
  let coffee: ReturnType<Hall['toCoffee']> = null
  const leaveCoffee = () => {
    const back = [...coffee!.route].reverse().slice(1)
    coffee!.release()
    coffee = null
    character.shortTag(false)
    return back
  }
  let phase: Phase = 'sit'
  let place: Place = 'desk'
  let last: AgentState | undefined
  let reportTimer: ReturnType<typeof setTimeout> | undefined
  let meetTimer: ReturnType<typeof setTimeout> | undefined
  let meeting: ReturnType<RoomLife['joinMeeting']> = null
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
    if (target === 'coffee') {
      coffee = hall.toCoffee()
      if (!coffee) return // the lounge is full: no break
      const { route, face, sit } = coffee
      place = target
      character.act(null)
      phase = 'out'
      character.walk([...findPath(currentCell(), DOOR), ...route], () => {
        phase = 'coffee'
        // No bubble and a short name tag in the lounge, so the labels there overlap less.
        character.say('')
        character.shortTag(true)
        if (sit) {
          character.sitAt(route[route.length - 1], face)
        } else {
          character.group.rotation.y = face
          character.act('holding-right')
        }
        if (!runPending()) decide(false)
      })
      return
    }
    place = target
    character.act(null)
    if (from === 'coffee') {
      phase = 'out'
      character.say(null)
      character.walk([...leaveCoffee(), DOOR], () => {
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
    const wanted: Place = !working ? 'desk' : last.tool ? placeFor(last.tool) : resting ? (room.breakPlace(desk) ?? 'coffee') : place
    if (wanted !== place) go(wanted)
    else if (phase === 'sit' || phase === 'work') phase = working ? 'work' : 'sit'
  }

  function update(agent: AgentState) {
    last = agent
    character.update(agent)
    clearTimeout(breakTimer)
    if (agent.status === 'working' && !agent.tool) {
      breakTimer = setTimeout(() => decide(true), Math.max(0, agent.ts + BREAK_AFTER_MS - now()))
    }
    decide(false)
  }

  function finish(report: string, onGone: () => void) {
    clearTimeout(breakTimer)
    if (phase === 'enter' || phase === 'out') {
      pending = () => finish(report, onGone)
      return
    }
    const way = phase === 'coffee' ? [...leaveCoffee(), DOOR, ...findPath(DOOR, REPORT_SPOT)] : findPath(currentCell(), REPORT_SPOT)
    phase = 'report'
    character.act(null)
    character.say('')
    character.carry(true)
    character.walk(way, () => {
      character.group.rotation.y = Math.PI // face the boss
      character.carry(false)
      room.onReport()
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
    character.walk([...hall.fromEntrance.slice(1), DOOR], () => {
      meeting = room.joinMeeting()
      if (!meeting) return character.walk(findPath(DOOR, seat), settle)
      const { cell, face } = meeting
      character.walk(findPath(DOOR, cell), () => {
        character.group.rotation.y = face
        meetTimer = setTimeout(() => {
          meeting?.leave()
          meeting = null
          character.walk(findPath(cell, seat), settle)
        }, MEET_SECONDS * 1000)
      })
    })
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
      clearTimeout(meetTimer)
      meeting?.leave()
      coffee?.release()
      character.dispose()
    },
  }
}
