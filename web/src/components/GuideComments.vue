<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { GuideComment } from '@/types';
import { auth, requireLogin } from '@/stores/auth';
import { compressImage } from '@/lib/image';
import UserAvatar from './UserAvatar.vue';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import CommentReplyBox from './CommentReplyBox.vue';

const props = defineProps<{ guideId?: string; attractionId?: string }>();

/** 评论目标：景点评论与攻略评论共用同一套交互与样式 */
const isAttraction = computed(() => Boolean(props.attractionId));
const targetId = computed(() => (isAttraction.value ? props.attractionId || '' : props.guideId || ''));

const route = useRoute();
const router = useRouter();

const MAX_TEXT = 500;
const MAX_IMAGES = 9;

const comments = ref<GuideComment[]>([]);
const loading = ref(true);
const loadError = ref('');
const notice = ref('');

const text = ref('');
const picked = ref<{ file: File; preview: string }[]>([]);
const submitting = ref(false);
const composerError = ref('');
const fileInput = ref<HTMLInputElement | null>(null);

const deleteTarget = ref<{ root: GuideComment; comment: GuideComment } | null>(null);
const replyTarget = ref<{ rootId: string; comment: GuideComment } | null>(null);
const lightbox = ref<{ images: string[]; index: number } | null>(null);

const loggedIn = computed(() => Boolean(auth.user));
const total = computed(() =>
  comments.value.reduce((n, c) => n + 1 + (c.replies?.length || 0), 0),
);
const deleteMessage = computed(() => {
  const target = deleteTarget.value;
  if (!target) return '';
  const replyCount = target.root.id === target.comment.id ? target.root.replies?.length || 0 : 0;
  if (replyCount > 0) {
    return `删除后无法恢复，该评论下的 ${replyCount} 条回复也会一并删除，确定吗？`;
  }
  return '删除后无法恢复，确定要删除这条评论吗？';
});
const canSubmit = computed(
  () => !submitting.value && (text.value.trim().length > 0 || picked.value.length > 0),
);
const textLeft = computed(() => MAX_TEXT - text.value.length);

let loadSeq = 0;

async function loadComments(id: string) {
  const seq = ++loadSeq;
  loading.value = true;
  loadError.value = '';
  notice.value = '';
  try {
    const res = isAttraction.value
      ? await api.attractionComments(id)
      : await api.guideComments(id);
    if (seq !== loadSeq) return;
    comments.value = res.items;
  } catch (err) {
    if (seq !== loadSeq) return;
    comments.value = [];
    loadError.value = (err as Error).message || '评论加载失败';
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

watch(
  () => props.guideId,
  (id) => {
    if (id) loadComments(id);
  },
  { immediate: true },
);

watch(
  () => props.attractionId,
  (id) => {
    if (id) loadComments(id);
  },
  { immediate: true },
);

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  for (const p of picked.value) URL.revokeObjectURL(p.preview);
});

function goLogin() {
  requireLogin(router, route.fullPath);
}

function formatTime(iso: string) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  const d = new Date(t);
  const now = new Date();
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= startOfToday) return `今天 ${hhmm}`;
  if (t >= startOfToday - 86_400_000) return `昨天 ${hhmm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hhmm}`;
}

/* ---------------- 选图 ---------------- */

function pickImages() {
  if (submitting.value) return;
  composerError.value = '';
  fileInput.value?.click();
}

async function onPickImages(e: Event) {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length) return;

  const images = files.filter((f) => /^image\//.test(f.type));
  if (!images.length) {
    composerError.value = '只能选择图片';
    return;
  }
  const room = MAX_IMAGES - picked.value.length;
  if (room <= 0) {
    composerError.value = `最多上传 ${MAX_IMAGES} 张图片`;
    return;
  }
  composerError.value =
    images.length > room ? `最多上传 ${MAX_IMAGES} 张图片，已保留前 ${room} 张` : '';

  for (const file of images.slice(0, room)) {
    try {
      const small = await compressImage(file, 1600, 0.85);
      picked.value.push({ file: small, preview: URL.createObjectURL(small) });
    } catch {
      composerError.value = `「${file.name}」处理失败，换一张试试`;
    }
  }
}

function removePicked(i: number) {
  const item = picked.value[i];
  if (!item) return;
  URL.revokeObjectURL(item.preview);
  picked.value.splice(i, 1);
  composerError.value = '';
}

/* ---------------- 发表 ---------------- */

