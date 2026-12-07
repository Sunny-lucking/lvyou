<script setup lang="ts">
import type { RouteStep } from '@/types';
import { formatDistance, formatDuration } from '@/lib/mode';
import ModeIcon from './ModeIcon.vue';

defineProps<{ steps: RouteStep[] }>();

const ICON: Record<string, string> = {
  walk: 'walk',
  transit: 'bus',
  drive: 'car',
  ride: 'bike',
};
</script>

<template>
  <ol class="timeline">
    <li v-for="(step, i) in steps" :key="i" class="step" :class="`k-${step.kind}`">
      <span class="dot">
        <ModeIcon :name="ICON[step.kind] || 'walk'" :size="13" />
      </span>

      <div class="content">
        <p class="ins">{{ step.instruction }}</p>
        <div class="meta">
          <span v-if="step.lineName" class="line-tag">{{ step.lineName }}</span>
          <span v-if="step.distance" class="m">
            {{ formatDistance(step.distance) }}
          </span>
          <span v-if="step.duration" class="d">
            {{ formatDuration(step.duration) }}
          </span>
        </div>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
}

.step {
  position: relative;
  display: flex;
  gap: 12px;
  padding-bottom: 18px;
}

.step:last-child {
  padding-bottom: 0;
}

/* 连接线 */
.step::before {
  content: '';
  position: absolute;
  left: 13px;
  top: 28px;
  bottom: 2px;
  width: 2px;
  background: repeating-linear-gradient(
    to bottom,
    var(--line-2) 0,
    var(--line-2) 4px,
    transparent 4px,
    transparent 8px
  );
}

.step:last-child::before {
  display: none;
}

.dot {
  position: relative;
  z-index: 1;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--bg-3);
  color: var(--ink-2);
  border: 1px solid var(--line-2);
}

.k-walk .dot {
  color: #ff7a1a;
  background: #fff5ec;
  border-color: #ffe0c4;
}

.k-transit .dot {
  color: #0f9d58;
  background: #eefaf2;
  border-color: #cbead8;
}

.k-drive .dot {
  color: #2f6bff;
  background: #eef3ff;
  border-color: #d3e0ff;
}

.k-ride .dot {
  color: #7c3aed;
  background: #f5f1ff;
  border-color: #e0d5fb;
}

.k-stop .dot {
  color: var(--brand);
  background: var(--brand-soft);
  border-color: var(--brand-soft-2);
}

.content {
  flex: 1;
  min-width: 0;
  padding-top: 2px;
}

.ins {
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink-2);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--muted);
}

.line-tag {
  padding: 1px 7px;
  border-radius: 5px;
  background: #eefaf2;
  color: #0f7a45;
  font-weight: 600;
  font-size: 11.5px;
}

.d {
  color: var(--ink-3);
  font-weight: 500;
}
</style>
