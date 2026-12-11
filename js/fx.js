// 特效系统：刀光、火花、血、尘土、冲击波、气爆、光晕、飘字。
// 所有对象预先分配并复用，update(dt) 推进一切，运行期不产生持续分配。
import * as THREE from 'three';

const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ---------------------------------------------------------------------------
// 程序纹理
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function canvasTexture(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 刀光横截面：v=1 为刃尖（亮），v=0 为刃根（透明）
function trailTexture() {
  const c = makeCanvas(4, 128), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0.0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.03, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.1, 'rgba(255,255,255,1)');
  gr.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.62, 'rgba(255,255,255,0.18)');
  gr.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
  return canvasTexture(c);
}

// 兵器专属刀光的通用横截面：stops 为 [v, alpha]，v=1 刃尖、v=0 刃根。
// 都是创建期画一次的静态纹理，运行期只换材质不重画。
function trailStrip(stops, w = 4, h = 128) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, h);
  for (let i = 0; i < stops.length; i++) gr.addColorStop(stops[i][0], `rgba(255,255,255,${stops[i][1]})`);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  return canvasTexture(c);
}
// 剑：极细的一条亮线，离开刃尖很快收暗
function trailSharpTexture() {
  return trailStrip([[0, 0], [0.03, 0.35], [0.085, 1], [0.14, 0.85], [0.26, 0.2], [0.5, 0.05], [1, 0]]);
}
// 刀：宽厚的暖色带，中段保持亮度，边缘柔和
function trailBandTexture() {
  return trailStrip([[0, 0], [0.03, 0.55], [0.1, 0.9], [0.28, 0.85], [0.55, 0.55], [0.8, 0.2], [1, 0]]);
}
// 枪：细长拖尾，最亮点紧贴刃尖
function trailTipTexture() {
  return trailStrip([[0, 0], [0.02, 0.85], [0.06, 1], [0.12, 0.5], [0.28, 0.18], [0.55, 0.06], [1, 0]]);
}
// 双刺：中间断开的两段亮带，挥动时像两道短光
function trailTwinTexture() {
  return trailStrip([[0, 0], [0.03, 0.85], [0.09, 0.3], [0.18, 0.04], [0.36, 0.05],
    [0.42, 0.6], [0.47, 0.9], [0.53, 0.55], [0.62, 0.1], [0.8, 0.02], [1, 0]]);
}
// 锤：宽而钝的低亮带，掺颗粒，看起来像抡起的尘
function trailDustTexture() {
  const c = makeCanvas(32, 128), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0.0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.08, 'rgba(255,255,255,0.22)');
  gr.addColorStop(0.24, 'rgba(255,255,255,0.36)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.3)');
  gr.addColorStop(0.78, 'rgba(255,255,255,0.16)');
  gr.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 128);
  // 稀疏亮尘：避免锤光像一条干净的光带
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26; i++) {
    const y = rand(8, 120), r = rand(1.5, 5);
    const rg = g.createRadialGradient(16, y, 0, 16, y, r);
    rg.addColorStop(0, 'rgba(255,255,255,0.22)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(16, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  return canvasTexture(c);
}
// 拳：极短的白色弧光，离刃尖稍远就消失
function trailArcTexture() {
  return trailStrip([[0, 0], [0.03, 0.7], [0.09, 1], [0.17, 0.6], [0.32, 0.12], [0.55, 0.02], [1, 0]]);
}

// 发光粒子图集：左半 = 柔光圆，右半 = 星芒
function glowAtlas() {
  const c = makeCanvas(128, 64), g = c.getContext('2d');
  let gr = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.15, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.42, 'rgba(255,255,255,0.28)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);

  g.save();
  g.translate(96, 32);
  gr = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.12, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.22)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(-32, -32, 64, 64);
  g.globalCompositeOperation = 'lighter';
  const rays = [
    { a: 0, len: 31, w: 3, o: 0.95 }, { a: Math.PI / 2, len: 31, w: 3, o: 0.95 },
    { a: Math.PI / 4, len: 19, w: 2, o: 0.55 }, { a: -Math.PI / 4, len: 19, w: 2, o: 0.55 },
  ];
  for (const r of rays) {
    g.save();
    g.rotate(r.a);
    const lg = g.createLinearGradient(-r.len, 0, r.len, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, `rgba(255,255,255,${r.o})`);
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.fillRect(-r.len, -r.w / 2, r.len * 2, r.w);
    g.restore();
  }
  g.restore();
  return canvasTexture(c);
}

// 普通混合粒子图集：左半 = 烟尘团，右半 = 液滴
function puffAtlas() {
  const c = makeCanvas(128, 64), g = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    const x = 32 + rand(-9, 9), y = 32 + rand(-9, 9), r = rand(9, 17);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.32)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.14)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const gr = g.createRadialGradient(96, 32, 0, 96, 32, 28);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.8, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(64, 0, 64, 64);
  return canvasTexture(c);
}

function ringTexture() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0)');
  gr.addColorStop(0.78, 'rgba(255,255,255,0.22)');
  gr.addColorStop(0.92, 'rgba(255,255,255,1)');
  gr.addColorStop(0.965, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return canvasTexture(c);
}

// 冲击波立壁：底部亮，顶部透明（圆柱 uv: 顶 v=1，底 v=0）
function shellTexture() {
  const c = makeCanvas(4, 64), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  gr.addColorStop(0.9, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0.5)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return canvasTexture(c);
}

// 光晕：竖向椭圆，中心略空，避免把人物冲白
function auraTexture() {
  const c = makeCanvas(128, 256), g = c.getContext('2d');
  g.save();
  g.translate(64, 128);
  g.scale(1, 2);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 62);
  gr.addColorStop(0, 'rgba(255,255,255,0.22)');
  gr.addColorStop(0.42, 'rgba(255,255,255,0.5)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.2)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(-64, -64, 128, 128);
  g.restore();
  return canvasTexture(c);
}

function bloodDecalTexture() {
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  g.fillStyle = 'rgba(78,4,4,1)';
  g.globalAlpha = 0.9;
  for (let i = 0; i < 10; i++) {
    const a = rand(0, Math.PI * 2), d = rand(0, 16);
    g.beginPath();
    g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rand(10, 22), 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 18; i++) {
    const a = rand(0, Math.PI * 2), d = rand(30, 58);
    g.globalAlpha = rand(0.55, 0.9);
    g.beginPath();
    g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rand(1.5, 5), 0, Math.PI * 2);
    g.fill();
    // 溅射拖尾
    g.globalAlpha = 0.5;
    g.beginPath();
    g.ellipse(64 + Math.cos(a) * d * 0.75, 64 + Math.sin(a) * d * 0.75, rand(4, 9), rand(1, 2.4), a, 0, Math.PI * 2);
    g.fill();
  }
  // 中心深色
  g.globalAlpha = 0.5;
  g.fillStyle = 'rgba(40,0,0,1)';
  g.beginPath(); g.arc(64, 64, 14, 0, Math.PI * 2); g.fill();
  return canvasTexture(c, true);
}