async function submit() {
  if (submitting.value) return;
  if (!requireLogin(router, route.fullPath)) return;

  const content = text.value.trim();
  if (!content && !picked.value.length) {
    composerError.value = '写点什么，或添加图片再发表吧';
    return;
  }
  if (content.length > MAX_TEXT) {
    composerError.value = `评论最多 ${MAX_TEXT} 个字`;
    return;
  }

  submitting.value = true;
  composerError.value = '';
  try {
    let images: string[] = [];
    if (picked.value.length) {
      const up = await api.uploadMany(picked.value.map((p) => p.file));
      images = up.urls || [];
    }
    const res = isAttraction.value
      ? await api.addAttractionComment(targetId.value, { text: content, images })
      : await api.addGuideComment(targetId.value, { text: content, images });
    comments.value = [{ ...res.comment, replies: [] }, ...comments.value];
    text.value = '';
    for (const p of picked.value) URL.revokeObjectURL(p.preview);
    picked.value = [];
  } catch (err) {
    composerError.value = (err as Error).message || '发表失败，请稍后再试';
  } finally {
    submitting.value = false;
  }
}

/* ---------------- 回复 ---------------- */

function openReply(root: GuideComment, comment: GuideComment) {
  if (submitting.value) return;
  // 再次点击同一个「回复」收起输入框
  if (replyTarget.value?.comment.id === comment.id) {
    replyTarget.value = null;
    return;
  }
  if (!requireLogin(router, route.fullPath)) return;
  replyTarget.value = { rootId: root.id, comment };
  notice.value = '';
}

function onReplySubmitted(root: GuideComment, reply: GuideComment) {
  const target = comments.value.find((c) => c.id === root.id);
  if (target) {
    target.replies = [...(target.replies || []), reply];
  }
  replyTarget.value = null;
}

/* ---------------- 删除 ---------------- */

function askDelete(root: GuideComment, c: GuideComment) {
  deleteTarget.value = { root, comment: c };
}

async function confirmDelete() {
  const target = deleteTarget.value;
  deleteTarget.value = null;
  if (!target) return;
  notice.value = '';
  try {
    await api.deleteGuideComment(target.comment.id);
    const isRoot = target.root.id === target.comment.id;
    if (isRoot) {
      comments.value = comments.value.filter((c) => c.id !== target.root.id);
    } else {
      const root = comments.value.find((c) => c.id === target.root.id);
      if (root?.replies) root.replies = root.replies.filter((r) => r.id !== target.comment.id);
    }
    // 清掉指向已删除评论的回复框
    const rt = replyTarget.value;
    if (rt && (rt.comment.id === target.comment.id || (isRoot && rt.rootId === target.root.id))) {
      replyTarget.value = null;
    }
  } catch (err) {
    notice.value = (err as Error).message || '删除失败，请稍后再试';
  }
}

/* ---------------- 图片预览 ---------------- */

function openLightbox(images: string[], index: number) {
  lightbox.value = { images, index };
}

function closeLightbox() {
  lightbox.value = null;
}

function stepLightbox(dir: number) {
  const lb = lightbox.value;
  if (!lb) return;
  const n = lb.images.length;
  lb.index = (lb.index + dir + n) % n;
}

function onKeydown(e: KeyboardEvent) {
  if (!lightbox.value) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowLeft') stepLightbox(-1);
  else if (e.key === 'ArrowRight') stepLightbox(1);
}
</script>

