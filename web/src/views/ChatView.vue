<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, streamChat } from '@/api/client';
import { renderMarkdown } from '@/lib/markdown';
import type { ChatMessage, ChatSummary } from '@/types';
import { auth } from '@/stores/auth';
import {
  createConversation,
  deleteConversation,
  isServerBacked,
  listConversations,
  loadConversation,
  migrateLocalToServer,
  renameConversation,
  saveConversation,
} from '@/stores/chat';
import AppIcon from '@/components/AppIcon.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';

interface Source {
  id: string;
  title: string;
  city: string;
}

interface Msg {
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[];
  streaming?: boolean;
  thinking?: string;
}

const ACTIVE_KEY = 'lvx_ai_active';

const router = useRouter();

const msgs = ref<Msg[]>([]);
const draft = ref('');
const streaming = ref(false);
const isMock = ref(true);
const suggestions = ref<string[]>([]);
const fallbackNote = ref('');
const scroller = ref<HTMLDivElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
let controller: AbortController | null = null;

/* ---------------- 会话记录 ---------------- */
const convId = ref<string>('');
const convs = ref<ChatSummary[]>([]);
const historyOpen = ref(false);
const loadingConv = ref(false);
const renamingId = ref('');
const renameDraft = ref('');
const confirmDelete = ref<ChatSummary | null>(null);
const toast = ref('');

const synced = computed(() => isServerBacked());
const currentTitle = computed(
  () => convs.value.find((c) => c.id === convId.value)?.title || '新对话',
);

function showToast(msg: string) {
  toast.value = msg;
  window.setTimeout(() => {
    if (toast.value === msg) toast.value = '';
  }, 1800);
}

function formatTime(iso: string) {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 把页面上的消息转成可存储的结构（去掉 streaming 之类的临时字段） */
function persistable(): ChatMessage[] {
  return msgs.value
    .filter((m) => m.content.trim())
    .map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.sources?.length ? { sources: m.sources } : {}),
      ...(m.thinking ? { thinking: m.thinking } : {}),
    }));
}

async function refreshList() {
  try {
    convs.value = await listConversations();
  } catch {
    convs.value = [];
  }
}

async function persist() {
  if (!convId.value) return;
  const payload = persistable();
  if (!payload.length) return;
  await saveConversation(convId.value, payload);
  localStorage.setItem(ACTIVE_KEY, convId.value);
  await refreshList();
}

async function openConversation(id: string) {
  if (streaming.value) stop();
  historyOpen.value = false;
  loadingConv.value = true;
  try {
    const conv = await loadConversation(id);
    if (!conv) {
      showToast('这条对话已经不存在了');
      await refreshList();
      return;
    }
    convId.value = conv.id;
    msgs.value = (conv.messages || []).map((m) => ({ ...m }));
    localStorage.setItem(ACTIVE_KEY, conv.id);
    fallbackNote.value = '';
    await scrollToBottom();
  } finally {
    loadingConv.value = false;
  }
}

async function newConversation() {
  if (streaming.value) stop();
  await persist();
  convId.value = '';
  msgs.value = [];
  fallbackNote.value = '';
  localStorage.removeItem(ACTIVE_KEY);
  historyOpen.value = false;
  draft.value = '';
  await nextTick();
  inputEl.value?.focus();
}

async function removeConversation(c: ChatSummary) {
  confirmDelete.value = c;
}

async function doRemove() {
  const c = confirmDelete.value;
  if (!c) return;
  await deleteConversation(c.id);
  confirmDelete.value = null;
  if (c.id === convId.value) {
    convId.value = '';
    msgs.value = [];
    localStorage.removeItem(ACTIVE_KEY);
  }
  await refreshList();
  showToast('已删除');
}

function startRename(c: ChatSummary) {
  renamingId.value = c.id;
  renameDraft.value = c.title;
}

async function commitRename() {
  const id = renamingId.value;
  const title = renameDraft.value.trim();
  renamingId.value = '';
  if (!id || !title) return;
  await renameConversation(id, title);
  await refreshList();
}

