<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  channels,
  getVisitedChannels,
  groupLabels,
  groupOrder,
  markChannelVisited,
  shouldShowChannelBadge,
  type ChannelGroup,
  type ChannelItem,
} from '@peigexing/auth-kit/vue';
import AppIcon from '@/components/AppIcon.vue';

/** 公共 channels 用 SharedIcon 的图标名；主站 AppIcon 里「听文」叫 listen */
const ICON_ALIAS: Record<string, string> = { book: 'listen' };
function iconOf(name: string): string {
  return ICON_ALIAS[name] || name;
}

const router = useRouter();
const visited = reactive(new Set<string>(getVisitedChannels()));
function syncVisited() {
  visited.clear();
  for (const id of getVisitedChannels()) visited.add(id);
}
onMounted(() => window.addEventListener('focus', syncVisited));
onBeforeUnmount(() => window.removeEventListener('focus', syncVisited));

const toast = ref('');
let timer: ReturnType<typeof setTimeout> | null = null;

const groups = (groupOrder as ChannelGroup[])
  .map((key) => ({ key, label: groupLabels[key], items: channels.filter((c) => c.group === key) }))
  .filter((g) => g.items.length > 0);

function openItem(item: ChannelItem) {
  if (item.disabled || !item.to) {
    toast.value = `「${item.label}」即将上线`;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (toast.value = ''), 2000);
    return;
  }
  // 点击访问后记录，对应的 NEW 角标不再显示
  markChannelVisited(item.id);
  visited.add(item.id);
  if (item.external) location.assign(item.to);
  else router.push(item.to);
}
</script>

<template>
  <main class="container explore-page">
    <header class="page-head">
      <p class="eyebrow"><AppIcon name="explore" :size="15" /> EXPLORE</p>
      <h1>探索更多可能</h1>
      <p class="lead">游戏、资讯和更多有趣的东西，等你来探索。</p>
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
          <span class="card-ico"><AppIcon :name="iconOf(item.icon)" :size="26" /></span>
          <span class="card-body">
            <span class="card-title">
              {{ item.label }}
              <i v-if="shouldShowChannelBadge(item.badge, item.id, visited)" class="card-badge">{{ item.badge }}</i>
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
