<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from './AppIcon.vue';

const emit = defineEmits<{
  /** 点表情：插入到输入框 */
  insert: [emoji: string];
  /** 点贴图：直接作为一条消息发出 */
  send: [emoji: string];
  close: [];
}>();

type Tab = 'emoji' | 'sticker';

const tab = ref<Tab>('emoji');

/** 常用表情：插入到输入框，可以和文字混着发 */
const EMOJIS = [
  '😀', '😄', '😁', '😊', '🥰', '😍', '😘', '😗',
  '😙', '🙂', '😉', '😌', '😜', '🤪', '😝', '🤗',
  '🤔', '🤨', '😐', '😴', '😪', '😮', '😲', '🥺',
  '😢', '😭', '😤', '😡', '🤯', '😱', '😅', '😂',
  '🤣', '😎', '🥳', '😇', '🙃', '😷', '🤒', '🤧',
  '👍', '👎', '👏', '🙌', '🙏', '🤝', '💪', '👌',
  '✌️', '🤞', '👋', '🤙', '❤️', '🧡', '💛', '💚',
  '💙', '💜', '🖤', '💔', '💯', '🔥', '✨', '⭐',
  '🎉', '🎊', '🎁', '☕', '🍜', '🍜', '🍻', '🥂',
];

/** 大贴图：点一下直接发出去，聊天里显示成大号表情 */
const STICKERS = [
  '😂', '🤣', '🥰', '😍', '😘', '😎', '🤔', '😭',
  '😡', '😱', '🥳', '🤯', '😴', '🤗', '🙃', '😇',
  '👍', '👏', '🙏', '💪', '👌', '🤝', '✌️', '👋',
  '❤️', '💔', '💯', '🔥', '✨', '🎉', '🌈', '☀️',
];
</script>

<template>
  <div class="emoji-panel">
    <header class="ep-head">
      <div class="ep-tabs">
        <button
          class="ep-tab"
          :class="{ on: tab === 'emoji' }"
          type="button"
          @click="tab = 'emoji'"
        >
          表情
        </button>
        <button
          class="ep-tab"
          :class="{ on: tab === 'sticker' }"
          type="button"
          @click="tab = 'sticker'"
        >
          贴图
        </button>
      </div>
      <span class="ep-hint">
        {{ tab === 'emoji' ? '点击插入输入框' : '点击直接发送' }}
      </span>
      <button class="ep-close" type="button" aria-label="收起" @click="emit('close')">
        <AppIcon name="close" :size="16" />
      </button>
    </header>

    <div v-if="tab === 'emoji'" class="ep-grid">
      <button
        v-for="e in EMOJIS"
        :key="e"
        class="ep-cell"
        type="button"
        @click="emit('insert', e)"
      >
        {{ e }}
      </button>
    </div>

    <div v-else class="ep-grid sticker-grid">
      <button
        v-for="e in STICKERS"
        :key="e"
        class="ep-cell sticker-cell"
        type="button"
        @click="emit('send', e)"
      >
        {{ e }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.emoji-panel {
  flex: none;
  border-top: 1px solid var(--line);
  background: #fff;
  padding-bottom: env(safe-area-inset-bottom);
}

.ep-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 4px;
}

.ep-tabs {
  display: flex;
  gap: 4px;
  padding: 2px;
  border-radius: 9px;
  background: var(--bg-2);
}

.ep-tab {
  height: 26px;
  padding: 0 12px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--ink-3);
}

.ep-tab.on {
  background: #fff;
  color: var(--ink);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.ep-hint {
  flex: 1;
  font-size: 10.5px;
  color: var(--muted);
}

.ep-close {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.ep-close:hover {
  background: var(--bg-3);
}

.ep-grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 2px;
  padding: 6px 8px 10px;
  max-height: 34vh;
  overflow-y: auto;
  overflow-x: hidden;
}

.ep-cell {
  min-width: 0;
  height: 38px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  font-size: 23px;
  line-height: 1;
  overflow: hidden;
}

.ep-cell:active {
  background: var(--bg-2);
  transform: scale(0.92);
}

.sticker-cell {
  font-size: 26px;
  height: 42px;
}

@media (max-width: 380px) {
  .ep-grid {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
  .ep-cell {
    font-size: 21px;
  }
  .sticker-cell {
    font-size: 24px;
  }
}
</style>