// 足迹图集：左半 = 雪地脚印，右半 = 水面涟漪（竖向居中，占 v 的 1/6..5/6）。
// 两张合成一张，脚印池就能一次画完，不用两种材质两遍绘制。
function footstepAtlas() {
  const c = makeCanvas(256, 192), g = c.getContext('2d');
  // 柔边椭圆：先缩放画布再画径向渐变，省得用 blur 滤镜
  const soft = (x, y, rx, ry, rgb, a) => {
    g.save();
    g.translate(x, y); g.scale(rx, ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(0.55, `rgba(${rgb},${a * 0.82})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
    g.restore();
  };

  // ---- 左半：靴印。趾尖落在低 v（即 +Z，旋转后朝人物正面） ----
  // 外圈被挤起的亮雪
  soft(64, 100, 52, 86, '255,255,255', 0.3);
  // 前掌、腰、后跟
  soft(64, 134, 30, 42, '86,108,136', 0.66);
  soft(64, 96, 19, 22, '86,108,136', 0.5);
  soft(64, 58, 24, 28, '86,108,136', 0.6);
  // 脚趾的几个小坑
  for (let i = 0; i < 4; i++) {
    soft(44 + i * 13, 166 - Math.abs(i - 1.5) * 5, 6, 8, '70,92,120', 0.55);
  }
  // 鞋底横纹，只压在前掌的暗部上
  g.save();
  g.beginPath(); g.ellipse(64, 100, 34, 74, 0, 0, Math.PI * 2); g.clip();
  g.strokeStyle = 'rgba(120,142,166,0.35)';
  g.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.ellipse(64, 82 + i * 18, 22 - i * 2, 5, 0, Math.PI * 0.05, Math.PI * 0.95);
    g.stroke();
  }
  g.restore();

  // ---- 右半：涟漪。两道细环，外亮内淡 ----
  const ring = (r0, r1, thick, a) => {
    const gr = g.createRadialGradient(192, 96, 0, 192, 96, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(Math.max(0, r0 - thick), 'rgba(255,255,255,0)');
    gr.addColorStop(r0, `rgba(255,255,255,${a})`);
    gr.addColorStop(r1, 'rgba(255,255,255,0)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(192, 96, 64, 0, Math.PI * 2); g.fill();
  };
  ring(0.95, 1.0, 0.06, 0.95);
  ring(0.7, 0.78, 0.04, 0.32);

  return canvasTexture(c, true);
}

// ---------------------------------------------------------------------------
// 着色器
// ---------------------------------------------------------------------------
const POINTS_VS = /* glsl */`
attribute float aSize;
attribute float aAlpha;
attribute float aTex;
attribute vec3 aColor;
uniform float uHalfH;
varying vec3 vColor;
varying float vAlpha;
varying float vTex;
#include <fog_pars_vertex>
void main() {
  vColor = aColor; vAlpha = aAlpha; vTex = aTex;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float z = max(0.05, -mvPosition.z);
  gl_PointSize = aAlpha > 0.0 ? aSize * projectionMatrix[1][1] * uHalfH / z : 0.0;
  #include <fog_vertex>
}`;

const POINTS_FS = /* glsl */`
uniform sampler2D map;
varying vec3 vColor;
varying float vAlpha;
varying float vTex;
#include <fog_pars_fragment>
void main() {
  vec2 uv = vec2((gl_PointCoord.x + vTex) * 0.5, 1.0 - gl_PointCoord.y);
  vec4 t = texture2D(map, uv);
  float a = t.a * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// 火花拖影：每颗火花一个面向镜头的细长四边形
const STREAK_VS = /* glsl */`
attribute vec3 aOther;
attribute float aSide;
attribute float aHead;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uWidth;
varying vec3 vColor;
varying float vA;
varying float vSide;
varying float vHead;
void main() {
  vColor = aColor; vA = aAlpha; vSide = aSide; vHead = aHead;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vec4 o = modelViewMatrix * vec4(aOther, 1.0);
  vec2 d = p.xy - o.xy;
  if (aHead < 0.5) d = -d;
  float L = length(d);
  d = L > 1e-5 ? d / L : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  p.xy += n * aSide * uWidth;
  p.xy += d * (aHead * 2.0 - 1.0) * uWidth;
  gl_Position = aAlpha > 0.0 ? projectionMatrix * p : vec4(0.0, 0.0, -2.0, 1.0);
}`;

const STREAK_FS = /* glsl */`
varying vec3 vColor;
varying float vA;
varying float vSide;
varying float vHead;
void main() {
  float a = vA * (1.0 - vSide * vSide) * mix(0.1, 1.0, vHead);
  if (a < 0.003) discard;
  vec3 c = mix(vColor, vec3(1.0), 0.55 * vHead * vHead);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

const FRESNEL_VS = /* glsl */`
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRESNEL_FS = /* glsl */`
uniform vec3 uColor;
uniform float uAlpha;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float a = (pow(f, 2.2) * 0.95 + 0.07) * uAlpha;
  gl_FragColor = vec4(uColor * (0.7 + f * 0.8), a);
  #include <colorspace_fragment>
}`;

const DECAL_VS = /* glsl */`
attribute float aAlpha;
varying vec2 vUv;
varying float vA;
#include <fog_pars_vertex>
void main() {
  vUv = uv; vA = aAlpha;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const DECAL_FS = /* glsl */`
uniform sampler2D map;
varying vec2 vUv;
varying float vA;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(t.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// 足迹：aKind 选图集左半（脚印）或右半（涟漪），其余与血迹贴花一致
const FSTEP_VS = /* glsl */`
attribute float aAlpha;
attribute float aKind;
varying vec2 vUv;
varying float vA;
#include <fog_pars_vertex>
void main() {
  vUv = vec2(uv.x * 0.5 + aKind * 0.5, uv.y);
  vA = aAlpha;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// ---------------------------------------------------------------------------
const TRAIL_SAMPLES = 14;
const TRAIL_SUB = 4;
const TRAIL_LIFE = 0.2;
const TRAIL_MIN_DT = 1 / 90;
const TRAIL_POOL = 16;
const TRAIL_MAX_PAIRS = (TRAIL_SAMPLES - 1) * TRAIL_SUB + 1;

const ADD_CAP = 900;
const NORM_CAP = 600;
const STREAK_CAP = 320;
const DECAL_CAP = 64;
const FOOT_CAP = 120;      // 同屏足迹上限（脚印/涟漪/尘土共用）
const GRING_POOL = 4;      // 贴地冲击环
const RING_POOL = 6;
const BURST_POOL = 4;
const TEXT_POOL = 24;
const LIGHT_POOL = 2;

export function createFX(scene, camera) {
  const root = new THREE.Group();
  root.name = 'fx';
  scene.add(root);

  let now = 0;
  let groundFn = null;

  const camPos = new THREE.Vector3();
  const _c = new THREE.Color();
  const _c2 = new THREE.Color();
  const _white = new THREE.Color(1, 1, 1);
  const _v = new THREE.Vector3();
  const _d = new THREE.Vector3();
  const _r = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _up = new THREE.Vector3(0, 1, 0);
  const _v2 = new THREE.Vector2();

  const geos = [], mats = [], texs = [];

  function color(c, def) {
    if (c === undefined || c === null) return _c.set(def);
    if (c.isColor) return _c.copy(c);
    return _c.set(c);
  }
  function ground(x, y, z) {
    if (!groundFn) return y >= -0.3 ? 0 : -Infinity; // 未提供地面函数时假设地面 y=0
    try {
      const g = groundFn(x, z, y);
      return Number.isFinite(g) ? g : -Infinity;
    } catch (e) { return -Infinity; }
  }
  // 单位随机向量
  function randUnit(out) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return out.set(Math.cos(a) * s, u, Math.sin(a) * s);
  }
  // 方向：给定则归一化，否则随机偏上
  function dirOf(d, out) {
    if (d && Number.isFinite(d.x)) {
      out.set(d.x, d.y, d.z);
      const l = out.length();
      if (l > 1e-4) return out.multiplyScalar(1 / l);
    }
    randUnit(out); out.y = Math.abs(out.y) * 0.6 + 0.3;
    return out.normalize();
  }

  const texTrail = trailTexture(), texGlow = glowAtlas(), texPuff = puffAtlas();
  const texRing = ringTexture(), texShell = shellTexture(), texAura = auraTexture();
  const texBlood = bloodDecalTexture();
  const texSteps = footstepAtlas();
  texs.push(texTrail, texGlow, texPuff, texRing, texShell, texAura, texBlood, texSteps);

  // -------------------------------------------------------------------------
  // 灯光闪烁（少量常驻点光源，强度为 0 时不可见）
  // -------------------------------------------------------------------------
  const lights = [];
  for (let i = 0; i < LIGHT_POOL; i++) {
    const L = new THREE.PointLight(0xffffff, 0, 9, 2);
    L.castShadow = false;
    root.add(L);
    lights.push({ L, t: 0, dur: 1, peak: 0 });
  }
  function flash(x, y, z, c, peak, dur) {
    let best = lights[0];
    for (const o of lights) if (o.L.intensity < best.L.intensity) best = o;
    if (best.L.intensity > peak) return;
    best.L.position.set(x, y, z);
    best.L.color.copy(c);
    best.peak = peak; best.dur = dur; best.t = 0;
    best.L.intensity = peak;
  }
  function updateLights(dt) {
    for (const o of lights) {
      if (o.L.intensity <= 0) continue;
      o.t += dt;
      const k = 1 - o.t / o.dur;
      o.L.intensity = k > 0 ? o.peak * k * k : 0;
    }
  }

  // -------------------------------------------------------------------------
  // 点粒子池（加色 / 普通混合 两套）
  // -------------------------------------------------------------------------
  function makePointPool(cap, additive, map) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(cap * 3), col = new Float32Array(cap * 3);
    const alpha = new Float32Array(cap), size = new Float32Array(cap), tex = new Float32Array(cap);
    const attr = (name, arr, n) => {
      const a = new THREE.BufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    const aPos = attr('position', pos, 3), aCol = attr('aColor', col, 3);
    const aAlpha = attr('aAlpha', alpha, 1), aSize = attr('aSize', size, 1), aTex = attr('aTex', tex, 1);
    const fog = !additive;
    const uniforms = fog ? THREE.UniformsUtils.merge([THREE.UniformsLib.fog]) : {};
    uniforms.map = { value: map };
    uniforms.uHalfH = { value: 400 };
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: POINTS_VS, fragmentShader: POINTS_FS,
      transparent: true, depthWrite: false, fog,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: !additive,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = additive ? 12 : 10;
    pts.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(_v2);
      uniforms.uHalfH.value = _v2.y * 0.5;
    };
    root.add(pts);
    geos.push(geo); mats.push(mat);
    return {
      cap, next: 0, live: 0, dirty: false,
      pos, col, alpha, size, tex, aPos, aCol, aAlpha, aSize, aTex,
      vel: new Float32Array(cap * 3), life: new Float32Array(cap), max: new Float32Array(cap),
      s0: new Float32Array(cap), s1: new Float32Array(cap), a0: new Float32Array(cap),
      grav: new Float32Array(cap), drag: new Float32Array(cap), fin: new Float32Array(cap),
      gy: new Float32Array(cap), kind: new Uint8Array(cap),
    };
  }
  const ADD = makePointPool(ADD_CAP, true, texGlow);
  const NORM = makePointPool(NORM_CAP, false, texPuff);

  // kind: 0 = 落地停住, 1 = 血滴（落地留血迹）, 2 = 弹跳
  function emit(P, x, y, z, vx, vy, vz, c, life, s0, s1, a0, grav, drag, tex, fin, kind, gy) {
    const i = P.next;
    P.next = (i + 1) % P.cap;
    if (P.life[i] <= 0) P.live++;
    const i3 = i * 3;
    P.pos[i3] = x; P.pos[i3 + 1] = y; P.pos[i3 + 2] = z;
    P.vel[i3] = vx; P.vel[i3 + 1] = vy; P.vel[i3 + 2] = vz;
    P.col[i3] = c.r; P.col[i3 + 1] = c.g; P.col[i3 + 2] = c.b;
    P.life[i] = life; P.max[i] = life;
    P.s0[i] = s0; P.s1[i] = s1; P.a0[i] = a0;
    P.grav[i] = grav; P.drag[i] = drag; P.tex[i] = tex; P.fin[i] = fin;
    P.kind[i] = kind || 0;
    P.gy[i] = gy === undefined ? -1e9 : Math.max(gy, -1e9);
    P.size[i] = s0;
    P.alpha[i] = fin > 0 ? 0 : a0;
  }

  function updatePool(P, dt) {
    if (P.live === 0) {
      if (P.dirty) {
        P.aAlpha.needsUpdate = true;
        P.dirty = false;
      }
      return;
    }
    const { pos, vel, life, max, alpha, size } = P;
    for (let i = 0; i < P.cap; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { alpha[i] = 0; life[i] = 0; P.live--; continue; }
      const i3 = i * 3;
      const f = Math.max(0, 1 - P.drag[i] * dt);
      vel[i3] *= f; vel[i3 + 1] = vel[i3 + 1] * f - P.grav[i] * dt; vel[i3 + 2] *= f;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      const gy = P.gy[i];
      if (pos[i3 + 1] < gy) {
        const kind = P.kind[i];
        if (kind === 1) {
          if (Math.random() < 0.4) addDecal(pos[i3], gy, pos[i3 + 2], P.s0[i] * rand(3, 6));
          alpha[i] = 0; life[i] = 0; P.live--;
          continue;
        }
        pos[i3 + 1] = gy + 0.005;
        if (kind === 2) {
          vel[i3 + 1] = -vel[i3 + 1] * 0.3; vel[i3] *= 0.6; vel[i3 + 2] *= 0.6;
        } else {
          vel[i3 + 1] = 0; vel[i3] *= 0.5; vel[i3 + 2] *= 0.5;
        }
      }
      const k = 1 - life[i] / max[i];
      const e = 1 - (1 - k) * (1 - k);
      size[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * e;
      const fin = P.fin[i];
      alpha[i] = P.a0[i] * (1 - k) * (fin > 0 ? Math.min(1, k / fin) : 1);
    }
    P.aPos.needsUpdate = true; P.aCol.needsUpdate = true; P.aAlpha.needsUpdate = true;
    P.aSize.needsUpdate = true; P.aTex.needsUpdate = true;
    P.dirty = true;
  }

  // -------------------------------------------------------------------------
  // 火花拖影池
  // -------------------------------------------------------------------------
  const ST = (() => {
    const cap = STREAK_CAP, nv = cap * 4;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(nv * 3), other = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
    const alpha = new Float32Array(nv), side = new Float32Array(nv), head = new Float32Array(nv);
    const idx = new Uint16Array(cap * 6);
    for (let i = 0; i < cap; i++) {
      const v = i * 4;
      side[v] = -1; side[v + 1] = 1; side[v + 2] = -1; side[v + 3] = 1;
      head[v] = 0; head[v + 1] = 0; head[v + 2] = 1; head[v + 3] = 1;
      idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
    }
    const dyn = (name, arr, n) => {
      const a = new THREE.BufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    const aPos = dyn('position', pos, 3), aOther = dyn('aOther', other, 3);
    const aCol = dyn('aColor', col, 3), aAlpha = dyn('aAlpha', alpha, 1);
    geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    geo.setAttribute('aHead', new THREE.BufferAttribute(head, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uWidth: { value: 0.014 } },
      vertexShader: STREAK_VS, fragmentShader: STREAK_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      toneMapped: false, fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 13;
    root.add(mesh);
    geos.push(geo); mats.push(mat);
    return {
      cap, next: 0, live: 0, dirty: false, pos, other, col, alpha, aPos, aOther, aCol, aAlpha,
      p: new Float32Array(cap * 3), vel: new Float32Array(cap * 3), c: new Float32Array(cap * 3),
      life: new Float32Array(cap), max: new Float32Array(cap), gy: new Float32Array(cap),
      len: new Float32Array(cap), grav: new Float32Array(cap), drag: new Float32Array(cap),
    };
  })();

  function emitStreak(x, y, z, vx, vy, vz, c, life, len, grav, drag, gy) {
    const S = ST, i = S.next;
    S.next = (i + 1) % S.cap;
    if (S.life[i] <= 0) S.live++;
    const i3 = i * 3;
    S.p[i3] = x; S.p[i3 + 1] = y; S.p[i3 + 2] = z;
    S.vel[i3] = vx; S.vel[i3 + 1] = vy; S.vel[i3 + 2] = vz;
    S.c[i3] = c.r; S.c[i3 + 1] = c.g; S.c[i3 + 2] = c.b;
    S.life[i] = life; S.max[i] = life; S.len[i] = len;
    S.grav[i] = grav; S.drag[i] = drag;
    S.gy[i] = gy === undefined ? -1e9 : Math.max(gy, -1e9);
  }

  function updateStreaks(dt) {
    const S = ST;
    if (S.live === 0) {
      if (S.dirty) { S.aAlpha.needsUpdate = true; S.dirty = false; }
      return;
    }
    const { p, vel, life, pos, other, col, alpha } = S;
    for (let i = 0; i < S.cap; i++) {
      const v4 = i * 4;
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        life[i] = 0; S.live--;
        alpha[v4] = alpha[v4 + 1] = alpha[v4 + 2] = alpha[v4 + 3] = 0;
        continue;
      }
      const i3 = i * 3;
      const f = Math.max(0, 1 - S.drag[i] * dt);
      vel[i3] *= f; vel[i3 + 1] = vel[i3 + 1] * f - S.grav[i] * dt; vel[i3 + 2] *= f;
      p[i3] += vel[i3] * dt; p[i3 + 1] += vel[i3 + 1] * dt; p[i3 + 2] += vel[i3 + 2] * dt;
      if (p[i3 + 1] < S.gy[i]) {
        p[i3 + 1] = S.gy[i] + 0.005;
        vel[i3 + 1] = Math.abs(vel[i3 + 1]) * 0.35; vel[i3] *= 0.55; vel[i3 + 2] *= 0.55;
      }
      const hx = p[i3], hy = p[i3 + 1], hz = p[i3 + 2];
      const L = S.len[i];
      let tx = hx - vel[i3] * L, ty = hy - vel[i3 + 1] * L, tz = hz - vel[i3 + 2] * L;
      if (Math.abs(hx - tx) + Math.abs(hy - ty) + Math.abs(hz - tz) < 0.004) { tx = hx; ty = hy - 0.004; tz = hz; }
      const k = life[i] / S.max[i];
      const a = k * k * 1.2;
      const b = v4 * 3;
      // 0,1 = 尾；2,3 = 头
      pos[b] = tx; pos[b + 1] = ty; pos[b + 2] = tz;
      pos[b + 3] = tx; pos[b + 4] = ty; pos[b + 5] = tz;
      pos[b + 6] = hx; pos[b + 7] = hy; pos[b + 8] = hz;
      pos[b + 9] = hx; pos[b + 10] = hy; pos[b + 11] = hz;
      other[b] = hx; other[b + 1] = hy; other[b + 2] = hz;
      other[b + 3] = hx; other[b + 4] = hy; other[b + 5] = hz;
      other[b + 6] = tx; other[b + 7] = ty; other[b + 8] = tz;
      other[b + 9] = tx; other[b + 10] = ty; other[b + 11] = tz;
      const cr = S.c[i3], cg = S.c[i3 + 1], cb = S.c[i3 + 2];
      for (let j = 0; j < 4; j++) {
        col[b + j * 3] = cr; col[b + j * 3 + 1] = cg; col[b + j * 3 + 2] = cb;
        alpha[v4 + j] = a;
      }
    }
    S.aPos.needsUpdate = true; S.aOther.needsUpdate = true;
    S.aCol.needsUpdate = true; S.aAlpha.needsUpdate = true;
    S.dirty = true;
  }

  // -------------------------------------------------------------------------
  // 血迹贴花（InstancedMesh）
  // -------------------------------------------------------------------------
  const DC = (() => {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const alphaArr = new Float32Array(DECAL_CAP);
    const aAlpha = new THREE.InstancedBufferAttribute(alphaArr, 1);
    aAlpha.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', aAlpha);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    uniforms.map = { value: texBlood };
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: DECAL_VS, fragmentShader: DECAL_FS,
      transparent: true, depthWrite: false, fog: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, DECAL_CAP);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < DECAL_CAP; i++) mesh.setMatrixAt(i, _m);
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    geos.push(geo); mats.push(mat);
    return { mesh, alphaArr, aAlpha, life: new Float32Array(DECAL_CAP), next: 0, live: 0, dirty: false };
  })();
  const DECAL_LIFE = 14;

  function addDecal(x, y, z, s) {
    if (!Number.isFinite(y) || y < -1e6) return;
    const i = DC.next;
    DC.next = (i + 1) % DECAL_CAP;
    if (DC.life[i] <= 0) DC.live++;
    DC.life[i] = DECAL_LIFE * rand(0.8, 1.1);
    _q.setFromAxisAngle(_up, Math.random() * Math.PI * 2);
    s = Math.min(0.6, Math.max(0.08, s));
    _s.set(s * rand(0.8, 1.25), 1, s);
    _v.set(x, y + 0.012, z);
    _m.compose(_v, _q, _s);
    DC.mesh.setMatrixAt(i, _m);
    DC.mesh.instanceMatrix.needsUpdate = true;
    DC.alphaArr[i] = 0.92;
    DC.aAlpha.needsUpdate = true;
  }

  function updateDecals(dt) {
    if (DC.live === 0) return;
    let changed = false;
    for (let i = 0; i < DECAL_CAP; i++) {
      if (DC.life[i] <= 0) continue;
      DC.life[i] -= dt;
      if (DC.life[i] <= 0) {
        DC.life[i] = 0; DC.live--; DC.alphaArr[i] = 0;
        _m.makeScale(0, 0, 0);
        DC.mesh.setMatrixAt(i, _m);
        DC.mesh.instanceMatrix.needsUpdate = true;
        changed = true;
        continue;
      }
      if (DC.life[i] < 4) { DC.alphaArr[i] = 0.92 * (DC.life[i] / 4); changed = true; }
    }
    if (changed) DC.aAlpha.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // 地面足迹（雪地脚印 / 水面涟漪）
  // 与血迹同样的实例化思路，但单独一池：脚印要淡入、涟漪要每帧改大小
  // -------------------------------------------------------------------------
  const FS = (() => {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const alphaArr = new Float32Array(FOOT_CAP), kindArr = new Float32Array(FOOT_CAP);
    const aAlpha = new THREE.InstancedBufferAttribute(alphaArr, 1);
    const aKind = new THREE.InstancedBufferAttribute(kindArr, 1);
    aAlpha.setUsage(THREE.DynamicDrawUsage); aKind.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', aAlpha);
    geo.setAttribute('aKind', aKind);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    uniforms.map = { value: texSteps };
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: FSTEP_VS, fragmentShader: DECAL_FS,
      transparent: true, depthWrite: false, fog: true,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, FOOT_CAP);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < FOOT_CAP; i++) mesh.setMatrixAt(i, _m);
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    geos.push(geo); mats.push(mat);
    return {
      mesh, alphaArr, kindArr, aAlpha, aKind,
      life: new Float32Array(FOOT_CAP), max: new Float32Array(FOOT_CAP),
      size0: new Float32Array(FOOT_CAP), size1: new Float32Array(FOOT_CAP),
      px: new Float32Array(FOOT_CAP), py: new Float32Array(FOOT_CAP), pz: new Float32Array(FOOT_CAP),
      rot: new Float32Array(FOOT_CAP), kind: new Uint8Array(FOOT_CAP),
      next: 0, live: 0, seq: 0,
    };
  })();
  const _stepDustCol = new THREE.Color();

  // 占一个足迹槽位；池满就盖掉最老的，不新建对象
  function addStep(kind, x, y, z, rot, s0, s1, maxLife) {
    const i = FS.next;
    FS.next = (i + 1) % FOOT_CAP;
    if (FS.life[i] <= 0) FS.live++;
    FS.life[i] = maxLife; FS.max[i] = maxLife;
    FS.size0[i] = s0; FS.size1[i] = s1;
    FS.px[i] = x; FS.py[i] = y; FS.pz[i] = z; FS.rot[i] = rot;
    FS.kind[i] = kind;
    _q.setFromAxisAngle(_up, rot);
    _v.set(x, y, z);
    // 图集里涟漪只占 128/192 的纵向高度，纵向放大 1.5 倍才是正圆
    _s.set(s0, 1, kind === 1 ? s0 * 1.5 : s0);
    _m.compose(_v, _q, _s);
    FS.mesh.setMatrixAt(i, _m);
    FS.mesh.instanceMatrix.needsUpdate = true;
    FS.alphaArr[i] = 0;
    FS.aAlpha.needsUpdate = true;
    FS.kindArr[i] = kind;
    FS.aKind.needsUpdate = true;
  }

  // 每一步留一个痕：雪地脚印、镇上涟漪、竹林/古刹的轻尘，其余地图不留
  function footstep(pos, ry, mapId) {
    if (!pos || mapId === undefined || mapId === null) return;
    const x = pos.x, z = pos.z, y = pos.y;
    // 站在桥面/台阶上时地面函数会低很多，那就不贴到地面，直接用脚底
    const gy = ground(x, y + 0.1, z);
    if (!Number.isFinite(gy) || gy < -1e6) return;
    const fy = Math.abs(gy - y) < 0.6 ? gy : y;
    ry = Number.isFinite(ry) ? ry : 0;
    if (mapId === 'snow') {
      // 左右脚交替：横向错开一点，看起来才像走出来的
      const side = (FS.seq++ & 1) ? 1 : -1;
      const rx = Math.cos(ry), rz = -Math.sin(ry);
      const fx = Math.sin(ry), fz = Math.cos(ry);
      addStep(0,
        x + rx * side * 0.11 + fx * 0.09, fy + 0.014, z + rz * side * 0.11 + fz * 0.09,
        ry + rand(-0.12, 0.12), rand(0.3, 0.34), 0, rand(8, 12));
    } else if (mapId === 'town') {
      addStep(1, x, fy + 0.012, z, ry, rand(0.24, 0.32), rand(1.9, 2.4), 0.6);
    } else if (mapId === 'bamboo' || mapId === 'temple') {
      // 轻尘：只复用粒子池，不占足迹槽
      const n = 3 + (Math.random() * 3 | 0);
      const tint = mapId === 'temple' ? 0xc9bca4 : 0xa8a894;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = rand(0.4, 1.1);
        _stepDustCol.setHex(tint).multiplyScalar(rand(0.85, 1.1));
        const s = rand(0.16, 0.26);
        emit(NORM, x + Math.cos(a) * 0.12, fy + rand(0.02, 0.1), z + Math.sin(a) * 0.12,
          Math.cos(a) * sp, rand(0.1, 0.35), Math.sin(a) * sp,
          _stepDustCol, rand(0.5, 0.85), s, s * rand(1.8, 2.6), rand(0.22, 0.34), -0.05, 2.4, 0, 0.2, 0, fy);
      }
    }
  }

  function updateSteps(dt) {
    if (FS.live === 0) return;
    let changed = false;
    for (let i = 0; i < FOOT_CAP; i++) {
      if (FS.life[i] <= 0) continue;
      FS.life[i] -= dt;
      if (FS.life[i] <= 0) {
        FS.life[i] = 0; FS.live--; FS.alphaArr[i] = 0;
        _m.makeScale(0, 0, 0);
        FS.mesh.setMatrixAt(i, _m);
        FS.mesh.instanceMatrix.needsUpdate = true;
        changed = true;
        continue;
      }
      const max = FS.max[i], life = FS.life[i], age = max - life;
      if (FS.kind[i] === 1) {
        // 涟漪：0.6 秒里向外扩，同时整环变淡
        const k = age / max;
        const e = 1 - (1 - k) * (1 - k);
        const s = FS.size0[i] + (FS.size1[i] - FS.size0[i]) * e;
        _q.setFromAxisAngle(_up, FS.rot[i]);
        _v.set(FS.px[i], FS.py[i], FS.pz[i]);
        _s.set(s, 1, s * 1.5);
        _m.compose(_v, _q, _s);
        FS.mesh.setMatrixAt(i, _m);
        FS.mesh.instanceMatrix.needsUpdate = true;
        FS.alphaArr[i] = 0.9 * Math.pow(1 - k, 1.2);
      } else {
        // 脚印：快淡入、长时间保持、最后两秒淡出
        const fin = Math.min(1, age / 0.25);
        const fout = Math.min(1, life / 2.2);
        FS.alphaArr[i] = 0.95 * fin * fout;
      }
      changed = true;
    }
    if (changed) FS.aAlpha.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // 刀光
  // -------------------------------------------------------------------------
  const trailIndex = (() => {
    const idx = new Uint16Array((TRAIL_MAX_PAIRS - 1) * 6);
    for (let k = 0; k < TRAIL_MAX_PAIRS - 1; k++) {
      const a = k * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.set([a, b, c, c, b, d], k * 6);
    }
    return idx;
  })();
  const trailMat = new THREE.MeshBasicMaterial({
    map: texTrail, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  mats.push(trailMat);

  // 未指定 style 时的外观：与旧版逐项一致，保证老调用方看着毫无变化
  const TRAIL_DEF = {
    tex: texTrail, mat: trailMat, life: TRAIL_LIFE,
    inten: 1.15, head: 6, wAmt: 0.55, tw: 0, tintCol: null,
  };

  // 兵器专属刀光：每种兵器一条横截面纹理 + 一个材质，建好后只换引用。
  // life 控制残影存在时长，inten/head/wAmt 控制亮度与头部白热范围，tw 是往 tintCol 偏色的量。
  const trailStyles = (() => {
    const texStyle = {
      sword: trailSharpTexture(), blade: trailBandTexture(), spear: trailTipTexture(),
      daggers: trailTwinTexture(), hammer: trailDustTexture(), fists: trailArcTexture(),
    };
    texs.push(texStyle.sword, texStyle.blade, texStyle.spear, texStyle.daggers, texStyle.hammer, texStyle.fists);
    const defs = {
      // 细亮青白：只有靠近刃尖的一线发光
      sword: { tex: texStyle.sword, life: 0.17, inten: 1.3, head: 7, wAmt: 0.6, tint: 0xdcf4ff, tw: 0.32 },
      // 宽暖带：整条刀身都在烧
      blade: { tex: texStyle.blade, life: 0.25, inten: 1.12, head: 3.4, wAmt: 0.36, tint: 0xffc890, tw: 0.3 },
      // 窄长尖端亮：亮点贴着枪尖拖久一点
      spear: { tex: texStyle.spear, life: 0.22, inten: 1.38, head: 3.2, wAmt: 0.7, tint: 0xffe6dc, tw: 0.26 },
      // 短促双段亮绿白
      daggers: { tex: texStyle.daggers, life: 0.13, inten: 1.5, head: 5, wAmt: 0.55, tint: 0xd6ffd8, tw: 0.4 },
      // 宽钝低亮带，尘色
      hammer: { tex: texStyle.hammer, life: 0.27, inten: 0.74, head: 2.2, wAmt: 0.25, tint: 0xd6bd94, tw: 0.5 },
      // 极短白色弧光
      fists: { tex: texStyle.fists, life: 0.09, inten: 1.55, head: 4, wAmt: 0.7, tint: 0xffffff, tw: 0.55 },
    };
    for (const id in defs) {
      const d = defs[id];
      d.mat = new THREE.MeshBasicMaterial({
        map: d.tex, vertexColors: true, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
      });
      d.tintCol = new THREE.Color(d.tint);
      mats.push(d.mat);
    }
    return defs;
  })();
  // style 不认识（含 undefined）就退回默认外观；用 hasOwnProperty 挡住原型上的名字
  function trailDefOf(style) {
    if (!style || !Object.prototype.hasOwnProperty.call(trailStyles, style)) return TRAIL_DEF;
    return trailStyles[style];
  }

  const trailFree = [];
  const trails = new Map();   // key -> 正在绘制的刀光
  const fading = [];          // 已结束、仍在淡出的刀光
  for (let i = 0; i < TRAIL_POOL; i++) {
    const geo = new THREE.BufferGeometry();
    const nv = TRAIL_MAX_PAIRS * 2;
    const posA = new THREE.BufferAttribute(new Float32Array(nv * 3), 3);
    const colA = new THREE.BufferAttribute(new Float32Array(nv * 3), 3);
    posA.setUsage(THREE.DynamicDrawUsage); colA.setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(nv * 2);
    for (let k = 0; k < TRAIL_MAX_PAIRS; k++) {
      uv[k * 4] = k / (TRAIL_MAX_PAIRS - 1); uv[k * 4 + 1] = 0;
      uv[k * 4 + 2] = k / (TRAIL_MAX_PAIRS - 1); uv[k * 4 + 3] = 1;
    }
    geo.setAttribute('position', posA);
    geo.setAttribute('color', colA);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(trailIndex, 1));
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, trailMat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 11;
    root.add(mesh);
    geos.push(geo);
    trailFree.push({
      mesh, geo, posA, colA, key: null, def: TRAIL_DEF,
      base: new Float32Array(TRAIL_SAMPLES * 3), tip: new Float32Array(TRAIL_SAMPLES * 3),
      times: new Float32Array(TRAIL_SAMPLES), count: 0, ended: false,
      color: new THREE.Color(1, 1, 1),
    });
  }

  function releaseTrail(tr) {
    if (tr.key !== null && trails.get(tr.key) === tr) trails.delete(tr.key);
    const fi = fading.indexOf(tr);
    if (fi >= 0) fading.splice(fi, 1);
    tr.key = null; tr.count = 0; tr.ended = false;
    tr.mesh.visible = false;
    tr.geo.setDrawRange(0, 0);
    trailFree.push(tr);
  }

  function allocTrail(key) {
    let tr = trailFree.pop();
    if (!tr) {
      // 池满：优先回收淡出中的，其次最早的一条
      releaseTrail(fading.length ? fading[0] : trails.values().next().value);
      tr = trailFree.pop();
    }
    tr.key = key; tr.count = 0; tr.ended = false;
    trails.set(key, tr);
    return tr;
  }

  // Catmull-Rom 插值（单分量）
  function cr(a, i0, i1, i2, i3, t, c) {
    const p0 = a[i0 * 3 + c], p1 = a[i1 * 3 + c], p2 = a[i2 * 3 + c], p3 = a[i3 * 3 + c];
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }

  function buildTrail(tr) {
    const n = tr.count;
    if (n < 2) { tr.mesh.visible = false; tr.geo.setDrawRange(0, 0); return; }
    const P = tr.posA.array, C = tr.colA.array;
    const B = tr.base, T = tr.tip, TM = tr.times;
    const total = (n - 1) * TRAIL_SUB + 1;
    const cR = tr.color.r, cG = tr.color.g, cB = tr.color.b;
    const def = tr.def;
    const life = def.life, inten0 = def.inten, head = def.head, wAmt = def.wAmt, tw = def.tw;
    // 偏色：按兵器给固定色调，tw=0 时完全不掺
    let tR = cR, tG = cG, tB = cB;
    if (tw > 0 && def.tintCol) {
      tR = cR + (def.tintCol.r - cR) * tw;
      tG = cG + (def.tintCol.g - cG) * tw;
      tB = cB + (def.tintCol.b - cB) * tw;
    }
    let k = 0;
    const write = (i0, i1, i2, i3, t) => {
      const o = k * 6;
      for (let c = 0; c < 3; c++) {
        P[o + c] = cr(B, i0, i1, i2, i3, t, c);
        P[o + 3 + c] = cr(T, i0, i1, i2, i3, t, c);
      }
      const tm = TM[i1] + (TM[i2] - TM[i1]) * t;
      const fade = clamp01(1 - (now - tm) / life);
      const s = k / (total - 1);
      const inten = Math.pow(s, 1.25) * fade * inten0;
      const w = Math.pow(s, head) * wAmt;
      const r = (tR * (1 - w) + w) * inten, g = (tG * (1 - w) + w) * inten, b = (tB * (1 - w) + w) * inten;
      C[o] = r; C[o + 1] = g; C[o + 2] = b;
      C[o + 3] = r; C[o + 4] = g; C[o + 5] = b;
      k++;
    };
    for (let i = 0; i < n - 1; i++) {
      const i0 = i > 0 ? i - 1 : 0, i2 = i + 1, i3 = i + 2 < n ? i + 2 : n - 1;
      for (let j = 0; j < TRAIL_SUB; j++) write(i0, i, i2, i3, j / TRAIL_SUB);
    }
    write(n - 1, n - 1, n - 1, n - 1, 0);
    tr.posA.needsUpdate = true;
    tr.colA.needsUpdate = true;
    tr.geo.setDrawRange(0, (total - 1) * 6);
    tr.mesh.visible = true;
  }

  function shiftTrail(tr) {
    tr.base.copyWithin(0, 3);
    tr.tip.copyWithin(0, 3);
    tr.times.copyWithin(0, 1);
    tr.count--;
  }

  function trail(key, base, tip, c, style) {
    if (!base || !tip) return;
    let tr = trails.get(key);
    if (tr && tr.count > 0 && now - tr.times[tr.count - 1] > 0.1) {
      detachTrail(tr);   // 中断过久：旧刀光自行淡出，开新一段
      tr = null;
    }
    const def = trailDefOf(style);
    if (tr && tr.def !== def) {
      // 同一把刀中途换了兵器：旧段让它自己淡完，新段用新样式
      detachTrail(tr);
      tr = null;
    }
    if (!tr) tr = allocTrail(key);
    if (tr.def !== def) {
      tr.def = def;
      tr.mesh.material = def.mat;
    }
    if (c !== undefined && c !== null) tr.color.copy(color(c, 0xffffff));
    let i;
    if (tr.count >= 2 && now - tr.times[tr.count - 2] < TRAIL_MIN_DT) {
      i = tr.count - 1; // 采样过密：覆盖最新点，保持头部跟随刃尖
    } else {
      if (tr.count >= TRAIL_SAMPLES) shiftTrail(tr);
      i = tr.count++;
    }
    const i3 = i * 3;
    tr.base[i3] = base.x; tr.base[i3 + 1] = base.y; tr.base[i3 + 2] = base.z;
    tr.tip[i3] = tip.x; tr.tip[i3 + 1] = tip.y; tr.tip[i3 + 2] = tip.z;
    tr.times[i] = now;
    buildTrail(tr);
  }

  function detachTrail(tr) {
    trails.delete(tr.key);
    tr.key = null;
    tr.ended = true;
    fading.push(tr);
  }

  function endTrail(key) {
    const tr = trails.get(key);
    if (tr) detachTrail(tr);
  }

  function stepTrail(tr) {
    const life = tr.def.life;
    while (tr.count > 0 && now - tr.times[0] > life) shiftTrail(tr);
    if (tr.count === 0 || (tr.ended && tr.count < 2)) { releaseTrail(tr); return; }
    buildTrail(tr);
  }

  function updateTrails() {
    for (const tr of trails.values()) stepTrail(tr);
    for (let i = fading.length - 1; i >= 0; i--) stepTrail(fading[i]);
  }

  // -------------------------------------------------------------------------
  // 火花 / 血 / 尘
  // -------------------------------------------------------------------------
  const _sparkCol = new THREE.Color();
  function spark(pos, dir, c) {
    if (!pos) return;
    const sc = _sparkCol.copy(color(c, 0xffcf7a));
    const d = dirOf(dir, _d);
    const x = pos.x, y = pos.y, z = pos.z;
    const gy = ground(x, y, z);
    const n = 12 + (Math.random() * 7 | 0);
    for (let i = 0; i < n; i++) {
      randUnit(_r);
      const sp = rand(3.5, 10);
      const vx = (d.x + _r.x * 0.75) * sp, vy = (d.y + _r.y * 0.75) * sp + rand(0.5, 2.5), vz = (d.z + _r.z * 0.75) * sp;
      _c2.copy(sc).lerp(_white, Math.random() * 0.5);
      emitStreak(x, y, z, vx, vy, vz, _c2, rand(0.18, 0.45), rand(0.018, 0.03), 9.8, 1.6, gy);
    }
    // 闪光核心
    _c2.copy(sc).lerp(_white, 0.5);
    emit(ADD, x, y, z, 0, 0, 0, _c2, 0.09, 0.9, 0.5, 1.0, 0, 0, 1, 0, 0);
    emit(ADD, x, y, z, 0, 0, 0, sc, 0.16, 0.35, 0.7, 0.7, 0, 0, 0, 0, 0);
    // 余烬
    for (let i = 0; i < 6; i++) {
      randUnit(_r);
      emit(ADD, x, y, z, _r.x * 2 + d.x * 2, _r.y * 2 + 1.5, _r.z * 2 + d.z * 2, sc,
        rand(0.3, 0.6), rand(0.04, 0.07), 0.01, 0.9, 4, 1.5, 0, 0, 2, gy);
    }
    flash(x, y, z, sc, 6, 0.12);
  }

  const _bloodCol = new THREE.Color();
  function blood(pos, dir, amount = 1) {
    if (!pos) return;
    amount = Math.max(0.2, Math.min(4, amount || 1));
    const d = dirOf(dir, _d);
    const x = pos.x, y = pos.y, z = pos.z;
    const gy = ground(x, y, z);
    const n = Math.round(10 * amount) + 4;
    for (let i = 0; i < n; i++) {
      randUnit(_r);
      const sp = rand(1.2, 4.2);
      _bloodCol.setHex(0x8a0c0c).multiplyScalar(rand(0.55, 1.1));
      emit(NORM, x, y, z,
        d.x * sp + _r.x * 1.4, d.y * sp + _r.y * 1.2 + rand(0.6, 2.0), d.z * sp + _r.z * 1.4,
        _bloodCol, rand(0.7, 1.2), rand(0.028, 0.065), 0.02, 1.0, 9.8, 0.4, 1, 0, 1, gy);
    }
    // 血雾
    const m = 2 + Math.round(amount * 1.5);
    for (let i = 0; i < m; i++) {
      randUnit(_r);
      _bloodCol.setHex(0x6a0606);
      emit(NORM, x + _r.x * 0.05, y + _r.y * 0.05, z + _r.z * 0.05,
        d.x * 1.2 + _r.x * 0.4, d.y * 1.2 + _r.y * 0.3 + 0.2, d.z * 1.2 + _r.z * 0.4,
        _bloodCol, rand(0.3, 0.45), 0.12, rand(0.45, 0.7), 0.45, 0.6, 3.5, 0, 0.12, 0, gy);
    }
  }

  const _dustCol = new THREE.Color();
  function dust(pos, amount = 1) {
    if (!pos) return;
    amount = Math.max(0.2, Math.min(5, amount || 1));
    const x = pos.x, y = pos.y, z = pos.z;
    const n = Math.round(6 * amount) + 2;
    const gy = ground(x, y + 0.3, z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(0.5, 1.7) * (0.8 + amount * 0.2);
      _dustCol.setHex(0xb9ab95).multiplyScalar(rand(0.8, 1.1));
      const s = rand(0.25, 0.4) * (0.85 + amount * 0.15);
      emit(NORM, x + Math.cos(a) * 0.15, y + rand(0.02, 0.15), z + Math.sin(a) * 0.15,
        Math.cos(a) * sp, rand(0.15, 0.6), Math.sin(a) * sp,
        _dustCol, rand(0.8, 1.35), s, s * rand(2.4, 3.4), rand(0.35, 0.5), -0.15, 2.6, 0, 0.15, 0, gy);
    }
  }

  // -------------------------------------------------------------------------
  // 冲击波环
  // -------------------------------------------------------------------------
  const ringGeo = new THREE.PlaneGeometry(2, 2);
  ringGeo.rotateX(-Math.PI / 2);
  const shellGeo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
  shellGeo.translate(0, 0.5, 0);
  geos.push(ringGeo, shellGeo);
  const rings = [];
  for (let i = 0; i < RING_POOL; i++) {
    const m1 = new THREE.MeshBasicMaterial({
      map: texRing, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const m2 = new THREE.MeshBasicMaterial({
      map: texShell, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    mats.push(m1, m2);
    const g = new THREE.Group();
    const flat = new THREE.Mesh(ringGeo, m1);
    const shell = new THREE.Mesh(shellGeo, m2);
    flat.renderOrder = 11; shell.renderOrder = 11;
    g.add(flat, shell);
    g.visible = false;
    root.add(g);
    rings.push({ g, flat, shell, m1, m2, t: 0, dur: 0.6, radius: 3, active: false });
  }
  const _ringCol = new THREE.Color();
  function ring(pos, radius = 3, c) {
    if (!pos) return;
    radius = Math.max(0.5, radius || 3);
    const rc = _ringCol.copy(color(c, 0xfff0c0));
    let o = rings.find((r) => !r.active);
    if (!o) { o = rings[0]; for (const r of rings) if (r.t / r.dur > o.t / o.dur) o = r; }
    o.active = true; o.t = 0; o.dur = 0.55 + radius * 0.03; o.radius = radius;
    o.g.position.set(pos.x, pos.y + 0.06, pos.z);
    o.m1.color.copy(rc); o.m2.color.copy(rc).lerp(_white, 0.25);
    o.g.visible = true;
    o.g.scale.setScalar(0.01);
    // 外扩尘土 + 火星
    const x = pos.x, y = pos.y, z = pos.z;
    const n = 10 + Math.round(radius * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.1, 0.1), sp = radius / o.dur * rand(0.7, 1.0);
      _dustCol.setHex(0xb9ab95).multiplyScalar(rand(0.8, 1.1));
      const s = rand(0.35, 0.55);
      emit(NORM, x + Math.cos(a) * 0.4, y + 0.1, z + Math.sin(a) * 0.4,
        Math.cos(a) * sp, rand(0.2, 0.8), Math.sin(a) * sp,
        _dustCol, rand(0.8, 1.2), s, s * 3, 0.42, -0.1, 2.2, 0, 0.1);
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(4, 9);
      _c2.copy(rc).lerp(_white, 0.4);
      emitStreak(x, y + 0.15, z, Math.cos(a) * sp, rand(1, 4), Math.sin(a) * sp, _c2, rand(0.25, 0.5), 0.03, 9.8, 1.5, ground(x, y + 0.5, z));
    }
    flash(x, y + 0.5, z, rc, 18, 0.35);
  }
  function updateRings(dt) {
    for (const o of rings) {
      if (!o.active) continue;
      o.t += dt;
      const k = o.t / o.dur;
      if (k >= 1) { o.active = false; o.g.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      const r = Math.max(0.01, o.radius * e);
      o.flat.scale.set(r, 1, r);
      o.shell.scale.set(r * 0.93, Math.max(0.01, 0.9 * (1 - k) + 0.1), r * 0.93);
      const a = Math.pow(1 - k, 1.4);
      o.m1.opacity = a;
      o.m2.opacity = a * 0.75;
      o.g.scale.setScalar(1);
    }
  }

  // -------------------------------------------------------------------------
  // 贴地冲击环：重落地、落斩用。没有立壁，扩得比空中 ring 更快
  // -------------------------------------------------------------------------
  const grings = [];
  for (let i = 0; i < GRING_POOL; i++) {
    const mRing = new THREE.MeshBasicMaterial({
      map: texRing, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    // 外圈尘土用普通混合，加色会把土染成发光的圈
    const mDust = new THREE.MeshBasicMaterial({
      map: texRing, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    mats.push(mRing, mDust);
    const g = new THREE.Group();
    const dust = new THREE.Mesh(ringGeo, mDust);
    const flat = new THREE.Mesh(ringGeo, mRing);
    dust.renderOrder = 10; flat.renderOrder = 11;
    g.add(dust, flat);
    g.visible = false;
    root.add(g);
    grings.push({ g, flat, dust, mRing, mDust, t: 0, dur: 0.4, radius: 3, active: false });
  }
  const _grCol = new THREE.Color();
  const _grDust = new THREE.Color();

  function groundRing(pos, radius = 3, c) {
    if (!pos) return;
    radius = Math.max(0.5, radius || 3);
    let o = grings.find((r) => !r.active);
    if (!o) { o = grings[0]; for (const r of grings) if (r.t / r.dur > o.t / o.dur) o = r; }
    o.active = true; o.t = 0;
    o.dur = Math.min(0.5, 0.28 + radius * 0.04);
    o.radius = radius;
    // 站在台阶/桥面上时地面函数会给出别的高度，差太远就以传进来的 y 为准
    const gy = ground(pos.x, pos.y + 0.15, pos.z);
    const y = Number.isFinite(gy) && Math.abs(gy - pos.y) < 0.8 ? gy : pos.y;
    o.g.position.set(pos.x, y + 0.03, pos.z);
    o.g.visible = true;
    o.mRing.color.copy(color(c, 0xfff0c0));
    // 尘色偏暖灰，跟着环色淡淡染一点，避免和本体脱节
    _grCol.copy(o.mRing.color);
    o.mDust.color.copy(_grDust.setHex(0xb2a48e)).lerp(_grCol, 0.18);
    o.mRing.opacity = 1; o.mDust.opacity = 0.5;
    // 起手就摆到最小，别在第一帧闪出上一轮的尺寸
    o.flat.scale.set(0.02, 1, 0.02);
    o.dust.scale.set(0.02, 1, 0.02);
    // 地面浮尘：贴地往外扫，不往上飞
    const n = 8 + Math.round(radius * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.08, 0.08), sp = radius / o.dur * rand(0.55, 0.85);
      _grDust.setHex(0xb2a48e).multiplyScalar(rand(0.85, 1.1));
      const s = rand(0.3, 0.5);
      emit(NORM, pos.x + Math.cos(a) * 0.35, y + rand(0.03, 0.12), pos.z + Math.sin(a) * 0.35,
        Math.cos(a) * sp, rand(0.04, 0.3), Math.sin(a) * sp,
        _grDust, rand(0.45, 0.7), s, s * rand(2.6, 3.6), 0.34, -0.05, 2.8, 0, 0.12, 0, y);
    }
  }

  function updateGroundRings(dt) {
    for (const o of grings) {
      if (!o.active) continue;
      o.t += dt;
      const k = o.t / o.dur;
      if (k >= 1) { o.active = false; o.g.visible = false; continue; }
      // 二次缓出：一开始猛地铺开，尾巴慢慢停住
      const e = 1 - (1 - k) * (1 - k);
      const r = Math.max(0.01, o.radius * e);
      o.flat.scale.set(r, 1, r);
      // 尘土比亮环走得远一点、淡得更早，看起来像被推起来的灰
      const rd = Math.max(0.01, o.radius * 1.22 * (1 - Math.pow(1 - k, 1.7)));
      o.dust.scale.set(rd, 1, rd);
      o.mRing.opacity = Math.pow(1 - k, 1.6);
      o.mDust.opacity = 0.5 * Math.pow(1 - k, 2.4);
    }
  }

  // -------------------------------------------------------------------------
  // 气爆
  // -------------------------------------------------------------------------
  const sphereGeo = new THREE.IcosahedronGeometry(1, 3);
  geos.push(sphereGeo);
  const bursts = [];
  for (let i = 0; i < BURST_POOL; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uAlpha: { value: 0 } },
      vertexShader: FRESNEL_VS, fragmentShader: FRESNEL_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 12;
    root.add(mesh);
    bursts.push({ mesh, mat, t: 0, dur: 0.45, active: false });
  }
  const _burstCol = new THREE.Color();
  function burst(pos, c) {
    if (!pos) return;
    const bc = _burstCol.copy(color(c, 0x9fd8ff));
    let o = bursts.find((b) => !b.active);
    if (!o) { o = bursts[0]; for (const b of bursts) if (b.t > o.t) o = b; }
    o.active = true; o.t = 0;
    o.mesh.position.set(pos.x, pos.y, pos.z);
    o.mesh.scale.setScalar(0.2);
    o.mat.uniforms.uColor.value.copy(bc);
    o.mat.uniforms.uAlpha.value = 1;
    o.mesh.visible = true;
    const x = pos.x, y = pos.y, z = pos.z;
    _c2.copy(bc).lerp(_white, 0.6);
    emit(ADD, x, y, z, 0, 0, 0, _c2, 0.16, 3.2, 1.8, 1.0, 0, 0, 1, 0, 0);
    emit(ADD, x, y, z, 0, 0, 0, bc, 0.4, 1.4, 3.0, 0.8, 0, 0, 0, 0, 0);
    for (let i = 0; i < 44; i++) {
      randUnit(_r);
      const sp = rand(3, 9);
      _c2.copy(bc).lerp(_white, Math.random() * 0.5);
      emit(ADD, x, y, z, _r.x * sp, _r.y * sp * 0.8 + 0.5, _r.z * sp, _c2,
        rand(0.45, 0.9), rand(0.08, 0.2), 0.02, 1.0, 1.2, 3.2, 0, 0, 0);
    }
    const gy = ground(x, y, z);
    for (let i = 0; i < 18; i++) {
      randUnit(_r);
      const sp = rand(6, 13);
      _c2.copy(bc).lerp(_white, 0.5);
      emitStreak(x, y, z, _r.x * sp, _r.y * sp + 1, _r.z * sp, _c2, rand(0.25, 0.5), 0.028, 6, 2.2, gy);
    }
    flash(x, y, z, bc, 30, 0.45);
  }
  function updateBursts(dt) {
    for (const o of bursts) {
      if (!o.active) continue;
      o.t += dt;
      const k = o.t / o.dur;
      if (k >= 1) { o.active = false; o.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      o.mesh.scale.setScalar(0.2 + 2.1 * e);
      o.mat.uniforms.uAlpha.value = Math.pow(1 - k, 1.6);
    }
  }

  // -------------------------------------------------------------------------
  // 光晕
  // -------------------------------------------------------------------------
  const auras = new Map();
  const auraFree = [];
  function aura(obj, c, on) {
    if (!obj) return;
    let a = auras.get(obj);
    if (on) {
      if (!a) {
        a = auraFree.pop();
        if (!a) {
          const mat = new THREE.SpriteMaterial({
            map: texAura, color: 0xffffff, transparent: true, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
          });
          const sprite = new THREE.Sprite(mat);
          sprite.renderOrder = 9;
          mats.push(mat);
          a = { sprite, mat, color: new THREE.Color(), amt: 0, target: 1, acc: 0, phase: 0 };
        }
        a.amt = 0; a.acc = 0; a.phase = Math.random() * 10;
        a.sprite.position.set(0, 0.98, 0);
        a.sprite.scale.set(1.8, 2.5, 1);
        obj.add(a.sprite);
        auras.set(obj, a);
      }
      a.target = 1;
      a.color.copy(color(c, 0x8fd0ff));
      a.mat.color.copy(a.color);
    } else if (a) {
      a.target = 0;
    }
  }
  function releaseAura(obj, a) {
    if (a.sprite.parent) a.sprite.parent.remove(a.sprite);
    auras.delete(obj);
    auraFree.push(a);
  }
  function updateAuras(dt) {
    for (const [obj, a] of auras) {
      if (!obj.parent) { releaseAura(obj, a); continue; } // 对象已离场
      const rate = a.target > a.amt ? 4 : 5;
      a.amt += Math.sign(a.target - a.amt) * Math.min(Math.abs(a.target - a.amt), rate * dt);
      if (a.target === 0 && a.amt <= 0.001) { releaseAura(obj, a); continue; }
      a.phase += dt;
      const pulse = 0.78 + 0.22 * Math.sin(a.phase * 6.5) + 0.06 * Math.sin(a.phase * 17.0);
      a.mat.opacity = a.amt * pulse;
      const sc = 1 + 0.05 * Math.sin(a.phase * 6.5 + 1.0);
      a.sprite.scale.set(1.8 * sc, 2.5 * sc, 1);
      // 上升的气流微粒
      a.acc += dt * 38 * a.amt;
      if (a.acc >= 1) {
        obj.getWorldPosition(_v);
        while (a.acc >= 1) {
          a.acc -= 1;
          const ang = Math.random() * Math.PI * 2, r = rand(0.3, 0.5);
          _c2.copy(a.color).lerp(_white, Math.random() * 0.4);
          emit(ADD, _v.x + Math.cos(ang) * r, _v.y + rand(0.05, 1.5), _v.z + Math.sin(ang) * r,
            -Math.cos(ang) * 0.15, rand(0.8, 1.8), -Math.sin(ang) * 0.15, _c2,
            rand(0.55, 1.0), rand(0.07, 0.14), 0.01, 0.75 * a.amt, -0.4, 0.5, 0, 0.2);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 飘字
  // -------------------------------------------------------------------------
  const TEXT_W = 512, TEXT_H = 128;
  const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Micro Hei",sans-serif';
  const texts = [];
  for (let i = 0; i < TEXT_POOL; i++) {
    const cv = makeCanvas(TEXT_W, TEXT_H);
    const tex = canvasTexture(cv, true);
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 1000;
    root.add(sprite);
    mats.push(mat); texs.push(tex);
    texts.push({
      sprite, mat, tex, cv, g: cv.getContext('2d'), active: false, t: 0, dur: 1,
      x: 0, y: 0, z: 0, drift: 0, rise: 0.9, born: 0,
    });
  }
  const _tc1 = new THREE.Color(), _tc2 = new THREE.Color(), _tc3 = new THREE.Color();
  function drawText(o, str, c) {
    const g = o.g;
    g.clearRect(0, 0, TEXT_W, TEXT_H);
    let fs = 84;
    g.font = `900 ${fs}px ${FONT}`;
    let w = g.measureText(str).width;
    const maxW = TEXT_W - 48;
    if (w > maxW) {
      fs = Math.max(24, Math.floor(fs * maxW / w));
      g.font = `900 ${fs}px ${FONT}`;
      w = g.measureText(str).width;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.miterLimit = 2;
    const cx = TEXT_W / 2, cy = TEXT_H / 2 + 3;
    _tc1.copy(c);
    const css = '#' + _tc1.getHexString();
    const light = '#' + _tc2.copy(c).lerp(_white, 0.65).getHexString();
    const dark = '#' + _tc3.copy(c).multiplyScalar(0.55).getHexString();
    // 外发光 + 粗黑描边
    g.shadowColor = css;
    g.shadowBlur = 16;
    g.lineWidth = Math.max(6, fs * 0.17);
    g.strokeStyle = 'rgba(12,8,6,0.95)';
    g.strokeText(str, cx, cy);
    g.shadowBlur = 0;
    g.lineWidth = Math.max(2, fs * 0.05);
    g.strokeStyle = 'rgba(0,0,0,0.9)';
    g.strokeText(str, cx, cy);
    const gr = g.createLinearGradient(0, cy - fs * 0.5, 0, cy + fs * 0.5);
    gr.addColorStop(0, light);
    gr.addColorStop(0.5, css);
    gr.addColorStop(1, dark);
    g.fillStyle = gr;
    g.fillText(str, cx, cy);
    o.tex.needsUpdate = true;
  }
  const _textCol = new THREE.Color();
  function text(pos, str, c) {
    if (!pos || str === undefined || str === null) return;
    str = String(str);
    if (!str) return;
    const tc = _textCol.copy(color(c, 0xffffff));
    let o = texts.find((t) => !t.active);
    if (!o) { o = texts[0]; for (const t of texts) if (t.t / t.dur > o.t / o.dur) o = t; }
    // 同一位置刚出现的飘字向上错开
    let stack = 0;
    for (const t of texts) {
      if (!t.active || t === o || now - t.born > 0.25) continue;
      const dx = t.x - pos.x, dz = t.z - pos.z;
      if (dx * dx + dz * dz < 1.0) stack++;
    }
    drawText(o, str, tc);
    o.active = true; o.t = 0; o.born = now;
    o.dur = str.length > 3 ? 1.35 : 1.0;
    o.x = pos.x; o.y = pos.y + stack * 0.32; o.z = pos.z;
    o.drift = rand(-0.25, 0.25);
    o.rise = str.length > 3 ? 0.6 : 0.95;
    o.sprite.position.set(o.x, o.y, o.z);
    o.mat.opacity = 1;
    o.sprite.visible = true;
  }
  function updateTexts(dt) {
    for (const o of texts) {
      if (!o.active) continue;
      o.t += dt;
      const k = o.t / o.dur;
      if (k >= 1) { o.active = false; o.sprite.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      o.sprite.position.set(o.x + o.drift * e, o.y + o.rise * e, o.z);
      const dist = camPos.distanceTo(o.sprite.position);
      const df = Math.min(2.4, Math.max(0.8, dist / 7));
      const pop = k < 0.1 ? 1 + 0.55 * (1 - k / 0.1) : 1;
      const h = 0.42 * df * pop;
      o.sprite.scale.set(h * (TEXT_W / TEXT_H), h, 1);
      o.mat.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    }
  }

  // -------------------------------------------------------------------------
  function update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 0.05);
    now += dt;
    if (camera) camera.getWorldPosition(camPos);
    updateTrails();
    updateStreaks(dt);
    updatePool(ADD, dt);
    updatePool(NORM, dt);
    updateDecals(dt);
    updateSteps(dt);
    updateRings(dt);
    updateGroundRings(dt);
    updateBursts(dt);
    updateLights(dt);
    updateAuras(dt);
    updateTexts(dt);
  }

  // 清空所有活动特效（换图/重开时调用）
  function clear() {
    for (const tr of [...trails.values(), ...fading]) releaseTrail(tr);
    for (const P of [ADD, NORM]) { P.life.fill(0); P.alpha.fill(0); P.live = 0; P.aAlpha.needsUpdate = true; }
    ST.life.fill(0); ST.alpha.fill(0); ST.live = 0; ST.aAlpha.needsUpdate = true;
    DC.life.fill(0); DC.alphaArr.fill(0); DC.live = 0; DC.aAlpha.needsUpdate = true;
    FS.life.fill(0); FS.alphaArr.fill(0); FS.live = 0; FS.aAlpha.needsUpdate = true;
    for (const o of rings) { o.active = false; o.g.visible = false; }
    for (const o of grings) { o.active = false; o.g.visible = false; }
    for (const o of bursts) { o.active = false; o.mesh.visible = false; }
    for (const o of texts) { o.active = false; o.sprite.visible = false; }
    for (const o of lights) o.L.intensity = 0;
    for (const [obj, a] of [...auras]) releaseAura(obj, a);
  }

  function dispose() {
    clear();
    scene.remove(root);
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
  }

  return {
    // style 可选：'sword'|'blade'|'spear'|'daggers'|'hammer'|'fists'，不给就是旧外观
    trail, endTrail, spark, blood, dust, ring, burst, aura, text, update,
    // 脚印/涟漪/轻尘；贴地冲击环（重落地、落斩）
    footstep, groundRing,
    // 扩展（可选）：提供地面高度函数后，火花会在地面弹跳、血滴落地留下血迹
    setGround(fn) { groundFn = typeof fn === 'function' ? fn : null; },
    clear, dispose,
  };
}
