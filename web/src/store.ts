import { reactive, ref } from 'vue'
import { SERVER_PORT, type OfficeEvent, type ServerMessage } from '../../shared/events.ts'
import { applyEvent, applyUsage, type OfficeState } from '../../shared/state.ts'

export const office = reactive<OfficeState>({})
export const connected = ref(false)
/** The session shown in the room. It stays until the user picks another or the session ends. */
export const selectedId = ref<string | null>(null)
/** The character whose details are shown: an agent id or BOSS, within the selected session. */
export const selectedAgent = ref<string | null>(null)

function keepSelection() {
  if (selectedId.value && office[selectedId.value]) return
  const lastTs = (id: string) => Math.max(...Object.values(office[id].agents).map((a) => a.ts))
  selectedId.value = Object.keys(office).sort((a, b) => lastTs(b) - lastTs(a))[0] ?? null
}

type Listener = (event: OfficeEvent) => void
const listeners = new Set<Listener>()

/** The scene subscribes here to animate from single events. Returns an unsubscribe function. */
export function onOfficeEvent(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function connect() {
  const socket = new WebSocket(`ws://127.0.0.1:${SERVER_PORT}/ws`)
  socket.onopen = () => (connected.value = true)
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data) as ServerMessage
    if (data.type === 'snapshot') {
      for (const key of Object.keys(office)) delete office[key]
      Object.assign(office, data.state)
    } else if (data.type === 'usage') {
      applyUsage(office, data.sessionId, data.key, data.usage)
    } else {
      applyEvent(office, data.event)
      listeners.forEach((listener) => listener(data.event))
    }
    keepSelection()
  }
  socket.onclose = () => {
    connected.value = false
    setTimeout(connect, 1000)
  }
}

connect()
