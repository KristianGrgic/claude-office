<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createOfficeScene, type OfficeScene } from '../scene/office.ts'
import { bought } from '../shop.ts'
import { jumps, office, onOfficeEvent, selectedAgent, selectedId } from '../store.ts'

const container = ref<HTMLElement>()
let scene: OfficeScene | undefined

// The done event carries the agent's last message. The state no longer has the agent by then.
const unsubscribe = onOfficeEvent((event) => {
  if (event.kind === 'agent_done' && event.agentId) scene?.report(event.sessionId, event.agentId, event.summary)
})

let unmounted = false
const stopWatches: (() => void)[] = []

onMounted(async () => {
  // A click in a room selects that session, and the clicked character if there is one.
  const created = await createOfficeScene(container.value!, (sessionId, key) => {
    if (sessionId) selectedId.value = sessionId
    selectedAgent.value = key
  })
  if (unmounted) return created.dispose()
  scene = created
  // Every session has its own room. The selected session is the one the camera goes to.
  stopWatches.push(
    // A jump in time: rebuild the rooms before the new state arrives, so nobody walks to catch up.
    watch(jumps, () => scene?.reset(), { flush: 'sync' }),
    watch([office, bought], () => scene?.sync(office, bought), { deep: true, immediate: true }),
    watch(selectedId, (id) => scene?.focus(id), { immediate: true, flush: 'post' }),
  )
})
onBeforeUnmount(() => {
  unmounted = true
  stopWatches.forEach((stop) => stop())
  unsubscribe()
  scene?.dispose()
})
</script>

<template>
  <div ref="container" class="office"></div>
  <button class="show-all" title="Fit the whole building in view" @click="scene?.showAll()">Show all</button>
</template>

<style>
/* isolation keeps the scene's labels below the title bar and the panel */
.office { position: fixed; inset: 0; isolation: isolate; }
.office canvas { display: block; cursor: grab; }
.labels { position: absolute; inset: 0; pointer-events: none; }
.show-all {
  position: fixed;
  left: 16px;
  bottom: 16px;
  font: 600 12px system-ui, sans-serif;
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid #3a4050;
  background: rgba(20, 22, 26, 0.85);
  color: #e6e6e6;
  cursor: pointer;
}
.show-all:hover { border-color: #6c7cff; }
.character { display: flex; flex-direction: column; align-items: center; gap: 3px; }
.bubble {
  position: relative;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 500 11px system-ui, sans-serif;
  padding: 3px 8px;
  border-radius: 8px;
  background: #f4f5f7;
  color: #20242c;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
}
.bubble.hidden { display: none; }
.bubble.failed { background: #e05656; color: #fff; }
.tag {
  font: 600 11px system-ui, sans-serif;
  padding: 2px 7px;
  border-radius: 9px;
  background: rgba(20, 22, 26, 0.85);
  color: #e6e6e6;
  white-space: nowrap;
  pointer-events: auto;
  cursor: pointer;
}
.tag.idle { color: #8a8f99; }
.tag .model { margin-left: 6px; padding: 0 5px; border-radius: 6px; background: #8a93a3; color: #14161a; }
.tag .model.dot { display: inline-block; width: 8px; height: 8px; padding: 0; border-radius: 50%; }
.tag .model.fable { background: #b98cff; }
.tag .model.opus { background: #f0a04a; }
.tag .model.sonnet { background: #5aa9e6; }
.tag .model.haiku { background: #6cc070; }
.sign {
  font: 700 13px system-ui, sans-serif;
  padding: 4px 12px;
  border-radius: 6px;
  background: #2c3350;
  border: 1px solid #6c7cff;
  color: #e6e6e6;
  white-space: nowrap;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: auto;
  cursor: pointer;
}
.sign.waiting { background: #f0c040; border-color: #f0c040; color: #20242c; }
.tag.waiting { background: #f0c040; color: #20242c; animation: pulse 1s ease-in-out infinite alternate; }
@keyframes pulse { to { box-shadow: 0 0 0 6px rgba(240, 192, 64, 0.35); } }
</style>
