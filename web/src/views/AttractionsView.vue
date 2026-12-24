<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { Attraction, AttractionFacets } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import CoverArt from '@/components/CoverArt.vue';
import DiscoverSwitch from '@/components/DiscoverSwitch.vue';
import AttractionMap from '@/components/AttractionMap.vue';

const PAGE_SIZE = 24;
const route = useRoute();
const router = useRouter();

const items = ref<Attraction[]>([]);
const facets = ref<AttractionFacets | null>(null);
const total = ref(0);
const hasMore = ref(false);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');
const onlineNotice = ref('');
const viewMode = ref<'list' | 'map'>('list');
const filterOpen = ref(false);
const activeId = ref('');
const selected = ref<Attraction | null>(null);
const sentinel = ref<HTMLElement | null>(null);

const keyword = ref('');
const province = ref('');
const city = ref('');
const category = ref('');
const level = ref('');
const sort = ref<'heat' | 'rating' | 'name'>('heat');

const HOT = ['九寨沟', '故宫', '西湖', '大理', '丽江古城', '兵马俑', '黄山'];

const QUICK_CATEGORIES = [
  { key: '', label: '全部' },
  { key: '5A', label: '5A 景区', isLevel: true },
  { key: '4A', label: '4A 景区', isLevel: true },
  { key: 'scenic', label: '自然风光' },
  { key: 'ancient', label: '古镇村落' },
  { key: 'museum', label: '博物馆' },
  { key: 'temple', label: '寺庙道观' },
  { key: 'park', label: '公园绿地' },
];

const hasFilter = computed(() => Boolean(keyword.value || province.value || city.value || category.value || level.value));

const citiesOfProvince = computed(() =>
  (facets.value?.cities || []).filter((c) => !province.value || c.province === province.value),
);

function syncFromQuery() {
  keyword.value = String(route.query.q || '');
  province.value = String(route.query.province || '');
  city.value = String(route.query.city || '');
  category.value = String(route.query.category || '');
  level.value = String(route.query.level || '');
  sort.value = (['heat', 'rating', 'name'].includes(String(route.query.sort))
    ? String(route.query.sort)
    : 'heat') as typeof sort.value;
}

let skipRouteWatch = false;
function applyQuery(patch: Record<string, string | undefined>, reset = true) {
  const q: Record<string, string> = {};
  const merged = {
    q: keyword.value, province: province.value, city: city.value,
    category: category.value, level: level.value, sort: sort.value,
    ...patch,
  };
  for (const [k, v] of Object.entries(merged)) {
    if (v && !(k === 'sort' && v === 'heat')) q[k] = v;
  }
  skipRouteWatch = true;
  router.replace({ path: '/attractions', query: q });
  syncFromQuery();
  if (reset) load(true);
  nextTick(() => { skipRouteWatch = false; });
}

function params(offset: number) {
  return {
    q: keyword.value.trim() || undefined,
    province: province.value || undefined,
    city: city.value || undefined,
    category: category.value || undefined,
    level: level.value || undefined,
    sort: sort.value,
    limit: viewMode.value === 'map' ? 180 : PAGE_SIZE,
    offset,
  };
}

