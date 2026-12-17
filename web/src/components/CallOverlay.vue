<script setup lang="ts">
import { computed, watch, ref, onUnmounted } from 'vue';
import {
  callState,
  acceptCall,
  rejectCall,
  endCall,
  toggleMute,
  toggleCamera,
  formatCallTime,
  retryCall,
} from '@/stores/call';
import AppIcon from './AppIcon.vue';
import StreamVideo from './StreamVideo.vue';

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
      return callState.video ? '视频通话邀请' : '语音通话邀请';
    case 'active':
      return formatCallTime(callState.seconds);
    default:
      return '';
  }
});

const callLabel = computed(() =>
  callState.video ? '培歌行 · 视频通话' : '培歌行 · 语音通话',
);

/** 权限被拒时给出“在哪里改设置”的具体提示，并保留重试入口 */
const permissionDenied = computed(() => /权限被拒绝/.test(callState.errorMsg));
const permissionHint = computed(() => {
  const ua = navigator.userAgent;
  if (/PeigexingShell/i.test(ua)) {
    return '请到手机 设置 → 应用管理 → 培歌行 → 权限，允许「相机」和「麦克风」后重试';
  }
  if (/MicroMessenger/i.test(ua)) {
    return '微信内置浏览器可能未开放摄像头/麦克风，请点右上角「…」→ 在浏览器中打开后重试';
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return '请到 设置 → Safari 浏览器 → 网站设置，把本站的麦克风/摄像头改为「允许」';
  }
  return '请点地址栏左侧的锁图标 → 权限，把麦克风/摄像头改为「允许」后重试';
});

const visible = computed(() => callState.status !== 'idle');

/**
 * 视频画面舞台：
 * - 拨号中拿到本地流后：全屏本地预览；
 * - 通话中：远端全屏 + 本地画中画；
 * - 来电 / 等待授权 / 结束提示已清空流时：回退到头像状态页。
 */
const videoStage = computed(
  () =>
    callState.video &&
    callState.status !== 'incoming' &&
    Boolean(callState.localStream || callState.remoteStream),
);

/** 拨号且尚未拿到本地流时按钮不可用；失败提示态下保留挂断可用 */
const canToggle = computed(
  () => callState.status !== 'outgoing' || (callState.video && Boolean(callState.localStream)),
);

// 语音通话把远端音流交给 <audio>；视频通话由 <StreamVideo> 播放远端音视频，避免重复出声
watch(
  [() => callState.remoteStream, () => callState.video, visible],
  ([stream, video, vis]) => {
    const el = audioEl.value;
    if (!el) return;
    if (vis && stream && !video) {
      if (el.srcObject !== stream) el.srcObject = stream;
      void el.play().catch(() => {
        /* 个别浏览器需再点一下，UI 上保留提示 */
      });
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  },
  { flush: 'post' },
);
</script>

<template>
  <audio ref="audioEl" autoplay playsinline />
  <Teleport to="body">
    <Transition name="call">
      <div
        v-if="visible"
        class="call-overlay"
        :class="[`is-${callState.status}`, { 'is-video': callState.video, 'video-stage': videoStage }]"
      >
        <div class="call-bg" />

        <!-- 视频画面层：远端全屏 + 本地预览 / 画中画 -->
        <div v-if="callState.video" class="video-layer">
          <template v-if="callState.status === 'active'">
            <StreamVideo
              v-if="callState.remoteStream"
              :stream="callState.remoteStream"
              class="remote-video"
            />
            <div v-else class="remote-wait">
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
              <p>正在接通画面…</p>
            </div>
          </template>

          <!-- 拨号中：本地全屏预览 -->
          <template v-if="callState.status === 'outgoing' && callState.localStream">
            <StreamVideo
              v-if="!callState.cameraOff"
              :stream="callState.localStream"
              muted
              class="local-video full"
              :class="{ mirrored: !callState.cameraOff }"
            />
            <div v-if="callState.cameraOff" class="local-off-mask">
              <AppIcon name="camera-off" :size="34" />
              <span>摄像头已关闭</span>
            </div>
            <div class="video-scrim" />
          </template>

          <!-- 通话中：本地画中画 -->
          <div
            v-if="callState.status === 'active' && callState.localStream"
            class="local-pip"
            :class="{ off: callState.cameraOff }"
          >
            <StreamVideo
              v-if="!callState.cameraOff"
              :stream="callState.localStream"
              muted
              class="local-video pip-video"
              :class="{ mirrored: !callState.cameraOff }"
            />
            <span v-if="callState.cameraOff" class="pip-off-label">
              <AppIcon name="camera-off" :size="22" />
              摄像头已关闭
            </span>
          </div>
        </div>

        <div class="call-top">
          <span class="call-label">{{ callLabel }}</span>
          <button
            v-if="callState.status === 'active' && !callState.video"
            class="mini-btn"
            type="button"
            title="最小化提示"
            @click="endCall"
          >
            <AppIcon name="down" :size="18" />
          </button>
        </div>

        <!-- 视频拨号预览 / 视频通话中的信息条 -->
        <template v-if="videoStage">
          <div class="video-info">
            <span class="video-peer">{{ callState.peer?.name || '对方' }}</span>
            <span class="video-status" :class="{ 'status-error': callState.errorMsg }">
              {{ callState.errorMsg || statusText }}
            </span>
          </div>
          <div class="call-spacer" />
        </template>

        <!-- 语音通话 / 视频来电 / 等待摄像头权限阶段的头像状态页 -->
        <div v-else class="call-center">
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
          <div v-if="permissionDenied" class="permission-help">
            <p class="permission-tip">{{ permissionHint }}</p>
            <button class="retry-btn" type="button" @click="retryCall">
              重新授权并重试
            </button>
          </div>
        </div>

        <div
          class="call-actions"
          :class="{ 'is-three': callState.video && callState.status !== 'incoming' }"
        >
          <!-- 来电：拒绝 / 接听 -->
          <template v-if="callState.status === 'incoming'">
            <button class="action reject" type="button" @click="rejectCall">
              <span class="action-ico"><AppIcon name="close" :size="26" /></span>
              <span class="action-label">拒绝</span>
            </button>
            <button class="action accept" type="button" @click="acceptCall">
              <span class="action-ico">
                <AppIcon :name="callState.video ? 'video' : 'phone'" :size="26" />
              </span>
              <span class="action-label">接听</span>
            </button>
          </template>

          <!-- 拨号中 / 通话中：静音 /（视频）摄像头 / 挂断 -->
          <template v-else>
            <button
              class="action"
              :class="{ 'mute-on': callState.muted }"
              type="button"
              :disabled="!canToggle"
              @click="toggleMute"
            >
              <span class="action-ico">
                <AppIcon :name="callState.muted ? 'mic' : 'volume'" :size="25" />
              </span>
              <span class="action-label">{{ callState.muted ? '已静音' : '静音' }}</span>
            </button>
            <button
              v-if="callState.video"
              class="action"
              :class="{ 'cam-off': callState.cameraOff }"
              type="button"
              :disabled="!canToggle"
              @click="toggleCamera"
            >
              <span class="action-ico">
                <AppIcon :name="callState.cameraOff ? 'camera-off' : 'camera'" :size="25" />
              </span>
              <span class="action-label">{{ callState.cameraOff ? '已关摄像头' : '摄像头' }}</span>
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
  isolation: isolate;
}

