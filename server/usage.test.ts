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
