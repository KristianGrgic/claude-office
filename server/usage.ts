import { open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import type { Usage } from '../shared/state.ts'

type Raw = Record<string, any>

/** The token counts of one transcript file, read piece by piece as the file grows. */
export interface Tally {
  /** How many bytes of the file are already counted. */
  offset: number
  /** The counts per API answer. An answer is written to the file several times, the last one counts. */
  byMessage: Map<string, Usage>
  total: Usage
  /** The session title: the one the user or the app set, or else the generated one. Null = none yet. */
  title: string | null
  /** True when the title was set by hand. A generated title does not replace it. */
  titleSet: boolean
}

export const newTally = (): Tally => ({ offset: 0, byMessage: new Map(), total: { input: 0, output: 0 }, title: null, titleSet: false })
const TITLE_MAX = 60

/**
 * Adds the token counts in a piece of transcript text to a tally. Returns how many characters hold complete lines.
 * input = new input tokens plus tokens written to the cache. Tokens read from the cache are left out:
 * every call reads the whole conversation again, so they would hide the real work.
 */
export function addLines(tally: Tally, text: string): number {
  const end = text.lastIndexOf('\n') + 1
  for (const line of text.slice(0, end).split('\n')) {
    if (line.startsWith('{"type":"custom-title"') || line.startsWith('{"type":"ai-title"')) {
      try {
        const entry = JSON.parse(line)
        // A title that was set by hand wins over a generated one.
        const title = entry.customTitle ?? (tally.titleSet ? null : entry.aiTitle)
        if (typeof title === 'string' && title) tally.title = title.slice(0, TITLE_MAX)
        tally.titleSet ||= typeof entry.customTitle === 'string'
      } catch {
        // not a title line after all
      }
      continue
    }
    if (!line.includes('"usage"')) continue
    let message: Raw | undefined
    try {
      message = JSON.parse(line).message
    } catch {
      continue
    }
    const usage = message?.usage
    if (typeof message?.id !== 'string' || !usage) continue
    const next: Usage = {
      input: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
      output: usage.output_tokens ?? 0,
    }
    const previous = tally.byMessage.get(message.id) ?? { input: 0, output: 0 }
    tally.byMessage.set(message.id, next)
    tally.total = {
      input: tally.total.input + next.input - previous.input,
      output: tally.total.output + next.output - previous.output,
    }
  }
  return end
}

const TRANSCRIPTS = join(homedir(), '.claude', 'projects') + sep
const READ_DELAY_MS = 1500
const CHUNK = 4 * 1024 * 1024

/** Reads the new part of a transcript file into its tally. True when the total changed. */
async function readMore(path: string, tally: Tally): Promise<boolean> {
  const before = tally.total
  const file = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, CHUNK, tally.offset)
      if (!bytesRead) break
      const piece = buffer.subarray(0, bytesRead)
      // Count whole lines only. The rest is read again next time.
      const lineEnd = piece.lastIndexOf(0x0a) + 1
      if (!lineEnd) {
        if (bytesRead < CHUNK) break // the last line is not complete yet
        tally.offset += bytesRead // a line longer than a chunk: skip it
        continue
      }
      addLines(tally, piece.subarray(0, lineEnd).toString('utf8'))
      tally.offset += lineEnd
    }
  } finally {
    await file.close()
  }
  return tally.total !== before
}

/**
 * Watches the transcript files that hook events name. Reports the token counts of the boss and of each
 * sub-agent, and the title of the session. Nothing else leaves this module. agentId null = the boss.
 */
export function createUsageReader(
  onUsage: (sessionId: string, agentId: string | null, usage: Usage) => void,
  onTitle: (sessionId: string, title: string) => void,
) {
  const tallies = new Map<string, Tally>()
  const waiting = new Set<string>() // files with a read scheduled

  /** Call with every raw hook event. */
  return function track(raw: Raw): void {
    const { session_id: sessionId, transcript_path: main, agent_id: agentId } = raw
    if (typeof sessionId !== 'string' || typeof main !== 'string') return
    // The path comes from a local request. Read only transcript files of Claude Code.
    const transcript = resolve(main)
    if (!transcript.startsWith(TRANSCRIPTS) || !transcript.endsWith('.jsonl')) return
    const isAgent = typeof agentId === 'string' && /^[\w-]+$/.test(agentId)
    const path = isAgent ? join(transcript.slice(0, -'.jsonl'.length), 'subagents', `agent-${agentId}.jsonl`) : transcript
    if (waiting.has(path)) return
    waiting.add(path)
    setTimeout(async () => {
      waiting.delete(path)
      let tally = tallies.get(path)
      if (!tally) tallies.set(path, (tally = newTally()))
      const title = tally.title
      try {
        if (await readMore(path, tally)) onUsage(sessionId, isAgent ? agentId : null, tally.total)
        if (!isAgent && tally.title && tally.title !== title) onTitle(sessionId, tally.title)
      } catch {
        // No file yet, or not readable: no token counts for this agent.
      }
    }, READ_DELAY_MS)
  }
}
