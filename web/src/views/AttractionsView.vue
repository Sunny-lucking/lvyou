<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { Attraction, AttractionFacets, AttractionRegionPref, AttractionRegionProvince } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import AttractionCard from '@/components/AttractionCard.vue';
import DiscoverSwitch from '@/components/DiscoverSwitch.vue';
import AttractionMap from '@/components/AttractionMap.vue';

const PAGE_SIZE = 24;
const DIRECT_LABEL = '省直辖县级行政区划';
const route = useRoute();
const router = useRouter();

interface GroupState {
  items: Attraction[];
  total: number;
  hasMore: boolean;
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string;
}

interface UserLoc {
  province: string;
  city: string;
}

const regions = ref<AttractionRegionProvince[]>([]);
const userLoc = ref<UserLoc | null>(null);
const onlineItems = ref<Attraction[]>([]);
const facets = ref<AttractionFacets | null>(null);
const total = ref(0);
const loading = ref(true);
const error = ref('');
const onlineNotice = ref('');
const viewMode = ref<'list' | 'map'>('list');
const filterOpen = ref(false);
const activeId = ref('');
const selected = ref<Attraction | null>(null);

/** 树：展开的省份 / 地级市，以及每个地级市分组已加载的景点 */
const expandedProvinces = reactive(new Set<string>());
const expandedPrefs = reactive(new Set<string>());
const groups = reactive<Record<string, GroupState>>({});
const expandBusy = ref(false);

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

const prefecturesOfProvince = computed(() =>
  (facets.value?.prefectures || []).filter((c) => !province.value || c.province === province.value),
);

const prefKey = (prov: string, pref: string) => `${prov}||${pref}`;

function groupOf(prov: string, pref: string): GroupState | undefined {
  return groups[prefKey(prov, pref)];
}

/** 用户所在的省排最前，该省下用户所在的地级市也排最前 */
const orderedRegions = computed<AttractionRegionProvince[]>(() => {
  const list = regions.value;
  const loc = userLoc.value;
  if (!loc?.province || !list.length) return list;
  const pIdx = list.findIndex((p) => p.name === loc.province);
  if (pIdx < 0) return list;
  const p = list[pIdx];
  const prefs = p.prefectures.slice();
  const pfIdx = prefs.findIndex(
    (pf) => pf.name === loc.city || Boolean(loc.city && pf.cities.some((c) => c.name === loc.city)),
  );
  if (pfIdx > 0) {
    const [pf] = prefs.splice(pfIdx, 1);
    prefs.unshift(pf);
  }
  const rest = list.slice();
  rest.splice(pIdx, 1);
  return [{ ...p, prefectures: prefs }, ...rest];
});

/** 地图上显示的景点：当前展开的地级市分组里已加载的景点 */
const mapItems = computed<Attraction[]>(() => {
  if (onlineItems.value.length) return onlineItems.value;
  const out: Attraction[] = [];
  for (const p of orderedRegions.value) {
    if (!expandedProvinces.has(p.name)) continue;
    for (const pf of p.prefectures) {
      const key = prefKey(p.name, pf.name);
      if (!expandedPrefs.has(key)) continue;
      const g = groups[key];
      if (g?.loaded) out.push(...g.items);
    }
  }
  return out;
});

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
function applyQuery(patch: Record<string, string | undefined>) {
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
  load();
  nextTick(() => { skipRouteWatch = false; });
}

function clearAll() {
  applyQuery({ q: undefined, province: undefined, city: undefined, category: undefined, level: undefined });
}

function clearGroups() {
  for (const k of Object.keys(groups)) delete groups[k];
  expandedProvinces.clear();
  expandedPrefs.clear();
}

function ensureGroup(key: string): GroupState {
  if (!groups[key]) {
    groups[key] = { items: [], total: 0, hasMore: false, loaded: false, loading: false, loadingMore: false, error: '' };
  }
  return groups[key];
}

/** 拉取某个地级市分组时用的 city 参数（兼容旧链接里直接带县级市名，如 仙桃市） */
function groupCityParam(pf: AttractionRegionPref) {
  if (city.value && city.value !== pf.name && pf.cities.length === 1 && pf.cities[0].name === city.value) {
    return city.value;
  }
  return pf.name;
}

