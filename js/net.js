// net.js — PeerJS 联机封装（星形拓扑：客户端只连主机，主机转发）
// 依赖：index.html 中以 <script> 引入的 PeerJS 1.5.4（window.Peer）。
//
// 控制消息统一带 `_net: 1` 字段（hello / welcome / join / leave / reject / ping / bye），
// 由本模块内部消化，不会以 'message' 事件抛给游戏层；游戏层消息可自由使用任何 type。
//
// 两条通道：WebRTC（PeerJS，延迟低）与 MQTT 中继（普通 WebSocket，穿透防火墙）。
// 房主两条都开；加入方先试 WebRTC，打不通就自动走中继，保证一定能进房。

import { createRelayHost, createRelayClient } from './relay.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ID_PREFIX = 'xiaren-';
const MAX_PLAYERS = 6;
const JOIN_TIMEOUT = 25000;
const OPEN_TIMEOUT = 15000;
const PING_INTERVAL = 2000;
const DEAD_AFTER = 10000;
// 数据通道已开但 hello 丢包时，重发间隔；房主不在线或连接提前断开时的重连次数与间隔
const HELLO_RETRY = 1000;
const CONNECT_TRIES = 3;
const RETRY_DELAY = 1200;
// WebRTC 打不通多久后改用中继
const RELAY_AFTER = 6000;

const PEER_OPTIONS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      // 国内网络常拦谷歌 STUN，补几家能用的
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.miwifi.com:3478' },
      { urls: 'stun:stun.qq.com:3478' },
      // PeerJS 默认提供的公共 TURN（对称 NAT 下的兜底；这两台主机现已不可达，留着无害）
      {
        urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
        username: 'peerjs',
        credential: 'peerjsp',
      },
      // 公共 TURN：UDP 3478 / 80 被拦时走 443 的 TCP
      {
        urls: [
          'turn:openrelay.metered.ca:80',
          'turn:openrelay.metered.ca:443',
          'turn:openrelay.metered.ca:443?transport=tcp',
        ],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
    sdpSemantics: 'unified-plan',
  },
};

const ERROR_TEXT = {
  'browser-incompatible': '当前浏览器不支持 WebRTC 联机，请使用新版 Chrome / Edge / Firefox / Safari',
  'disconnected': '与联机服务器的连接已断开',
  'invalid-id': '房间码无效',
  'invalid-key': '联机服务配置错误',
  'network': '无法连接联机服务器，请检查网络',
  'peer-unavailable': '联系不上房主：房间码可能有误，或对方的网络不让穿透（可在「联机网络设置」配置 TURN 中继）',
  'ssl-unavailable': '联机服务器 SSL 不可用',
  'server-error': '联机服务器出错，请稍后再试',
  'socket-error': '联机服务器连接出错，请检查网络',
  'socket-closed': '与联机服务器的连接意外关闭',
  'unavailable-id': '房间码已被占用',
  'webrtc': 'WebRTC 连接失败，可能被防火墙或网络限制阻挡，可在「联机网络设置」配置 TURN 中继',
};

function makeError(code, message) {
  const e = new Error(message || ERROR_TEXT[code] || '联机出错');
  e.code = code;
  return e;
}

function friendly(err) {
  const type = err && err.type;
  return makeError(type || 'unknown', ERROR_TEXT[type] || ('联机出错：' + ((err && err.message) || '未知错误')));
}

function randomCode() {
  let s = '';
  const buf = new Uint32Array(5);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < 5; i++) buf[i] = Math.floor(Math.random() * 1e9);
  for (let i = 0; i < 5; i++) s += CODE_CHARS[buf[i] % CODE_CHARS.length];
  return s;
}

function normalizeCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function cleanName(name) {
  const n = String(name == null ? '' : name).trim().slice(0, 16);
  return n || '无名侠客';
}

function getPeerClass() {
  return (typeof window !== 'undefined' && window.Peer) || null;
}

