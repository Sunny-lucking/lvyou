<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { GuideSummary } from '@/types';
import GuideCard from '@/components/GuideCard.vue';
import DiscoverSwitch from '@/components/DiscoverSwitch.vue';
import AppIcon from '@/components/AppIcon.vue';
import { consumeBrowserBack, feedKey, homeFeed } from '@/stores/homeFeed';
import { auth } from '@/stores/auth';

const PAGE_SIZE = 12;

const route = useRoute();
const router = useRouter();

// 从详情页返回（浏览器后退 / 返回按钮）时，先用离开前的快照还原列表，
// 否则列表要重新拉第一页，页面高度不够，Vue Router 恢复滚动位置会被截断到顶部。
const restored =
  consumeBrowserBack() &&
  homeFeed.snapshot &&
  homeFeed.snapshot.key === feedKey(route.query.q, route.query.tag, route.query.sort)
    ? homeFeed.snapshot
    : null;

const items = ref<GuideSummary[]>(restored ? [...restored.items] : []);
const columnCount = ref(4);
const tags = ref<{ name: string; count: number }[]>(restored ? [...restored.tags] : []);
const loading = ref(!restored);
const loadingMore = ref(false);
const error = ref('');
const total = ref(restored?.total ?? 0);
const hasMore = ref(restored?.hasMore ?? false);
const refreshing = ref(false);
const pullDistance = ref(0);
const sentinel = ref<HTMLElement | null>(null);

const keyword = ref('');
const activeTag = ref('');
const sort = ref<'recommend' | 'hot' | 'new'>('recommend');
syncFromQuery();

const HOT = ['大理', '成都', '重庆夜景', '西湖', '青海湖'];

const hasFilter = computed(() => Boolean(keyword.value || activeTag.value));

/** 固定分配到各列：追加下一页时已有卡片不会因多列重新平衡而跳动 */
const feedColumns = computed(() => {
  const cols: GuideSummary[][] = Array.from({ length: columnCount.value }, () => []);
  items.value.forEach((g, i) => cols[i % columnCount.value].push(g));
  return cols;
});

function updateColumnCount() {
  const w = window.innerWidth;
  columnCount.value = w <= 860 ? 2 : w <= 1180 ? 3 : 4;
}

function syncFromQuery() {
  keyword.value = String(route.query.q || '');
  activeTag.value = String(route.query.tag || '');
  sort.value =
    route.query.sort === 'hot' ? 'hot' : route.query.sort === 'new' ? 'new' : 'recommend';
}

function filters() {
  return {
    q: keyword.value.trim() || undefined,
    tag: activeTag.value || undefined,
    sort: sort.value,
  };
}

/** reset=true 重新拉第一页；false 追加下一页 */
async function loadGuides(reset = true) {
  if (reset) {
    loading.value = true;
  } else {
    if (loadingMore.value || !hasMore.value) return;
    loadingMore.value = true;
  }
  error.value = '';

  try {
    const offset = reset ? 0 : items.value.length;
    const res = await api.guides({ ...filters(), limit: PAGE_SIZE, offset });
    total.value = res.total;
    hasMore.value = res.hasMore;

    items.value = reset ? res.items : [...items.value, ...res.items];
  } catch (err) {
    error.value = (err as Error).message;
    if (reset) items.value = [];
  } finally {
    loading.value = false;
    loadingMore.value = false;
    attachObserver();
  }
}

let observer: IntersectionObserver | null = null;

async function attachObserver() {
  await nextTick();
  observer?.disconnect();
  if (sentinel.value && hasMore.value) observer?.observe(sentinel.value);
}

/* ---------------- 下拉刷新（移动端） ---------------- */
let startY = 0;
let pulling = false;

function onTouchStart(e: TouchEvent) {
  if (window.scrollY > 0 || loading.value || refreshing.value) return;
  startY = e.touches[0]?.clientY ?? 0;
  pulling = true;
}

