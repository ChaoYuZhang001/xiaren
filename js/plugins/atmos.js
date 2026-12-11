// 场景氛围插件：时段预设、环境反射、地图粒子。
//  · 时段预设：每张图两三套（第 0 套 = 建图时的原值，菜单/演示回这一套）。只动半球光的颜色/强度、
//    太阳光的颜色/强度/方位、雾的颜色与远近（FogExp2 只改密度）。天空是 CanvasTexture，不碰；
//    只有纯色背景才跟着走。
//  · 与 perf 共用同一盏太阳光：对局中 perf 每帧把太阳挪到「玩家 + 偏移」做跟随阴影，
//    所以这里同步它缓存的偏移与阴影相机基向量，不跟它抢 position；不在跟随状态才直接写位置。
//  · 环境反射：32×16 程序化渐变画成等距柱状图，PMREM 生成后设 scene.environment。
//    按预设缓存，换地图整批 dispose；任何一步失败只 warn 一次并永久跳过。
//  · 粒子：竹林落叶、古寺青烟、古镇暖灯轻闪，挂在 world.group 下，围绕玩家/相机 40 米循环；
//    雪峰已有飘雪，不动。画质 0 时粒子和环境反射一起关掉。
// 每帧钩子里只用预分配的临时对象，不产生垃圾。
import * as THREE from 'three';

const DUR = 0.6;          // 预设过渡时长（秒）
const RANGE = 40;         // 粒子活动半径（米）
const LEAF_N = 160;       // 竹林落叶数（上限 220）
const SMOKE_N = 6;        // 古寺青烟片数
const LAMP_N = 2;         // 古镇闪烁灯数
const ENV_MIN = 0.22, ENV_MAX = 0.35;
const BURNER = [0, 2.75, -6]; // 古寺铜鼎位置（temple.js 的 CX / CZ）

// 时段表：[半球光色, 强度]，[太阳色, 强度, 方向(目标指向太阳), 距离]，[雾色, near, far, 密度]，[天顶色, 地面色, 环境强度]
const PHASES = {
  temple: [
    { name: '晨雾', hemi: [0xcfe0e8, 0.95], sun: [0xffe6c8, 1.9, [-0.55, 0.5, 0.4], 56], fog: [0xd6dccb, 26, 190, 0.006], env: [0xdbe6ea, 0x6a5a44, 0.28] },
    { name: '正午', hemi: [0xdfe9f2, 0.85], sun: [0xfff4dc, 3.2, [-0.3, 0.95, 0.25], 56], fog: [0xd9d2bb, 70, 380, 0.004], env: [0xe8eef2, 0x7a6a50, 0.24] },
    { name: '黄昏', hemi: [0xffd0a0, 0.7], sun: [0xff9a4a, 2.6, [-0.75, 0.28, 0.35], 58], fog: [0xd69a68, 44, 280, 0.007], env: [0xf0b070, 0x5a3a28, 0.3] },
  ],
  bamboo: [
    { name: '晨雾', hemi: [0xdfeee6, 1.0], sun: [0xfff0d0, 1.6, [-0.5, 0.45, 0.5], 56], fog: [0xc6d8c8, 20, 120, 0.028], env: [0xdcece0, 0x3c5a36, 0.26] },
    { name: '正午', hemi: [0xe6f2e2, 1.0], sun: [0xfff6e0, 2.6, [-0.35, 0.9, 0.3], 56], fog: [0xb8d0b8, 40, 200, 0.016], env: [0xe2f0e0, 0x40603a, 0.24] },
    { name: '黄昏', hemi: [0xffd8b0, 0.75], sun: [0xffa050, 2.2, [-0.72, 0.26, 0.4], 58], fog: [0xc0a890, 30, 160, 0.022], env: [0xf0c090, 0x3a4a30, 0.28] },
  ],
  snow: [
    { name: '正午', hemi: [0xb8ccf0, 1.0], sun: [0xfff2d8, 3.0, [0.5, 0.8, -0.3], 66], fog: [0xbcc4d8, 60, 380, 0.005], env: [0xdce6f6, 0x60708a, 0.28] },
    { name: '夜雪', hemi: [0x4a5c8c, 0.55], sun: [0x9fb4e0, 0.75, [0.4, 0.5, -0.5], 66], fog: [0x2c3450, 26, 200, 0.009], env: [0x39456a, 0x1a2030, 0.24] },
  ],
  town: [
    { name: '灯夜', hemi: [0x6a5a70, 0.6], sun: [0x9aa8d0, 1.1, [-0.45, 0.4, 0.4], 62], fog: [0x241c30, 30, 150, 0.012], env: [0x4c4260, 0x2a1a14, 0.3] },
    { name: '子夜', hemi: [0x3a4a78, 0.42], sun: [0x8ea8e8, 0.95, [-0.3, 0.55, 0.5], 62], fog: [0x10141f, 24, 130, 0.014], env: [0x2a3356, 0x141018, 0.22] },
  ],
  maple: [
    { name: '晨雾', hemi: [0xf0ddc0, 0.95], sun: [0xffe8c0, 1.9, [-0.5, 0.45, 0.45], 58], fog: [0xe0cbaa, 24, 190, 0.006], env: [0xf2ddc2, 0x5a4230, 0.28] },
    { name: '斜阳', hemi: [0xffcf9a, 0.75], sun: [0xff9a4c, 2.7, [-0.72, 0.3, 0.4], 60], fog: [0xd69460, 40, 260, 0.008], env: [0xf2a868, 0x4a3020, 0.3] },
  ],
};

