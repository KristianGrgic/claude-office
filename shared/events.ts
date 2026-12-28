export const SERVER_PORT = 4599

export type EventKind =
  | 'session_start'
  | 'user_prompt'
  | 'agent_spawn'
  | 'tool_start'
  | 'tool_end'
  | 'tool_fail'
  | 'agent_done'
  | 'waiting_for_user'
  | 'turn_end'
  | 'session_end'

export interface OfficeEvent {
  sessionId: string
  /** Folder name of the session's working directory */
  project: string | null
  /** null = the orchestrator (the boss) */
  agentId: string | null
  /** null = spawned by the orchestrator */
  parentAgentId: string | null
  agentType: string | null
  /** Role from the CLAUDE.md role table, derived from the spawn description */
  role: string | null
  model: string | null
  kind: EventKind
  tool: string | null
  toolUseId: string | null
  /** The file a tool call works on: the file name only. */
  file: string | null
  /** For tool_fail: the start of the error text. */
  summary: string
  ts: number
}

export type ServerMessage =
  | { type: 'snapshot'; state: import('./state.ts').OfficeState }
  | Logged
  | { type: 'history'; base: import('./state.ts').OfficeState; log: Logged[] }

/** A message that changes the state. The server keeps these for the timeline. ts = when it happened. */
export type Logged =
  | { type: 'event'; event: OfficeEvent; ts: number }
  | { type: 'usage'; sessionId: string; key: string; usage: import('./state.ts').Usage; ts: number }
  | { type: 'title'; sessionId: string; title: string; ts: number }

/** What the page asks the server for over the socket. */
export type ClientRequest = 'history' | 'snapshot'
