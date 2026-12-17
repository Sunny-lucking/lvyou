<script setup lang="ts">
import { onMounted, ref } from 'vue';
import {
  adminApi,
  type GuideRow,
  type NamedCount,
} from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();

const q = ref('');
const city = ref('');
const status = ref('');
const sort = ref('new');
const items = ref<GuideRow[]>([]);
const cities = ref<NamedCount[]>([]);
const total = ref(0);
const offset = ref(0);
const limit = 20;
const loading = ref(true);
const error = ref('');
const detail = ref<GuideDetail | null>(null);
const detailLoading = ref(false);

interface GuideDetail {
  id: string;
  title: string;
  excerpt?: string;
  content?: string;
  city?: string;
  scene?: string;
  cover?: string | null;
  images?: string[];
  tags?: string[];
  budget?: string;
  bestSeason?: string;
  duration?: string;
  author?: { name?: string } | null;
  stats?: Record<string, number>;
  status?: string;
  sourceUrl?: string | null;
  route?: { stops?: unknown[] } | null;
  createdAt?: string;
  updatedAt?: string;
}

function fmt(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await adminApi.guides({
      q: q.value.trim(),
      city: city.value,
      status: status.value,
      sort: sort.value,
      limit,
      offset: offset.value,
    });
    items.value = res.items;
    cities.value = res.cities;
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
    const res = await adminApi.guide(id);
    detail.value = res.guide as GuideDetail;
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
      <input v-model="q" class="ad-input grow" placeholder="搜索标题 / 城市 / 摘要" @keyup.enter="search" />
      <select v-model="city" class="ad-select" @change="search">
        <option value="">全部城市</option>
        <option v-for="c in cities" :key="c.name" :value="c.name">{{ c.name }} ({{ c.n }})</option>
      </select>
      <select v-model="status" class="ad-select" @change="search">
        <option value="">全部状态</option>
        <option value="published">已发布</option>
        <option value="draft">草稿</option>
      </select>
      <select v-model="sort" class="ad-select" @change="search">
        <option value="new">最新发布</option>
        <option value="hot">最受欢迎</option>
      </select>
      <button class="ad-btn primary" type="button" @click="search">查询</button>
    </div>

    <div v-if="error" class="ad-card ad-error">{{ error }}</div>
    <div v-else-if="loading" class="ad-loading">正在加载攻略列表…</div>
    <template v-else>
      <div class="ad-table" style="--cols: 2.2fr 0.7fr 1fr 0.9fr 0.9fr 1.2fr">
        <div class="ad-row ad-row-head">
          <div class="ad-cell">标题</div>
          <div class="ad-cell">城市</div>
          <div class="ad-cell">作者</div>
          <div class="ad-cell">浏览 / 赞</div>
          <div class="ad-cell">状态</div>
          <div class="ad-cell">发布时间</div>
        </div>
        <div
          v-for="g in items"
          :key="g.id"
          class="ad-row clickable"
          @click="openDetail(g.id)"
        >
          <div class="ad-cell no-label ad-main-title">
            <div class="ad-flex">
              <img v-if="g.cover" class="ad-thumb" :src="g.cover" alt="" />
              <span>{{ g.title }}</span>
            </div>
          </div>
          <div class="ad-cell" data-label="城市">{{ g.city }}</div>
          <div class="ad-cell" data-label="作者">{{ g.authorId || '系统' }}</div>
          <div class="ad-cell" data-label="数据">{{ g.stats?.views || 0 }} / {{ g.stats?.likes || 0 }}</div>
          <div class="ad-cell" data-label="状态"><span class="ad-pill" :class="{ ok: g.status === 'published' }">{{ g.status }}</span></div>
          <div class="ad-cell ad-muted" data-label="时间">{{ fmt(g.createdAt) }}</div>
        </div>
        <div v-if="!items.length" class="ad-empty">没有符合条件的攻略</div>
      </div>

      <div class="ad-pager">
        <span>共 {{ total }} 条 · 第 {{ Math.floor(offset / limit) + 1 }} / {{ Math.max(1, Math.ceil(total / limit)) }} 页</span>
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
      <span>{{ detail?.title || '攻略详情' }}</span>
      <button class="ad-btn" type="button" @click="detail = null">关闭</button>
    </div>
    <div v-if="detailLoading" class="ad-loading">加载中…</div>
    <div v-else-if="detail" class="ad-drawer-body">
      <img v-if="detail.cover" :src="detail.cover" alt="" style="width: 100%; border-radius: 12px; margin-bottom: 14px" />
      <div class="ad-detail-block">
        <div class="ad-detail-label">基本信息</div>
        {{ detail.city || '未标注' }} · {{ detail.scene || 'city' }} · {{ detail.author?.name || '系统/未知' }}
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">预算 / 时长 / 季节</div>
        {{ detail.budget || '—' }} · {{ detail.duration || '—' }} · {{ detail.bestSeason || '—' }}
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">标签</div>
        <span v-for="t in detail.tags || []" :key="t" class="ad-pill" style="margin-right: 5px">{{ t }}</span>
        <span v-if="!(detail.tags || []).length" class="ad-muted">—</span>
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">互动数据</div>
        浏览 {{ detail.stats?.views || 0 }} · 点赞 {{ detail.stats?.likes || 0 }} · 收藏 {{ detail.stats?.collects || 0 }}
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">路线站点</div>
        {{ detail.route?.stops?.length || 0 }} 个停靠点
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">摘要</div>
        <div class="ad-detail-text">{{ detail.excerpt || '—' }}</div>
      </div>
      <div class="ad-detail-block">
        <div class="ad-detail-label">正文（最多显示 2000 字）</div>
        <div class="ad-detail-text">{{ (detail.content || '').slice(0, 2000) || '—' }}</div>
      </div>
      <div class="ad-detail-block ad-small ad-muted">
        <div>ID：{{ detail.id }}</div>
        <div>创建：{{ fmt(detail.createdAt) }} · 更新：{{ fmt(detail.updatedAt) }}</div>
        <div v-if="detail.sourceUrl">来源：{{ detail.sourceUrl }}</div>
      </div>
    </div>
  </aside>
</template>
