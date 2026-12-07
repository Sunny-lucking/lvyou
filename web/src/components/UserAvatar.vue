<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    name?: string;
    color?: string;
    src?: string | null;
    size?: number;
  }>(),
  { name: '', color: '#ff2b4e', src: null, size: 32 },
);

const initial = computed(() => (props.name || '行').trim().slice(0, 1));
</script>

<template>
  <span
    class="ua"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
      fontSize: `${Math.round(size * 0.42)}px`,
      background: src ? '#f2f2f6' : color,
    }"
  >
    <img v-if="src" :src="src" :alt="name || '头像'" loading="lazy" />
    <template v-else>{{ initial }}</template>
  </span>
</template>

<style scoped>
.ua {
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  overflow: hidden;
  color: #fff;
  font-weight: 700;
  line-height: 1;
  flex: none;
  user-select: none;
}

.ua img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
</style>