.call-bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  background: radial-gradient(circle at 50% 30%, #2b3a4a 0%, #131a24 60%, #0b1018 100%);
}

/* ---------- 视频画面层 ---------- */
.video-layer {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: hidden;
  pointer-events: none;
}

.remote-video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #0b1018;
  display: block;
}

.remote-wait {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.remote-wait .avatar {
  width: 104px;
  height: 104px;
  border-radius: 50%;
  object-fit: cover;
}

.remote-wait .avatar-fallback {
  display: grid;
  place-items: center;
  font-size: 40px;
  font-weight: 600;
  color: #fff;
}

.remote-wait p {
  margin: 0;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.72);
}

.local-video {
  display: block;
  background: #0b1018;
}

.local-video.mirrored {
  transform: scaleX(-1);
}

.local-video.full {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.video-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    180deg,
    rgba(8, 12, 20, 0.48) 0%,
    rgba(8, 12, 20, 0.08) 30%,
    rgba(8, 12, 20, 0.14) 55%,
    rgba(8, 12, 20, 0.8) 100%
  );
}

.local-off-mask {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.75);
  background: radial-gradient(circle at 50% 35%, #22303f 0%, #0e1620 70%);
}

.local-pip {
  position: absolute;
  z-index: 2;
  top: calc(env(safe-area-inset-top) + 68px);
  right: 14px;
  width: 108px;
  height: 148px;
  border-radius: 16px;
  overflow: hidden;
  background: #111827;
  border: 1.5px solid rgba(255, 255, 255, 0.42);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  display: grid;
  place-items: center;
}

.pip-video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pip-off-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  font-size: 11px;
  line-height: 1.35;
  text-align: center;
  color: rgba(255, 255, 255, 0.8);
}

/* ---------- 顶部栏 / 信息条 ---------- */
.call-top {
  position: relative;
  z-index: 3;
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

.call-overlay.is-video .call-top,
.call-overlay.is-video .call-label {
  opacity: 1;
}

.call-overlay.is-video .call-label {
  color: rgba(255, 255, 255, 0.82);
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.6);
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

.video-info {
  position: relative;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 2px 16px 0;
  pointer-events: none;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.65);
}

.video-peer {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.video-status {
  font-size: 13px;
  opacity: 0.88;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.video-status.status-error {
  color: #ff9aa8;
  opacity: 1;
}

.call-spacer {
  flex: 1;
}

/* ---------- 头像状态页 ---------- */
.call-center {
  position: relative;
  z-index: 3;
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

.permission-help {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  margin-top: 4px;
  max-width: min(320px, 86vw);
}

.permission-tip {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
  color: rgba(255, 255, 255, 0.72);
}

.retry-btn {
  padding: 9px 18px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  font-size: 13px;
  font: inherit;
  cursor: pointer;
}

.retry-btn:active {
  background: rgba(255, 255, 255, 0.24);
}

/* ---------- 底部操作 ---------- */
.call-actions {
  position: relative;
  z-index: 3;
  display: flex;
  justify-content: center;
  gap: 52px;
  padding: 24px 24px 56px;
  padding-bottom: max(56px, calc(env(safe-area-inset-bottom) + 32px));
}

.call-actions.is-three {
  gap: 32px;
}

.call-overlay.is-video .call-actions {
  padding-top: 46px;
  background: linear-gradient(
    180deg,
    rgba(5, 10, 18, 0) 0%,
    rgba(5, 10, 18, 0.55) 38%,
    rgba(5, 10, 18, 0.8) 100%
  );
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

.call-overlay.is-video .action-ico {
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.action:active .action-ico {
  transform: scale(0.92);
}

.action-label {
  font-size: 12.5px;
  opacity: 0.85;
  white-space: nowrap;
}

.action.accept .action-ico {
  background: #22c55e;
}

.action.reject .action-ico,
.action.hangup .action-ico {
  background: #ef4444;
}

.action.mute-on .action-ico,
.action.cam-off .action-ico {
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
