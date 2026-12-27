<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { now } from '../clock.ts'
import { formatTokens } from '../format.ts'
import { office, selectedAgent, selectedId } from '../store.ts'

const agent = computed(() =>
  selectedId.value && selectedAgent.value ? office[selectedId.value]?.agents[selectedAgent.value] : undefined,
)
const usage = computed(() =>
  selectedId.value && selectedAgent.value ? office[selectedId.value]?.usage[selectedAgent.value] : undefined,
)

// A clock for "working for" and "ago", refreshed every second.
const time = ref(now())
const clock = setInterval(() => (time.value = now()), 1000)
onBeforeUnmount(() => clearInterval(clock))

function duration(from: number): string {
  const seconds = Math.max(0, Math.round((time.value - from) / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
const shortTool = (tool: string) => tool.split('__').pop()
</script>

<template>
  <aside v-if="selectedAgent" class="panel">
    <button class="close" title="Close" @click="selectedAgent = null">×</button>
    <template v-if="agent">
      <h2>{{ agent.agentId ? (agent.role ?? agent.agentType ?? 'Agent') : 'Boss' }}</h2>
      <p class="meta">
        <span :class="['status', agent.status]">{{ agent.status }}</span>
        <span v-if="agent.model">{{ agent.model }}</span>
        <span v-if="agent.agentType">{{ agent.agentType }}</span>
      </p>
      <h3>Task</h3>
      <p>{{ agent.task || 'No task recorded' }}</p>
      <h3>{{ agent.agentId ? 'In the office for' : 'Current turn' }}</h3>
      <p>{{ duration(agent.startedAt) }}</p>
      <template v-if="usage">
        <h3>Tokens</h3>
        <p title="Input counts new tokens and tokens written to the cache, not tokens read from the cache">
          {{ formatTokens(usage.input) }} in · {{ formatTokens(usage.output) }} out
        </p>
      </template>
      <template v-if="agent.errors">
        <h3>Failed tool calls</h3>
        <p class="failed">{{ agent.errors }}</p>
      </template>
      <template v-if="agent.files.length">
        <h3>Files</h3>
        <ul>
          <li v-for="file in [...agent.files].reverse()" :key="file.name">
            {{ file.name }} <small v-if="file.edited">edited</small>
          </li>
        </ul>
      </template>
      <h3>Last tool calls</h3>
      <p v-if="!agent.history.length">None yet</p>
      <ol>
        <li v-for="call in [...agent.history].reverse()" :key="call.ts + call.tool" :class="{ failed: call.error }">
          <b>{{ shortTool(call.tool) }}</b> {{ call.summary }}
          <small v-if="call.error">✕ {{ call.error }}</small>
          <small>{{ duration(call.ts) }} ago</small>
        </li>
      </ol>
    </template>
    <p v-else>This worker has left the office.</p>
  </aside>
</template>

<style>
.panel {
  position: fixed;
  top: 12px;
  right: 12px;
  bottom: 12px;
  width: 280px;
  box-sizing: border-box;
  padding: 16px;
  overflow-y: auto;
  border-radius: 12px;
  background: rgba(27, 30, 36, 0.94);
  border: 1px solid #3a404c;
  color: #e6e6e6;
  font: 13px system-ui, sans-serif;
}
.panel h2 { margin: 0 0 6px; font-size: 16px; }
.panel h3 { margin: 16px 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #8a8f99; }
.panel p { margin: 0; overflow-wrap: anywhere; }
.panel .meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; color: #8a8f99; }
.panel .status { color: #6cc070; font-weight: 600; }
.panel .status.waiting { color: #f0c040; }
.panel .status.idle { color: #8a8f99; }
.panel ol, .panel ul { margin: 0; padding: 0; list-style: none; }
.panel ul li { padding: 2px 0; border: 0; }
.panel ul li small { display: inline; color: #d99a4f; margin-left: 4px; }
.panel .failed, .panel li.failed b, .panel li.failed small:first-of-type { color: #e06c6c; }
.panel li { padding: 5px 0; border-bottom: 1px solid #2c313a; overflow-wrap: anywhere; }
.panel li small { display: block; color: #8a8f99; font-size: 11px; }
.panel .close { position: absolute; top: 8px; right: 10px; border: 0; background: none; color: #8a8f99; font-size: 20px; cursor: pointer; }
</style>
