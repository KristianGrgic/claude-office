#!/usr/bin/env node
// Claude Code hook: forwards the hook JSON from stdin to the local Claude Office server.
// It must never disturb Claude Code: no output, short timeout, always exit 0.
// Keep the port in sync with SERVER_PORT in shared/events.ts.
const URL = 'http://127.0.0.1:4599/events'

try {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const payload = JSON.parse(input)
  // Tool output can be large and the office does not need it. Keep only the spawn link.
  if (payload.tool_response && typeof payload.tool_response === 'object') {
    const { agentId, status } = payload.tool_response
    payload.tool_response = { agentId, status }
  } else {
    delete payload.tool_response
  }
  if (typeof payload.error === 'string') payload.error = payload.error.slice(0, 200)
  await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(1000),
  })
} catch {
  // Server down or bad input: stay silent.
}
process.exit(0)
