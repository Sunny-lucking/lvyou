import { reactive } from 'vue';
import { CallClient, type CallPeer, type CallStatus } from '@/lib/call';
import { auth } from '@/stores/auth';
import { getStoredToken } from '@/api/client';

/** 通话浮层状态（全局单例，任意页面都能收到来电） */
export const callState = reactive({
  status: 'idle' as CallStatus,
  peer: null as CallPeer | null,
  /** 通话已接通秒数 */
  seconds: 0,
  /** 是否静音 */
  muted: false,
  /** 是否视频通话 */
  video: false,
  /** 视频通话中摄像头是否已关闭 */
  cameraOff: false,
  /** 本地音视频流（本地预览 / 画中画） */
  localStream: null as MediaStream | null,
  /** 远端音视频流，交给 <audio> / <video> 播放 */
  remoteStream: null as MediaStream | null,
  /** 错误提示，显示在通话状态页上 */
  errorMsg: '',
});

let timer: number | undefined;
let endTimer: number | undefined;
let sdpForIncoming: RTCSessionDescriptionInit | null = null;

/** 最近一次拨号/来电信息，用于权限被拒后一键重试 */
let lastAttempt: {
  to: string;
  peer: CallPeer;
  video: boolean;
  direction: 'outgoing' | 'incoming';
} | null = null;

function startTimer() {
  stopTimer();
  timer = window.setInterval(() => {
    callState.seconds += 1;
  }, 1000);
}

function stopTimer() {
  if (timer) window.clearInterval(timer);
  timer = undefined;
}

function scheduleReset(delay: number) {
  if (endTimer) window.clearTimeout(endTimer);
  endTimer = window.setTimeout(() => {
    endTimer = undefined;
    reset();
  }, delay);
}

function cancelScheduledReset() {
  if (endTimer) window.clearTimeout(endTimer);
  endTimer = undefined;
}

function isPermissionError(raw: string) {
  return /denied|permission|notallowed/i.test(raw);
}

/** 把浏览器媒体 / 信令错误翻译成用户能看懂的文案 */
function friendlyError(raw: string, video: boolean, fallback?: string) {
  if (isPermissionError(raw)) {
    return video
      ? '麦克风或摄像头权限被拒绝，请在浏览器设置里允许'
      : '麦克风权限被拒绝，请在浏览器设置里允许';
  }
  if (/notfound|devicesnotfound|requested device not found/i.test(raw)) {
    return video ? '未找到可用的摄像头或麦克风' : '未找到可用的麦克风';
  }
  if (/notreadable|trackstart|could not start|in use/i.test(raw)) {
    return video
      ? '摄像头或麦克风启动失败，请关闭占用设备的应用后重试'
      : '麦克风启动失败，请关闭占用麦克风的应用后重试';
  }
  if (/信令|signaling/i.test(raw)) return '连接未就绪，请稍后重试';
  return raw || fallback || (video ? '视频通话发起失败' : '拨打失败');
}

function activateCall() {
  if (callState.status !== 'active') {
    callState.status = 'active';
    callState.seconds = 0;
    startTimer();
  } else if (!timer) {
    startTimer();
  }
}

const client = new CallClient({
  onIncoming(peer, sdp, _callId, video) {
    cancelScheduledReset();
    sdpForIncoming = sdp;
    callState.status = 'incoming';
    callState.peer = peer;
    callState.seconds = 0;
    callState.muted = false;
    callState.video = video;
    callState.cameraOff = false;
    callState.localStream = null;
    callState.remoteStream = null;
    callState.errorMsg = '';
    lastAttempt = { to: peer.id, peer, video, direction: 'incoming' };
    client.setIncomingSdp(sdp);
    // 手机上用震动提醒（若支持）
    try {
      navigator.vibrate?.(200);
    } catch {
      /* ignore */
    }
  },
  onAnswered() {
    activateCall();
  },
  onConnected() {
    activateCall();
  },
  onRejected() {
    showEndHint('对方已拒绝');
  },
  onEnded(_callId, reason) {
    const text =
      reason === 'failed'
        ? '网络连接失败，通话中断'
        : reason === 'disconnected'
          ? '通话已断开'
          : reason === 'offline'
            ? '对方不在线'
            : reason === 'busy'
              ? '对方正在通话中'
              : reason === 'timeout'
                ? '对方暂时无人接听'
                : '通话已结束';
    showEndHint(text);
  },
  onRemoteStream(stream) {
    callState.remoteStream = stream;
  },
  onLocalStream(stream) {
    callState.localStream = stream;
    if (!stream) callState.cameraOff = false;
  },
  onError(message) {
    // 显示在通话浮层上；拨号/来电阶段出错时也把状态页保留住，让用户看到原因
    console.warn('[call]', message);
    if (callState.status !== 'idle') callState.errorMsg = message;
  },
});

