import { reactive, ref, watch } from 'vue'
import type { SessionState } from '../../shared/state.ts'
import { totalTokens } from './format.ts'
import { office } from './store.ts'

export const GROUPS = ['Items', 'Style', 'Workers', 'Boss office', 'Behaviour', 'Building'] as const
export type Group = (typeof GROUPS)[number]

interface Item {
  id: string
  group: Group
  name: string
  about: string
  price: number
  /** Items with the same slot replace each other: one floor, one wall colour. */
  slot?: string
}

/**
 * What a session can buy. The tokens the session has used are its money.
 * The Building group is for the shared lounge. All sessions pay for it together.
 */
export const ITEMS = [
  { id: 'clock', group: 'Items', name: 'Wall clock', about: 'Shows the real time', price: 100_000 },
  { id: 'plants', group: 'Items', name: 'Plants', about: 'Two more plants', price: 100_000 },
  { id: 'rug', group: 'Items', name: 'Rug', about: 'A rug under the meeting table', price: 200_000 },
  { id: 'window', group: 'Items', name: 'Window', about: 'A window in the left wall. It shows day and night.', price: 250_000 },
  { id: 'lamp', group: 'Items', name: 'Floor lamp', about: 'A lamp for the boss office. It glows at night.', price: 300_000 },
  { id: 'coffee', group: 'Items', name: 'Coffee machine', about: 'The worker at the first desk takes its break here', price: 300_000 },
  { id: 'painting', group: 'Items', name: 'Painting', about: 'A painting on the back wall', price: 400_000 },
  { id: 'aquarium', group: 'Items', name: 'Aquarium', about: 'Three fish swim in it', price: 400_000 },
  { id: 'arcade', group: 'Items', name: 'Arcade machine', about: 'The worker at the second desk plays on it in its break', price: 500_000 },
  { id: 'neon', group: 'Items', name: 'Neon sign', about: 'The session title in glowing letters above the back wall', price: 500_000 },
  { id: 'pet', group: 'Items', name: 'Office cat', about: 'It walks around and takes naps', price: 600_000 },
  { id: 'statue', group: 'Items', name: 'Gold statue', about: 'A turning statue next to the door', price: 1_500_000 },

  { id: 'floor-carpet', group: 'Style', name: 'Carpet floor', about: 'Blue carpet', price: 200_000, slot: 'floor' },
  { id: 'floor-wood', group: 'Style', name: 'Wood floor', about: 'Warm planks', price: 300_000, slot: 'floor' },
  { id: 'floor-marble', group: 'Style', name: 'Marble floor', about: 'Light tiles', price: 800_000, slot: 'floor' },
  { id: 'walls-blue', group: 'Style', name: 'Blue walls', about: 'A calm blue', price: 150_000, slot: 'walls' },
  { id: 'walls-green', group: 'Style', name: 'Green walls', about: 'A soft green', price: 150_000, slot: 'walls' },
  { id: 'walls-brick', group: 'Style', name: 'Brick walls', about: 'A warm red', price: 300_000, slot: 'walls' },
  { id: 'desks-dark', group: 'Style', name: 'Dark desks', about: 'Dark wood for the worker desks', price: 250_000, slot: 'desks' },
  { id: 'desks-white', group: 'Style', name: 'White desks', about: 'White worker desks', price: 250_000, slot: 'desks' },

  { id: 'hats', group: 'Workers', name: 'Role caps', about: 'Every worker wears a cap in the colour of its role', price: 300_000 },
  { id: 'crown', group: 'Workers', name: 'Crown', about: 'Workers with the role of the Employee of the session wear a crown', price: 400_000 },

  { id: 'nameplate', group: 'Boss office', name: 'Nameplate', about: 'A gold plate on the boss desk', price: 100_000 },
  { id: 'boss-chair', group: 'Boss office', name: 'Leather chair', about: 'A larger chair in dark leather', price: 300_000 },
  { id: 'boss-desk', group: 'Boss office', name: 'Executive desk', about: 'The boss desk in dark mahogany', price: 400_000 },
  { id: 'boss-window', group: 'Boss office', name: 'View window', about: 'A wide window behind the boss', price: 500_000 },

  { id: 'gong', group: 'Behaviour', name: 'Gong', about: 'It sounds each time a worker finishes its task', price: 200_000 },
  { id: 'party', group: 'Behaviour', name: 'Confetti', about: 'Confetti falls when the boss finishes a turn without a failed call', price: 300_000 },
  { id: 'robot', group: 'Behaviour', name: 'Cleaning robot', about: 'It cleans the floor in the evening and at night', price: 500_000 },

  { id: 'bar', group: 'Building', name: 'Juice bar', about: 'A bar with stools next to the lounge', price: 2_000_000 },
  { id: 'pool', group: 'Building', name: 'Pool table', about: 'A pool table between the first two rooms', price: 3_000_000 },
  { id: 'large-rooms', group: 'Building', name: 'Larger rooms', about: 'Every room gets more floor and a third row of desks, for 16 workers. The page loads again.', price: 4_000_000 },
  { id: 'garden', group: 'Building', name: 'Indoor garden', about: 'Trees and a bench between the first two rooms', price: 5_000_000 },
] as const satisfies readonly Item[]
export type ItemId = (typeof ITEMS)[number]['id']
const items: readonly Item[] = ITEMS

/** The key under which the items of the building are stored, next to the session ids. */
export const BUILDING = 'building'

// The choices live in this browser. The server knows nothing about them.
const STORE_KEY = 'claude-office-shop'
const LEDGER_KEY = 'claude-office-ledger'
/** The items each session has bought, by session id, and the items of the building. */
export const bought = reactive<Record<string, ItemId[]>>(JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}'))
/** The most tokens each session was seen with. It keeps the tokens of sessions that have ended. */
const ledger = reactive<Record<string, number>>(JSON.parse(localStorage.getItem(LEDGER_KEY) ?? '{}'))
export const shopOpen = ref(false)

/** All tokens a session has used: the boss and every worker, also those that left. */
export const earned = (session: SessionState | undefined) =>
  Object.values(session?.usage ?? {}).reduce((sum, usage) => sum + totalTokens(usage), 0)

/** The tokens of all sessions this browser has seen. This is the money of the building. */
export const earnedByAll = () => Object.values(ledger).reduce((sum, tokens) => sum + tokens, 0)

export const spent = (owned: readonly ItemId[] = []) =>
  items.filter((item) => owned.includes(item.id as ItemId)).reduce((sum, item) => sum + item.price, 0)

/** Buys an item for a session or for the building, or gives it back for its full price. */
export function toggleItem(owner: string, id: ItemId) {
  const owned = bought[owner] ?? []
  const slot = items.find((item) => item.id === id)?.slot
  const sameSlot = (other: ItemId) => !!slot && items.find((item) => item.id === other)?.slot === slot
  bought[owner] = owned.includes(id) ? owned.filter((other) => other !== id) : [...owned.filter((other) => !sameSlot(other)), id]
  localStorage.setItem(STORE_KEY, JSON.stringify(bought))
  // The room size is read when the page loads.
  if (id === 'large-rooms') location.reload()
}

watch(
  office,
  () => {
    let changed = false
    for (const session of Object.values(office)) {
      const tokens = earned(session)
      if (tokens > (ledger[session.sessionId] ?? 0)) {
        ledger[session.sessionId] = tokens
        changed = true
      }
    }
    if (changed) localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger))
  },
  { deep: true, immediate: true },
)
