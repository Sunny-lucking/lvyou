<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { FootprintCity } from '@/types';
import { appConfig } from '@/api/config';
import { hasAmapKey, loadAmap } from '@/lib/amap-loader';
import { loadFootprintArea, loadProvinceArea } from '@/lib/footprint-areas';

const props = withDefaults(
  defineProps<{
    cities: FootprintCity[];
    compact?: boolean;
    active?: string | null;
  }>(),
  { compact: false, active: null },
);

const emit = defineEmits<{ select: [name: string] }>();

const el = ref<HTMLDivElement | null>(null);
const mode = ref<'loading' | 'amap' | 'fallback'>('loading');

let AMapRef: any = null;
let map: any = null;
let markers: any[] = [];
let litAreas: { name: string; polygons: any[] }[] = [];
let provinceAreas: { name: string; polygons: any[] }[] = [];
let areaVersion = 0;
let destroyed = false;
let readyTimer: number | undefined;
let ro: ResizeObserver | null = null;

function escapeHtml(s: string) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}

const withCoord = computed(() =>
  props.cities.filter(
    (c) => Number.isFinite(c.lng ?? NaN) && Number.isFinite(c.lat ?? NaN),
  ),
);

/** 紧凑卡片上只给攻略最多的前 3 个城市常驻名字，避免小地图太挤 */
const majorNames = computed(() => {
  const sorted = [...withCoord.value].sort((a, b) => b.count - a.count);
  return new Set(sorted.slice(0, 3).map((c) => c.name));
});

/** 城市超过 5 个时只常驻显示前几个名字，其余悬停/选中时再出现，避免叠字 */
const dense = computed(() => withCoord.value.length > 5);

/** 无高德 Key / 加载失败时的装饰性「足迹星图」：只画光点，不画任何边界 */
const stars = computed(() => {
  const list = withCoord.value;
  if (!list.length) return [];

  const lngs = list.map((c) => c.lng as number);
  const lats = list.map((c) => c.lat as number);
  const centerLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const kmX = (lng: number) => (lng - centerLng) * 111.32 * Math.cos((centerLat * Math.PI) / 180);
  const kmY = (lat: number) => (lat - centerLat) * 110.57;

  const xs = list.map((c) => kmX(c.lng as number));
  const ys = list.map((c) => kmY(c.lat as number));
  const spanX = Math.max(Math.max(...xs) - Math.min(...xs), 460);
  const spanY = Math.max(Math.max(...ys) - Math.min(...ys), 380);

  // 紧凑卡片左下角有统计浮层，把点位整体放在上半区，避免被浮层遮住
  const yCenter = props.compact ? 37 : 50;
  const yRange = props.compact ? 23 : 34;

  return list.map((c, i) => {
    const x = 50 + (xs[i] / spanX) * 34;
    const y = yCenter - (ys[i] / spanY) * yRange;
    return {
      name: c.name,
      count: c.count,
      x: Math.min(86, Math.max(14, x)),
      y: Math.min(86, Math.max(13, y)),
      major: majorNames.value.has(c.name),
      active: props.active === c.name,
      alt: i % 2 === 1,
    };
  });
});

const trailPoints = computed(() =>
  stars.value.map((s) => `${s.x.toFixed(1)},${s.y.toFixed(1)}`).join(' '),
);

function useAmap() {
  return appConfig.amapEnabled && hasAmapKey();
}

function markerHtml(city: FootprintCity, index: number) {
  const major = majorNames.value.has(city.name);
  const active = props.active === city.name;
  const alt = index % 2 === 1;
  return `<div class="fpm-pin${major ? ' is-major' : ''}${alt ? ' is-alt' : ''}${active ? ' is-active' : ''}" data-city="${escapeHtml(city.name)}" style="z-index:${100 + (1000 - index)}">
    <span class="fpm-pulse"></span>
    <span class="fpm-dot"></span>
    <span class="fpm-label">${escapeHtml(city.name)}</span>
  </div>`;
}

