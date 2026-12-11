// netcfg.js — 联机网络增强插件（不改 net.js / main.js）
// 1) 在 net.js 创建 Peer 之前包装 window.Peer：iceServers = 用户自配 TURN（localStorage 'xiaren.turn'）
//    + 谷歌 STUN + net.js 原有服务器（去重），debug 至少为 1。
// 2) 「联机对战」页加「联机网络设置」面板：TURN 地址 / 用户名 / 密码，保存，测试连接（收集 5 秒候选地址）。
// 3) 联机时右上角显示人数和延迟：自带 nc-ping / nc-pong 消息（relay:false），通过 net.on('message') 多监听器收发。
// 4) 房主离开时，在 main.js 的提示框里补充重连办法和「重新加入」按钮。

const KEY = 'xiaren.turn';
const GOOGLE_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'];
const PING_EVERY = 2000;
const STALE_MISS = 3;            // 连续 3 次 ping 没回应（约 6 秒）算连接不稳
const URL_RE = /^(stuns?|turns?):[^\s,]+$/i;
const TURN_RE = /^turns?:/i;
const COL = { ok: '#6fd18a', warn: '#e8c25a', bad: '#ff6b5a', idle: '#a89f8c' };

function splitUrls(v) {
  const arr = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,，;；]+/);
  return arr.map(s => String(s == null ? '' : s).trim()).filter(Boolean);
}
function hasTurn(s) { return !!s && splitUrls(s.urls).some(u => TURN_RE.test(u)); }
function entryOf(v) {
  const urls = splitUrls(v.urls);
  const e = { urls: urls.length === 1 ? urls[0] : urls };
  if (v.username) e.username = String(v.username);
  if (v.credential) e.credential = String(v.credential);
  return e;
}
// 返回错误文字；空串表示可用
function checkEntry(v) {
  const urls = splitUrls(v.urls);
  if (!urls.length) return '请填写 TURN 地址';
  for (const u of urls) if (!URL_RE.test(u)) return '地址格式不对：' + u + '（应类似 turn:example.com:3478）';
  if (urls.some(u => TURN_RE.test(u)) && (!v.username || !v.credential)) return 'TURN 服务器需要填写用户名和密码';
  if (typeof RTCPeerConnection === 'function') {
    try { const pc = new RTCPeerConnection({ iceServers: [entryOf(v)] }); pc.close(); }
    catch (e) { return '浏览器不接受这个地址：' + ((e && e.message) || e); }
  }
  return '';
}
function hostOf(u) { const m = /^[a-z]+:([^?:\s]+)/i.exec(u || ''); return m ? m[1] : (u || ''); }
function peerjsDefaults() {
  try { const d = window.peerjs && window.peerjs.util && window.peerjs.util.defaultConfig; return d || null; } catch (e) { return null; }
}

// 收集候选地址：最多 ms 毫秒，收集完成会提前结束
function gather(servers, ms) {
  return new Promise(resolve => {
    const out = { host: 0, srflx: 0, relay: 0, errors: [], err: '' };
    let pc = null, done = false, timer = 0;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { if (pc) pc.close(); } catch (e) { /* ignore */ }
      resolve(out);
    };
    try { pc = new RTCPeerConnection({ iceServers: servers }); }
    catch (e) { out.err = (e && e.message) || String(e); finish(); return; }
    pc.onicecandidate = e => {
      if (!e.candidate) { finish(); return; }
      const c = e.candidate;
      const t = c.type || (/ typ (\w+)/.exec(c.candidate || '') || [])[1];
      if (t === 'host') out.host++;
      else if (t === 'srflx' || t === 'prflx') out.srflx++;
      else if (t === 'relay') out.relay++;
    };
    pc.onicecandidateerror = e => { out.errors.push({ code: e.errorCode | 0, url: e.url || '', text: e.errorText || '' }); };
    try { pc.createDataChannel('nc-test'); } catch (e) { /* ignore */ }
    timer = setTimeout(finish, ms);
    pc.createOffer().then(o => pc.setLocalDescription(o)).catch(e => { out.err = (e && e.message) || String(e); finish(); });
  });
}
function turnErr(errors) {
  const e = (errors || []).find(x => TURN_RE.test(x.url || ''));
  if (!e) return '请检查地址、端口、用户名和密码';
  if (e.code === 401 || e.code === 441) return '用户名或密码不对（错误码 ' + e.code + '）';
  if (e.code === 701) return '连不上这个 TURN 服务器，请检查地址、端口或防火墙（错误码 701）';
  return '错误码 ' + e.code + (e.text ? '：' + e.text : '');
}