export function createNet() {
  const listeners = { message: [], join: [], leave: [], error: [] };
  let peer = null;
  let closed = false;
  let pingTimer = 0;
  let myName = '';

  // host: id -> { conn, name, lastRecv }   client: 只有 hostConn
  const conns = new Map();
  let hostConn = null;
  let hostId = null;
  let hostLastRecv = 0;
  let relayHost = null;
  let relayClient = null;

  const net = {
    isHost: false,
    relay: false, // 房主：是否有中继通道；客户端：本局是否走中继
    myId: null,
    roomCode: null,
    peers: new Map(), // 除自己外的所有玩家 id -> { name }

    host,
    join,
    send,
    on,
    off,
    close,
  };

  function emit(type, ...args) {
    if (closed) return;
    const arr = listeners[type];
    if (!arr) return;
    for (const fn of arr.slice()) {
      try { fn(...args); } catch (e) { console.error('[net] listener error', e); }
    }
  }

  function on(type, fn) {
    if (!listeners[type]) listeners[type] = [];
    listeners[type].push(fn);
    return () => off(type, fn);
  }

  function off(type, fn) {
    const arr = listeners[type];
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }

  function safeSend(conn, msg) {
    if (!conn || !conn.open) return false;
    try { conn.send(msg); return true; } catch (e) { console.warn('[net] send failed', e); return false; }
  }

  function destroyPeer() {
    if (!peer) return;
    try { peer.destroy(); } catch (e) { /* ignore */ }
    peer = null;
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      const now = performance.now();
      if (net.isHost) {
        for (const [id, c] of conns) {
          if (now - c.lastRecv > DEAD_AFTER) { dropClient(id); continue; }
          safeSend(c.conn, { _net: 1, type: 'ping' });
        }
      } else if (hostConn) {
        if (now - hostLastRecv > DEAD_AFTER) { hostGone(); return; }
        safeSend(hostConn, { _net: 1, type: 'ping' });
      }
    }, PING_INTERVAL);
  }

  function stopPing() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = 0;
  }

  // 信令服务器断开时尝试重连（已建立的数据通道不受影响）
  function attachReconnect(p) {
    p.on('disconnected', () => {
      if (closed || peer !== p || p.destroyed) return;
      setTimeout(() => {
        if (closed || peer !== p || p.destroyed || !p.disconnected) return;
        try { p.reconnect(); } catch (e) { /* ignore */ }
      }, 1500);
    });
  }

  // ---------------------------------------------------------------- 主机
  function host(name) {
    myName = cleanName(name);
    const Peer = getPeerClass();
    if (!Peer) return Promise.reject(makeError('no-peerjs', '联机组件加载失败，请检查网络后刷新页面'));
    closed = false;

    return new Promise((resolve, reject) => {
      let attempts = 0;

      const tryOnce = () => {
        attempts++;
        const code = randomCode();
        const p = new Peer(ID_PREFIX + code.toLowerCase(), PEER_OPTIONS);
        peer = p;
        let opened = false;
        const timer = setTimeout(() => {
          if (opened || peer !== p) return;
          destroyPeer();
          reject(makeError('timeout', '无法连接联机服务器（超时），请检查网络'));
        }, OPEN_TIMEOUT);

        p.on('open', (id) => {
          if (peer !== p || closed) return;
          opened = true;
          clearTimeout(timer);
          net.isHost = true;
          net.myId = id;
          net.roomCode = code;
          hostId = id;
          attachReconnect(p);
          startPing();
          // 同时开一条中继通道：WebRTC 直连被防火墙挡住时，好友仍能进房
          if (p.id) relayHost = createRelayHost({ code, id: p.id, onConn: (conn) => onHostConnection(conn) });
          resolve(code);
        });

        p.on('connection', (conn) => onHostConnection(conn));

        p.on('error', (err) => {
          if (peer !== p) return;
          if (!opened) {
            clearTimeout(timer);
            if (err && err.type === 'unavailable-id' && attempts < 8) {
              destroyPeer();
              tryOnce();
              return;
            }
            destroyPeer();
            reject(friendly(err));
            return;
          }
          // 已开房后的错误：peer-unavailable 等对主机无影响的错误忽略
          if (err && (err.type === 'peer-unavailable' || err.type === 'disconnected')) return;
          if (err && (err.type === 'network' || err.type === 'socket-error' || err.type === 'socket-closed' || err.type === 'server-error')) {
            // 信令断开，已有玩家仍可继续；仅警告
            console.warn('[net] signaling error', err.type);
            return;
          }
          emit('error', friendly(err));
        });
      };

      tryOnce();
    });
  }

  function onHostConnection(conn) {
    if (closed) { try { conn.close(); } catch (e) { /* ignore */ } return; }
    const id = conn.peer;
    let accepted = false;
    let acceptedConn = null;

    const handshakeTimer = setTimeout(() => {
      if (!accepted) { try { conn.close(); } catch (e) { /* ignore */ } }
    }, JOIN_TIMEOUT);

    conn.on('data', (msg) => {
      if (closed || !msg || typeof msg !== 'object') return;
      const entry = conns.get(id);
      if (entry && entry.conn === conn) entry.lastRecv = performance.now();

      if (msg._net) {
        if (msg.type === 'hello' && !accepted) {
          clearTimeout(handshakeTimer);
          if (conns.size + 1 >= MAX_PLAYERS) {
            safeSend(conn, { _net: 1, type: 'reject', reason: '房间已满（最多 ' + MAX_PLAYERS + ' 人）' });
            setTimeout(() => { try { conn.close(); } catch (e) { /* ignore */ } }, 300);
            return;
          }
          // 同一 id 重复连接：替换旧连接
          const old = conns.get(id);
          if (old && old.conn !== conn) { try { old.conn.close(); } catch (e) { /* ignore */ } }
          accepted = true;
          acceptedConn = conn;
          const pname = cleanName(msg.name);
          const roster = [{ id: net.myId, name: myName }];
          for (const [pid, info] of net.peers) roster.push({ id: pid, name: info.name });
          conns.set(id, { conn, name: pname, lastRecv: performance.now() });
          const isNew = !net.peers.has(id);
          net.peers.set(id, { name: pname });
          safeSend(conn, { _net: 1, type: 'welcome', id, hostId: net.myId, room: net.roomCode, peers: roster });
          if (isNew) {
            for (const [pid, c] of conns) {
              if (pid !== id) safeSend(c.conn, { _net: 1, type: 'join', id, name: pname });
            }
            emit('join', id, pname);
          }
        } else if (msg.type === 'hello' && accepted && conns.get(id) && conns.get(id).conn === conn) {
          // welcome 丢包时加入方会反复发 hello：只补发 welcome，不再广播 join
          const roster = [{ id: net.myId, name: myName }];
          for (const [pid, info] of net.peers) roster.push({ id: pid, name: info.name });
          safeSend(conn, { _net: 1, type: 'welcome', id, hostId: net.myId, room: net.roomCode, peers: roster });
        }
        // ping 只用于刷新 lastRecv
        return;
      }

      if (!accepted) return;
      msg.from = id; // 防伪造
      emit('message', msg, id);
      if (msg.relay !== false) {
        for (const [pid, c] of conns) {
          if (pid !== id) safeSend(c.conn, msg);
        }
      }
    });

    const onGone = () => {
      clearTimeout(handshakeTimer);
      const entry = conns.get(id);
      if (entry && entry.conn === conn) dropClient(id);
    };
    conn.on('close', onGone);
    conn.on('error', (e) => { console.warn('[net] client conn error', e); onGone(); });
    if (conn.peerConnection) {
      conn.peerConnection.addEventListener('iceconnectionstatechange', () => {
        const st = conn.peerConnection && conn.peerConnection.iceConnectionState;
        if (st === 'failed' || st === 'closed') onGone();
      });
    }
  }

  function dropClient(id) {
    const entry = conns.get(id);
    if (!entry) return;
    conns.delete(id);
    try { entry.conn.close(); } catch (e) { /* ignore */ }
    if (net.peers.delete(id)) {
      for (const [, c] of conns) safeSend(c.conn, { _net: 1, type: 'leave', id });
      emit('leave', id);
    }
  }

  // ---------------------------------------------------------------- 客户端
  function join(code, name) {
    myName = cleanName(name);
    const Peer = getPeerClass();
    if (!Peer) return Promise.reject(makeError('no-peerjs', '联机组件加载失败，请检查网络后刷新页面'));
    const c = normalizeCode(code);
    if (c.length !== 5) return Promise.reject(makeError('invalid-code', '房间码应为 5 位字母或数字'));
    closed = false;

    return new Promise((resolve, reject) => {
      let settled = false;
      // 直连和中继共用同一个玩家 id：房主那边按 id 去重，换通道就是替换旧连接
      const relayId = 'c' + randomCode().toLowerCase() + Date.now().toString(36);
      const p = new Peer(relayId, PEER_OPTIONS);
      peer = p;
      const targetId = ID_PREFIX + c.toLowerCase();
      let conn = null;
      let candidates = [];
      let tries = 0;
      let relayTimer = 0;
      let retryTimer = 0;

      const dropCandidates = (keep) => {
        const rest = [];
        for (const cand of candidates) {
          if (cand === keep) { rest.push(cand); continue; }
          try { cand.close(); } catch (e) { /* ignore */ }
        }
        candidates = rest;
      };

      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(retryTimer);
        clearTimeout(relayTimer);
        dropCandidates(null);
        hostConn = null;
        if (relayClient) { try { relayClient.close(); } catch (e) { /* ignore */ } relayClient = null; }
        if (peer === p) destroyPeer();
        reject(err);
      };

      const timer = setTimeout(() => {
        // close() 之后 peer 已被清空：这次加入早已作废，报错只会误关用户新开的房间
        if (peer !== p) return;
        fail(makeError('timeout', '找不到房间（连接超时）：请确认房间码。直连和中继都没能联系上房主，可能房间码有误或房主网络异常'));
      }, JOIN_TIMEOUT);

      const started = performance.now();

      const isLive = (cand) => (settled ? conn === cand : candidates.includes(cand));

      // 任意一条通道上的握手：发 hello，等 welcome；哪条先回就用哪条
      const attach = (next, kind) => {
        if (settled) { try { next.close(); } catch (e) { /* ignore */ } return; }
        candidates.push(next);
        let hb = 0;
        const stop = () => { if (hb) clearInterval(hb); hb = 0; };
        const hello = () => {
          if (!isLive(next)) { stop(); return; }
          hostLastRecv = performance.now();
          safeSend(next, { _net: 1, type: 'hello', name: myName });
        };

        next.on('open', () => {
          if (!isLive(next)) return;
          hello();
          stop();
          hb = setInterval(hello, HELLO_RETRY);
        });

        next.on('data', (msg) => {
          if (closed || !isLive(next) || !msg || typeof msg !== 'object') return;
          hostLastRecv = performance.now();
          if (msg._net) {
            switch (msg.type) {
              case 'welcome': {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                clearTimeout(retryTimer);
                clearTimeout(relayTimer);
                stop();
                conn = next;
                hostConn = next;
                dropCandidates(next);
                net.isHost = false;
                net.relay = kind === 'relay';
                net.myId = msg.id || (kind === 'relay' ? relayId : p.id);
                net.roomCode = c;
                hostId = msg.hostId || targetId;
                net.peers.clear();
                const roster = Array.isArray(msg.peers) ? msg.peers : [];
                for (const r of roster) {
                  if (r && r.id && r.id !== net.myId) net.peers.set(r.id, { name: cleanName(r.name) });
                }
                startPing();
                for (const [pid, info] of net.peers) emit('join', pid, info.name);
                // 走中继时 WebRTC 用不上了，释放信令连接
                if (kind === 'relay' && peer === p) destroyPeer();
                resolve();
                return;
              }
              case 'reject':
                fail(makeError('rejected', msg.reason || '房主拒绝了加入'));
                return;
              case 'join':
                if (msg.id && msg.id !== net.myId) {
                  const isNew = !net.peers.has(msg.id);
                  net.peers.set(msg.id, { name: cleanName(msg.name) });
                  if (isNew) emit('join', msg.id, cleanName(msg.name));
                }
                return;
              case 'leave':
                if (msg.id && net.peers.delete(msg.id)) emit('leave', msg.id);
                return;
              case 'bye':
                hostGone();
                return;
              default:
                return; // ping 等
            }
          }
          if (!settled) return;
          const fromId = msg.from || hostId;
          emit('message', msg, fromId);
        });

        const gone = (why) => {
          if (!isLive(next)) return;
          stop();
          candidates = candidates.filter((x) => x !== next);
          if (conn === next) { conn = null; hostConn = null; }
          if (kind === 'webrtc' && !settled) retry(why, next);
        };

        next.on('close', () => {
          if (settled && conn !== next) return;
          if (!settled) { gone(makeError('closed', '与房间的连接被关闭')); return; }
          hostGone();
        });
        next.on('error', (e) => {
          if (!isLive(next)) return;
          if (!settled) { gone(makeError('webrtc', ERROR_TEXT.webrtc)); return; }
          hostGone();
        });
        const pc = next.peerConnection;
        if (pc) {
          pc.addEventListener('iceconnectionstatechange', () => {
            if (!isLive(next)) return;
            const st = pc.iceConnectionState;
            if (st === 'failed') {
              if (!settled) gone(makeError('webrtc', ERROR_TEXT.webrtc));
              else hostGone();
            }
          });
        }
      };

      // 直连彻底放弃后，中继就是唯一通道；到这一步还没起来就立刻失败
      const failIfNoChannel = (why) => {
        if (settled) return;
        if (candidates.length) return;
        fail(why);
      };

      // WebRTC 直连：房主不在线、或数据通道在握手前断开，换一条连接再试
      const retry = (why, dead) => {
        if (settled || peer !== p || retryTimer) return;
        if (dead && conn === dead) hostConn = null;
        if (tries >= CONNECT_TRIES || performance.now() - started > JOIN_TIMEOUT - 2000) {
          // WebRTC 走不通就靠中继；中继也还没起来，就同时确保中继已启动
          if (!relayClient) startRelay();
          if (!candidates.length) failIfNoChannel(why);
          return;
        }
        console.warn('[net] join retry', tries, why && why.message);
        retryTimer = setTimeout(() => { retryTimer = 0; dial(); }, RETRY_DELAY);
      };

      const dial = () => {
        if (settled || peer !== p) return;
        tries++;
        let next;
        try {
          next = p.connect(targetId, { reliable: true, serialization: 'json', metadata: { name: myName } });
        } catch (e) {
          retry(makeError('webrtc', ERROR_TEXT.webrtc));
          return;
        }
        if (!next) { retry(makeError('webrtc', ERROR_TEXT.webrtc)); return; }
        hostConn = next;
        attach(next, 'webrtc');
      };

      // 中继通道：WebRTC 直连迟迟打不通（对称 NAT、单位/校园网）时兜底
      const startRelay = () => {
        if (settled || peer !== p || relayClient) return;
        try {
          relayClient = createRelayClient({ code: c, id: relayId });
        } catch (e) { return; }
        relayClient.on('close', () => {
          if (settled && conn === relayClient) hostGone();
          else if (!settled) failIfNoChannel(makeError('relay-down', '中继连接中断，请稍后重试'));
        });
        attach(relayClient, 'relay');
      };

      relayTimer = setTimeout(() => {
        relayTimer = 0;
        if (!settled) startRelay();
      }, RELAY_AFTER);

      p.on('open', () => {
        if (peer !== p || settled) return;
        attachReconnect(p);
        dial();
      });

      p.on('error', (err) => {
        if (peer !== p) return;
        if (!settled) {
          // 房主还没连上信令服务器时 peer-unavailable 是暂时的，重试而不是立刻失败；
          // 中继已经启动时，WebRTC 失败不再让整个加入失败
          if (err && err.type === 'peer-unavailable' && tries < CONNECT_TRIES) { retry(friendly(err)); return; }
          if (relayClient) { console.warn('[net] webrtc unavailable, using relay', err && err.type); return; }
          fail(friendly(err));
          return;
        }
        // 已入房：信令类错误不影响数据通道
        if (err && ['network', 'socket-error', 'socket-closed', 'server-error', 'disconnected', 'peer-unavailable'].includes(err.type)) {
          console.warn('[net] signaling error', err.type);
          return;
        }
        emit('error', friendly(err));
      });
    });
  }

  function hostGone() {
    if (closed || net.isHost || !hostConn) return;
    const conn = hostConn;
    hostConn = null;
    stopPing();
    try { conn.close(); } catch (e) { /* ignore */ }
    const ids = [...net.peers.keys()];
    net.peers.clear();
    for (const id of ids) emit('leave', id);
    emit('error', makeError('host-left', '房主已离开，联机对战结束'));
  }

  // ---------------------------------------------------------------- 发送
  function send(msg, to) {
    if (closed || !msg) return;
    if (net.isHost) {
      if (to != null) {
        const c = conns.get(to);
        if (c) safeSend(c.conn, msg);
      } else {
        for (const [, c] of conns) safeSend(c.conn, msg);
      }
    } else if (hostConn) {
      safeSend(hostConn, msg);
    }
  }

  // ---------------------------------------------------------------- 关闭
  function close() {
    if (net.isHost) {
      for (const [, c] of conns) {
        safeSend(c.conn, { _net: 1, type: 'bye' });
      }
    }
    if (relayHost) { try { relayHost.close(); } catch (e) { /* ignore */ } relayHost = null; }
    closed = true;
    stopPing();
    const toClose = [...conns.values()].map((c) => c.conn);
    if (hostConn) toClose.push(hostConn);
    conns.clear();
    hostConn = null;
    // 给 bye 一点时间发出去
    const p = peer;
    peer = null;
    setTimeout(() => {
      for (const c of toClose) { try { c.close(); } catch (e) { /* ignore */ } }
      if (p) { try { p.destroy(); } catch (e) { /* ignore */ } }
    }, 150);
    net.peers.clear();
    net.isHost = false;
    net.myId = null;
    net.roomCode = null;
    hostId = null;
    if (relayClient) { try { relayClient.close(); } catch (e) { /* ignore */ } relayClient = null; }
  }

  return net;
}