async function loadGroup(p: AttractionRegionProvince, pf: AttractionRegionPref, more = false) {
  const key = prefKey(p.name, pf.name);
  const g = ensureGroup(key);
  if (g.loading || (more && g.loadingMore)) return;
  if (!more && g.loaded) return;
  if (more && !g.hasMore) return;
  if (more) g.loadingMore = true;
  else {
    g.loading = true;
    g.error = '';
  }
  try {
    const res = await api.attractions({
      q: keyword.value.trim() || undefined,
      province: p.name,
      city: groupCityParam(pf),
      category: category.value || undefined,
      level: level.value || undefined,
      sort: sort.value,
      limit: PAGE_SIZE,
      offset: more ? g.items.length : 0,
    });
    if (groups[key] !== g) return;
    g.items = more ? [...g.items, ...res.items] : res.items;
    g.total = res.total;
    g.hasMore = res.hasMore;
    g.loaded = true;
    syncSelection();
  } catch (err) {
    if (groups[key] !== g) return;
    g.error = (err as Error).message || '加载失败';
  } finally {
    g.loading = false;
    g.loadingMore = false;
  }
}

function syncSelection() {
  const list = mapItems.value;
  const cur = list.find((a) => a.id === activeId.value) || list[0] || null;
  selected.value = cur;
  activeId.value = cur?.id || '';
}

let userTouched = false;

function toggleProvince(name: string) {
  userTouched = true;
  if (expandedProvinces.has(name)) expandedProvinces.delete(name);
  else expandedProvinces.add(name);
  syncSelection();
}

async function togglePref(p: AttractionRegionProvince, pf: AttractionRegionPref) {
  userTouched = true;
  const key = prefKey(p.name, pf.name);
  if (expandedPrefs.has(key)) {
    expandedPrefs.delete(key);
    syncSelection();
  } else {
    expandedPrefs.add(key);
    await loadGroup(p, pf, false);
    syncSelection();
  }
}

/** 全部展开：展开所有省份；筛选后分组较少（≤24 个地级市）或已缓存时，连带展开并加载所有地级市 */
async function expandAll() {
  if (expandBusy.value) return;
  userTouched = true;
  for (const p of orderedRegions.value) expandedProvinces.add(p.name);
  const all = orderedRegions.value.flatMap((p) => p.prefectures.map((pf) => ({ p, pf })));
  const allCached = all.length > 0 && all.every(({ p, pf }) => groups[prefKey(p.name, pf.name)]?.loaded);
  if (!allCached && all.length > 24) {
    syncSelection();
    return;
  }
  expandBusy.value = true;
  try {
    const queue = all.slice();
    const worker = async () => {
      while (queue.length) {
        const { p, pf } = queue.shift()!;
        expandedPrefs.add(prefKey(p.name, pf.name));
        await loadGroup(p, pf, false);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, queue.length)) }, () => worker()));
  } finally {
    expandBusy.value = false;
    syncSelection();
  }
}

function collapseAll() {
  userTouched = true;
  expandedProvinces.clear();
  expandedPrefs.clear();
  syncSelection();
}

function findGroupByCity(cityName: string, list: AttractionRegionProvince[]) {
  for (const p of list) {
    for (const pf of p.prefectures) {
      if (pf.name === cityName || pf.cities.some((c) => c.name === cityName)) return { p, pf };
    }
  }
  return null;
}

/** 根据筛选条件决定初始展开层级 */
function applyAutoExpand(res: { total: number; provinces: AttractionRegionProvince[] }) {
  const allPrefs = res.provinces.flatMap((p) => p.prefectures);
  const hasBulkItems = allPrefs.some((pf) => Array.isArray(pf.items) && pf.items.length > 0);
  const filterText = Boolean(keyword.value.trim() || category.value || level.value);

  if (hasBulkItems) {
    // 结果总量 ≤ 300：后端已一次性带回分组景点，直接全部展开
    for (const p of res.provinces) {
      expandedProvinces.add(p.name);
      for (const pf of p.prefectures) {
        const key = prefKey(p.name, pf.name);
        expandedPrefs.add(key);
        const g = ensureGroup(key);
        const items = pf.items || [];
        g.items = items;
        g.total = pf.count;
        g.hasMore = items.length < pf.count;
        g.loaded = true;
      }
    }
    return;
  }

  if (filterText) {
    for (const p of res.provinces) expandedProvinces.add(p.name);
  }
  if (province.value) expandedProvinces.add(province.value);
  if (city.value) {
    const hit = findGroupByCity(city.value, res.provinces);
    if (hit) {
      expandedProvinces.add(hit.p.name);
      expandedPrefs.add(prefKey(hit.p.name, hit.pf.name));
      loadGroup(hit.p, hit.pf, false);
    }
    return;
  }
  // 无筛选首次进入：默认展开景点最多的省份及其第一个地级市，避免页面和地图空白
  if (!filterText && !province.value) {
    const p = res.provinces[0];
    const pf = p?.prefectures[0];
    if (p && pf) {
      expandedProvinces.add(p.name);
      expandedPrefs.add(prefKey(p.name, pf.name));
      loadGroup(p, pf, false);
    }
  }
}

