<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { Message, UserCard } from '@/types';
import { formatSeconds, startRecording, voiceSupported, type Recorder } from '@/lib/recorder';
import { compressImage, readImageSize } from '@/lib/image';
import UserAvatar from '@/components/UserAvatar.vue';
import VoiceBubble from '@/components/VoiceBubble.vue';
import EmojiPanel from '@/components/EmojiPanel.vue';
import AppIcon from '@/components/AppIcon.vue';
import { startCall } from '@/stores/call';

const route = useRoute();
const router = useRouter();

const other = ref<UserCard | null>(null);
const messages = ref<Message[]>([]);
const loading = ref(true);
const error = ref('');
const text = ref('');
const sending = ref(false);
const listEl = ref<HTMLElement | null>(null);

/* 语音录制 */
const recorder = ref<Recorder | null>(null);
const recording = ref(false);
const recordSeconds = ref(0);
const uploadingVoice = ref(false);
const voiceError = ref('');
let recordTimer: number | undefined;

const canVoice = voiceSupported();
const MAX_VOICE_SECONDS = 120;

/* 图片 */
const imageInput = ref<HTMLInputElement | null>(null);
const uploadingImage = ref(false);
const imageError = ref('');
const previewUrl = ref('');

/* 表情 */
const emojiOpen = ref(false);
const inputRef = ref<HTMLInputElement | null>(null);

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

