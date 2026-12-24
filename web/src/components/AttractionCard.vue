<script setup lang="ts">
import type { Attraction } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import CoverArt from '@/components/CoverArt.vue';

defineProps<{
  item: Attraction;
  active?: boolean;
}>();
</script>

<template>
  <RouterLink
    :id="`at-${item.id}`"
    :to="`/attractions/${item.id}`"
    class="attraction-card"
    :class="{ 'is-active': active }"
  >
    <span class="ac-cover">
      <img
        v-if="item.cover"
        :src="item.cover"
        :alt="item.name"
        loading="lazy"
        @error="($event.target as HTMLImageElement).style.display = 'none'"
      />
      <CoverArt v-else :seed="item.id" :scene="item.category" :ratio="1" />
    </span>
    <span class="ac-body">
      <span class="ac-title">
        {{ item.name }}
        <i v-if="item.level" class="ac-level">{{ item.level }}</i>
        <i v-if="item.online" class="ac-online">在线</i>
      </span>
      <span class="ac-meta">
        {{ [item.province, item.city === item.province ? '' : item.city, item.categoryLabel].filter(Boolean).join(' · ') }}
        <template v-if="item.rating"> · <b>{{ item.rating }}</b> 分</template>
      </span>
      <span class="ac-foot">
        <span v-if="item.guideCount">{{ item.guideCount }} 篇相关攻略</span>
        <span v-else>{{ item.district || item.address || '点击查看景点详情' }}</span>
        <AppIcon name="arrow" :size="13" />
      </span>
    </span>
  </RouterLink>
</template>

<style scoped>
.attraction-card {
  display: flex;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #fff;
  text-decoration: none;
  color: inherit;
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.attraction-card:hover,
.attraction-card.is-active { border-color: var(--brand); transform: translateY(-1px); }

.ac-cover {
  flex: none;
  width: 84px;
  height: 84px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--bg-3);
}
.ac-cover img { width: 100%; height: 100%; object-fit: cover; }

.ac-body { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 5px; }
.ac-title { font-size: 15px; font-weight: 700; color: var(--ink); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ac-level { font-style: normal; font-size: 10.5px; padding: 1px 5px; border-radius: 4px; background: var(--brand-soft); color: var(--brand); font-weight: 700; }
.ac-online { font-style: normal; font-size: 10px; padding: 1px 5px; border-radius: 4px; background: var(--bg-3); color: var(--ink-3); }
.ac-meta { font-size: 12px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ac-meta b { color: #e8912b; }
.ac-foot { font-size: 11.5px; color: var(--ink-3); display: flex; align-items: center; justify-content: space-between; gap: 8px; }

@media (max-width: 640px) {
  .ac-cover { width: 66px; height: 66px; }
  .ac-title { font-size: 14px; }
}
</style>