/** 点亮行政区域时的青色面（经底图滤镜后会呈现参考图里的青绿色高亮） */
const AREA_FILL = '#3cff96';
const AREA_FILL_OPACITY = 0.62;
const AREA_STROKE = '#d8ffd0';
/** 到访省份的淡色底纹（国家视角下也能看到成片的点亮区域） */
const PROVINCE_FILL = '#3cff96';
const PROVINCE_FILL_OPACITY = 0.17;
const PROVINCE_STROKE = '#7dffbe';

function areaStyle(active: boolean) {
  return {
    fillOpacity: active ? 0.82 : AREA_FILL_OPACITY,
    strokeColor: active ? '#ffffff' : AREA_STROKE,
    strokeWeight: active ? 2 : 1.2,
    zIndex: active ? 30 : 20,
  };
}

function clearMarkers() {
  if (map && markers.length) {
    map.remove(markers);
  }
  markers = [];
}

function clearAreas() {
  areaVersion += 1;
  if (map && litAreas.length) {
    for (const area of litAreas) map.remove(area.polygons);
  }
  if (map && provinceAreas.length) {
    for (const area of provinceAreas) map.remove(area.polygons);
  }
  litAreas = [];
  provinceAreas = [];
}

/** 到访省份淡色底纹：国家视角看是成片点亮，放大后城市轮廓再叠在上面 */
async function drawProvinces(version: number) {
  if (!map || !AMapRef) return;
  const AMap = AMapRef;
  const names = [
    ...new Set(
      withCoord.value
        .map((c) => String(c.province || '').trim())
        .filter(Boolean),
    ),
  ];
  if (!names.length) return;

  await Promise.all(
    names.map(async (name) => {
      const area = await loadProvinceArea(AMap, name);
      if (!area || destroyed || version !== areaVersion || !map) return;
      const polygons = area.paths.map(
        (path) =>
          new AMap.Polygon({
            path,
            fillColor: PROVINCE_FILL,
            fillOpacity: PROVINCE_FILL_OPACITY,
            strokeColor: PROVINCE_STROKE,
            strokeOpacity: 0.45,
            strokeWeight: 1,
            zIndex: 10,
            bubble: false,
          }),
      );
      map.add(polygons);
      provinceAreas.push({ name, polygons });
    }),
  );
}

/** 把去过的城市点亮成高德官方行政区轮廓（青色面 + 浅色描边） */
async function drawAreas(version: number) {
  if (!map || !AMapRef) return;
  const AMap = AMapRef;
  const list = withCoord.value;

  await Promise.all(
    list.map(async (city) => {
      const lng = Number(city.lng);
      const lat = Number(city.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

      const area = await loadFootprintArea(AMap, { name: city.name, lng, lat });
      if (!area || destroyed || version !== areaVersion || !map) return;

      const active = props.active === city.name;
      const polygons = area.paths.map((path) => {
        const polygon = new AMap.Polygon({
          path,
          fillColor: AREA_FILL,
          strokeOpacity: 0.95,
          ...areaStyle(active),
          bubble: false,
          cursor: 'pointer',
        });
        polygon.on('click', () => emit('select', city.name));
        return polygon;
      });
      map.add(polygons);
      litAreas.push({ name: city.name, polygons });
    }),
  );
}

function drawMarkers() {
  if (!map || !AMapRef) return;
  clearMarkers();
  clearAreas();

  const list = withCoord.value;
  if (!list.length) return;

  markers = list.map((city, index) => {
    const marker = new AMapRef.Marker({
      position: [city.lng, city.lat],
      content: markerHtml(city, index),
      offset: new AMapRef.Pixel(0, 0),
      zIndex: 110 + (list.length - index),
      extData: { name: city.name },
    });
    marker.on('click', () => emit('select', city.name));
    return marker;
  });

  map.add(markers);

  if (list.length === 1) {
    map.setZoomAndCenter(props.compact ? 4 : 5, [list[0].lng, list[0].lat]);
  } else {
    map.setFitView(
      markers,
      false,
      props.compact ? [22, 56, 72, 22] : [26, 26, 26, 26],
      props.compact ? 5 : 6,
    );
  }

  void drawAreas(areaVersion);
  void drawProvinces(areaVersion);
}

function applyActive() {
  if (!el.value) return;
  el.value.querySelectorAll<HTMLElement>('.fpm-pin').forEach((node) => {
    node.classList.toggle('is-active', node.dataset.city === props.active);
  });
  for (const area of litAreas) {
    const style = areaStyle(area.name === props.active);
    for (const polygon of area.polygons) {
      try {
        polygon.setOptions(style);
      } catch {
        /* ignore */
      }
    }
  }
}

async function init() {
  if (!useAmap() || !el.value) {
    mode.value = 'fallback';
    return;
  }

  try {
    const AMap = await loadAmap();
    if (destroyed || !el.value) return;
    AMapRef = AMap;

    map = new AMap.Map(el.value, {
      zoom: 4,
      center: [104.5, 34.5],
      viewMode: '2D',
      resizeEnable: true,
      layers: [new AMap.TileLayer.Satellite()],
      dragEnable: !props.compact,
      zoomEnable: !props.compact,
      doubleClickZoom: !props.compact,
      scrollWheel: !props.compact,
      touchZoom: !props.compact,
      keyboardEnable: false,
      pitchEnable: false,
      rotateEnable: false,
      showBuildingBlock: false,
    });

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(readyTimer);
        resolve();
      };
      map.on('complete', finish);
      readyTimer = window.setTimeout(finish, 4200);
    });
    if (destroyed) return;

    mode.value = 'amap';
    drawMarkers();
    applyActive();

    ro = new ResizeObserver(() => {
      try {
        map?.resize?.();
      } catch {
        /* ignore */
      }
    });
    ro.observe(el.value);
  } catch (err) {
    console.warn('[footprint] 高德地图加载失败，使用足迹星图:', (err as Error).message);
    if (!destroyed) mode.value = 'fallback';
  }
}