function onTouchMove(e: TouchEvent) {
  if (!pulling) return;
  const dy = (e.touches[0]?.clientY ?? 0) - startY;
  if (dy <= 0) {
    pullDistance.value = 0;
    return;
  }
  pullDistance.value = Math.min(84, dy * 0.45);
  if (dy > 10 && e.cancelable) e.preventDefault();
}

async function onTouchEnd() {
  if (!pulling) return;
  pulling = false;
  const reached = pullDistance.value >= 46;
  pullDistance.value = 0;
  if (!reached) return;
  refreshing.value = true;
  await loadGuides(true);
  const t = await api.tags().catch(() => null);
  if (t) tags.value = t.tags.slice(0, 10);
  refreshing.value = false;
}

function applyQuery(patch: Record<string, string | undefined>) {
  router.push({ path: '/', query: { ...route.query, ...patch } });
}

/** 搜索与标签点击是重要的兴趣信号；未登录时接口会忽略 */
function trackInterest(type: 'search' | 'tag', value: string) {
  if (!auth.user || !value) return;
  void api.trackEvent(type, value).catch(() => {});
}

function submitSearch() {
  const q = keyword.value.trim();
  trackInterest('search', q);
  applyQuery({ q: q || undefined });
}

function search(k: string) {
  keyword.value = '';
  trackInterest('search', k);
  applyQuery({ q: k, tag: undefined });
}

function pickTag(tag: string) {
  trackInterest('tag', tag);
  applyQuery({ tag: tag || undefined });
}

function setSort(v: 'recommend' | 'hot' | 'new') {
  applyQuery({ sort: v });
}

onMounted(async () => {
  updateColumnCount();
  window.addEventListener('resize', updateColumnCount);

  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((en) => en.isIntersecting)) loadGuides(false);
    },
    { rootMargin: '240px 0px' },
  );

  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', onTouchEnd);

  // 返回首页：列表已从快照同步还原，等列数布局更新完再滚回原来的位置，不再重新请求
  if (restored) {
    await nextTick();
    window.scrollTo({ top: restored.scrollY, behavior: 'instant' });
    attachObserver();
    return;
  }

  await loadGuides(true);

  try {
    const t = await api.tags();
    tags.value = t.tags.slice(0, 10);
  } catch {
    /* 标签加载失败不影响主列表 */
  }
});

