<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { RouteResult } from '@/types';
import { loadAmap } from '@/lib/amap-loader';
import { formatDuration } from '@/lib/mode';

const props = defineProps<{
  route: RouteResult;
  stops: { name: string; lng: number; lat: number }[];
}>();

const emit = defineEmits<{ error: [] }>();

const el = ref<HTMLDivElement | null>(null);
const failed = ref(false);

let map: any = null;
let overlays: any[] = [];
let mapReady = false;
let readyTimer: number | undefined;

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}

/** 底图瓦片迟迟加载不出来（Key 类型不对、域名没白名单、断网）时回退 SVG */
function armTimeout() {
  window.clearTimeout(readyTimer);
  readyTimer = window.setTimeout(() => {
    if (!mapReady) {
      failed.value = true;
      emit('error');
    }
  }, 7000);
}

async function draw() {
  try {
    const AMap = await loadAmap();
    if (!el.value) return;

    if (!map) {
      map = new AMap.Map(el.value, {
        zoom: 12,
        viewMode: '2D',
        resizeEnable: true,
        mapStyle: 'amap://styles/normal',
      });
      map.on('complete', () => {
        mapReady = true;
        window.clearTimeout(readyTimer);
      });
      armTimeout();
    }

    map.remove(overlays);
    overlays = [];

    const legs = props.route.legs || [];

    if (legs.length) {
      // 每一段单独画，用自己的颜色；步行用虚线
      for (const leg of legs) {
        const path = (leg.polyline || []).map((p) => [p.lng, p.lat]);
        if (path.length < 2) continue;
        overlays.push(
          new AMap.Polyline({
            path,
            strokeColor: leg.color,
            strokeWeight: 5,
            strokeOpacity: 0.92,
            strokeStyle: leg.mode === 'walking' ? 'dashed' : 'solid',
            lineJoin: 'round',
            lineCap: 'round',
            isOutline: true,
            outlineColor: '#ffffff',
            borderWeight: 1.2,
          }),
        );

        // 段中点标出交通工具与耗时
        const mid = leg.polyline[Math.floor(leg.polyline.length / 2)] || leg.from;
        overlays.push(
          new AMap.Marker({
            position: [mid.lng, mid.lat],
            content: `<div class="amap-leg-badge" style="color:${leg.color};border-color:${leg.color}55">${leg.modeLabel} ${formatDuration(leg.duration)}</div>`,
            offset: new AMap.Pixel(0, -12),
            zIndex: 110 + leg.index,
          }),
        );
      }
    } else {
      const path = props.route.polyline.map((p) => [p.lng, p.lat]);
      overlays.push(
        new AMap.Polyline({
          path,
          strokeColor: props.route.color,
          strokeWeight: 6,
          strokeOpacity: 0.92,
          lineJoin: 'round',
          lineCap: 'round',
          showDir: true,
          isOutline: true,
          outlineColor: '#ffffff',
          borderWeight: 1.5,
        }),
      );
    }

    props.stops.forEach((s, i) => {
      const isStart = i === 0;
      const isEnd = i === props.stops.length - 1;
      const cls = isStart ? 'start' : isEnd ? 'end' : 'mid';
      const text = isStart ? '起' : isEnd ? '终' : String(i);
      const html = `<div class="amap-pin ${cls}"><span>${text}</span><b>${escapeHtml(s.name)}</b></div>`;
      overlays.push(
        new AMap.Marker({
          position: [s.lng, s.lat],
          content: html,
          offset: new AMap.Pixel(-12, -12),
          zIndex: 120 + i,
        }),
      );
    });

    map.add(overlays);
    map.setFitView(overlays, false, [70, 70, 70, 70]);
    failed.value = false;
  } catch (err) {
    console.warn('[amap] 渲染失败:', err);
    failed.value = true;
    emit('error');
  }
}

onMounted(draw);
watch(() => props.route, draw, { deep: true });
onBeforeUnmount(() => {
  window.clearTimeout(readyTimer);
  map?.destroy?.();
  map = null;
  overlays = [];
});

defineExpose({ failed });
</script>

<template>
  <div class="amap-wrap">
    <div ref="el" class="amap-canvas" />
    <div v-if="failed" class="amap-failed">地图加载失败，已回退到示意图</div>
  </div>
</template>

<style scoped>
.amap-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 240px;
  background: #eef2f6;
}

.amap-canvas {
  width: 100%;
  height: 100%;
}

.amap-failed {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.85);
  color: var(--ink-3);
  font-size: 13px;
}
</style>

<style>
/* 高德 Marker 的 content 是注入的 HTML，样式必须不 scoped */
.amap-pin {
  display: flex;
  flex-direction: column;
  align-items: center;
  transform: translateY(-4px);
  pointer-events: none;
}

.amap-pin span {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  background: #ff2b4e;
  border: 2px solid #fff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
}

.amap-pin.start span {
  background: #16a34a;
}

.amap-pin.mid span {
  background: #4b4b53;
  font-size: 11px;
}

.amap-pin b {
  margin-top: 4px;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.94);
  color: #1b1b1f;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
}

.amap-leg-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
  pointer-events: none;
}
</style>
