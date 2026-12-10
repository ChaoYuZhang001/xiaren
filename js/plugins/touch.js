// 触屏操作（手机 / 平板）：左半屏浮动摇杆、右手弧形动作键、右半屏拖动转镜头、右上角暂停 / 战绩 / 全屏，
// 菜单触屏适配，竖屏提示。方向和动作都合成成键盘事件交给 input.js，与键盘走同一条路径
// （气值检查、playerPress 钩子、方向指令招式都能识别）；摇杆另在 playerIntent 里写入模拟量移动。
// ?touch=1 强制开启（鼠标也当手指用，便于桌面调试）；?touch=0 强制关闭。
import * as THREE from 'three';

// 动作 → [KeyboardEvent.code, key]，与 input.js 的 KEYMAP 对应
const KEYS = {
  up: ['KeyW', 'w'], down: ['KeyS', 's'], left: ['KeyA', 'a'], right: ['KeyD', 'd'],
  light: ['KeyJ', 'j'], heavy: ['KeyK', 'k'], jump: ['Space', ' '], dodge: ['ShiftLeft', 'Shift'],
  block: ['KeyF', 'f'], special: ['KeyQ', 'q'], pickup: ['KeyE', 'e'], score: ['Tab', 'Tab'], pause: ['Escape', 'Escape'],
};
const BTNS = [['light', '轻击', 'big'], ['heavy', '重击'], ['dodge', '闪避'], ['jump', '跳'], ['block', '格挡'], ['special', '绝招', 'sp'], ['pickup', '拾取', 'hide']];
// 以「轻击」圆心为原点：角度（0° 向右，90° 向上）、半径档（0 / 1 内圈 / 2 外圈）、尺寸倍数、字号
const LAYOUT = { light: [0, 0, 1.5, 28], dodge: [180, 1, 1, 19], heavy: [135, 1, 1, 19], jump: [90, 1, 1, 21], block: [168, 2, 1.08, 19], special: [102, 2, 1.08, 19], pickup: [135, 2, 1, 18] };
const TOPS = [['pause', '暂停'], ['score', '战绩'], ['fs', '全屏']];
const DEAD = 0.12, FULL = 0.72;  // 摇杆死区、满速位置（占半径比例）
const LOOK_K = 2.2;              // 拖动转镜头：相对鼠标每像素的倍率
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

