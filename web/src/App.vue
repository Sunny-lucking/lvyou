<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppHeader from './components/AppHeader.vue';
import MobileTabBar from './components/MobileTabBar.vue';
import CallOverlay from './components/CallOverlay.vue';
import { auth } from './stores/auth';
import { connectCall, disconnectCall } from './stores/call';

const route = useRoute();
// 登录页是全屏的，不显示顶部导航
const showHeader = computed(() => route.name !== 'login');

// 登录后连接通话信令，退出时断开（来电浮层全局常驻）
watch(
  () => auth.user?.id,
  (id) => {
    if (id) connectCall();
    else disconnectCall();
  },
  { immediate: true },
);
</script>

<template>
  <AppHeader v-if="showHeader" />

  <router-view v-slot="{ Component, route }">
    <transition name="page" mode="out-in">
      <component :is="Component" :key="route.path" />
    </transition>
  </router-view>

  <MobileTabBar />

  <CallOverlay />

  <footer class="footer">
    <div class="container footer-inner">
      <div class="brand">
        <span class="mark">行</span>
        <span>培歌行</span>
      </div>
      <p class="copy">培歌行 · 行天下 —— Vue 3 + Vite · Node/Express · 地图与路线由高德地图提供</p>
      <p class="tip">未配置高德 Key 时，路线为本地模拟生成的演示数据</p>
    </div>
  </footer>
</template>

<style scoped>
.footer {
  border-top: 1px solid var(--line);
  background: var(--bg-2);
  padding: 26px 0 34px;
}

.footer-inner {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 700;
  font-size: 14px;
}

.mark {
  width: 22px;
  height: 22px;
  border-radius: 7px;
  background: var(--brand);
  color: #fff;
  font-size: 12px;
  display: grid;
  place-items: center;
}

.copy,
.tip {
  font-size: 12px;
  color: var(--muted);
}

.page-enter-active,
.page-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

/* 移动端更像原生 App：不显示页脚，底部留给操作条 */
@media (max-width: 640px) {
  .footer {
    display: none;
  }
}

.page-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.page-leave-to {
  opacity: 0;
}
</style>
