import type { Logged } from '../shared/events.ts'
import { applyMessage, type OfficeState } from '../shared/state.ts'

/**
 * Keeps the messages of the last `windowMs` for the timeline. Older messages are folded into `base`,
 * the state at the start of the kept time, so base plus log always gives the current state.
 */
export function createHistory(windowMs: number) {
  const base: OfficeState = {}
  const log: Logged[] = []

  function trim(now: number) {
    while (log.length && log[0].ts < now - windowMs) applyMessage(base, log.shift()!)
  }

  return {
    add(message: Logged) {
      log.push(message)
      trim(message.ts)
    },
    get(now: number) {
      trim(now)
      return { base, log }
    },
  }
}