watch(withCoord, () => {
  if (mode.value === 'amap') drawMarkers();
});

watch(
  () => props.active,
  () => applyActive(),
);

onMounted(init);

onBeforeUnmount(() => {
  destroyed = true;
  window.clearTimeout(readyTimer);
  ro?.disconnect();
  clearMarkers();
  clearAreas();
  try {
    map?.destroy?.();
  } catch {
    /* ignore */
  }
  map = null;
});
</script>

<template>
  <div class="fpm" :class="{ compact, dense }">
    <div ref="el" class="fpm-map" :class="{ hidden: mode === 'fallback' }" aria-hidden="true" />

    <div v-if="mode !== 'amap'" class="fpm-abstract" :class="{ loading: mode === 'loading' }">
      <svg class="fpm-grid" viewBox="0 0 320 160" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <pattern id="fpm-dots" width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.8" fill="currentColor" />
          </pattern>
          <radialGradient id="fpm-glow" cx="50%" cy="42%" r="70%">
            <stop offset="0%" stop-color="#3aa7ff" stop-opacity="0.42" />
            <stop offset="60%" stop-color="#1b5f9e" stop-opacity="0.16" />
            <stop offset="100%" stop-color="#0b2740" stop-opacity="0" />
          </radialGradient>
        </defs>
        <rect width="320" height="160" fill="url(#fpm-glow)" />
        <rect width="320" height="160" fill="url(#fpm-dots)" />
        <path
          d="M-10 44 C 62 20, 132 66, 210 44 S 300 32, 336 48"
          fill="none"
          stroke="rgba(255,255,255,.1)"
          stroke-width="1"
        />
        <path
          d="M-10 112 C 76 88, 160 132, 238 106 S 306 92, 336 100"
          fill="none"
          stroke="rgba(255,255,255,.08)"
          stroke-width="1"
        />
      </svg>

      <template v-if="mode === 'fallback'">
        <svg
          v-if="stars.length > 1"
          class="fpm-trail"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline :points="trailPoints" />
        </svg>
        <button
          v-for="(s, i) in stars"
          :key="s.name"
          class="fpm-star"
          :class="{ 'is-major': s.major, 'is-active': s.active, 'is-alt': s.alt }"
          :style="{ left: `${s.x}%`, top: `${s.y}%`, zIndex: 20 + stars.length - i }"
          type="button"
          :aria-label="`${s.name}，${s.count} 篇攻略`"
          @click="emit('select', s.name)"
        >
          <span class="fpm-pulse" />
          <span class="fpm-dot" />
          <span class="fpm-label">{{ s.name }}</span>
        </button>
      </template>

      <span v-else class="fpm-loading-tip">正在绘制足迹…</span>
    </div>
  </div>
