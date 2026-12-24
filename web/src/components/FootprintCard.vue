<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { api } from '@/api/client';
import type { Footprint, FootprintCity, FootprintGuide } from '@/types';
import { auth } from '@/stores/auth';
import AppIcon from '@/components/AppIcon.vue';
import CoverArt from '@/components/CoverArt.vue';
import FootprintMap from '@/components/FootprintMap.vue';

const loading = ref(true);
const error = ref('');
const data = ref<Footprint | null>(null);

const sheetOpen = ref(false);
const activeCity = ref<string | null>(null);
const expanded = ref<Set<string>>(new Set());
const sheetBody = ref<HTMLElement | null>(null);

let prevBodyOverflow = '';

const cities = computed(() => data.value?.cities || []);
const chipCities = computed(() => cities.value.slice(0, 6));
const moreCount = computed(() => Math.max(0, cities.value.length - chipCities.value.length));

const RELATION_LABEL: Record<FootprintGuide['relation'], string> = {
  published: '我发布的',
  favorite: '我收藏的',
  viewed: '我看过的',
  attraction: '我去过',
};

function hideBrokenCover(e: Event) {
  const img = e.target as HTMLImageElement | null;
  if (img) img.style.display = 'none';
}

function formatDay(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await api.footprint();
  } catch (err) {
    error.value = (err as Error).message || '足迹加载失败';
    data.value = null;
  } finally {
    loading.value = false;
  }
}

function lockBody() {
  prevBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
}

function unlockBody() {
  document.body.style.overflow = prevBodyOverflow;
}

function ensureExpanded(name: string) {
  if (expanded.value.has(name)) return;
  const next = new Set(expanded.value);
  next.add(name);
  expanded.value = next;
}

function openSheet(cityName?: string) {
  if (cityName) {
    activeCity.value = cityName;
    ensureExpanded(cityName);
    nextTick(() => scrollToCity(cityName));
  } else {
    activeCity.value = null;
    if (!expanded.value.size && cities.value.length) {
      expanded.value = new Set([cities.value[0].name]);
    }
  }
  if (!sheetOpen.value) lockBody();
  sheetOpen.value = true;
}

function closeSheet() {
  if (!sheetOpen.value) return;
  sheetOpen.value = false;
  activeCity.value = null;
  unlockBody();
}

function toggleCity(name: string) {
  const next = new Set(expanded.value);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  expanded.value = next;
}