const CSS = `
html.touch-ui, html.touch-ui body { touch-action: manipulation; overscroll-behavior: none; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
html.touch-ui input, html.touch-ui textarea { -webkit-user-select: text; user-select: text; }
html.touch-ui #lockHint { display: none !important; }
html.touch-ui .panel { max-height: 92vh; max-height: calc(100dvh - 16px); overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; touch-action: pan-y; }
html.touch-ui .menu-side { box-sizing: border-box; max-height: 100vh; max-height: 100dvh; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; touch-action: pan-y; }
html.touch-ui .menu-list button { min-height: 60px; padding: 14px 24px; }
html.touch-ui .btns button, html.touch-ui .row.join button, html.touch-ui .tiny { min-height: 48px; padding: 12px 26px; font-size: 17px; }
html.touch-ui .seg button { min-height: 44px; min-width: 48px; }
html.touch-ui input[type=range] { min-height: 34px; }
html.touch-ui .hud-feed { top: calc(env(safe-area-inset-top, 0px) + 66px); }
html.touch-ui .hud-combo { top: 14vh; right: 38vw; }
html.touch-ui .hud-combo b { font-size: 56px; }
html.touch-ui .hud-combo span { font-size: 22px; }
html:not(.touch-ui) .tc-help { display: none; }
@media (max-height: 520px) {
  html.touch-ui .menu-side { padding-top: 3vh; }
  html.touch-ui .brush.small { font-size: 9vmin; }
  html.touch-ui .menu-list { margin-top: 2vh; gap: 2px; }
  html.touch-ui .menu-list button { min-height: 52px; padding: 8px 20px; }
  html.touch-ui .menu-list button b { font-size: 24px; }
  html.touch-ui .panel { padding: 16px 20px; }
  html.touch-ui .panel h2 { font-size: 28px; margin-bottom: 10px; }
  html.touch-ui .hud-player { transform: scale(.78); transform-origin: 0 0; left: 12px; top: 10px; }
  html.touch-ui .hud-center .ct { font-size: 60px; }
  html.touch-ui .hud-move { font-size: 28px; }
}
.tc-root { position: fixed; inset: 0; z-index: 15; display: none; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; font-family: var(--brush); }
.tc-root.on { display: block; }
.tc-stick { position: absolute; left: 0; top: 0; box-sizing: border-box; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; opacity: .32; transition: opacity .25s;
  background: radial-gradient(circle, rgba(42,36,29,.22) 0, rgba(10,8,6,.55) 72%); border: 2px solid rgba(216,178,90,.62); box-shadow: 0 0 0 5px rgba(0,0,0,.22), inset 0 0 22px rgba(216,178,90,.18); }
.tc-stick.act { opacity: .95; transition: none; }
.tc-stick::before { content: '移动'; position: absolute; left: 50%; top: 100%; transform: translate(-50%, 6px); font-size: 14px; color: rgba(243,217,142,.85); letter-spacing: .3em; text-shadow: 0 1px 2px #000; white-space: nowrap; }
.tc-stick.act::before { display: none; }
.tc-knob { position: absolute; left: 50%; top: 50%; box-sizing: border-box; border-radius: 50%; border: 1px solid rgba(255,240,190,.65);
  background: radial-gradient(circle at 38% 32%, #fff0c0 0, #d8b25a 38%, #8a6424 75%, #4a3410 100%); box-shadow: 0 4px 12px rgba(0,0,0,.6), 0 0 14px rgba(243,217,142,.35); }
.tc-pad { position: absolute; right: env(safe-area-inset-right, 0px); bottom: env(safe-area-inset-bottom, 0px); width: 0; height: 0; }
.tc-b { position: absolute; box-sizing: border-box; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #f3e6c8; letter-spacing: .04em; white-space: nowrap; text-shadow: 0 2px 3px #000;
  background: radial-gradient(circle at 50% 34%, rgba(46,39,31,.78), rgba(10,8,6,.86) 72%); border: 2px solid rgba(216,178,90,.72);
  box-shadow: 0 4px 14px rgba(0,0,0,.5), inset 0 0 0 3px rgba(0,0,0,.35), inset 0 0 16px rgba(216,178,90,.16); transition: transform .08s, opacity .2s; }
.tc-b.big { color: #fff3d8; border-width: 3px; border-color: #d8b25a; background: radial-gradient(circle at 50% 32%, rgba(190,58,46,.9), rgba(110,24,18,.92) 70%); }
.tc-b.sp { background: radial-gradient(circle closest-side, rgba(14,11,8,.88) 80%, transparent 81%), conic-gradient(rgba(243,217,142,.92) calc(var(--qi, 0) * 1%), rgba(60,50,40,.55) 0); }
.tc-b.sp.ready { color: #fff7d6; border-color: #fff0b8; animation: tcglow .8s ease-in-out infinite alternate; }
.tc-b.down, .tc-s.down { transform: scale(.9); border-color: #fff0b8; background: radial-gradient(circle, rgba(216,178,90,.6), rgba(60,44,20,.88)); }
.tc-b.hide { opacity: 0; pointer-events: none; transform: scale(.6); }
@keyframes tcglow { from { box-shadow: 0 0 8px rgba(255,210,120,.5), inset 0 0 10px rgba(255,220,140,.3); } to { box-shadow: 0 0 28px rgba(255,220,140,1), 0 0 6px #fff, inset 0 0 18px rgba(255,230,160,.6); } }
.tc-top { position: absolute; top: calc(env(safe-area-inset-top, 0px) + 8px); right: calc(env(safe-area-inset-right, 0px) + 10px); display: flex; flex-direction: row-reverse; gap: 10px; }
.tc-s { width: 46px; height: 46px; box-sizing: border-box; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; color: #f3e6c8;
  background: rgba(10,8,6,.62); border: 1.5px solid rgba(216,178,90,.6); box-shadow: 0 2px 8px rgba(0,0,0,.45); text-shadow: 0 1px 2px #000; transition: transform .08s; }
.tc-rot { position: fixed; inset: 0; z-index: 60; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center;
  background: radial-gradient(ellipse at center, rgba(24,20,16,.95), rgba(6,5,4,.98)); color: #efe6d2; font-family: var(--brush); touch-action: manipulation; }
.tc-rot.on { display: flex; }
.tc-phone { position: relative; width: 44px; height: 76px; box-sizing: border-box; border: 3px solid #d8b25a; border-radius: 9px; box-shadow: 0 0 18px rgba(216,178,90,.35); animation: tcrot 2.2s ease-in-out infinite; }
.tc-phone::after { content: ''; position: absolute; left: 50%; bottom: 5px; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; background: #d8b25a; }
@keyframes tcrot { 0%, 25% { transform: rotate(0); } 55%, 85% { transform: rotate(-90deg); } 100% { transform: rotate(0); } }
.tc-rt { font-size: 34px; color: #f3d98e; letter-spacing: .3em; margin-top: 12px; }
.tc-rs { font-size: 15px; opacity: .7; letter-spacing: .15em; font-family: var(--serif, serif); }
.tc-rb { display: flex; gap: 14px; margin-top: 10px; }
.tc-rb button { min-height: 46px; padding: 10px 22px; font-size: 17px; letter-spacing: .2em; color: #efe6d2; font-family: inherit; background: rgba(255,255,255,.05); border: 1px solid rgba(216,178,90,.5); border-radius: 2px; }
.tc-rb button.pri { background: linear-gradient(180deg, #b0322a, #7f1c16); border-color: #d8b25a; color: #fff3d8; }
`;