</template>

<style scoped>
.fpm {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: inherit;
  background: #0b2038;
  isolation: isolate;
}

.fpm-map {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 1;
  background: #07151f;
  transition: opacity 0.35s ease;
}

/* 卫星底图压暗并偏青绿，贴近高德「足迹」的深青色地形质感；
   只作用于底图画布，DOM 标记与标签不受影响 */
.fpm-map :deep(canvas) {
  filter: brightness(0.7) saturate(1.08) hue-rotate(45deg) contrast(1.05);
}

.fpm-map.hidden {
  opacity: 0;
  pointer-events: none;
}

/* AMap 容器里没有 DOM 高度时给个兜底 */
.fpm-map :deep(.amap-container) {
  width: 100%;
  height: 100%;
  background: #07151f;
}

/* ---------- 通用光点（星图按钮；高德 marker 的样式见下方全局块） ---------- */
.fpm-star {
  position: relative;
  width: 0;
  height: 0;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  font: inherit;
}

.fpm-star .fpm-dot {
  position: absolute;
  left: -2.5px;
  top: -2.5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #ff4d67;
  border: 1px solid #fff;
  box-shadow: 0 0 0 1px rgba(255, 77, 103, 0.28), 0 0 6px rgba(255, 77, 103, 0.75);
  transition: transform 0.16s ease;
}

.fpm-star .fpm-pulse {
  position: absolute;
  left: -6px;
  top: -6px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: rgba(255, 77, 103, 0.4);
  animation: fpm-pulse 2.6s ease-out infinite;
  pointer-events: none;
}

.fpm-star.is-major .fpm-dot {
  width: 6px;
  height: 6px;
  left: -3px;
  top: -3px;
}

.fpm-star.is-major .fpm-pulse {
  left: -7px;
  top: -7px;
  width: 14px;
  height: 14px;
  animation-duration: 2.1s;
}

.fpm-star .fpm-label {
  position: absolute;
  left: 7px;
  top: -5px;
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  color: #16324a;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.02em;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(4, 18, 33, 0.28);
  pointer-events: none;
  transition: background 0.16s ease, color 0.16s ease, transform 0.16s ease;
}

.fpm-star:hover .fpm-dot {
  transform: scale(1.25);
}

.fpm-star.is-active .fpm-dot {
  background: #ffd166;
  box-shadow: 0 0 0 1px rgba(255, 209, 102, 0.3), 0 0 7px rgba(255, 209, 102, 0.9);
  transform: scale(1.2);
}

.fpm-star.is-active .fpm-label {
  background: #ffd166;
  color: #3a2a00;
  transform: translateY(-1px);
}

.fpm-star.is-alt .fpm-label {
  top: 5px;
}

.fpm-star.is-alt.is-active .fpm-label {
  transform: translateY(1px);
}

.compact .fpm-star:not(.is-major):not(.is-active) .fpm-label {
  display: none;
}

.compact .fpm-star.is-active .fpm-label {
  display: inline-flex;
}

.dense .fpm-star:not(.is-major):not(.is-active) .fpm-label {
  display: none;
}

@keyframes fpm-pulse {
  0% {
    transform: scale(0.5);
    opacity: 0.65;
  }
  75% {
    transform: scale(1.65);
    opacity: 0;
  }
  100% {
    transform: scale(1.65);
    opacity: 0;
  }
}

