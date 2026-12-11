// js/mqtt.js — 极简 MQTT 3.1.1 over WebSocket 客户端（QoS 0）
// 只实现联机兜底中继需要的子集：CONNECT / SUBSCRIBE / PUBLISH / PINGREQ，断线自动重连。
// 不依赖任何外部库；公共 broker 地址由调用方传入，自动轮换。

const enc = new TextEncoder();
const dec = new TextDecoder();

function varint(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return out;
}

function utf8(s) {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 0xff, ...b];
}

function packet(header, ...parts) {
  const body = [];
  for (const p of parts) for (const v of p) body.push(v);
  return new Uint8Array([header, ...varint(body.length), ...body]);
}

const pktConnect = (id, keepalive) => packet(0x10, utf8('MQTT'), [4, 0x02, keepalive >> 8, keepalive & 0xff], utf8(id));
const pktSub = (pid, topic) => packet(0x82, [pid >> 8, pid & 0xff], utf8(topic), [0]);
const pktPub = (topic, text) => packet(0x30, utf8(topic), enc.encode(text));
const pktPing = () => new Uint8Array([0xc0, 0x00]);

const MAX_PACKET = 1 << 20;

export function createMqtt({ urls, clientId, keepalive = 45 }) {
  const subs = new Set();
  const listeners = { message: [], open: [], close: [] };
  let ws = null;
  let alive = false;
  let closed = false;
  let urlIdx = 0;
  let backoff = 800;
  let pingTimer = 0;
  let retryTimer = 0;
  let openTimer = 0;
  let packetId = 1;
  let buf = new Uint8Array(0);

  const mqtt = { on, publish, subscribe, close, isOpen: () => alive && !closed, state: () => (closed ? 'closed' : alive ? 'open' : 'connecting') };

  function emit(type, ...args) {
    const arr = listeners[type];
    if (!arr) return;
    for (const fn of arr.slice()) {
      try { fn(...args); } catch (e) { console.error('[mqtt] listener', e); }
    }
  }

  function on(type, fn) {
    if (!listeners[type]) listeners[type] = [];
    listeners[type].push(fn);
  }

  function onFrame(head, body) {
    const type = head >> 4;
    if (type === 3) {
      if (body.length < 2) return;
      const n = (body[0] << 8) | body[1];
      if (body.length < 2 + n) return;
      emit('message', dec.decode(body.subarray(2, 2 + n)), dec.decode(body.subarray(2 + n)));
    } else if (type === 2) {
      if (body.length >= 2 && body[1] === 0) opened();
      else { try { if (ws) ws.close(); } catch (e) { /* ignore */ } }
    }
  }

  function feed(chunk) {
    const merged = new Uint8Array(buf.length + chunk.length);
    merged.set(buf, 0);
    merged.set(chunk, buf.length);
    buf = merged;
    let off = 0;
    for (;;) {
      if (buf.length - off < 2) break;
      const head = buf[off];
      let rem = 0;
      let mult = 1;
      let i = off + 1;
      let ok = false;
      for (let k = 0; k < 4; k++) {
        if (i >= buf.length) break;
        const b = buf[i++];
        rem += (b & 0x7f) * mult;
        mult *= 128;
        if (!(b & 0x80)) { ok = true; break; }
      }
      if (!ok) break;
      if (rem > MAX_PACKET) { buf = new Uint8Array(0); return; }
      if (buf.length - i < rem) break;
      const body = buf.subarray(i, i + rem);
      off = i + rem;
      try { onFrame(head, body); } catch (e) { console.warn('[mqtt] frame', e); }
    }
    buf = buf.slice(off);
  }

  function opened() {
    if (alive || closed) return;
    alive = true;
    backoff = 800;
    clearTimeout(openTimer);
    for (const topic of subs) send(pktSub(nextId(), topic));
    pingTimer = setInterval(() => send(pktPing()), Math.max(15, keepalive / 2) * 1000);
    emit('open');
  }

  function nextId() {
    packetId = (packetId % 65535) + 1;
    return packetId;
  }

  function send(bytes) {
    if (!ws || !alive && bytes[0] !== 0x10) return false;
    try { ws.send(bytes); return true; } catch (e) { return false; }
  }

  function schedule() {
    if (closed || retryTimer) return;
    urlIdx++;
    retryTimer = setTimeout(() => {
      retryTimer = 0;
      connect();
    }, backoff);
    backoff = Math.min(backoff * 2, 8000);
  }

  function connect() {
    if (closed || ws) return;
    const url = urls[urlIdx % urls.length];
    let sock;
    try { sock = new WebSocket(url, 'mqtt'); } catch (e) { schedule(); return; }
    sock.binaryType = 'arraybuffer';
    ws = sock;
    openTimer = setTimeout(() => {
      if (ws === sock && !alive) { try { sock.close(); } catch (e) { /* ignore */ } }
    }, 9000);
    sock.onopen = () => {
      if (ws !== sock) return;
      try { sock.send(pktConnect(clientId, keepalive)); } catch (e) { try { sock.close(); } catch (e2) { /* ignore */ } }
    };
    sock.onmessage = (ev) => {
      if (ws !== sock) return;
      const d = ev.data;
      if (d instanceof ArrayBuffer) { feed(new Uint8Array(d)); return; }
      if (d && typeof d.arrayBuffer === 'function') {
        d.arrayBuffer().then((b) => { if (ws === sock) feed(new Uint8Array(b)); }, () => {});
      }
    };
    sock.onerror = () => { /* onclose 会接着触发 */ };
    sock.onclose = () => {
      clearTimeout(openTimer);
      if (ws !== sock) return;
      ws = null;
      const was = alive;
      alive = false;
      if (pingTimer) { clearInterval(pingTimer); pingTimer = 0; }
      if (was) emit('close');
      schedule();
    };
  }

  function publish(topic, text) {
    if (!alive) return false;
    return send(pktPub(topic, text));
  }

  function subscribe(topic) {
    if (!topic || subs.has(topic)) return;
    subs.add(topic);
    if (alive) send(pktSub(nextId(), topic));
  }

  function close() {
    closed = true;
    clearTimeout(retryTimer);
    clearTimeout(openTimer);
    if (pingTimer) { clearInterval(pingTimer); pingTimer = 0; }
    const s = ws;
    ws = null;
    alive = false;
    if (s) { try { s.close(); } catch (e) { /* ignore */ } }
  }

  connect();
  return mqtt;
}
