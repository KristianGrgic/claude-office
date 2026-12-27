# Claude Office

Watch your Claude Code sessions as a 3D office. The orchestrator is the boss, and its sub-agents are the employees. Everything runs on your own machine.

![A room with a boss and four workers at their desks and stations](docs/screenshot.jpg)

## What you see

- **One room per session.** The rooms stand in one building, with a hallway, an entrance and a lounge in the middle.
- **Workers move with their work.** A worker reads at the bookshelf, runs commands at the server rack, uses the web at the globe, and types at its desk. After 20 seconds without a tool call it takes a break in the lounge.
- **The boss moves too.** It plans at the whiteboard, walks to the desk of a new worker, and waves at the door when the session waits for you.
- **Problems are visible.** A failed tool call makes the character shake its head with a red bubble, and the room sign counts the failures. A session that waits for you turns yellow, with an optional sound and notification.
- **Cost is visible.** A board on the wall of each room shows tokens and run time per worker. The model on each name tag has its own colour.
- **Details on click.** Click a character to see its task, its last tool calls, the files it touched and its tokens.
- **Timeline.** Look back at the last hour with a slider, and play it at up to 60 times the real speed.
- **Camera.** Drag to move, right-drag to rotate, scroll to zoom. "Show all" fits the whole building in view.

## Requirements

- Node.js 22. Other versions are not tested.
- Claude Code

## Run it

```bash
git clone https://github.com/KristianGrgic/claude-office.git
cd claude-office
npm install
npm run dev
```

Then open http://localhost:5173.

The command starts two things: the page on port 5173, and a small event server on `127.0.0.1:4599`.

To see the office without any setup, run a fake session in a second terminal:

```bash
npm run replay
```

## Connect Claude Code

The office gets its data from Claude Code hooks. A hook is a command that Claude Code runs when something happens, for example when a tool call starts. The hook script in this project forwards each event to the local server.

Add the block below to `~/.claude/settings.json` to see the sessions of all your projects. Replace `/absolute/path/to/claude-office` with the folder where you cloned this repository. If the file already has a `hooks` key, add these entries to it.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "PostToolUseFailure": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "Notification": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "async": true,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "timeout": 2,
            "command": "node /absolute/path/to/claude-office/hooks/office-hook.mjs 2>/dev/null || true"
          }
        ]
      }
    ]
  }
}
```

Notes:

- If `node` is not on the path that hooks use, write the full path to it. With nvm that is something like `~/.nvm/versions/node/v22.x.x/bin/node`, written out in full.
- A session appears in the office on its next event after the server starts.
- The hook script never blocks Claude Code. It has a one second timeout, prints nothing, and always exits with 0. If the server is not running, nothing happens.

## How it works

1. Claude Code runs the hook script on every event.
2. The script posts the event to the server on your machine.
3. The server turns the raw events into a small state: sessions, agents, what each one does.
4. The server pushes every change to the page over a WebSocket.
5. The page draws the state as an office with three.js.

For token counts, the server also reads the transcript files that Claude Code writes under `~/.claude/projects`. It keeps only the numbers.

## Privacy

- The server listens on `127.0.0.1` only. Nothing is sent to another machine.
- The hook script drops tool output before it sends an event. Summaries are cut to 80 characters.
- There is no database. The server keeps the current state and the last hour of events in memory, and loses both when it stops.

## Project layout

| Folder | What is in it |
|---|---|
| `hooks/` | The hook script that Claude Code runs |
| `server/` | The event server: turns hook events into state, reads token counts, keeps the history |
| `shared/` | The event and state types that the server and the page share |
| `web/` | The page: Vue 3, Vite, and the three.js scene in `web/src/scene/` |
| `scripts/` | The fake session for `npm run replay` |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server and the page |
| `npm run replay` | Sends a fake session to the server |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the types |

## Credits

The 3D models are from the "Mini Characters" and "Furniture Kit" packs by [Kenney](https://kenney.nl), released under CC0.
