// Posts a fake orchestrator run to the server, in the raw Claude Code hook format.
// Usage: npm run replay -- [--speed 2]
import { SERVER_PORT } from '../shared/events.ts'

const speedArg = process.argv.indexOf('--speed')
const speed = speedArg > 0 ? Number(process.argv[speedArg + 1]) || 1 : 1
const session_id = `replay-${Date.now()}`
const cwd = '/Users/demo/Projects/shop'

type Step = [waitMs: number, payload: Record<string, unknown>]

let toolCount = 0
/** A tool call: PreToolUse, then PostToolUse after `ms`. */
function tool(ms: number, tool_name: string, tool_input: object, agent?: [id: string, type: string]): Step[] {
  const base = {
    tool_name,
    tool_input,
    tool_use_id: `toolu_${++toolCount}`,
    ...(agent ? { agent_id: agent[0], agent_type: agent[1] } : {}),
  }
  return [
    [300, { hook_event_name: 'PreToolUse', ...base }],
    [ms, { hook_event_name: 'PostToolUse', ...base, tool_response: {} }],
  ]
}

/** A background sub-agent spawn: the Agent call, SubagentStart, then the launch result. */
function spawn(agentId: string, subagent_type: string, description: string, model: string): Step[] {
  const base = {
    tool_name: 'Agent',
    tool_use_id: `toolu_${++toolCount}`,
    tool_input: { description, subagent_type, model, prompt: '(prompt text)' },
  }
  return [
    [400, { hook_event_name: 'PreToolUse', ...base }],
    [200, { hook_event_name: 'SubagentStart', agent_id: agentId, agent_type: subagent_type }],
    [100, { hook_event_name: 'PostToolUse', ...base, tool_response: { status: 'async_launched', agentId } }],
  ]
}

const stop = (agentId: string, agent_type: string, last_assistant_message: string): Step => [
  600,
  { hook_event_name: 'SubagentStop', agent_id: agentId, agent_type, last_assistant_message },
]

const explorer: [string, string] = ['a-explore', 'Explore']
const implementer: [string, string] = ['a-impl', 'general-purpose']
const reviewer: [string, string] = ['a-review', 'general-purpose']
const browser: [string, string] = ['a-browser', 'general-purpose']

const steps: Step[] = [
  [0, { hook_event_name: 'SessionStart', source: 'startup' }],
  [1000, { hook_event_name: 'UserPromptSubmit', prompt: 'Add CSV export to the invoices page' }],
  ...tool(900, 'Read', { file_path: `${cwd}/CLAUDE.md` }),
  ...tool(700, 'Grep', { pattern: 'InvoiceController' }),

  ...spawn(explorer[0], 'Explore', 'Find invoice list code', 'sonnet'),
  ...tool(1200, 'Grep', { pattern: 'invoices' }, explorer),
  ...tool(1000, 'Read', { file_path: `${cwd}/src/invoices/list.ts` }, explorer),
  stop(explorer[0], 'Explore', 'The list lives in src/invoices/list.ts'),
  [800, { hook_event_name: 'Stop' }],

  [1500, { hook_event_name: 'UserPromptSubmit', prompt: '(explorer reported back)' }],
  ...spawn(implementer[0], 'general-purpose', 'Implement CSV export', 'opus'),
  ...tool(1200, 'Read', { file_path: `${cwd}/src/invoices/list.ts` }, implementer),
  ...tool(1500, 'Edit', { file_path: `${cwd}/src/invoices/export.ts` }, implementer),
  ...tool(1500, 'Write', { file_path: `${cwd}/src/invoices/export.test.ts` }, implementer),
  [300, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_id: implementer[0], agent_type: implementer[1] }],
  [3000, { hook_event_name: 'Noop' }],
  ...tool(2500, 'Bash', { command: 'npm test', description: 'Run the test suite' }, implementer),
  stop(implementer[0], 'general-purpose', 'Export added, 6 tests pass'),
  [800, { hook_event_name: 'Stop' }],

  [1500, { hook_event_name: 'UserPromptSubmit', prompt: '(implementer reported back)' }],
  // Reviewer and browser verifier run in parallel.
  ...spawn(reviewer[0], 'general-purpose', 'Review the export diff', 'opus'),
  ...spawn(browser[0], 'general-purpose', 'Verify export in browser', 'sonnet'),
  ...tool(1000, 'Bash', { command: 'git diff', description: 'Show the diff' }, reviewer),
  ...tool(1200, 'mcp__Claude_Browser__navigate', { url: 'http://localhost:3000/invoices' }, browser),
  ...tool(1200, 'Read', { file_path: `${cwd}/src/invoices/export.ts` }, reviewer),
  ...tool(1200, 'mcp__Claude_Browser__computer', { action: 'screenshot' }, browser),
  stop(reviewer[0], 'general-purpose', 'One finding: empty list not handled'),
  stop(browser[0], 'general-purpose', 'All 4 criteria pass'),

  ...tool(800, 'AskUserQuestion', { questions: [] }),
  [1200, { hook_event_name: 'Stop' }],
  [4000, { hook_event_name: 'SessionEnd', reason: 'other' }],
]

const url = `http://127.0.0.1:${SERVER_PORT}/events`
for (const [waitMs, payload] of steps) {
  await new Promise((resolve) => setTimeout(resolve, waitMs / speed))
  const body: Record<string, unknown> = { session_id, cwd, ...payload }
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    console.error(`Server not reachable at ${url}. Start it with: npm run dev`)
    process.exit(1)
  }
  console.log(String(body.hook_event_name).padEnd(18), body.tool_name ?? body.agent_id ?? '')
}