function scrollToCity(name: string) {
  const idx = cities.value.findIndex((c) => c.name === name);
  if (idx < 0) return;
  nextTick(() => {
    const el = document.getElementById(`fp-city-${idx}`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

function focusCity(name: string) {
  activeCity.value = name;
  ensureExpanded(name);
  scrollToCity(name);
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && sheetOpen.value) closeSheet();
}

function cityAnchor(city: FootprintCity) {
  const idx = cities.value.findIndex((c) => c.name === city.name);
  return `fp-city-${idx}`;
}

watch(
  () => auth.user?.favorites?.length,
  (next, prev) => {
    if (next === prev) return;
    load();
  },
);

onMounted(() => {
  load();
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (sheetOpen.value) unlockBody();
});
</script>

<template>
  <section class="fp-card" aria-label="我的足迹">
    <!-- 加载中 -->
    <template v-if="loading && !data">
      <div class="fp-head">
        <div class="fp-title">
          <span class="fp-badge"><AppIcon name="pin" :size="14" /></span>
          <div>
            <span class="fp-kicker">MY FOOTPRINT</span>
            <h2>我的足迹</h2>
          </div>
        </div>
      </div>
      <div class="fp-skeleton" />
      <div class="fp-chip-skeleton">
        <span v-for="i in 3" :key="i" />
      </div>
    </template>

    <!-- 加载失败 -->
    <template v-else-if="error && !data">
      <div class="fp-head">
        <div class="fp-title">
          <span class="fp-badge"><AppIcon name="pin" :size="14" /></span>
          <div>
            <span class="fp-kicker">MY FOOTPRINT</span>
            <h2>我的足迹</h2>
          </div>
        </div>
      </div>
      <div class="fp-error">
        <p>{{ error }}</p>
        <button type="button" class="fp-retry" @click="load">重新加载</button>
      </div>
    </template>

    <!-- 还没有足迹 -->
    <template v-else-if="data && !data.total">
      <div class="fp-empty-inner">
        <span class="fp-compass"><AppIcon name="compass" :size="24" /></span>
        <div class="fp-empty-copy">
          <span class="fp-kicker">MY FOOTPRINT</span>
          <h2>我的足迹</h2>
          <p>去读一篇攻略，点亮你的第一座城市</p>
        </div>
        <RouterLink to="/" class="fp-cta">去逛逛</RouterLink>
      </div>
    </template>

    <!-- 正常展示 -->
    <template v-else-if="data">
      <header class="fp-head">
        <div class="fp-title">
          <span class="fp-badge"><AppIcon name="pin" :size="14" /></span>
          <div>
            <span class="fp-kicker">MY FOOTPRINT</span>
            <h2>
              我的足迹
              <span class="fp-title-count">{{ data.total }} 座城市</span>
            </h2>
          </div>
        </div>
        <button class="fp-all" type="button" @click="openSheet()">
          查看全部
          <AppIcon name="arrow" :size="13" />
        </button>
      </header>

      <div class="fp-hero">
        <FootprintMap
          :cities="data.cities"
          :active="activeCity"
          compact
          @select="openSheet($event)"
        />
        <div class="fp-hero-stat">
          <b>{{ data.total }}</b>
          <div>
            <strong>已点亮城市</strong>
            <span>{{ data.provinceCount }} 个省份 · {{ data.guideCount }} 篇攻略</span>
          </div>
        </div>
      </div>

      <div v-if="cities.length" class="fp-chips">
        <button
          v-for="c in chipCities"
          :key="c.name"
          class="fp-chip"
          type="button"
          @click="openSheet(c.name)"
        >
          <i />
          {{ c.name }}
          <span v-if="c.count > 1">{{ c.count }}</span>
        </button>
        <button v-if="moreCount > 0" class="fp-chip fp-chip-more" type="button" @click="openSheet()">
          +{{ moreCount }}
        </button>
      </div>
    </template>
  </section>

  <!-- 足迹地图弹层 -->
  <Teleport to="body">
    <Transition name="fp-sheet">
      <div v-if="sheetOpen && data" class="fp-mask" @click.self="closeSheet">
        <div class="fp-sheet" role="dialog" aria-modal="true" aria-label="我的足迹地图">
          <header class="fp-sheet-head">
            <div>
              <span class="fp-kicker">MY FOOTPRINT</span>
              <h2>我的足迹</h2>
            </div>
            <button class="fp-close" type="button" aria-label="关闭" @click="closeSheet">
              <AppIcon name="close" :size="18" />
            </button>
          </header>

          <div class="fp-sheet-map">
            <FootprintMap
              :cities="data.cities"
              :active="activeCity"
              @select="focusCity"
            />
          </div>

          <div class="fp-sheet-body" ref="sheetBody">
            <div class="fp-summary">
              <div class="fp-sum-item">
                <b>{{ data.total }}</b>
                <span>座城市</span>
              </div>
              <div class="fp-sum-item">
                <b>{{ data.provinceCount }}</b>
                <span>个省份</span>
              </div>
              <div class="fp-sum-item">
                <b>{{ data.guideCount }}</b>
                <span>篇攻略</span>
              </div>
            </div>

            <div v-if="data.provinces.length" class="fp-provinces">
              <span v-for="p in data.provinces" :key="p.name" class="fp-province">
                {{ p.name }}<i>{{ p.count }}</i>
              </span>
            </div>

            <div class="fp-city-list">
              <article
                v-for="(city, idx) in data.cities"
                :id="cityAnchor(city)"
                :key="city.name"
                class="fp-city"
                :class="{ 'is-active': activeCity === city.name }"
              >
                <button
                  class="fp-city-head"
                  type="button"
                  :aria-expanded="expanded.has(city.name)"
                  @click="toggleCity(city.name)"
                >
                  <span class="fp-city-pin"><i /></span>
                  <span class="fp-city-name">{{ city.name }}</span>
                  <span v-if="city.province" class="fp-city-prov">{{ city.province }}</span>
                  <span class="fp-city-count">{{ city.count }} 篇</span>
                  <AppIcon
                    class="fp-city-arrow"
                    :class="{ open: expanded.has(city.name) }"
                    name="chevron"
                    :size="15"
                  />
                </button>

                <div v-if="expanded.has(city.name)" class="fp-city-guides">
                  <RouterLink
                    v-for="g in city.guides"
                    :key="g.id"
                    :to="g.kind === 'attraction' ? `/attractions/${g.id}` : `/guide/${g.id}`"
                    class="fp-guide"
                    @click="closeSheet"
                  >
                    <span class="fp-guide-cover">
                      <CoverArt :seed="g.id" :scene="g.scene" :ratio="1" />
                      <img
                        v-if="g.cover"
                        :src="g.cover"
                        :alt="g.title"
                        loading="lazy"
                        @error="hideBrokenCover"
                      />
                    </span>
                    <span class="fp-guide-main">
                      <strong>{{ g.title }}</strong>
                      <span class="fp-guide-meta">
                        <em :class="`rel-${g.relation}`">{{ RELATION_LABEL[g.relation] }}</em>
                        <time v-if="g.at">{{ formatDay(g.at) }}</time>
                      </span>
                    </span>
                    <AppIcon class="fp-guide-arrow" name="arrow" :size="14" />
                  </RouterLink>
                </div>
              </article>
            </div>

            <p class="fp-tip">足迹根据你发布、收藏、浏览过的攻略，以及标记「我去过」的景点自动点亮</p>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.fp-card {
  margin: 14px 0 4px;
  padding: 14px 14px 12px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: #fff;
  box-shadow: var(--shadow-1);
}

.fp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.fp-title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.fp-badge {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: var(--brand);
  background: var(--brand-soft);
}

.fp-kicker {
  display: block;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--muted);
  line-height: 1.2;
}

.fp-title h2 {
  margin-top: 1px;
  font-size: 15.5px;
  font-weight: 800;
  letter-spacing: -0.01em;
  line-height: 1.3;
  display: flex;
  align-items: baseline;
  gap: 7px;
}

.fp-title-count {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--brand);
  letter-spacing: 0;
}

.fp-all {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 12px;
  font-weight: 600;
}

.fp-all:active {
  background: var(--brand-soft-2);
}

/* ---------- 地图 hero ---------- */
.fp-hero {
  position: relative;
  height: 158px;
  margin-top: 11px;
  border-radius: 14px;
  overflow: hidden;
  background: #0b2038;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
}

/* 让亮色高德底图更贴近深蓝夜航风格 */
.fp-hero::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(180deg, rgba(5, 18, 33, 0.32) 0%, rgba(5, 18, 33, 0) 36%, rgba(5, 18, 33, 0.5) 100%),
    radial-gradient(90% 90% at 80% 0%, rgba(255, 77, 103, 0.18), transparent 60%);
  z-index: 5;
}

