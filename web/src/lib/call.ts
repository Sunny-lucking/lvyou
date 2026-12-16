/**
 * WebRTC 语音通话核心：WebSocket 信令 + RTCPeerConnection。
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
  onIncoming?: (peer: CallPeer, sdp: RTCSessionDescriptionInit, callId: string) => void;
  onAnswered?: (sdp: RTCSessionDescriptionInit, callId: string) => void;
  onRejected?: (callId: string) => void;
  onEnded?: (callId: string, reason?: string) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onConnected?: () => void;
  onError?: (message: string) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function signalUrl(token: string) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/signal?token=${encodeURIComponent(token)}`;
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
  private reconnectTimer: number | undefined;

  /** 当前通话 id（拨出或接听后确定） */
  callId = '';
  status: CallStatus = 'idle';
  peer: CallPeer | null = null;
  muted = false;

  constructor(events: CallEvents) {
    this.events = events;
  }

  /** 登录后连接信令服务；重复调用安全 */
  connect(token: string) {
    this.token = token;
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
      // 未登录前不要重连
      if (this.token) {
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
        this.events.onIncoming?.(this.peer!, msg.sdp, msg.callId);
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

  /** 发起通话 */
  async startCall(to: string, peer: CallPeer) {
    if (this.status !== 'idle') throw new Error('正在通话中');
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error(' Signaling 未连接');

    this.peer = peer;
    this.callId = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.status = 'outgoing';
    this.muted = false;

    try {
      await this.ensureLocalStream();
      this.createPeerConnection();
      const offer = await this.pc!.createOffer();
      await this.pc!.setLocalDescription(offer);
      this.send({ t: 'invite', to, sdp: offer, callId: this.callId });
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

  /** 接听来电 */
  async acceptCall() {
    if (this.status !== 'incoming') return;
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
    } catch (err) {
      this.cleanupCall();
      this.events.onError?.((err as Error).message || '接听失败');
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

  private async ensureLocalStream() {
    if (this.localStream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境无法使用麦克风，请检查是否已授权并使用 HTTPS');
    }
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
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
        this.events.onError?.('网络连接失败，通话中断');
        this.endCall();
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

  /** 结束并释放所有媒体资源 */
  private cleanupCall() {
    try {
      this.pc?.close();
    } catch {
      /* ignore */
    }
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingIce = [];
    this.incomingSdp = null;
    this.status = 'idle';
    this.callId = '';
    this.peer = null;
    this.muted = false;
  }
}