let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  loading.value = true;
  error.value = '';
  onlineNotice.value = '';
  onlineItems.value = [];
  activeId.value = '';
  userTouched = false;
  clearGroups();
  try {
    const res = await api.attractionRegions({
      q: keyword.value.trim() || undefined,
      province: province.value || undefined,
      city: city.value || undefined,
      category: category.value || undefined,
      level: level.value || undefined,
      sort: sort.value,
      include: 'items',
    });
    if (seq !== loadSeq) return;
    regions.value = res.provinces;
    total.value = res.total;
    if (!res.total && keyword.value.trim()) {
      // 本地库没有命中时，走高德在线补搜
      const online = await api.attractionSearch(keyword.value.trim(), city.value || undefined);
      if (seq !== loadSeq) return;
      if (online.items.length) {
        onlineItems.value = online.items;
        total.value = online.items.length;
        onlineNotice.value = `本地库暂未收录，已为你在线搜索到 ${online.items.length} 个结果`;
      }
    } else {
      // 用排好序的树（用户所在省市在最前）决定默认展开项
      applyAutoExpand({ total: res.total, provinces: orderedRegions.value });
    }
    await nextTick();
    syncSelection();
  } catch (err) {
    if (seq !== loadSeq) return;
    error.value = (err as Error).message || '加载失败';
    regions.value = [];
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

async function ensureMapContent() {
  if (mapItems.value.length) return;
  const p = orderedRegions.value[0];
  const pf = p?.prefectures[0];
  if (!p || !pf) return;
  expandedProvinces.add(p.name);
  expandedPrefs.add(prefKey(p.name, pf.name));
  await loadGroup(p, pf, false);
  syncSelection();
}

/* ---------------- 当前用户所在省市（排在最前） ---------------- */
const LOC_KEY = 'lvx_user_loc_v1';
const LOC_TTL = 24 * 60 * 60 * 1000;

function readCachedLoc(): UserLoc | null {
  try {
    const raw = localStorage.getItem(LOC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { province?: string; city?: string; at?: number };
    if (!parsed?.province || !parsed?.at || Date.now() - parsed.at > LOC_TTL) return null;
    return { province: parsed.province, city: parsed.city || '' };
  } catch {
    return null;
  }
}

function saveCachedLoc(loc: UserLoc) {
  try {
    localStorage.setItem(LOC_KEY, JSON.stringify({ ...loc, at: Date.now() }));
  } catch {
    /* ignore */
  }
}

/** 定位结果生效：如果用户还没动过树、也没有筛选，就把默认展开切到用户所在省市 */
function applyUserLocation(loc: UserLoc) {
  userLoc.value = loc;
  if (loading.value || userTouched || hasFilter.value || error.value) return;
  const p = orderedRegions.value.find((x) => x.name === loc.province);
  const pf = p?.prefectures[0];
  if (!p || !pf) return;
  expandedProvinces.clear();
  expandedPrefs.clear();
  expandedProvinces.add(p.name);
  expandedPrefs.add(prefKey(p.name, pf.name));
  activeId.value = '';
  syncSelection();
  loadGroup(p, pf, false);
}

function detectUserLocation() {
  if (!('geolocation' in navigator) || !window.isSecureContext) return;
  const request = () => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const loc = await api.attractionLocate(pos.coords.longitude, pos.coords.latitude);
          if (!loc.province) return;
          const next: UserLoc = { province: loc.province, city: loc.city || '' };
          saveCachedLoc(next);
          applyUserLocation(next);
        } catch {
          /* 静默失败，保持默认顺序 */
        }
      },
      () => {},
      { timeout: 8000, maximumAge: 300000 },
    );
  };
  const permissions = (navigator as Navigator & { permissions?: Permissions }).permissions;
  if (!permissions?.query) {
    if (!userLoc.value) request();
    return;
  }
  permissions
    .query({ name: 'geolocation' as PermissionName })
    .then((status) => {
      if (status.state === 'denied') return;
      // 已授权时静默刷新；首次访问（无缓存）才请求授权，已有缓存则不重复弹窗
      if (status.state === 'granted' || !userLoc.value) request();
    })
    .catch(() => {
      if (!userLoc.value) request();
    });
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

