<script setup lang="ts">
import { ref } from 'vue';
import type { RouteLeg } from '@/types';
import { MODE_META, formatDistance, formatDuration } from '@/lib/mode';
import ModeIcon from './ModeIcon.vue';
import StepTimeline from './StepTimeline.vue';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ legs: RouteLeg[] }>();

const PREVIEW = 3;
const expanded = ref<number[]>([]);

const isOpen = (i: number) => expanded.value.includes(i);

function toggle(i: number) {
  expanded.value = isOpen(i)
    ? expanded.value.filter((x) => x !== i)
    : [...expanded.value, i];
}

const stepsOf = (leg: RouteLeg, i: number) =>
  isOpen(i) ? leg.steps : leg.steps.slice(0, PREVIEW);

const iconOf = (mode: string) =>
  MODE_META[mode as keyof typeof MODE_META]?.icon || 'walk';
</script>

<template>
  <div class="legs">
    <section v-for="(leg, i) in legs" :key="leg.index" class="leg">
      <header class="leg-head">
        <span
          class="leg-ico"
          :style="{ background: `${leg.color}14`, color: leg.color, borderColor: `${leg.color}33` }"
        >
          <ModeIcon :name="iconOf(leg.mode)" :size="14" />
        </span>

        <div class="leg-text">
          <p class="pair">
            <b>{{ leg.from.name }}</b>
            <AppIcon name="arrow" :size="12" />
            <b>{{ leg.to.name }}</b>
          </p>
          <p class="meta">
            <span class="mode" :style="{ color: leg.color }">{{ leg.modeLabel }}</span>
            <i>·</i>{{ formatDistance(leg.distance) }}
            <i>·</i>{{ formatDuration(leg.duration) }}
          </p>
          <p v-if="leg.fallback" class="fallback">
            这一段没有{{ leg.modeLabel }}方案，按打车估算
          </p>
        </div>

        <span class="leg-no">第 {{ leg.index }} 段</span>
      </header>

      <div class="leg-steps">
        <StepTimeline :steps="stepsOf(leg, i)" />
        <button
          v-if="leg.steps.length > PREVIEW"
          class="more"
          type="button"
          @click="toggle(i)"
        >
          {{ isOpen(i) ? '收起步骤' : `展开 ${leg.steps.length} 步` }}
          <AppIcon
            name="chevron"
            :size="12"
            :style="{ transform: isOpen(i) ? 'rotate(180deg)' : '' }"
          />
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.legs {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.leg {
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 12px 14px 10px;
  background: #fff;
}

.leg-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px dashed var(--line-2);
}

.leg-ico {
  width: 30px;
  height: 30px;
  border-radius: 10px;
  border: 1px solid;
  display: grid;
  place-items: center;
  flex: none;
}

.leg-text {
  flex: 1;
  min-width: 0;
}

.pair {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: var(--ink);
  line-height: 1.4;
  min-width: 0;
}

.pair b {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pair :deep(svg) {
  color: var(--muted);
  flex: none;
}

.meta {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 4px;
}

.meta .mode {
  font-weight: 600;
}

.meta i {
  font-style: normal;
  opacity: 0.5;
}

.fallback {
  margin-top: 3px;
  font-size: 11px;
  color: #b4791a;
  background: #fff8ec;
  border: 1px solid #ffe6c2;
  border-radius: 6px;
  padding: 1px 7px;
  display: inline-block;
}

.leg-no {
  flex: none;
  font-size: 11px;
  color: var(--muted);
  background: var(--bg-2);
  padding: 2px 8px;
  border-radius: 999px;
}

.leg-steps {
  padding-top: 12px;
}

.more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  margin-top: 6px;
  padding: 7px 0;
  border-radius: 9px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  font-size: 12px;
  color: var(--ink-3);
  transition: all 0.15s ease;
}

.more:hover {
  background: var(--brand-soft);
  border-color: #ffd0d9;
  color: var(--brand);
}
</style>