.fp-hero :deep(.fpm) {
  border-radius: 14px;
}

.fp-hero :deep(.amap-logo),
.fp-hero :deep(.amap-copyright) {
  opacity: 0.55;
  transform: scale(0.72);
  transform-origin: left bottom;
}

.fp-hero-stat {
  position: absolute;
  left: 10px;
  bottom: 10px;
  z-index: 8;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px 6px 8px;
  border-radius: 11px;
  background: rgba(7, 24, 43, 0.58);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  color: #fff;
  pointer-events: none;
}

.fp-hero-stat b {
  font-size: 21px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.03em;
  color: #ffd166;
  font-variant-numeric: tabular-nums;
}

.fp-hero-stat div {
  display: flex;
  flex-direction: column;
  gap: 1px;
  line-height: 1.22;
}

.fp-hero-stat strong {
  font-size: 11px;
  font-weight: 600;
}

.fp-hero-stat span {
  font-size: 9.5px;
  color: rgba(255, 255, 255, 0.66);
}

/* ---------- 城市胶囊 ---------- */
.fp-chips {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.fp-chips::-webkit-scrollbar {
  display: none;
}

.fp-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  color: var(--ink-2);
  font-size: 11.5px;
  white-space: nowrap;
}

.fp-chip:hover {
  border-color: #ffc1cc;
  background: var(--brand-soft);
  color: var(--brand);
}