function hoverCard(a: Attraction) {
  activeId.value = a.id;
  selected.value = a;
}

function selectAttraction(id: string) {
  const found = mapItems.value.find((a) => a.id === id);
  if (found) {
    selected.value = found;
    activeId.value = id;
  }
  nextTick(() => {
    document.getElementById(`at-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

const isDesktop = ref(false);
function updateViewport() {
  isDesktop.value = window.innerWidth >= 1000;
}

onMounted(() => {
  updateViewport();
  window.addEventListener('resize', updateViewport);
  syncFromQuery();
  const cached = readCachedLoc();
  if (cached) userLoc.value = cached;
  api.attractionFacets().then((f) => { facets.value = f; }).catch(() => {});
  load();
  detectUserLocation();
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewport);
});
watch(() => route.fullPath, () => {
  if (skipRouteWatch) return;
  syncFromQuery();
  load();
});
watch(viewMode, (v) => {
  if (v === 'map') ensureMapContent();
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
          <p class="fp-title">地级市</p>
          <div class="fp-options">
            <button class="fp-opt" :class="{ on: !city }" type="button" @click="pickCity('')">全部</button>
            <button
              v-for="c in prefecturesOfProvince"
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
        <div class="rb-actions">
          <button v-if="regions.length" class="rb-btn" type="button" :disabled="expandBusy" @click="expandAll">
            {{ expandBusy ? '展开中…' : '全部展开' }}
          </button>
          <button v-if="regions.length" class="rb-btn" type="button" @click="collapseAll">全部收起</button>
          <button v-if="hasFilter" class="clear" type="button" @click="clearAll">
            <AppIcon name="close" :size="13" /> 清除筛选
          </button>
        </div>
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
          <button class="btn btn-outline btn-sm" @click="load()">重试</button>
        </div>

        <div v-else-if="!regions.length && !onlineItems.length" class="state">
          <p>没有找到匹配的景点</p>
          <button class="btn btn-outline btn-sm" @click="clearAll">
            看看全部景点
          </button>
        </div>

        <template v-else>
          <div v-show="isDesktop || viewMode === 'list'" class="list-pane">
            <!-- 省 → 地级市 → 景点 的折叠目录 -->
            <template v-if="onlineItems.length">
              <section class="prov-group">
                <div class="prov-head static">
                  <span class="prov-name">在线搜索结果</span>
                  <span class="prov-meta">{{ onlineItems.length }} 个景点</span>
                </div>
                <div class="pref-list">
                  <div class="pref-body online-body">
                    <AttractionCard
                      v-for="a in onlineItems"
                      :key="a.id"
                      :item="a"
                      :active="activeId === a.id"
                      @mouseenter="hoverCard(a)"
                    />
                  </div>
                </div>
              </section>
            </template>

            <template v-else>
              <section v-for="p in orderedRegions" :key="p.name" class="prov-group">
                <button
                  class="prov-head"
                  type="button"
                  :aria-expanded="expandedProvinces.has(p.name)"
                  @click="toggleProvince(p.name)"
                >
                  <AppIcon name="chevron" :size="14" class="chev" :class="{ open: expandedProvinces.has(p.name) }" />
                  <span class="prov-name">{{ p.name }}</span>
                  <span class="prov-meta">{{ p.prefectures.length }} 个地级市 · {{ p.count }} 个景点</span>
                </button>
                <div v-show="expandedProvinces.has(p.name)" class="pref-list">
                  <div v-for="pf in p.prefectures" :key="pf.name" class="pref-group">
                    <button
                      class="pref-head"
                      type="button"
                      :aria-expanded="expandedPrefs.has(prefKey(p.name, pf.name))"
                      @click="togglePref(p, pf)"
                    >
                      <AppIcon name="chevron" :size="14" class="chev" :class="{ open: expandedPrefs.has(prefKey(p.name, pf.name)) }" />
                      <span class="pref-name">{{ pf.name }}</span>
                      <span v-if="pf.name === DIRECT_LABEL && pf.cities.length > 1" class="pref-sub">{{ pf.cities.length }} 个县市</span>
                      <span class="pref-count">{{ pf.count }} 个景点</span>
                    </button>
                    <div v-show="expandedPrefs.has(prefKey(p.name, pf.name))" class="pref-body">
                      <div v-if="groupOf(p.name, pf.name)?.loading" class="pref-state">加载中…</div>
                      <div v-else-if="groupOf(p.name, pf.name)?.error" class="pref-state">
                        {{ groupOf(p.name, pf.name)?.error }}
                        <button class="rb-btn" type="button" @click="loadGroup(p, pf, false)">重试</button>
                      </div>
                      <template v-else>
                        <AttractionCard
                          v-for="a in groupOf(p.name, pf.name)?.items || []"
                          :key="a.id"
                          :item="a"
                          :active="activeId === a.id"
                          @mouseenter="hoverCard(a)"
                        />
                        <div v-if="groupOf(p.name, pf.name)?.hasMore" class="more-row">
                          <button
                            class="btn btn-outline btn-sm"
                            type="button"
                            :disabled="groupOf(p.name, pf.name)?.loadingMore"
                            @click="loadGroup(p, pf, true)"
                          >
                            {{
                              groupOf(p.name, pf.name)?.loadingMore
                                ? '加载中…'
                                : `加载更多（还有 ${(groupOf(p.name, pf.name)?.total || 0) - (groupOf(p.name, pf.name)?.items.length || 0)} 个）`
                            }}
                          </button>
                        </div>
                        <div v-else-if="groupOf(p.name, pf.name)?.loaded" class="pref-end">
                          已显示全部 {{ groupOf(p.name, pf.name)?.total }} 个景点
                        </div>
                      </template>
                    </div>
                  </div>
                </div>
              </section>
            </template>

            <div class="sentinel end">共 {{ total }} 个景点</div>
          </div>

          <div v-show="isDesktop || viewMode === 'map'" class="map-pane">
            <AttractionMap :items="mapItems" :active-id="activeId" @select="selectAttraction" />
            <div v-if="!mapItems.length" class="map-empty">展开地级市后，这里会显示景点位置</div>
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
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--ink-3);
  padding: 4px 0 12px;
}
.result-bar strong { color: var(--ink); }
.rb-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; margin-left: auto; }
.rb-btn {
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--ink-2);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.rb-btn:hover { border-color: var(--brand); color: var(--brand); }
.rb-btn:disabled { opacity: 0.55; cursor: default; }
.clear { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--brand); }

.content { display: flex; gap: 20px; align-items: flex-start; }
.list-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.map-pane { display: none; position: relative; }

/* 省 → 地级市 → 景点 折叠目录：标题行与景点卡片都占满列表宽度 */
.prov-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.prov-head,
.pref-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 12px;
  text-align: left;
  font-family: inherit;
  color: var(--ink);
  cursor: pointer;
}
.prov-head { padding: 13px 14px; background: linear-gradient(180deg, #fff8fa, #fff); }
.prov-head:hover { background: #fff2f6; border-color: var(--line-2); }
.prov-head.static,
.prov-head.static:hover { cursor: default; background: linear-gradient(180deg, #fff8fa, #fff); border-color: var(--line); }
.prov-name { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
.prov-meta { margin-left: auto; font-size: 12px; color: var(--ink-3); white-space: nowrap; }
.chev { flex: none; color: var(--ink-3); transform: rotate(-90deg); transition: transform 0.18s ease; }
.chev.open { transform: rotate(0deg); }

.pref-list,
.pref-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pref-head { padding: 10px 14px; background: #fff; }
.pref-head:hover { background: var(--bg-3); border-color: var(--line-2); }
.pref-name { font-size: 14px; font-weight: 600; }
.pref-sub { font-size: 11px; color: var(--ink-3); }
.pref-count { margin-left: auto; font-size: 12px; color: var(--ink-3); white-space: nowrap; }
.pref-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pref-state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0 4px;
  font-size: 12px;
  color: var(--ink-3);
}
.pref-end { text-align: center; font-size: 11.5px; color: var(--ink-3); opacity: 0.75; padding: 4px 0 2px; }
.more-row { display: flex; justify-content: center; padding: 2px 0; }

.map-empty {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
  font-size: 12.5px;
  color: var(--ink-3);
  white-space: nowrap;
  pointer-events: none;
}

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
  .filter-panel { flex-direction: column; gap: 14px; }
  .prov-head { padding: 12px; }
  .prov-name { font-size: 14.5px; }
  .pref-head { padding: 10px 12px; }
  .result-bar { padding-bottom: 8px; }
  .rb-btn { padding: 2px 9px; }
}
</style>
