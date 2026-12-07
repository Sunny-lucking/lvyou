<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { Message, UserCard } from '@/types';
import UserAvatar from '@/components/UserAvatar.vue';
import AppIcon from '@/components/AppIcon.vue';

const route = useRoute();
const router = useRouter();

const other = ref<UserCard | null>(null);
const messages = ref<Message[]>([]);
const loading = ref(true);
const error = ref('');
const text = ref('');
const sending = ref(false);
const listEl = ref<HTMLElement | null>(null);

const conversationId = computed(() => String(route.params.id));

/** 间隔超过 10 分钟才显示时间，避免每条都带时间很吵 */
const rows = computed(() =>
  messages.value.map((m, i) => {
    const prev = messages.value[i - 1];
    const gap = prev
      ? new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime()
      : Infinity;
    return { message: m, showTime: gap > 10 * 60 * 1000 };
  }),
);

function formatTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (sameDay) return hm;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function nearBottom() {
  const el = listEl.value;
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 90;
}

function scrollToBottom(smooth = false) {
  const el = listEl.value;
  if (!el) return;
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
}

async function load(first = false) {
  try {
    const res = await api.conversation(conversationId.value);
    other.value = res.conversation.other;
    const grew = res.messages.length !== messages.value.length;
    const stick = first || nearBottom();
    messages.value = res.messages;
    error.value = '';
    if (first) document.title = `${other.value?.name || '私信'} · 培歌行`;
    if (stick && (first || grew)) {
      await nextTick();
      scrollToBottom(!first);
    }
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
}

async function send() {
  const value = text.value.trim();
  if (!value || sending.value) return;

  sending.value = true;
  try {
    const res = await api.sendMessage(conversationId.value, value);
    text.value = '';
    messages.value = [...messages.value, res.message];
    await nextTick();
    scrollToBottom(true);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    sending.value = false;
  }
}

let timer: number | undefined;

onMounted(async () => {
  await load(true);
  timer = window.setInterval(() => load(false), 4000);
});

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
});
</script>

<template>
  <div class="page thread-page">
    <div class="thread">
      <header class="thread-head">
        <button class="back" type="button" aria-label="返回" @click="router.back()">
          <AppIcon name="back" :size="18" />
        </button>
        <RouterLink v-if="other" :to="`/user/${other.id}`" class="who">
          <UserAvatar :name="other.name" :color="other.avatarColor" :src="other.avatar" :size="34" />
          <span>{{ other.name }}</span>
        </RouterLink>
        <span v-else class="who placeholder">私信</span>
      </header>

      <div ref="listEl" class="thread-body">
        <div v-if="loading" class="skeleton" style="height: 64px; border-radius: 16px" />

        <p v-else-if="error" class="hint err">{{ error }}</p>

        <div v-else-if="!messages.length" class="hint">还没有消息，先打个招呼吧 👋</div>

        <template v-else>
          <div v-for="row in rows" :key="row.message.id" class="msg-row">
            <span v-if="row.showTime" class="stamp">{{ formatTime(row.message.createdAt) }}</span>
            <div class="msg" :class="row.message.mine ? 'mine' : 'theirs'">
              <p>{{ row.message.text }}</p>
            </div>
          </div>
        </template>
      </div>

      <form class="composer" @submit.prevent="send">
        <input
          v-model="text"
          type="text"
          maxlength="500"
          placeholder="说点什么…"
          enterkeyhint="send"
          aria-label="消息内容"
        />
        <button class="send" type="submit" :disabled="!text.trim() || sending" aria-label="发送">
          <AppIcon name="send" :size="18" />
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
.thread-page {
  padding: 0;
}

.thread {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - var(--header-h));
  max-width: 720px;
  margin: 0 auto;
  background: var(--bg);
}

.thread-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: #fff;
  border-bottom: 1px solid var(--line);
  flex: none;
}

.back {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--ink-2);
}

.back:active {
  background: var(--bg-3);
}

.who {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink);
  min-width: 0;
}

.who span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.who.placeholder {
  font-weight: 500;
  color: var(--muted);
}

.thread-body {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px 12px 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hint {
  margin: 30px auto;
  font-size: 12.5px;
  color: var(--muted);
  text-align: center;
}

.hint.err {
  color: var(--brand);
}

.stamp {
  display: block;
  margin: 12px auto 6px;
  font-size: 11px;
  color: var(--muted);
  text-align: center;
}

.msg-row {
  display: flex;
  flex-direction: column;
}

.msg {
  max-width: 76%;
  padding: 9px 13px;
  border-radius: 16px;
  font-size: 14px;
  line-height: 1.55;
  word-break: break-word;
  white-space: pre-wrap;
}

.msg.theirs {
  align-self: flex-start;
  background: #fff;
  border: 1px solid var(--line);
  border-bottom-left-radius: 6px;
}

.msg.mine {
  align-self: flex-end;
  background: var(--brand);
  color: #fff;
  border-bottom-right-radius: 6px;
}

.composer {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px calc(8px + env(safe-area-inset-bottom));
  background: #fff;
  border-top: 1px solid var(--line);
}

.composer input {
  flex: 1;
  min-width: 0;
  height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: var(--bg-2);
  outline: none;
  font-size: 14px;
}

.composer input:focus {
  border-color: #ffb7c4;
  background: #fff;
}

.send {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--brand);
  color: #fff;
}

.send:disabled {
  opacity: 0.45;
}

@media (min-width: 641px) {
  .thread-page {
    padding: 16px 0 24px;
  }

  .thread {
    height: min(720px, calc(100dvh - 140px));
    border-radius: 16px;
    border: 1px solid var(--line);
    overflow: hidden;
  }
}
</style>