<template>
  <section class="comments" aria-label="评论区">
    <div class="c-head">
      <h3>
        <span class="c-ico"><AppIcon name="chat" :size="15" /></span>
        评论
        <em>{{ total }}</em>
      </h3>
    </div>

    <!-- 发表评论 -->
    <div v-if="loggedIn && auth.user" class="composer">
      <UserAvatar
        :name="auth.user.name"
        :color="auth.user.avatarColor || '#ff2b4e'"
        :src="auth.user.avatar"
        :size="36"
      />
      <div class="c-box">
        <textarea
          v-model="text"
          class="c-input"
          rows="3"
          :maxlength="MAX_TEXT"
          placeholder="说点什么… 支持文字和图片，分享你的真实体验"
          @keydown.ctrl.enter.prevent="submit"
          @keydown.meta.enter.prevent="submit"
        />

        <div v-if="picked.length" class="picked">
          <div v-for="(p, i) in picked" :key="p.preview" class="pick">
            <img :src="p.preview" alt="待上传图片" />
            <button class="pick-x" type="button" aria-label="移除图片" @click="removePicked(i)">
              <AppIcon name="close" :size="11" />
            </button>
          </div>
        </div>

        <div class="c-foot">
          <button
            class="c-tool"
            type="button"
            :disabled="submitting || picked.length >= MAX_IMAGES"
            @click="pickImages"
          >
            <AppIcon name="image" :size="16" />
            <span>图片{{ picked.length ? ` ${picked.length}/${MAX_IMAGES}` : '' }}</span>
          </button>
          <span v-if="text.length > MAX_TEXT - 60" class="c-count" :class="{ over: textLeft < 0 }">
            {{ textLeft }}
          </span>
          <span class="spacer" />
          <button class="c-send" type="button" :disabled="!canSubmit" @click="submit">
            {{ submitting ? '发表中…' : '发表评论' }}
          </button>
        </div>
        <p v-if="composerError" class="c-err">{{ composerError }}</p>
      </div>
    </div>
    <div v-else class="login-tip">
      <span>登录后参与评论，支持发文字和图片</span>
      <button class="btn btn-sm btn-primary" type="button" @click="goLogin">去登录</button>
    </div>

    <p v-if="notice" class="c-err inline">{{ notice }}</p>

    <!-- 评论列表 -->
    <div v-if="loading" class="c-loading">
      <div class="skeleton" style="height: 58px; border-radius: 12px" />
      <div class="skeleton" style="height: 78px; border-radius: 12px" />
    </div>

    <p v-else-if="loadError" class="c-empty">
      {{ loadError }}
      <button type="button" @click="loadComments(targetId)">重试</button>
    </p>

    <p v-else-if="!comments.length" class="c-empty">还没有评论，来写第一条吧</p>

    <ul v-else class="c-list">
      <li v-for="root in comments" :key="root.id" class="c-thread">
        <div class="c-item">
          <RouterLink v-if="root.author?.id" :to="`/user/${root.author.id}`" class="c-avatar">
            <UserAvatar
              :name="root.author.name"
              :color="root.author.avatarColor"
              :src="root.author.avatar"
              :size="36"
            />
          </RouterLink>
          <span v-else class="c-avatar">
            <UserAvatar
              :name="root.author?.name"
              :color="root.author?.avatarColor"
              :size="36"
            />
          </span>

          <div class="c-main">
            <div class="c-meta">
              <strong>{{ root.author?.name || '旅行者' }}</strong>
              <span class="c-time">{{ formatTime(root.createdAt) }}</span>
              <span class="c-acts">
                <button class="c-reply-btn" type="button" @click="openReply(root, root)">
                  {{ replyTarget?.comment.id === root.id ? '收起' : '回复' }}
                </button>
                <button
                  v-if="auth.user && root.author?.id === auth.user.id"
                  class="c-del"
                  type="button"
                  @click="askDelete(root, root)"
                >
                  删除
                </button>
              </span>
            </div>

            <p v-if="root.text" class="c-text">{{ root.text }}</p>

            <div
              v-if="root.images?.length"
              class="c-imgs"
              :class="{ single: root.images.length === 1 }"
            >
              <button
                v-for="(url, i) in root.images"
                :key="`${url}-${i}`"
                class="c-img"
                type="button"
                @click="openLightbox(root.images, i)"
              >
                <img :src="url" alt="评论图片" loading="lazy" />
              </button>
            </div>
          </div>
        </div>

        <div v-if="replyTarget?.comment.id === root.id" class="c-reply-box-wrap">
          <CommentReplyBox
            :guide-id="guideId"
            :attraction-id="attractionId"
            :parent-id="root.id"
            :reply-to="root"
            @cancel="replyTarget = null"
            @submitted="(r) => onReplySubmitted(root, r)"
          />
        </div>

        <div v-if="root.replies?.length" class="c-replies">
          <template v-for="r in root.replies" :key="r.id">
            <div class="c-item c-reply">
              <RouterLink v-if="r.author?.id" :to="`/user/${r.author.id}`" class="c-avatar">
                <UserAvatar
                  :name="r.author.name"
                  :color="r.author.avatarColor"
                  :src="r.author.avatar"
                  :size="28"
                />
              </RouterLink>
              <span v-else class="c-avatar">
                <UserAvatar
                  :name="r.author?.name"
                  :color="r.author?.avatarColor"
                  :size="28"
                />
              </span>

              <div class="c-main">
                <div class="c-meta">
                  <strong>{{ r.author?.name || '旅行者' }}</strong>
                  <span v-if="r.replyTo" class="c-reply-to">
                    回复 <b>@{{ r.replyTo.name }}</b>
                  </span>
                  <span class="c-time">{{ formatTime(r.createdAt) }}</span>
                  <span class="c-acts">
                    <button class="c-reply-btn" type="button" @click="openReply(root, r)">
                      {{ replyTarget?.comment.id === r.id ? '收起' : '回复' }}
                    </button>
                    <button
                      v-if="auth.user && r.author?.id === auth.user.id"
                      class="c-del"
                      type="button"
                      @click="askDelete(root, r)"
                    >
                      删除
                    </button>
                  </span>
                </div>

                <p v-if="r.text" class="c-text">{{ r.text }}</p>

                <div
                  v-if="r.images?.length"
                  class="c-imgs"
                  :class="{ single: r.images.length === 1 }"
                >
                  <button
                    v-for="(url, i) in r.images"
                    :key="`${url}-${i}`"
                    class="c-img"
                    type="button"
                    @click="openLightbox(r.images, i)"
                  >
                    <img :src="url" alt="回复图片" loading="lazy" />
                  </button>
                </div>
              </div>
            </div>

            <div
              v-if="replyTarget?.comment.id === r.id"
              class="c-reply-box-wrap in-replies"
            >
              <CommentReplyBox
                :guide-id="guideId"
                :attraction-id="attractionId"
                :parent-id="root.id"
                :reply-to="r"
                @cancel="replyTarget = null"
                @submitted="(x) => onReplySubmitted(root, x)"
              />
            </div>
          </template>
        </div>
      </li>
    </ul>

    <input
      ref="fileInput"
      class="file"
      type="file"
      accept="image/*"
      multiple
      hidden
      @change="onPickImages"
    />

    <ConfirmDialog
      :open="!!deleteTarget"
      title="删除评论"
      :message="deleteMessage"
      confirm-text="删除"
      danger
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />

    <!-- 评论图片全屏预览 -->
    <Teleport to="body">
      <div v-if="lightbox" class="lb" @click.self="closeLightbox">
        <button class="lb-btn lb-close" type="button" aria-label="关闭" @click="closeLightbox">
          <AppIcon name="close" :size="20" />
        </button>
        <button
          v-if="lightbox.images.length > 1"
          class="lb-btn lb-prev"
          type="button"
          aria-label="上一张"
          @click="stepLightbox(-1)"
        >
          <AppIcon name="back" :size="20" />
        </button>
        <img class="lb-img" :src="lightbox.images[lightbox.index]" alt="评论图片预览" />
        <button
          v-if="lightbox.images.length > 1"
          class="lb-btn lb-next"
          type="button"
          aria-label="下一张"
          @click="stepLightbox(1)"
        >
          <AppIcon name="arrow" :size="20" />
        </button>
        <span v-if="lightbox.images.length > 1" class="lb-count">
          {{ lightbox.index + 1 }} / {{ lightbox.images.length }}
        </span>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.comments {
  margin-top: 34px;
  padding-top: 22px;
  border-top: 1px solid var(--line);
}

