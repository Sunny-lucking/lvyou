<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import { channels, groupLabels, type ChannelGroup, type ChannelItem } from '@/config/channels';

const router = useRouter();

const toast = ref('');
let timer: ReturnType<typeof setTimeout> | null = null;

const groups = (['game', 'info', 'tool'] as ChannelGroup[])
  .map((key) => ({ key, label: groupLabels[key], items: channels.filter((c) => c.group === key) }))
  .filter((g) => g.items.length > 0);

function openItem(item: ChannelItem) {
  if (item.disabled || !item.to) {
    toast.value = `「${item.label}」即将上线`;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (toast.value = ''), 2000);
    return;
  }
  if (item.external) location.assign(item.to);
  else router.push(item.to);
}
</script>

<template>
  <main class="container explore-page">
    <header class="page-head">
      <p class="eyebrow"><AppIcon name="portal" :size="15" /> EXPLORE</p>
      <h1>探索更多可能</h1>
      <p class="lead">游戏、资讯和更多有趣的东西，都藏在这扇门后面。</p>
    </header>

    <section v-for="g in groups" :key="g.key" class="section">
      <h2>{{ g.label }}</h2>
      <div class="cards">
        <button
          v-for="item in g.items"
          :key="item.id"
          class="card"
          :class="{ disabled: item.disabled }"
          type="button"
          @click="openItem(item)"
        >
          <span class="card-ico"><AppIcon :name="item.icon" :size="26" /></span>
          <span class="card-body">
            <span class="card-title">
              {{ item.label }}
              <i v-if="item.badge" class="card-badge">{{ item.badge }}</i>
            </span>
            <span class="card-desc">{{ item.desc }}</span>
          </span>
          <AppIcon class="card-arrow" name="arrow" :size="16" />
        </button>
      </div>
    </section>

    <Transition name="toast">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </Transition>
  </main>
</template>

<style scoped>
.explore-page {
  padding-top: 34px;
  padding-bottom: 60px;
}

.page-head {
  margin-bottom: 28px;
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--brand);
  margin: 0 0 8px;
}

h1 {
  font-size: 27px;
  font-weight: 750;
  letter-spacing: -0.02em;
  margin: 0 0 8px;
}

.lead {
  font-size: 14px;
  color: var(--ink-3);
  margin: 0;
}

.section + .section {
  margin-top: 26px;
}

.section h2 {
  font-size: 15px;
  font-weight: 700;
  margin: 0 0 12px;
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
}

.card {
  display: flex;
  align-items: center;
  gap: 13px;
  text-align: left;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: #fff;
  box-shadow: var(--shadow-1);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-2);
}

.card.disabled {
  opacity: 0.55;
}

.card-ico {
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 13px;
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand);
}

.card.disabled .card-ico {
  background: var(--bg-3);
  color: var(--ink-3);
}

.card-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
}

.card-badge {
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 9px;
  font-style: normal;
}

.card-desc {
  font-size: 12px;
  color: var(--ink-3);
}

.card-arrow {
  margin-left: auto;
  color: var(--ink-3);
  flex: none;
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 40px;
  transform: translateX(-50%);
  z-index: 120;
  padding: 9px 18px;
  border-radius: 999px;
  background: rgba(20, 20, 24, 0.9);
  color: #fff;
  font-size: 13px;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.18s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
}

@media (max-width: 640px) {
  .explore-page {
    padding-top: 22px;
    padding-bottom: 100px;
  }
  h1 {
    font-size: 23px;
  }
  .cards {
    grid-template-columns: 1fr;
  }
}
</style>
