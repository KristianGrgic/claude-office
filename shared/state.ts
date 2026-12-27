import type { OfficeEvent } from './events.ts'

export const BOSS = 'boss'

export interface ToolCall {
  tool: string
  summary: string
  ts: number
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
}

export const HISTORY_MAX = 10

export interface SessionState {
  sessionId: string
  project: string | null
  /** Keyed by agentId, the orchestrator under BOSS */
  agents: Record<string, AgentState>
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
  }
}

/** Mutates state in place. Used by the server (snapshot) and the browser (live). */
export function applyEvent(state: OfficeState, e: OfficeEvent): void {
  if (e.kind === 'session_end') {
    delete state[e.sessionId]
    return
  }
  const session = (state[e.sessionId] ??= { sessionId: e.sessionId, project: null, agents: {} })
  session.project = e.project ?? session.project
  session.agents[BOSS] ??= newAgent(null, e.ts)

  const key = e.agentId ?? BOSS
  if (e.kind === 'agent_done') {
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
      agent.history.push({ tool: e.tool ?? '', summary: e.summary, ts: e.ts })
      if (agent.history.length > HISTORY_MAX) agent.history.shift()
      break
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
