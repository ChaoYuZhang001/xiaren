// 画面质感插件：
//  1) 角色描边：反向外壳（BackSide），顶点沿“平滑法线”在视空间外推，非等比缩放也不变形；
//     同一关节下的静态部件合并成一个描边网格，减少绘制调用；布料（后摆/腰带/发带）单独描边跟随摆动。
//  2) 卡通分层光照：不换材质（setFlash / setOpacity 依赖原材质列表），只用 onBeforeCompile 把直射光的 N·L 分成柔和的几档。
//  3) 泛光后处理（画质 中/高）：场景渲染到 HalfFloat 多重采样目标 → UnrealBloomPass → [高：暖调+暗角] → OutputPass（统一做 ACES 和 sRGB）。
//     飘字精灵（不参与色调映射）放到单独图层，最后直接画到屏幕上，保持原样。
//  任何一步出错都会永久关掉对应功能，回退到 main.js 的普通渲染。
import * as THREE from 'three';

const OL_COLOR = 0x14100c;   // 墨色描边
const OL_WIDTH = 0.012;      // 世界单位
const OL_MIN_F = 0.15;       // 太小的零件（眉毛、帽钉）不描
const OL_FAR = 32;           // 超过这个距离不画描边
const OVERLAY = 29;          // 飘字图层
const BLOOM = { strength: 0.35, radius: 0.4, threshold: 0.82, smooth: 0.12 };

const TOON_FN = [
  '// XR_LOOK_TOON',
  'float xrToon( float x ) {',
  '  float t = smoothstep( 0.0, 0.09, x ) * 0.55 + smoothstep( 0.36, 0.5, x ) * 0.45;',
  '  return mix( x, t, 0.7 );',
  '}',
  '',
].join('\n');
const TOON_NEEDLE = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';

const OL_HEAD = 'attribute vec3 olNormal;\nuniform float uOlW;\n// XR_LOOK_OL\n';
const OL_PROJECT = [
  '#include <project_vertex>',
  '{',
  '  float olF = length( olNormal );',
  '  vec3 olN = normalMatrix * olNormal;',
  '  float olL = length( olN );',
  '  olN = olL > 1e-6 ? olN / olL : vec3( 0.0 );',
  '  float olD = max( - mvPosition.z, 0.0 );',
  '  mvPosition.xyz += olN * ( uOlW * olF * clamp( olD * 0.14, 1.0, 2.4 ) );',
  '  gl_Position = projectionMatrix * mvPosition;',
  '}',
].join('\n');

