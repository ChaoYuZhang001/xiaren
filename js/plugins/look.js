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
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.26 }, uWarm: { value: 1.0 }, uAspect: { value: 1.0 } },
  vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: [
    '// XR_LOOK_POST',
    'uniform sampler2D tDiffuse;',
    'uniform float uVig;',
    'uniform float uWarm;',
    'uniform float uAspect;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec4 c = texture2D( tDiffuse, vUv );',
    '  vec3 col = c.rgb;',
    '  float l = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );',
    '  float hi = smoothstep( 0.04, 0.9, l );',
    '  vec3 tint = mix( vec3( 0.97, 0.99, 1.03 ), vec3( 1.05, 1.0, 0.9 ), hi );',
    '  col *= mix( vec3( 1.0 ), tint, uWarm );',
    '  col = max( mix( vec3( l ), col, 1.0 + 0.08 * uWarm ), 0.0 );',
    '  vec2 d = ( vUv - 0.5 ) * vec2( uAspect, 1.0 );',
    '  float r = length( d ) / ( 0.5 * length( vec2( uAspect, 1.0 ) ) );',
    '  col *= 1.0 - uVig * smoothstep( 0.45, 1.05, r );',
    '  gl_FragColor = vec4( col, c.a );',
    '}',
  ].join('\n'),
};

export default function (api) {
  const S = {
    olOff: false, toonOff: false, postOff: false,
    loading: false, warm: false, warming: false,
    scanT: 0, ovT: 0, overlay: [], warned: {},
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
  function loadPost() {
    if (S.loading || S.postOff) return;
    S.loading = true;
    Promise.all([
      import('three/addons/postprocessing/UnrealBloomPass.js'),
      import('three/addons/postprocessing/ShaderPass.js'),
      import('three/addons/postprocessing/OutputPass.js'),
    ]).then(([a, b, c]) => {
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
  api.look = { state: S, post, dress, disablePost() { S.postOff = true; } };

  return {
    worldChanged() { S.scanT = 0; S.ovT = 0; S.warm = false; },
    matchStart() { S.scanT = 0; },
    render(realDt) {
      const dt = realDt || 0;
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