.c-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.c-head h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 700;
}

.c-head em {
  font-style: normal;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
}

.c-ico {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
}

/* ---------------- 发表框 ---------------- */

.composer {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.c-box {
  flex: 1;
  min-width: 0;
  padding: 10px 12px 8px;
  border-radius: 14px;
  border: 1px solid var(--line-2);
  background: var(--bg-2);
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.c-box:focus-within {
  border-color: #ffb3c0;
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.08);
}

.c-input {
  display: block;
  width: 100%;
  min-height: 66px;
  max-height: 200px;
  padding: 0;
  border: none;
  outline: none;
  resize: vertical;
  background: transparent;
  font-size: 14px;
  line-height: 1.65;
  color: var(--ink);
}

.c-input::placeholder {
  color: var(--muted);
}

.picked {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.pick {
  position: relative;
  width: 64px;
  height: 64px;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--bg-3);
}

.pick img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pick-x {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(15, 15, 20, 0.68);
  color: #fff;
}

.c-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.c-tool {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  font-size: 12.5px;
  color: var(--ink-2);
  transition: all 0.15s ease;
}

.c-tool:hover:not(:disabled) {
  border-color: var(--brand);
  color: var(--brand);
}

.c-tool:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.c-count {
  font-size: 12px;
  color: var(--muted);
}

.c-count.over {
  color: var(--brand);
}

.spacer {
  flex: 1;
}

.c-send {
  height: 34px;
  padding: 0 18px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 13.5px;
  font-weight: 600;
  box-shadow: 0 4px 12px rgba(255, 43, 78, 0.2);
  transition: opacity 0.15s ease, transform 0.1s ease;
}

.c-send:disabled {
  opacity: 0.45;
  box-shadow: none;
  cursor: not-allowed;
}

.c-send:active:not(:disabled) {
  transform: scale(0.97);
}

.c-err {
  margin-top: 6px;
  font-size: 12.5px;
  color: #d92d4b;
}

.c-err.inline {
  margin: 10px 0 0;
}

.login-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  font-size: 13.5px;
  color: var(--ink-3);
}

