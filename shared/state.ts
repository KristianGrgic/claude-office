import type { Logged, OfficeEvent } from './events.ts'

export const BOSS = 'boss'

export interface ToolCall {
  tool: string
  toolUseId: string | null
  summary: string
  ts: number
  /** The start of the error text, when the call failed. */
  error?: string
}

/** A file an agent has worked on. edited = changed, not only read. */
export interface TouchedFile {
  name: string
  edited: boolean
}

export interface AgentState {
  agentId: string | null
  parentAgentId: string | null
  agentType: string | null
  role: string | null
  model: string | null
  status: 'idle' | 'working' | 'waiting'
  tool: string | null
  summary: string
  ts: number
  /** What the agent was asked to do: the spawn description, or the last prompt for the boss. */
  task: string
  /** When the current piece of work started. */
  startedAt: number
  /** The last tool calls, oldest first. */
  history: ToolCall[]
  /** The last files the agent worked on, oldest first. */
  files: TouchedFile[]
  /** How many tool calls failed. */
  errors: number
}

export const HISTORY_MAX = 25
export const FILES_MAX = 20
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

/** Token counts. input = new input tokens plus tokens written to the cache, without tokens read from the cache. */
export interface Usage {
  input: number
  output: number
}

export interface SessionState {
  sessionId: string
  /** The folder the session works in. For a git worktree: the folder of the project it belongs to. */
  project: string | null
  /** The session's title from its transcript. Null until the server has read one. */
  title: string | null
  /** Keyed by agentId, the orchestrator under BOSS */
  agents: Record<string, AgentState>
  /** How many tool calls failed in the session, including those of agents that have left. */
  errors: number
  /** Token counts per agent key. An entry stays when its agent leaves, so the session total stays complete. */
  usage: Record<string, Usage>
  /** The role of each worker that has left, by agent key. It gives the worker's usage entry a name. */
  left: Record<string, string>
}

export type OfficeState = Record<string, SessionState>

export function newAgent(agentId: string | null, ts: number): AgentState {
  return {
    agentId,
    parentAgentId: null,
    agentType: null,
    role: null,
    model: null,
    status: 'idle',
    tool: null,
    summary: '',
    ts,
    task: '',
    startedAt: ts,
    history: [],
    files: [],
    errors: 0,
  }
}

/** Applies a state-changing message. Mutates state in place. */
export function applyMessage(state: OfficeState, message: Logged): void {
  if (message.type === 'event') applyEvent(state, message.event)
  else if (message.type === 'usage') applyUsage(state, message.sessionId, message.key, message.usage)
  else if (state[message.sessionId]) state[message.sessionId].title = message.title
}

/** Stores the token counts of an agent. Mutates state in place, like applyEvent. */
export function applyUsage(state: OfficeState, sessionId: string, key: string, usage: Usage): void {
  const session = state[sessionId]
  if (session) session.usage[key] = usage
}

/** The name to show for an agent: boss, or else its role. */
export const agentName = (key: string, agent: AgentState) =>
  key === BOSS ? 'Boss' : (agent.role ?? agent.agentType ?? 'Agent')

/** The name to show for a session: its title, or else its project folder. */
export const sessionName = (session: SessionState) => session.title ?? session.project ?? 'session'

/** Mutates state in place. Used by the server (snapshot) and the browser (live). */
export function applyEvent(state: OfficeState, e: OfficeEvent): void {
  if (e.kind === 'session_end') {
    delete state[e.sessionId]
    return
  }
  const session = (state[e.sessionId] ??= { sessionId: e.sessionId, project: null, title: null, agents: {}, errors: 0, usage: {}, left: {} })
  session.project = e.project ?? session.project
  session.agents[BOSS] ??= newAgent(null, e.ts)

  const key = e.agentId ?? BOSS
  if (e.kind === 'agent_done') {
    if (session.agents[key]) session.left[key] = agentName(key, session.agents[key])
    delete session.agents[key]
    return
  }
  const agent = (session.agents[key] ??= newAgent(e.agentId, e.ts))
  agent.parentAgentId = e.parentAgentId ?? agent.parentAgentId
  agent.agentType = e.agentType ?? agent.agentType
  agent.role = e.role ?? agent.role
  agent.model = e.model ?? agent.model
  agent.ts = e.ts

  switch (e.kind) {
    case 'session_start':
    case 'turn_end':
      agent.status = 'idle'
      agent.tool = null
      agent.summary = ''
      break
    case 'user_prompt':
      agent.status = 'working'
      agent.summary = e.summary
      agent.task = e.summary
      agent.startedAt = e.ts
      break
    case 'agent_spawn':
      agent.status = 'working'
      agent.summary = e.summary
      agent.task = e.summary || agent.task
      break
    case 'tool_start':
      agent.status = 'working'
      agent.tool = e.tool
      agent.summary = e.summary
      agent.history.push({ tool: e.tool ?? '', toolUseId: e.toolUseId, summary: e.summary, ts: e.ts })
      if (agent.history.length > HISTORY_MAX) agent.history.shift()
      if (e.file) {
        const edited = EDIT_TOOLS.has(e.tool ?? '') || agent.files.some((f) => f.name === e.file && f.edited)
        agent.files = [...agent.files.filter((f) => f.name !== e.file), { name: e.file, edited }].slice(-FILES_MAX)
      }
      break
    case 'tool_fail': {
      agent.errors++
      session.errors++
      const call = [...agent.history].reverse().find((c) => c.toolUseId === e.toolUseId)
      if (call) call.error = e.summary || 'Failed'
    }
    // falls through
    case 'tool_end':
      agent.status = 'working'
      agent.tool = null
      agent.summary = ''
      break
    case 'waiting_for_user':
      agent.status = 'waiting'
      agent.summary = e.summary
      break
  }
}
