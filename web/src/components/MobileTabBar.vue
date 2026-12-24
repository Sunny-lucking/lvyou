<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from './AppIcon.vue';
import { auth } from '@/stores/auth';
import { startUnreadPolling, stopUnreadPolling, unread } from '@/stores/messages';

const route = useRoute();

// 详情页、发布页、登录页、私信聊天页有自己的底部交互，Tab 栏让位
const hidden = computed(() =>
  ['guide', 'publish', 'login', 'thread', 'attraction-detail'].includes(String(route.name)),
);

const tabs = [
  { name: 'home', to: '/', label: '发现', icon: 'compass' },
  { name: 'chat', to: '/chat', label: 'AI 助手', icon: 'sparkles' },
  { name: 'messages', to: '/messages', label: '消息', icon: 'chat', badge: true },
  { name: 'me', to: '/me', label: '我的', icon: 'user' },
];

const isActive = (name: string) =>
  name === 'home'
    ? ['home', 'attractions', 'attraction-detail'].includes(String(route.name))
    : route.name === name || (name === 'messages' && route.name === 'thread');

/** 发布按钮只在「发现」页出现 */
const showFab = computed(() => route.name === 'home');

watch(
  () => auth.user?.id,
  (id) => {
    if (id) startUnreadPolling();
    else {
      stopUnreadPolling();
      unread.value = 0;
    }
  },
  { immediate: true },
);

onBeforeUnmount(stopUnreadPolling);
</script>

<template>
  <nav v-if="!hidden" class="tabbar">
    <RouterLink
      v-for="t in tabs"
      :key="t.name"
      :to="t.to"
      class="tab"
      :class="{ on: isActive(t.name) }"
    >
      <span class="ico">
        <AppIcon :name="t.icon" :size="21" />
        <i v-if="t.badge && unread > 0" class="badge">{{ unread > 99 ? '99+' : unread }}</i>
      </span>
      <span>{{ t.label }}</span>
    </RouterLink>

    <Transition name="fab">
      <RouterLink v-if="showFab" to="/publish" class="fab" aria-label="发布攻略">
        <AppIcon name="plus" :size="24" />
      </RouterLink>
    </Transition>
  </nav>
</template>

<style scoped>
.tabbar {
  display: none;
}

@media (max-width: 640px) {
  .tabbar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 70;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    align-items: center;
    height: calc(var(--tab-h) + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom);
    background: rgba(255, 255, 255, 0.96);
    border-top: 1px solid var(--line);
    backdrop-filter: saturate(180%) blur(14px);
  }

  .tab {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    height: 100%;
    font-size: 10.5px;
    color: var(--ink-3);
    transition: color 0.15s ease;
  }

  .tab.on {
    color: var(--ink);
    font-weight: 600;
  }

  .tab.on :deep(svg) {
    color: var(--brand);
  }

  .ico {
    position: relative;
    display: inline-flex;
  }

  .badge {
    position: absolute;
    top: -5px;
    right: -9px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--brand);
    color: #fff;
    font-size: 10px;
    font-style: normal;
    font-weight: 700;
    line-height: 16px;
    text-align: center;
    border: 1.5px solid #fff;
  }

  .fab {
    position: fixed;
    right: 14px;
    bottom: calc(var(--tab-h) + env(safe-area-inset-bottom) + 14px);
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, #ff3f60, #ff6a4d);
    color: #fff;
    box-shadow: 0 8px 22px rgba(255, 60, 90, 0.38);
  }

  .fab:active {
    transform: scale(0.94);
  }

  .fab-enter-active,
  .fab-leave-active {
    transition: opacity 0.18s ease, transform 0.18s ease;
  }

  .fab-enter-from,
  .fab-leave-to {
    opacity: 0;
    transform: scale(0.7);
  }
}
</style>
