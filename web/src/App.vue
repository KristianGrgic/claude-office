<script setup lang="ts">
import { BOSS, sessionName, type SessionState } from '../../shared/state.ts'
import { alertsOn, toggleAlerts } from './alerts.ts'
import AgentPanel from './components/AgentPanel.vue'
import OfficeScene from './components/OfficeScene.vue'
import Shop from './components/Shop.vue'
import Timeline from './components/Timeline.vue'
import { shopOpen } from './shop.ts'
import { closeReplay, connected, office, openReplay, replay, selectedAgent, selectedId } from './store.ts'

const workers = (session: SessionState) => Object.keys(session.agents).length - 1
const isWaiting = (session: SessionState) => Object.values(session.agents).some((a) => a.status === 'waiting')
const isIdle = (session: SessionState) => workers(session) === 0 && session.agents[BOSS]?.status === 'idle'
</script>

<template>
  <OfficeScene />
  <header>
    <span>Claude Office <small :class="{ on: connected }">{{ connected ? 'connected' : 'server offline' }}</small></span>
    <button class="bell" :class="{ on: alertsOn }" title="Sound and notification when a session waits for you" @click="toggleAlerts">
      {{ alertsOn ? 'Alerts on' : 'Alerts off' }}
    </button>
    <button class="bell" :class="{ past: replay.on }" title="Look back at the last hour" @click="replay.on ? closeReplay() : openReplay()">
      {{ replay.on ? 'Showing the past' : 'Timeline' }}
    </button>
    <button class="bell" :class="{ past: shopOpen }" title="Spend the session's tokens on its room" @click="shopOpen = !shopOpen">Shop</button>
    <nav>
      <small v-if="!Object.keys(office).length" class="empty">No active sessions. Run npm run replay.</small>
      <button
        v-for="session in office"
        :key="session.sessionId"
        :class="{ selected: session.sessionId === selectedId, waiting: isWaiting(session), idle: isIdle(session) }"
        :title="`${session.project ?? 'No project'} · ${session.sessionId}`"
        @click="((selectedId = session.sessionId), (selectedAgent = null))"
      >
        <span class="name">{{ isWaiting(session) ? '! ' : '' }}{{ sessionName(session) }}</span>
        <small>{{ session.sessionId.slice(-4) }} · {{ workers(session) }}</small>
      </button>
    </nav>
  </header>
  <AgentPanel />
  <Shop />
  <Timeline />
</template>

<style>
body { margin: 0; background: #1b1e24; overflow: hidden; }
header { position: fixed; top: 12px; left: 16px; right: 16px; font: 600 14px system-ui, sans-serif; color: #e6e6e6; }
header small { font-size: 11px; color: #e06c6c; margin-left: 8px; }
header small.on { color: #6cc070; }
header small.empty { color: #8a8f99; margin-left: 0; }
.bell { margin-left: 12px; font: 600 11px system-ui, sans-serif; padding: 3px 9px; border-radius: 10px; border: 1px solid #3a404c; background: #23272f; color: #8a8f99; cursor: pointer; }
.bell.on { color: #6cc070; border-color: #6cc070; }
.bell.past { color: #f0c040; border-color: #f0c040; }
nav { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
nav button {
  font: 600 12px system-ui, sans-serif;
  padding: 4px 10px;
  border-radius: 12px;
  border: 1px solid #3a404c;
  background: #23272f;
  color: #e6e6e6;
  cursor: pointer;
  display: flex;
  align-items: baseline;
  white-space: nowrap;
}
/* A long title is cut, so the id and the worker count stay in view. */
nav button .name { max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
nav button small { color: #8a8f99; margin-left: 4px; font-weight: 400; }
nav button.idle { color: #8a8f99; }
nav button.selected { border-color: #6c7cff; background: #2c3350; }
nav button.waiting { border-color: #f0c040; color: #f0c040; }
</style>
