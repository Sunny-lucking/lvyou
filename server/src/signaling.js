import { WebSocketServer, WebSocket } from 'ws';
import { userFromToken, publicUser, parseCookies, SESSION_COOKIE } from './lib/auth.js';

/**
 * WebRTC 语音 / 视频通话信令服务。
 * 挂在现有 HTTP server 的 /signal 路径上（Vite 开发环境由 /signal 的 ws 代理转发）。
 *
 * 协议（JSON 文本帧）：
 *   客户端 -> 服务端：
 *     { t: 'invite',  to, sdp, callId, video? }  发起通话（video=true 为视频通话，缺省语音）
 *     { t: 'answer',  to, sdp, callId }          接听（带 answer SDP）
 *     { t: 'reject',  to, callId }               拒绝来电
 *     { t: 'end',     to, callId }               挂断
 *     { t: 'ice',     to, candidate, callId }     ICE 候选
 *     { t: 'ping' }                              心跳
 *   服务端 -> 客户端：
 *     { t: 'ready',   userId }                   连接鉴权成功
 *     { t: 'incoming', from, fromUser, sdp, callId, video }  来电
 *     { t: 'answered', from, sdp, callId, video }            对方已接听
 *     { t: 'rejected', from, callId }             对方拒绝
 *     { t: 'ended',    from, callId, reason }     对方挂断/忙线/超时/离线断连
 *     { t: 'ice',      from, candidate, callId }
 *     { t: 'error',    message }                  错误提示
 *
 * 说明：对方离线时不立刻结束呼叫，而是保留拨号态等待 RING_TIMEOUT；
 * 若对方在超时前上线，会把积压的来电（含视频标记）推送过去，仍可接听。
 */

/** userId -> Set<WebSocket> */
const online = new Map();
/** callId -> { from, to, status:'ringing'|'active', createdAt, sdp, fromUser, video, delivered } */
const calls = new Map();
/** callId -> Timeout，模块级保存，任意连接都能清掉 */
const ringingTimers = new Map();

function clearCallTimer(callId) {
  const timer = ringingTimers.get(callId);
  if (timer) {
    clearTimeout(timer);
    ringingTimers.delete(callId);
  }
}

function clearCall(callId) {
  clearCallTimer(callId);
  calls.delete(callId);
}

function addSocket(userId, ws) {
  let set = online.get(userId);
  if (!set) {
    set = new Set();
    online.set(userId, set);
  }
  set.add(ws);
  ws.userId = userId;
}

function removeSocket(ws) {
  const set = online.get(ws.userId);
  if (!set) return;
  set.delete(ws);
  if (!set.size) online.delete(ws.userId);
}

function socketsOf(userId) {
  return online.get(userId) || new Set();
}

function send(ws, payload) {
  if (ws?.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* 连接已坏，忽略 */
    }
  }
}

function sendToUser(userId, payload) {
  for (const ws of socketsOf(userId)) send(ws, payload);
}

/** 铃响超时：30 秒没接听自动结束（对方离线时同样等待 30 秒） */
const RING_TIMEOUT = 30_000;