/* ---------------- 聊天 ---------------- */
async function scrollToBottom() {
  await nextTick();
  const el = scroller.value;
  if (el) el.scrollTop = el.scrollHeight;
}

async function send(text?: string) {
  const content = (text ?? draft.value).trim();
  if (!content || streaming.value) return;

  fallbackNote.value = '';
  draft.value = '';
  if (inputEl.value) inputEl.value.style.height = 'auto';

  // 第一次提问时才真正建会话，避免点进来就产生空记录
  if (!convId.value) {
    try {
      const conv = await createConversation([]);
      convId.value = conv.id;
      localStorage.setItem(ACTIVE_KEY, conv.id);
    } catch {
      showToast('保存对话失败，本次聊天不会被记录');
    }
  }

  msgs.value.push({ role: 'user', content });
  const history = msgs.value
    .filter((m) => m.content.trim())
    .map((m) => ({ role: m.role, content: m.content }));
  msgs.value.push({ role: 'assistant', content: '', streaming: true, sources: [] });
  const idx = msgs.value.length - 1;

  streaming.value = true;
  controller = new AbortController();
  await scrollToBottom();

  await streamChat(
    history,
    {
      onMeta: (p) => {
        if (p.sources) msgs.value[idx].sources = p.sources;
        if (typeof p.mock === 'boolean') isMock.value = p.mock;
        if (p.fallback && p.error) fallbackNote.value = p.error;
      },
      onSources: (list) => {
        msgs.value[idx].sources = list;
      },
      onThinking: (d) => {
        msgs.value[idx].thinking = (msgs.value[idx].thinking || '') + d;
        scrollToBottom();
      },
      onDelta: (d) => {
        msgs.value[idx].content += d;
        scrollToBottom();
      },
      onDone: () => {
        msgs.value[idx].streaming = false;
      },
      onError: (err) => {
        msgs.value[idx].streaming = false;
        msgs.value[idx].content += `\n\n> 助手暂时连不上：${err.message}`;
      },
    },
    controller.signal,
  );

  msgs.value[idx].streaming = false;
  streaming.value = false;
  controller = null;
  scrollToBottom();
  await persist();
}

function stop() {
  controller?.abort();
  streaming.value = false;
  const last = msgs.value[msgs.value.length - 1];
  if (last?.streaming) last.streaming = false;
  persist();
}

function onInput() {
  const el = inputEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}

async function reset() {
  await newConversation();
}

/* ---------------- 登录后把本地记录搬到服务端 ---------------- */
// 页面挂载时 auth 往往已经就绪（main.ts 里 initAuth 先于 mount），
// 所以必须 immediate，否则这个 watch 永远不会触发。
watch(
  () => auth.user?.id,
  async (id) => {
    if (!id) return;
    const moved = await migrateLocalToServer(id);
    if (moved) showToast(`已把 ${moved} 条本地对话同步到账号`);
    await refreshList();
  },
  { immediate: true },
);

onMounted(async () => {
  try {
    const res = await api.suggestions();
    suggestions.value = res.items;
    isMock.value = res.mock;
  } catch {
    suggestions.value = ['大理 3 天怎么玩？', '成都 city walk 要多久？'];
  }

  await refreshList();

  // 恢复上次打开的对话
  const last = localStorage.getItem(ACTIVE_KEY);
  if (last) {
    const conv = await loadConversation(last);
    if (conv) {
      convId.value = conv.id;
      msgs.value = (conv.messages || []).map((m) => ({ ...m }));
      await scrollToBottom();
    } else {
      localStorage.removeItem(ACTIVE_KEY);
    }
  }
});
</script>

