import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { SERVER_PORT, type Logged, type ServerMessage } from '../shared/events.ts'
import { BOSS, applyMessage, type OfficeState } from '../shared/state.ts'
import { createHistory } from './history.ts'
import { createNormalizer } from './normalize.ts'
import { createUsageReader } from './usage.ts'

const HOST = '127.0.0.1'
const MAX_BODY = 10 * 1024 * 1024 // tool responses can be large; we keep only a summary

const normalize = createNormalizer()
const state: OfficeState = {}
/** The timeline can go back this far. Older events are kept only as their result. */
const HISTORY_MS = 60 * 60 * 1000
const history = createHistory(HISTORY_MS)

/** Applies a change, keeps it for the timeline and sends it to the pages. */
function publish(message: Logged) {
  applyMessage(state, message)
  history.add(message)
  broadcast(message)
}

const trackUsage = createUsageReader(
  (sessionId, agentId, usage) => publish({ type: 'usage', sessionId, key: agentId ?? BOSS, usage, ts: Date.now() }),
  (sessionId, title) => publish({ type: 'title', sessionId, title, ts: Date.now() }),
)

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
    for (const event of normalize(raw as Record<string, unknown>)) publish({ type: 'event', event, ts: event.ts })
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
  const send = (message: ServerMessage) => socket.send(JSON.stringify(message))
  send({ type: 'snapshot', state })
  // The page asks for the history when the user opens the timeline, and for a snapshot when they close it.
  socket.on('message', (data) => {
    const request = data.toString()
    if (request === 'history') send({ type: 'history', ...history.get(Date.now()) })
    else if (request === 'snapshot') send({ type: 'snapshot', state })
  })
})

server.listen(SERVER_PORT, HOST, () => {
  console.log(`claude-office server on http://${HOST}:${SERVER_PORT}`)
})
