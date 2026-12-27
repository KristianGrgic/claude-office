import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Logged } from '../shared/events.ts'
import { applyMessage, type OfficeState } from '../shared/state.ts'
import { createHistory } from './history.ts'
import { createNormalizer } from './normalize.ts'

test('history keeps the last window, and base plus log gives the full state', () => {
  const normalize = createNormalizer()
  const history = createHistory(1000)
  const full: OfficeState = {}
  const feed = (ts: number, raw: object) => {
    for (const event of normalize({ session_id: 's1', cwd: '/x/shop', ...raw }, ts)) {
      const message: Logged = { type: 'event', event, ts }
      applyMessage(full, message)
      history.add(message)
    }
  }
  feed(100, { hook_event_name: 'UserPromptSubmit', prompt: 'Add export' })
  feed(200, { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_use_id: 't1', tool_input: { file_path: '/x/a.ts' } })
  history.add({ type: 'usage', sessionId: 's1', key: 'boss', usage: { input: 5, output: 7 }, ts: 300 })
  applyMessage(full, { type: 'usage', sessionId: 's1', key: 'boss', usage: { input: 5, output: 7 }, ts: 300 })
  feed(1500, { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_use_id: 't1', tool_input: {} })

  const { base, log } = history.get(1500)
  assert.deepEqual(log.map((m) => m.ts), [1500]) // the first three are older than the window
  assert.equal(base.s1.agents.boss.tool, 'Read')
  const rebuilt: OfficeState = structuredClone(base)
  log.forEach((message) => applyMessage(rebuilt, message))
  assert.deepEqual(rebuilt, full)
})