<template>
  <div class="page chat-page">
    <div class="container chat-layout">
      <!-- 对话主区 -->
      <main class="chat-main">
        <header class="chat-head">
          <button class="history-btn" type="button" aria-label="对话记录" @click="historyOpen = true">
            <AppIcon name="clock" :size="17" />
            <i v-if="convs.length" class="h-count">{{ convs.length }}</i>
          </button>
          <div class="titles">
            <h1>{{ msgs.length ? currentTitle : 'AI 旅行助手' }}</h1>
            <p>{{ msgs.length ? `${msgs.filter((m) => m.role === 'user').length} 轮对话 · 已自动保存` : '路线、交通、耗时、花费，一次问清楚' }}</p>
          </div>
          <span class="badge" :class="isMock ? 'demo' : 'live'">
            {{ isMock ? 'Mock 回答' : '已接入模型' }}
          </span>
          <button class="clear" type="button" title="新对话" @click="reset">
            <AppIcon name="plus" :size="15" />
          </button>
        </header>

        <div v-if="loadingConv" class="conv-loading">
          <i class="spin" aria-hidden="true" />
          正在打开对话…
        </div>

        <div ref="scroller" class="messages">
          <div v-if="!msgs.length" class="welcome">
            <div class="welcome-orb"><AppIcon name="compass" :size="26" /></div>
            <h2>想去哪儿？我帮你排</h2>
            <p>告诉我城市、天数和玩法（暴走 / 慢慢逛 / 自驾），我会给出路线、交通方式和时间预估。</p>
            <div class="suggest-grid">
              <button
                v-for="s in suggestions"
                :key="s"
                class="suggest"
                type="button"
                @click="send(s)"
              >
                <AppIcon name="arrow" :size="13" />
                {{ s }}
              </button>
            </div>
          </div>

          <div v-for="(m, i) in msgs" :key="i" class="msg" :class="m.role">
            <span v-if="m.role === 'assistant'" class="msg-avatar">
              <AppIcon name="sparkles" :size="14" />
            </span>
            <div class="msg-body">
              <div v-if="m.thinking" class="thinking">
                <span class="think-label">推理中</span>
                <p>{{ m.thinking }}</p>
              </div>
              <div class="bubble">
                <div v-if="m.role === 'assistant'" class="md" v-html="renderMarkdown(m.content)" />
                <p v-else class="plain">{{ m.content }}</p>
                <span v-if="m.streaming" class="caret" />
              </div>

              <div v-if="m.sources?.length" class="sources">
                <span class="src-label">参考攻略</span>
                <RouterLink
                  v-for="s in m.sources"
                  :key="s.id"
                  :to="`/guide/${s.id}`"
                  class="src-card"
                >
                  <AppIcon name="route" :size="13" />
                  <span>
                    <strong>{{ s.title }}</strong>
                    <small>{{ s.city }}</small>
                  </span>
                </RouterLink>
              </div>
            </div>
          </div>
        </div>

        <p v-if="fallbackNote" class="fallback-note">
          真实模型调用失败，已用内置回答：{{ fallbackNote }}
        </p>

        <form class="composer" @submit.prevent="send()">
          <textarea
            ref="inputEl"
            v-model="draft"
            rows="1"
            placeholder="比如：大理 2 天，想骑电动车环湖"
            @input="onInput"
            @keydown.enter.exact.prevent="send()"
          />
          <button v-if="streaming" class="stop" type="button" @click="stop">停止</button>
          <button
            v-else
            class="btn btn-primary send"
            type="submit"
            :disabled="!draft.trim()"
            aria-label="发送"
          >
            <AppIcon name="send" :size="16" />
          </button>
        </form>
      </main>

      <!-- 侧边 -->
      <aside class="chat-side">
        <div class="side-card">
          <div class="side-head">
            <h3>对话记录</h3>
            <button class="mini-new" type="button" @click="newConversation">新对话</button>
          </div>
          <p class="tiny muted">
            {{ synced ? '已登录，记录会同步到账号' : '未登录，记录只存在这台浏览器' }}
          </p>

          <ul v-if="convs.length" class="side-convs">
            <li
              v-for="c in convs.slice(0, 8)"
              :key="c.id"
              class="side-conv"
              :class="{ on: c.id === convId }"
              @click="openConversation(c.id)"
            >
              <span class="sc-title">{{ c.title }}</span>
              <span class="sc-meta">{{ formatTime(c.updatedAt) }} · {{ c.count }} 条</span>
            </li>
          </ul>
          <p v-else class="tiny muted empty-hint">还没有记录，问一句就会自动保存。</p>

          <button v-if="convs.length > 8" class="see-all" type="button" @click="historyOpen = true">
            查看全部 {{ convs.length }} 条
          </button>

          <RouterLink v-if="!synced" :to="`/login?redirect=/chat`" class="sync-tip">
            登录后记录可跨设备同步 →
          </RouterLink>
        </div>

        <div class="side-card">
          <h3>可以这样问</h3>
          <p class="tiny muted">越具体，回答越准</p>
          <ul class="tips">
            <li>「西湖环湖走一圈要多久？」</li>
            <li>「重庆晚上看夜景坐什么车？」</li>
            <li>「鼓浪屿一天怎么安排？」</li>
          </ul>
        </div>

        <div class="side-card accent">
          <h3>想要真实路线？</h3>
          <p class="tiny">
            配置高德 Key 后，页面上的路线会从「示意」变成真实道路、真实公交和真实耗时。
            申请方式见项目 README。
          </p>
        </div>
      </aside>
    </div>

    <!-- 对话记录抽屉 -->
    <Transition name="drawer">
      <div v-if="historyOpen" class="drawer-mask" @click.self="historyOpen = false">
        <div class="drawer">
          <header class="drawer-head">
            <h2>对话记录</h2>
            <button class="drawer-close" type="button" aria-label="关闭" @click="historyOpen = false">
              <AppIcon name="close" :size="18" />
            </button>
          </header>

          <button class="drawer-new" type="button" @click="newConversation">
            <AppIcon name="plus" :size="15" />
            新对话
          </button>

          <p class="drawer-note">
            {{ synced ? '已登录，记录同步到账号，换设备也能看到' : '未登录，记录只存在这台浏览器；登录后可同步到账号' }}
          </p>

          <div class="drawer-list">
            <div
              v-for="c in convs"
              :key="c.id"
              class="drawer-row"
              :class="{ on: c.id === convId }"
              @click="openConversation(c.id)"
            >
              <div class="dr-body">
                <template v-if="renamingId === c.id">
                  <input
                    v-model="renameDraft"
                    class="rename-input"
                    maxlength="40"
                    @click.stop
                    @keydown.enter.prevent="commitRename"
                    @keydown.esc="renamingId = ''"
                    @blur="commitRename"
                  />
                </template>
                <template v-else>
                  <span class="dr-title">{{ c.title }}</span>
                  <span class="dr-meta">{{ formatTime(c.updatedAt) }} · {{ c.count }} 条消息</span>
                  <span v-if="c.preview" class="dr-preview">{{ c.preview }}</span>
                </template>
              </div>
              <div class="dr-actions">
                <button
                  class="dr-btn"
                  type="button"
                  title="重命名"
                  @click.stop="startRename(c)"
                >
                  <AppIcon name="edit" :size="14" />
                </button>
                <button
                  class="dr-btn danger"
                  type="button"
                  title="删除"
                  @click.stop="removeConversation(c)"
                >
                  <AppIcon name="trash" :size="14" />
                </button>
              </div>
            </div>

            <p v-if="!convs.length" class="drawer-empty">还没有对话记录</p>
          </div>
        </div>
      </div>
    </Transition>

    <ConfirmDialog
      :open="Boolean(confirmDelete)"
      title="删除这条对话"
      :message="confirmDelete ? `《${confirmDelete.title}》删除后无法恢复。` : ''"
      confirm-text="删除"
      danger
      @cancel="confirmDelete = null"
      @confirm="doRemove"
    />

    <Transition name="toast">
      <div v-if="toast" class="chat-toast">{{ toast }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.chat-page {
  padding: 20px 0 40px;
  background: linear-gradient(180deg, #fff8f9 0%, #ffffff 340px);
}

.chat-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 288px;
  gap: 20px;
  height: calc(100vh - var(--header-h) - 60px);
  min-height: 520px;
}

.chat-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow: var(--shadow-1);
  overflow: hidden;
}