const GRADE = {
  name: 'XrLookGrade',
  uniforms: {
    tDiffuse: { value: null }, uVig: { value: 0.26 }, uWarm: { value: 1.0 }, uAspect: { value: 1.0 },
    uRes: { value: new THREE.Vector2( 1, 1 ) },
    uImpact: { value: 0 }, uImpactDir: { value: new THREE.Vector2( 1, 0 ) },
  },
  vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: [
    '// XR_LOOK_POST',
    'uniform sampler2D tDiffuse;',
    'uniform float uVig;',
    'uniform float uWarm;',
    'uniform float uAspect;',
    'uniform vec2 uRes;',
    'uniform float uImpact;',
    'uniform vec2 uImpactDir;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec2 d = ( vUv - 0.5 ) * vec2( uAspect, 1.0 );',
    '  float r = length( d ) / ( 0.5 * length( vec2( uAspect, 1.0 ) ) );',
    '  vec4 c = texture2D( tDiffuse, vUv );',
    '  vec3 col = c.rgb;',
    // 冲击：只在有量时多采样，uImpact 为 0 时整段跳过
    '  if ( uImpact > 0.001 ) {',
    '    vec2 toC = vUv - 0.5;',
    '    float cd = length( toC );',
    '    vec2 rad = cd > 1e-5 ? toC / cd : vec2( 1.0, 0.0 );',
    // 方向去掉径向分量，只留切向：方向由 JS 给，屏幕上看得出左右翻转
    '    vec2 idr = uImpactDir - dot( uImpactDir, rad ) * rad;',
    '    float il = length( idr );',
    '    if ( il > 1e-4 ) idr = idr / il;',
    '    vec2 px = vec2( 1.0 ) / uRes;',
    // 合成后的偏移量约 2–6 像素：中心小、越靠边越大
    '    float amt = uImpact * ( 2.7 + 5.4 * clamp( r, 0.0, 1.0 ) );',
    // 主径向 + 少量切向：切向那点就是左右翻转能被看出来的地方
    '    vec2 ax = ( rad * 0.65 + idr * 0.35 ) * amt * px;',
    // 轻微径向模糊：朝中心多采三次，权重和仍为 1
    '    vec2 mv = -rad * ( amt * 1.0 ) * px;',
    '    vec3 base = c.rgb * 0.4;',
    '    base += texture2D( tDiffuse, vUv + mv * 0.33 ).rgb * 0.2;',
    '    base += texture2D( tDiffuse, vUv + mv * 0.66 ).rgb * 0.2;',
    '    base += texture2D( tDiffuse, vUv + mv ).rgb * 0.2;',
    // 色差只换 R/B 通道，亮度基本不丢；强度随 uImpact 增长
    '    float ch = clamp( uImpact * 1.1, 0.0, 1.0 );',
    '    base.r = mix( base.r, texture2D( tDiffuse, vUv + ax ).r, ch );',
    '    base.b = mix( base.b, texture2D( tDiffuse, vUv - ax ).b, ch );',
    '    col = mix( col, base, clamp( uImpact * 0.8, 0.0, 0.8 ) );',
    '  }',
    '  float l = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );',
    '  float hi = smoothstep( 0.04, 0.9, l );',
    '  vec3 tint = mix( vec3( 0.97, 0.99, 1.03 ), vec3( 1.05, 1.0, 0.9 ), hi );',
    '  col *= mix( vec3( 1.0 ), tint, uWarm );',
    '  col = max( mix( vec3( l ), col, 1.0 + 0.08 * uWarm ), 0.0 );',
    // 暗角脉冲：冲击时边缘再多压一层，不压成全黑
    '  col *= 1.0 - min( uVig * smoothstep( 0.45, 1.05, r ) + uImpact * 0.55 * smoothstep( 0.1, 1.0, r ), 0.9 );',
    '  gl_FragColor = vec4( col, c.a );',
    '}',
  ].join('\n'),
};

