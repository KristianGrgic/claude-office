<script setup lang="ts">
import { computed } from 'vue'
import { sessionName } from '../../../shared/state.ts'
import { formatTokens } from '../format.ts'
import { ITEMS, bought, earned, shopOpen, spent, toggleItem } from '../shop.ts'
import { office, selectedId } from '../store.ts'

const session = computed(() => (selectedId.value ? office[selectedId.value] : undefined))
const owned = computed(() => (session.value ? (bought[session.value.sessionId] ?? []) : []))
const money = computed(() => earned(session.value) - spent(owned.value))
</script>

<template>
  <aside v-if="shopOpen" class="shop">
    <button class="close" @click="shopOpen = false">×</button>
    <h2>Shop</h2>
    <p v-if="!session">Pick a session first.</p>
    <template v-else>
      <p class="for">{{ sessionName(session) }}</p>
      <p class="money"><b>{{ formatTokens(Math.max(0, money)) }}</b> tokens to spend, of {{ formatTokens(earned(session)) }} used</p>
      <ul>
        <li v-for="item in ITEMS" :key="item.id" :class="{ owned: owned.includes(item.id) }">
          <div>
            <b>{{ item.name }}</b>
            <small>{{ item.about }}</small>
          </div>
          <button v-if="owned.includes(item.id)" @click="toggleItem(session.sessionId, item.id)">Return</button>
          <button v-else :disabled="item.price > money" @click="toggleItem(session.sessionId, item.id)">
            {{ formatTokens(item.price) }}
          </button>
        </li>
      </ul>
    </template>
  </aside>
</template>

<style>
.shop {
  position: fixed;
  left: 16px;
  bottom: 56px;
  width: 280px;
  box-sizing: border-box;
  padding: 16px;
  border-radius: 12px;
  background: rgba(27, 30, 36, 0.94);
  border: 1px solid #3a404c;
  color: #e6e6e6;
  font: 13px system-ui, sans-serif;
}
.shop h2 { margin: 0 0 4px; font-size: 16px; }
.shop p { margin: 0; }
.shop .for { color: #8a8f99; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shop .money { margin: 10px 0 6px; color: #8a8f99; }
.shop .money b { color: #f0c040; font-size: 16px; }
.shop ul { margin: 0; padding: 0; list-style: none; }
.shop li { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: 1px solid #2c313a; }
.shop li div { flex: 1; }
.shop li small { display: block; color: #8a8f99; font-size: 11px; }
.shop li button {
  min-width: 64px;
  font: 600 12px system-ui, sans-serif;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid #f0c040;
  background: #23272f;
  color: #f0c040;
  cursor: pointer;
}
.shop li button:disabled { border-color: #3a404c; color: #5c626e; cursor: default; }
.shop li.owned button { border-color: #6cc070; color: #6cc070; }
.shop .close { position: absolute; top: 8px; right: 10px; border: 0; background: none; color: #8a8f99; font-size: 20px; cursor: pointer; }
</style>