.chat-head {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.9);
}

.history-btn {
  position: relative;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--bg-2);
  border: 1px solid var(--line);
  color: var(--ink-2);
}

.history-btn:hover {
  background: var(--bg-3);
  color: var(--ink);
}

.h-count {
  position: absolute;
  top: -5px;
  right: -5px;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 9.5px;
  font-style: normal;
  font-weight: 700;
  line-height: 15px;
  text-align: center;
  border: 1.5px solid #fff;
}

.conv-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px;
  font-size: 12.5px;
  color: var(--muted);
  background: var(--bg-2);
  border-bottom: 1px solid var(--line);
}

.spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid rgba(255, 43, 78, 0.2);
  border-top-color: var(--brand);
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.orb {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(135deg, #ff2b4e, #ff8a3d);
  box-shadow: 0 4px 12px rgba(255, 43, 78, 0.3);
  flex: none;
}

.titles h1 {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
}

.titles p {
  font-size: 11.5px;
  color: var(--muted);
}

.badge {
  margin-left: auto;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}

.badge.demo {
  color: #97610a;
  background: #fff6e5;
}

.badge.live {
  color: #0f7a45;
  background: #eafaf1;
}

.clear {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.clear:hover {
  background: var(--bg-3);
  color: var(--ink);
}

/* ---------------- 消息区 ---------------- */
.messages {
  flex: 1;
  overflow-y: auto;
  padding: 20px 18px;
  scroll-behavior: smooth;
}

.welcome {
  max-width: 560px;
  margin: 6vh auto 0;
  text-align: center;
}

.welcome-orb {
  width: 62px;
  height: 62px;
  margin: 0 auto 16px;
  border-radius: 20px;
  display: grid;
  place-items: center;
  color: var(--brand);
  background: var(--brand-soft);
}

.welcome h2 {
  font-size: 21px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.welcome p {
  margin-top: 8px;
  font-size: 13.5px;
  color: var(--ink-3);
  line-height: 1.7;
}

.suggest-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  margin-top: 20px;
}

.suggest {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 8px 13px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  font-size: 12.5px;
  color: var(--ink-2);
  transition: all 0.15s ease;
}

.suggest:hover {
  border-color: var(--brand);
  color: var(--brand);
  transform: translateY(-1px);
}

.msg {
  display: flex;
  gap: 9px;
  margin-bottom: 18px;
  animation: fade-up 0.28s ease both;
}

.msg.user {
  flex-direction: row-reverse;
}

.msg-avatar {
  width: 30px;
  height: 30px;
  border-radius: 10px;
  flex: none;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(135deg, #ff2b4e, #ff8a3d);
  margin-top: 2px;
}

.msg-body {
  max-width: min(78%, 620px);
  min-width: 0;
}

.msg.user .msg-body {
  max-width: 72%;
}

.bubble {
  padding: 12px 15px;
  border-radius: 14px;
  font-size: 14px;
  line-height: 1.75;
  word-break: break-word;
}

.msg.assistant .bubble {
  background: #fff;
  border: 1px solid var(--line);
  border-top-left-radius: 5px;
  box-shadow: var(--shadow-1);
}

.msg.user .bubble {
  background: linear-gradient(135deg, #ff3f60, #ff6a4d);
  color: #fff;
  border-top-right-radius: 5px;
  box-shadow: 0 6px 18px rgba(255, 60, 90, 0.22);
}

.plain {
  margin: 0;
  white-space: pre-wrap;
}

.bubble .md {
  font-size: 14px;
  line-height: 1.8;
}

.bubble .md :deep(h4) {
  margin-top: 12px;
  font-size: 14.5px;
}

.bubble .md :deep(h4:first-child) {
  margin-top: 0;
}

.sources {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;  align-items: center;
  margin-top: 9px;
}

.src-label {
  font-size: 11px;
  color: var(--muted);
}

.src-card {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 6px 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  color: var(--ink-2);
  transition: all 0.15s ease;
}

.src-card:hover {
  border-color: var(--brand);
  background: #fff;
}

.src-card span {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
  min-width: 0;
}

.src-card strong {
  font-size: 12px;
  font-weight: 600;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.src-card small {
  font-size: 10.5px;
  color: var(--muted);
}

/* ---------------- 输入框 ---------------- */
.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 12px 14px;
  border-top: 1px solid var(--line);
  background: #fff;
}

.composer textarea {
  flex: 1;
  resize: none;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  padding: 10px 14px;
  font-size: 14px;
  line-height: 1.5;
  outline: none;
  max-height: 160px;
  transition: border-color 0.15s ease;
}

.composer textarea:focus {
  border-color: #ffb7c4;
}

.send {
  width: 40px;
  height: 40px;
  padding: 0;
  border-radius: 12px;
}

.stop {
  height: 40px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  font-size: 13px;
  color: var(--ink-2);
  background: #fff;
}

.stop:hover {
  border-color: var(--brand);
  color: var(--brand);
}

/* ---------------- 侧栏 ---------------- */
.chat-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
}

.side-card {
  padding: 15px 16px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid var(--line);
}

.side-card h3 {
  font-size: 13.5px;
  font-weight: 700;
  margin-bottom: 6px;
}

.side-card p {
  font-size: 12.5px;
  color: var(--ink-3);
  line-height: 1.7;
}

.side-card code {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-3);
  font-size: 0.92em;
}

.tips {
  list-style: none;
  margin-top: 8px;
}

.tips li {
  position: relative;
  padding-left: 14px;
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.9;
}

.tips li::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 0.8em;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--brand);
  opacity: 0.5;
}

