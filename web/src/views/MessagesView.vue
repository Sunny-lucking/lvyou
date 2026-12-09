<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api } from '@/api/client';
import type { ConversationSummary } from '@/types';
import { relativeTime } from '@/lib/mode';
import { refreshUnread } from '@/stores/messages';
import UserAvatar from '@/components/UserAvatar.vue';
import AppIcon from '@/components/AppIcon.vue';

const items = ref<ConversationSummary[]>([]);
const loading = ref(true);

async function load() {
  loading.value = true;
  try {
    const res = await api.conversations();
    items.value = res.items;
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  await load();
  refreshUnread();
});
</script>

<template>
  <div class="page messages">
    <div class="container narrow">
      <header class="head">
        <h1>消息</h1>
        <p>私信你的旅伴，约时间、问路线都行</p>
      </header>

      <div v-if="loading" class="rows">
        <div v-for="i in 4" :key="i" class="skeleton row-skeleton" />
      </div>

      <div v-else-if="!items.length" class="empty">
        <p class="emoji">💬</p>
        <h3>还没有私信</h3>
        <p class="muted tiny">在别人的主页点「私信」，就能开始聊天。</p>
        <RouterLink to="/" class="btn btn-primary btn-sm">去发现</RouterLink>
      </div>

      <div v-else class="rows">
        <RouterLink
          v-for="c in items"
          :key="c.id"
          :to="`/messages/${c.id}`"
          class="row"
          :class="{ unread: c.unread > 0 }"
        >
          <UserAvatar
            :name="c.other?.name"
            :color="c.other?.avatarColor || '#ff2b4e'"
            :src="c.other?.avatar"
            :size="48"
          />
          <span class="row-body">
            <span class="line1">
              <b>{{ c.other?.name || '用户' }}</b>
              <span class="time">{{ relativeTime(c.lastAt) }}</span>
            </span>
            <span class="line2">
              <AppIcon v-if="c.lastKind === 'voice'" name="mic" :size="11" class="kind" />
              <AppIcon v-else-if="c.lastKind === 'image'" name="image" :size="11" class="kind" />
              {{ c.lastText || '还没有消息' }}
            </span>
          </span>
          <span v-if="c.unread" class="badge">{{ c.unread > 99 ? '99+' : c.unread }}</span>
          <AppIcon v-else name="arrow" :size="14" class="arrow" />
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.narrow {
  max-width: 640px;
}

.head {
  padding: 18px 2px 12px;
}

.head h1 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.head p {
  margin-top: 5px;
  font-size: 12.5px;
  color: var(--muted);
}

.rows {
  display: flex;
  flex-direction: column;
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 2px;
  border-bottom: 1px solid var(--line);
}

.row:active {
  background: var(--bg-2);
}

.row-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.line1 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.line1 b {
  font-size: 14.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.time {
  flex: none;
  font-size: 11px;
  color: var(--muted);
}

.line2 {
  font-size: 12.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}

.line2 .kind {
  flex: none;
  color: var(--brand);
  opacity: 0.85;
}

.row.unread .line2 {
  color: var(--ink-2);
  font-weight: 500;
}

.badge {
  flex: none;
  min-width: 19px;
  height: 19px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  display: grid;
  place-items: center;
}

.arrow {
  color: var(--line-2);
  flex: none;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 70px 0;
  text-align: center;
}

.emoji {
  font-size: 34px;
}

.empty h3 {
  font-size: 15px;
  font-weight: 600;
}

.row-skeleton {
  height: 74px;
  margin-bottom: 2px;
}
</style>
