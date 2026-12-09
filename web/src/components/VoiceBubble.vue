<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { formatSeconds } from '@/lib/recorder';
import { clearIfCurrent, playExclusive } from '@/lib/voice-player';
import AppIcon from './AppIcon.vue';

const props = withDefaults(
  defineProps<{
    url: string;
    duration?: number;
    mine?: boolean;
  }>(),
  { duration: 0, mine: false },
);

/** 同一时刻只允许一条语音在播 */
const playingUrl = ref('');
const currentTime = ref(0);
const failed = ref(false);

let audio: HTMLAudioElement | null = null;

const progress = computed(() => {
  const total = props.duration || 0;
  if (!total) return 0;
  return Math.min(1, currentTime.value / total);
});

const isPlaying = computed(
  () => playingUrl.value === props.url && Boolean(audio && !audio.paused),
);

/** 用条形表示进度：12 根，播过的变实心 */
const BARS = 14;

function barOn(i: number) {
  return i / BARS <= progress.value;
}

function toggle() {
  if (failed.value) return;

  if (!audio) {
    audio = new Audio(props.url);
    audio.preload = 'metadata';
    audio.addEventListener('timeupdate', () => {
      currentTime.value = audio?.currentTime || 0;
    });
    audio.addEventListener('ended', () => {
      currentTime.value = 0;
      playingUrl.value = '';
      clearIfCurrent(audio!);
    });
    audio.addEventListener('error', () => {
      failed.value = true;
      playingUrl.value = '';
    });
  }

  if (audio.paused) {
    playExclusive(audio);
    playingUrl.value = props.url;
    audio
      .play()
      .then(() => {
        playingUrl.value = props.url;
      })
      .catch(() => {
        failed.value = true;
        playingUrl.value = '';
      });
  } else {
    audio.pause();
    playingUrl.value = '';
    clearIfCurrent(audio);
  }
}

onBeforeUnmount(() => {
  audio?.pause();
  if (audio) clearIfCurrent(audio);
  audio = null;
});
</script>

<template>
  <button
    class="voice"
    :class="{ mine, playing: isPlaying, failed }"
    type="button"
    :aria-label="isPlaying ? '暂停语音' : '播放语音'"
    @click="toggle"
  >
    <span class="ico">
      <AppIcon :name="failed ? 'close' : isPlaying ? 'pause' : 'play'" :size="14" />
    </span>
    <span class="bars" aria-hidden="true">
      <i v-for="i in BARS" :key="i" :class="{ on: barOn(i) }" :style="{ height: `${6 + ((i * 5) % 11)}px` }" />
    </span>
    <span class="dur">{{ failed ? '无法播放' : formatSeconds(duration) }}</span>
  </button>
</template>

<style scoped>
.voice {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 132px;
  padding: 7px 12px 7px 9px;
  border-radius: 16px;
  background: #fff;
  border: 1px solid var(--line);
  color: var(--ink-2);
  transition: background 0.15s ease;
}

.voice:active {
  background: var(--bg-2);
}

.voice.mine {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.voice.mine:active {
  background: #f0203f;
}

.voice.failed {
  opacity: 0.6;
  cursor: not-allowed;
}

.ico {
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.05);
}

.voice.mine .ico {
  background: rgba(255, 255, 255, 0.22);
}

.bars {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 18px;
}

.bars i {
  width: 2px;
  border-radius: 1px;
  background: currentColor;
  opacity: 0.28;
  transition: opacity 0.1s linear;
}

.bars i.on {
  opacity: 1;
}

.dur {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  margin-left: auto;
}
</style>
