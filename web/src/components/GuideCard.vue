<script setup lang="ts">
import { computed } from 'vue';
import type { GuideSummary } from '@/types';
import { MODE_META, compactNumber, hashCode, relativeTime } from '@/lib/mode';
import CoverArt from './CoverArt.vue';
import AppIcon from './AppIcon.vue';
import ModeIcon from './ModeIcon.vue';
import UserAvatar from './UserAvatar.vue';

const props = defineProps<{ guide: GuideSummary }>();

const ratio = computed(() => {
  const options = [0.72, 0.84, 0.95, 0.78, 1];
  return options[hashCode(props.guide.id) % options.length];
});

const modeMeta = computed(() => {
  const r = props.guide.route;
  if (!r) return null;
  const mixed =
    (Array.isArray(r.modes) && new Set(r.modes).size > 1) || String(r.mode) === 'mixed';
  const meta = MODE_META[r.mode as keyof typeof MODE_META] || MODE_META.walking;
  return {
    mixed,
    icon: mixed ? 'mixed' : meta.icon,
    label: mixed ? '混合交通' : meta.label,
    stops: r.stopCount,
  };
});

const initial = computed(() => (props.guide.author?.name || '旅').slice(0, 1));
</script>

<template>
  <RouterLink :to="`/guide/${guide.id}`" class="gcard" :class="{ 'is-link': true }">
    <div class="cover">
      <img v-if="guide.cover" :src="guide.cover" :alt="guide.title" loading="lazy" />
      <CoverArt
        v-else
        :seed="guide.id"
        :scene="guide.scene"
        :ratio="ratio"
        :label="guide.city"
      />
      <span v-if="(guide.imageCount || 0) > 1" class="multi-badge">
        <AppIcon name="image" :size="11" />
        {{ guide.imageCount }}
      </span>
      <span v-if="modeMeta" class="mode-badge">
        <ModeIcon :name="modeMeta.icon" :size="12" />
        {{ modeMeta.label }}
        <i v-if="modeMeta.stops">· {{ modeMeta.stops }} 站</i>
      </span>
    </div>

    <div class="body">
      <h3 class="title">{{ guide.title }}</h3>

      <div v-if="guide.tags?.length" class="tags">
        <span v-for="t in guide.tags.slice(0, 2)" :key="t" class="tag">{{ t }}</span>
        <span v-if="guide.city" class="tag city">{{ guide.city }}</span>
      </div>

      <div v-if="guide.reason" class="reason">✦ {{ guide.reason }}</div>

      <div class="foot">
        <div class="author">
          <UserAvatar
            :name="guide.author?.name"
            :color="guide.author?.avatarColor || '#ff2b4e'"
            :src="guide.author?.avatar"
            :size="18"
          />
          <span class="name">{{ guide.author?.name }}</span>
        </div>
        <div class="right">
          <span class="time">{{ relativeTime(guide.createdAt) }}</span>
          <span class="like">
            <AppIcon name="heart" :size="13" />
            {{ compactNumber(guide.stats?.likes) }}
          </span>
        </div>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.gcard {
  display: block;
  border-radius: 14px;
  overflow: hidden;
  background: #fff;
  border: 1px solid var(--line);
  box-shadow: var(--shadow-1);
  transition: transform 0.2s cubic-bezier(0.22, 0.61, 0.36, 1), box-shadow 0.2s ease;
}

.gcard:hover {
  transform: translateY(-3px);
  box-shadow: var(--shadow-2);
}

.cover {
  position: relative;
  overflow: hidden;
}

.cover img {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
}

.mode-badge {
  position: absolute;
  left: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: rgba(15, 15, 20, 0.52);
  color: #fff;
  font-size: 11px;
  font-weight: 500;
  backdrop-filter: blur(6px);
}

.multi-badge {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(15, 15, 20, 0.5);
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
  backdrop-filter: blur(6px);
}

.mode-badge i {
  font-style: normal;
  opacity: 0.86;
}

.body {
  padding: 10px 11px 11px;
}

.title {
  font-size: 14px;
  line-height: 1.45;
  font-weight: 600;
  letter-spacing: -0.005em;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.tags {
  display: flex;
  gap: 5px;
  margin-top: 8px;
  overflow: hidden;
}

.tags .tag {
  flex: none;
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag.city {
  color: var(--brand);
  background: var(--brand-soft);
}

.reason {
  margin-top: 7px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--brand);
  opacity: 0.9;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
}

.author {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.avatar {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex: none;
}

.name {
  font-size: 12px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.time {
  font-size: 11px;
  color: var(--muted);
}

.like {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--ink-3);
}
</style>
