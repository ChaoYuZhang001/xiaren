// 调试浮层插件：网址加 ?debug=1 或按 F9 打开左上角的半透明面板。
// 只读 G / renderer / camera，不改战斗、网络和存档。
// F3 的性能浮层（perf.js）在左下角，阴影跟随、自适应分辨率那套它已经做了，这里不重复，只做一屏状态快照。
// 文本每 0.4 秒整串拼一次，和上次相同就不写 textContent，避免无谓的排版。

const REFRESH = 0.4;    // 刷新间隔（秒）
const MAX_ROWS = 8;     // 其他角色最多列几行
const Z_INDEX = 64;     // 高于 HUD(10) 和菜单(20)，调试面板要始终看得见
const QNAME = ['低', '中', '高'];

export default function insight(api) {
  if (!api) return {};
  const G = api.G, renderer = api.renderer, camera = api.camera;
  if (!G || !renderer) return {};

  const st = { on: false, el: null, last: '', timer: 0 };

  // ---------------------------------------------------------------- 绘制统计
  // 后处理插件（look.js）一帧里会调好几次 render()，autoReset 开着时每次渲染开头都清零，
  // 单看 info.render 只剩最后一趟（OutputPass 的一个全屏 quad）。
  // 所以套一层 render，一趟一趟地累加：
  //  · autoReset 开：three 在每次 render 开头清零，调用后的值就是这一趟的量；
  //  · autoReset 关（F3 浮层会这么做，它每帧自己 reset）：取调用前后的差；
  //    差为负说明这期间有人清零过，那“后”就是这一趟自己的量。
  // 累加器挂在 renderer 上，插件重复初始化也只包一层。
  let acc = renderer.__insightAcc;
  if (!acc || typeof acc !== 'object') {
    acc = { on: false, calls: 0, tris: 0, frames: 0, pending: false, wrapped: false };
    renderer.__insightAcc = acc;
  }
  const info = renderer.info || null;
  if (info && typeof renderer.render === 'function' && !acc.wrapped) {
    try {
      const orig = renderer.render;
      renderer.render = function () {
        if (!acc.on) return orig.apply(this, arguments);
        let c0 = 0, t0 = 0, r = info.render;
        try { c0 = (r && r.calls) || 0; t0 = (r && r.triangles) || 0; } catch (e) { /* ignore */ }
        const ret = orig.apply(this, arguments);
        try {
          r = info.render;
          const c = (r && r.calls) || 0, t = (r && r.triangles) || 0;
          // autoReset 开时 three 已在开头清零，后值即本趟；关时取差值，变小说明被人清过
          acc.calls += (info.autoReset || c < c0) ? c : (c - c0);
          acc.tris += (info.autoReset || t < t0) ? t : (t - t0);
          acc.pending = true;   // 本帧有过绘制，afterFrame 里才记帧数
        } catch (e) { /* 统计出错不影响画面 */ }
        return ret;
      };
      acc.wrapped = true;
    } catch (e) { acc.wrapped = false; }
  }

  // ---------------------------------------------------------------- 小工具
  const f2 = v => (typeof v === 'number' && isFinite(v) ? v.toFixed(2) : '-');
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : d);
  const fmtN = n => (!isFinite(n) ? '-' : n >= 1e4 ? (n / 1e4).toFixed(1) + '万' : String(Math.round(n)));
  const clock = t => {
    const s = Math.max(0, Math.floor(typeof t === 'number' && isFinite(t) ? t : 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };

  function mapText() {
    const w = G.world;
    if (w && w.name) return w.name + ' (' + (w.id || G.mapId || '?') + ')';
    const id = G.mapId;
    if (!id) return '-';
    const list = api.MAPS || [];
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i].name + ' (' + id + ')';
    return id;
  }
  function netText() {
    const n = G.net;
    if (!n) return '联机 未连接';
    const peers = n.peers && typeof n.peers.size === 'number' ? n.peers.size : 0;
    return '联机 房号 ' + (n.roomCode || '-') + ' · ' + (n.isHost ? '房主' : '成员') +
      ' · ' + (n.relay ? '中继' : '直连') + ' · 同伴 ' + peers + ' · id ' + (n.myId || '-');
  }
  const wname = f => ((f.weaponInfo && f.weaponInfo.name) || f.weapon || '-');
  const mvText = f => (f.move ? (f.move.name || f.moveId || '出招') : '-');

  // ---------------------------------------------------------------- 样式与节点
  function injectCss() {
    if (document.getElementById('insightCss')) return;
    const s = document.createElement('style');
    s.id = 'insightCss';
    s.textContent = [
      '#insight{position:fixed;left:8px;top:8px;z-index:' + Z_INDEX + ';pointer-events:none;',
      'user-select:none;-webkit-user-select:none;white-space:pre;overflow:hidden;',
      'max-width:calc(100vw - 16px);padding:6px 10px;border-radius:3px;',
      "font:12px/1.45 Menlo,Consolas,'Courier New',monospace;",
      'color:#dbe7f2;background:rgba(9,11,14,.62);border:1px solid rgba(130,180,220,.16);',
      'text-shadow:0 1px 1px rgba(0,0,0,.9)}',
    ].join('');
    document.head.appendChild(s);
  }
  function ensureEl() {
    if (st.el && st.el.parentNode) return st.el;
    injectCss();
    const d = document.createElement('div');
    d.id = 'insight';
    document.body.appendChild(d);
    st.el = d;
    st.last = '';
    return d;
  }

  // ---------------------------------------------------------------- 拼文本
  function build() {
    const L = [];
    const q = api.settings ? api.settings.quality : -1;
    let pr = '-';
    try { pr = renderer.getPixelRatio().toFixed(2); } catch (e) { /* ignore */ }
    const fps = typeof G.fps === 'number' ? G.fps : null;

    L.push('调试浮层 [F9]');
    L.push('fps ' + (fps == null ? '-' : fps) + ' · 画质 ' + (QNAME[q] || '-') + '(' + q + ') · 像素比 ' + pr);

    // 窗口里还没有绘制过时用上一窗口的平均值，再没有就用渲染器当前值
    let calls = 0, tris = 0;
    const drawn = acc.wrapped ? acc.drawn : 0;
    if (drawn > 0) { calls = acc.calls / drawn; tris = acc.tris / drawn; }
    else if (typeof acc.lastCalls === 'number') { calls = acc.lastCalls; tris = acc.lastTris; }
    else if (info && info.render) { calls = info.render.calls || 0; tris = info.render.triangles || 0; }
    L.push('绘制 ' + fmtN(calls) + ' · 三角 ' + fmtN(tris) + ' · 几何 ' + num(info && info.memory && info.memory.geometries, 0) +
      ' · 纹理 ' + num(info && info.memory && info.memory.textures, 0) + ' · 程序 ' +
      (info && info.programs ? info.programs.length : 0));

    L.push('模式 ' + (G.mode || '-') + ' · running ' + (G.running ? '1' : '0') + ' · paused ' + (G.paused ? '1' : '0'));
    L.push('地图 ' + mapText() + ' · 对局 ' + clock(G.matchT));

    const p = G.player;
    if (!p) L.push('玩家 -');
    else {
      const pos = p.pos || {};
      L.push('玩家 ' + (p.name || p.id || '-') + ' · pos ' + f2(pos.x) + ', ' + f2(pos.y) + ', ' + f2(pos.z) + ' · ry ' + f2(p.ry));
      L.push('  hp ' + num(p.hp, 0) + '/' + num(p.maxHp, 100) + ' · 气 ' + num(p.qi, 0) + ' · ' +
        (p.state || '-') + ' · ' + wname(p) + ' · ' + mvText(p));
    }

    const others = [];
    for (const f of G.fighters || []) if (f && f !== p) others.push(f);
    L.push('其他 ' + others.length + ' 人' + (others.length > MAX_ROWS ? '（只列前 ' + MAX_ROWS + '）' : ''));
    for (const f of others.slice(0, MAX_ROWS)) {
      L.push('  ' + (f.name || f.id || '-') + ' · hp ' + num(f.hp, 0) + ' · ' + (f.state || '-'));
    }

    L.push(netText());

    const cp = camera && camera.position ? camera.position : null;
    L.push('镜头 ' + (cp ? f2(cp.x) + ', ' + f2(cp.y) + ', ' + f2(cp.z) : '-') +
      ' · 帧时 ' + (fps && fps > 0 ? (1000 / fps).toFixed(1) + 'ms' : '-'));
    return L.join('\n');
  }

  function refresh() {
    const d = ensureEl();
    const txt = build();
    if (txt !== st.last) { d.textContent = txt; st.last = txt; }
    if (acc.drawn > 0) { acc.lastCalls = acc.calls / acc.drawn; acc.lastTris = acc.tris / acc.drawn; }
    acc.calls = 0; acc.tris = 0; acc.frames = 0; acc.drawn = 0;
  }

  // ---------------------------------------------------------------- 开关
  function setOn(on) {
    const next = !!on;
    if (next === st.on) return st.on;
    st.on = next;
    acc.on = next;
    if (next) {
      acc.calls = 0; acc.tris = 0; acc.frames = 0; acc.drawn = 0; acc.pending = false;
      ensureEl().style.display = '';
      try { refresh(); } catch (e) { /* ignore */ }
      st.timer = 0;   // 打开时已经画过一版，下一次按正常节奏等 0.4 秒
    } else if (st.el) {
      st.el.style.display = 'none';
    }
    return st.on;
  }
  function toggle(on) { return setOn(typeof on === 'boolean' ? on : !st.on); }

  try {
    window.addEventListener('keydown', e => {
      if (e.code !== 'F9' && e.key !== 'F9') return;
      if (!e.repeat) toggle();
    }, true);
  } catch (e) { /* ignore */ }

  // visible 用读写属性，自动化测试既能查也能设
  try {
    const handle = { toggle };
    Object.defineProperty(handle, 'visible', {
      enumerable: true,
      get() { return st.on; },
      set(v) { setOn(v); },
    });
    window.__insight = handle;
  } catch (e) { /* ignore */ }

  try { if (new URLSearchParams(location.search).get('debug') === '1') setOn(true); } catch (e) { /* ignore */ }

  return {
    afterFrame(realDt) {
      try {
        if (!st.on) return;
        // 只有本帧真的画过才记一帧，暂停/切后台不插 render 的帧不拉低平均值
        if (acc.pending) { acc.frames++; acc.drawn++; acc.pending = false; }
        else acc.frames++;
        st.timer += typeof realDt === 'number' && realDt > 0 && realDt < 2 ? realDt : 0.016;
        if (st.timer < REFRESH) return;
        st.timer = 0;
        refresh();
      } catch (e) { /* ignore */ }
    },
  };
}
