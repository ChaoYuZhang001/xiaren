// 性能插件：面向集显笔记本。
//  · 阴影：对局中把太阳光的阴影相机改成跟随玩家的 40m 方盒（按阴影贴图像素对齐，移动时不闪烁），
//    中/低画质时阴影贴图降到 1024；菜单和演示画面恢复地图原来的整场阴影。包围球半径 < 0.25m 的单个小物件不投影。
//  · 自适应分辨率：对局中每 2 秒测一次帧率，连续 2 次 < 45 帧把像素比降 15%（最低为画质设定值的 0.6 倍），
//    连续 3 次 > 58 帧逐级升回画质设定值；降了没提速（瓶颈不在显卡）就退回并停止下调。
//    结果记在 localStorage，下次直接用。像素比改变后派发 window 'resize' 事件和插件钩子 'pixelRatio'(ratio)。
//  · 性能浮层：F3 或网址加 ?fps=1，显示帧率、绘制调用（含阴影）、三角面、像素比、阴影状态。
// 注意：对局中太阳光的 position 会跟着玩家移动，需要太阳方向请用 light.userData.sunDir 或 position - target.position。
import * as THREE from 'three';

const LS_KEY = 'xiaren.perf.v1';
const BOX_HALF = 20;        // 跟随阴影盒半边长（米）
const BOX_AHEAD = 8;        // 盒中心放在玩家前方（镜头水平朝向）几米，多覆盖镜头看得到的地方
const FOLLOW_MAP = 1024;    // 画质 < 2 时对局中的阴影贴图边长
const SMALL_R = 0.25;       // 包围球半径小于此值的网格不投影
const WIN = 2;              // 测帧率窗口（秒）
const LOW_FPS = 45, HIGH_FPS = 58, STEP = 0.85;