onBeforeRouteLeave(() => {
  // 记录离开时的列表与滚动位置，供返回首页时还原
  if (items.value.length) {
    homeFeed.snapshot = {
      key: feedKey(route.query.q, route.query.tag, route.query.sort),
      items: items.value,
      total: total.value,
      hasMore: hasMore.value,
      tags: tags.value,
      scrollY: window.scrollY,
    };
  } else {
    homeFeed.snapshot = null;
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('resize', updateColumnCount);
  window.removeEventListener('touchstart', onTouchStart);
  window.removeEventListener('touchmove', onTouchMove);
  window.removeEventListener('touchend', onTouchEnd);
});

watch(
  () => route.query,
  () => {
    syncFromQuery();
    loadGuides(true);
  },
);
</script>

<template>
  <div class="page home">
    <!-- Hero -->
    <section class="hero">
      <span class="blob b1" aria-hidden="true" />
      <span class="blob b2" aria-hidden="true" />
      <div class="container hero-inner">
        <div class="hero-copy">
          <span class="eyebrow">培歌行 · 行天下</span>
          <h1>
            把每一次出发<br />
            <em>走成自己的攻略</em>
          </h1>
          <p class="lead">
            地图上看清路线、通行方式与时间；AI 助手把行程、交通和花费一次排明白。
          </p>
        </div>

        <div class="hero-side">
          <form class="search" role="search" @submit.prevent="submitSearch">
            <AppIcon name="search" :size="18" />
            <input
              v-model="keyword"
              type="search"
              placeholder="搜城市、玩法，比如「大理 骑行」"
              aria-label="搜索攻略"
            />
            <button class="btn btn-primary btn-sm" type="submit">搜索</button>
          </form>

          <div class="hot">
            <span class="hot-label">大家在搜</span>
            <button v-for="k in HOT" :key="k" class="hot-chip" type="button" @click="search(k)">
              {{ k }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 过滤条 -->
    <div class="container">
      <div class="filters">
        <div class="chips">
          <DiscoverSwitch active="guides" />
          <button class="chip" :class="{ active: !activeTag }" type="button" @click="pickTag('')">
            全部
          </button>

          <!-- 手机上把排序并进这一行，放在最前面，一眼能看到 -->
          <button
            class="chip sort-chip"
            :class="{ active: sort === 'recommend' }"
            type="button"
            @click="setSort('recommend')"
          >
            推荐
          </button>
          <button
            class="chip sort-chip"
            :class="{ active: sort === 'hot' }"
            type="button"
            @click="setSort('hot')"
          >
            最热
          </button>
          <button
            class="chip sort-chip"
            :class="{ active: sort === 'new' }"
            type="button"
            @click="setSort('new')"
          >
            最新
          </button>
          <span class="chip-sep" aria-hidden="true" />

          <button
            v-for="t in tags"
            :key="t.name"
            class="chip"
            :class="{ active: activeTag === t.name }"
            type="button"
            @click="pickTag(t.name)"
          >
            {{ t.name }}
            <span class="count">{{ t.count }}</span>
          </button>
        </div>

        <div class="sort">
          <button
            class="sort-btn"
            :class="{ on: sort === 'recommend' }"
            type="button"
            @click="setSort('recommend')"
          >
            推荐
          </button>
          <span class="sep" />
          <button class="sort-btn" :class="{ on: sort === 'hot' }" type="button" @click="setSort('hot')">
            最热
          </button>
          <span class="sep" />
          <button class="sort-btn" :class="{ on: sort === 'new' }" type="button" @click="setSort('new')">
            最新
          </button>
        </div>
      </div>

      <div v-if="hasFilter" class="result-bar">
        <span>找到 <strong>{{ total }}</strong> 篇相关攻略</span>
        <button class="clear" type="button" @click="applyQuery({ q: undefined, tag: undefined })">
          <AppIcon name="close" :size="13" /> 清除筛选
        </button>
      </div>

      <!-- 列表 -->
      <div v-if="loading" class="masonry">
        <div v-for="i in 8" :key="i" class="skeleton-card">
          <div class="skeleton" :style="{ aspectRatio: ['3/4', '4/5', '1/1'][i % 3] }" />
          <div class="skeleton line" style="width: 78%" />
          <div class="skeleton line" style="width: 52%" />
        </div>
      </div>

      <div v-else-if="error" class="state">
        <p>{{ error }}</p>
        <button class="btn btn-outline btn-sm" @click="loadGuides(true)">重试</button>
      </div>

      <div v-else-if="!items.length" class="state">
        <div class="state-emoji">🧭</div>
        <h3>没有找到相关攻略</h3>
        <p>换个关键词，或者成为第一个写这条线的人。</p>
        <RouterLink to="/publish" class="btn btn-primary btn-sm">
          <AppIcon name="plus" :size="14" /> 发布一篇
        </RouterLink>
      </div>

      <div v-else class="feed-grid" :style="{ '--cols': columnCount }">
        <div v-for="(col, ci) in feedColumns" :key="ci" class="feed-col">
          <GuideCard v-for="g in col" :key="g.id" :guide="g" />
        </div>
      </div>

      <!-- 滚动到底自动加载下一页 -->
      <div v-if="!loading && !error && items.length" ref="sentinel" class="sentinel">
        <span v-if="loadingMore" class="loading-text">
          <i class="spin" aria-hidden="true" />
          加载中…
        </span>
        <span v-else-if="hasMore" class="more-hint">继续下滑加载更多</span>
        <span v-else class="end-text">已经到底了 · 共 {{ total }} 篇</span>
      </div>
    </div>

    <!-- 下拉刷新指示器 -->
    <Transition name="fade">
      <div
        v-if="pullDistance > 0 || refreshing"
        class="pull-pill"
        :style="{
          transform: `translate(-50%, ${refreshing ? 8 : Math.max(-46, pullDistance - 40)}px)`,
          opacity: refreshing ? 1 : Math.min(1, pullDistance / 36),
        }"
      >
        <i v-if="refreshing" class="spin" aria-hidden="true" />
        <AppIcon v-else name="back" :size="13" class="pull-icon" :class="{ flipped: pullDistance >= 46 }" />
        {{ refreshing ? '正在刷新…' : pullDistance >= 46 ? '松开刷新' : '下拉刷新' }}
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.home {
  padding-bottom: 60px;
}

/* ---------------- Hero ---------------- */
.hero {
  position: relative;
  overflow: hidden;
  padding: 54px 0 46px;
  margin-bottom: 6px;
  background: linear-gradient(180deg, #fff6f8 0%, #fffdfd 62%, #ffffff 100%);
  border-bottom: 1px solid var(--line);
}

.blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(60px);
  opacity: 0.5;
  pointer-events: none;
}

.b1 {
  width: 380px;
  height: 380px;
  background: #ffc9d4;
  top: -180px;
  left: -80px;
}

.b2 {
  width: 320px;
  height: 320px;
  background: #ffe0c2;
  top: -120px;
  right: -60px;
}

.hero-inner {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 40px;
}

.hero-copy {
  max-width: 560px;
}

.eyebrow {
  display: inline-block;
  font-size: 11.5px;
  letter-spacing: 0.16em;
  font-weight: 700;
  color: var(--brand);
  opacity: 0.85;
}

.hero h1 {
  margin-top: 14px;
  font-size: 44px;
  line-height: 1.18;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--ink);
}