.side-card.accent {
  background: linear-gradient(160deg, #fff6f8, #fff);
  border-color: #ffe0e6;
}

@media (max-width: 960px) {
  .chat-layout {
    grid-template-columns: 1fr;
    height: auto;
    min-height: 0;
  }

  .chat-main {
    height: calc(100vh - var(--header-h) - 40px);
    min-height: 480px;
  }

  .chat-side {
    display: none;
  }

  .msg-body,
  .msg.user .msg-body {
    max-width: 86%;
  }
}

/* 手机：整屏聊天，输入框贴底 */
@media (max-width: 640px) {
  .chat-page {
    padding: 0;
    background: #fff;
  }

  .chat-main {
    height: calc(100dvh - var(--header-h) - var(--tab-h));
    min-height: 0;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  .chat-head {
    padding: 10px 12px;
  }

  .titles h1 {
    font-size: 14.5px;
  }

  .messages {
    padding: 14px 12px 10px;
  }

  .welcome {
    margin-top: 6vh;
  }

  .welcome h2 {
    font-size: 19px;
  }

  .welcome-orb {
    width: 56px;
    height: 56px;
    border-radius: 18px;
  }

  .suggest {
    padding: 9px 13px;
    font-size: 13px;
  }

  .msg-body,
  .msg.user .msg-body {
    max-width: 88%;
  }

  .bubble {
    padding: 10px 13px;
    font-size: 14px;
  }

  .composer {
    padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
  }

  .composer textarea {
    font-size: 16px;
  }
}

/* ---------------- 真实模型：推理过程 / 失败提示 ---------------- */
.thinking {
  margin-bottom: 6px;
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px dashed var(--line-2);
  font-size: 12px;
  color: var(--muted);
  line-height: 1.65;
  max-height: 120px;
  overflow-y: auto;
}

.think-label {
  display: inline-block;
  margin-bottom: 3px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--brand);
  letter-spacing: 0.04em;
}

.thinking p {
  white-space: pre-wrap;
  word-break: break-word;
}

.fallback-note {
  margin: 0 12px 6px;
  padding: 7px 11px;
  border-radius: 10px;
  background: #fff8ec;
  border: 1px solid #ffe6c2;
  font-size: 11.5px;
  line-height: 1.6;
  color: #8a5a12;
}

/* ---------------- 对话记录：侧栏 ---------------- */
.side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.side-head h3 {
  margin: 0;
}

.mini-new {
  flex: none;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--ink-2);
  font-size: 11.5px;
  font-weight: 600;
}

