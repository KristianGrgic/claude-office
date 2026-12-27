import { ref } from 'vue'
import { onOfficeEvent } from './store.ts'

const STORAGE_KEY = 'claude-office-alerts'

/** Sound and browser notification when a session starts to wait for the user. */
export const alertsOn = ref(localStorage.getItem(STORAGE_KEY) === 'on')

let audio: AudioContext | undefined

function beep() {
  audio ??= new AudioContext()
  for (const [index, frequency] of [660, 880].entries()) {
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    const start = audio.currentTime + index * 0.16
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.15, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start(start)
    oscillator.stop(start + 0.15)
  }
}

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
