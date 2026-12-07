<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { RouteResult, Stop, TravelMode } from '@/types';
import { MODE_META, formatDistance, formatDuration } from '@/lib/mode';
import { hasAmapKey } from '@/lib/amap-loader';
import { appConfig } from '@/api/config';
import AmapView from './AmapView.vue';
import AppIcon from './AppIcon.vue';
import ModeIcon from './ModeIcon.vue';

const props = withDefaults(
  defineProps<{
    route: RouteResult | null;
    stops?: Stop[];
    mode?: TravelMode;
    height?: number;
    loading?: boolean;
  }>(),
  { stops: () => [], mode: 'walking', height: 380, loading: false },
);

const broken = ref(false);
const useAmap = computed(
  () =>
    appConfig.amapEnabled &&
    hasAmapKey() &&
    props.route?.source === 'amap' &&
    !broken.value,
);

/* ---------- 画布尺寸跟随容器 ---------- */
const wrapEl = ref<HTMLElement | null>(null);
const VW = ref(820);
const VH = ref(400);
let ro: ResizeObserver | null = null;

onMounted(() => {
  const el = wrapEl.value;
  if (!el) return;
  const update = () => {
    VW.value = Math.max(260, Math.round(el.clientWidth));
    VH.value = Math.max(180, Math.round(el.clientHeight));
  };
  update();
  ro = new ResizeObserver(update);
  ro.observe(el);
});

onBeforeUnmount(() => ro?.disconnect());

const padX = computed(() => Math.round(Math.max(34, Math.min(VW.value * 0.06, 76))));
const padTop = computed(() => Math.round(Math.max(62, Math.min(VH.value * 0.18, 96))));
const padBottom = computed(() => Math.round(Math.max(42, Math.min(VH.value * 0.13, 68))));

/** 所有轨迹点：优先用分段折线，其次用地点连直线 */
const allPoints = computed(() => {
  const legs = props.route?.legs || [];
  if (legs.length) return legs.flatMap((l) => l.polyline);
  if (props.route?.polyline?.length) return props.route.polyline;
  return props.stops.map((s) => ({ lng: s.lng, lat: s.lat }));
});

interface Box {
  minLng: number;
  minLat: number;
  maxLat: number;
  kx: number;
  s: number;
  ox: number;
  oy: number;
}

const box = computed<Box | null>(() => {
  const pts = allPoints.value;
  if (pts.length < 2) return null;
  const lngs = pts.map((p) => p.lng);
  const lats = pts.map((p) => p.lat);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const dx = Math.max((maxLng - minLng) * kx, 1e-4);
  const dy = Math.max(maxLat - minLat, 1e-4);
  const innerW = Math.max(60, VW.value - padX.value * 2);
  const innerH = Math.max(60, VH.value - padTop.value - padBottom.value);
  const s = Math.min(innerW / dx, innerH / dy);
  return {
    minLng,
    minLat,
    maxLat,
    kx,
    s,
    ox: padX.value + (innerW - dx * s) / 2,
    oy: padTop.value + (innerH - dy * s) / 2,
  };
});

function project(lng: number, lat: number) {
  const b = box.value;
  if (!b) return { x: VW.value / 2, y: VH.value / 2 };
  return {
    x: b.ox + (lng - b.minLng) * b.kx * b.s,
    y: b.oy + (b.maxLat - lat) * b.s,
  };
}

function toPath(points: { lng: number; lat: number }[]) {
  if (points.length < 2) return '';
  return points
    .map((p, i) => {
      const q = project(p.lng, p.lat);
      return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    })
    .join(' ');
}

/** 每一段：自己的颜色、线型、以及中点的交通工具标签 */
const legShapes = computed(() => {
  const legs = props.route?.legs || [];
  if (!legs.length) return [];

  const placed: { x: number; y: number }[] = [];

  const lenPx = (pts: { lng: number; lat: number }[]) => {
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const a = project(pts[i - 1].lng, pts[i - 1].lat);
      const b = project(pts[i].lng, pts[i].lat);
      total += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return total;
  };

  return legs.map((leg) => {
    const pts = leg.polyline;
    const midIdx = Math.max(1, Math.floor(pts.length / 2));
    const here = project(pts[midIdx]?.lng ?? leg.from.lng, pts[midIdx]?.lat ?? leg.from.lat);
    const next = project(
      pts[Math.min(midIdx + 1, pts.length - 1)]?.lng ?? leg.to.lng,
      pts[Math.min(midIdx + 1, pts.length - 1)]?.lat ?? leg.to.lat,
    );

    // 沿路线法线方向偏移，避免压在折线和地点标记上；短段偏移更远一点
    const dx = next.x - here.x;
    const dy = next.y - here.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    const OFF = lenPx(pts) < 70 ? 46 : 22;
    if (
      here.x + nx * OFF < 24 ||
      here.x + nx * OFF > VW.value - 24 ||
      here.y + ny * OFF < 20 ||
      here.y + ny * OFF > VH.value - 20
    ) {
      nx = -nx;
      ny = -ny;
    }

    const pos = { x: here.x + nx * OFF, y: here.y + ny * OFF };
    // 段太短时只显示图标，避免文字挤在一起
    const compact = lenPx(pts) < 90;
    const tooClose = placed.some((p) => Math.hypot(p.x - pos.x, p.y - pos.y) < 16);
    if (!tooClose) placed.push(pos);

    return {
      key: leg.index,
      d: toPath(pts),
      color: leg.color,
      dashed: leg.mode === 'walking',
      badge: tooClose
        ? null
        : {
            x: pos.x,
            y: pos.y,
            color: leg.color,
            icon: MODE_META[leg.mode]?.icon || 'walk',
            text: compact ? '' : `${leg.modeLabel} ${formatDuration(leg.duration)}`,
          },
    };
  });
});

