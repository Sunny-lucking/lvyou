<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from '@/api/client';
import type { GuideComment } from '@/types';
import { compressImage } from '@/lib/image';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  guideId?: string;
  attractionId?: string;
  parentId: string;
  replyTo: GuideComment;
}>();

const emit = defineEmits<{
  (e: 'cancel'): void;
  (e: 'submitted', comment: GuideComment): void;
}>();

const MAX_TEXT = 500;
const MAX_IMAGES = 9;

const text = ref('');
const picked = ref<{ file: File; preview: string }[]>([]);
const submitting = ref(false);
const error = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
const textarea = ref<HTMLTextAreaElement | null>(null);

const replyToName = computed(() => props.replyTo.author?.name || '旅行者');
const canSubmit = computed(
  () => !submitting.value && (text.value.trim().length > 0 || picked.value.length > 0),
);

onMounted(async () => {
  await nextTick();
  textarea.value?.focus();
});

onBeforeUnmount(() => {
  for (const p of picked.value) URL.revokeObjectURL(p.preview);
});

function pickImages() {
  if (submitting.value) return;
  error.value = '';
  fileInput.value?.click();
}

async function onPickImages(e: Event) {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length) return;

  const images = files.filter((f) => /^image\//.test(f.type));
  if (!images.length) {
    error.value = '只能选择图片';
    return;
  }
  const room = MAX_IMAGES - picked.value.length;
  if (room <= 0) {
    error.value = `最多上传 ${MAX_IMAGES} 张图片`;
    return;
  }
  error.value = images.length > room ? `最多上传 ${MAX_IMAGES} 张图片，已保留前 ${room} 张` : '';

  for (const file of images.slice(0, room)) {
    try {
      const small = await compressImage(file, 1600, 0.85);
      picked.value.push({ file: small, preview: URL.createObjectURL(small) });
    } catch {
      error.value = `「${file.name}」处理失败，换一张试试`;
    }
  }
}

function removePicked(i: number) {
  const item = picked.value[i];
  if (!item) return;
  URL.revokeObjectURL(item.preview);
  picked.value.splice(i, 1);
  error.value = '';
}

async function submit() {
  if (submitting.value) return;
  const content = text.value.trim();
  if (!content && !picked.value.length) {
    error.value = '写点什么，或添加图片再回复吧';
    return;
  }
  if (content.length > MAX_TEXT) {
    error.value = `回复最多 ${MAX_TEXT} 个字`;
    return;
  }

  submitting.value = true;
  error.value = '';
  try {
    let images: string[] = [];
    if (picked.value.length) {
      const up = await api.uploadMany(picked.value.map((p) => p.file));
      images = up.urls || [];
    }
    const payload = {
      text: content,
      images,
      parentId: props.parentId,
      replyToId: props.replyTo.id,
    };
    const res = props.attractionId
      ? await api.addAttractionComment(props.attractionId, payload)
      : await api.addGuideComment(props.guideId || '', payload);
    for (const p of picked.value) URL.revokeObjectURL(p.preview);
    picked.value = [];
    text.value = '';
    emit('submitted', res.comment);
  } catch (err) {
    error.value = (err as Error).message || '回复失败，请稍后再试';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="reply-box">
    <div class="rb-top">
      <span class="rb-label">回复 <strong>@{{ replyToName }}</strong></span>
      <button class="rb-cancel" type="button" @click="emit('cancel')">取消</button>
    </div>

    <div class="rb-body">
      <textarea
        ref="textarea"
        v-model="text"
        class="rb-input"
        rows="2"
        :maxlength="MAX_TEXT"
        :placeholder="`回复 @${replyToName}… 支持文字和图片`"
        @keydown.esc.prevent="emit('cancel')"
        @keydown.ctrl.enter.prevent="submit"
        @keydown.meta.enter.prevent="submit"
      />

      <div v-if="picked.length" class="rb-picked">
        <div v-for="(p, i) in picked" :key="p.preview" class="rb-pick">
          <img :src="p.preview" alt="待上传图片" />
          <button
            class="rb-pick-x"
            type="button"
            aria-label="移除图片"
            @click="removePicked(i)"
          >
            <AppIcon name="close" :size="10" />
          </button>
        </div>
      </div>

      <div class="rb-foot">
        <button
          class="rb-tool"
          type="button"
          :disabled="submitting || picked.length >= MAX_IMAGES"
          @click="pickImages"
        >
          <AppIcon name="image" :size="15" />
          <span>图片{{ picked.length ? ` ${picked.length}/${MAX_IMAGES}` : '' }}</span>
        </button>
        <span class="rb-spacer" />
        <button class="rb-send" type="button" :disabled="!canSubmit" @click="submit">
          {{ submitting ? '发送中…' : '回复' }}
        </button>
      </div>
      <p v-if="error" class="rb-err">{{ error }}</p>
    </div>

    <input
      ref="fileInput"
      class="rb-file"
      type="file"
      accept="image/*"
      multiple
      hidden
      @change="onPickImages"
    />
  </div>
</template>

<style scoped>
.reply-box {
  margin-top: 10px;
}

.rb-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 12.5px;
  color: var(--muted);
}

.rb-label strong {
  font-weight: 600;
  color: var(--brand);
}

.rb-cancel {
  padding: 2px 4px;
  font-size: 12px;
  color: var(--muted);
}

.rb-cancel:hover {
  color: var(--ink-2);
}

.rb-body {
  padding: 8px 10px 7px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: var(--bg-2);
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.rb-body:focus-within {
  border-color: #ffb3c0;
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.08);
}

.rb-input {
  display: block;
  width: 100%;
  min-height: 44px;
  max-height: 140px;
  padding: 0;
  border: none;
  outline: none;
  resize: vertical;
  background: transparent;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--ink);
}

.rb-input::placeholder {
  color: var(--muted);
}

.rb-picked {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.rb-pick {
  position: relative;
  width: 52px;
  height: 52px;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--bg-3);
}

.rb-pick img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.rb-pick-x {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(15, 15, 20, 0.68);
  color: #fff;
}

.rb-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--line);
}

.rb-tool {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  font-size: 12px;
  color: var(--ink-2);
  transition: all 0.15s ease;
}

.rb-tool:hover:not(:disabled) {
  border-color: var(--brand);
  color: var(--brand);
}

.rb-tool:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.rb-spacer {
  flex: 1;
}

.rb-send {
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  transition: opacity 0.15s ease, transform 0.1s ease;
}

.rb-send:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.rb-send:active:not(:disabled) {
  transform: scale(0.97);
}

.rb-err {
  margin-top: 5px;
  font-size: 12px;
  color: #d92d4b;
}

.rb-file {
  display: none;
}
</style>
