<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { adminApi, type UserRow } from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();

const q = ref('');
const items = ref<UserRow[]>([]);
const total = ref(0);
const offset = ref(0);
const limit = 20;
const loading = ref(true);
const error = ref('');
const detail = ref<{
  user: { id: string; name: string; email?: string | null; bio?: string; createdAt?: string; system?: boolean };
  guides: { id: string; title: string; city: string; created_at: string }[];
  followers: { id: string; name: string }[];
} | null>(null);
const detailLoading = ref(false);

function fmt(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('zh-CN');
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await adminApi.users({ q: q.value.trim(), limit, offset: offset.value });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status === 401) emit('unauthorized');
    else error.value = e.message;
  } finally {
    loading.value = false;
  }
}

function search() {
  offset.value = 0;
  load();
}

function prev() {
  offset.value = Math.max(0, offset.value - limit);
  load();
}

function next() {
  if (offset.value + limit < total.value) {
    offset.value += limit;
    load();
  }
}

async function openDetail(id: string) {
  detailLoading.value = true;
  detail.value = null;
  try {
    const res = await adminApi.user(id);
    detail.value = res;
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status === 401) emit('unauthorized');
    else error.value = e.message;
  } finally {
    detailLoading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="ad-section">
    <div class="ad-toolbar">
      <input v-model="q" class="ad-input grow" placeholder="搜索昵称 / 邮箱 / ID" @keyup.enter="search" />
      <button class="ad-btn primary" type="button" @click="search">查询</button>
    </div>

    <div v-if="error" class="ad-card ad-error">{{ error }}</div>
    <div v-else-if="loading" class="ad-loading">正在加载用户列表…</div>
    <template v-else>
      <div class="ad-table" style="--cols: 1.8fr 1.6fr 0.7fr 0.7fr 0.7fr 1fr">
        <div class="ad-row ad-row-head">
          <div class="ad-cell">用户</div>
          <div class="ad-cell">邮箱</div>
          <div class="ad-cell">攻略</div>
          <div class="ad-cell">粉丝</div>
          <div class="ad-cell">收藏 / 关注</div>
          <div class="ad-cell">注册时间</div>
        </div>
        <div v-for="u in items" :key="u.id" class="ad-row clickable" @click="openDetail(u.id)">
          <div class="ad-cell no-label ad-main-title">
            <div class="ad-flex">
              <img v-if="u.avatar" class="ad-avatar" :src="u.avatar" alt="" />
              <span
                v-else
                class="ad-avatar"
                :style="{ background: u.avatarColor || '#ff2b4e', color: '#fff', display: 'grid', placeItems: 'center', fontSize: '12px' }"
              >{{ u.name.slice(0, 1) }}</span>
              <span>{{ u.name }}</span>
              <span v-if="u.system" class="ad-pill">示例</span>
            </div>
          </div>
          <div class="ad-cell" data-label="邮箱">{{ u.email || '—' }}</div>
          <div class="ad-cell" data-label="攻略">{{ u.guideCount }}</div>
          <div class="ad-cell" data-label="粉丝">{{ u.followersCount }}</div>
          <div class="ad-cell" data-label="互动">{{ u.favoritesCount }} / {{ u.followingCount }}</div>
          <div class="ad-cell ad-muted" data-label="注册">{{ fmt(u.createdAt) }}</div>
        </div>
        <div v-if="!items.length" class="ad-empty">没有符合条件的用户</div>
      </div>

      <div class="ad-pager">
        <span>共 {{ total }} 位用户</span>
        <span class="ad-pager-btns">
          <button class="ad-btn" type="button" :disabled="offset === 0" @click="prev">上一页</button>
          <button class="ad-btn" type="button" :disabled="offset + limit >= total" @click="next">下一页</button>
        </span>
      </div>
    </template>
  </section>

  <div v-if="detail || detailLoading" class="ad-drawer-mask" @click="detail = null" />
  <aside v-if="detail || detailLoading" class="ad-drawer">
    <div class="ad-drawer-head">
      <span>{{ detail?.user?.name || '用户详情' }}</span>
      <button class="ad-btn" type="button" @click="detail = null">关闭</button>
    </div>
    <div v-if="detailLoading" class="ad-loading">加载中…</div>
    <div v-else-if="detail" class="ad-drawer-body">
      <div class="ad-detail-block">
        <div class="ad-detail-label">邮箱 / ID</div>
        {{ detail.user.email || '无邮箱' }}<br />
        <span class="ad-mono">{{ detail.user.id }}</span>
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">简介</div>
        {{ detail.user.bio || '—' }}
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">注册时间</div>
        {{ fmt(detail.user.createdAt) }}
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">发布的攻略（{{ detail.guides.length }}）</div>
        <div v-for="g in detail.guides" :key="g.id" class="ad-feed-item">
          <RouterLink :to="`/guide/${g.id}`" class="ad-main-title">{{ g.title }}</RouterLink>
          <div class="ad-small ad-muted">{{ g.city }} · {{ fmt(g.created_at) }}</div>
        </div>
        <div v-if="!detail.guides.length" class="ad-small ad-muted">暂无</div>
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">粉丝（{{ detail.followers.length }}）</div>
        <span v-for="f in detail.followers" :key="f.id" class="ad-pill" style="margin-right: 5px">{{ f.name }}</span>
        <span v-if="!detail.followers.length" class="ad-muted">暂无</span>
      </div>
    </div>
  </aside>
</template>