.mini-new:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.side-convs {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.side-conv {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 8px;
  border-radius: 9px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.side-conv:hover {
  background: var(--bg-2);
}

.side-conv.on {
  background: #fff2f5;
}

.sc-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.side-conv.on .sc-title {
  color: var(--brand);
}

.sc-meta {
  font-size: 10.5px;
  color: var(--muted);
}

.empty-hint {
  margin-top: 10px;
}

.see-all {
  width: 100%;
  margin-top: 8px;
  padding: 6px 0;
  border-radius: 8px;
  background: var(--bg-2);
  color: var(--ink-3);
  font-size: 11.5px;
}

.see-all:hover {
  background: var(--bg-3);
  color: var(--ink);
}

.sync-tip {
  display: block;
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--brand);
}

/* ---------------- 对话记录：抽屉 ---------------- */
.drawer-mask {
  position: fixed;
  inset: 0;
  z-index: 130;
  display: flex;
  background: rgba(15, 15, 20, 0.42);
  backdrop-filter: blur(2px);
}

.drawer {
  width: 100%;
  max-width: 380px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #fff;
  box-shadow: 12px 0 40px rgba(20, 20, 30, 0.2);
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 16px 10px;
}

.drawer-head h2 {
  font-size: 16px;
  font-weight: 800;
}

.drawer-close {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.drawer-close:hover {
  background: var(--bg-3);
}

.drawer-new {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0 16px;
  height: 40px;
  border-radius: 10px;
  background: var(--brand);
  color: #fff;
  font-size: 13.5px;
  font-weight: 600;
}

.drawer-note {
  margin: 10px 16px 4px;
  font-size: 11px;
  color: var(--muted);
  line-height: 1.6;
}

.drawer-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px calc(16px + env(safe-area-inset-bottom));
}

.drawer-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px;
  border-radius: 10px;
  cursor: pointer;
}

