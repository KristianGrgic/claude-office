import type { Usage } from '../../shared/state.ts'

/** 950, 12.3k, 1.2M */
export function formatTokens(count: number): string {
  if (count < 1000) return String(count)
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 100_000 ? 1 : 0)}k`
  return `${(count / 1_000_000).toFixed(1)}M`
}

export const totalTokens = (usage: Usage | undefined) => (usage ? usage.input + usage.output : 0)

/** The model family in a model name: claude-opus-5-6 and opus are both opus. Used as a CSS class. */
export function modelFamily(model: string): string {
  return ['fable', 'opus', 'sonnet', 'haiku'].find((family) => model.toLowerCase().includes(family)) ?? 'other'
}
