<script setup lang="ts">
import { hashCode } from '@/lib/mode';
import type { Scene } from '@/types';

const props = withDefaults(
  defineProps<{
    seed?: string;
    scene?: Scene;
    label?: string;
    ratio?: number;
  }>(),
  { seed: 'travel', scene: 'city', label: '', ratio: 0.75 },
);

type Palette = [string, string, string, string];

const PALETTES: Record<Scene, Palette[]> = {
  lake: [
    ['#dff0f8', '#93c6dd', '#3c7f9a', '#1e4d63'],
    ['#eaf5ea', '#a8cdb6', '#5d9480', '#2d5c4b'],
  ],
  sea: [
    ['#ffe9d4', '#ffb68e', '#df7a63', '#9c4a44'],
    ['#d7ecf9', '#8ec8e8', '#3f8fbe', '#215f86'],
  ],
  city: [
    ['#ffdbe4', '#ff9fb5', '#b85b76', '#6f2f45'],
    ['#e0e5ff', '#9dabef', '#4e5cb6', '#2a3070'],
    ['#ffe7c9', '#f5b97e', '#c4774a', '#7d4526'],
  ],
  mountain: [
    ['#e9f4ec', '#b9dac6', '#6ea98b', '#3c6653'],
    ['#f8ecd8', '#e3c69f', '#ad8a5f', '#6a5033'],
  ],
  desert: [
    ['#ffefcd', '#f8cb8d', '#d99a52', '#96602f'],
    ['#fbe6d6', '#eeb896', '#c47f5c', '#874d35'],
  ],
};

const SCENES: Scene[] = ['lake', 'sea', 'city', 'mountain', 'desert'];

function makeRng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const h = hashCode(String(props.seed));
const scene: Scene = props.scene && PALETTES[props.scene] ? props.scene : SCENES[h % SCENES.length];

// 每个 seed 用同一组随机数，保证「同一篇攻略的封面永远一样」
const rand = makeRng(h + 7);
const paletteList = PALETTES[scene];
const [c1, c2, c3, c4] = paletteList[h % paletteList.length];

const sun = {
  x: 46 + rand() * 210,
  y: 52 + rand() * 58,
  r: 20 + rand() * 16,
};

const buildings = Array.from({ length: 11 }, (_, i) => {
  const w = 16 + rand() * 26;
  return {
    x: i * 28 - 6 + rand() * 6,
    w,
    h: 34 + rand() * 118,
    o: 0.24 + rand() * 0.42,
  };
});

const ridges = [
  { y: 250, amp: 46, o: 0.55, color: c3 },
  { y: 276, amp: 34, o: 0.75, color: c4 },
];

function ridgePath(y: number, amp: number, phase: number) {
  const pts: string[] = [`M0 400 L0 ${y}`];
  for (let x = 0; x <= 300; x += 30) {
    const yy = y - Math.abs(Math.sin((x + phase) / 46)) * amp;
    pts.push(`L${x} ${yy.toFixed(1)}`);
  }
  pts.push('L300 400 Z');
  return pts.join(' ');
}

const duneA = `M0 400 L0 300 Q 70 252 150 296 T 300 286 L300 400 Z`;
const duneB = `M0 400 L0 340 Q 90 300 170 336 T 300 328 L300 400 Z`;
</script>

<template>
  <div class="cover-art" :style="{ aspectRatio: String(1 / ratio) }">
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" role="img" :aria-label="label">
      <defs>
        <linearGradient :id="`sky-${h}`" x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0%" :stop-color="c1" />
          <stop offset="62%" :stop-color="c2" />
          <stop offset="100%" :stop-color="c2" />
        </linearGradient>
        <radialGradient :id="`sun-${h}`">
          <stop offset="0%" stop-color="#fffdf5" stop-opacity="0.98" />
          <stop offset="100%" stop-color="#fff1c9" stop-opacity="0.1" />
        </radialGradient>
      </defs>

      <rect width="300" height="400" :fill="`url(#sky-${h})`" />
      <circle :cx="sun.x" :cy="sun.y" :r="sun.r * 2.4" :fill="`url(#sun-${h})`" opacity="0.85" />
      <circle :cx="sun.x" :cy="sun.y" :r="sun.r * 0.62" fill="#fffdf3" opacity="0.95" />

      <!-- 远山 / 城市天际线 / 沙丘 -->
      <template v-if="scene === 'city'">
        <g opacity="0.9">
          <rect
            v-for="(b, i) in buildings"
            :key="i"
            :x="b.x"
            :y="330 - b.h"
            :width="b.w"
            :height="b.h"
            :fill="c3"
            :opacity="b.o"
            rx="2"
          />
        </g>
        <rect y="330" width="300" height="70" :fill="c4" opacity="0.9" />
        <g :fill="c1" opacity="0.32">
          <rect
            v-for="(b, i) in buildings.slice(0, 9)"
            :key="`w-${i}`"
            :x="b.x + 5"
            :y="340 - b.h + 10"
            :width="3"
            height="5"
            rx="1"
          />
        </g>
      </template>

      <template v-else-if="scene === 'sea'">
        <path :d="duneA" :fill="c1" opacity="0.5" />
        <rect y="262" width="300" height="138" :fill="c3" opacity="0.55" />
        <rect y="262" width="300" height="138" :fill="c4" opacity="0.18" />
        <g :stroke="c1" stroke-width="2.4" fill="none" opacity="0.5" stroke-linecap="round">
          <path d="M18 300q14-9 28 0t28 0 28 0" />
          <path d="M120 330q14-9 28 0t28 0 28 0" />
          <path d="M40 362q14-9 28 0t28 0 28 0" />
          <path d="M180 296q14-9 28 0t28 0" />
        </g>
      </template>

      <template v-else-if="scene === 'desert'">
        <path :d="duneA" :fill="c2" opacity="0.9" />
        <path :d="duneB" :fill="c3" opacity="0.92" />
        <path :d="duneB" fill="none" :stroke="c1" stroke-width="1.5" opacity="0.35" />
        <path :d="duneA" fill="none" :stroke="c1" stroke-width="1.5" opacity="0.3" />
      </template>

      <template v-else>
        <path
          v-for="(r, i) in ridges"
          :key="i"
          :d="ridgePath(r.y, r.amp, i * 37)"
          :fill="r.color"
          :opacity="r.o"
        />
        <path
          v-if="scene === 'lake'"
          d="M0 322 L300 322 L300 400 L0 400 Z"
          :fill="c4"
          opacity="0.9"
        />
        <g v-if="scene === 'lake'" :stroke="c1" stroke-width="2" opacity="0.28" fill="none">
          <path d="M30 344h52M150 356h64M60 376h40M210 340h44" stroke-linecap="round" />
        </g>
      </template>

      <text
        v-if="label"
        x="24"
        y="372"
        fill="#ffffff"
        fill-opacity="0.94"
        font-size="30"
        font-weight="700"
        letter-spacing="2"
        style="font-family: var(--font); text-shadow: 0 2px 12px rgba(0, 0, 0, 0.18)"
      >
        {{ label }}
      </text>
    </svg>
  </div>
</template>

<style scoped>
.cover-art {
  width: 100%;
  overflow: hidden;
  background: #f2f2f6;
}

.cover-art svg {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