.drawer-row:hover {
  background: var(--bg-2);
}

.drawer-row.on {
  background: #fff2f5;
}

.dr-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dr-title {
  font-size: 13.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drawer-row.on .dr-title {
  color: var(--brand);
}

.dr-meta {
  font-size: 10.5px;
  color: var(--muted);
}

.dr-preview {
  font-size: 11.5px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.85;
}

.rename-input {
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--brand);
  outline: none;
  font-size: 13px;
}

.dr-actions {
  display: flex;
  gap: 2px;
  flex: none;
  opacity: 0;
  transition: opacity 0.15s ease;
}

.drawer-row:hover .dr-actions,
.drawer-row.on .dr-actions {
  opacity: 1;
}

.dr-btn {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.dr-btn:hover {
  background: var(--bg-3);
  color: var(--ink);
}

.dr-btn.danger:hover {
  background: #fff0f3;
  color: var(--brand);
}

.drawer-empty {
  padding: 40px 0;
  text-align: center;
  font-size: 12.5px;
  color: var(--muted);
}

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 0.2s ease;
}

.drawer-enter-active .drawer,
.drawer-leave-active .drawer {
  transition: transform 0.24s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}

.drawer-enter-from .drawer,
.drawer-leave-to .drawer {
  transform: translateX(-100%);
}

.chat-toast {
  position: fixed;
  left: 50%;
  bottom: calc(var(--tab-h) + 24px);
  transform: translateX(-50%);
  padding: 9px 16px;
  border-radius: 999px;
  background: rgba(24, 24, 28, 0.9);
  color: #fff;
  font-size: 12.5px;
  z-index: 140;
  white-space: nowrap;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.18s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
}

@media (max-width: 640px) {
  .drawer {
    max-width: 86vw;
  }

  .dr-actions {
    opacity: 1;
  }

  .chat-toast {
    bottom: calc(var(--tab-h) + 30px);
  }
}
</style>
