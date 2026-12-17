<script setup lang="ts">
import { computed, nextTick, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppHeader from './components/AppHeader.vue';
import MobileTabBar from './components/MobileTabBar.vue';
import CallOverlay from './components/CallOverlay.vue';
import { auth } from './stores/auth';
import { connectCall, disconnectCall } from './stores/call';
import { feedKey, homeFeed } from './stores/homeFeed';
import { takePendingScroll } from './router';

const route = useRoute();
// 登录页和后台页是全屏的，不显示前台导航
const showHeader = computed(() => route.name !== 'login' && route.name !== 'admin');
// 后台有自己的独立布局（侧栏/移动标签），不叠加前台的底栏、通话浮层和页脚
const standalone = computed(() => route.name === 'admin');

/**
 * 新页面插入前执行路由要求的滚动。
 * 此时旧页面已随 out-in 过渡移出、新页面还没进 DOM：
 * 先归零，避免把上一个页面的滚动位置带过来，也避免去滚正在淡出的旧列表。
 */
function onPageBeforeEnter() {
  const target = takePendingScroll();
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (!target) return;

  // 返回首页时由 HomeView 用离开前的列表快照还原滚动位置，这里不覆盖
  const usesHomeSnapshot =
    route.name === 'home' &&
    homeFeed.snapshot &&
    homeFeed.snapshot.key === feedKey(route.query.q, route.query.tag, route.query.sort);
  if (usesHomeSnapshot) return;

  nextTick(() => {
    requestAnimationFrame(() => {
      if (target.el) {
        const el = document.querySelector(target.el);
        if (el) {
          const top = el.getBoundingClientRect().top + window.scrollY - (target.top ?? 0);
          window.scrollTo({ top, behavior: 'instant' });
          return;
        }
      }
      window.scrollTo({
        top: target.top ?? 0,
        left: target.left ?? 0,
        behavior: 'instant',
      });
    });
  });
}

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
    <transition name="page" mode="out-in" @before-enter="onPageBeforeEnter">
      <component :is="Component" :key="route.path" />
    </transition>
  </router-view>

  <template v-if="!standalone">
    <MobileTabBar />

    <CallOverlay />
  </template>

  <footer v-if="!standalone" class="footer">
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
