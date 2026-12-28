<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { AppHeader as SharedAppHeader } from '@peigexing/auth-kit/vue';
import { unread } from '@/stores/messages';
import AppIcon from './AppIcon.vue';

/**
 * 培歌行顶栏：直接复用 @peigexing/auth-kit 的公共头部（与记账 App / 小账本同款）
 * 品牌 + 桌面导航 + 任意门/登录头像；仅通过 actions 插槽补上本站「发布攻略」。
 */
const route = useRoute();
const router = useRouter();

const brand = {
  mark: '行',
  name: '培歌行',
  sub: '行天下 · 旅行攻略社区',
  to: '/',
  ariaLabel: '培歌行首页',
};

const current = computed(() => {
  const name = String(route.name || '');
  if (['home', 'attractions', 'attraction-detail'].includes(name)) return 'home';
  if (['messages', 'thread'].includes(name)) return 'messages';
  if (name === 'chat') return 'chat';
  return '';
});

const navs = computed(() => [
  { key: 'home', label: '发现', to: '/' },
  { key: 'chat', label: 'AI 助手', to: '/chat' },
  {
    key: 'messages',
    label: '消息',
    to: '/messages',
    badge: unread.value > 0 ? unread.value : undefined,
  },
]);

const isPublish = computed(() => route.name === 'publish');
// 详情页、发布页在顶栏左侧显示返回按钮（顶栏 sticky，滚动时也能随时返回）
const showBack = computed(() => ['guide', 'publish', 'attraction-detail'].includes(String(route.name)));

function goBack() {
  if (window.history.state?.back) router.back();
  else router.push(route.name === 'attraction-detail' ? '/attractions' : '/');
}
</script>

<template>
  <SharedAppHeader
    :brand="brand"
    :nav="navs"
    :current="current"
    :back="showBack"
    me-to="/me"
    login-to="/login"
    guide-key="lvyou"
    @back="goBack"
  >
    <template #actions>
      <RouterLink to="/publish" class="btn btn-primary btn-sm publish-btn" :class="{ 'is-here': isPublish }">
        <AppIcon name="plus" :size="15" />
        <span>发布攻略</span>
      </RouterLink>
    </template>
  </SharedAppHeader>
</template>

<style>
/* 公共头部的 actions 插槽：本站「发布攻略」按钮 */
.px-header .publish-btn {
  white-space: nowrap;
}

.px-header .publish-btn.is-here {
  opacity: 0.86;
}

@media (max-width: 640px) {
  .px-header .publish-btn {
    display: none;
  }
}
</style>
