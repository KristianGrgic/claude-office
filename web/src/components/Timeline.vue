<script setup lang="ts">
import { closeReplay, pause, play, replay, seek } from '../store.ts'

const clockTime = (ts: number) => new Date(ts).toLocaleTimeString()
</script>

<template>
  <div v-if="replay.on" class="timeline">
    <button @click="replay.playing ? pause() : play()">{{ replay.playing ? 'Pause' : 'Play' }}</button>
    <input
      type="range"
      :min="replay.from"
      :max="replay.to"
      :value="replay.at"
      title="Drag to see the office at that time"
      @input="seek(Number(($event.target as HTMLInputElement).value))"
    />
    <span>{{ clockTime(replay.at) }}</span>
    <select v-model.number="replay.speed" title="Play speed">
      <option :value="1">1×</option>
      <option :value="10">10×</option>
      <option :value="60">60×</option>
    </select>
    <button class="live" @click="closeReplay">Back to live</button>
  </div>
</template>

<style>
.timeline {
  position: fixed;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  width: min(720px, calc(100vw - 280px));
  box-sizing: border-box;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid #f0c040;
  background: rgba(20, 22, 26, 0.92);
  color: #e6e6e6;
  font: 600 12px system-ui, sans-serif;
}
.timeline input { flex: 1; accent-color: #f0c040; }
.timeline span { font-variant-numeric: tabular-nums; }
.timeline button, .timeline select {
  font: inherit;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid #3a404c;
  background: #23272f;
  color: #e6e6e6;
  cursor: pointer;
}
.timeline .live { border-color: #6cc070; color: #6cc070; }
</style>
