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
  /** 远端音频流，交给 <audio> 播放 */
  remoteStream: null as MediaStream | null,
  /** 错误提示，显示在通话状态页上 */
  errorMsg: '',
});

let timer: number | undefined;
let sdpForIncoming: RTCSessionDescriptionInit | null = null;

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

const client = new CallClient({
  onIncoming(peer, sdp) {
    sdpForIncoming = sdp;
    callState.status = 'incoming';
    callState.peer = peer;
    callState.seconds = 0;
    callState.muted = false;
    client.setIncomingSdp(sdp);
    // 手机上用震动提醒（若支持）
    try {
      navigator.vibrate?.(200);
    } catch {
      /* ignore */
    }
  },
  onAnswered() {
    callState.status = 'active';
    callState.seconds = 0;
    startTimer();
  },
  onConnected() {
    callState.status = 'active';
    startTimer();
  },
  onRejected() {
    showEndHint('对方已拒绝');
  },
  onEnded(_callId, reason) {
    const text =
      reason === 'offline'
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
  window.setTimeout(() => reset(), 1600);
}

function reset() {
  stopTimer();
  callState.status = 'idle';
  callState.peer = null;
  callState.seconds = 0;
  callState.muted = false;
  callState.remoteStream = null;
  callState.errorMsg = '';
  sdpForIncoming = null;
}

/** 拨号（从会话页顶部按钮触发） */
export function startCall(to: string, peer: CallPeer) {
  // 先立刻切到拨号状态：麦克风授权 / SDP 协商可能阻塞数秒，状态页必须先出来
  callState.status = 'outgoing';
  callState.peer = peer;
  callState.seconds = 0;
  callState.muted = false;
  callState.errorMsg = '';

  // 异步建连，失败把原因显示在状态页上（不立即 reset，避免闪一下就没了）
  void client.startCall(to, peer).catch((err) => {
    const raw = (err as Error).message || '';
    callState.errorMsg = /denied|permission|notallowed/i.test(raw)
      ? '麦克风权限被拒绝，请在浏览器设置里允许'
      : /信令/.test(raw)
        ? '连接未就绪，请稍后重试'
        : raw || '拨打失败';
  });
}

/** 接听 */
export async function acceptCall() {
  await client.acceptCall();
  callState.status = 'active';
  callState.seconds = 0;
  startTimer();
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
  callState.muted = client.toggleMute();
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
