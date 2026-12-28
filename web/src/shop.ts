import { reactive, ref } from 'vue'
import type { SessionState } from '../../shared/state.ts'
import { totalTokens } from './format.ts'

/** What a session can buy for its room. The tokens the session has used are its money. */
export const ITEMS = [
  { id: 'plants', name: 'Plants', about: 'Two more plants', price: 100_000 },
  { id: 'rug', name: 'Rug', about: 'A rug under the meeting table', price: 200_000 },
  { id: 'lamp', name: 'Floor lamp', about: 'A lamp for the boss office. It glows at night.', price: 300_000 },
  { id: 'painting', name: 'Painting', about: 'A painting on the back wall', price: 400_000 },
  { id: 'statue', name: 'Gold statue', about: 'A turning statue next to the door', price: 1_500_000 },
] as const
export type ItemId = (typeof ITEMS)[number]['id']

// The choices live in this browser, per session. The server knows nothing about them.
const STORE_KEY = 'claude-office-shop'
/** The items each session has bought, by session id. */
export const bought = reactive<Record<string, ItemId[]>>(JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}'))
export const shopOpen = ref(false)

/** All tokens a session has used: the boss and every worker, also those that left. */
export const earned = (session: SessionState | undefined) =>
  Object.values(session?.usage ?? {}).reduce((sum, usage) => sum + totalTokens(usage), 0)

export const spent = (items: readonly ItemId[] = []) =>
  ITEMS.filter((item) => items.includes(item.id)).reduce((sum, item) => sum + item.price, 0)

/** Buys an item, or gives it back for its full price. */
export function toggleItem(sessionId: string, id: ItemId) {
  const items = bought[sessionId] ?? []
  bought[sessionId] = items.includes(id) ? items.filter((item) => item !== id) : [...items, id]
  localStorage.setItem(STORE_KEY, JSON.stringify(bought))
}