/** 发起语音 / 视频通话 */
const calling = ref(false);
async function callOther(video: boolean) {
  if (!other.value || calling.value) return;
  calling.value = true;
  try {
    await startCall(
      other.value.id,
      {
        id: other.value.id,
        name: other.value.name,
        avatarColor: other.value.avatarColor,
        avatar: other.value.avatar,
      },
      video,
    );
  } catch (err) {
    error.value = (err as Error).message || '拨打失败';
  } finally {
    calling.value = false;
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

/* ---------------- 语音 ---------------- */

function stopRecordTimer() {
  if (recordTimer) window.clearInterval(recordTimer);
  recordTimer = undefined;
}

async function startVoice() {
  if (recording.value || uploadingVoice.value) return;
  voiceError.value = '';
  error.value = '';

  try {
    recorder.value = await startRecording();
    recording.value = true;
    recordSeconds.value = 0;

    recordTimer = window.setInterval(async () => {
      recordSeconds.value = recorder.value?.elapsed() || 0;
      // 到上限自动发出去，避免录太久
      if (recordSeconds.value >= MAX_VOICE_SECONDS) await finishVoice();
    }, 200);
  } catch (err) {
    voiceError.value = (err as Error).message;
  }
}

async function finishVoice() {
  const rec = recorder.value;
  if (!rec) return;

  stopRecordTimer();
  recording.value = false;
  const result = await rec.stop();
  recorder.value = null;

  if (!result) {
    voiceError.value = '没录到声音，再试一次';
    return;
  }

  uploadingVoice.value = true;
  try {
    const up = await api.uploadVoice(result.blob);
    const res = await api.sendMessage(conversationId.value, {
      text: '',
      audio: { url: up.url, duration: result.duration },
    });
    messages.value = [...messages.value, res.message];
    await nextTick();
    scrollToBottom(true);
  } catch (err) {
    voiceError.value = (err as Error).message;
  } finally {
    uploadingVoice.value = false;
    recordSeconds.value = 0;
  }
}

function cancelVoice() {
  stopRecordTimer();
  recorder.value?.cancel();
  recorder.value = null;
  recording.value = false;
  recordSeconds.value = 0;
}

function toggleVoice() {
  if (recording.value) finishVoice();
  else startVoice();
}

/* ---------------- 图片 ---------------- */

function pickImage() {
  if (uploadingImage.value) return;
  imageError.value = '';
  imageInput.value?.click();
}

async function onImagePick(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  if (!/^image\//.test(file.type)) {
    imageError.value = '只能发送图片';
    return;
  }

  uploadingImage.value = true;
  imageError.value = '';
  try {
    // 手机拍的照片先压到 1600px，发起来更快
    const small = await compressImage(file, 1600, 0.85);
    const [up, size] = await Promise.all([api.upload(small), readImageSize(small)]);
    const res = await api.sendMessage(conversationId.value, {
      text: '',
      image: { url: up.url, width: size?.width ?? null, height: size?.height ?? null },
    });
    messages.value = [...messages.value, res.message];
    await nextTick();
    scrollToBottom(true);
  } catch (err) {
    imageError.value = (err as Error).message;
  } finally {
    uploadingImage.value = false;
  }
}

function openPreview(url: string) {
  previewUrl.value = url;
}

/* ---------------- 表情 ---------------- */

/** 插入到光标位置，保持输入焦点 */
async function insertEmoji(emoji: string) {
  const el = inputRef.value;
  const start = el?.selectionStart ?? text.value.length;
  const end = el?.selectionEnd ?? text.value.length;
  text.value = text.value.slice(0, start) + emoji + text.value.slice(end);
  await nextTick();
  if (el) {
    el.focus();
    const pos = start + emoji.length;
    el.setSelectionRange(pos, pos);
  }
}

/** 贴图：直接作为一条消息发出 */
async function sendSticker(emoji: string) {
  if (sending.value) return;
  sending.value = true;
  try {
    const res = await api.sendMessage(conversationId.value, { text: '', sticker: emoji });
    messages.value = [...messages.value, res.message];
    await nextTick();
    scrollToBottom(true);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    sending.value = false;
  }
}

function toggleEmoji() {
  emojiOpen.value = !emojiOpen.value;
  if (!emojiOpen.value) inputRef.value?.focus();
}

let timer: number | undefined;

onMounted(async () => {
  await load(true);
  timer = window.setInterval(() => load(false), 4000);
});

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
  stopRecordTimer();
  recorder.value?.cancel();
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
        <button
          v-if="other"
          class="call-btn"
          type="button"
          aria-label="语音通话"
          title="语音通话"
          :disabled="calling"
          @click="callOther(false)"
        >
          <AppIcon name="phone" :size="18" />
        </button>
        <button
          v-if="other"
          class="call-btn video"
          type="button"
          aria-label="视频通话"
          title="视频通话"
          :disabled="calling"
          @click="callOther(true)"
        >
          <AppIcon name="video" :size="19" />
        </button>
      </header>

      <input
        ref="imageInput"
        type="file"
        accept="image/*"
        hidden
        @change="onImagePick"
      />

      <div ref="listEl" class="thread-body">
        <div v-if="loading" class="skeleton" style="height: 64px; border-radius: 16px" />

        <p v-else-if="error" class="hint err">{{ error }}</p>

        <div v-else-if="!messages.length" class="hint">还没有消息，先打个招呼吧 👋</div>

        <template v-else>
          <div v-for="row in rows" :key="row.message.id" class="msg-row">
            <span v-if="row.showTime" class="stamp">{{ formatTime(row.message.createdAt) }}</span>
            <div
              class="msg"
              :class="[
                row.message.mine ? 'mine' : 'theirs',
                {
                  'has-media': row.message.audio || row.message.image || row.message.sticker,
                },
                {
                  bare:
                    (row.message.audio || row.message.image || row.message.sticker) &&
                    !row.message.text,
                },
                { 'is-sticker': row.message.sticker && !row.message.image },
              ]"
            >
              <span v-if="row.message.sticker && !row.message.image" class="sticker">
                {{ row.message.sticker }}
              </span>
              <button
                v-if="row.message.image"
                class="img-wrap"
                type="button"
                @click="openPreview(row.message.image.url)"
              >
                <img :src="row.message.image.url" alt="图片消息" loading="lazy" />
              </button>

              <VoiceBubble
                v-if="row.message.audio"
                :url="row.message.audio.url"
                :duration="row.message.audio.duration"
                :mine="row.message.mine"
              />

              <p v-if="row.message.text">{{ row.message.text }}</p>
            </div>
          </div>
        </template>
      </div>

      <p v-if="voiceError || imageError" class="voice-error">{{ voiceError || imageError }}</p>

      <form v-if="!recording" class="composer" @submit.prevent="send">
        <button
          class="ic-btn"
          type="button"
          :disabled="uploadingImage"
          aria-label="发送图片"
          @click="pickImage"
        >
          <i v-if="uploadingImage" class="spin" aria-hidden="true" />
          <AppIcon v-else name="image" :size="19" />
        </button>
        <button
          class="ic-btn"
          type="button"
          :class="{ on: emojiOpen }"
          aria-label="表情"
          @click="toggleEmoji"
        >
          <AppIcon name="smile" :size="19" />
        </button>
        <input
          ref="inputRef"
          v-model="text"
          type="text"
          maxlength="500"
          placeholder="说点什么…"
          enterkeyhint="send"
          aria-label="消息内容"
        />
        <button
          v-if="canVoice && !text.trim()"
          class="ic-btn"
          type="button"
          :disabled="uploadingVoice || uploadingImage"
          :aria-label="uploadingVoice ? '上传中' : '录制语音'"
          @click="toggleVoice"
        >
          <i v-if="uploadingVoice" class="spin" aria-hidden="true" />
          <AppIcon v-else name="mic" :size="19" />
        </button>
        <button
          v-else
          class="send"
          type="submit"
          :disabled="!text.trim() || sending"
          aria-label="发送"
        >
          <AppIcon name="send" :size="18" />
        </button>
      </form>

      <!-- 录音中 -->
      <div v-else class="rec-bar">
        <button class="rec-cancel" type="button" aria-label="取消录音" @click="cancelVoice">
          <AppIcon name="trash" :size="16" />
        </button>

        <div class="rec-main">
          <span class="rec-dot" aria-hidden="true" />
          <span class="rec-time">{{ formatSeconds(recordSeconds) }}</span>
          <span class="rec-wave" aria-hidden="true">
            <i v-for="i in 18" :key="i" :style="{ height: `${6 + ((i * 7) % 14)}px` }" />
          </span>
        </div>

        <button class="rec-send" type="button" aria-label="发送语音" @click="finishVoice">
          <AppIcon name="send" :size="17" />
        </button>
      </div>

      <!-- 表情面板（放在输入区下面，不打断 form / 录音条的条件分支） -->
      <EmojiPanel
        v-if="emojiOpen && !recording"
        @insert="insertEmoji"
        @send="sendSticker"
        @close="emojiOpen = false"
      />
    </div>

    <!-- 图片全屏预览 -->
    <Transition name="zoom">
      <div v-if="previewUrl" class="lightbox" @click.self="previewUrl = ''">
        <img :src="previewUrl" alt="图片预览" @click="previewUrl = ''" />
        <button class="lb-close" type="button" aria-label="关闭" @click="previewUrl = ''">
          <AppIcon name="close" :size="20" />
        </button>
      </div>
    </Transition>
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
  flex: 1;
}

