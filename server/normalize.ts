import { basename } from 'node:path'
import type { EventKind, OfficeEvent } from '../shared/events.ts'

type Raw = Record<string, any>

interface Spawn {
  toolUseId: string | null
  subagentType: string
  description: string
  model: string | null
  parentAgentId: string | null
}

interface Known {
  agentType: string | null
  role: string | null
  model: string | null
  parentAgentId: string | null
  toolUseId: string | null
  description: string
}

const SUMMARY_MAX = 80
const SPAWN_TOOLS = new Set(['Agent', 'Task'])
const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])
const WAITING_NOTIFICATIONS = new Set(['permission_prompt', 'idle_prompt', 'elicitation_dialog'])

function clip(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return text.length > SUMMARY_MAX ? text.slice(0, SUMMARY_MAX - 1) + '…' : text
}

/** Maps a spawn to a role from the CLAUDE.md role table. Falls back to the agent type. */
const TYPE_ROLES: Record<string, string> = {
  Explore: 'Explorer',
  Plan: 'Plan agent',
  implementer: 'Implementer',
  reviewer: 'Reviewer',
  'fit-reviewer': 'Fit reviewer',
  'browser-verifier': 'Browser verifier',
  'test-runner': 'Test runner',
}

export function roleFor(description: string, agentType: string | null): string | null {
  if (agentType && TYPE_ROLES[agentType]) return TYPE_ROLES[agentType]
  const d = description.toLowerCase()
  if (/\bfit\b/.test(d)) return 'Fit reviewer'
  if (/review/.test(d)) return 'Reviewer'
  if (/browser|verif|screenshot/.test(d)) return 'Browser verifier'
  if (/\btests?\b|suite/.test(d)) return 'Test runner'
  if (/implement|build|fix|write|add\b/.test(d)) return 'Implementer'
  return agentType
}

/** The project folder of a working directory. A git worktree of the desktop app counts as its project. */
export function projectOf(cwd: string): string {
  return basename(cwd.split('/.claude/worktrees/')[0])
}

function toolSummary(tool: string, input: Raw): string {
  if (input.description) return clip(input.description)
  if (input.file_path) return clip(basename(String(input.file_path)))
  return clip(input.command ?? input.pattern ?? input.query ?? input.url ?? '')
}

