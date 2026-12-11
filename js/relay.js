// js/relay.js — 联机兜底中继：用公共 MQTT（WebSocket）转发房间消息
// 当双方网络打不通 WebRTC 直连（对称 NAT、单位/校园网、运营商 CGNAT）时，
// 走普通 443 端口的 WebSocket 中继，保证“加入房间”这一步必定能成功。
//
// 星形拓扑沿用 net.js 的约定：客户端只和房主通信，房主负责转发。
//   up   : xr1/<房间码>/u   客户端 → 房主
//   down : xr1/<房间码>/d   房主 → 客户端
// 消息体 { f: 发送者id, t: 目标id|null, m: 原始消息 }
// 房主用 conn.peer 记住每个客户端的 id，send(msg) 就发布一条 t=该 id 的消息。

import { createMqtt } from './mqtt.js';

const BROKERS = [
  'wss://broker-cn.emqx.io:8084/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.emqx.io:8083/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const NS = 'xr1';
const upTopic = (code) => NS + '/' + code + '/u';
const downTopic = (code) => NS + '/' + code + '/d';

function randSuffix() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  if (globalThis.crypto && crypto.getRandomValues) {
    const b = new Uint8Array(6);
    crypto.getRandomValues(b);
    for (const v of b) s += chars[v % chars.length];
  } else {
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

function parse(text) {
  try {
    const o = JSON.parse(text);
    return o && typeof o === 'object' && o.m ? o : null;
  } catch (e) { return null; }
}

// 房主侧：订阅 up，收到陌生 id 的消息就造一个「连接」交回给 net.js
export function createRelayHost({ code, id, onConn }) {
  const down = downTopic(code);
  const conns = new Map();
  const mq = createMqtt({ urls: BROKERS, clientId: 'xh' + randSuffix() });
  let closed = false;

  const publish = (to, msg) => {
    if (closed) return;
    mq.publish(down, JSON.stringify({ f: id, t: to || null, m: msg }));
  };

  function makeConn(fid) {
    const h = { data: [], close: [], error: [] };
    let dead = false;
    return {
      peer: fid,
      open: true,
      isRelay: true,
      send(msg) { if (!dead) publish(fid, msg); },
      close() {
        if (dead) return;
        dead = true;
        conns.delete(fid);
        publish(fid, { _net: 1, type: 'bye' });
        for (const fn of h.close.slice()) { try { fn(); } catch (e) { /* ignore */ } }
      },
      on(type, fn) { if (h[type]) h[type].push(fn); },
      onData(msg) { for (const fn of h.data.slice()) { try { fn(msg); } catch (e) { console.error('[relay] data', e); } } },
    };
  }

  mq.on('message', (topic, text) => {
    if (closed) return;
    const pkt = parse(text);
    if (!pkt || !pkt.f || pkt.f === id) return;
    let c = conns.get(pkt.f);
    if (!c) {
      c = makeConn(pkt.f);
      conns.set(pkt.f, c);
      try { onConn(c); } catch (e) { console.error('[relay] onConn', e); }
    }
    c.onData(pkt.m);
  });
  mq.on('open', () => mq.subscribe(upTopic(code)));
  mq.subscribe(upTopic(code));

  return {
    close() {
      closed = true;
      for (const c of [...conns.values()]) { try { c.send({ _net: 1, type: 'bye' }); } catch (e) { /* ignore */ } }
      conns.clear();
      mq.close();
    },
  };
}

// 客户端侧：返回一个和 PeerJS DataConnection 用法一致的对象（on('open'|'data'|'close') / send / close）
export function createRelayClient({ code, id }) {
  const mq = createMqtt({ urls: BROKERS, clientId: 'xc' + randSuffix() });
  const h = { open: [], data: [], close: [], error: [] };
  let opened = false;
  let dead = false;

  const conn = {
    peer: '',
    open: false,
    isRelay: true,
    send(msg) { if (!dead && opened) mq.publish(upTopic(code), JSON.stringify({ f: id, t: null, m: msg })); },
    close() {
      if (dead) return;
      dead = true;
      conn.open = false;
      mq.close();
      for (const fn of h.close.slice()) { try { fn(); } catch (e) { /* ignore */ } }
    },
    on(type, fn) { if (h[type]) h[type].push(fn); },
  };

  mq.on('message', (topic, text) => {
    if (dead) return;
    const pkt = parse(text);
    if (!pkt || pkt.f === id) return;
    if (pkt.t && pkt.t !== id) return;
    for (const fn of h.data.slice()) { try { fn(pkt.m); } catch (e) { console.error('[relay] data', e); } }
  });
  const markOpen = () => {
    if (opened || dead) return;
    opened = true;
    // SUBACK 没专门等，留一点时间让订阅生效；hello 会每秒重发，丢了也能补
    setTimeout(() => {
      if (dead) return;
      conn.open = true;
      for (const fn of h.open.slice()) { try { fn(); } catch (e) { /* ignore */ } }
    }, 400);
  };
  mq.on('open', () => { mq.subscribe(downTopic(code)); markOpen(); });
  mq.subscribe(downTopic(code));

  return conn;
}