export default function atmos(api) {
  const G = api.G, scene = api.scene, renderer = api.renderer, settings = api.settings || {};
  if (!G || !scene || !renderer) return {};
  const inMatch = () => !!(G.running && G.mode && G.mode !== 'attract');
  const q0 = () => settings.quality === 0;
  const warned = {};
  const warn = (k, e) => { if (warned[k]) return; warned[k] = 1; console.warn('[atmos] ' + k, e); };

  // 复用临时量：每帧钩子里不 new
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
  const _c1 = new THREE.Color();
  const _m4 = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
  const _center = new THREE.Vector3();
  const S = {
    world: null, mapId: '', hemi: null, sun: null, fog: null, bg: null, tgtV: new THREE.Vector3(),
    base: null, presets: null, cur: null, from: null, to: null, idx: 0, t: 0, moving: false, counts: {}, fx: null,
  };
  const E = { dead: false, gen: null, cache: null, tex: null, canvas: null };
  let lastQ = settings.quality | 0;

  // ---------------------------------------------------------------- 快照
  function makeSnap() {
    return {
      name: '', hColor: new THREE.Color(), hI: 1, sColor: new THREE.Color(), sI: 1, sPos: new THREE.Vector3(),
      fColor: new THREE.Color(), fNear: 10, fFar: 100, fDensity: 0.01, bgColor: S.bg ? new THREE.Color() : null,
      eSky: new THREE.Color(), eGround: new THREE.Color(), eI: 0.26,
    };
  }
  function copySnap(d, s) {
    d.hColor.copy(s.hColor); d.hI = s.hI; d.sColor.copy(s.sColor); d.sI = s.sI; d.sPos.copy(s.sPos);
    d.fColor.copy(s.fColor); d.fNear = s.fNear; d.fFar = s.fFar; d.fDensity = s.fDensity;
    if (d.bgColor && s.bgColor) d.bgColor.copy(s.bgColor);
    d.eSky.copy(s.eSky); d.eGround.copy(s.eGround); d.eI = s.eI;
  }
  function lerpSnap(o, a, b, k) {
    o.hColor.lerpColors(a.hColor, b.hColor, k); o.hI = a.hI + (b.hI - a.hI) * k;
    o.sColor.lerpColors(a.sColor, b.sColor, k); o.sI = a.sI + (b.sI - a.sI) * k;
    o.sPos.lerpVectors(a.sPos, b.sPos, k);
    o.fColor.lerpColors(a.fColor, b.fColor, k);
    o.fNear = a.fNear + (b.fNear - a.fNear) * k; o.fFar = a.fFar + (b.fFar - a.fFar) * k;
    o.fDensity = a.fDensity + (b.fDensity - a.fDensity) * k;
    o.eI = a.eI + (b.eI - a.eI) * k;
    if (o.bgColor && b.bgColor) { if (a.bgColor) o.bgColor.lerpColors(a.bgColor, b.bgColor, k); else o.bgColor.copy(b.bgColor); }
  }
  function snapFromPlay(p) {
    const s = makeSnap();
    s.name = p.name;
    s.hColor.setHex(p.hemi[0]); s.hI = p.hemi[1];
    s.sColor.setHex(p.sun[0]); s.sI = p.sun[1];
    // 预设只给方向：位置 = 目标点 + 方向 × 距离，阴影相机取景才不会跑
    _v1.set(p.sun[2][0], p.sun[2][1], p.sun[2][2]).normalize().multiplyScalar(p.sun[3]);
    s.sPos.copy(S.tgtV).add(_v1);
    s.fColor.setHex(p.fog[0]); s.fNear = p.fog[1]; s.fFar = p.fog[2]; s.fDensity = p.fog[3];
    s.eSky.setHex(p.env[0]); s.eGround.setHex(p.env[1]);
    s.eI = Math.min(ENV_MAX, Math.max(ENV_MIN, p.env[2] || 0.26));
    if (s.bgColor) s.bgColor.setHex(p.fog[0]); // 纯色背景跟雾走，远处才不突兀
    return s;
  }

  // ---------------------------------------------------------------- 环境反射
  function envGen() {
    if (!E.gen) { E.gen = new THREE.PMREMGenerator(renderer); E.gen.compileEquirectangularShader(); }
    return E.gen;
  }
  function paintSky(s) {
    let cv = E.canvas; if (!cv) { cv = E.canvas = document.createElement('canvas'); cv.width = 32; cv.height = 16; }
    const g = cv.getContext('2d'), hex = c => '#' + c.getHexString();
    // 等距柱状：上边天顶、中线附近地平线、下边地面
    const gr = g.createLinearGradient(0, 0, 0, 16);
    gr.addColorStop(0, hex(s.eSky));
    gr.addColorStop(0.44, hex(_c1.copy(s.eSky).lerp(s.eGround, 0.15)));
    gr.addColorStop(0.5, hex(_c1.copy(s.eSky).lerp(s.eGround, 0.45)));
    gr.addColorStop(0.62, hex(_c1.copy(s.eSky).lerp(s.eGround, 0.8)));
    gr.addColorStop(1, hex(s.eGround));
    g.fillStyle = gr; g.fillRect(0, 0, 32, 16);
    return cv;
  }
  function envFor(s, key) {
    if (E.dead || q0()) return null;
    if (!E.cache) E.cache = new Map();
    const hit = E.cache.get(key); if (hit) return hit;
    try {
      const tex = new THREE.CanvasTexture(paintSky(s));
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      const rt = envGen().fromEquirectangular(tex);
      tex.dispose();
      E.cache.set(key, rt);
      return rt;
    } catch (e) {
      E.dead = true; // 出错就永久放弃，别每局再试
      warn('environment', e);
      return null;
    }
  }
  function useEnv(s, key) {
    const rt = envFor(s, key);
    if (rt && rt.texture) {
      scene.environment = rt.texture; E.tex = rt.texture; // 记下来，换图时只清自己设的
      if ('environmentIntensity' in scene) scene.environmentIntensity = s.eI;
    } else if (E.tex && scene.environment === E.tex) { scene.environment = null; E.tex = null; }
  }
  function dropEnv() {
    if (E.cache) { for (const rt of E.cache.values()) { try { rt.dispose(); } catch (e) { /* ignore */ } } E.cache = null; }
    if (E.tex && scene.environment === E.tex) scene.environment = null;
    E.tex = null;
    if (E.gen) { try { E.gen.dispose(); } catch (e) { /* ignore */ } E.gen = null; }
    E.canvas = null;
  }

  // ---------------------------------------------------------------- 光照 / 雾
  function applySun(p) {
    const sun = S.sun;
    if (!sun) return;
    _v1.subVectors(p, S.tgtV);
    const ud = sun.userData || (sun.userData = {});
    if (ud.sunDir) ud.sunDir.copy(_v1).normalize(); else ud.sunDir = _v1.clone().normalize();
    const sh = api.perf && api.perf.shadow;
    if (sh && sh.light === sun && sh.offset) {
      // 对局中 perf 按 offset 把太阳放到玩家附近，方向必须跟预设一致
      sh.offset.copy(_v1);
      if (sh.base) {
        if (sun.parent) sh.base.pos.copy(sun.parent.worldToLocal(_v2.copy(p))); else sh.base.pos.copy(p);
      }
      if (sh.right && sh.up && sh.back) {
        // 朝向变了，像素对齐的基向量得重算，否则阴影边走边闪
        _m4.lookAt(p, S.tgtV, _up);
        sh.right.setFromMatrixColumn(_m4, 0); sh.up.setFromMatrixColumn(_m4, 1); sh.back.setFromMatrixColumn(_m4, 2);
      }
      if (sh.mode === 'follow') return; // 位置归 perf 管，别抢
    }
    if (sun.parent) sun.position.copy(sun.parent.worldToLocal(_v2.copy(p))); else sun.position.copy(p);
  }

  function apply() {
    const c = S.cur;
    if (!c) return;
    if (S.hemi) { S.hemi.color.copy(c.hColor); S.hemi.intensity = c.hI; }
    if (S.sun) { S.sun.color.copy(c.sColor); S.sun.intensity = c.sI; applySun(c.sPos); }
    const f = S.fog;
    if (f) {
      f.color.copy(c.fColor);
      if (f.isFogExp2) { if (isFinite(c.fDensity)) f.density = c.fDensity; }
      else { f.near = c.fNear; f.far = c.fFar; }
    }
    if (S.bg && c.bgColor) S.bg.copy(c.bgColor);
    if ('environmentIntensity' in scene) scene.environmentIntensity = c.eI;
  }

  function startPreset(idx) {
    if (!S.presets || !S.presets[idx]) return;
    S.idx = idx;
    copySnap(S.from, S.cur);
    S.to = S.presets[idx]; S.t = 0; S.moving = true;
    if (!q0()) useEnv(S.to, idx);
  }
  function snapTo(idx) {
    if (!S.presets || !S.presets[idx]) return;
    S.idx = idx; S.moving = false; S.to = S.presets[idx];
    copySnap(S.cur, S.to); apply();
    if (!q0()) useEnv(S.to, idx);
  }
  function tick(dt) {
    if (!S.moving) return;
    S.t += dt;
    let k = S.t / DUR;
    k = k >= 1 ? 1 : k * k * (3 - 2 * k); // smoothstep，起停都不生硬
    lerpSnap(S.cur, S.from, S.to, k); apply();
    if (k >= 1) S.moving = false;
  }

  // ---------------------------------------------------------------- 地图粒子
  function center() {
    const p = G.player;
    if (p && p.pos && inMatch()) return _center.copy(p.pos);
    return _center.copy(api.camera.position);
  }

  function smokeTex() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,255,255,.92)');
    gr.addColorStop(0.45, 'rgba(255,255,255,.4)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    // 挖几个洞，免得看起来是个规整的圆
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.6)';
    for (let i = 0; i < 9; i++) {
      g.beginPath(); g.arc(12 + Math.random() * 40, 12 + Math.random() * 40, 3 + Math.random() * 7, 0, 6.283); g.fill();
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function respawnLeaf(s, c, initial) {
    s.x = c.x + (Math.random() * 2 - 1) * RANGE;
    s.z = c.z + (Math.random() * 2 - 1) * RANGE;
    s.y = c.y + (initial ? 1 + Math.random() * 10 : 7 + Math.random() * 7);
    s.ph = Math.random() * 6.283; s.sp = 0.5 + Math.random() * 0.7; s.spin = 0.6 + Math.random() * 1.1;
    let g = 0;
    const w = S.world;
    if (w && typeof w.groundAt === 'function') { try { g = w.groundAt(s.x, s.z, c.y + 30); } catch (e) { g = 0; } }
    s.floor = isFinite(g) ? g + 0.03 : 0.03;
  }
  function buildLeaves(root) {
    const im = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.24, 0.075),
      new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.85 }),
      LEAF_N
    );
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false; root.add(im);
    const arr = new Array(LEAF_N), col = new THREE.Color(), c = center();
    for (let i = 0; i < LEAF_N; i++) {
      const s = { x: 0, y: 0, z: 0, ph: 0, sp: 0.5, spin: 1, floor: 0 };
      respawnLeaf(s, c, true); arr[i] = s;
      col.setHSL(0.2 + Math.random() * 0.12, 0.34 + Math.random() * 0.24, 0.3 + Math.random() * 0.18); // 新叶偏青、枯叶偏黄
      im.setColorAt(i, col);
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return { im: im, arr: arr, d: new THREE.Object3D() };
  }
  function tickLeaves(dt, t) {
    const L = S.fx.leaf, arr = L.arr, d = L.d, im = L.im, c = center();
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      s.y -= s.sp * dt;
      s.x += (Math.sin(t * 0.8 + s.ph) * 0.5 + 0.4) * dt;
      s.z += Math.cos(t * 0.65 + s.ph) * 0.45 * dt;
      // 出了 40 米就绕到另一头，不铺满整张图
      if (s.x - c.x > RANGE) s.x -= RANGE * 2; else if (s.x - c.x < -RANGE) s.x += RANGE * 2;
      if (s.z - c.z > RANGE) s.z -= RANGE * 2; else if (s.z - c.z < -RANGE) s.z += RANGE * 2;
      if (s.y < s.floor) respawnLeaf(s, c, false);
      d.position.set(s.x, s.y, s.z);
      d.rotation.set(t * s.spin + s.ph, t * 0.9 + s.ph, Math.sin(t * 1.4 + s.ph) * 1.1);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
  }

  function buildSmoke(root) {
    const tex = smokeTex();
    const g = new THREE.Group();
    g.position.set(BURNER[0], BURNER[1], BURNER[2]); root.add(g);
    const list = [];
    for (let i = 0; i < SMOKE_N; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xbcd4cc, transparent: true, depthWrite: false, opacity: 0 }));
      sp.frustumCulled = false; g.add(sp);
      const dur = 5.5 + Math.random() * 2.5;
      list.push({ sp: sp, ph: i / SMOKE_N * 6.283, age: i / SMOKE_N * dur, dur: dur, dx: (Math.random() - 0.5) * 0.35, dz: (Math.random() - 0.5) * 0.35 });
    }
    return { group: g, tex: tex, list: list };
  }
  function tickSmoke(dt, t) {
    const K = S.fx.smoke, c = center();
    const dx = c.x - BURNER[0], dz = c.z - BURNER[2];
    K.group.visible = dx * dx + dz * dz < RANGE * RANGE; // 离得远就不花这份钱
    if (!K.group.visible) return;
    for (let i = 0; i < K.list.length; i++) {
      const s = K.list[i];
      s.age += dt;
      if (s.age > s.dur) s.age -= s.dur;
      const f = s.age / s.dur;
      s.sp.position.set(s.dx + Math.sin(t * 0.6 + s.ph) * 0.45 * f + f * 0.9, f * 5.6, s.dz + Math.cos(t * 0.5 + s.ph) * 0.35 * f);
      const sc = 0.55 + f * 2.3;
      s.sp.scale.set(sc, sc, 1);
      s.sp.material.opacity = Math.sin(f * Math.PI) * 0.24;
    }
  }

  function buildLamps(root, world) {
    // 先找地图自带的暖色点光（古镇有六盏）。地图每帧只写 intensity，所以这里改颜色，
    // 乘出来的亮度闪烁不会被地图的 updater 覆盖
    const cand = [];
    if (world.group && world.group.traverse) {
      world.group.traverse(o => { if (o.isPointLight && o.color && o.color.r > o.color.b + 0.1 && cand.length < 32) cand.push(o); });
    }
    if (cand.length) {
      const list = [];
      for (let i = 0; i < cand.length && list.length < LAMP_N; i++) {
        list.push({ L: cand[i], base: cand[i].color.clone(), baseI: null, ph: Math.random() * 6.283 });
      }
      return { list: list };
    }
    // 找不到暖灯：从发光的灯笼实例上取位置，自己补两盏小点光
    const spots = [];
    world.group.traverse(o => {
      if (spots.length >= 8 || !o.isInstancedMesh || !o.material) return;
      const m = o.material;
      if (!m.emissive || m.emissive.r < m.emissive.b || !(m.emissiveIntensity > 0.8)) return;
      const n = Math.min(o.count || 0, 48), step = Math.max(1, Math.floor(n / 4));
      for (let i = 0; i < n && spots.length < 8; i += step) {
        o.getMatrixAt(i, _m4);
        _v3.setFromMatrixPosition(_m4);
        spots.push(o.localToWorld(_v3.clone()));
      }
    });
    const list = [];
    for (let i = 0; i < spots.length && list.length < LAMP_N; i++) {
      const p = new THREE.PointLight(0xffa860, 1.4, 8, 1.8);
      p.position.copy(world.group.worldToLocal(_v3.copy(spots[i])));
      root.add(p);
      list.push({ L: p, base: p.color.clone(), baseI: 1.4, ph: Math.random() * 6.283 });
    }
    return { list: list };
  }
  function tickLamps(t) {
    const K = S.fx.lamp;
    if (!K) return;
    for (let i = 0; i < K.list.length; i++) {
      const it = K.list[i];
      const f = 1 + Math.sin(t * 9.1 + it.ph) * 0.045 + Math.sin(t * 17.3 + it.ph * 2.3) * 0.025;
      if (it.baseI != null) it.L.intensity = it.baseI * f;
      else it.L.color.copy(it.base).multiplyScalar(f);
    }
  }

  function buildFx(world, mapId) {
    if (q0() || !world || !world.group) return;
    if (mapId !== 'bamboo' && mapId !== 'temple' && mapId !== 'town') return; // 雪峰已有飘雪，不动
    const root = new THREE.Group();
    root.name = 'atmos-' + mapId;
    world.group.add(root);
    S.fx = { root: root, leaf: null, smoke: null, lamp: null };
    try {
      if (mapId === 'bamboo') S.fx.leaf = buildLeaves(root);
      else if (mapId === 'temple') S.fx.smoke = buildSmoke(root);
      else S.fx.lamp = buildLamps(root, world);
    } catch (e) { warn('fx-' + mapId, e); dropFx(); }
  }
  function dropFx() {
    const F = S.fx;
    S.fx = null;
    if (!F) return;
    if (F.root) {
      if (F.root.parent) F.root.parent.remove(F.root);
      F.root.traverse(o => {
        if (o.isInstancedMesh && o.dispose) { try { o.dispose(); } catch (e) { /* ignore */ } }
        // Sprite 的 geometry 是 three 里全场景共用的，不能 dispose
        if (!o.isSprite && o.geometry) { try { o.geometry.dispose(); } catch (e) { /* ignore */ } }
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) { try { m.dispose(); } catch (e) { /* ignore */ } }
        }
      });
    }
    if (F.tex) { try { F.tex.dispose(); } catch (e) { /* ignore */ } }
  }
  function tickFx(dt) {
    const F = S.fx;
    if (!F) return;
    const t = G.time || 0;
    if (F.leaf) tickLeaves(dt, t);
    else if (F.smoke) tickSmoke(dt, t);
    else if (F.lamp) tickLamps(t);
  }

  // ---------------------------------------------------------------- 世界 / 画质
  function capture(world) {
    S.world = world || null;
    S.mapId = (world && world.id) || G.mapId || '';
    S.fog = scene.fog || null;
    S.bg = scene.background && scene.background.isColor ? scene.background : null;
    let hemi = null, sun = null;
    const grp = world && world.group;
    if (grp && grp.traverse) {
      grp.updateMatrixWorld(true);
      grp.traverse(o => {
        if (!hemi && o.isHemisphereLight) hemi = o;
        if (!sun && o.isDirectionalLight && o.castShadow) sun = o;
      });
      if (!sun) grp.traverse(o => { if (!sun && o.isDirectionalLight) sun = o; });
    }
    S.hemi = hemi; S.sun = sun;
    if (sun && sun.target) { sun.target.updateWorldMatrix(true, false); sun.target.getWorldPosition(S.tgtV); }
    else S.tgtV.set(0, 0, 0);

    S.base = makeSnap();
    const b = S.base;
    b.name = '原貌';
    if (hemi) { b.hColor.copy(hemi.color); b.hI = hemi.intensity; }
    if (sun) { sun.updateWorldMatrix(true, false); sun.getWorldPosition(b.sPos); b.sColor.copy(sun.color); b.sI = sun.intensity; }
    if (S.fog) {
      b.fColor.copy(S.fog.color);
      if (S.fog.isFogExp2) b.fDensity = S.fog.density; else { b.fNear = S.fog.near; b.fFar = S.fog.far; }
    }
    if (S.bg) b.bgColor.copy(S.bg);
    if (hemi) { b.eSky.copy(hemi.color); b.eGround.copy(hemi.groundColor); }
    b.eI = 0.26;

    const phases = PHASES[S.mapId] || [], list = [b];
    for (let i = 0; i < phases.length; i++) list.push(snapFromPlay(phases[i]));
    S.presets = list;
    S.cur = makeSnap(); copySnap(S.cur, b);
    S.from = makeSnap();
    S.to = b; S.idx = 0; S.t = 0; S.moving = false;
  }

  function reset() {
    dropFx(); dropEnv();
    S.hemi = null; S.sun = null; S.fog = null; S.bg = null; S.world = null;
    S.presets = null; S.cur = null; S.from = null; S.to = null; S.moving = false;
  }

  function syncQuality() {
    const prev = lastQ, q = q0() ? 0 : (settings.quality | 0);
    if (q === lastQ) return;
    lastQ = q;
    if (q === 0) { dropFx(); dropEnv(); return; }
    // 只有「关 → 开」要重建；1 和 2 之间粒子规格一样，重建会多挂一份
    if (prev === 0 && S.world && S.cur) { buildFx(S.world, S.mapId); useEnv(S.cur, S.idx); }
  }

  return {
    worldChanged(world) {
      try { reset(); } catch (e) { warn('reset', e); }
      try { capture(world); snapTo(0); buildFx(world, S.mapId); } catch (e) { warn('world', e); }
    },

    matchStart() {
      try {
        const id = S.mapId || G.mapId || '';
        const n = S.presets ? S.presets.length - 1 : 0;
        if (n <= 0) { snapTo(0); return; }
        // 地图 id + 对局计数：同一张图每局换一套，换图从第一套重来
        const k = (S.counts[id] = (S.counts[id] || 0) + 1);
        startPreset(1 + ((k - 1) % n));
      } catch (e) { warn('matchStart', e); }
    },

    update(dt) {
      // 对局中 update 每帧都来，过渡在这里推进
      try { tick(dt > 0 ? dt : 0); } catch (e) { warn('tick', e); }
    },

    render(realDt) {
      const dt = realDt > 0 ? realDt : 0;
      try { syncQuality(); } catch (e) { warn('quality', e); }
      if (G.paused) return undefined;
      // attract 不发 update，过渡和回到默认预设只能在这里推
      if (!inMatch()) {
        if (S.presets && S.idx !== 0) { try { startPreset(0); } catch (e) { warn('default', e); } }
        try { tick(dt); } catch (e) { warn('tick', e); }
      }
      try { tickFx(dt); } catch (e) { warn('fx', e); }
      return undefined;
    },
  };
}