.hero h1 em {
  font-style: normal;
  color: var(--brand);
  background: linear-gradient(92deg, #ff2b4e, #ff7a4d);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

.lead {
  margin-top: 14px;
  font-size: 15px;
  color: var(--ink-3);
  max-width: 480px;
}

.hero-side {
  flex: none;
  width: 420px;
  padding-bottom: 4px;
}

.search {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 50px;
  padding: 0 8px 0 16px;
  background: #fff;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  box-shadow: var(--shadow-2);
  color: var(--ink-3);
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.search:focus-within {
  border-color: #ffb7c4;
  box-shadow: 0 10px 28px rgba(255, 43, 78, 0.14);
}

.search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 14px;
}

.search input::placeholder {
  color: var(--muted);
}

.hot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}

.hot-label {
  font-size: 12px;
  color: var(--muted);
}

.hot-chip {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.75);
  border: 1px solid #ffe0e6;
  color: #c9415e;
  font-size: 12px;
  transition: all 0.15s ease;
}

.hot-chip:hover {
  background: #fff;
  border-color: #ffb7c4;
}

/* ---------------- 过滤条 ---------------- */
.filters {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 0 14px;
  position: sticky;
  top: var(--header-h);
  z-index: 20;
  background: linear-gradient(180deg, #fff 72%, rgba(255, 255, 255, 0));
}

.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 2px;
}

.chips::-webkit-scrollbar {
  display: none;
}

.chip .count {
  font-size: 10.5px;
  opacity: 0.55;
  margin-left: 2px;
}

/* 排序 chip 与右侧排序控件二选一显示 */
.chip-sep {
  display: none;
  width: 1px;
  height: 14px;
  background: var(--line-2);
  flex: none;
  align-self: center;
}

.sort-chip {
  display: none;
}

/* 排序 chip 用浅红底，跟筛选 chip 区分开 */
.sort-chip.active {
  background: var(--brand-soft);
  color: var(--brand);
  font-weight: 600;
}

.sort {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.sort-btn {
  font-size: 13.5px;
  color: var(--ink-3);
  font-weight: 500;
  transition: color 0.15s ease;
}

.sort-btn.on {
  color: var(--ink);
  font-weight: 700;
}

.sep {
  width: 1px;
  height: 12px;
  background: var(--line-2);
}

/* 手机：隐藏右侧排序控件，改用 chips 行末尾的两个排序 chip */
@media (max-width: 640px) {
  .chip-sep,
  .sort-chip {
    display: inline-flex;
  }

  .sort-chip {
    height: 28px;
    padding: 0 10px;
    font-size: 12.5px;
  }

  .sort {
    display: none;
  }
}

.result-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  font-size: 13px;
  color: var(--ink-3);
}

