import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEvent, type OfficeState } from '../shared/state.ts'
import { createNormalizer, projectOf, roleFor } from './normalize.ts'

const S = { session_id: 's1' }
const spawnCall = (id: string, description: string, type = 'general-purpose', model = 'opus') => ({
  ...S,
  hook_event_name: 'PreToolUse',
  tool_name: 'Agent',
  tool_use_id: id,
  tool_input: { description, subagent_type: type, model, prompt: 'secret prompt' },
})
const start = (agentId: string, type = 'general-purpose') => ({
  ...S,
  hook_event_name: 'SubagentStart',
  agent_id: agentId,
  agent_type: type,
})

test('roleFor maps descriptions to the role table', () => {
  assert.equal(roleFor('Fit review of final diff', 'general-purpose'), 'Fit reviewer')
  assert.equal(roleFor('Review the diff', 'general-purpose'), 'Reviewer')
  assert.equal(roleFor('Verify checklist in browser', 'general-purpose'), 'Browser verifier')
  assert.equal(roleFor('Run the test suite', 'general-purpose'), 'Test runner')
  assert.equal(roleFor('Implement invoice export', 'general-purpose'), 'Implementer')
  assert.equal(roleFor('Find review code', 'Explore'), 'Explorer')
  assert.equal(roleFor('Check the export diff', 'fit-reviewer'), 'Fit reviewer')
  assert.equal(roleFor('Something else', 'claude-code-guide'), 'claude-code-guide')
})

test('spawn call is paired with SubagentStart and tool calls are attributed', () => {
  const n = createNormalizer()
  const [call] = n(spawnCall('t1', 'Implement invoice export'))
  assert.equal(call.kind, 'tool_start')
  assert.equal(call.agentId, null)
  assert.equal(call.summary, 'Implement invoice export')

  const [spawn] = n(start('a1'))
  assert.equal(spawn.kind, 'agent_spawn')
  assert.equal(spawn.role, 'Implementer')
  assert.equal(spawn.model, 'opus')
  assert.equal(spawn.parentAgentId, null)

  const [tool] = n({
    ...S,
    hook_event_name: 'PreToolUse',
    agent_id: 'a1',
    agent_type: 'general-purpose',
    tool_name: 'Edit',
    tool_use_id: 't2',
    tool_input: { file_path: '/repo/src/export.ts', old_string: 'x', new_string: 'y' },
  })
  assert.equal(tool.agentId, 'a1')
  assert.equal(tool.role, 'Implementer')
  assert.equal(tool.summary, 'export.ts')

  const [done] = n({ ...S, hook_event_name: 'SubagentStop', agent_id: 'a1', last_assistant_message: 'All done' })
  assert.equal(done.kind, 'agent_done')
  assert.equal(done.role, 'Implementer')
})

test('wrong first-in-first-out pairing is corrected by the spawn result', () => {
  const n = createNormalizer()
  n(spawnCall('t1', 'Review the diff'))
  n(spawnCall('t2', 'Verify checklist in browser', 'general-purpose', 'sonnet'))
  // Starts arrive in the opposite order.
  assert.equal(n(start('aBrowser'))[0].role, 'Reviewer')
  assert.equal(n(start('aReview'))[0].role, 'Browser verifier')

  const fixed = n({
    ...S,
    hook_event_name: 'PostToolUse',
    tool_name: 'Agent',
    tool_use_id: 't2',
    tool_response: { status: 'async_launched', agentId: 'aBrowser' },
  })
  assert.deepEqual(fixed.map((e) => e.kind), ['tool_end', 'agent_spawn'])
  assert.equal(fixed[1].agentId, 'aBrowser')
  assert.equal(fixed[1].role, 'Browser verifier')
  assert.equal(fixed[1].model, 'sonnet')
})

test('stop of an unknown agent is ignored', () => {
  const n = createNormalizer()
  assert.deepEqual(n({ ...S, hook_event_name: 'SubagentStop', agent_id: 'ghost', agent_type: '' }), [])
})

test('waiting cues and long summaries', () => {
  const n = createNormalizer()
  assert.equal(n({ ...S, hook_event_name: 'PermissionRequest', tool_name: 'Bash' })[0].kind, 'waiting_for_user')
  assert.equal(
    n({ ...S, hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: {} })[0].kind,
    'waiting_for_user',
  )
  assert.deepEqual(n({ ...S, hook_event_name: 'Notification', notification_type: 'auth_success' }), [])
  const [bash] = n({
    ...S,
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'x'.repeat(500) },
  })
  assert.equal(bash.summary.length, 80)
})

test('a late tool event after the stop does not bring the agent back', () => {
  const n = createNormalizer()
  n(spawnCall('t1', 'Run the test suite', 'test-runner', 'sonnet'))
  n(start('a1', 'test-runner'))
  n({ ...S, hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'test-runner' })
  const late = { ...S, hook_event_name: 'PostToolUse', agent_id: 'a1', agent_type: 'test-runner', tool_name: 'Bash', tool_use_id: 't9' }
  assert.deepEqual(n(late), [])
  // A resume starts it again.
  assert.equal(n(start('a1', 'test-runner'))[0].kind, 'agent_spawn')
})

test('a foreground agent is done when its spawn call returns completed', () => {
  const n = createNormalizer()
  n(spawnCall('t1', 'Check model packs', 'web-fetch', 'sonnet'))
  n({ ...S, hook_event_name: 'PreToolUse', agent_id: 'w1', agent_type: 'web-fetch', tool_name: 'WebFetch', tool_input: {} })
  const out = n({
    ...S,
    hook_event_name: 'PostToolUse',
    tool_name: 'Agent',
    tool_use_id: 't1',
    tool_response: { status: 'completed', agentId: 'w1' },
  })
  assert.deepEqual(out.map((e) => e.kind), ['tool_end', 'agent_spawn', 'agent_done'])
})

test('a failed tool call is counted and marked, a stopped one is not', () => {
  const n = createNormalizer()
  const state: OfficeState = {}
  const feed = (raw: object) => n({ ...S, ...raw }).forEach((e) => applyEvent(state, e))
  const call = (id: string, tool_name: string, tool_input: object) => ({ tool_name, tool_use_id: id, tool_input })

  feed({ hook_event_name: 'PreToolUse', ...call('t1', 'Read', { file_path: '/repo/src/a.ts' }) })
  feed({ hook_event_name: 'PostToolUse', ...call('t1', 'Read', {}) })
  feed({ hook_event_name: 'PreToolUse', ...call('t2', 'Edit', { file_path: '/repo/src/a.ts' }) })
  feed({ hook_event_name: 'PostToolUseFailure', ...call('t2', 'Edit', {}), error: 'String to replace not found' })
  feed({ hook_event_name: 'PreToolUse', ...call('t3', 'Bash', { command: 'sleep 99' }) })
  feed({ hook_event_name: 'PostToolUseFailure', ...call('t3', 'Bash', {}), error: 'Interrupted', is_interrupt: true })

  const boss = state.s1.agents.boss
  assert.equal(boss.errors, 1)
  assert.equal(state.s1.errors, 1)
  assert.deepEqual(boss.history.map((c) => c.error), [undefined, 'String to replace not found', undefined])
  assert.deepEqual(boss.files, [{ name: 'a.ts', edited: true }])
  assert.equal(boss.tool, null)
})

test('a worktree session belongs to its project', () => {
  assert.equal(projectOf('/Users/demo/Projects/shop'), 'shop')
  assert.equal(projectOf('/Users/demo/Projects/shop/.claude/worktrees/brave-hopper-1a2b3c'), 'shop')
})
