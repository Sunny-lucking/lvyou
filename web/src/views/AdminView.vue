<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { adminApi, getAdminToken, setAdminToken, type AdminConfig } from '@/api/admin';
import AdminOverview from '@/components/admin/AdminOverview.vue';
import AdminGuides from '@/components/admin/AdminGuides.vue';
import AdminUsers from '@/components/admin/AdminUsers.vue';
import AdminComments from '@/components/admin/AdminComments.vue';
import AdminConversations from '@/components/admin/AdminConversations.vue';
import AdminAiChats from '@/components/admin/AdminAiChats.vue';
import AdminSystem from '@/components/admin/AdminSystem.vue';
import '@/styles/admin.css';

const route = useRoute();
const router = useRouter();

const tabs = [
  { key: 'overview', label: '数据总览' },
  { key: 'guides', label: '攻略' },
  { key: 'users', label: '用户' },
  { key: 'comments', label: '评论' },
  { key: 'messages', label: '私信' },
  { key: 'ai', label: 'AI 对话' },
  { key: 'system', label: '系统' },
];

const checking = ref(true);
const config = ref<AdminConfig | null>(null);
const token = ref(getAdminToken());
const password = ref('');
const error = ref('');
const submitting = ref(false);
const refreshKey = ref(0);
const toast = ref('');

const tab = computed(() => {
  const value = String(route.query.tab || 'overview');
  return tabs.some((t) => t.key === value) ? value : 'overview';
});

const currentTitle = computed(() => tabs.find((t) => t.key === tab.value)?.label || '数据总览');

const panels: Record<string, unknown> = {
  overview: AdminOverview,
  guides: AdminGuides,
  users: AdminUsers,
  comments: AdminComments,
  messages: AdminConversations,
  ai: AdminAiChats,
  system: AdminSystem,
};
const panel = computed(() => panels[tab.value]);

function switchTab(key: string) {
  if (key === tab.value) return;
  router.replace({ path: '/admin', query: { tab: key } });
}

function showToast(msg: string) {
  toast.value = msg;
  window.setTimeout(() => {
    if (toast.value === msg) toast.value = '';
  }, 1800);
}

async function login() {
  if (!password.value || submitting.value) return;
  submitting.value = true;
  error.value = '';
  try {
    const res = await adminApi.login(password.value);
    setAdminToken(res.token);
    token.value = res.token;
    password.value = '';
    refreshKey.value += 1;
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    submitting.value = false;
  }
}

function logout() {
  setAdminToken('');
  token.value = '';
  password.value = '';
  showToast('已退出后台');
}

function onUnauthorized() {
  setAdminToken('');
  token.value = '';
  error.value = '管理员登录已过期，请重新输入密码';
}

function refresh() {
  refreshKey.value += 1;
  showToast('数据已刷新');
}

onMounted(async () => {
  try {
    config.value = await adminApi.config();
  } catch (err) {
    error.value = `无法连接后台服务：${(err as Error).message}`;
  } finally {
    checking.value = false;
  }
});
</script>

<template>
  <div v-if="checking" class="ad-login-wrap">
    <div class="ad-loading">正在检查后台服务…</div>
  </div>

  <div v-else-if="config && !config.enabled" class="ad-login-wrap">
    <div class="ad-login-card">
      <div class="ad-login-title">后台尚未启用</div>
      <p class="ad-login-desc">
        为避免数据暴露，需要在服务端设置管理员密码后才能访问数据后台。
      </p>
      <div class="ad-hint">
        在仓库根目录的 <b>.env</b> 中增加一行：<br />
        <code>ADMIN_PASSWORD=你自己的强密码</code><br />
        然后重启后端服务（<code>npm run dev</code> 或 <code>npm start</code>）即可。
      </div>
      <p style="margin-top: 16px"><RouterLink to="/" class="ad-small ad-muted">← 返回站点</RouterLink></p>
    </div>
  </div>

  <div v-else-if="!token" class="ad-login-wrap">
    <div class="ad-login-card">
      <div class="ad-login-title">培歌行 · 数据后台</div>
      <p class="ad-login-desc">只读数据看板，输入管理员密码后查看全站运营数据。</p>
      <form @submit.prevent="login">
        <div class="ad-field">
          <label for="admin-password">管理员密码</label>
          <input
            id="admin-password"
            v-model="password"
            class="ad-input"
            type="password"
            autocomplete="current-password"
            placeholder="请输入 ADMIN_PASSWORD"
            autofocus
          />
        </div>
        <div v-if="error" class="ad-error">{{ error }}</div>
        <button class="ad-btn primary" style="width: 100%; height: 42px" type="submit" :disabled="submitting">
          {{ submitting ? '登录中…' : '进入后台' }}
        </button>
      </form>
      <p style="margin-top: 16px"><RouterLink to="/" class="ad-small ad-muted">← 返回站点</RouterLink></p>
    </div>
  </div>

  <div v-else class="ad-shell">
    <aside class="ad-side">
      <div class="ad-brand">
        <div class="ad-brand-title">培歌行 · 数据中心</div>
        <div class="ad-brand-sub">ADMIN CONSOLE</div>
      </div>
      <nav class="ad-nav">
        <button
          v-for="item in tabs"
          :key="item.key"
          class="ad-nav-item"
          :class="{ active: item.key === tab }"
          type="button"
          @click="switchTab(item.key)"
        >
          <span class="ad-nav-dot" />
          {{ item.label }}
        </button>
      </nav>
      <div class="ad-side-foot">
        只读看板 · 数据来自 MySQL<br />
        登录有效期 {{ config?.sessionHours || 12 }} 小时
      </div>
    </aside>

    <div class="ad-main">
      <header class="ad-top">
        <div class="ad-top-title">
          {{ currentTitle }}
          <span class="ad-top-sub">全站数据概览与管理</span>
        </div>
        <div class="ad-top-actions">
          <button class="ad-btn" type="button" @click="refresh">刷新</button>
          <button class="ad-btn" type="button" @click="logout">退出</button>
        </div>
      </header>

      <main class="ad-content">
        <component :is="panel" :key="`${tab}-${refreshKey}`" @unauthorized="onUnauthorized" />
      </main>
    </div>

    <div v-if="toast" class="ad-toast">{{ toast }}</div>
  </div>
</template>