.call-btn {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #16a34a;
  background: #eafaf0;
  flex: none;
}

.call-btn:active {
  background: #d3f2e0;
}

.call-btn:disabled {
  opacity: 0.5;
}

.call-btn.video {
  color: #2563eb;
  background: #eaf2ff;
}

.call-btn.video:active {
  background: #d6e6ff;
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

/* 带媒体（语音/图片）的气泡自己不画背景，交给内部组件 */
.img-wrap {
  display: block;
  max-width: 220px;
  padding: 0;
  border: none;
  border-radius: 14px;
  overflow: hidden;
  background: var(--bg-3);
  cursor: zoom-in;
}

.img-wrap img {
  display: block;
  max-width: 100%;
  max-height: 300px;
  width: auto;
  height: auto;
  object-fit: contain;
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

/* 这几条必须放在 .msg.mine / .msg.theirs 之后，
   否则同权重会被上面的背景色覆盖（媒体气泡又变成整块纯色） */
.msg.has-media {
  padding: 0;
  background: transparent;
  border: none;
}

.msg.has-media p {
  margin-top: 4px;
  padding: 8px 13px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid var(--line);
  color: var(--ink);
}

.msg.has-media.mine p {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.msg.has-media.mine .img-wrap {
  margin-left: auto;
}

/* 纯表情贴图：气泡透明，只显示大号 emoji */
.msg.is-sticker {
  padding: 0;
  background: transparent;
  border: none;
}

.sticker {
  display: block;
  font-size: 44px;
  line-height: 1.15;
  user-select: none;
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

/* ---------------- 语音录制 / 通用图标按钮 ---------------- */
.mic,
.ic-btn {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--bg-3);
  color: var(--ink-2);
  transition: background 0.15s ease, color 0.15s ease;
}

.mic:active,
.ic-btn:active {
  background: #e6e6ec;
}

.mic:disabled,
.ic-btn:disabled {
  opacity: 0.6;
}

.ic-btn.on {
  background: #fff2f5;
  color: var(--brand);
}

.spin {
  width: 15px;
  height: 15px;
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

.voice-error {
  flex: none;
  margin: 0 12px 6px;
  padding: 7px 11px;
  border-radius: 10px;
  background: #fff0f3;
  border: 1px solid #ffd7df;
  font-size: 11.5px;
  line-height: 1.6;
  color: #c31236;
}

.rec-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px calc(8px + env(safe-area-inset-bottom));
  background: #fff;
  border-top: 1px solid var(--line);
}

.rec-cancel {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--bg-3);
  color: var(--ink-3);
}

.rec-main {
  flex: 1;
  min-width: 0;
  height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  border-radius: 999px;
  background: #fff2f5;
  border: 1px solid #ffd7df;
}

.rec-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: var(--brand);
  animation: rec-pulse 1.1s ease-in-out infinite;
}

@keyframes rec-pulse {
  50% {
    opacity: 0.25;
    transform: scale(0.8);
  }
}

.rec-time {
  flex: none;
  font-size: 13px;
  font-weight: 700;
  color: var(--brand);
  font-variant-numeric: tabular-nums;
}

.rec-wave {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  overflow: hidden;
}

.rec-wave i {
  width: 2.5px;
  border-radius: 2px;
  background: var(--brand);
  opacity: 0.55;
  animation: rec-wave 0.9s ease-in-out infinite alternate;
}

.rec-wave i:nth-child(3n) {
  animation-delay: 0.15s;
}
.rec-wave i:nth-child(3n + 1) {
  animation-delay: 0.3s;
}
.rec-wave i:nth-child(4n) {
  animation-delay: 0.45s;
}

@keyframes rec-wave {
  from {
    transform: scaleY(0.45);
  }
  to {
    transform: scaleY(1.15);
  }
}

.rec-send {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--brand);
  color: #fff;
}

.rec-send:active {
  transform: scale(0.94);
}

/* ---------------- 图片全屏预览 ---------------- */
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 150;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(10, 10, 14, 0.94);
}

.lightbox img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 8px;
  cursor: zoom-out;
}

.lb-close {
  position: fixed;
  top: calc(14px + env(safe-area-inset-top));
  right: 14px;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  backdrop-filter: blur(6px);
}

.zoom-enter-active,
.zoom-leave-active {
  transition: opacity 0.18s ease;
}

.zoom-enter-from,
.zoom-leave-to {
  opacity: 0;
}


</style>