.fp-chip i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--brand);
  flex: none;
}

.fp-chip span {
  font-size: 10px;
  color: var(--muted);
}

.fp-chip-more {
  color: var(--ink-3);
}

/* ---------- 空 / 错误 / 骨架 ---------- */
.fp-empty-inner {
  display: flex;
  align-items: center;
  gap: 11px;
}

.fp-compass {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(145deg, #ff5a74, var(--brand));
  box-shadow: 0 6px 16px rgba(255, 43, 78, 0.24);
}

.fp-empty-copy {
  flex: 1;
  min-width: 0;
}

.fp-empty-copy h2 {
  margin-top: 1px;
  font-size: 15.5px;
  font-weight: 800;
}

.fp-empty-copy p {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.45;
}

.fp-cta {
  flex: none;
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  background: var(--ink);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
}

.fp-skeleton {
  height: 158px;
  margin-top: 11px;
  border-radius: 14px;
  background: linear-gradient(100deg, #eef1f5 30%, #f7f8fa 50%, #eef1f5 70%);
  background-size: 200% 100%;
  animation: fp-shimmer 1.3s ease-in-out infinite;
}

.fp-chip-skeleton {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}

.fp-chip-skeleton span {
  width: 66px;
  height: 28px;
  border-radius: 999px;
  background: var(--bg-3);
  animation: fp-shimmer 1.3s ease-in-out infinite;
  background-size: 200% 100%;
}

.fp-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  padding: 12px;
  border-radius: 12px;
  background: var(--bg-2);
  font-size: 12px;
  color: var(--ink-3);
}

.fp-retry {
  flex: none;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 12px;
  font-weight: 600;
}

@keyframes fp-shimmer {
  0% {
    background-position: 180% 0;
  }
  100% {
    background-position: -20% 0;
  }
}

/* ---------- 足迹弹层 ---------- */
.fp-mask {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(8, 16, 28, 0.52);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
}

.fp-sheet {
  width: 100%;
  max-width: 680px;
  max-height: min(90dvh, 780px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 22px 22px 0 0;
  background: #f6f7f9;
  box-shadow: 0 -12px 40px rgba(5, 15, 30, 0.28);
}

.fp-sheet-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px 10px;
  background: #fff;
}

.fp-sheet-head h2 {
  margin-top: 1px;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.01em;
}

.fp-close {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--bg-3);
  color: var(--ink-2);
}

.fp-close:hover {
  background: var(--brand-soft);
  color: var(--brand);
}

.fp-sheet-map {
  flex: none;
  height: 236px;
  margin: 2px 14px 10px;
  border-radius: 16px;
  overflow: hidden;
  background: #0b2038;
  box-shadow: var(--shadow-2);
}

.fp-sheet-map :deep(.fpm) {
  border-radius: 16px;
}

.fp-sheet-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 0 14px calc(18px + env(safe-area-inset-bottom));
}

.fp-summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 12px 8px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid var(--line);
}

.fp-sum-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.fp-sum-item b {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
}

.fp-sum-item span {
  font-size: 11px;
  color: var(--muted);
}

