<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { api, streamChat } from '@/api/client';
import { renderMarkdown } from '@/lib/markdown';
import AppIcon from '@/components/AppIcon.vue';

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

const msgs = ref<Msg[]>([]);
const draft = ref('');
const streaming = ref(false);
const isMock = ref(true);
const suggestions = ref<string[]>([]);
const fallbackNote = ref('');
const scroller = ref<HTMLDivElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
let controller: AbortController | null = null;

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

  msgs.value.push({ role: 'user', content });
  const history = msgs.value.map((m) => ({ role: m.role, content: m.content }));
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
}

function stop() {
  controller?.abort();
  streaming.value = false;
  const last = msgs.value[msgs.value.length - 1];
  if (last?.streaming) last.streaming = false;
}

function onInput() {
  const el = inputEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}

function reset() {
  if (streaming.value) stop();
  msgs.value = [];
}

onMounted(async () => {
  try {
    const res = await api.suggestions();
    suggestions.value = res.items;
    isMock.value = res.mock;
  } catch {
    suggestions.value = ['大理 3 天怎么玩？', '成都 city walk 要多久？'];
  }
});
</script>

<template>
  <div class="page chat-page">
    <div class="container chat-layout">
      <!-- 对话主区 -->
      <main class="chat-main">
        <header class="chat-head">
          <span class="orb"><AppIcon name="sparkles" :size="16" /></span>
          <div class="titles">
            <h1>AI 旅行助手</h1>
            <p>路线、交通、耗时、花费，一次问清楚</p>
          </div>
          <span class="badge" :class="isMock ? 'demo' : 'live'">
            {{ isMock ? 'Mock 回答' : '已接入模型' }}
          </span>
          <button v-if="msgs.length" class="clear" type="button" title="新对话" @click="reset">
            <AppIcon name="plus" :size="15" />
          </button>
        </header>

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
          <h3>可以这样问</h3>
          <p class="tiny muted">越具体，回答越准</p>
          <ul class="tips">
            <li>「西湖环湖走一圈要多久？」</li>
            <li>「重庆晚上看夜景坐什么车？」</li>
            <li>「鼓浪屿一天怎么安排？」</li>
          </ul>
        </div>

        <div class="side-card">
          <h3>这个助手怎么工作</h3>
          <p class="tiny">
            默认用内置的 Mock 回答（不联网、不花钱），在仓库根目录的
            <code>.env</code> 里填上 <code>AI_API_KEY</code> 就会自动切到真实模型，
            前端代码不用改。
          </p>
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
</style>