/* ---------- 无地图时的抽象星图 ---------- */
.fpm-abstract {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background:
    radial-gradient(120% 90% at 22% 8%, rgba(66, 170, 255, 0.28), transparent 55%),
    radial-gradient(90% 80% at 88% 92%, rgba(255, 77, 103, 0.22), transparent 58%),
    linear-gradient(145deg, #123a5c 0%, #0c2944 48%, #0a1f35 100%);
  color: #cfe8ff;
}

.fpm-abstract.loading {
  opacity: 0.92;
}

.fpm-grid {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  color: rgba(214, 236, 255, 0.25);
  opacity: 0.55;
}

.fpm-trail {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.fpm-trail polyline {
  fill: none;
  stroke: rgba(255, 209, 102, 0.4);
  stroke-width: 1.2;
  stroke-dasharray: 3 4;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}

.fpm-star {
  position: absolute;
  transform: translate(-50%, -50%);
}

.fpm-loading-tip {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: rgba(214, 236, 255, 0.56);
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .fpm-pulse {
    animation: none;
  }
}
</style>

<!-- 高德 Marker 的内容由 SDK 动态插入，不经过模板编译，需要用全局样式 -->
<style>
.fpm-pin {
  position: relative;
  width: 0;
  height: 0;
  cursor: pointer;
}

.fpm-pin .fpm-dot {
  position: absolute;
  left: -2.5px;
  top: -2.5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #8ffcf4;
  border: 1px solid #ffffff;
  box-shadow: 0 0 0 1px rgba(60, 255, 200, 0.22), 0 0 5px rgba(60, 255, 220, 0.95);
  transition: transform 0.16s ease;
}

.fpm-pin .fpm-pulse {
  display: none;
  position: absolute;
  left: -8px;
  top: -8px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(90, 107, 255, 0.45);
  animation: fpm-pin-pulse 2.4s ease-out infinite;
  pointer-events: none;
}

.fpm-pin.is-major .fpm-dot {
  width: 6px;
  height: 6px;
  left: -3px;
  top: -3px;
}

.fpm-pin .fpm-label {
  position: absolute;
  left: 7px;
  top: -5px;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 3px;
  border-radius: 0;
  background: transparent;
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.02em;
  white-space: nowrap;
  text-shadow:
    0 0 3px rgba(3, 15, 22, 0.95),
    0 1px 2px rgba(0, 0, 0, 0.95),
    0 0 8px rgba(0, 0, 0, 0.65);
  box-shadow: none;
  pointer-events: none;
  transition: color 0.16s ease, transform 0.16s ease;
}

.fpm-pin.is-major .fpm-label {
  font-size: 11.5px;
  font-weight: 700;
}

.fpm-pin:hover .fpm-dot {
  transform: scale(1.3);
}

/* 选中城市：参考高德的蓝紫色定位光点（白圈 + 脉冲光环） */
.fpm-pin.is-active .fpm-dot {
  left: -3.5px;
  top: -3.5px;
  width: 7px;
  height: 7px;
  background: #5a6bff;
  border: 1.5px solid #ffffff;
  box-shadow: 0 0 0 2px rgba(90, 107, 255, 0.35), 0 0 8px rgba(90, 107, 255, 0.95);
  transform: none;
}

.fpm-pin.is-active .fpm-pulse {
  display: block;
}

.fpm-pin.is-active .fpm-label {
  background: transparent;
  color: #f2fffe;
  text-shadow:
    0 0 6px rgba(90, 255, 240, 0.95),
    0 0 2px rgba(0, 0, 0, 1),
    0 1px 3px rgba(0, 0, 0, 1);
  transform: none;
}

.fpm-pin.is-alt .fpm-label {
  top: 5px;
}

.fpm-pin.is-alt.is-active .fpm-label {
  transform: none;
}

.fpm.compact .fpm-pin:not(.is-major):not(.is-active) .fpm-label {
  display: none;
}

.fpm.compact .fpm-pin.is-active .fpm-label {
  display: inline-flex;
}

.fpm.dense .fpm-pin:not(.is-major):not(.is-active) .fpm-label {
  display: none;
}

@keyframes fpm-pin-pulse {
  0% {
    transform: scale(0.5);
    opacity: 0.65;
  }
  75% {
    transform: scale(1.65);
    opacity: 0;
  }
  100% {
    transform: scale(1.65);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .fpm-pin .fpm-pulse {
    animation: none;
  }
}
</style>