/** Turns raw Claude Code hook JSON into office events. Holds the spawn pairing state. */
export function createNormalizer() {
  const pending = new Map<string, Spawn[]>() // sessionId -> spawn calls not yet paired
  const spawns = new Map<string, Spawn>() // toolUseId -> spawn call
  const agents = new Map<string, Known>() // agentId -> what we know
  const finished = new Set<string>() // agents that stopped; their late events are dropped

  const fromSpawn = (spawn: Spawn, agentType: string | null): Known => ({
    agentType,
    role: roleFor(spawn.description, agentType),
    model: spawn.model,
    parentAgentId: spawn.parentAgentId,
    toolUseId: spawn.toolUseId,
    description: spawn.description,
  })

  return function normalize(raw: Raw, ts = Date.now()): OfficeEvent[] {
    const sessionId = raw.session_id
    if (typeof sessionId !== 'string') return []
    const agentId = typeof raw.agent_id === 'string' ? raw.agent_id : null
    const tool = typeof raw.tool_name === 'string' ? raw.tool_name : null
    const toolUseId = typeof raw.tool_use_id === 'string' ? raw.tool_use_id : null
    const input: Raw = raw.tool_input ?? {}

    const make = (kind: EventKind, id: string | null, extra: Partial<OfficeEvent> = {}): OfficeEvent => {
      const known = id ? agents.get(id) : undefined
      return {
        sessionId,
        project: typeof raw.cwd === 'string' ? projectOf(raw.cwd) : null,
        agentId: id,
        parentAgentId: known?.parentAgentId ?? null,
        agentType: known?.agentType ?? null,
        role: known?.role ?? null,
        model: known?.model ?? (typeof raw.model === 'string' ? raw.model : null),
        kind,
        tool: null,
        toolUseId: null,
        file: null,
        summary: '',
        ts,
        ...extra,
      }
    }

    const event = raw.hook_event_name
    // Hooks run in the background, so an agent's last tool event can arrive after its stop.
    if (agentId && finished.has(agentId) && event !== 'SubagentStart') return []
    // The server may start mid-session: register a sub-agent we first see through its tool calls.
    if (agentId && !agents.has(agentId) && event !== 'SubagentStart' && event !== 'SubagentStop') {
      const agentType = raw.agent_type ?? null
      agents.set(agentId, {
        agentType,
        role: roleFor('', agentType),
        model: null,
        parentAgentId: null,
        toolUseId: null,
        description: '',
      })
    }

    switch (event) {
      case 'SessionStart':
        return [make('session_start', null, { summary: clip(raw.source) })]

      case 'SessionEnd':
        pending.delete(sessionId)
        return [make('session_end', null, { summary: clip(raw.reason) })]

      case 'UserPromptSubmit':
        return [make('user_prompt', null, { summary: clip(raw.prompt) })]

      case 'PreToolUse': {
        if (!tool) return []
        if (SPAWN_TOOLS.has(tool)) {
          const spawn: Spawn = {
            toolUseId,
            subagentType: input.subagent_type ?? 'general-purpose',
            description: clip(input.description),
            model: typeof input.model === 'string' ? input.model : null,
            parentAgentId: agentId,
          }
          const queue = pending.get(sessionId) ?? []
          queue.push(spawn)
          pending.set(sessionId, queue)
          if (toolUseId) spawns.set(toolUseId, spawn)
        }
        if (ASK_TOOLS.has(tool)) {
          return [make('waiting_for_user', agentId, { tool, toolUseId, summary: 'Waiting for your answer' })]
        }
        const path = input.file_path ?? input.notebook_path
        const file = typeof path === 'string' ? basename(path) : null
        return [make('tool_start', agentId, { tool, toolUseId, file, summary: toolSummary(tool, input) })]
      }

      case 'PostToolUse':
      case 'PostToolUseFailure': {
        if (!tool) return []
        // A call that the user stopped is not an error.
        const failed = event === 'PostToolUseFailure' && !raw.is_interrupt
        const out = [make(failed ? 'tool_fail' : 'tool_end', agentId, { tool, toolUseId, summary: failed ? clip(raw.error) : '' })]
        const spawn = toolUseId ? spawns.get(toolUseId) : undefined
        if (spawn && toolUseId) {
          spawns.delete(toolUseId)
          // The spawn result names the child. Fix a wrong first-in-first-out pairing.
          const childId = raw.tool_response?.agentId
          const child = typeof childId === 'string' ? agents.get(childId) : undefined
          if (child && child.toolUseId !== toolUseId) {
            Object.assign(child, fromSpawn(spawn, child.agentType))
            out.push(make('agent_spawn', childId, { summary: spawn.description }))
          }
          // A foreground agent returns its result here. Some built-in agents send no stop event.
          if (child && raw.tool_response?.status === 'completed') {
            out.push(make('agent_done', childId))
            agents.delete(childId)
            finished.add(childId)
          }
        }
        return out
      }

      case 'SubagentStart': {
        if (!agentId) return []
        finished.delete(agentId) // resumed
        let known = agents.get(agentId) // already known = resumed, same character
        if (!known) {
          const agentType = raw.agent_type ?? null
          const queue = pending.get(sessionId) ?? []
          const index = queue.findIndex((s) => s.subagentType === agentType)
          const spawn = index >= 0 ? queue.splice(index, 1)[0] : undefined
          known = spawn
            ? fromSpawn(spawn, agentType)
            : fromSpawn({ toolUseId: null, subagentType: '', description: '', model: null, parentAgentId: null }, agentType)
          agents.set(agentId, known)
        }
        return [make('agent_spawn', agentId, { summary: known.description })]
      }

      case 'SubagentStop': {
        // Internal agents (prompt suggestions and similar) stop without ever starting.
        if (!agentId || !agents.has(agentId)) return []
        const done = make('agent_done', agentId, { summary: clip(raw.last_assistant_message) })
        agents.delete(agentId)
        finished.add(agentId)
        return [done]
      }

      case 'PermissionRequest':
        return [make('waiting_for_user', agentId, { tool, summary: clip(`Permission: ${tool ?? '?'}`) })]

      case 'Notification':
        if (!WAITING_NOTIFICATIONS.has(raw.notification_type)) return []
        return [make('waiting_for_user', agentId, { summary: clip(raw.message) })]

      case 'Stop':
        return [make('turn_end', null)]

      default:
        return []
    }
  }
}
