import { reactive, ref } from 'vue'
import { SERVER_PORT, type ClientRequest, type Logged, type OfficeEvent, type ServerMessage } from '../../shared/events.ts'
import { applyMessage, type OfficeState } from '../../shared/state.ts'
import { setNow } from './clock.ts'

export const office = reactive<OfficeState>({})
export const connected = ref(false)
/** The session shown in the room. It stays until the user picks another or the session ends. */
export const selectedId = ref<string | null>(null)
/** The character whose details are shown: an agent id or BOSS, within the selected session. */
export const selectedAgent = ref<string | null>(null)

/**
 * The timeline. While it is on, the office shows the past: the state at the time `at`, between `from` and `to`.
 * Live events are not shown until the user goes back to live.
 */
export const replay = reactive({ on: false, from: 0, to: 0, at: 0, playing: false, speed: 10 })
/** Counts the jumps in time. The scene rebuilds its rooms on a jump, so nobody walks to catch up. */
export const jumps = ref(0)

function keepSelection() {
  if (selectedId.value && office[selectedId.value]) return
  const lastTs = (id: string) => Math.max(...Object.values(office[id].agents).map((a) => a.ts))
  selectedId.value = Object.keys(office).sort((a, b) => lastTs(b) - lastTs(a))[0] ?? null
}

/** Replaces the whole shown state. */
function show(state: OfficeState) {
  jumps.value++
  for (const key of Object.keys(office)) delete office[key]
  Object.assign(office, structuredClone(state))
  keepSelection()
}

type Listener = (event: OfficeEvent) => void
const listeners = new Set<Listener>()

/** Subscribes to the live events, for alerts and for the report of a finished agent. Returns an unsubscribe function. */
export function onOfficeEvent(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let socket: WebSocket | undefined
const ask = (request: ClientRequest) => socket?.readyState === WebSocket.OPEN && socket.send(request)

// The recorded messages of a replay, and how many of them the shown state already has.
let recorded: { base: OfficeState; log: Logged[] } | undefined
let applied = 0
let playTimer: ReturnType<typeof setInterval> | undefined
const PLAY_STEP_MS = 100

/** Moves the shown state forward to a time. */
function advance(ts: number) {
  const log = recorded?.log ?? []
  while (applied < log.length && log[applied].ts <= ts) applyMessage(office, log[applied++])
  replay.at = ts
  setNow(ts)
  keepSelection()
}

export function openReplay() {
  ask('history')
}

/** Shows the office as it was at a time. */
export function seek(ts: number) {
  if (!recorded) return
  applied = 0
  show(recorded.base)
  advance(ts)
}

export function pause() {
  clearInterval(playTimer)
  replay.playing = false
}

export function play() {
  if (replay.at >= replay.to) seek(replay.from)
  replay.playing = true
  playTimer = setInterval(() => {
    advance(Math.min(replay.to, replay.at + PLAY_STEP_MS * replay.speed))
    if (replay.at >= replay.to) pause()
  }, PLAY_STEP_MS)
}

export function closeReplay() {
  pause()
  recorded = undefined
  replay.on = false
  setNow(null)
  ask('snapshot')
}

function connect() {
  socket = new WebSocket(`ws://127.0.0.1:${SERVER_PORT}/ws`)
  socket.onopen = () => (connected.value = true)
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data) as ServerMessage
    if (data.type === 'history') {
      recorded = data
      const end = Date.now()
      Object.assign(replay, { on: true, from: data.log[0]?.ts ?? end, to: end })
      seek(end)
      return
    }
    if (data.type === 'event') listeners.forEach((listener) => listener(data.event))
    if (replay.on) return // the office shows the past
    if (data.type === 'snapshot') show(data.state)
    else applyMessage(office, data)
    keepSelection()
  }
  socket.onclose = () => {
    connected.value = false
    setTimeout(connect, 1000)
  }
}

connect()
