// The time the office shows. It is the real time, or the time on the timeline during a replay.
let offset = 0

export const now = () => Date.now() - offset

/** Sets the shown time. Null = back to the real time. The clock keeps running from the set time. */
export function setNow(ts: number | null): void {
  offset = ts === null ? 0 : Date.now() - ts
}
