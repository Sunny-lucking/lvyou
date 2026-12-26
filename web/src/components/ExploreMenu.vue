<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from './AppIcon.vue';
import { channels, groupLabels, type ChannelGroup, type ChannelItem } from '@/config/channels';

const route = useRoute();
const router = useRouter();
const open = ref(false);
const rootEl = ref<HTMLElement | null>(null);
const triggerEl = ref<HTMLButtonElement | null>(null);
const anchor = reactive({ right: 20, top: 60 });
const isMobile = ref(false);
let mq: MediaQueryList | null = null;
const panelStyle = computed(() =>
  isMobile.value ? {} : { top: `${anchor.top}px`, right: `${anchor.right}px` },
);
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | null = null;

// 分组展示：6 个以内平铺，超过才分组
const grouped = channels.length > 6;
const groups: { key: ChannelGroup; label: string; items: ChannelItem[] }[] = (
  ['game', 'info', 'tool'] as ChannelGroup[]
)
  .map((key) => ({
    key,
    label: groupLabels[key],
    items: channels.filter((c) => c.group === key && !c.disabled),
  }))
  .filter((g) => g.items.length > 0);
const flat = channels;

function close() {
  open.value = false;
}

function toggle() {
  if (!open.value && triggerEl.value) {
    const r = triggerEl.value.getBoundingClientRect();
    anchor.top = r.bottom + 12;
    anchor.right = Math.max(12, window.innerWidth - r.right);
  }
  open.value = !open.value;
}

function go(item: ChannelItem) {
  close();
  if (item.disabled) {
    toast.value = `「${item.label}」即将上线`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast.value = ''), 2000);
    return;
  }
  if (item.to) {
    if (item.external) location.assign(item.to);
    else router.push(item.to);
  }
}

function onDocClick(e: MouseEvent) {
  if (open.value && rootEl.value && !rootEl.value.contains(e.target as Node)) close();
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close();
}

watch(
  () => route.fullPath,
  () => close(),
);
function onMqChange(e: MediaQueryListEvent) {
  isMobile.value = e.matches;
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);
  mq = window.matchMedia('(max-width: 640px)');
  isMobile.value = mq.matches;
  mq.addEventListener('change', onMqChange);
}
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick);
  document.removeEventListener('keydown', onKey);
  mq?.removeEventListener('change', onMqChange);
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<template>
  <div ref="rootEl" class="explore">
    <button
      ref="triggerEl"
      class="trigger"
      type="button"
      :aria-expanded="open"
      aria-label="探索"
      :title="open ? '' : '探索更多内容'"
      @click.stop="toggle"
    >
      <AppIcon name="explore" :size="20" />
    </button>

    <Teleport to="body">
    <Transition name="pop">
      <div v-if="open" class="panel" :style="panelStyle" @click.stop>
        <div class="panel-head">
          <span class="panel-title">探索</span>
          <button class="panel-close" type="button" aria-label="关闭" @click="close">
            <AppIcon name="close" :size="14" />
          </button>
        </div>

        <div v-if="!grouped" class="grid">
          <button
            v-for="item in flat"
            :key="item.id"
            class="cell"
            :class="{ disabled: item.disabled }"
            type="button"
            @click="go(item)"
          >
            <span class="ico-wrap">
              <span class="ico"><AppIcon :name="item.icon" :size="21" /></span>
              <i v-if="item.badge" class="badge">{{ item.badge }}</i>
            </span>
            <span class="label">{{ item.label }}</span>
            <span class="desc">{{ item.desc }}</span>
          </button>
        </div>

        <div v-else class="grouped">
          <div v-for="g in groups" :key="g.key" class="group">
            <p class="group-title">{{ g.label }}</p>
            <div class="grid">
              <button
                v-for="item in g.items"
                :key="item.id"
                class="cell"
                :class="{ disabled: item.disabled }"
                type="button"
                @click="go(item)"
              >
                <span class="ico-wrap">
                  <span class="ico"><AppIcon :name="item.icon" :size="21" /></span>
                  <i v-if="item.badge" class="badge">{{ item.badge }}</i>
                </span>
                <span class="label">{{ item.label }}</span>
                <span class="desc">{{ item.desc }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="panel-foot">
          <RouterLink to="/explore" class="all-link" @click="close">
            查看全部 <AppIcon name="arrow" :size="13" />
          </RouterLink>
        </div>
      </div>
    </Transition>
    </Teleport>

    <Transition name="toast">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.explore {
  position: relative;
}

.trigger {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  background: var(--bg-3);
  transition: background 0.15s ease, color 0.15s ease;
}

.trigger:hover,
.trigger[aria-expanded='true'] {
  color: var(--brand);
  background: var(--brand-soft);
}

.panel {
  position: fixed;
  top: 60px;
  right: 20px;
  z-index: 90;
  width: 340px;
  padding: 14px;
  border-radius: 16px;
  background: #fff;
  border: 1px solid var(--line);
  box-shadow: var(--shadow-3);
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.panel-title {
  font-size: 14px;
  font-weight: 700;
}

.panel-close {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.panel-close:hover {
  background: var(--bg-3);
  color: var(--ink);
}

.grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 12px 4px 10px;
  border-radius: 12px;
  transition: background 0.15s ease;
}

.cell:hover {
  background: var(--bg-2);
}

.cell.disabled {
  opacity: 0.5;
}

.ico-wrap {
  position: relative;
  display: inline-flex;
  margin-bottom: 3px;
}

.ico {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand);
}

.cell.disabled .ico {
  background: var(--bg-3);
  color: var(--ink-3);
}

.badge {
  position: absolute;
  top: -4px;
  right: -8px;
  padding: 0 5px;
  height: 15px;
  line-height: 15px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 9px;
  font-style: normal;
  font-weight: 700;
}

.label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}

.desc {
  font-size: 10.5px;
  color: var(--ink-3);
}

.group + .group {
  margin-top: 12px;
}

.group-title {
  font-size: 11px;
  color: var(--ink-3);
  margin: 0 0 4px 4px;
}

.panel-foot {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  text-align: right;
}

.all-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  color: var(--brand);
}

.toast {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 95;
  white-space: nowrap;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(20, 20, 24, 0.9);
  color: #fff;
  font-size: 12px;
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-6px);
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
  .trigger {
    width: 32px;
    height: 32px;
  }

  .panel {
    position: fixed;
    top: auto;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 95;
    width: auto;
    border-radius: 18px 18px 0 0;
    padding: 16px 16px calc(20px + env(safe-area-inset-bottom));
    box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.12);
  }

  .pop-enter-from,
  .pop-leave-to {
    transform: translateY(100%);
  }

  .cell {
    padding: 14px 4px 12px;
  }
}
</style>
