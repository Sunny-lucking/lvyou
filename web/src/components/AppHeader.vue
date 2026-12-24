<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { auth } from '@/stores/auth';
import { unread } from '@/stores/messages';
import AppIcon from './AppIcon.vue';
import UserAvatar from './UserAvatar.vue';
import ExploreMenu from './ExploreMenu.vue';

const route = useRoute();
const router = useRouter();

const navs = [
  { name: 'home', label: '发现', to: '/' },
  { name: 'chat', label: 'AI 助手', to: '/chat', icon: 'sparkles' },
  { name: 'messages', label: '消息', to: '/messages', icon: 'chat', badge: true },
];

const isActive = (name: string) =>
  name === 'home'
    ? ['home', 'attractions', 'attraction-detail'].includes(String(route.name))
    : name === 'messages'
      ? route.name === 'messages' || route.name === 'thread'
      : route.name === name;

const isPublish = computed(() => route.name === 'publish');
// 详情页、发布页在顶栏左侧显示返回按钮（顶栏 sticky，滚动时也能随时返回）
const showBack = computed(() =>
  ['guide', 'publish', 'attraction-detail'].includes(String(route.name)),
);
const initial = computed(() => (auth.user?.name || '').slice(0, 1));

function goBack() {
  if (window.history.state?.back) router.back();
  else router.push(route.name === 'attraction-detail' ? '/attractions' : '/');
}
</script>

<template>
  <header class="header">
    <div class="container inner">
      <button v-if="showBack" class="back-btn" type="button" aria-label="返回" @click="goBack">
        <AppIcon name="back" :size="18" />
      </button>

      <RouterLink to="/" class="logo" aria-label="培歌行首页">
        <span class="mark">行</span>
        <span class="word">培歌行</span>
      </RouterLink>

      <nav class="nav" aria-label="主导航">
        <RouterLink
          v-for="n in navs"
          :key="n.name"
          :to="n.to"
          class="nav-item"
          :class="{ active: isActive(n.name) }"
        >
          <AppIcon v-if="n.icon" :name="n.icon" :size="15" />
          {{ n.label }}
          <i v-if="n.badge && unread > 0" class="badge">{{ unread > 99 ? '99+' : unread }}</i>
        </RouterLink>
      </nav>

      <div class="actions">
        <ExploreMenu />

        <RouterLink to="/publish" class="btn btn-primary btn-sm publish-btn" :class="{ 'is-here': isPublish }">
          <AppIcon name="plus" :size="15" />
          <span>发布攻略</span>
        </RouterLink>

        <RouterLink v-if="!auth.user" to="/login" class="login-link">登录</RouterLink>

        <RouterLink to="/me" class="avatar-btn" :title="auth.user?.email || '登录'">
          <UserAvatar
            v-if="auth.user"
            :name="auth.user.name"
            :color="auth.user.avatarColor"
            :src="auth.user.avatar"
            :size="34"
          />
          <AppIcon v-else name="user" :size="16" />
        </RouterLink>
      </div>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 60;
  height: var(--header-h);
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: saturate(180%) blur(14px);
  border-bottom: 1px solid var(--line);
}

.inner {
  height: 100%;
  display: flex;
  align-items: center;
  gap: 22px;
}

.back-btn {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  color: var(--ink-2);
  flex: none;
  transition: background 0.15s ease, color 0.15s ease;
}

.back-btn:hover {
  background: var(--bg-3);
  color: var(--brand);
}

.logo {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.mark {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: var(--brand);
  color: #fff;
  font-size: 17px;
  font-weight: 700;
  display: grid;
  place-items: center;
  box-shadow: 0 4px 12px rgba(255, 43, 78, 0.28);
}

.word {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

.nav-item {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-2);
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-item:hover {
  background: var(--bg-3);
  color: var(--ink);
}

.nav-item.active {
  color: var(--brand);
  background: var(--brand-soft);
  font-weight: 600;
}

.badge {
  position: absolute;
  top: 0;
  right: 0;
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
}

.actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}

.avatar-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--bg-3);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  transition: background 0.15s ease;
  overflow: hidden;
}

.avatar-initial {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
}

.login-link {
  font-size: 13.5px;
  color: var(--ink-2);
  padding: 0 4px;
}

.login-link:hover {
  color: var(--brand);
}

.avatar-btn:hover {
  background: #ececf1;
}

@media (max-width: 640px) {
  .header {
    background: rgba(255, 255, 255, 0.94);
  }

  /* 底部 Tab 栏已经承担导航，顶栏只留 Logo 和头像；发布交给右下角悬浮按钮 */
  .nav {
    display: none;
  }

  .back-btn {
    width: 32px;
    height: 32px;
    margin-left: -4px;
  }

  .publish-btn {
    display: none;
  }

  .inner {
    gap: 8px;
  }

  .mark {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    font-size: 15px;
  }

  .word {
    font-size: 16px;
  }

  .actions {
    gap: 8px;
  }

  .avatar-btn {
    width: 32px;
    height: 32px;
  }
}

@media (max-width: 560px) {
  .inner {
    gap: 10px;
  }

  .nav-item {
    padding: 0 9px;
    font-size: 13px;
  }

  .publish-btn span {
    display: none;
  }

  .publish-btn {
    width: 34px;
    padding: 0;
  }
}
</style>