/** 兼容没有 legs 的旧数据 */
const fallbackPath = computed(() => {
  if (props.route?.legs?.length) return '';
  return toPath(props.route?.polyline?.length ? props.route.polyline : props.stops);
});

const markers = computed(() =>
  props.stops.map((s, i) => ({
    ...s,
    ...project(s.lng, s.lat),
    label: i === 0 ? '起' : i === props.stops.length - 1 ? '终' : String(i),
    kind: i === 0 ? 'start' : i === props.stops.length - 1 ? 'end' : 'mid',
  })),
);

const streetLines = computed(() => {
  let seed = 1337 + Math.round(VW.value);
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const lines: { x1: number; y1: number; x2: number; y2: number; w: number }[] = [];
  for (let i = 0; i < 12; i += 1) {
    const horizontal = i % 2 === 0;
    const tilt = (rand() - 0.5) * 90;
    if (horizontal) {
      const y = rand() * VH.value;
      lines.push({ x1: -20, y1: y, x2: VW.value + 20, y2: y + tilt, w: 1 + rand() * 1.6 });
    } else {
      const x = rand() * VW.value;
      lines.push({ x1: x, y1: -20, x2: x + tilt, y2: VH.value + 20, w: 1 + rand() * 1.6 });
    }
  }
  return lines;
});

const mapModeIcon = computed(() =>
  props.route?.mixed ? 'mixed' : MODE_META[props.mode]?.icon || 'walk',
);
const mapModeLabel = computed(() => props.route?.modeLabel || MODE_META[props.mode]?.label || '');
const mapColor = computed(() => props.route?.color || MODE_META[props.mode]?.color || '#4b4b53');
</script>

