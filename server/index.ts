import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { SERVER_PORT, type ServerMessage } from '../shared/events.ts'
import { BOSS, applyEvent, applyUsage, type OfficeState } from '../shared/state.ts'
import { createNormalizer } from './normalize.ts'
import { createUsageReader } from './usage.ts'

const HOST = '127.0.0.1'
const MAX_BODY = 10 * 1024 * 1024 // tool responses can be large; we keep only a summary

const normalize = createNormalizer()
const state: OfficeState = {}
const trackUsage = createUsageReader((sessionId, agentId, usage) => {
  const key = agentId ?? BOSS
  applyUsage(state, sessionId, key, usage)
  broadcast({ type: 'usage', sessionId, key, usage })
})

/** Other websites must not read events or post fake ones through the user's browser. */
function isLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return true // not a browser: the hook script or the replay script
  try {
    return ['localhost', '127.0.0.1'].includes(new URL(origin).hostname)
  } catch {
    return false
  }
}

const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(state))
    return
  }
  if (req.method !== 'POST' || req.url !== '/events') {
    res.writeHead(404).end()
    return
  }
  if (!isLocalOrigin(req.headers.origin) || !req.headers['content-type']?.startsWith('application/json')) {
    res.writeHead(403).end()
    return
  }
  const chunks: Buffer[] = []
  let size = 0
  req.on('data', (chunk: Buffer) => {
    size += chunk.length
    if (size > MAX_BODY) req.destroy()
    else chunks.push(chunk)
  })
  req.on('end', () => {
    let raw: unknown
    try {
      raw = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      res.writeHead(400).end()
      return
    }
    res.writeHead(204).end()
    if (!raw || typeof raw !== 'object') return
    for (const event of normalize(raw as Record<string, unknown>)) {
      applyEvent(state, event)
      broadcast({ type: 'event', event })
    }
    trackUsage(raw as Record<string, unknown>)
  })
})

const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ origin }: { origin?: string }) => isLocalOrigin(origin),
})

function broadcast(message: ServerMessage) {
  const data = JSON.stringify(message)
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(data)
  }
}

wss.on('connection', (socket) => {
  socket.send(JSON.stringify({ type: 'snapshot', state } satisfies ServerMessage))
})

server.listen(SERVER_PORT, HOST, () => {
  console.log(`claude-office server on http://${HOST}:${SERVER_PORT}`)
})
