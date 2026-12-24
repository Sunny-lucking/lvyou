<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { adminApi, type CommentRow } from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();

const q = ref('');
const items = ref<CommentRow[]>([]);
const total = ref(0);
const offset = ref(0);
const limit = 20;
const loading = ref(true);
const error = ref('');

function fmt(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await adminApi.comments({ q: q.value.trim(), limit, offset: offset.value });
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

onMounted(load);
</script>

<template>
  <section class="ad-section">
    <div class="ad-toolbar">
      <input v-model="q" class="ad-input grow" placeholder="搜索评论内容" @keyup.enter="search" />
      <button class="ad-btn primary" type="button" @click="search">查询</button>
    </div>

    <div v-if="error" class="ad-card ad-error">{{ error }}</div>
    <div v-else-if="loading" class="ad-loading">正在加载评论…</div>
    <template v-else>
      <div class="ad-table" style="--cols: 2.4fr 1.2fr 1.2fr 0.5fr 1.1fr">
        <div class="ad-row ad-row-head">
          <div class="ad-cell">评论内容</div>
          <div class="ad-cell">所属攻略 / 景点</div>
          <div class="ad-cell">用户</div>
          <div class="ad-cell">图片</div>
          <div class="ad-cell">时间</div>
        </div>
        <div v-for="c in items" :key="c.id" class="ad-row">
          <div class="ad-cell no-label wrap ad-main-title">
            {{ c.text }}
            <span v-if="c.parentId" class="ad-pill" style="margin-left: 6px">回复</span>
            <span v-if="c.images?.length" class="ad-flex" style="margin-top: 5px">
              <img v-for="(img, i) in c.images.slice(0, 3)" :key="i" class="ad-thumb" :src="img" alt="" />
            </span>
          </div>
          <div class="ad-cell" data-label="所属">{{ c.guideTitle }}</div>
          <div class="ad-cell" data-label="用户">{{ c.userName }}</div>
          <div class="ad-cell" data-label="图片">{{ c.images?.length || 0 }}</div>
          <div class="ad-cell ad-muted" data-label="时间">{{ fmt(c.createdAt) }}</div>
        </div>
        <div v-if="!items.length" class="ad-empty">暂无评论</div>
      </div>

      <div class="ad-pager">
        <span>共 {{ total }} 条评论</span>
        <span class="ad-pager-btns">
          <button class="ad-btn" type="button" :disabled="offset === 0" @click="offset = Math.max(0, offset - limit); load()">上一页</button>
          <button class="ad-btn" type="button" :disabled="offset + limit >= total" @click="offset += limit; load()">下一页</button>
        </span>
      </div>
    </template>
  </section>
</template>