<template>
  <div
    ref="wrapEl"
    class="route-map"
    :class="{ compact: height < 300 }"
    :style="{ height: `${height}px` }"
  >
    <AmapView
      v-if="useAmap && route"
      :route="route"
      :stops="stops"
      @error="broken.value = true"
    />

    <div v-else class="schematic">
      <svg :viewBox="`0 0 ${VW} ${VH}`" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="rm-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f8fafc" />
            <stop offset="100%" stop-color="#edf2f7" />
          </linearGradient>
          <filter id="rm-shadow" x="-60%" y="-60%" width="220%" height="220%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.6" flood-opacity="0.2" />
          </filter>
        </defs>

        <rect :width="VW" :height="VH" fill="url(#rm-bg)" />

        <g stroke="#dfe7ee" fill="none">
          <line
            v-for="(l, i) in streetLines"
            :key="i"
            :x1="l.x1"
            :y1="l.y1"
            :x2="l.x2"
            :y2="l.y2"
            :stroke-width="l.w"
          />
        </g>

        <circle
          :cx="VW / 2"
          :cy="VH / 2"
          :r="Math.min(VW, VH) * 0.34"
          fill="none"
          stroke="#dbe5ee"
          stroke-width="1"
          stroke-dasharray="3 8"
          opacity="0.7"
        />

        <!-- 分段路线：每段用自己的颜色，步行用虚线 -->
        <g v-for="leg in legShapes" :key="`leg-${leg.key}`">
          <path
            :d="leg.d"
            fill="none"
            :stroke="leg.color"
            stroke-width="10"
            stroke-linecap="round"
            stroke-linejoin="round"
            opacity="0.13"
          />
          <path
            :d="leg.d"
            fill="none"
            :stroke="leg.color"
            stroke-width="4"
            stroke-linecap="round"
            stroke-linejoin="round"
            :stroke-dasharray="leg.dashed ? '1 9' : undefined"
          />
        </g>

        <path
          v-if="fallbackPath"
          :d="fallbackPath"
          fill="none"
          :stroke="mapColor"
          stroke-width="4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- 地点标记 -->
        <g v-for="(m, i) in markers" :key="`${m.name}-${i}`">
          <template v-if="m.kind === 'start'">
            <circle
              :cx="m.x"
              :cy="m.y"
              r="12.5"
              fill="#16a34a"
              stroke="#fff"
              stroke-width="3"
              filter="url(#rm-shadow)"
            />
            <text :x="m.x" :y="m.y + 4.4" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">
              起
            </text>
          </template>

          <template v-else-if="m.kind === 'end'">
            <path
              :d="`M${m.x} ${m.y + 19} L${m.x - 8.6} ${m.y - 1} A9.4 9.4 0 1 1 ${m.x + 8.6} ${m.y - 1} Z`"
              fill="#ff2b4e"
              stroke="#fff"
              stroke-width="2.5"
              filter="url(#rm-shadow)"
            />
            <circle :cx="m.x" :cy="m.y - 2.4" r="3.8" fill="#fff" />
          </template>

          <template v-else>
            <circle
              :cx="m.x"
              :cy="m.y"
              r="10"
              fill="#fff"
              stroke="#4b4b53"
              stroke-width="2.4"
              filter="url(#rm-shadow)"
            />
            <text
              :x="m.x"
              :y="m.y + 3.6"
              text-anchor="middle"
              font-size="10.5"
              font-weight="700"
              fill="#4b4b53"
            >
              {{ m.label }}
            </text>
          </template>

          <text
            :x="m.x"
            :y="m.kind === 'end' ? m.y + 32 : m.y + 25"
            text-anchor="middle"
            font-size="11.5"
            font-weight="600"
            fill="#3a3a42"
            stroke="#ffffff"
            stroke-width="3"
            stroke-linejoin="round"
            paint-order="stroke"
          >
            {{ m.name }}
          </text>
        </g>
      </svg>

      <!-- 每一段的交通工具标签（HTML 层，方便放图标） -->
      <div
        v-for="leg in legShapes"
        v-show="leg.badge"
        :key="`badge-${leg.key}`"
        class="leg-badge"
        :class="{ 'is-icon': !leg.badge?.text }"
        :style="{
          left: `${leg.badge?.x}px`,
          top: `${leg.badge?.y}px`,
          color: leg.badge?.color,
          borderColor: `${leg.badge?.color}33`,
        }"
      >
        <ModeIcon :name="leg.badge?.icon || 'walk'" :size="12" />
        <span v-if="leg.badge?.text">{{ leg.badge.text }}</span>
      </div>

      <div v-if="loading" class="map-loading">
        <span class="spinner" />
        正在规划路线…
      </div>

      <div class="legend">
        <span class="legend-mode" :style="{ color: mapColor }">
          <ModeIcon :name="mapModeIcon" :size="15" />
          {{ mapModeLabel }}
        </span>
        <span class="sep" />
        <strong>{{ formatDuration(route?.duration) }}</strong>
        <span class="sep" />
        <span>{{ formatDistance(route?.distance) }}</span>
      </div>

      <div class="source-note">
        <template v-if="route?.source === 'amap'">
          <i class="dot ok" />
          {{ appConfig.amapEnabled ? '高德实时路线' : '高德真实路线' }}
          <span v-if="!appConfig.amapEnabled" class="hint">
            <AppIcon name="compass" :size="12" />
            底图需 Web端(JS API) Key
          </span>
        </template>
        <template v-else>
          <i class="dot demo" /> 演示路线
          <span class="hint">
            <AppIcon name="compass" :size="12" />
            配置高德 Key 后可显示真实道路
          </span>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.route-map {
  position: relative;
  width: 100%;
  overflow: hidden;
  background: #eef2f6;
}

.schematic {
  position: relative;
  width: 100%;
  height: 100%;
}

.schematic > svg {
  width: 100%;
  height: 100%;
  display: block;
}

/* 每段中间的「步行 4 分钟」小标签 */
.leg-badge {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.4;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(20, 20, 30, 0.12);
  pointer-events: none;
}

/* 只有图标时收成一个小药丸 */
.leg-badge.is-icon {
  padding: 3px 5px;
}

.map-loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(247, 249, 251, 0.72);
  backdrop-filter: blur(2px);
  font-size: 13px;
  color: var(--ink-3);
}

.spinner {
  width: 14px;
  height: 14px;
  border: 2px solid #d5dde5;
  border-top-color: var(--brand);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.legend {
  position: absolute;
  left: 12px;
  top: 12px;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 34px;
  padding: 0 13px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.95);
  box-shadow: 0 2px 12px rgba(20, 20, 30, 0.12);
  font-size: 12.5px;
  color: var(--ink-2);
  backdrop-filter: blur(6px);
}

.legend-mode {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
}

.legend strong {
  color: var(--ink);
  font-weight: 700;
}

.sep {
  width: 1px;
  height: 12px;
  background: var(--line-2);
}

.source-note {
  position: absolute;
  right: 12px;
  top: 12px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  font-size: 11px;
  color: var(--ink-3);
  box-shadow: 0 1px 6px rgba(20, 20, 30, 0.08);
}

.source-note .hint {
  display: none;
}

/* 小尺寸（例如发布页预览）只保留时长图例 */
.compact .source-note,
.compact .leg-badge {
  display: none;
}

.compact .legend {
  height: 30px;
  font-size: 11.5px;
}

@media (min-width: 720px) {
  .source-note .hint {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--muted);
  }
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
}

.dot.ok {
  background: #16a34a;
}

.dot.demo {
  background: #f59e0b;
}
</style>
