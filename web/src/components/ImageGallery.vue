<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ images: string[]; alt?: string }>();

const index = ref(0);
const scroller = ref<HTMLElement | null>(null);

const total = computed(() => props.images.length);

function onScroll() {
  const el = scroller.value;
  if (!el || !el.clientWidth) return;
  index.value = Math.min(
    total.value - 1,
    Math.max(0, Math.round(el.scrollLeft / el.clientWidth)),
  );
}

function go(i: number) {
  const el = scroller.value;
  if (!el) return;
  const target = Math.min(total.value - 1, Math.max(0, i));
  el.scrollTo({ left: target * el.clientWidth, behavior: 'smooth' });
}
</script>

<template>
  <div class="gallery">
    <div ref="scroller" class="track" @scroll.passive="onScroll">
      <div v-for="(src, i) in images" :key="`${src}-${i}`" class="slide">
        <!-- 背景用同一张图模糊铺满，前景完整显示不裁切 -->
        <img class="bg" :src="src" alt="" aria-hidden="true" />
        <img
          class="fg"
          :src="src"
          :alt="alt ? `${alt} 第 ${i + 1} 张` : `图片 ${i + 1}`"
          loading="lazy"
          @click="go(i + 1 >= total ? 0 : i + 1)"
        />
      </div>
    </div>

    <template v-if="total > 1">
      <span class="counter">{{ index + 1 }} / {{ total }}</span>

      <button
        class="nav prev"
        type="button"
        aria-label="上一张"
        :disabled="index === 0"
        @click="go(index - 1)"
      >
        <AppIcon name="back" :size="16" />
      </button>
      <button
        class="nav next"
        type="button"
        aria-label="下一张"
        :disabled="index === total - 1"
        @click="go(index + 1)"
      >
        <AppIcon name="arrow" :size="16" />
      </button>

      <div class="dots">
        <button
          v-for="(_, i) in images"
          :key="i"
          class="dot"
          :class="{ on: i === index }"
          type="button"
          :aria-label="`第 ${i + 1} 张`"
          @click="go(i)"
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
.gallery {
  position: relative;
  background: #f3f3f6;
}

.track {
  position: relative;
  z-index: 0;
  display: flex;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.track::-webkit-scrollbar {
  display: none;
}

.slide {
  position: relative;
  flex: 0 0 100%;
  aspect-ratio: 16 / 9;
  max-height: 300px;
  display: grid;
  place-items: center;
  overflow: hidden;
  scroll-snap-align: start;
  scroll-snap-stop: always;
  background: #f2f2f5;
}

/* 模糊铺底，防止竖图两侧留白 */
.slide .bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(26px) saturate(1.15);
  transform: scale(1.12);
  opacity: 0.5;
  pointer-events: none;
}

/* 前景完整显示，不裁切 */
.slide .fg {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  cursor: pointer;
}

@media (max-width: 640px) {
  .slide {
    aspect-ratio: 3 / 2;
    max-height: 300px;
  }
}

.counter {
  position: absolute;
  z-index: 2;
  right: 12px;
  top: 12px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(15, 15, 20, 0.55);
  color: #fff;
  font-size: 11.5px;
  font-weight: 600;
  backdrop-filter: blur(4px);
}

.nav {
  position: absolute;
  z-index: 2;
  top: 50%;
  transform: translateY(-50%);
  cursor: pointer;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.9);
  color: var(--ink-2);
  box-shadow: 0 2px 10px rgba(20, 20, 30, 0.16);
  transition: opacity 0.15s ease, background 0.15s ease;
}

.nav:disabled {
  opacity: 0;
  pointer-events: none;
}

.nav:hover {
  background: #fff;
}

.prev {
  left: 10px;
}

.next {
  right: 10px;
}

.dots {
  position: absolute;
  z-index: 2;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  display: flex;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(15, 15, 20, 0.32);
  backdrop-filter: blur(4px);
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.55);
  transition: width 0.2s ease, background 0.2s ease;
}

.dot.on {
  width: 14px;
  border-radius: 999px;
  background: #fff;
}
</style>
