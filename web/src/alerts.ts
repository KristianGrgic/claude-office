import { ref } from 'vue'
import { beep } from './sound.ts'
import { onOfficeEvent } from './store.ts'

const STORAGE_KEY = 'claude-office-alerts'

/** Sound and browser notification when a session starts to wait for the user. */
export const alertsOn = ref(localStorage.getItem(STORAGE_KEY) === 'on')

/** Must run from a click: browsers allow sound and the permission prompt only after a user action. */
export async function toggleAlerts() {
  alertsOn.value = !alertsOn.value
  localStorage.setItem(STORAGE_KEY, alertsOn.value ? 'on' : 'off')
  if (!alertsOn.value) return
  beep()
  if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission()
}

// One alert per waiting period: several hook events can report the same wait.
const waiting = new Set<string>()

onOfficeEvent((event) => {
  const key = `${event.sessionId}:${event.agentId}`
  if (event.kind !== 'waiting_for_user') {
    waiting.delete(key)
    return
  }
  if (waiting.has(key)) return
  waiting.add(key)
  if (!alertsOn.value) return
  beep()
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    new Notification(`${event.project ?? 'Claude'}: ${event.role ?? 'Boss'} is waiting for you`, { body: event.summary })
  }
})
