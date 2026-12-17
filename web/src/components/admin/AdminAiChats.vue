<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { adminApi, type AiChatRow } from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();

const items = ref<AiChatRow[]>([]);
const total = ref(0);
const offset = ref(0);
const limit = 20;
const loading = ref(true);
const error = ref('');
const detail = ref<{
  chat: { id: string; title: string; userName: string; messages: { role: string; content: string }[] };
} | null>(null);
const detailLoading = ref(false);

function fmt(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await adminApi.aiChats({ limit, offset: offset.value });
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
    detail.value = await adminApi.aiChat(id);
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
    <div v-else-if="loading" class="ad-loading">正在加载 AI 对话…</div>
    <template v-else>
      <div class="ad-table" style="--cols: 2.2fr 1.2fr 0.7fr 1.2fr">
        <div class="ad-row ad-row-head">
          <div class="ad-cell">对话标题</div>
          <div class="ad-cell">用户</div>
          <div class="ad-cell">消息数</div>
          <div class="ad-cell">更新时间</div>
        </div>
        <div v-for="c in items" :key="c.id" class="ad-row clickable" @click="openDetail(c.id)">
          <div class="ad-cell ad-main-title" data-label="标题">{{ c.title }}</div>
          <div class="ad-cell" data-label="用户">{{ c.userName }}</div>
          <div class="ad-cell" data-label="消息数"><span class="ad-pill">{{ c.messageCount }}</span></div>
          <div class="ad-cell ad-muted" data-label="更新">{{ fmt(c.updatedAt) }}</div>
        </div>
        <div v-if="!items.length" class="ad-empty">暂无 AI 对话记录</div>
      </div>

      <div class="ad-pager">
        <span>共 {{ total }} 个对话</span>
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
      <span>{{ detail?.chat?.title || '对话详情' }}</span>
      <button class="ad-btn" type="button" @click="detail = null">关闭</button>
    </div>
    <div v-if="detailLoading" class="ad-loading">加载中…</div>
    <div v-else-if="detail" class="ad-drawer-body">
      <div class="ad-detail-block ad-muted">
        {{ detail.chat.userName }} · 最近 {{ detail.chat.messages.length }} 条（单条内容最多 1200 字）
      </div>
      <div
        v-for="(m, i) in detail.chat.messages"
        :key="i"
        class="ad-card"
        style="margin-bottom: 8px; padding: 10px 12px"
      >
        <div class="ad-small ad-muted">{{ m.role === 'user' ? '用户' : 'AI 助手' }}</div>
        <div class="ad-detail-text">{{ m.content }}</div>
      </div>
      <div v-if="!detail.chat.messages.length" class="ad-empty">暂无消息</div>
    </div>
  </aside>
</template>
