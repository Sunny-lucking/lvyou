/**
 * WebRTC 语音 / 视频通话核心：WebSocket 信令 + RTCPeerConnection。
 * 只负责媒体与信令，UI 状态由 stores/call.ts 管理。
 */

export type CallStatus = 'idle' | 'outgoing' | 'incoming' | 'active';

export interface CallPeer {
  id: string;
  name: string;
  avatarColor?: string;
  avatar?: string | null;
}

export interface CallEvents {
  onIncoming?: (
    peer: CallPeer,
    sdp: RTCSessionDescriptionInit,
    callId: string,
    video: boolean,
  ) => void;
  onAnswered?: (sdp: RTCSessionDescriptionInit, callId: string) => void;
  onRejected?: (callId: string) => void;
  onEnded?: (callId: string, reason?: string) => void;
  onRemoteStream?: (stream: MediaStream | null) => void;
  /** 本地采集流就绪 / 释放（视频通话用于本地预览） */
  onLocalStream?: (stream: MediaStream | null) => void;
  onConnected?: () => void;
  onError?: (message: string) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

/**
 * 部分 Android WebView / 国产 ROM 对 audio 约束（echoCancellation、noiseSuppression）
 * 支持不完整，会抛 NotReadableError / TrackStartError。
 * 这类错误先退回无约束采集，避免把“约束不兼容”误判成“麦克风被占用”。
 */
async function openMediaStream(video: boolean): Promise<MediaStream> {
  const constrained: MediaStreamConstraints = {
    audio: { echoCancellation: true, noiseSuppression: true },
    video: video
      ? {
          facingMode: { ideal: 'user' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        }
      : false,
  };
  try {
    return await navigator.mediaDevices.getUserMedia(constrained);
  } catch (err) {
    const e = err as DOMException;
    const name = e?.name || '';
    const message = e?.message || '';
    if (
      /NotReadableError|TrackStartError|AbortError|OverconstrainedError/i.test(name) ||
      /could not start|in use|device in use/i.test(message)
    ) {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: video ? true : false,
      });
    }
    throw err;
  }
}

function signalUrl(token = '') {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${proto}//${location.host}/signal${qs}`;
}

export class CallClient {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private events: CallEvents;
  private token = '';
  private intentionalClose = false;
  private autoReconnect = false;
  private reconnectTimer: number | undefined;

  /** 当前通话 id（拨出或接听后确定） */
  callId = '';
  status: CallStatus = 'idle';
  peer: CallPeer | null = null;
  /** 当前通话是否为视频通话（false 为纯语音） */
  video = false;
  muted = false;
  cameraOff = false;

  constructor(events: CallEvents) {
    this.events = events;
  }

  /** 登录后连接信令服务；默认靠同源 Cookie 鉴权，token 仅兼容显式传参；重复调用安全 */
  connect(token = '') {
    this.token = token;
    this.autoReconnect = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionalClose = false;
    const ws = new WebSocket(signalUrl(token));
    this.ws = ws;

    ws.onmessage = (ev) => {
      let msg: any;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      void this.onSignal(msg);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.intentionalClose) return;
      // 通话中断开：通知上层结束
      if (this.status !== 'idle') {
        const id = this.callId;
        this.cleanupCall();
        this.events.onEnded?.(id, 'disconnected');
      }
      // 主动断开（退出登录）后不重连；异常断开自动重连
      if (this.autoReconnect) {
        this.reconnectTimer = window.setTimeout(() => this.connect(this.token), 3000);
      }
    };