export default function perf(api) {
  const G = api.G, renderer = api.renderer, settings = api.settings || {};
  if (!G || !renderer) return {};
  const now = () => (window.performance && performance.now ? performance.now() : Date.now());
  const dpr = () => window.devicePixelRatio || 1;
  const lowQ = () => settings.quality === 0 || settings.quality === 1;
  const inMatch = () => !!(G.running && G.mode && G.mode !== 'attract');
  const V = () => new THREE.Vector3();

  // ================================================================ 阴影
  const sh = {
    light: null, base: null, mode: 'base', q: undefined, small: 0,
    offset: V(), right: V(), up: V(), back: V(),
  };
  const _c = V(), _w = V(), _f = V(), _up = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4();

  function setMapSize(L, size) {
    const ms = L.shadow.mapSize;
    if (ms.x === size && ms.y === size) return;
    ms.set(size, size);
    // 尺寸变了必须释放旧贴图并置空，three 才会按新尺寸重建
    if (L.shadow.map) { try { L.shadow.map.dispose(); } catch (e) { /* ignore */ } L.shadow.map = null; }
  }
  function setBox(L, l, r, t, b) {
    const c = L.shadow.camera;
    if (c.left === l && c.right === r && c.top === t && c.bottom === b) return;
    c.left = l; c.right = r; c.top = t; c.bottom = b;
    c.updateProjectionMatrix();
  }
  // 按世界坐标放置（光源和目标都挂在 world.group 下，group 静止不动）
  function placeWorld(o, p) {
    if (o.parent) o.position.copy(o.parent.worldToLocal(_w.copy(p)));
    else { o.position.copy(p); o.updateMatrixWorld(); } // 不在场景图里的 target 渲染器不会更新矩阵
  }

  function captureLight(world) {
    sh.light = null; sh.base = null; sh.mode = 'base'; sh.q = undefined;
    const grp = world && world.group;
    if (!grp || !grp.traverse) return;
    let L = null;
    grp.traverse(o => {
      if (!L && o.isDirectionalLight && o.castShadow && o.target && o.shadow && o.shadow.camera && o.shadow.camera.isOrthographicCamera) L = o;
    });
    if (!L) return;
    grp.updateMatrixWorld(true);
    if (!L.target.parent) L.target.updateMatrixWorld();
    const lw = L.getWorldPosition(V()), tw = L.target.getWorldPosition(V());
    sh.offset.subVectors(lw, tw);
    if (!(sh.offset.lengthSq() > 1e-6)) return;
    // 阴影相机朝向 = lookAt(光源 → 目标, up=Y)；跟随时只平移，朝向不变，所以基向量算一次即可
    _m.lookAt(lw, tw, _up);
    sh.right.setFromMatrixColumn(_m, 0); sh.up.setFromMatrixColumn(_m, 1); sh.back.setFromMatrixColumn(_m, 2);
    const c = L.shadow.camera;
    sh.base = {
      pos: L.position.clone(), tgt: L.target.position.clone(),
      l: c.left, r: c.right, t: c.top, b: c.bottom, map: L.shadow.mapSize.x || 2048,
    };
    L.userData.sunDir = sh.offset.clone().normalize(); // 世界坐标，从地面指向太阳
    sh.light = L;
  }

  function toBase() {
    const L = sh.light, b = sh.base;
    if (!L || !b) return;
    L.position.copy(b.pos); L.target.position.copy(b.tgt);
    if (!L.target.parent) L.target.updateMatrixWorld();
    setBox(L, b.l, b.r, b.t, b.b);
    setMapSize(L, b.map);
    sh.mode = 'base';
  }
  function toFollow() {
    const L = sh.light, b = sh.base;
    if (!L || !b) return;
    sh.q = settings.quality;
    setBox(L, -BOX_HALF, BOX_HALF, BOX_HALF, -BOX_HALF);
    setMapSize(L, lowQ() ? Math.min(FOLLOW_MAP, b.map) : b.map);
    sh.mode = 'follow';
  }
  function followShadow() {
    const L = sh.light, p = G.player;
    if (!L || !p || !p.pos || !inMatch() || !renderer.shadowMap.enabled) { if (sh.mode === 'follow') toBase(); return; }
    if (sh.mode !== 'follow' || sh.q !== settings.quality) toFollow();
    let fx = 0, fz = 0;
    if (api.rig && typeof api.rig.forward === 'function') { api.rig.forward(_f); fx = _f.x || 0; fz = _f.z || 0; }
    _c.set(p.pos.x + fx * BOX_AHEAD, p.pos.y, p.pos.z + fz * BOX_AHEAD);
    // 在光源空间把中心对齐到阴影贴图像素网格，防止移动时阴影边缘闪烁
    const texel = (2 * BOX_HALF) / (L.shadow.mapSize.x || FOLLOW_MAP);
    const u = Math.round(_c.dot(sh.right) / texel) * texel;
    const v = Math.round(_c.dot(sh.up) / texel) * texel;
    const w = _c.dot(sh.back);
    if (!isFinite(u) || !isFinite(v) || !isFinite(w)) return;
    _c.copy(sh.right).multiplyScalar(u).addScaledVector(sh.up, v).addScaledVector(sh.back, w);
    placeWorld(L.target, _c);
    placeWorld(L, _c.add(sh.offset));
  }

  // 单个小物件（不含 InstancedMesh：成片的叶子、草、石头合起来影子很明显）不投影
  function trimSmallCasters(world) {
    const grp = world && world.group;
    if (!grp || !grp.traverse) return 0;
    grp.updateMatrixWorld(true);
    let n = 0;
    grp.traverse(o => {
      if (!o.isMesh || !o.castShadow || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh) return;
      if (o.userData && (o.userData.dynamic || o.userData.keepShadow)) return;
      const g = o.geometry;
      if (!g || !g.attributes || !g.attributes.position) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const r = g.boundingSphere ? g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis() : NaN;
      if (r >= 0 && r < SMALL_R) { o.castShadow = false; n++; }
    });
    return n;
  }

  // ================================================================ 自适应分辨率
  // 与 main.js applyQuality 相同的像素比，再按显存预算封顶：绘制缓冲越大，后处理的多重采样渲染目标越大。
  // 高分屏、4K 屏不封顶时光帧缓冲就要几百 MB 显存，玩久了容易把浏览器的显卡进程撑崩。
  const PX_BUDGET = [1.0e6, 2.2e6, 3.7e6];        // 低 / 中 / 高 画质的绘制缓冲像素上限
  const PX_BUDGET_TOUCH = [0.6e6, 1.1e6, 1.6e6];  // 手机、平板
  const touch = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } })();
  const qualityRatio = () => {
    const q = settings.quality, d = dpr();
    const base = q === 0 ? Math.min(d, 1) * 0.75 : q === 1 ? Math.min(d, 1.5) : Math.min(d, 2);
    const budget = (touch ? PX_BUDGET_TOUCH : PX_BUDGET)[q] || PX_BUDGET[1];
    const cap = Math.floor(Math.sqrt(budget / Math.max(1, innerWidth * innerHeight)) * 1000) / 1000;
    return Math.max(0.5, Math.min(base, cap));
  };
  const floorRatio = () => { const t = qualityRatio(); return Math.min(t, Math.max(0.5, t * 0.6)); };

  const ad = {
    q: settings.quality, target: qualityRatio(), applied: renderer.getPixelRatio(), learned: null,
    ceil: 0, floorLock: 0, lowN: 0, highN: 0, warm: 1.5, frames: 0, time: 0,
    w: 0, lastRaiseW: -99, check: null, lastFps: 0, prevFps: 0, drops: 0, raises: 0,
  };
  ad.ceil = ad.target;
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (s && s.q === ad.q && Math.abs((s.dpr || 0) - dpr()) < 1e-3 && s.r > 0 && s.r < ad.target - 1e-3) {
      ad.learned = Math.max(floorRatio(), s.r);
    }
  } catch (e) { /* ignore */ }

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ q: ad.q, dpr: dpr(), r: ad.applied })); } catch (e) { /* ignore */ }
  }
  function setRatio(r, remember = true) {
    r = Math.round(r * 1000) / 1000;
    try {
      renderer.setPixelRatio(r);
      renderer.setSize(innerWidth, innerHeight, false);
    } catch (e) { console.warn('[perf] setPixelRatio', e); }
    ad.applied = renderer.getPixelRatio();
    if (remember) { ad.learned = ad.applied < ad.target - 1e-3 ? ad.applied : null; save(); }
    // 让做后处理的插件（EffectComposer 等）同步渲染目标尺寸
    try { window.dispatchEvent(new Event('resize')); } catch (e) { /* ignore */ }
    try { if (api.emit) api.emit('pixelRatio', ad.applied); } catch (e) { /* ignore */ }
  }
  function resetWindow() { ad.frames = 0; ad.time = 0; }
  function resetCounters(warm) { ad.lowN = 0; ad.highN = 0; ad.check = null; ad.warm = Math.max(ad.warm, warm || 0); resetWindow(); }

  // main.js 的 applyQuality（换地图、改画质时）会把像素比重置为画质设定值：发现后重新接管
  // 窗口尺寸变了显存上限也跟着变；初值 -1 让第一帧就按上限校正一次
  let vpW = -1, vpH = -1;
  function syncExternal() {
    const qChanged = settings.quality !== ad.q;
    const pr = renderer.getPixelRatio();
    const vpChanged = innerWidth !== vpW || innerHeight !== vpH;
    if (!qChanged && !vpChanged && Math.abs(pr - ad.applied) < 1e-4) return;
    vpW = innerWidth; vpH = innerHeight;
    ad.target = qualityRatio(); ad.ceil = ad.target; ad.applied = pr;
    if (qChanged) { ad.q = settings.quality; ad.learned = null; ad.floorLock = 0; save(); }
    resetCounters(1);
    if (ad.learned && ad.learned < pr - 1e-3) setRatio(Math.max(floorRatio(), Math.min(ad.learned, ad.target)), false);
    else if (pr > ad.target + 1e-3) setRatio(ad.target, false);
  }

  // 显卡上下文丢失（显存不足、驱动重置、手机切后台）：three.js 会等浏览器恢复；3 秒还没恢复就提示重新载入
  let lostTimer = 0, lostEl = null;
  function showLost() {
    if (!lostEl) {
      lostEl = document.createElement('div');
      lostEl.id = 'pfLost';
      lostEl.style.cssText = 'position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;background:rgba(10,8,6,.86);color:#f3e7cc;font:16px/1.9 "PingFang SC","Microsoft YaHei",sans-serif;text-align:center';
      lostEl.innerHTML = '<div>画面渲染中断了（显卡内存不足或驱动重置）<br>'
        + '<button type="button" style="margin-top:14px;padding:8px 26px;font:inherit;color:#2a1a08;background:#d8b25a;border:1px solid #f3d98e;border-radius:3px;cursor:pointer">重新载入</button></div>';
      lostEl.querySelector('button').addEventListener('click', () => location.reload());
      document.body.appendChild(lostEl);
    }
    lostEl.style.display = 'flex';
  }
  try {
    const cv = renderer.domElement;
    cv.addEventListener('webglcontextlost', () => { clearTimeout(lostTimer); lostTimer = setTimeout(showLost, 3000); });
    cv.addEventListener('webglcontextrestored', () => { clearTimeout(lostTimer); if (lostEl) lostEl.style.display = 'none'; });
  } catch (e) { /* ignore */ }

  function onWindow(fps) {
    ad.w++; ad.prevFps = ad.lastFps; ad.lastFps = fps;
    if (ad.check) {
      const c = ad.check; ad.check = null;
      if (fps < c.fps + Math.max(2, c.fps * 0.06)) {
        // 降分辨率没提速：瓶颈在 CPU 或刷新率被限制（如省电模式 30 帧），退回并本局不再下调
        ad.floorLock = c.from; setRatio(c.from); resetCounters(1);
        return;
      }
    }
    if (fps < LOW_FPS) { ad.lowN++; ad.highN = 0; }
    else if (fps > HIGH_FPS) { ad.highN++; ad.lowN = 0; }
    else { ad.lowN = 0; ad.highN = 0; }
    const floor = Math.max(ad.floorLock, floorRatio());
    if (ad.lowN >= 2 && ad.applied > floor + 1e-3) {
      const from = ad.applied, to = Math.max(floor, from * STEP);
      if (ad.w - ad.lastRaiseW <= 3) ad.ceil = Math.min(ad.ceil, to); // 刚升上去又掉帧：本局不再升过这一档
      setRatio(to); resetCounters(1); ad.drops++;
      ad.check = { from, fps: ad.prevFps ? (fps + ad.prevFps) / 2 : fps };
    } else if (ad.highN >= 3 && ad.applied < ad.ceil - 1e-3) {
      setRatio(Math.min(ad.ceil, ad.applied / STEP)); resetCounters(1); ad.raises++;
      ad.lastRaiseW = ad.w;
    }
  }

  function measure(d) {
    if (!inMatch() || G.paused || G.menuOpen || G.over || document.hidden) { resetWindow(); return; }
    if (!(d > 0) || d > 0.5) { resetWindow(); return; } // 切后台、长卡顿：丢弃本窗口
    if (ad.warm > 0) { ad.warm -= d; return; }           // 开局/改分辨率后先等着色器编译、显存重建
    ad.frames++; ad.time += d;
    if (ad.time >= WIN) { const fps = ad.frames / ad.time; resetWindow(); onWindow(fps); }
  }

  // ================================================================ 性能浮层
  const ov = { el: null, on: false, frames: 0, time: 0, calls: 0, tris: 0, shCalls: 0, shTris: 0 };
  let passCalls = 0, passTris = 0;
  // 统计阴影通道的绘制调用（浮层关闭时直接透传）
  try {
    const sm = renderer.shadowMap;
    if (sm && typeof sm.render === 'function' && !sm.__perfWrap) {
      const orig = sm.render;
      sm.render = function () {
        if (!ov.on) return orig.apply(this, arguments);
        const info = renderer.info.render, c0 = info.calls, t0 = info.triangles;
        const ret = orig.apply(this, arguments);
        passCalls += info.calls - c0; passTris += info.triangles - t0;
        return ret;
      };
      sm.__perfWrap = true;
    }
  } catch (e) { /* ignore */ }

  function clearOv() { ov.frames = 0; ov.time = 0; ov.calls = 0; ov.tris = 0; ov.shCalls = 0; ov.shTris = 0; passCalls = 0; passTris = 0; }
  function setOverlay(on) {
    ov.on = !!on;
    try {
      if (ov.on && !ov.el) {
        const el = document.createElement('div');
        el.id = 'perfOverlay';
        el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:60;pointer-events:none;white-space:pre;' +
          'font:11px/1.5 Menlo,Consolas,monospace;color:#e9f1dc;background:rgba(0,0,0,.58);' +
          'padding:5px 9px;border-radius:3px;text-shadow:0 1px 1px #000;';
        el.textContent = '性能统计中…';
        document.body.appendChild(el);
        ov.el = el;
      }
      if (ov.el) ov.el.style.display = ov.on ? '' : 'none';
      // 关掉自动清零，才能把一帧里所有 render()（阴影、后处理）的调用数加在一起
      renderer.info.autoReset = !ov.on;
      renderer.info.reset();
    } catch (e) { console.warn('[perf] overlay', e); }
    clearOv();
  }
  const fmtN = n => (n >= 1e4 ? (n / 1e4).toFixed(1) + '万' : String(Math.round(n)));

  function overlayTick(d) {
    if (!ov.on || !ov.el) return;
    const info = renderer.info.render;
    ov.frames++; ov.time += Math.max(0, d);
    ov.calls += info.calls; ov.tris += info.triangles;
    ov.shCalls += passCalls; ov.shTris += passTris;
    passCalls = 0; passTris = 0;
    renderer.info.reset();
    if (ov.time < 0.5) return;
    const n = ov.frames || 1, fps = n / ov.time, L = sh.light, cv = renderer.domElement;
    let shadow = '关';
    if (renderer.shadowMap.enabled) shadow = L ? L.shadow.mapSize.x + (sh.mode === 'follow' ? ' 跟随玩家' : ' 整场') : '无';
    const adapt = ad.drops || ad.raises ? ` · 降${ad.drops} 升${ad.raises}` : '';
    ov.el.textContent = [
      `帧率 ${fps.toFixed(0)} · ${(ov.time / n * 1000).toFixed(1)}ms  [F3]`,
      `绘制 画面 ${Math.round((ov.calls - ov.shCalls) / n)} + 阴影 ${Math.round(ov.shCalls / n)} · 三角 ${fmtN(ov.tris / n)}`,
      `像素比 ${ad.applied.toFixed(2)} / ${ad.target.toFixed(2)} · ${cv.width}×${cv.height}${adapt}`,
      `阴影 ${shadow}${sh.small ? ' · 小物不投影 ' + sh.small : ''}`,
    ].join('\n');
    clearOv();
  }

  try {
    window.addEventListener('keydown', e => {
      if (e.code !== 'F3' && e.key !== 'F3') return;
      e.preventDefault(); // 浏览器默认是“查找下一个”
      if (!e.repeat) setOverlay(!ov.on);
    }, true);
  } catch (e) { /* ignore */ }
  try { if (new URLSearchParams(location.search).get('fps') === '1') setOverlay(true); } catch (e) { /* ignore */ }
  if (ad.learned) setRatio(ad.learned, false);

  api.perf = { state: ad, shadow: sh, setOverlay, setRatio, qualityRatio };

  let lastT = now();
  return {
    worldWillChange() { sh.light = null; sh.base = null; sh.mode = 'base'; },
    worldChanged(world) {
      try { sh.small = trimSmallCasters(world); } catch (e) { console.warn('[perf] casters', e); }
      try { captureLight(world); } catch (e) { console.warn('[perf] light', e); sh.light = null; }
      resetCounters(1.5);
    },
    matchStart() {
      ad.ceil = ad.target; ad.floorLock = 0; ad.lastRaiseW = -99; ad.lastFps = 0;
      resetCounters(1.5);
    },
    update() {
      try { followShadow(); } catch (e) { console.warn('[perf] shadow', e); }
    },
    afterFrame() {
      const t = now(), d = (t - lastT) / 1000;
      lastT = t;
      try { syncExternal(); } catch (e) { /* ignore */ }
      try {
        if (sh.mode === 'follow' && (!inMatch() || !G.player || !renderer.shadowMap.enabled)) toBase();
      } catch (e) { /* ignore */ }
      try { measure(d); } catch (e) { /* ignore */ }
      try { overlayTick(d); } catch (e) { /* ignore */ }
    },
  };
}