.fp-provinces {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.fp-province {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid var(--line);
  font-size: 11px;
  color: var(--ink-2);
}

.fp-province i {
  font-style: normal;
  font-size: 10px;
  color: var(--brand);
  font-weight: 700;
}

.fp-city-list {
  margin-top: 10px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid var(--line);
  overflow: hidden;
}

.fp-city {
  border-bottom: 1px solid var(--line);
  scroll-margin-top: 8px;
  transition: background 0.2s ease;
}

.fp-city:last-child {
  border-bottom: 0;
}

.fp-city.is-active {
  background: linear-gradient(180deg, #fff8f9, #fff);
}

.fp-city-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px;
  text-align: left;
}

.fp-city-pin {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: var(--brand-soft);
}

.fp-city-pin i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brand);
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.16);
}

.fp-city.is-active .fp-city-pin i {
  background: #f59e0b;
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.18);
}

.fp-city-name {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ink);
}

.fp-city-prov {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--bg-3);
  font-size: 10px;
  color: var(--ink-3);
  line-height: 1.5;
}

.fp-city-count {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--muted);
}

.fp-city-arrow {
  flex: none;
  color: var(--ink-3);
  transition: transform 0.2s ease;
  transform: rotate(-90deg);
}

.fp-city-arrow.open {
  transform: rotate(0deg);
}

.fp-city-guides {
  padding: 0 12px 8px 42px;
  display: flex;
  flex-direction: column;
}

.fp-guide {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px 7px 0;
  border-radius: 10px;
}

.fp-guide:hover {
  background: var(--bg-2);
}

.fp-guide-cover {
  position: relative;
  flex: none;
  width: 46px;
  height: 46px;
  border-radius: 9px;
  overflow: hidden;
  background: var(--bg-3);
}

.fp-guide-cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.fp-guide-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.fp-guide-main strong {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.fp-guide-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 10.5px;
  color: var(--muted);
}

.fp-guide-meta em {
  font-style: normal;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 5px;
  line-height: 1.4;
}

.fp-guide-meta .rel-published {
  color: var(--brand);
  background: var(--brand-soft);
}

.fp-guide-meta .rel-favorite {
  color: #b45309;
  background: #fff4e0;
}

.fp-guide-meta .rel-viewed {
  color: #2563eb;
  background: #edf4ff;
}

.fp-guide-meta .rel-attraction {
  color: #0f766e;
  background: #e5f8f4;
}

.fp-guide-arrow {
  flex: none;
  color: var(--ink-3);
  opacity: 0.6;
}

.fp-tip {
  margin: 14px 0 2px;
  text-align: center;
  font-size: 11px;
  color: var(--muted);
}

/* 弹层动画 */
.fp-sheet-enter-active,
.fp-sheet-leave-active {
  transition: opacity 0.22s ease;
}

.fp-sheet-enter-active .fp-sheet,
.fp-sheet-leave-active .fp-sheet {
  transition: transform 0.26s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.fp-sheet-enter-from,
.fp-sheet-leave-to {
  opacity: 0;
}

.fp-sheet-enter-from .fp-sheet,
.fp-sheet-leave-to .fp-sheet {
  transform: translateY(100%);
}

.fp-sheet-leave-active {
  pointer-events: none;
}

@media (min-width: 641px) {
  .fp-mask {
    align-items: center;
    padding: 28px;
  }

  .fp-sheet {
    max-height: min(86dvh, 760px);
    border-radius: 22px;
  }

  .fp-sheet-enter-from .fp-sheet,
  .fp-sheet-leave-to .fp-sheet {
    transform: translateY(14px) scale(0.97);
  }

  .fp-sheet-enter-active .fp-sheet,
  .fp-sheet-leave-active .fp-sheet {
    transition: transform 0.22s ease, opacity 0.22s ease;
  }

  .fp-sheet-enter-from,
  .fp-sheet-leave-to {
    opacity: 0;
  }
}

@media (max-width: 360px) {
  .fp-title-count {
    display: none;
  }

  .fp-hero {
    height: 148px;
  }
}
</style>
