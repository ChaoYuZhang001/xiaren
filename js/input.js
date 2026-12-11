// 键鼠 + 手柄输入。产生“意图”：移动向量（屏幕/镜头相对）、带缓冲的按键事件、按住状态。
const BUFFER = 0.2;

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyJ: 'light', KeyK: 'heavy', Space: 'jump', ShiftLeft: 'dodge', ShiftRight: 'dodge',
  KeyF: 'block', KeyL: 'block', KeyQ: 'special', KeyE: 'pickup', Tab: 'score', Escape: 'pause',
  KeyG: 'swap', KeyH: 'drop',
};

export function createInput(canvas) {
  const held = new Set();       // 当前按住的动作（键盘/鼠标）
  const padHeld = new Set();    // 手柄按住
  const buf = new Map();        // 动作 -> 剩余缓冲时间
  const listeners = { pause: [], score: [] };
  let mdx = 0, mdy = 0;
  let wantLock = false;
  const st = { enabled: true, sensitivity: 1, invertY: false };

  function press(a) {
    if (!a) return;
    buf.set(a, BUFFER);
    if (a === 'pause') listeners.pause.forEach(f => f());
  }
  const isTyping = () => {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  };

  window.addEventListener('keydown', e => {
    if (isTyping() && e.code !== 'Escape') return;
    const a = KEYMAP[e.code];
    if (wantLock && (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
    if (!a) return;
    if (e.repeat) return;
    held.add(a);
    press(a);
  });
  window.addEventListener('keyup', e => {
    const a = KEYMAP[e.code];
    if (a) held.delete(a);
  });
  window.addEventListener('blur', () => { held.clear(); padHeld.clear(); });

  const mouseAct = b => b === 0 ? 'light' : b === 2 ? 'heavy' : b === 1 ? 'block' : null;
  canvas.addEventListener('mousedown', e => {
    if (!st.enabled) return;
    if (wantLock && document.pointerLockElement !== canvas) {
      requestLock();
      return; // 首次点击只锁定指针
    }
    const a = mouseAct(e.button);
    if (a) { held.add('m_' + a); press(a); }
    if (e.button === 1) e.preventDefault();
  });
  window.addEventListener('mouseup', e => {
    const a = mouseAct(e.button);
    if (a) held.delete('m_' + a);
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas) { mdx += e.movementX || 0; mdy += e.movementY || 0; }
  });
  document.addEventListener('pointerlockchange', () => {
    // 指针锁丢失（玩家按 Esc）由浏览器处理；游戏层通过 locked() 查询
    if (document.pointerLockElement !== canvas) { held.delete('m_light'); held.delete('m_heavy'); held.delete('m_block'); }
  });

  function requestLock() {
    try {
      const p = canvas.requestPointerLock && canvas.requestPointerLock({ unadjustedMovement: false });
      if (p && p.catch) p.catch(() => { try { canvas.requestPointerLock(); } catch (_) {} });
    } catch (_) { try { canvas.requestPointerLock(); } catch (__) {} }
  }

  // ---- 手柄 ----
  let padPrev = [];
  const pad = { lx: 0, ly: 0, rx: 0, ry: 0, connected: false };
  const dz = v => Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82;
  function pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    pad.connected = !!gp;
    if (!gp) { padHeld.clear(); pad.lx = pad.ly = pad.rx = pad.ry = 0; return; }
    pad.lx = dz(gp.axes[0] || 0); pad.ly = dz(gp.axes[1] || 0);
    pad.rx = dz(gp.axes[2] || 0); pad.ry = dz(gp.axes[3] || 0);
    const b = i => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
    const cur = [];
    for (let i = 0; i < gp.buttons.length; i++) cur[i] = b(i);
    const edge = i => cur[i] && !padPrev[i];
    // 标准布局: 0=A 1=B 2=X 3=Y 4=LB 5=RB 6=LT 7=RT 8=Back 9=Start
    if (edge(0)) press('jump');
    if (edge(2)) press('light');
    if (edge(3)) press('heavy');
    if (edge(1)) press('dodge');
    if (edge(7) || (cur[4] && cur[5] && (edge(4) || edge(5)))) press('special');
    if (edge(5) && !cur[4]) press('block');
    if (edge(6)) press('pickup');
    // LB 单独按：切换主/副兵器。LB+RB 是绝招，所以这里要排除同时按着 RB 的情况
    if (edge(4) && !cur[5]) press('swap');
    if (edge(9)) press('pause');
    if (edge(8)) press('score');
    padHeld.clear();
    if (cur[5] && !cur[4]) padHeld.add('block');
    if (cur[8]) padHeld.add('score');
    padPrev = cur;
  }

  return {
    get state() { return st; },
    set enabled(v) { st.enabled = v; if (!v) { held.clear(); buf.clear(); } },
    get enabled() { return st.enabled; },
    set sensitivity(v) { st.sensitivity = v; },
    get sensitivity() { return st.sensitivity; },
    pad,
    // 每帧调用一次（在读取之前）
    update(dt) {
      pollPad();
      for (const [k, v] of buf) { const n = v - dt; if (n <= 0) buf.delete(k); else buf.set(k, n); }
    },
    // 屏幕相对移动：x = 右, y = 前
    moveAxis() {
      if (!st.enabled) return { x: 0, y: 0 };
      let x = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
      let y = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0);
      x += pad.lx; y -= pad.ly;
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      return { x, y };
    },
    held(a) {
      if (!st.enabled) return false;
      return held.has(a) || held.has('m_' + a) || padHeld.has(a);
    },
    pressed(a) { return st.enabled && buf.has(a); },
    consume(a) { const h = st.enabled && buf.has(a); buf.delete(a); return h; },
    clearBuffer() { buf.clear(); },
    // 返回并清零鼠标位移（像素），手柄右摇杆折算
    lookDelta(dt) {
      let x = mdx, y = mdy; mdx = mdy = 0;
      if (!st.enabled) return { x: 0, y: 0 };
      x += pad.rx * 900 * dt; y += pad.ry * 600 * dt;
      return { x: x * st.sensitivity, y: y * st.sensitivity * (st.invertY ? -1 : 1) };
    },
    setPointerLockWanted(v) {
      wantLock = v;
      if (!v && document.pointerLockElement) document.exitPointerLock();
    },
    requestLock,
    locked() { return document.pointerLockElement === canvas; },
    onPause(fn) { listeners.pause.push(fn); },
  };
}
