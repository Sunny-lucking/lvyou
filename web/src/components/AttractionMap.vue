<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Attraction } from '@/types';
import { appConfig } from '@/api/config';
import { hasAmapKey, loadAmap } from '@/lib/amap-loader';

const props = withDefaults(
  defineProps<{
    items: Attraction[];
    activeId?: string;
  }>(),
  { activeId: '' },
);
const emit = defineEmits<{ select: [id: string] }>();

const el = ref<HTMLElement | null>(null);
const failed = ref(false);
let AMapRef: any = null;
let map: any = null;
let markers: any[] = [];
let ro: ResizeObserver | null = null;
let destroyed = false;
let wideView = false;

function escapeHtml(s: string) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c] || c));
}

function markerHtml(a: Attraction, active: boolean, showLabel: boolean) {
  return `<div class="atpin${active ? ' is-active' : ''}${showLabel ? ' has-label' : ''}" data-id="${escapeHtml(a.id)}">
    <span class="atpin-dot"></span>
    <span class="atpin-label">${escapeHtml(a.name)}</span>
  </div>`;
}

function clearMarkers() {
  if (map && markers.length) map.remove(markers);
  markers = [];
}

function drawMarkers() {
  if (!map || !AMapRef) return;
  map.resize();
  clearMarkers();
  const list = props.items.filter((a) => Number.isFinite(a.lng) && Number.isFinite(a.lat)).slice(0, 180);
  if (!list.length) return;
  const showLabelForAll = list.length <= 12;
  markers = list.map((a, i) => {
    const active = a.id === props.activeId;
    const m = new AMapRef.Marker({
      position: [a.lng, a.lat],
      content: markerHtml(a, active, showLabelForAll || active),
      offset: new AMapRef.Pixel(0, 0),
      zIndex: active ? 200 : 100 + (list.length - i),
    });
    m.on('click', () => emit('select', a.id));
    return m;
  });
  map.add(markers);
  const lngs = list.map((a) => Number(a.lng));
  const lats = list.map((a) => Number(a.lat));
  const spanLng = Math.max(...lngs) - Math.min(...lngs);
  const spanLat = Math.max(...lats) - Math.min(...lats);
  if (list.length === 1) {
    wideView = false;
    map.setZoomAndCenter(11, [list[0].lng, list[0].lat]);
  } else if (spanLng < 12 && spanLat < 10) {
    wideView = false;
    map.setFitView(markers, false, [36, 36, 36, 36], 8);
  } else {
    wideView = true;
    map.setZoomAndCenter(3.8, [104, 32]);
  }
}

function applyActive() {
  if (!el.value) return;
  el.value.querySelectorAll<HTMLElement>('.atpin').forEach((node) => {
    node.classList.toggle('is-active', node.dataset.id === props.activeId);
  });
}

async function init() {
  if (!el.value || !appConfig.amapEnabled || !hasAmapKey()) {
    failed.value = true;
    return;
  }
  try {
    AMapRef = await loadAmap();
    if (destroyed || !el.value) return;
    map = new AMapRef.Map(el.value, {
      zoom: 4.5,
      minZoom: 3.5,
      maxZoom: 18,
      center: [104.5, 35],
      viewMode: '2D',
      resizeEnable: true,
    });
    drawMarkers();
    ro = new ResizeObserver(() => {
      map?.resize();
      if (wideView) map?.setZoomAndCenter(4.2, [105, 28]);
    });
    ro.observe(el.value);
  } catch {
    failed.value = true;
  }
}

onMounted(init);
onBeforeUnmount(() => {
  destroyed = true;
  ro?.disconnect();
  clearMarkers();
  try { map?.destroy(); } catch { /* ignore */ }
  map = null;
});

watch(() => props.items, drawMarkers);
watch(() => props.activeId, applyActive);
</script>

<template>
  <div class="atmap">
    <div ref="el" class="atmap-canvas" />
    <div v-if="failed" class="atmap-fallback">
      地图暂不可用，可切换到列表浏览景点
    </div>
  </div>
</template>

<style scoped>
.atmap {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #eef2f5;
}

.atmap-canvas {
  width: 100%;
  height: 100%;
}

.atmap-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 13px;
  color: var(--ink-3);
}
</style>

<style>
.atpin {
  position: relative;
  width: 0;
  height: 0;
  cursor: pointer;
}

.atpin-dot {
  position: absolute;
  left: -5px;
  top: -5px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #ff4d67;
  border: 2px solid #fff;
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.35);
}

.atpin-label {
  display: none;
  position: absolute;
  left: 9px;
  top: -9px;
  height: 18px;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.92);
  color: #1c2b3a;
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  pointer-events: none;
}

.atpin.is-active .atpin-dot {
  left: -7px;
  top: -7px;
  width: 14px;
  height: 14px;
  background: #5a6bff;
  box-shadow: 0 0 0 4px rgba(90, 107, 255, 0.28);
}

.atpin.has-label .atpin-label,
.atpin.is-active .atpin-label {
  display: inline-block;
}

.atpin.is-active .atpin-label {
  background: #5a6bff;
  color: #fff;
}
</style>