async function load(reset = true) {
  if (reset) {
    loading.value = true;
    onlineNotice.value = '';
  } else {
    if (loadingMore.value || !hasMore.value) return;
    loadingMore.value = true;
  }
  error.value = '';
  try {
    const res = await api.attractions(params(reset ? 0 : items.value.length));
    items.value = reset ? res.items : [...items.value, ...res.items];
    total.value = res.total;
    hasMore.value = res.hasMore;
    if (reset && !res.items.length && keyword.value.trim()) {
      // 本地库没有命中时，走高德在线补搜
      const online = await api.attractionSearch(keyword.value.trim(), city.value || undefined);
      if (online.items.length) {
        items.value = online.items;
        total.value = online.items.length;
        onlineNotice.value = `本地库暂未收录，已为你在线搜索到 ${online.items.length} 个结果`;
      }
    }
    if (!selected.value || !items.value.some((a) => a.id === selected.value?.id)) {
      selected.value = items.value[0] || null;
      activeId.value = selected.value?.id || '';
    }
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
  observer = new IntersectionObserver(
    ([entry]) => { if (entry?.isIntersecting) load(false); },
    { rootMargin: '240px' },
  );
  if (sentinel.value && hasMore.value && viewMode.value === 'list') observer.observe(sentinel.value);
}

function pickQuick(c: (typeof QUICK_CATEGORIES)[number]) {
  if (c.isLevel) applyQuery({ level: level.value === c.key ? undefined : c.key });
  else applyQuery({ category: category.value === c.key ? undefined : c.key });
}

function pickProvince(name: string) {
  applyQuery({ province: province.value === name ? undefined : name, city: undefined });
}

function pickCity(name: string) {
  applyQuery({ city: city.value === name ? undefined : name });
}

function setSort(v: typeof sort.value) {
  applyQuery({ sort: v });
}

function submitSearch() {
  applyQuery({ q: keyword.value.trim() || undefined });
}

function selectAttraction(id: string) {
  activeId.value = id;
  const found = items.value.find((a) => a.id === id);
  if (found) selected.value = found;
  const node = document.getElementById(`at-${id}`);
  node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

const isDesktop = ref(false);
function updateViewport() {
  isDesktop.value = window.innerWidth >= 1000;
}

onMounted(() => {
  updateViewport();
  window.addEventListener('resize', updateViewport);
  syncFromQuery();
  api.attractionFacets().then((f) => { facets.value = f; }).catch(() => {});
  load(true);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewport);
  observer?.disconnect();
});
watch(() => route.fullPath, () => {
  if (skipRouteWatch) return;
  syncFromQuery();
  load(true);
});
watch(viewMode, () => {
  if (isDesktop.value) return;
  load(true);
});
</script>

<template>
  <div class="page home attractions-page">
    <!-- Hero：与攻略页共用视觉语言 -->
    <section class="hero">
      <span class="blob b1" aria-hidden="true" />
      <span class="blob b2" aria-hidden="true" />
      <div class="container hero-inner">
        <div class="hero-copy">
          <span class="eyebrow">培歌行 · 行天下</span>
          <h1>
            国内景点<br />
            <em>一页看遍</em>
          </h1>
          <p class="lead">
            从名山大川到街巷古镇，按省份、等级和主题找想去的地方，和攻略、足迹连成一线。
          </p>
        </div>
        <div class="hero-side">
          <form class="search" role="search" @submit.prevent="submitSearch">
            <AppIcon name="search" :size="18" />
            <input
              v-model="keyword"
              type="search"
              placeholder="搜景点、城市，比如「九寨沟」"
              aria-label="搜索景点"
            />
            <button class="btn btn-primary btn-sm" type="submit">搜索</button>
          </form>
          <div class="hot">
            <span class="hot-label">大家在搜</span>
            <button v-for="k in HOT" :key="k" class="hot-chip" type="button" @click="applyQuery({ q: k })">
              {{ k }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <div class="container">
      <!-- 筛选条：攻略/景点切换就在最左边，零额外高度 -->
      <div class="filters">
        <div class="chips">
          <DiscoverSwitch active="attractions" />
          <button
            v-for="c in QUICK_CATEGORIES"
            :key="c.key || 'all'"
            class="chip"
            :class="{ active: c.isLevel ? level === c.key : !level && category === c.key }"
            type="button"
            @click="pickQuick(c)"
          >
            {{ c.label }}
          </button>
          <button class="chip" :class="{ active: filterOpen || Boolean(province || city) }" type="button" @click="filterOpen = !filterOpen">
            筛选 <AppIcon name="chevron" :size="12" />
          </button>
        </div>
        <div class="sort">
          <button class="sort-btn" :class="{ on: sort === 'heat' }" type="button" @click="setSort('heat')">热度</button>
          <span class="sep" />
          <button class="sort-btn" :class="{ on: sort === 'rating' }" type="button" @click="setSort('rating')">评分</button>
          <span class="sep" />
          <button class="sort-btn" :class="{ on: sort === 'name' }" type="button" @click="setSort('name')">名称</button>
        </div>
        <button
          v-if="!isDesktop"
          class="chip view-chip"
          :class="{ active: viewMode === 'map' }"
          type="button"
          @click="viewMode = viewMode === 'map' ? 'list' : 'map'"
        >
          <AppIcon name="pin" :size="13" /> {{ viewMode === 'map' ? '列表' : '地图' }}
        </button>
      </div>

      <!-- 展开的省市筛选面板 -->
      <div v-if="filterOpen" class="filter-panel">
        <div class="fp-col">
          <p class="fp-title">省份</p>
          <div class="fp-options">
            <button class="fp-opt" :class="{ on: !province }" type="button" @click="pickProvince('')">全部</button>
            <button
              v-for="p in facets?.provinces || []"
              :key="p.name"
              class="fp-opt"
              :class="{ on: province === p.name }"
              type="button"
              @click="pickProvince(p.name)"
            >
              {{ p.name }} <span>{{ p.count }}</span>
            </button>
          </div>
        </div>
        <div class="fp-col">
          <p class="fp-title">城市</p>
          <div class="fp-options">
            <button class="fp-opt" :class="{ on: !city }" type="button" @click="pickCity('')">全部</button>
            <button
              v-for="c in citiesOfProvince"
              :key="c.province + c.name"
              class="fp-opt"
              :class="{ on: city === c.name }"
              type="button"
              @click="pickCity(c.name)"
            >
              {{ c.name }} <span>{{ c.count }}</span>
            </button>
          </div>
        </div>
      </div>

      <div class="result-bar">
        <span v-if="onlineNotice">{{ onlineNotice }}</span>
        <span v-else>共 <strong>{{ total }}</strong> 个景点{{ province ? ` · ${province}` : '' }}{{ city ? ` · ${city}` : '' }}</span>
        <button v-if="hasFilter" class="clear" type="button" @click="applyQuery({ q: undefined, province: undefined, city: undefined, category: undefined, level: undefined })">
          <AppIcon name="close" :size="13" /> 清除筛选
        </button>
      </div>

      <!-- 桌面端左右分栏；移动端列表 / 地图切换 -->
      <div class="content" :class="{ 'is-map': viewMode === 'map' }">
        <div v-if="loading" class="skeletons">
          <div v-for="i in 6" :key="i" class="skeleton-row">
            <div class="skeleton thumb" />
            <div class="skeleton-bar">
              <div class="skeleton line" style="width: 72%" />
              <div class="skeleton line" style="width: 48%" />
            </div>
          </div>
        </div>

        <div v-else-if="error" class="state">
          <p>{{ error }}</p>
          <button class="btn btn-outline btn-sm" @click="load(true)">重试</button>
        </div>

        <div v-else-if="!items.length" class="state">
          <p>没有找到匹配的景点</p>
          <button class="btn btn-outline btn-sm" @click="applyQuery({ q: undefined, province: undefined, city: undefined, category: undefined, level: undefined })">
            看看全部景点
          </button>
        </div>

        <template v-else>
          <div v-show="isDesktop || viewMode === 'list'" class="list-pane">
            <RouterLink
              v-for="a in items"
              :id="`at-${a.id}`"
              :key="a.id"
              :to="`/attractions/${a.id}`"
              class="attraction-card"
              :class="{ 'is-active': activeId === a.id }"
              @mouseenter="activeId = a.id"
            >
              <span class="ac-cover">
                <img v-if="a.cover" :src="a.cover" :alt="a.name" loading="lazy" @error="($event.target as HTMLImageElement).style.display='none'" />
                <CoverArt v-else :seed="a.id" :scene="a.category" :ratio="1" />
              </span>
              <span class="ac-body">
                <span class="ac-title">
                  {{ a.name }}
                  <i v-if="a.level" class="ac-level">{{ a.level }}</i>
                  <i v-if="a.online" class="ac-online">在线</i>
                </span>
                <span class="ac-meta">
                  {{ [a.province, a.city === a.province ? '' : a.city, a.categoryLabel].filter(Boolean).join(' · ') }}
                  <template v-if="a.rating"> · <b>{{ a.rating }}</b> 分</template>
                </span>
                <span class="ac-foot">
                  <span v-if="a.guideCount">{{ a.guideCount }} 篇相关攻略</span>
                  <span v-else>{{ a.district || a.address || '点击查看景点详情' }}</span>
                  <AppIcon name="arrow" :size="13" />
                </span>
              </span>
            </RouterLink>

            <div v-if="!loadingMore && hasMore" ref="sentinel" class="sentinel">继续下滑加载更多</div>
            <div v-else-if="!hasMore" class="sentinel end">已显示全部 {{ total }} 个景点</div>
          </div>

          <div v-show="isDesktop || viewMode === 'map'" class="map-pane">
            <AttractionMap :items="items" :active-id="activeId" @select="selectAttraction" />
            <RouterLink v-if="!isDesktop && viewMode === 'map' && selected" :to="`/attractions/${selected.id}`" class="map-card">
              <span class="mc-cover">
                <img v-if="selected.cover" :src="selected.cover" :alt="selected.name" />
                <CoverArt v-else :seed="selected.id" :scene="selected.category" :ratio="1" />
              </span>
              <span class="mc-body">
                <strong>{{ selected.name }} <i v-if="selected.level">{{ selected.level }}</i></strong>
                <small>{{ selected.province }} · {{ selected.city }} · {{ selected.categoryLabel }}</small>
              </span>
              <AppIcon name="arrow" :size="15" />
            </RouterLink>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Hero 复用攻略页视觉：样式独立于此，避免依赖 HomeView 的 scoped 作用域 */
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
.b1 { width: 380px; height: 380px; background: #ffc9d4; top: -180px; left: -80px; }
.b2 { width: 320px; height: 320px; background: #ffe0c2; top: -120px; right: -60px; }
.hero-inner {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 40px;
}
.hero-copy { max-width: 560px; }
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
.lead { margin-top: 14px; font-size: 15px; color: var(--ink-3); max-width: 480px; }
.hero-side { flex: none; width: 420px; padding-bottom: 4px; }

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
  color: var(--ink);
}
.search input::placeholder { color: var(--muted); }

.hot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}
.hot-label { font-size: 12px; color: var(--muted); }
.hot-chip {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.75);
  border: 1px solid #ffe0e6;
  color: #c9415e;
  font-size: 12px;
  transition: all 0.15s ease;
}
.hot-chip:hover { background: #fff; border-color: #ffb7c4; }

.hero { padding-bottom: 36px; }

@media (max-width: 980px) {
  .hero-inner { flex-direction: column; align-items: stretch; gap: 22px; }
  .hero-side { width: 100%; }
  .hero h1 { font-size: 34px; }
  .hero { padding: 36px 0 28px; }
}

@media (max-width: 640px) {
  .hero { padding: 10px 0 4px; background: #fff; border-bottom: none; }
  .blob, .hero-copy, .hot { display: none; }
  .hero-inner { gap: 0; }
  .search {
    height: 40px;
    padding: 0 6px 0 14px;
    border: none;
    background: var(--bg-3);
    box-shadow: none;
  }
  .search:focus-within { box-shadow: 0 0 0 2px rgba(255, 43, 78, 0.14); }
  .search input { font-size: 16px; }
  .search .btn { height: 32px; border-radius: 999px; font-size: 13px; }
}

.filters {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 0 14px;
  position: sticky;
  top: var(--header-h);
  z-index: 20;
  background: linear-gradient(180deg, #fff 76%, rgba(255, 255, 255, 0));
}

.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 2px;
  flex: 1;
  min-width: 0;
}

.chips::-webkit-scrollbar { display: none; }

.view-chip { flex: none; background: var(--brand-soft); color: var(--brand); }
.view-chip.active { background: var(--brand); color: #fff; }

.sort { display: flex; align-items: center; gap: 10px; flex: none; }
.sort-btn { font-size: 13.5px; color: var(--ink-3); font-weight: 500; }
.sort-btn.on { color: var(--ink); font-weight: 700; }
.sep { width: 1px; height: 12px; background: var(--line-2); }

.filter-panel {
  display: flex;
  gap: 24px;
  padding: 14px 16px;
  margin-bottom: 8px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #fff;
}

.fp-col { flex: 1; min-width: 0; }
.fp-title { margin: 0 0 8px; font-size: 12px; color: var(--ink-3); font-weight: 600; }
.fp-options { display: flex; flex-wrap: wrap; gap: 6px; max-height: 180px; overflow-y: auto; }

.fp-opt {
  border: 1px solid var(--line-2);
  background: var(--bg-3);
  color: var(--ink-2);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.fp-opt span { opacity: 0.55; margin-left: 3px; }
.fp-opt.on { background: var(--brand); border-color: var(--brand); color: #fff; }

.result-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  color: var(--ink-3);
  padding: 4px 0 12px;
}
.result-bar strong { color: var(--ink); }
.clear { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--brand); }

.content { display: flex; gap: 20px; align-items: flex-start; }
.list-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.map-pane { display: none; }

.attraction-card {
  display: flex;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #fff;
  text-decoration: none;
  color: inherit;
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.attraction-card:hover,
.attraction-card.is-active { border-color: var(--brand); transform: translateY(-1px); }

.ac-cover {
  flex: none;
  width: 84px;
  height: 84px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--bg-3);
}
.ac-cover img { width: 100%; height: 100%; object-fit: cover; }

.ac-body { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 5px; }
.ac-title { font-size: 15px; font-weight: 700; color: var(--ink); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ac-level { font-style: normal; font-size: 10.5px; padding: 1px 5px; border-radius: 4px; background: var(--brand-soft); color: var(--brand); font-weight: 700; }
.ac-online { font-style: normal; font-size: 10px; padding: 1px 5px; border-radius: 4px; background: var(--bg-3); color: var(--ink-3); }
.ac-meta { font-size: 12px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ac-meta b { color: #e8912b; }
.ac-foot { font-size: 11.5px; color: var(--ink-3); display: flex; align-items: center; justify-content: space-between; gap: 8px; }

.skeletons { width: 100%; display: flex; flex-direction: column; gap: 10px; }
.skeleton-row { display: flex; gap: 12px; padding: 10px; border: 1px solid var(--line); border-radius: 14px; }
.skeleton.thumb { width: 84px; height: 84px; border-radius: 10px; }
.skeleton-bar { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 10px; }
.skeleton.line { height: 12px; border-radius: 6px; }
.sentinel { text-align: center; padding: 18px 0 4px; font-size: 12px; color: var(--ink-3); }
.sentinel.end { color: var(--ink-3); opacity: 0.7; }
.state { padding: 60px 20px; text-align: center; color: var(--ink-3); font-size: 13.5px; }

.map-card {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px;
  border-radius: 14px;
  background: #fff;
  color: inherit;
  text-decoration: none;
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.18);
}
.mc-cover { width: 48px; height: 48px; border-radius: 8px; overflow: hidden; flex: none; }
.mc-cover img { width: 100%; height: 100%; object-fit: cover; }
.mc-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.mc-body strong { font-size: 14px; }
.mc-body i { font-style: normal; font-size: 10px; color: var(--brand); }
.mc-body small { font-size: 11.5px; color: var(--ink-3); }

@media (max-width: 999px) {
  .sort { display: none; }
  .content.is-map { display: block; }
  .content.is-map .map-pane {
    display: block;
    position: relative;
    height: calc(100dvh - 240px);
    min-height: 380px;
    border-radius: 14px;
    overflow: hidden;
  }
}

@media (min-width: 1000px) {
  .list-pane { flex: 0 0 40%; max-height: calc(100vh - 200px); overflow-y: auto; padding-right: 4px; }
  .map-pane {
    display: block;
    flex: 1;
    position: sticky;
    top: calc(var(--header-h) + 76px);
    height: calc(100vh - 210px);
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid var(--line);
  }
}

@media (max-width: 640px) {
  .filters {
    padding: 10px 12px 8px;
    margin: 0 -12px;
    gap: 8px;
    background: #fff;
    border-bottom: 1px solid var(--line);
  }
  .chip { height: 30px; padding: 0 12px; font-size: 12.5px; }
  .ac-cover { width: 66px; height: 66px; }
  .ac-title { font-size: 14px; }
  .filter-panel { flex-direction: column; gap: 14px; }
}
</style>