export default function netcfg(api) {
  const st = {
    wrapped: null, patchTries: 0, live: [], lastOrig: null, cache: { raw: null, val: null },
    net: null, canPing: false, offs: [], rtt: new Map(), lastPing: 0, lastUi: 0, lastRoom: '', roomNet: null,
    el: null, uiKey: '', overlay: null, testing: false,
  };
  const uiSound = () => { try { api.audio.play('ui', { vol: 0.5 }); } catch (e) { /* ignore */ } };

  // ------------------------------------------------ 保存的 TURN
  function readRaw() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function parseRaw(raw) {
    try {
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return null;
      return { urls: splitUrls(o.urls), username: String(o.username || '').trim(), credential: String(o.credential || '').trim() };
    } catch (e) { return null; }
  }
  function loadTurn() {                         // 校验过的 TURN；无效返回 null
    const raw = readRaw();
    if (!raw) return null;
    if (st.cache.raw === raw) return st.cache.val;
    let val = parseRaw(raw);
    if (val && checkEntry(val)) { console.warn('[netcfg] 已保存的 TURN 设置无效，已忽略'); val = null; }
    st.cache = { raw, val };
    return val;
  }

  // ------------------------------------------------ 包装 Peer
  function buildIce(orig) {
    const list = [], seen = new Set();
    const add = s => {
      if (!s || !s.urls) return;
      const urls = splitUrls(s.urls).filter(u => !seen.has(u));
      if (!urls.length) return;
      urls.forEach(u => seen.add(u));
      const e = { urls: urls.length === 1 ? urls[0] : urls };
      if (s.username != null && s.username !== '') e.username = s.username;
      if (s.credential != null && s.credential !== '') e.credential = s.credential;
      list.push(e);
    };
    const user = loadTurn();
    if (user) add(entryOf(user));
    add({ urls: GOOGLE_STUN });
    if (Array.isArray(orig)) orig.forEach(add);
    return list;
  }
  function patchOptions(opts) {
    const o = Object.assign({}, opts || {});
    const cfg = Object.assign({}, o.config || peerjsDefaults() || {});
    const orig = Array.isArray(cfg.iceServers) ? cfg.iceServers.slice() : [];
    st.lastOrig = orig;
    cfg.iceServers = buildIce(orig);
    o.config = cfg;
    o.debug = Math.max(1, Number(o.debug) || 0);
    st.live.push({ cfg, orig });                 // 保存设置时可更新已有 Peer 之后的新连接
    if (st.live.length > 6) st.live.shift();
    return o;
  }
  function patchArgs(args) {
    try {
      const a = Array.from(args);
      const first = a[0];
      if (first && typeof first === 'object' && first.constructor === Object) a[0] = patchOptions(first);
      else a[1] = patchOptions(a[1]);
      return a;
    } catch (e) { console.warn('[netcfg] 调整联机配置失败，使用原设置', e); return args; }
  }
  function ensurePatched() {
    let P;
    try { P = window.Peer; } catch (e) { return; }
    if (typeof P !== 'function' || P === st.wrapped || st.patchTries > 3) return;
    try {
      const proxy = new Proxy(P, {
        construct(target, args, newTarget) { return Reflect.construct(target, patchArgs(args), newTarget); },
      });
      try { window.Peer = proxy; } catch (e) { Object.defineProperty(window, 'Peer', { value: proxy, writable: true, configurable: true }); }
      if (window.Peer === proxy) st.wrapped = proxy; else st.patchTries++;
    } catch (e) { st.patchTries++; console.warn('[netcfg] 无法包装 Peer', e); }
  }
  function applyLive() { for (const lp of st.live) { try { lp.cfg.iceServers = buildIce(lp.orig); } catch (e) { /* ignore */ } } }

  // ------------------------------------------------ 延迟 / 人数
  function unbind() {
    for (const off of st.offs) { try { if (typeof off === 'function') off(); } catch (e) { /* ignore */ } }
    st.offs = []; st.net = null; st.canPing = false; st.rtt.clear(); st.lastPing = 0;
  }
  function bind(net) {
    unbind();
    st.net = net || null;
    if (!net || typeof net.on !== 'function' || typeof net.send !== 'function') return;
    st.canPing = true;
    try {
      st.offs.push(net.on('message', (msg, from) => onMsg(net, msg, from)));
      st.offs.push(net.on('leave', id => st.rtt.delete(id)));
      st.offs.push(net.on('error', err => onNetError(err, net)));
    } catch (e) { console.warn('[netcfg] 监听联机消息失败', e); }
  }
  function onMsg(net, msg, from) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'number') return;
    if (msg.type === 'nc-ping') {
      try { net.send({ type: 'nc-pong', t: msg.t, relay: false }, net.isHost ? from : undefined); } catch (e) { /* ignore */ }
    } else if (msg.type === 'nc-pong') {
      const ms = performance.now() - msg.t;
      if (!(ms >= 0 && ms < 30000)) return;
      const key = net.isHost ? from : 'host';
      if (net.isHost && !(net.peers && net.peers.has(key))) return;
      const r = st.rtt.get(key) || { ms: null, miss: 0 };
      r.ms = r.ms == null ? ms : r.ms * 0.6 + ms * 0.4;
      r.miss = 0;
      st.rtt.set(key, r);
    }
  }
  function tickPing(now) {
    const net = st.net;
    if (!net || !st.canPing || !net.myId) return;
    if (net.roomCode) { st.lastRoom = net.roomCode; st.roomNet = net; }
    if (now - st.lastPing < PING_EVERY) return;
    st.lastPing = now;
    const keys = net.isHost ? [...(net.peers ? net.peers.keys() : [])] : ['host'];
    if (!keys.length) return;
    for (const k of keys) { const r = st.rtt.get(k) || { ms: null, miss: 0 }; r.miss++; st.rtt.set(k, r); }
    try { net.send({ type: 'nc-ping', t: now, relay: false }); } catch (e) { /* ignore */ }
  }
  function lobbyShown() {
    const scr = document.getElementById('scr-online'), lob = document.getElementById('lobby');
    return !!(scr && lob && scr.classList.contains('on') && lob.style.display !== 'none');
  }
  function updateIndicator() {
    const net = st.net, G = api.G || {};
    const show = !!(net && st.canPing && net.myId && ((G.mode === 'online' && G.running) || lobbyShown()));
    if (!show) { if (st.el && st.el.style.display !== 'none') st.el.style.display = 'none'; return; }
    if (!st.el || !st.el.isConnected) {
      const el = document.createElement('div');
      el.id = 'ncPing';
      el.innerHTML = '<i></i><span></span>';
      document.body.appendChild(el);
      st.el = el; st.uiKey = '';
    }
    const peers = net.peers instanceof Map ? net.peers : new Map();
    const keys = net.isHost ? [...peers.keys()] : ['host'];
    let stale = false, worst = -1, measured = 0;
    for (const k of keys) {
      const r = st.rtt.get(k);
      if (!r) continue;
      if (r.miss >= STALE_MISS) stale = true;
      else if (r.ms != null) { measured++; worst = Math.max(worst, r.ms); }
    }
    const base = '联机 ' + (peers.size + 1) + ' 人';
    let text, color;
    if (net.isHost && !keys.length) { text = base + ' · 等待加入'; color = COL.idle; }
    else if (stale) { text = net.isHost ? base + ' · 有人连接不稳' : '与房主连接中断，等待恢复…'; color = COL.bad; }
    else if (!measured) { text = base + ' · 测速中'; color = COL.idle; }
    else {
      const ms = Math.round(worst);
      text = base + ' · ' + (measured > 1 ? '最慢 ' : '') + ms + 'ms';
      color = ms < 80 ? COL.ok : ms < 200 ? COL.warn : COL.bad;
    }
    if (st.el.style.display !== 'flex') st.el.style.display = 'flex';
    const key = text + color;
    if (key === st.uiKey) return;
    st.uiKey = key;
    st.el.firstChild.style.background = color;
    st.el.firstChild.style.color = color;
    st.el.lastChild.textContent = text;
    st.el.lastChild.style.color = color === COL.idle ? '' : color;
  }

  // ------------------------------------------------ 房主离开
  function onNetError(err, net) {
    if (!err || err.code !== 'host-left') return;
    const room = st.roomNet === net ? st.lastRoom : '';
    setTimeout(() => augmentAlert(room, 0), 120);   // main.js 50ms 后弹提示框
  }
  function augmentAlert(room, tries) {
    try {
      let box = null;
      document.querySelectorAll('#ui .screen.overlay.on').forEach(b => { if (/房主已离开/.test(b.textContent || '')) box = b; });
      if (!box) { if (tries < 6) setTimeout(() => augmentAlert(room, tries + 1), 150); return; }
      if (box.querySelector('.nc-extra')) return;
      const panel = box.querySelector('.panel') || box;
      const btns = panel.querySelector('.btns');
      const p = document.createElement('p');
      p.className = 'note nc-extra';
      p.textContent = (room ? '如果只是网络波动，可以点「重新加入」回到原房间；如果房主关闭了房间，' : '')
        + '请让房主重新创建房间，再输入新的房间码加入。经常掉线的话，可以在「联机对战 → 联机网络设置」里配置 TURN 中继。';
      panel.insertBefore(p, btns && btns.parentNode === panel ? btns : null);
      if (room && btns) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = '重新加入 ' + room;
        b.addEventListener('click', () => rejoin(box, room));
        btns.insertBefore(b, btns.firstChild);
      }
    } catch (e) { /* ignore */ }
  }
  function rejoin(box, room) {
    try { box.remove(); } catch (e) { /* ignore */ }
    uiSound();
    try {
      api.show('online');
      const inp = document.getElementById('inCode'), btn = document.getElementById('btnJoin');
      if (inp && btn) { inp.value = room; btn.click(); }
    } catch (e) { console.warn('[netcfg] 重新加入失败', e); }
  }

  // ------------------------------------------------ 联机页按钮 + 设置面板
  function refreshState() {
    const s = document.getElementById('ncState');
    if (!s) return;
    const t = loadTurn();
    s.classList.remove('nc-warn');
    const net = st.net;
    if (net && net.roomCode && !net.isHost) {
      s.textContent = net.relay
        ? '已连上房间：当前走中继通道（延迟略高，但能穿透网络限制）'
        : '已连上房间：当前是 WebRTC 直连';
      return;
    }
    s.textContent = t ? '已配置自定义中继：' + hostOf(t.urls[0]) : '中继：内置两条（直连走不通时自动切换）';
  }
  function onNetErr() {
    const err = document.getElementById('netErr'), btn = document.getElementById('btnNetCfg'), s = document.getElementById('ncState');
    if (!err || !btn) return;
    const need = /WebRTC|防火墙|连接超时|连接被关闭|中继/.test(err.textContent || '');
    btn.classList.toggle('nc-pulse', need);
    if (need && s) { s.textContent = '可能被网络限制挡住了：配置一个 TURN 中继可以多一条通路。'; s.classList.add('nc-warn'); }
    else refreshState();
  }
  function mountEntry() {
    const entry = document.getElementById('onlineEntry');
    if (!entry || document.getElementById('ncEntry')) return;
    const wrap = document.createElement('div');
    wrap.id = 'ncEntry';
    wrap.className = 'nc-entry';
    wrap.innerHTML = '<button type="button" class="tiny" id="btnNetCfg">联机网络设置</button><div class="note" id="ncState"></div>';
    const err = document.getElementById('netErr');
    if (err && err.parentNode === entry) entry.insertBefore(wrap, err.nextSibling); else entry.appendChild(wrap);
    wrap.querySelector('button').addEventListener('click', () => { uiSound(); openPanel(); });
    refreshState();
    if (err && typeof MutationObserver === 'function') new MutationObserver(onNetErr).observe(err, { childList: true, characterData: true, subtree: true });
  }
  function setRes(lines) {
    const box = st.overlay && st.overlay.querySelector('#ncRes');
    if (!box) return;
    box.textContent = '';
    for (const [cls, text] of lines) {
      const d = document.createElement('div');
      d.className = 'nc-' + cls;
      d.textContent = text;
      box.appendChild(d);
    }
  }
  function readForm() {
    const g = sel => { const el = st.overlay && st.overlay.querySelector(sel); return el ? String(el.value || '').trim() : ''; };
    return { urls: splitUrls(g('#ncUrl')), username: g('#ncUser'), credential: g('#ncPass') };
  }
  function closePanel() { if (st.overlay) { try { st.overlay.remove(); } catch (e) { /* ignore */ } } st.overlay = null; }
  function openPanel() {
    closePanel();
    const raw = readRaw();
    const cur = (raw && parseRaw(raw)) || { urls: [], username: '', credential: '' };
    const ov = document.createElement('div');
    ov.id = 'ncOverlay';
    ov.innerHTML = '<div class="panel" role="dialog" aria-label="联机网络设置"><h2>联机网络设置</h2>'
      + '<p class="note">公司网络、校园网或手机热点下连不上好友时，可以填一个 TURN 中继服务器（自建 coturn 或云服务商提供的都行），多个地址用逗号分隔。'
      + '留空则使用公共 STUN 和内置的 openrelay 中继。设置只保存在这台设备的浏览器里。</p>'
      + '<div class="row"><label for="ncUrl">TURN 地址</label><input id="ncUrl" placeholder="turn:example.com:3478" autocomplete="off" spellcheck="false"></div>'
      + '<div class="row"><label for="ncUser">用户名</label><input id="ncUser" autocomplete="off" spellcheck="false"></div>'
      + '<div class="row"><label for="ncPass">密码</label><input id="ncPass" type="password" autocomplete="new-password"></div>'
      + '<div id="ncRes"></div>'
      + '<div class="btns"><button type="button" class="ghost" data-nc="close">关闭</button><button type="button" data-nc="test">测试连接</button><button type="button" class="primary" data-nc="save">保存</button></div></div>';
    document.body.appendChild(ov);
    st.overlay = ov;
    ov.querySelector('#ncUrl').value = cur.urls.join(', ');
    ov.querySelector('#ncUser').value = cur.username;
    ov.querySelector('#ncPass').value = cur.credential;
    ov.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-nc]') : null;
      const act = t && t.getAttribute('data-nc');
      if (!act) return;
      uiSound();
      if (act === 'close') closePanel(); else if (act === 'save') save(); else if (act === 'test') runTest();
    });
    ov.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } });
    setTimeout(() => { try { ov.querySelector('#ncUrl').focus(); } catch (e) { /* ignore */ } }, 30);
  }
  function save() {
    const v = readForm();
    try {
      if (!v.urls.length) {
        localStorage.removeItem(KEY);
        setRes([['ok', '已清除自定义 TURN，联机将使用默认的公共 STUN 和内置中继。']]);
      } else {
        const bad = checkEntry(v);
        if (bad) { setRes([['bad', bad]]); return; }
        localStorage.setItem(KEY, JSON.stringify({ urls: v.urls.length === 1 ? v.urls[0] : v.urls, username: v.username, credential: v.credential }));
        setRes([['ok', '已保存。之后创建或加入房间都会使用这个中继。']]);
      }
    } catch (e) { setRes([['bad', '保存失败：浏览器禁止了本地存储']]); return; }
    applyLive();
    refreshState();
  }
  async function runTest() {
    if (st.testing) return;
    if (typeof RTCPeerConnection !== 'function') { setRes([['bad', '当前浏览器不支持 WebRTC，无法联机']]); return; }
    const v = readForm();
    const servers = [{ urls: GOOGLE_STUN }];
    let userTurn = false;
    if (v.urls.length) {
      const bad = checkEntry(v);
      if (bad) { setRes([['bad', bad]]); return; }
      servers.push(entryOf(v));
      userTurn = v.urls.some(u => TURN_RE.test(u));
    } else {
      const d = peerjsDefaults();
      for (const s of (st.lastOrig || (d && d.iceServers) || [])) if (hasTurn(s)) servers.push(s);
    }
    const testedTurn = servers.some(hasTurn);
    const ov = st.overlay;
    const btn = ov && ov.querySelector('[data-nc="test"]');
    st.testing = true;
    if (btn) btn.disabled = true;
    setRes([['idle', '正在测试，最多 5 秒…']]);
    let r;
    try { r = await gather(servers, 5000); }
    catch (e) { r = { host: 0, srflx: 0, relay: 0, errors: [], err: (e && e.message) || String(e) }; }
    st.testing = false;
    if (btn) btn.disabled = false;
    if (st.overlay !== ov) return;
    const lines = [];
    if (r.err) lines.push(['bad', '测试出错：' + r.err]);
    if (r.relay) lines.push(['ok', '已获得中继（TURN 正常）' + (userTurn ? '' : '，来自内置公共中继')]);
    if (r.srflx) lines.push(['ok', '可直连（STUN 正常）']);
    if (!r.relay && !r.srflx && !r.err) lines.push(['bad', '仅本地网络，跨网络可能连不上']);
    if (testedTurn && !r.relay) lines.push(['warn', userTurn ? '没有拿到中继地址：' + turnErr(r.errors) : '公共中继暂时不可用，遇到严格的网络可能连不上，建议配置自己的 TURN。']);
    else if (!testedTurn) lines.push(['idle', '没有测试中继：填写 TURN 后可以再测一次。']);
    setRes(lines);
  }

  // ------------------------------------------------ 样式 + 启动
  function injectCss() {
    if (document.getElementById('nc-style')) return;
    const s = document.createElement('style');
    s.id = 'nc-style';
    s.textContent = [
      '#ncPing{position:fixed;top:4px;right:24px;z-index:21;display:none;align-items:center;gap:6px;padding:1px 10px;font-size:12px;line-height:18px;color:var(--paper2,#d9ccb0);background:rgba(10,8,6,.6);border:1px solid rgba(216,178,90,.25);border-radius:10px;pointer-events:none;white-space:nowrap;text-shadow:0 1px 2px #000;font-variant-numeric:tabular-nums}',
      'html.touch-ui #ncPing{top:calc(env(safe-area-inset-top,0px) + 20px);right:calc(env(safe-area-inset-right,0px) + 180px)}', // 让开 touch.js 右上角的暂停/战绩/全屏键
      '#ncPing i{width:7px;height:7px;border-radius:50%;background:#a89f8c;box-shadow:0 0 6px currentColor;flex:none}',
      '.nc-entry{display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px}',
      '.nc-entry .note{text-align:center;margin:0;min-height:1.4em}',
      '.nc-entry .note.nc-warn{color:#e8c25a;opacity:1}',
      '#btnNetCfg.nc-pulse{border-color:var(--gold,#d8b25a);color:var(--gold2,#f3d98e);animation:ncPulse 1.2s ease-in-out infinite}',
      '@keyframes ncPulse{50%{box-shadow:0 0 14px rgba(216,178,90,.6)}}',
      '#ncOverlay{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(12,10,8,.55),rgba(5,4,3,.88));backdrop-filter:blur(3px);pointer-events:auto}',
      '#ncOverlay .panel{width:min(480px,94vw)}',
      '#ncOverlay .row>label{width:80px}',
      '#ncOverlay .row input{flex:1;min-width:0;background:rgba(0,0,0,.4);border:1px solid rgba(216,178,90,.35);color:var(--paper,#efe6d2);padding:8px 10px;font-size:16px;font-family:Menlo,monospace;border-radius:2px;outline:none;user-select:text}',
      '#ncOverlay .row input:focus{border-color:var(--gold,#d8b25a)}',
      '#ncRes{min-height:2.8em;margin-top:12px;font-size:14px;line-height:1.7;text-align:center}',
      '#ncRes .nc-ok{color:#6fd18a}#ncRes .nc-warn{color:#e8c25a}#ncRes .nc-bad{color:#ff8a74}#ncRes .nc-idle{color:var(--paper2,#d9ccb0);opacity:.8}',
      '.nc-extra{text-align:center;margin-top:4px}',
    ].join('\n');
    document.head.appendChild(s);
  }
  function sync() {
    try {
      ensurePatched();
      const cur = (api.G && api.G.net) || null;
      if (cur !== st.net) bind(cur);
      if (st.net) tickPing(performance.now());
    } catch (e) { /* never throw */ }
  }

  try { injectCss(); } catch (e) { /* ignore */ }
  try { ensurePatched(); } catch (e) { /* ignore */ }
  try { mountEntry(); } catch (e) { console.warn('[netcfg] 联机页按钮', e); }
  try {
    // 面板打开时 Esc 只关面板（抢在 input.js 的暂停/返回之前）
    window.addEventListener('keydown', e => {
      if (st.overlay && e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closePanel(); }
    }, true);
    document.addEventListener('click', () => { try { ensurePatched(); } catch (e) { /* ignore */ } }, true);
    setInterval(sync, 500);                       // 后台标签页没有 rAF，也要能回 pong
  } catch (e) { /* ignore */ }

  return {
    afterFrame() {
      try {
        const cur = (api.G && api.G.net) || null;
        if (cur !== st.net) bind(cur);
        const now = performance.now();
        if (now - st.lastUi >= 250) { st.lastUi = now; if (st.net) tickPing(now); updateIndicator(); }
      } catch (e) { /* never throw */ }
    },
  };
}