    ws.onerror = () => {
      /* 关闭会走 onclose 统一处理 */
    };
  }

  /** 退出登录时断开，不再重连 */
  disconnect() {
    this.intentionalClose = true;
    this.autoReconnect = false;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    this.cleanupCall();
    this.ws?.close();
    this.ws = null;
  }

  private send(payload: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      this.events.onError?.('信令未连接，请稍后重试');
    }
  }

  private async onSignal(msg: any) {
    switch (msg.t) {
      case 'incoming': {
        if (this.status !== 'idle') {
          // 忙线：直接拒绝
          this.send({ t: 'reject', to: msg.from, callId: msg.callId });
          return;
        }
        this.status = 'incoming';
        this.callId = msg.callId;
        this.peer = msg.fromUser as CallPeer;
        this.video = msg.video === true;
        this.muted = false;
        this.cameraOff = false;
        this.events.onIncoming?.(this.peer!, msg.sdp, msg.callId, this.video);
        break;
      }
      case 'answered': {
        if (msg.callId !== this.callId) return;
        await this.applyAnswer(msg.sdp);
        this.status = 'active';
        this.events.onConnected?.();
        break;
      }
      case 'rejected': {
        if (msg.callId !== this.callId) return;
        this.events.onRejected?.(msg.callId);
        this.cleanupCall();
        break;
      }
      case 'ended': {
        if (msg.callId && msg.callId !== this.callId) return;
        const id = this.callId;
        this.cleanupCall();
        this.events.onEnded?.(id, msg.reason);
        break;
      }
      case 'ice': {
        if (msg.callId !== this.callId) return;
        await this.addIce(msg.candidate);
        break;
      }
      case 'error':
        this.events.onError?.(msg.message || '通话出错');
        break;
      default:
        break;
    }
  }

  /** 发起通话；video=true 时同时采集摄像头与麦克风 */
  async startCall(to: string, peer: CallPeer, video = false) {
    if (this.status !== 'idle') throw new Error('正在通话中');
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error(' Signaling 未连接');

    this.peer = peer;
    this.video = video;
    this.callId = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.status = 'outgoing';
    this.muted = false;
    this.cameraOff = false;

    try {
      await this.ensureLocalStream();
      this.createPeerConnection();
      const offer = await this.pc!.createOffer();
      await this.pc!.setLocalDescription(offer);
      this.send({ t: 'invite', to, sdp: offer, callId: this.callId, video: this.video });
    } catch (err) {
      this.cleanupCall();
      throw err;
    }
  }

  /** 保存来电 SDP，接听时用 */
  private incomingSdp: RTCSessionDescriptionInit | null = null;

  setIncomingSdp(sdp: RTCSessionDescriptionInit) {
    this.incomingSdp = sdp;
  }

  /** 接听来电（语音/视频按来电标记采集媒体）；失败会抛出由状态层展示原因 */
  async acceptCall(): Promise<boolean> {
    if (this.status !== 'incoming') return false;
    try {
      await this.ensureLocalStream();
      this.createPeerConnection();
      await this.pc!.setRemoteDescription(this.incomingSdp!);
      await this.flushIce();
      const answer = await this.pc!.createAnswer();
      await this.pc!.setLocalDescription(answer);
      this.send({ t: 'answer', to: this.peer!.id, sdp: answer, callId: this.callId });
      this.status = 'active';
      this.events.onConnected?.();
      return true;
    } catch (err) {
      // 权限框期间对方已挂断 / 自己已拒绝，静默退出
      if ((err as Error).message === 'CALL_CANCELLED') return false;
      const name = (err as DOMException)?.name || '';
      const permissionDenied =
        name === 'NotAllowedError' ||
        name === 'SecurityError' ||
        /denied|permission|notallowed/i.test((err as Error).message || '');
      // 权限被拒时保留来电状态与 SDP，让用户可以授权后点「重新授权并重试」；
      // 主叫侧继续响铃，直到超时或用户主动拒接。
      if (permissionDenied) throw err;
      // 其他接听失败告知主叫，避免对面白等到超时
      if (this.peer && this.callId) {
        this.send({ t: 'reject', to: this.peer.id, callId: this.callId });
      }
      this.cleanupCall();
      throw err;
    }
  }

  /** 拒绝来电 */
  rejectCall() {
    if (this.status !== 'incoming') return;
    this.send({ t: 'reject', to: this.peer!.id, callId: this.callId });
    this.cleanupCall();
  }

  /** 主动挂断 */
  endCall() {
    if (this.status === 'idle') return;
    if (this.peer) {
      this.send({ t: 'end', to: this.peer.id, callId: this.callId });
    }
    this.cleanupCall();
  }

  /** 切换静音，返回新的静音状态 */
  toggleMute() {
    this.muted = !this.muted;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((track) => {
        track.enabled = !this.muted;
      });
    }
    return this.muted;
  }

  /** 开关摄像头（仅视频通话），返回 true 表示摄像头已关闭 */
  toggleCamera() {
    if (!this.video || !this.localStream) return this.cameraOff;
    this.cameraOff = !this.cameraOff;
    this.localStream.getVideoTracks().forEach((track) => {
      track.enabled = !this.cameraOff;
    });
    return this.cameraOff;
  }

  private async ensureLocalStream() {
    if (this.localStream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        this.video
          ? '当前环境无法使用摄像头和麦克风，请检查是否已授权并使用 HTTPS'
          : '当前环境无法使用麦克风，请检查是否已授权并使用 HTTPS',
      );
    }
    const wantedStatus = this.status;
    const stream = await openMediaStream(this.video);
    // 等待授权期间用户已挂断 / 拒绝，立即释放采集设备
    const stillWanted =
      (wantedStatus === 'outgoing' && this.status === 'outgoing') ||
      (wantedStatus === 'incoming' && this.status === 'incoming');
    if (!stillWanted) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('CALL_CANCELLED');
    }
    this.localStream = stream;
    this.events.onLocalStream?.(stream);
  }

  private createPeerConnection() {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this.pendingIce = [];

    this.localStream?.getTracks().forEach((track) => {
      pc.addTrack(track, this.localStream!);
    });

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.peer) {
        this.send({
          t: 'ice',
          to: this.peer.id,
          candidate: ev.candidate.toJSON(),
          callId: this.callId,
        });
      }
    };

    pc.ontrack = (ev) => {
      this.remoteStream = ev.streams[0];
      this.events.onRemoteStream?.(this.remoteStream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.events.onConnected?.();
      } else if (pc.connectionState === 'failed') {
        // 先释放资源并通知上层关闭浮层（reason=failed 会显示网络错误提示）
        const id = this.callId;
        this.endCall();
        this.events.onEnded?.(id, 'failed');
      }
    };
  }

  private async applyAnswer(sdp: RTCSessionDescriptionInit) {
    if (!this.pc) return;
    await this.pc.setRemoteDescription(sdp);
    await this.flushIce();
  }

  private async addIce(candidate: RTCIceCandidateInit) {
    if (!candidate) return;
    if (!this.pc || !this.pc.remoteDescription) {
      this.pendingIce.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch {
      /* 忽略无效候选 */
    }
  }

  private async flushIce() {
    for (const c of this.pendingIce) {
      await this.addIce(c);
    }
    this.pendingIce = [];
  }

  /** 结束并释放所有媒体资源（麦克风、摄像头一并关闭） */
  private cleanupCall() {
    try {
      this.pc?.close();
    } catch {
      /* ignore */
    }
    this.pc = null;
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.remoteStream = null;
    this.pendingIce = [];
    this.incomingSdp = null;
    this.status = 'idle';
    this.callId = '';
    this.peer = null;
    this.video = false;
    this.muted = false;
    this.cameraOff = false;
    this.events.onLocalStream?.(null);
    this.events.onRemoteStream?.(null);
  }
}
