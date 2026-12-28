import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addLines, newTally } from './usage.ts'

const line = (id: string, usage: object) => JSON.stringify({ type: 'assistant', message: { id, usage } }) + '\n'

test('token counts: the last copy of an answer counts, cache reads and half lines do not', () => {
  const tally = newTally()
  const text =
    line('m1', { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 9000, output_tokens: 10 }) +
    line('m1', { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 9000, output_tokens: 40 }) +
    JSON.stringify({ type: 'user', message: { content: 'the word "usage" in a prompt' } }) + '\n' +
    line('m2', { input_tokens: 5, output_tokens: 7 })
  const half = '{"type":"assistant","message":{"id":"m3","usage":{"output_tok'

  assert.equal(addLines(tally, text + half), text.length)
  assert.deepEqual(tally.total, { input: 107, output: 47 })
})

test('session title: a title set by hand wins over a generated one, the newest of a kind counts', () => {
  const tally = newTally()
  const entry = (fields: object) => JSON.stringify(fields) + '\n'
  addLines(tally, entry({ type: 'ai-title', aiTitle: 'Debug the export' }))
  assert.equal(tally.title, 'Debug the export')
  addLines(tally, entry({ type: 'custom-title', customTitle: 'Invoice export' }) + entry({ type: 'ai-title', aiTitle: 'Later guess' }))
  assert.equal(tally.title, 'Invoice export')
  addLines(tally, entry({ type: 'ai-title', aiTitle: 'Another guess' }))
  assert.equal(tally.title, 'Invoice export')
})