.result-bar strong {
  color: var(--brand);
}

.clear {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12.5px;
  color: var(--ink-3);
}

.clear:hover {
  color: var(--brand);
}

/* ---------------- 骨架屏 ---------------- */
.skeleton-card {
  break-inside: avoid;
  margin-bottom: 16px;
}

.skeleton-card .line {
  height: 12px;
  margin-top: 10px;
  border-radius: 6px;
}

/* ---------------- 空状态 ---------------- */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 80px 0 100px;
  text-align: center;
  color: var(--ink-3);
}

.state h3 {
  font-size: 17px;
  color: var(--ink);
}

.state p {
  font-size: 13.5px;
}

.state-emoji {
  font-size: 40px;
}

/* ---------------- 瀑布流 ----------------
   固定列容器：新卡片直接进对应列，不触发多列重排，也不需要入场动画 */
.feed-grid {
  display: grid;
  grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr));
  align-items: start;
  gap: 16px;
}

.feed-col > * {
  display: block;
  margin-bottom: 16px;
}

@media (max-width: 860px) {
  .feed-grid {
    gap: 10px;
  }

  .feed-col > * {
    margin-bottom: 10px;
  }
}

@media (max-width: 980px) {
  .hero-inner {
    flex-direction: column;
    align-items: stretch;
    gap: 22px;
  }

  .hero-side {
    width: 100%;
  }

  .hero h1 {
    font-size: 34px;
  }

  .hero {
    padding: 36px 0 28px;
  }
}

/* ---------- 手机：像 App 首页，不要营销大标题 ---------- */
@media (max-width: 640px) {
  .hero {
    padding: 10px 0 12px;
    background: #fff;
    border-bottom: none;
  }

  .blob,
  .hero-copy,
  .hot {
    display: none;
  }

  .hero-inner {
    gap: 0;
  }

  .search {
    height: 40px;
    padding: 0 6px 0 14px;
    border: none;
    background: var(--bg-3);
    box-shadow: none;
  }

  .search:focus-within {
    box-shadow: 0 0 0 2px rgba(255, 43, 78, 0.14);
  }

  .search input {
    font-size: 16px;
  }

  .search .btn {
    height: 32px;
    border-radius: 999px;
    font-size: 13px;
  }

  .filters {
    position: sticky;
    top: var(--header-h);
    z-index: 20;
    padding: 10px 0 8px;
    margin: 0 -12px;
    padding-left: 12px;
    padding-right: 12px;
    background: #fff;
    border-bottom: 1px solid var(--line);
  }

  .chip {
    height: 30px;
    padding: 0 12px;
    font-size: 12.5px;
  }

  .sort-btn {
    font-size: 13px;
  }

  .result-bar {
    margin-top: 10px;
    padding: 8px 12px;
  }

  .masonry,
  .feed-grid {
    margin-top: 10px;
  }
}

/* ---------------- 滚动加载 / 下拉刷新 ---------------- */
.sentinel {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 58px;
  padding: 18px 0 calc(10px + env(safe-area-inset-bottom));
  font-size: 12.5px;
  color: var(--muted);
}

.loading-text {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.spin {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(255, 43, 78, 0.2);
  border-top-color: var(--brand);
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.more-hint {
  opacity: 0.7;
}

.end-text {
  opacity: 0.6;
}

.pull-pill {
  position: fixed;
  top: calc(var(--header-h) + 6px);
  left: 50%;
  z-index: 80;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(24, 24, 28, 0.9);
  color: #fff;
  font-size: 12.5px;
  pointer-events: none;
  backdrop-filter: blur(6px);
  transition: opacity 0.15s ease, transform 0.1s linear;
}

.pull-icon {
  transform: rotate(90deg);
  transition: transform 0.15s ease;
}

.pull-icon.flipped {
  transform: rotate(-90deg);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.18s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