export default function (api) {
  const S = {
    olOff: false, toonOff: false, postOff: false,
    loading: false, warm: false, warming: false,
    scanT: 0, ovT: 0, overlay: [], warned: {},
    imp: 0, impT: 0, impDur: 0.15, impAmp: 0, impDirX: 1, impDirY: 0,
  };
  const post = { mods: null, p: null };
  const warn = (k, e) => { if (S.warned[k]) return; S.warned[k] = 1; console.warn('[look] ' + k, e); };
  const quality = () => { const q = +(api.settings && api.settings.quality); return isFinite(q) ? q : 1; };
  const isLit = m => !!(m && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial));

  // ---------------------------------------------------------------- 卡通光照
  let toonChunk = null;
  function getToonChunk() {
    if (toonChunk !== null) return toonChunk;
    toonChunk = '';
    try {
      const src = THREE.ShaderChunk && THREE.ShaderChunk.lights_physical_pars_fragment;
      if (src && src.indexOf(TOON_NEEDLE) >= 0) {
        toonChunk = TOON_FN + src.replace(TOON_NEEDLE, 'float dotNL = xrToon( saturate( dot( geometryNormal, directLight.direction ) ) );');
      }
    } catch (e) { toonChunk = ''; }
    return toonChunk;
  }
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function toonify(m) {
    if (!m || !m.isMeshStandardMaterial || m.userData.xrToon || S.toonOff) return;
    m.userData.xrToon = true;
    const prevOBC = own(m, 'onBeforeCompile') ? m.onBeforeCompile : null;
    const prevKey = own(m, 'customProgramCacheKey') ? m.customProgramCacheKey : null;
    m.onBeforeCompile = function (sh, r) {
      if (prevOBC) { try { prevOBC.call(this, sh, r); } catch (e) { warn('prev onBeforeCompile', e); } }
      if (S.toonOff) return;
      try {
        const ch = getToonChunk();
        if (ch) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', ch);
      } catch (e) { warn('toon patch', e); }
    };
    m.customProgramCacheKey = function () {
      let k = '';
      try { k = prevKey ? String(prevKey.call(this)) : prevOBC ? prevOBC.toString() : ''; } catch (e) { /* ignore */ }
      return k + (S.toonOff ? '|xrToon0' : '|xrToon1');
    };
    m.needsUpdate = true;
  }
  function killToon() {
    if (S.toonOff) return;
    S.toonOff = true;
    warn('toon shading disabled (shader error)');
    for (const f of api.G.fighters || []) {
      try { f.root.traverse(o => { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (m && m.userData && m.userData.xrToon) m.needsUpdate = true; }); } catch (e) { /* ignore */ }
    }
  }

  // ---------------------------------------------------------------- 描边
  const olW = { value: OL_WIDTH };
  const olMat = new THREE.MeshBasicMaterial({ color: OL_COLOR, side: THREE.BackSide });
  olMat.name = 'xrOutline';
  olMat.onBeforeCompile = sh => {
    try {
      sh.uniforms.uOlW = olW;
      sh.vertexShader = OL_HEAD + sh.vertexShader.replace('#include <project_vertex>', OL_PROJECT);
    } catch (e) { warn('outline patch', e); }
  };
  olMat.customProgramCacheKey = () => 'xrOutline1';

  function killOutline() {
    if (S.olOff) return;
    S.olOff = true;
    warn('outlines disabled (shader error)');
    for (const f of api.G.fighters || []) {
      const ud = f && f.root && f.root.userData;
      if (ud && ud.xrOls) { for (const o of ud.xrOls) o.visible = false; ud.xrVis = false; }
    }
  }

  // 同一位置的法线取平均：方块、圆柱的硬边不会裂开；按几何体缓存
  function smoothNormals(g) {
    if (g.userData.xrSmooth) return g.userData.xrSmooth;
    const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count;
    const acc = new Map(), keys = new Array(n);
    for (let i = 0; i < n; i++) {
      const k = Math.round(pos.getX(i) * 2000) + '|' + Math.round(pos.getY(i) * 2000) + '|' + Math.round(pos.getZ(i) * 2000);
      keys[i] = k;
      let a = acc.get(k);
      if (!a) acc.set(k, a = [0, 0, 0]);
      a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i);
    }
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = acc.get(keys[i]);
      let x = a[0], y = a[1], z = a[2], l = Math.hypot(x, y, z);
      if (l < 1e-5) { x = nor.getX(i); y = nor.getY(i); z = nor.getZ(i); l = Math.hypot(x, y, z) || 1; }
      out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
    }
    g.userData.xrSmooth = out;
    return out;
  }
  // 描边粗细系数：按零件第二大的尺寸，细小零件描得细
  function sizeF(m) {
    const g = m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, s = m.scale;
    const e = [(b.max.x - b.min.x) * Math.abs(s.x), (b.max.y - b.min.y) * Math.abs(s.y), (b.max.z - b.min.z) * Math.abs(s.z)].sort((p, q) => p - q);
    return Math.min(1, Math.max(0, (e[1] - 0.012) / 0.06));
  }

  const _m4 = new THREE.Matrix4(), _n3 = new THREE.Matrix3(), _v = new THREE.Vector3(), _n = new THREE.Vector3();
  // list: [{ m, f }]；local=true 时描边挂在网格自己身上（不做变换），否则挂在共同父节点上（顶点变换到父空间）
  function buildOutline(host, list, local) {
    let nv = 0, ni = 0;
    for (const it of list) { const g = it.m.geometry; const c = g.attributes.position.count; nv += c; ni += g.index ? g.index.count : c; }
    if (!nv) return null;
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
    const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const it of list) {
      const m = it.m, g = m.geometry, pos = g.attributes.position, cnt = pos.count;
      const sn = smoothNormals(g);
      if (local) _m4.identity(); else { m.updateMatrix(); _m4.copy(m.matrix); }
      _n3.getNormalMatrix(_m4);
      for (let i = 0; i < cnt; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_m4);
        const j = (vo + i) * 3;
        P[j] = _v.x; P[j + 1] = _v.y; P[j + 2] = _v.z;
        _n.set(sn[i * 3], sn[i * 3 + 1], sn[i * 3 + 2]).applyMatrix3(_n3).normalize().multiplyScalar(it.f);
        N[j] = _n.x; N[j + 1] = _n.y; N[j + 2] = _n.z;
      }
      if (g.index) { const ix = g.index; for (let k = 0; k < ix.count; k++) I[io++] = ix.getX(k) + vo; }
      else for (let k = 0; k < cnt; k++) I[io++] = k + vo;
      vo += cnt;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('olNormal', new THREE.BufferAttribute(N, 3));
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    geo.computeBoundingSphere();
    if (geo.boundingSphere) geo.boundingSphere.radius += OL_WIDTH * 2.4;
    const o = new THREE.Mesh(geo, olMat);
    o.name = 'xrOutline';
    o.userData.xrOutline = true; o.userData.noOutline = true;
    o.matrixAutoUpdate = false;
    // fighter.setWeapon 会把整棵树 castShadow 设成 true；描边永远不投影
    try { Object.defineProperty(o, 'castShadow', { get() { return false; }, set() { /* ignore */ }, configurable: true }); } catch (e) { o.castShadow = false; }
    o.receiveShadow = false;
    o.raycast = () => {};
    host.add(o);
    return o;
  }
  function under(o, root) { for (let p = o; p; p = p.parent) if (p === root) return true; return false; }

  function dress(f) {
    const root = f.root, ud = root.userData;
    ud.xrW = f.weapon;
    const J = (f.char && f.char.joints) || {};
    const animated = new Set();
    for (const k in J) { const o = J[k]; if (o && o.isMesh) animated.add(o); }
    const meshes = [];
    root.traverse(o => { if (o.isMesh && !o.userData.xrOutline) meshes.push(o); });
    const groups = new Map(), made = [];
    for (const m of meshes) {
      const mu = m.userData;
      const ms = Array.isArray(m.material) ? m.material : [m.material];
      if (!S.toonOff) for (const mt of ms) toonify(mt);
      if (mu.xrOlDone || S.olOff) continue;
      const mt = ms[0], g = m.geometry;
      if (mu.noOutline || !isLit(mt) || m.isInstancedMesh || m.isSkinnedMesh || !g || !g.attributes || !g.attributes.position || !g.attributes.normal) { mu.xrOlDone = true; continue; }
      if (mt.transparent || !m.visible) continue; // 暂时跳过（倒地淡出等），下次扫描再看
      mu.xrOlDone = true;
      const fct = sizeF(m);
      if (fct < OL_MIN_F) continue;
      if (animated.has(m) || !m.parent) made.push(buildOutline(m, [{ m, f: fct }], true));
      else { let a = groups.get(m.parent); if (!a) groups.set(m.parent, a = []); a.push({ m, f: fct }); }
    }
    for (const [p, list] of groups) made.push(buildOutline(p, list, false));
    const ols = (ud.xrOls || []).filter(o => under(o, root));
    for (const o of made) if (o) ols.push(o);
    ud.xrOls = ols;
    ud.xrVis = undefined;
    ud.outlined = true;
  }

  function syncFighters(dt) {
    const fs = (api.G && api.G.fighters) || [];
    S.scanT -= dt;
    const full = S.scanT <= 0;
    if (full) S.scanT = 0.5;
    const q = quality(), cam = api.camera.position, far2 = OL_FAR * OL_FAR;
    for (const f of fs) {
      if (!f || !f.root) continue;
      const ud = f.root.userData;
      try { if (!ud.outlined || ud.xrW !== f.weapon || full) dress(f); } catch (e) { warn('dress', e); ud.outlined = true; ud.xrW = f.weapon; }
      if (!ud.xrOls || !ud.xrOls.length) continue;
      const robe = f.char && f.char.materials && f.char.materials.robe;
      const vis = !S.olOff && q >= 1 && !(robe && (robe.transparent || robe.opacity < 0.98)) && cam.distanceToSquared(f.root.position) < far2;
      if (ud.xrVis !== vis) { ud.xrVis = vis; for (const o of ud.xrOls) o.visible = vis; }
    }
  }

  // ---------------------------------------------------------------- 后处理
  // 后处理模块按需异步加载；整句写在一行，自检脚本的 import 正则才不会啃掉半个表达式
  const MOD_BLOOM = 'three/addons/postprocessing/UnrealBloomPass.js';
  const MOD_PASS = 'three/addons/postprocessing/ShaderPass.js';
  const MOD_OUT = 'three/addons/postprocessing/OutputPass.js';
  function loadPost() {
    if (S.loading || S.postOff) return;
    S.loading = true;
    const p1 = import(MOD_BLOOM), p2 = import(MOD_PASS), p3 = import(MOD_OUT);
    Promise.all([p1, p2, p3]).then(([a, b, c]) => {
      if (!a.UnrealBloomPass || !b.ShaderPass || !c.OutputPass) throw new Error('missing exports');
      post.mods = { UnrealBloomPass: a.UnrealBloomPass, ShaderPass: b.ShaderPass, OutputPass: c.OutputPass };
    }).catch(e => { S.postOff = true; warn('postprocessing unavailable', e); });
  }
  function createPost() {
    const M = post.mods;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
    rt.texture.name = 'xrLook.scene';
    const rt2 = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    rt2.texture.name = 'xrLook.grade';
    const bloom = new M.UnrealBloomPass(new THREE.Vector2(4, 4), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    try { bloom.highPassUniforms.smoothWidth.value = BLOOM.smooth; } catch (e) { /* ignore */ }
    const grade = new M.ShaderPass(GRADE);
    const out = new M.OutputPass();
    bloom.renderToScreen = false; grade.renderToScreen = false; out.renderToScreen = true;
    post.p = { rt, rt2, bloom, grade, out, w: 0, h: 0, bs: 0 };
  }
  const _sz = new THREE.Vector2();
  // 每帧对一次尺寸：窗口缩放、perf 插件动态改像素比、画质切换都能跟上
  function syncSize(p, q) {
    api.renderer.getDrawingBufferSize(_sz);
    // 4 倍采样的半浮点目标每像素约 48 字节：大屏只用 2 倍，省下的显存比画质差别重要。
    // 按窗口尺寸判断而不是当前分辨率，免得自适应分辨率上下浮动时采样数来回切、反复重建渲染目标
    const big = innerWidth * innerHeight * Math.pow(Math.min(window.devicePixelRatio || 1, 2), 2) > 2.3e6;
    const w = Math.max(2, _sz.x | 0), h = Math.max(2, _sz.y | 0), bs = q >= 2 ? 1 : 0.5, smp = q >= 2 && !big ? 4 : 2;
    if (p.rt.samples !== smp) { p.rt.samples = smp; p.rt.dispose(); }
    if (w !== p.w || h !== p.h || bs !== p.bs) {
      p.rt.setSize(w, h); p.rt2.setSize(w, h);
      p.bloom.setSize(Math.max(4, Math.round(w * bs)), Math.max(4, Math.round(h * bs)));
      p.w = w; p.h = h; p.bs = bs;
      // 冲击的色差按像素算，尺寸变了要跟着更新
      p.grade.uniforms.uRes.value.set(w, h);
    }
    p.grade.uniforms.uAspect.value = w / h;
  }
  // 渲染到线性目标需要另一套着色器变体：先异步编译好再切换，避免卡顿
  function warmUp() {
    const p = post.p, r = api.renderer;
    if (!p || S.warming) return;
    S.warming = true;
    let done = false;
    const finish = () => { if (done) return; done = true; S.warming = false; S.warm = true; };
    try {
      syncSize(p, quality());
      const prev = r.getRenderTarget();
      let pr = null;
      r.setRenderTarget(p.rt);
      try { pr = typeof r.compileAsync === 'function' ? r.compileAsync(api.scene, api.camera) : null; } finally { r.setRenderTarget(prev); }
      if (pr && typeof pr.then === 'function') { pr.then(finish, finish); setTimeout(finish, 4000); } else finish();
    } catch (e) { warn('warm-up', e); finish(); }
  }
  function scanOverlay(dt) {
    S.ovT -= dt || 0;
    if (S.ovT > 0) return;
    S.ovT = 2;
    const list = [], bit = 1 << OVERLAY;
    api.scene.traverse(o => {
      if (!o.isSprite) return;
      const m = o.material;
      if (m && m.depthTest === false && m.toneMapped === false) { if (o.layers.mask !== bit) o.layers.set(OVERLAY); list.push(o); }
    });
    S.overlay = list;
  }
  function drawOverlay(r, cam) {
    if (!S.overlay.length) return;
    const parents = new Set();
    for (const s of S.overlay) if (s.visible && s.parent) parents.add(s.parent);
    if (!parents.size) return;
    const ac = r.autoClear, au = r.shadowMap.autoUpdate, mask = cam.layers.mask;
    r.autoClear = false; r.shadowMap.autoUpdate = false;
    cam.layers.mask = 1 << OVERLAY;
    try {
      r.setRenderTarget(null);
      for (const par of parents) {
        if (par.isScene) { for (const s of S.overlay) if (s.parent === par && s.visible) r.render(s, cam); }
        else r.render(par, cam);
      }
    } finally { r.autoClear = ac; r.shadowMap.autoUpdate = au; cam.layers.mask = mask; }
  }
  function renderPost(q, dt) {
    const p = post.p, r = api.renderer, cam = api.camera;
    const gl = r.getContext();
    if (gl && gl.isContextLost && gl.isContextLost()) return false;
    syncSize(p, q);
    scanOverlay(dt);
    const bit = 1 << OVERLAY, mask = cam.layers.mask | bit, prev = r.getRenderTarget();
    try {
      cam.layers.mask = mask & ~bit;
      r.setRenderTarget(p.rt);
      r.render(api.scene, cam);
      cam.layers.mask = mask;
      p.bloom.render(r, null, p.rt, dt, false);
      let src = p.rt;
      if (q >= 2) { p.grade.render(r, p.rt2, p.rt, dt, false); src = p.rt2; }
      p.out.render(r, null, src, dt, false);
      drawOverlay(r, cam);
    } finally {
      cam.layers.mask = mask;
      r.setRenderTarget(prev);
    }
    return true;
  }

  // ---------------------------------------------------------------- 屏幕冲击
  // 后处理只有中/高画质才有，这一层 DOM 是底座：低画质也能感到重击。
  // z-index 9：高于 canvas（无 z-index），低于 #hud（10），HUD 和飘字都不会被压住。
  const IMPACT_STYLE = [
    '#xrImpact{position:fixed;inset:0;pointer-events:none;z-index:9;opacity:0;will-change:opacity;',
    'background:radial-gradient(ellipse at center,rgba(255,246,228,.10) 0%,rgba(255,236,202,.05) 26%,',
    'rgba(0,0,0,0) 52%,rgba(12,6,2,.34) 78%,rgba(4,2,1,.62) 100%)}',
    '#xrImpact.gold{background:radial-gradient(ellipse at center,rgba(255,240,192,.20) 0%,rgba(255,220,140,.10) 26%,',
    'rgba(0,0,0,0) 54%,rgba(44,28,6,.30) 78%,rgba(20,12,2,.56) 100%)}',
  ].join('');
  let impEl = null;
  function ensureImpactDom() {
    if (impEl) return impEl;
    try {
      if (!document.getElementById('xr-impact-css')) {
        const st = document.createElement('style');
        st.id = 'xr-impact-css'; st.textContent = IMPACT_STYLE;
        (document.head || document.documentElement).appendChild(st);
      }
      const d = document.createElement('div');
      d.id = 'xrImpact';
      // 插在 #hud 之前：DOM 顺序靠前，同叠层时被 HUD 盖住
      const hud = document.getElementById('hud');
      if (hud && hud.parentNode) hud.parentNode.insertBefore(d, hud);
      else document.body.appendChild(d);
      impEl = d;
    } catch (e) { impEl = null; warn('impact dom', e); }
    return impEl;
  }
  const _impV = new THREE.Vector3(), _impQ = new THREE.Quaternion();
  // amount: 0–1；dirX/dirY: 世界 XZ 的推动方向（dirY 是地面的 Z 轴）；gold: 弹反的暖金配色
  function impact(amount, dirX, dirY, gold) {
    try {
      const a = Math.max(0, Math.min(1, +amount || 0));
      if (a <= 0) return;
      let dx = +dirX || 0, dz = +dirY || 0;
      // 世界方向转到相机切平面：只借相机朝向，不做透视，镜头背后也不翻符号。
      // 方向算失败只该丢方向，不该连 DOM 脉冲一起丢，所以单独包一层
      try {
        const cam = api.camera;
        if (cam && (dx || dz)) {
          _impV.set(dx, 0, dz).applyQuaternion(_impQ.copy(cam.quaternion).invert());
          dx = _impV.x; dz = _impV.y;   // 屏幕右、屏幕上
        }
      } catch (e) { dx = 1; dz = 0; }
      const l = Math.hypot(dx, dz);
      // 正对镜头看不出来时给个默认横向，免得除零
      if (l > 1e-3) { S.impDirX = dx / l; S.impDirY = dz / l; }
      else { S.impDirX = 1; S.impDirY = 0; }
      // 后处理只记峰值：连打时量不叠加，避免糊成一片
      if (a > S.imp) S.imp = a;
      const el = ensureImpactDom();
      if (!el) return;
      el.classList.toggle('gold', !!gold);
      // 120–180ms 的脉冲；重击更长更亮
      const amp = 0.10 + 0.55 * a;
      const k = S.impT > 0 && S.impDur > 0 ? S.impT / S.impDur : 0;
      const cur = S.impAmp * Math.pow(k, 0.8);   // 连打时不许亮度往上跳，只允许更强的命中接管
      S.impDur = 0.12 + 0.06 * a;
      S.impAmp = Math.max(amp, cur);
      S.impT = S.impDur;
      el.style.opacity = S.impAmp.toFixed(3);
    } catch (e) { warn('impact', e); }
  }
  // 每帧：后处理量指数衰减，DOM 脉冲按剩余时间收线
  function tickImpact(dt) {
    if (S.imp > 0) {
      S.imp *= Math.exp(-dt * 9);
      if (S.imp < 0.004) S.imp = 0;   // 收敛到 0，之后的帧不做无用功
    }
    const gu = post.p && post.p.grade && post.p.grade.uniforms;
    if (gu) {
      gu.uImpact.value = S.imp;
      if (S.imp > 0) gu.uImpactDir.value.set(S.impDirX, S.impDirY);
    }
    if (S.impT > 0) {
      S.impT -= dt;
      if (S.impT <= 0) {
        S.impT = 0;
        if (impEl) { impEl.style.opacity = '0'; impEl.classList.remove('gold'); }
      } else if (impEl) {
        const k = S.impT / S.impDur;      // 1 → 0
        impEl.style.opacity = (S.impAmp * Math.pow(k, 0.8)).toFixed(3);
      }
    }
  }

  // ---------------------------------------------------------------- 着色器出错 → 关掉对应功能
  try {
    const dbg = api.renderer.debug;
    if (dbg) {
      const prevErr = dbg.onShaderError;
      dbg.onShaderError = function (gl, program, vs, fs) {
        let src = '';
        try { src = (gl.getShaderSource(vs) || '') + (gl.getShaderSource(fs) || ''); } catch (e) { /* ignore */ }
        if (src.indexOf('XR_LOOK_TOON') >= 0) killToon();
        if (src.indexOf('XR_LOOK_OL') >= 0) killOutline();
        if (src.indexOf('XR_LOOK_POST') >= 0) { S.postOff = true; warn('grade shader failed'); }
        if (typeof prevErr === 'function') { try { prevErr.apply(this, arguments); } catch (e) { /* ignore */ } return; }
        try {
          console.error('THREE.WebGLProgram: Shader Error\nProgram Info Log: ' + gl.getProgramInfoLog(program) +
            '\nVERTEX: ' + (gl.getShaderInfoLog(vs) || '') + '\nFRAGMENT: ' + (gl.getShaderInfoLog(fs) || ''));
        } catch (e) { /* ignore */ }
      };
    }
  } catch (e) { /* ignore */ }

  try { loadPost(); } catch (e) { warn('load', e); }
  api.look = {
    state: S, post, dress, impact,
    disablePost() { S.postOff = true; },
  };

  // 命中强度：弹反和破防是特殊反馈，其余按轻重分档
  function hitAmp(att, vic, info, r) {
    const p = api.G && api.G.player;
    const involved = !!p && (att === p || vic === p);
    if (r.type === 'parry') return involved ? { a: 0.5, gold: true } : null;
    if (r.type === 'guardBreak') return involved ? { a: 0.6, gold: false } : null;
    if (r.type !== 'hit') return null;
    if (!involved) return null;
    if (info.special) return { a: 1.0, gold: false };
    if (info.knock && info.knock !== 'light') return { a: 0.7, gold: false };
    return { a: 0.28, gold: false };
  }
  // 命中方向：用攻击的世界 XZ 方向，玩家挨打时反过来，屏幕像是从受击侧被推了一下
  function hitDir(att, vic, info) {
    try {
      const d = info.dir || { x: 0, z: 1 };
      const s = vic === (api.G && api.G.player) ? -1 : 1;
      return [d.x * s, d.z * s];
    } catch (e) { return [1, 0]; }
  }

  return {
    worldChanged() { S.scanT = 0; S.ovT = 0; S.warm = false; },
    matchStart() { S.scanT = 0; S.imp = 0; S.impT = 0; S.impAmp = 0;
      if (impEl) { impEl.style.opacity = '0'; impEl.classList.remove('gold'); } },

    hit(att, vic, info, r) {
      try {
        if (!r || !vic) return;
        const G = api.G;
        if (!G || !G.running || G.mode === 'attract') return;
        const h = hitAmp(att, vic, info || {}, r);
        if (!h) return;
        const d = hitDir(att, vic, info || {});
        impact(h.a, d[0], d[1], h.gold);
      } catch (e) { warn('hit impact', e); }
    },

    render(realDt) {
      const dt = realDt || 0;
      try { tickImpact(dt); } catch (e) { warn('impact tick', e); }
      try { syncFighters(dt); } catch (e) { warn('outline sync', e); }
      const q = quality();
      const keep = () => { try { api.camera.layers.enable(OVERLAY); } catch (e) { /* ignore */ } return undefined; };
      if (S.postOff || q < 1) return keep();
      if (!post.mods) { loadPost(); return keep(); }
      try {
        if (!post.p) createPost();
        if (!S.warm) { warmUp(); return keep(); }
        return renderPost(q, dt) ? true : keep();
      } catch (e) {
        S.postOff = true;
        warn('postprocessing disabled', e);
        try { api.renderer.setRenderTarget(null); } catch (e2) { /* ignore */ }
        return keep();
      }
    },
  };
}