export function attachSignaling(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url || '', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/signal') return; // 其他 upgrade 交给别人处理

    // 浏览器 WebSocket 握手会自动带同源 Cookie，优先 query token（兼容旧客户端），否则取共享会话 Cookie
    const token =
      url.searchParams.get('token') ||
      parseCookies(req.headers.cookie)[SESSION_COOKIE] ||
      '';
    userFromToken(token).then((user) => {
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, user);
      });
    }).catch(() => {
      socket.destroy();
    });
  });

  wss.on('connection', (ws, _req, user) => {
    addSocket(user.id, ws);
    send(ws, { t: 'ready', userId: user.id });
    console.log(`[signal] 上线 ${user.name}(${user.id})，在线 ${online.size}`);

    // 对方离线期间拨打的通话，若在 30 秒内上线，把来电补推过去
    for (const [callId, call] of calls.entries()) {
      if (call.to === user.id && call.status === 'ringing' && !call.delivered) {
        send(ws, {
          t: 'incoming',
          from: call.from,
          fromUser: call.fromUser,
          sdp: call.sdp,
          callId,
          video: call.video,
        });
        call.delivered = true;
        console.log(`[signal] 补推离线来电 ${callId} -> ${user.id}`);
      }
    }

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg.t !== 'string') return;

      try {
        switch (msg.t) {
          case 'ping':
            send(ws, { t: 'pong' });
            break;

          case 'invite': {
            const to = String(msg.to || '');
            const callId = String(msg.callId || '');
            if (!to || !callId) {
              send(ws, { t: 'ended', callId, reason: 'invalid' });
              return;
            }
            // 同一拨号方/接听方已有进行中的通话，视为忙线
            const busy = [...calls.values()].some(
              (c) => (c.from === user.id || c.to === user.id) && c.status !== 'ended',
            );
            if (busy) {
              send(ws, { t: 'ended', callId, reason: 'busy' });
              return;
            }
            const fromUser = publicUser(user);
            const call = {
              from: user.id,
              to,
              status: 'ringing',
              createdAt: Date.now(),
              sdp: msg.sdp,
              fromUser,
              video: msg.video === true,
              delivered: false,
            };
            calls.set(callId, call);
            const timer = setTimeout(() => {
              const c = calls.get(callId);
              if (c?.status === 'ringing') {
                sendToUser(c.from, { t: 'ended', callId, reason: 'timeout' });
                // 只给真正收到过来电的一方发结束通知
                if (c.delivered) {
                  sendToUser(c.to, { t: 'ended', from: c.from, callId, reason: 'timeout' });
                }
                clearCall(callId);
              }
            }, RING_TIMEOUT);
            ringingTimers.set(callId, timer);

            if (socketsOf(to).size) {
              sendToUser(to, { t: 'incoming', from: user.id, fromUser, sdp: msg.sdp, callId, video: call.video });
              call.delivered = true;
            } else {
              // 对方离线：保留拨号态 30 秒，期间上线会补推来电
              console.log(`[signal] ${to} 离线，${call.video ? '视频' : '语音'}呼叫 ${callId} 保持 ${RING_TIMEOUT / 1000} 秒`);
            }
            break;
          }

          case 'answer': {
            const callId = String(msg.callId || '');
            const call = calls.get(callId);
            if (!call || call.to !== user.id) return;
            call.status = 'active';
            clearCallTimer(callId);
            sendToUser(call.from, { t: 'answered', from: user.id, sdp: msg.sdp, callId, video: call.video });
            // 通知对方其他设备结束（避免多头接听）
            for (const otherWs of socketsOf(user.id)) {
              if (otherWs !== ws) send(otherWs, { t: 'ended', from: call.from, callId, reason: 'answered-elsewhere' });
            }
            break;
          }

          case 'reject': {
            const callId = String(msg.callId || '');
            const call = calls.get(callId);
            if (!call || call.to !== user.id) return;
            sendToUser(call.from, { t: 'rejected', from: user.id, callId });
            clearCall(callId);
            break;
          }

          case 'end': {
            const callId = String(msg.callId || '');
            const call = calls.get(callId);
            if (!call) return;
            const other = call.from === user.id ? call.to : call.from;
            sendToUser(other, { t: 'ended', from: user.id, callId });
            clearCall(callId);
            break;
          }

          case 'ice': {
            const callId = String(msg.callId || '');
            const call = calls.get(callId);
            if (!call) return;
            const other = call.from === user.id ? call.to : call.from;
            sendToUser(other, { t: 'ice', from: user.id, candidate: msg.candidate, callId });
            break;
          }

          default:
            break;
        }
      } catch (err) {
        console.error('[signal] 处理消息出错', err);
        send(ws, { t: 'error', message: '信令处理失败' });
      }
    });

    ws.on('close', () => {
      removeSocket(ws);
      // 多设备在线时关掉一个连接不影响通话；全部断开才结束
      if (!socketsOf(user.id).size) {
        for (const [callId, call] of calls.entries()) {
          if (call.from === user.id || call.to === user.id) {
            const other = call.from === user.id ? call.to : call.from;
            sendToUser(other, { t: 'ended', from: user.id, callId, reason: 'disconnected' });
            clearCall(callId);
          }
        }
      }
      console.log(`[signal] 下线 ${user.name}(${user.id})，在线 ${online.size}`);
    });

    ws.on('error', () => {
      /* ws 错误由 close 统一清理 */
    });
  });

  return wss;
}
