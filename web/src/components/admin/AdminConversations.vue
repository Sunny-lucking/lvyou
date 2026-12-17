<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { adminApi, type ConversationRow } from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();

const items = ref<ConversationRow[]>([]);
const total = ref(0);
const offset = ref(0);
const limit = 20;
const loading = ref(true);
const error = ref('');
const detail = ref<{
  conversation: { id: string; members: { id: string; name: string }[] };
  messages: {
    id: string;
    senderId: string;
    text: string;
    createdAt: string;
    audio?: { duration?: number };
    image?: unknown;
    sticker?: string;
  }[];
} | null>(null);
const detailLoading = ref(false);

function fmt(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

function nameOf(m: { id: string; name: string } | undefined) {
  return m?.name || m?.id || '未知用户';
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await adminApi.conversations({ limit, offset: offset.value });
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

async function openDetail(id: string) {
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await adminApi.conversation(id);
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
    <div v-if="error" class="ad-card ad-error">{{ error }}</div>
    <div v-else-if="loading" class="ad-loading">正在加载私信会话…</div>
    <template v-else>
      <div class="ad-table" style="--cols: 1.6fr 1.6fr 0.6fr 2fr 1.1fr">
        <div class="ad-row ad-row-head">
          <div class="ad-cell">用户 A</div>
          <div class="ad-cell">用户 B</div>
          <div class="ad-cell">消息数</div>
          <div class="ad-cell">最后一条</div>
          <div class="ad-cell">更新时间</div>
        </div>
        <div v-for="c in items" :key="c.id" class="ad-row clickable" @click="openDetail(c.id)">
          <div class="ad-cell ad-main-title" data-label="用户 A">{{ c.members?.[0]?.name || '未知用户' }}</div>
          <div class="ad-cell" data-label="用户 B">{{ c.members?.[1]?.name || '未知用户' }}</div>
          <div class="ad-cell" data-label="消息数"><span class="ad-pill">{{ c.messageCount }}</span></div>
          <div class="ad-cell wrap" data-label="最后一条">{{ c.lastText || '（图片/语音等消息）' }}</div>
          <div class="ad-cell ad-muted" data-label="更新">{{ fmt(c.lastAt || c.createdAt) }}</div>
        </div>
        <div v-if="!items.length" class="ad-empty">暂无私信会话</div>
      </div>

      <div class="ad-pager">
        <span>共 {{ total }} 个会话</span>
        <span class="ad-pager-btns">
          <button class="ad-btn" type="button" :disabled="offset === 0" @click="offset = Math.max(0, offset - limit); load()">上一页</button>
          <button class="ad-btn" type="button" :disabled="offset + limit >= total" @click="offset += limit; load()">下一页</button>
        </span>
      </div>
    </template>
  </section>

  <div v-if="detail || detailLoading" class="ad-drawer-mask" @click="detail = null" />
  <aside v-if="detail || detailLoading" class="ad-drawer">
    <div class="ad-drawer-head">
      <span>会话记录</span>
      <button class="ad-btn" type="button" @click="detail = null">关闭</button>
    </div>
    <div v-if="detailLoading" class="ad-loading">加载中…</div>
    <div v-else-if="detail" class="ad-drawer-body">
      <div class="ad-detail-block ad-muted">
        {{ detail.conversation.members.map(nameOf).join(' 与 ') }} · 共 {{ detail.messages.length }} 条（最多显示 50 条）
      </div>
      <div
        v-for="m in detail.messages"
        :key="m.id"
        class="ad-card"
        style="margin-bottom: 8px; padding: 10px 12px"
      >
        <div class="ad-small ad-muted">{{ m.senderId }} · {{ fmt(m.createdAt) }}</div>
        <div class="ad-detail-text">{{ m.text || (m.audio ? `语音 ${m.audio.duration || 0} 秒` : m.image ? '图片消息' : m.sticker || '') }}</div>
      </div>
      <div v-if="!detail.messages.length" class="ad-empty">暂无消息</div>
    </div>
  </aside>
</template>