/* ---------------- 列表 ---------------- */

.c-loading {
  margin-top: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.c-empty {
  margin-top: 18px;
  padding: 22px 12px;
  border-radius: 14px;
  background: var(--bg-2);
  text-align: center;
  font-size: 13.5px;
  color: var(--muted);
}

.c-empty button {
  margin-left: 4px;
  color: var(--brand);
  font-weight: 600;
}

.c-list {
  list-style: none;
  margin: 18px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.c-thread {
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}

.c-thread:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.c-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.c-avatar {
  flex: none;
  display: block;
}

.c-main {
  flex: 1;
  min-width: 0;
}

.c-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-height: 20px;
}

.c-meta strong {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-2);
}

.c-time {
  font-size: 12px;
  color: var(--muted);
}

.c-acts {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.c-reply-btn,
.c-del {
  padding: 2px 4px;
  font-size: 12px;
  color: var(--muted);
}

.c-reply-btn:hover,
.c-del:hover {
  color: var(--brand);
}

.c-text {
  margin-top: 5px;
  font-size: 14.5px;
  line-height: 1.7;
  color: var(--ink);
  white-space: pre-wrap;
  word-break: break-word;
}

.c-imgs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  max-width: 340px;
  margin-top: 9px;
}

.c-imgs.single {
  grid-template-columns: minmax(0, 1fr);
  max-width: 230px;
}

.c-img {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  border-radius: 9px;
  border: 1px solid var(--line);
  overflow: hidden;
  background: var(--bg-3);
}

.c-imgs.single .c-img {
  aspect-ratio: 4 / 3;
}

.c-img img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.2s ease;
}

.c-img:hover img {
  transform: scale(1.04);
}

/* ---------------- 回复 ---------------- */

.c-replies {
  margin: 10px 0 0 46px;
  padding: 1px 0 1px 12px;
  border-left: 2px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.c-reply {
  gap: 8px;
}

.c-reply .c-text {
  margin-top: 3px;
  font-size: 13.5px;
}

.c-reply .c-imgs {
  max-width: 260px;
  margin-top: 7px;
}

.c-reply-to {
  font-size: 12px;
  color: var(--muted);
}

.c-reply-to b {
  font-weight: 600;
  color: var(--brand);
}

.c-reply-box-wrap {
  margin: 10px 0 0 46px;
}

.c-reply-box-wrap.in-replies {
  margin: 0 0 0 36px;
}

.file {
  display: none;
}

/* ---------------- 全屏预览 ---------------- */

.lb {
  position: fixed;
  inset: 0;
  z-index: 150;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(10, 10, 14, 0.94);
}

.lb-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 10px;
}

.lb-btn {
  position: fixed;
  z-index: 1;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  backdrop-filter: blur(6px);
}

.lb-close {
  top: calc(16px + env(safe-area-inset-top));
  right: 16px;
}

.lb-prev {
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
}

.lb-next {
  right: 14px;
  top: 50%;
  transform: translateY(-50%);
}

.lb-count {
  position: fixed;
  bottom: calc(18px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
  color: #fff;
  font-size: 12.5px;
}

@media (max-width: 640px) {
  .comments {
    margin: 22px 12px 0;
    padding-top: 18px;
  }

  .composer {
    gap: 8px;
  }

  .c-text {
    font-size: 14px;
  }

  .c-send {
    padding: 0 14px;
  }

  .pick {
    width: 58px;
    height: 58px;
  }

  .c-replies {
    margin-left: 38px;
    padding-left: 10px;
  }

  .c-reply .c-imgs {
    max-width: 230px;
  }

  .c-reply-box-wrap {
    margin-left: 38px;
  }

  .c-reply-box-wrap.in-replies {
    margin-left: 32px;
  }
}
</style>
