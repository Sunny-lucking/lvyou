<script setup lang="ts">
import { computed, watch, ref, onUnmounted } from 'vue';
import { callState, acceptCall, rejectCall, endCall, toggleMute, formatCallTime } from '@/stores/call';
import AppIcon from './AppIcon.vue';

const audioEl = ref<HTMLAudioElement | null>(null);

// 拨号/来电阶段的本地回铃音：Web Audio 直接合成，无需音频文件
let ringCtx: AudioContext | null = null;
let ringTimer: number | undefined;

function stopRing() {
  if (ringTimer) window.clearInterval(ringTimer);
  ringTimer = undefined;
  if (ringCtx) {
    void ringCtx.close().catch(() => {});
    ringCtx = null;
  }
}

function playRing() {
  stopRing();
  try {
    const Ctx: typeof AudioContext =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    ringCtx = ctx;
    const beep = () => {
      const current = ringCtx;
      if (!current || current.state !== 'running') return;
      const t = current.currentTime;
      [440, 480].forEach((freq) => {
        const osc = current.createOscillator();
        const gain = current.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.05, t + 0.03);
        gain.gain.setValueAtTime(0.05, t + 0.72);
        gain.gain.linearRampToValueAtTime(0, t + 0.82);
        osc.connect(gain);
        gain.connect(current.destination);
        osc.start(t);
        osc.stop(t + 0.85);
      });
    };
    void ctx.resume().then(beep).catch(() => {});
    ringTimer = window.setInterval(beep, 2000);
  } catch {
    /* 浏览器不支持时静默降级，不影响通话 */
  }
}

watch(
  () => callState.status,
  (status) => {
    if (status === 'outgoing' || status === 'incoming') playRing();
    else stopRing();
  },
);

onUnmounted(stopRing);

const statusText = computed(() => {
  switch (callState.status) {
    case 'outgoing':
      return '正在呼叫…';
    case 'incoming':
      return '语音通话邀请';
    case 'active':
      return formatCallTime(callState.seconds);
    default:
      return '';
  }
});

const visible = computed(() => callState.status !== 'idle');

// 远端音流交给 <audio> 播放；通话界面是用户点击后才出现，满足自动播放策略
watch(
  () => callState.remoteStream,
  (stream) => {
    if (audioEl.value && stream) {
      audioEl.value.srcObject = stream;
      void audioEl.value.play().catch(() => {
        /* 个别浏览器需再点一下， UI 上保留提示 */
      });
    }
  },
);

watch(visible, (v) => {
  if (!v && audioEl.value) {
    audioEl.value.srcObject = null;
  }
});
</script>

<template>
  <audio ref="audioEl" autoplay playsinline />
  <Teleport to="body">
    <Transition name="call">
      <div v-if="visible" class="call-overlay" :class="`is-${callState.status}`">
        <div class="call-bg" />

        <div class="call-top">
          <span class="call-label">培歌行 · 语音通话</span>
          <button v-if="callState.status === 'active'" class="mini-btn" type="button" title="最小化提示" @click="endCall">
            <AppIcon name="down" :size="18" />
          </button>
        </div>

        <div class="call-center">
          <div class="avatar-wrap">
            <img
              v-if="callState.peer?.avatar"
              :src="callState.peer.avatar"
              :alt="callState.peer.name"
              class="avatar"
            />
            <div
              v-else
              class="avatar avatar-fallback"
              :style="{ background: callState.peer?.avatarColor || 'var(--brand)' }"
            >
              {{ (callState.peer?.name || '?').slice(0, 1) }}
            </div>
            <span v-if="callState.status === 'outgoing'" class="pulse-ring" />
            <span v-if="callState.status === 'incoming'" class="pulse-ring incoming" />
          </div>

          <h2 class="peer-name">{{ callState.peer?.name || '对方' }}</h2>
          <p class="status" :class="{ 'status-error': callState.errorMsg }">
            {{ callState.errorMsg || statusText }}
          </p>
        </div>

        <div class="call-actions">
          <!-- 来电：拒绝 / 接听 -->
          <template v-if="callState.status === 'incoming'">
            <button class="action reject" type="button" @click="rejectCall">
              <span class="action-ico"><AppIcon name="close" :size="26" /></span>
              <span class="action-label">拒绝</span>
            </button>
            <button class="action accept" type="button" @click="acceptCall">
              <span class="action-ico"><AppIcon name="phone" :size="26" /></span>
              <span class="action-label">接听</span>
            </button>
          </template>

          <!-- 拨号中 / 通话中：静音 / 挂断 -->
          <template v-else>
            <button
              class="action"
              :class="{ 'mute-on': callState.muted }"
              type="button"
              :disabled="callState.status === 'outgoing'"
              @click="toggleMute"
            >
              <span class="action-ico"><AppIcon :name="callState.muted ? 'mic' : 'volume'" :size="25" /></span>
              <span class="action-label">{{ callState.muted ? '已静音' : '静音' }}</span>
            </button>
            <button class="action hangup" type="button" @click="endCall">
              <span class="action-ico"><AppIcon name="phone-off" :size="26" /></span>
              <span class="action-label">挂断</span>
            </button>
          </template>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.call-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  color: #fff;
  overflow: hidden;
}

.call-bg {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 30%, #2b3a4a 0%, #131a24 60%, #0b1018 100%);
  z-index: -1;
}

.call-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 16px;
  padding-top: max(16px, env(safe-area-inset-top));
}

.call-label {
  font-size: 13px;
  opacity: 0.7;
  letter-spacing: 0.04em;
}

.mini-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.call-center {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding-bottom: 40px;
}

.avatar-wrap {
  position: relative;
  width: 132px;
  height: 132px;
  display: grid;
  place-items: center;
}

.avatar {
  width: 116px;
  height: 116px;
  border-radius: 50%;
  object-fit: cover;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
}

.avatar-fallback {
  display: grid;
  place-items: center;
  font-size: 44px;
  font-weight: 600;
  color: #fff;
}

.pulse-ring {
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.5);
  animation: pulse 1.8s ease-out infinite;
}

.pulse-ring.incoming {
  border-color: #4ade80;
}

@keyframes pulse {
  0% {
    transform: scale(0.96);
    opacity: 0.8;
  }
  100% {
    transform: scale(1.25);
    opacity: 0;
  }
}

.peer-name {
  font-size: 25px;
  font-weight: 600;
  margin: 8px 0 0;
}

.status {
  font-size: 15px;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
  max-width: 80%;
  text-align: center;
  line-height: 1.5;
}

.status-error {
  color: #ff9aa8;
  opacity: 1;
  font-size: 14px;
}

.call-actions {
  display: flex;
  justify-content: center;
  gap: 52px;
  padding: 24px 24px 56px;
  padding-bottom: max(56px, calc(env(safe-area-inset-bottom) + 32px));
}

.action {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  background: none;
  color: #fff;
  font: inherit;
}

.action:disabled {
  opacity: 0.35;
}

.action-ico {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.16);
  transition: transform 0.12s ease, background 0.15s ease;
}

.action:active .action-ico {
  transform: scale(0.92);
}

.action-label {
  font-size: 12.5px;
  opacity: 0.85;
}

.action.accept .action-ico {
  background: #22c55e;
}

.action.reject .action-ico,
.action.hangup .action-ico {
  background: #ef4444;
}

.action.mute-on .action-ico {
  background: #f59e0b;
}

.call-enter-active,
.call-leave-active {
  transition: opacity 0.22s ease;
}

.call-enter-from,
.call-leave-to {
  opacity: 0;
}
</style>