/** 登录后调用：连接信令服务 */
export function connectCall() {
  const token = getStoredToken();
  if (token) client.connect(token);
}

/** 退出登录时调用 */
export function disconnectCall() {
  stopTimer();
  client.disconnect();
  reset();
}

/** 通话结束后先显示原因，稍后关闭浮层 */
function showEndHint(text: string) {
  stopTimer();
  callState.errorMsg = text;
  callState.remoteStream = null;
  callState.localStream = null;
  callState.cameraOff = false;
  scheduleReset(1600);
}

function reset() {
  cancelScheduledReset();
  stopTimer();
  callState.status = 'idle';
  callState.peer = null;
  callState.seconds = 0;
  callState.muted = false;
  callState.video = false;
  callState.cameraOff = false;
  callState.localStream = null;
  callState.remoteStream = null;
  callState.errorMsg = '';
  sdpForIncoming = null;
  lastAttempt = null;
}

/** 拨号（从会话页顶部按钮触发）；video=true 为视频通话 */
export function startCall(to: string, peer: CallPeer, video = false) {
  cancelScheduledReset();
  lastAttempt = { to, peer, video, direction: 'outgoing' };
  // 先立刻切到拨号状态：麦克风/摄像头授权与 SDP 协商可能阻塞数秒，状态页必须先出来
  callState.status = 'outgoing';
  callState.peer = peer;
  callState.seconds = 0;
  callState.muted = false;
  callState.video = video;
  callState.cameraOff = false;
  callState.localStream = null;
  callState.remoteStream = null;
  callState.errorMsg = '';

  // 异步建连，失败把原因显示在状态页上（不立即 reset，避免闪一下就没了）
  void client.startCall(to, peer, video).catch((err) => {
    const raw = (err as Error).message || '';
    if (raw === 'CALL_CANCELLED') return;
    callState.errorMsg = friendlyError(raw, video || callState.video);
  });
}

/** 接听 */
export async function acceptCall() {
  if (callState.status !== 'incoming') return;
  cancelScheduledReset();
  try {
    const ok = await client.acceptCall();
    if (!ok) return;
    activateCall();
  } catch (err) {
    const raw = (err as Error).message || '';
    if (raw === 'CALL_CANCELLED') return;
    stopTimer();
    callState.errorMsg = friendlyError(raw, callState.video, '接听失败');
    callState.remoteStream = null;
    callState.localStream = null;
    callState.cameraOff = false;
    // 权限被拒时保留界面，让用户去浏览器设置里允许后点「重新授权并重试」；
    // 其他失败仍按原逻辑短暂停留后自动收起
    if (!isPermissionError(raw)) scheduleReset(2400);
  }
}

/** 权限被拒后，用户去浏览器设置允许了再点这里重试 */
export async function retryCall() {
  const last = lastAttempt;
  if (!last) return;
  callState.errorMsg = '';
  if (last.direction === 'incoming' && callState.status === 'incoming') {
    await acceptCall();
    return;
  }
  startCall(last.to, last.peer, last.video);
}

/** 拒绝来电 */
export function rejectCall() {
  client.rejectCall();
  reset();
}

/** 挂断 */
export function endCall() {
  client.endCall();
  reset();
}

/** 静音切换 */
export function toggleMute() {
  if (callState.status === 'outgoing' && !callState.localStream) return;
  callState.muted = client.toggleMute();
}

/** 摄像头开关（仅视频通话） */
export function toggleCamera() {
  if (!callState.video) return;
  if (callState.status === 'outgoing' && !callState.localStream) return;
  callState.cameraOff = client.toggleCamera();
}

/** 格式化通话时长 mm:ss */
export function formatCallTime(seconds: number) {
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/** 信令是否已连接（供按钮判断是否可拨打） */
export function isSignalReady() {
  return Boolean(auth.user);
}