export default function (api) {
  const G = api.G || {};
  let qs; try { qs = new URLSearchParams(location.search); } catch (e) { qs = new URLSearchParams(''); }
  const force = qs.get('touch'), forced = force === '1';
  const mq = q => { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } };
  const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  if (force === '0' || (!hasTouch && !forced)) return {};
  // 手机 / 平板（主指针是手指）一开始就进触屏模式；触屏笔记本等混合设备等第一次触摸再开
  const primary = forced || mq('(pointer: coarse)') || mq('(hover: none)');

  const inp = api.input || {};
  const origReq = typeof inp.requestLock === 'function' ? inp.requestLock : null;
  const origWant = typeof inp.setPointerLockWanted === 'function' ? inp.setPointerLockWanted : null;

  let on = false, vis = false, hinted = false, rotDismissed = false, wasPortrait = false;
  let root = null, stickEl = null, knobEl = null, rotEl = null, lastQi = -1, lastNear = null, rzT = 0;
  const btn = {};
  const holds = new Map();            // pointerId → { a, el }
  const holdN = Object.create(null);  // 动作 → 按住它的手指数
  const stickKeys = new Set();        // 摇杆当前按下的方向
  const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0, R: 60, hx: 0, hy: 0 };
  let look = null;                    // 转镜头的手指 { id, x, y }
  const lookAcc = { x: 0, y: 0 };
  const _fw = new THREE.Vector3(), _rt = new THREE.Vector3();

  // ---------------------------------------------------------------- 合成键盘事件
  function key(type, a) {
    const k = KEYS[a];
    if (!k) return;
    try {
      const ae = document.activeElement;
      if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.blur) ae.blur(); // 否则 input.js 当作在打字而忽略
      (document.body || document).dispatchEvent(new KeyboardEvent(type, { code: k[0], key: k[1], bubbles: true, cancelable: true }));
    } catch (e) { /* 忽略 */ }
  }
  const tap = a => { key('keydown', a); key('keyup', a); };
  function hold(a, down) {
    if (down) { holdN[a] = (holdN[a] || 0) + 1; key('keydown', a); }
    else if (holdN[a] > 0 && --holdN[a] === 0) key('keyup', a);
  }
  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* 不支持 */ } }

  // ---------------------------------------------------------------- 摇杆
  // 摇杆方向同时按成 W/A/S/D（八向，带回滞），方向指令招式能照常识别
  function setStickKeys(nx, ny, m) {
    const want = new Set();
    if (m > (stickKeys.size ? 0.3 : 0.45)) {
      const th = a => stickKeys.has(a) ? 0.25 : 0.42;
      if (nx > th('right')) want.add('right'); else if (nx < -th('left')) want.add('left');
      if (ny > th('up')) want.add('up'); else if (ny < -th('down')) want.add('down');
    }
    for (const a of Array.from(stickKeys)) if (!want.has(a)) { stickKeys.delete(a); key('keyup', a); }
    for (const a of want) if (!stickKeys.has(a)) { stickKeys.add(a); key('keydown', a); }
  }
  function placeStick() {
    if (!stickEl) return;
    stickEl.style.left = stick.ox + 'px'; stickEl.style.top = stick.oy + 'px';
    knobEl.style.transform = 'translate(' + (stick.x * stick.R).toFixed(1) + 'px,' + (stick.y * stick.R).toFixed(1) + 'px)';
  }
  function startStick(id, x, y) {
    stick.id = id; stick.ox = x; stick.oy = y; stick.x = stick.y = 0;
    if (stickEl) stickEl.classList.add('act');
    placeStick();
  }
  function moveStick(x, y) {
    const R = stick.R;
    let dx = x - stick.ox, dy = y - stick.oy, d = Math.hypot(dx, dy);
    if (d > R) { const k = (d - R) / d; stick.ox += dx * k; stick.oy += dy * k; dx = x - stick.ox; dy = y - stick.oy; d = R; } // 底座跟手
    stick.x = dx / R; stick.y = dy / R;
    placeStick();
    if (d > 1e-3) setStickKeys(dx / d, -dy / d, d / R); else setStickKeys(0, 0, 0);
  }
  function endStick() {
    stick.id = null; stick.x = stick.y = 0;
    setStickKeys(0, 0, 0);
    stick.ox = stick.hx; stick.oy = stick.hy;
    if (stickEl) stickEl.classList.remove('act');
    placeStick();
  }

  function releaseAll() {
    for (const [, h] of holds) h.el.classList.remove('down');
    holds.clear();
    for (const a in holdN) if (holdN[a] > 0) { holdN[a] = 0; key('keyup', a); }
    if (stick.id != null || stickKeys.size) endStick();
    look = null; lookAcc.x = lookAcc.y = 0;
  }

  // ---------------------------------------------------------------- 指针事件
  const isFinger = e => e.pointerType === 'touch' || e.pointerType === 'pen' || (forced && e.pointerType === 'mouse' && e.button === 0);
  function onDown(e) {
    if (!isFinger(e)) { if (e.pointerType === 'mouse' && !forced) setOn(false); return; } // 换回鼠标：退出触屏模式
    if (e.cancelable) e.preventDefault();
    const b = e.target && e.target.closest ? e.target.closest('[data-a]') : null;
    if (b && root.contains(b)) {
      if (b.classList.contains('hide')) return;
      const a = b.dataset.a;
      holds.set(e.pointerId, { a, el: b });
      b.classList.add('down');
      if (a !== 'pause' && a !== 'fs') hold(a, true);
      return;
    }
    const x = e.clientX, y = e.clientY;
    if (x < innerWidth * 0.5 && stick.id == null) startStick(e.pointerId, x, y);
    else if (!look) look = { id: e.pointerId, x, y };
  }
  function onMove(e) {
    if (stick.id === e.pointerId) moveStick(e.clientX, e.clientY);
    else if (look && look.id === e.pointerId) {
      lookAcc.x += e.clientX - look.x; lookAcc.y += e.clientY - look.y;
      look.x = e.clientX; look.y = e.clientY;
    } else return;
    if (e.cancelable) e.preventDefault();
  }
  function onUp(e) {
    const id = e.pointerId;
    if (stick.id === id) endStick();
    if (look && look.id === id) look = null;
    const h = holds.get(id);
    if (!h) return;
    holds.delete(id);
    const ok = e.type === 'pointerup';
    if (h.a === 'pause') { if (ok) tap('pause'); }
    else if (h.a === 'fs') { if (ok) goFull(); } // 全屏要在抬手时请求才算用户手势
    else hold(h.a, false);
    if (!(holdN[h.a] > 0)) h.el.classList.remove('down');
  }

  // ---------------------------------------------------------------- 全屏 / 竖屏
  const fsAvail = () => { try { return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled); } catch (e) { return false; } };
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function goFull() {
    try {
      if (isFull()) {
        const ex = document.exitFullscreen || document.webkitExitFullscreen;
        const r = ex && ex.call(document);
        if (r && r.catch) r.catch(() => {});
        return;
      }
      const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) return;
      const lock = () => { try { const o = screen.orientation, r = o && o.lock && o.lock('landscape'); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 不支持锁定方向 */ } };
      const r = req.call(el, { navigationUI: 'hide' });
      if (r && r.then) r.then(lock, () => {}); else setTimeout(lock, 300);
    } catch (e) { /* 不支持全屏 */ }
  }
  function checkRot() {
    if (!rotEl) return;
    const portrait = on && !rotDismissed && innerHeight > innerWidth * 1.1;
    rotEl.classList.toggle('on', portrait);
    // 对局中转成竖屏：先暂停
    if (portrait && !wasPortrait && G.running && !G.over && !G.menuOpen && G.mode !== 'attract') tap('pause');
    wasPortrait = portrait;
  }

  // ---------------------------------------------------------------- 布局
  function layout() {
    if (!root) return;
    const W = innerWidth, H = innerHeight;
    const s = clamp(Math.min(W, H) / 400, 0.72, 1.3);
    const R = stick.R = 60 * s, bd = R * 2 + 18 * s, kd = R * 0.95;
    Object.assign(stickEl.style, { width: bd + 'px', height: bd + 'px' });
    Object.assign(knobEl.style, { width: kd + 'px', height: kd + 'px', marginLeft: -kd / 2 + 'px', marginTop: -kd / 2 + 'px' });
    stick.hx = 36 * s + bd / 2; stick.hy = H - (30 * s + bd / 2);
    if (stick.id == null) { stick.ox = stick.hx; stick.oy = stick.hy; placeStick(); }
    const sm = 64 * s, big = sm * LAYOUT.light[2], c = 22 * s + big / 2;
    const radii = [0, big / 2 + sm / 2 + 20 * s, big / 2 + sm * 1.5 + 34 * s];
    for (const a in LAYOUT) {
      const b = btn[a];
      if (!b) continue;
      const [deg, ring, mul, fs] = LAYOUT[a], t = deg * Math.PI / 180, r = radii[ring], d = sm * mul;
      const cr = c - Math.cos(t) * r, cb = c + Math.sin(t) * r; // 圆心到屏幕右边、下边的距离
      Object.assign(b.style, { width: d + 'px', height: d + 'px', right: (cr - d / 2) + 'px', bottom: (cb - d / 2) + 'px', fontSize: (fs * s) + 'px' });
    }
  }
  function onResize() {
    layout();
    clearTimeout(rzT);
    rzT = setTimeout(() => { layout(); checkRot(); }, 220); // 旋转过程中会有几次中间尺寸，稍等再判断横竖
  }

  // ---------------------------------------------------------------- 开关
  function setVis(v) {
    vis = v;
    if (root) root.classList.toggle('on', v);
    if (!v) releaseAll();
    lastQi = -1; lastNear = null;
  }
  function setOn(v) {
    v = !!v;
    if (v === on) return;
    on = v;
    document.documentElement.classList.toggle('touch-ui', on);
    try {
      if (on) {
        // 放开指针锁；先清掉 main 的标记，免得它把「指针锁丢失」当成玩家按了 Esc 而暂停
        if (origWant && G.running) { G._wantedLock = false; origWant.call(inp, false); }
      } else {
        setVis(false);
        if (origWant && G.running && !G.over && !G.menuOpen) origWant.call(inp, true);
      }
    } catch (e) { /* 忽略 */ }
    checkRot();
  }

  // ---------------------------------------------------------------- DOM
  function mk(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function build() {
    const st = mk('style'); st.id = 'touch-ui-css'; st.textContent = CSS;
    document.head.appendChild(st);
    root = mk('div', 'tc-root'); root.id = 'touchUI';
    stickEl = mk('div', 'tc-stick'); knobEl = mk('div', 'tc-knob');
    stickEl.appendChild(knobEl); root.appendChild(stickEl);
    const pad = mk('div', 'tc-pad'); root.appendChild(pad);
    for (const [a, label, cls] of BTNS) {
      const b = mk('div', 'tc-b' + (cls ? ' ' + cls : ''), label);
      b.dataset.a = a; b.setAttribute('role', 'button'); b.setAttribute('aria-label', label);
      pad.appendChild(b); btn[a] = b;
    }
    const top = mk('div', 'tc-top'); root.appendChild(top);
    for (const [a, label] of TOPS) {
      if (a === 'fs' && !fsAvail()) continue;
      const b = mk('div', 'tc-s', label);
      b.dataset.a = a; b.setAttribute('role', 'button'); b.setAttribute('aria-label', a === 'score' ? '战绩（按住查看）' : label);
      top.appendChild(b); btn[a] = b;
    }
    document.body.appendChild(root);

    rotEl = mk('div', 'tc-rot');
    rotEl.innerHTML = '<div class="tc-phone"></div><div class="tc-rt">请横屏游玩</div><div class="tc-rs">横过手机，双手操作更顺手</div><div class="tc-rb">'
      + (fsAvail() ? '<button type="button" class="pri" data-r="fs">全屏横屏</button>' : '') + '<button type="button" data-r="x">仍要竖屏</button></div>';
    rotEl.addEventListener('click', e => {
      const b = e.target && e.target.closest ? e.target.closest('[data-r]') : null;
      if (!b) return;
      if (b.dataset.r === 'fs') goFull(); else { rotDismissed = true; checkRot(); }
    });
    document.body.appendChild(rotEl);

    root.addEventListener('pointerdown', onDown, { passive: false });
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    const stop = e => { if (e.cancelable) e.preventDefault(); }; // 防止 iOS 滚动、放大镜、双击缩放
    root.addEventListener('touchstart', stop, { passive: false });
    root.addEventListener('touchmove', stop, { passive: false });
    root.addEventListener('contextmenu', stop);
    document.addEventListener('gesturestart', e => { if (on) stop(e); }, { passive: false }); // iOS 双指缩放
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
    document.addEventListener('fullscreenchange', () => { if (btn.fs) btn.fs.textContent = isFull() ? '还原' : '全屏'; onResize(); });
    window.addEventListener('touchstart', () => { if (!on) setOn(true); }, { passive: true, capture: true });
  }
  function addHelp() {
    const cols = document.querySelector('#scr-help .help-cols');
    if (!cols || cols.querySelector('.tc-help')) return;
    const rows = [
      ['左半屏 拖动', '移动（相对镜头），推到底为全速'], ['右半屏 拖动', '转动镜头'],
      ['轻击 · 重击', '攻击，连按接连招'], ['闪避 · 跳', '朝摇杆方向闪避；跳跃'],
      ['格挡（按住）', '防御，看准时机按下可弹反'], ['绝招', '气满 100 后按钮发光，可释放'],
      ['拾取', '靠近地上的兵器时出现'], ['摇杆方向', '等同 W A S D，方向指令招式照样可用'],
      ['右上角', '暂停 · 战绩（按住）· 全屏'],
    ];
    const d = mk('div', 'tc-help');
    d.innerHTML = '<h3>触屏</h3><table class="keys">' + rows.map(r => '<tr><td><kbd>' + r[0] + '</kbd></td><td>' + r[1] + '</td></tr>').join('') + '</table>';
    cols.insertBefore(d, cols.firstChild);
  }

  // ---------------------------------------------------------------- 初始化
  try {
    let m = document.querySelector('meta[name=viewport]');
    if (!m) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
    if (!/user-scalable\s*=\s*no/.test(m.getAttribute('content') || '')) m.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no');
  } catch (e) { /* 忽略 */ }
  // 触屏模式下不请求指针锁定（main 在开局 / 继续时会调用）
  if (origReq) inp.requestLock = function () { if (!on) return origReq.apply(inp, arguments); };
  if (origWant) inp.setPointerLockWanted = function (v) { return origWant.call(inp, on ? false : v); };
  try { build(); } catch (e) { console.warn('[touch] build', e); root = null; }
  try { addHelp(); } catch (e) { /* 没有说明页 */ }
  try { layout(); } catch (e) { /* 忽略 */ }
  if (primary) setOn(true);
  api.touch = { get active() { return on; }, get visible() { return vis; } };

  return {
    playerIntent(p, dt, canControl) {
      if (!on || !vis || !p || !p.intent) return;
      try {
        if (lookAcc.x || lookAcc.y) {
          const sens = +inp.sensitivity || 1, inv = inp.state && inp.state.invertY ? -1 : 1;
          api.rig.look(lookAcc.x * LOOK_K * sens, lookAcc.y * LOOK_K * 0.8 * sens * inv);
          lookAcc.x = lookAcc.y = 0;
        }
        if (!canControl) return;
        if (stick.id != null) {
          const mv = p.intent.move, m0 = Math.hypot(stick.x, stick.y);
          if (m0 <= DEAD) mv.set(0, 0, 0);
          else {
            const m = Math.min(1, (m0 - DEAD) / (FULL - DEAD));
            api.rig.forward(_fw); api.rig.right(_rt);
            mv.set(0, 0, 0).addScaledVector(_fw, (-stick.y / m0) * m).addScaledVector(_rt, (stick.x / m0) * m);
            if (mv.lengthSq() > 1) mv.normalize();
          }
        }
        if (holdN.block > 0) p.intent.block = true;
      } catch (e) { /* 忽略 */ }
    },
    afterFrame() {
      if (!on || !root) return;
      try {
        const show = !!(G.running && !G.paused && !G.menuOpen && !G.over && G.mode && G.mode !== 'attract');
        if (show !== vis) setVis(show);
        lookAcc.x = lookAcc.y = 0; // 本帧没被 playerIntent 用掉的拖动量（例如没有玩家角色）直接丢弃
        if (!vis) return;
        const p = G.player;
        const q = p ? Math.floor(clamp(p.qi || 0, 0, 100)) : 0;
        if (q !== lastQi && btn.special) { lastQi = q; btn.special.style.setProperty('--qi', q); btn.special.classList.toggle('ready', q >= 100); }
        let near = false;
        if (p && p.alive && G.pickups && G.pickups.nearest) { try { near = !!G.pickups.nearest(p.pos, 1.5); } catch (e) { near = false; } }
        if (near !== lastNear && btn.pickup) { lastNear = near; btn.pickup.classList.toggle('hide', !near); }
      } catch (e) { /* 不影响主循环 */ }
    },
    matchStart() {
      try {
        releaseAll();
        if (on && !hinted) { hinted = true; api.hud.hint('左半屏拖动移动 · 右半屏拖动转镜头 · 按住格挡防御', 4); }
      } catch (e) { /* 忽略 */ }
    },
    matchEnd() { try { releaseAll(); } catch (e) { /* 忽略 */ } },
    hit(att, vic, info, res) {
      if (!on || !vic || vic !== G.player || !res) return;
      if (res.type === 'hit') buzz(res.killed ? 60 : 18);
      else if (res.type === 'guardBreak') buzz(40);
    },
  };
}
