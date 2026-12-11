// 古刹：山中古寺。大殿石台、宽石阶、两侧回廊、钟楼、铜鼎、石灯、古松银杏、山门与层叠远山。
import * as THREE from 'three';
import { MapBuilder, canvasTex, rng, noise, standardLights } from './common.js';

export const INFO = { id: 'temple', name: '古刹', desc: '山中古寺，钟楼、石阶、大殿前的演武场' };

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
function M(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) {
  return new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, ry), V(sx, sy, sz));
}

// ---------- 程序纹理 ----------
function makeTextures() {
  const r = rng(11);
  const T = {};
  T.pave = canvasTex('tp-pave', 512, 512, (c, w, h) => {
    c.fillStyle = '#6f685d'; c.fillRect(0, 0, w, h);
    const n = 4, s = w / n;
    for (let j = 0; j < n; j++) {
      const off = (j % 2) * s / 2;
      for (let i = -1; i < n; i++) {
        const g = (128 + r() * 34) | 0;
        c.fillStyle = `rgb(${g},${g - 6},${g - 16})`;
        c.fillRect(i * s + off + 3, j * s + 3, s - 6, s - 6);
      }
    }
    for (let k = 0; k < 14; k++) {
      c.fillStyle = `rgba(80,95,50,${0.08 + r() * 0.12})`;
      c.beginPath(); c.arc(r() * w, r() * h, 8 + r() * 30, 0, 7); c.fill();
    }
    c.strokeStyle = 'rgba(50,45,38,0.45)'; c.lineWidth = 1.5;
    for (let k = 0; k < 10; k++) {
      let x = r() * w, y = r() * h; c.beginPath(); c.moveTo(x, y);
      for (let q = 0; q < 5; q++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; c.lineTo(x, y); }
      c.stroke();
    }
    noise(c, w, h, 22, r);
  }, { repeat: [14, 14] });
  T.path = canvasTex('tp-path', 256, 256, (c, w, h) => {
    c.fillStyle = '#5f594f'; c.fillRect(0, 0, w, h);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const g = (150 + r() * 25) | 0;
      c.fillStyle = `rgb(${g},${g - 8},${g - 20})`; c.fillRect(i * 128 + 4, j * 128 + 4, 120, 120);
    }
    noise(c, w, h, 18, r);
  }, { repeat: [2, 14] });
  T.stone = canvasTex('tp-stone', 256, 256, (c, w, h) => {
    c.fillStyle = '#5a554d'; c.fillRect(0, 0, w, h);
    const rows = 6, rh = h / rows;
    for (let j = 0; j < rows; j++) {
      const bw = w / 3, off = (j % 2) * bw / 2;
      for (let i = -1; i < 4; i++) {
        const g = (120 + r() * 30) | 0;
        c.fillStyle = `rgb(${g},${g - 4},${g - 12})`;
        c.fillRect(i * bw + off + 2, j * rh + 2, bw - 4, rh - 4);
      }
    }
    noise(c, w, h, 20, r);
  });
  T.plaster = canvasTex('tp-plaster', 256, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#a8402e'); g.addColorStop(1, '#86301f');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 20; k++) {
      c.fillStyle = `rgba(230,190,150,${r() * 0.08})`;
      c.fillRect(r() * w, r() * h, 10 + r() * 50, 4 + r() * 20);
    }
    noise(c, w, h, 16, r);
  });
  T.wood = canvasTex('tp-wood', 128, 256, (c, w, h) => {
    c.fillStyle = '#8a2618'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      c.strokeStyle = `rgba(${r() < 0.5 ? '40,10,5' : '170,70,50'},${0.15 + r() * 0.2})`;
      c.beginPath(); const x = r() * w; c.moveTo(x, 0); c.bezierCurveTo(x + 6, h * 0.3, x - 6, h * 0.7, x + 2, h); c.stroke();
    }
    noise(c, w, h, 14, r);
  });
  T.tile = canvasTex('tp-tile', 256, 256, (c, w, h) => {
    c.fillStyle = '#2f3236'; c.fillRect(0, 0, w, h);
    const n = 8, cw = w / n;
    for (let i = 0; i < n; i++) {
      const g = c.createLinearGradient(i * cw, 0, (i + 1) * cw, 0);
      g.addColorStop(0, '#3a3d42'); g.addColorStop(0.5, '#6a6e74'); g.addColorStop(1, '#3a3d42');
      c.fillStyle = g; c.fillRect(i * cw + 2, 0, cw - 4, h);
    }
    c.fillStyle = 'rgba(20,20,22,0.55)';
    for (let j = 0; j < 6; j++) c.fillRect(0, j * h / 6, w, 3);
    noise(c, w, h, 14, r);
  });
  T.lattice = canvasTex('tp-lattice', 256, 256, (c, w, h) => {
    c.fillStyle = '#5e1810'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#b8873a'; c.lineWidth = 3;
    for (let p = 0; p < 4; p++) {
      const x0 = p * 64 + 6;
      c.strokeRect(x0, 8, 52, 150);
      for (let k = 1; k < 6; k++) { c.beginPath(); c.moveTo(x0, 8 + k * 25); c.lineTo(x0 + 52, 8 + k * 25); c.stroke(); }
      for (let k = 1; k < 3; k++) { c.beginPath(); c.moveTo(x0 + k * 17, 8); c.lineTo(x0 + k * 17, 158); c.stroke(); }
      c.strokeRect(x0, 172, 52, 76);
    }
    noise(c, w, h, 10, r);
  });
  T.bronze = canvasTex('tp-bronze', 128, 128, (c, w, h) => {
    c.fillStyle = '#5a4a30'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 40; k++) {
      c.fillStyle = `rgba(70,120,100,${r() * 0.35})`;
      c.beginPath(); c.arc(r() * w, r() * h, 2 + r() * 10, 0, 7); c.fill();
    }
    noise(c, w, h, 24, r);
  });
  T.grass = canvasTex('tp-grass', 128, 128, (c, w, h) => {
    c.fillStyle = '#5f6440'; c.fillRect(0, 0, w, h); noise(c, w, h, 30, r);
  }, { repeat: [90, 90] });
  T.smoke = canvasTex('tp-smoke', 64, 64, (c, w, h) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(235,230,220,0.9)'); g.addColorStop(1, 'rgba(235,230,220,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  T.mist = canvasTex('tp-mist', 512, 128, (c, w, h) => {
    for (let k = 0; k < 60; k++) {
      const x = r() * w, y = h * (0.35 + r() * 0.35), rad = 20 + r() * 50;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(250,236,215,0.35)'); g.addColorStop(1, 'rgba(250,236,215,0)');
      c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }, { repeat: [5, 1] });
  return T;
}

function textCanvas(key, w, h, bg, text, font) {
  return canvasTex(key, w, h, (c) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d4a63c'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#e8c060'; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2);
  });
}

// ---------- 几何辅助 ----------
// 带按尺寸缩放 UV 的静态盒子
function sBox(mb, mat, cx, cy, cz, sx, sy, sz, { ry = 0, col = false, ts = 0.5 } = {}) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv;
  const d = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k; uv.setXY(i, uv.getX(i) * d[f][0] * ts, uv.getY(i) * d[f][1] * ts);
  }
  mb.static(g, mat, M(cx, cy, cz, 1, 1, 1, ry));
  if (col) mb.box(cx, cy, cz, sx, sy, sz);
}

// 起翘的歇山式屋面：凹曲线剖面沿长度挤出。a = 半进深（含出檐），h = 高
function roof(mb, mat, cx, cy, cz, L, a, h, alongX) {
  const s = new THREE.Shape();
  s.moveTo(-a, 0.35);
  s.quadraticCurveTo(-a * 0.45, h * 0.2, 0, h);
  s.quadraticCurveTo(a * 0.45, h * 0.2, a, 0.35);
  s.lineTo(a, 0);
  s.quadraticCurveTo(a * 0.45, h * 0.2 - 0.35, 0, h - 0.4);
  s.quadraticCurveTo(-a * 0.45, h * 0.2 - 0.35, -a, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, 0, -L / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  mb.static(g, mat, M(cx, cy, cz));
  // 屋脊 + 两端翘角
  const rl = L * 0.9;
  sBox(mb, mat, cx, cy + h - 0.05, cz, alongX ? rl : 0.45, 0.45, alongX ? 0.45 : rl);
  for (const e of [-1, 1]) {
    const ex = alongX ? cx + e * rl / 2 : cx, ez = alongX ? cz : cz + e * rl / 2;
    sBox(mb, mat, ex, cy + h + 0.35, ez, 0.35, 0.8, 0.35);
  }
}

function instanced(mb, geo, mat, mats, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((x, i) => m.setMatrixAt(i, x));
  m.castShadow = shadow; m.receiveShadow = true;
  mb.add(m);
  return m;
}

// ---------- 构建 ----------
export function build(scene, renderer) {
  const mb = new MapBuilder(scene, INFO.id, INFO.name);
  const T = makeTextures();
  const R = rng(23);

  // 天空 / 雾 / 灯光：金色斜阳
  scene.background = canvasTex('tp-sky', 4, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#7b9fc4'); g.addColorStop(0.42, '#d9c3a0');
    g.addColorStop(0.62, '#f2d4a2'); g.addColorStop(1, '#d8b88a');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog(0xe0c39a, 55, 330);
  standardLights(mb, { sky: 0xffe0b0, ground: 0x5b4a36, hemi: 0.75, sun: 0xffbf73, sunI: 2.8, sunPos: [-38, 32, 22], size: 44 });

  const mat = (map, o = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.9, ...o });
  const mStone = mat(T.stone), mPlaster = mat(T.plaster), mWood = mat(T.wood, { roughness: 0.7 });
  const mTile = mat(T.tile, { roughness: 0.75 }), mLattice = mat(T.lattice, { roughness: 0.8 });
  const mBronze = mat(T.bronze, { metalness: 0.65, roughness: 0.45, side: THREE.DoubleSide });
  const mWhite = new THREE.MeshStandardMaterial({ color: 0xc9c0ae, map: T.stone, roughness: 0.85 });
  const mTeal = new THREE.MeshStandardMaterial({ color: 0x2f5d5a, roughness: 0.8 });
  const mGlow = new THREE.MeshStandardMaterial({ color: 0x6a5a48, emissive: 0xffa040, emissiveIntensity: 0.6 });

  // 地面
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), mat(T.grass));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; mb.add(outer);
  const pave = new THREE.Mesh(new THREE.PlaneGeometry(57.6, 59), mat(T.pave));
  pave.rotation.x = -Math.PI / 2; pave.position.set(0, 0.005, 0); pave.receiveShadow = true; mb.add(pave);
  const path = new THREE.Mesh(new THREE.PlaneGeometry(6, 41), mat(T.path));
  path.rotation.x = -Math.PI / 2; path.position.set(0, 0.012, 8.5); path.receiveShadow = true; mb.add(path);

  // 活动边界
  mb.bounds = { minX: -27.6, maxX: 27.6, minZ: -28.6, maxZ: 28.3 };
  mb.killY = -1000;

  // ---- 大殿石台 + 石阶 ----
  const TH = 1.8;
  sBox(mb, mStone, 0, TH / 2, -22.5, 36, TH, 13);
  mb.box(-12, TH / 2, -22.5, 12, TH, 13); mb.box(12, TH / 2, -22.5, 12, TH, 13);
  mb.box(0, TH / 2, -27, 12, TH, 4); // 殿后部分
  mb.platform(-18, 18, -29, -16, TH);
  const steps = 9, sd = 4 / steps;
  for (let i = 0; i < steps; i++) {
    const zf = -12 - i * sd, hh = (i + 1) * TH / steps;
    sBox(mb, mWhite, 0, hh / 2, (zf - 16) / 2, 12, hh, zf + 16);
  }
  mb.ramp(-6, 6, -16, -12, 'z', TH, 0);
  for (const s of [-1, 1]) {
    sBox(mb, mWhite, s * 12, TH + 0.35, -16.25, 12, 0.7, 0.3, { col: true });
    sBox(mb, mWhite, s * 17.85, TH + 0.35, -22.5, 0.3, 0.7, 13, { col: true });
    sBox(mb, mWhite, s * 6.25, TH / 2 + 0.2, -14, 0.5, TH + 0.4, 4.2); // 垂带
  }

  // ---- 大殿 ----
  const cols = []; // [x, z, y0, h, r, collide]
  sBox(mb, mPlaster, 0, TH + 2.75, -24.5, 24, 5.5, 6, { ts: 0.4 });
  mb.box(0, TH + 2.75, -24.5, 25, 5.5, 7);
  sBox(mb, mLattice, 0, TH + 2.2, -21.45, 16, 4.4, 0.1, { ts: 0.25 });
  for (const x of [-12, -8, -4, 4, 8, 12]) cols.push([x, -19.6, TH, 5.5, 0.32, true]);
  sBox(mb, mWood, 0, TH + 5.35, -19.6, 25, 0.4, 0.45);
  sBox(mb, mTeal, 0, TH + 5.75, -24, 27, 0.4, 10);
  roof(mb, mTile, 0, TH + 5.9, -24, 31, 7, 2.2, true);
  sBox(mb, mPlaster, 0, TH + 7.7, -24.5, 17, 2.4, 5.6);
  sBox(mb, mTeal, 0, TH + 9.0, -24.5, 19, 0.35, 7);
  roof(mb, mTile, 0, TH + 9.1, -24.5, 22, 5, 3, true);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.2),
    new THREE.MeshStandardMaterial({ map: textCanvas('tp-plaque', 384, 128, '#1f2f45', '古 刹', 'bold 84px serif'), roughness: 0.6 }));
  plaque.position.set(0, TH + 7.9, -21.65); mb.add(plaque);

  // ---- 外墙 + 山门 ----
  const wallH = 4.2;
  const wall = (cx, cz, sx, sz) => {
    sBox(mb, mPlaster, cx, wallH / 2, cz, sx, wallH, sz, { col: true, ts: 0.4 });
    sBox(mb, mTile, cx, wallH + 0.15, cz, sx + 0.6, 0.3, sz + 0.6);
  };
  wall(-28.8, 0, 0.8, 60); wall(28.8, 0, 0.8, 60);
  wall(0, -29.8, 56.8, 0.8);
  wall(-16.4, 29.2, 24.8, 0.8); wall(16.4, 29.2, 24.8, 0.8);
  sBox(mb, mWood, 0, 1.95, 29.3, 7.6, 3.9, 0.35, { col: true });
  for (const x of [-3.9, 3.9]) cols.push([x, 28.7, 0, 4.4, 0.3, true]);
  sBox(mb, mTeal, 0, 4.55, 29.1, 9, 0.3, 1.6);
  roof(mb, mTile, 0, 4.65, 29.1, 11, 2.6, 1.5, true);
  const gp = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8),
    new THREE.MeshStandardMaterial({ map: textCanvas('tp-gate', 256, 96, '#1f2f45', '山 门', 'bold 60px serif') }));
  gp.position.set(0, 4.0, 28.85); gp.rotation.y = Math.PI; mb.add(gp);

  // ---- 两侧回廊 ----
  for (const s of [-1, 1]) {
    sBox(mb, mStone, s * 25.6, 0.15, 6, 5.6, 0.3, 36);
    mb.platform(s > 0 ? 22.8 : -28.4, s > 0 ? 28.4 : -22.8, -12, 24, 0.3);
    for (let z = -10; z <= 22; z += 4) cols.push([s * 23.2, z, 0.3, 3.4, 0.22, true]);
    sBox(mb, mWood, s * 23.2, 3.85, 6, 0.3, 0.35, 34);
    sBox(mb, mTeal, s * 25.6, 4.0, 6, 5.4, 0.25, 35);
    roof(mb, mTile, s * 25.4, 4.05, 6, 37, 3.7, 1.4, false);
  }

  // ---- 钟楼 ----
  const BT = V(-17, 0, 20);
  sBox(mb, mStone, BT.x, 1.5, BT.z, 5, 3, 5, { col: true });
  for (const dx of [-1.9, 1.9]) for (const dz of [-1.9, 1.9]) cols.push([BT.x + dx, BT.z + dz, 3, 3.2, 0.2, false]);
  sBox(mb, mTeal, BT.x, 6.3, BT.z, 4.6, 0.3, 4.6);
  roof(mb, mTile, BT.x, 6.4, BT.z, 6, 3.4, 1.8, false);
  sBox(mb, mWood, BT.x, 5.9, BT.z, 4, 0.25, 0.25);
  const bellPivot = new THREE.Group(); bellPivot.position.set(BT.x, 5.8, BT.z); mb.add(bellPivot);
  const bellPts = [[0.62, 0], [0.57, 0.12], [0.5, 0.5], [0.46, 1.0], [0.3, 1.15], [0.01, 1.2]].map(p => new THREE.Vector2(p[0], p[1]));
  const bell = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 18), mBronze);
  bell.position.y = -1.35; bell.castShadow = true; bellPivot.add(bell);
  mb.updaters.push((dt, t) => { bellPivot.rotation.x = Math.sin(t * 0.9) * 0.05; });

  // ---- 石碑 ----
  sBox(mb, mWhite, 17, 0.4, 20, 1.8, 0.8, 1.2, { col: true });
  sBox(mb, mWhite, 17, 2.0, 20, 1.2, 2.4, 0.35);
  sBox(mb, mStone, 17, 3.35, 20, 1.5, 0.3, 0.55);
  mb.box(17, 1.8, 20, 1.3, 3.6, 0.5);

  // ---- 柱子（InstancedMesh） ----
  const colGeo = new THREE.CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0);
  instanced(mb, colGeo, mWood, cols.map(c => M(c[0], c[2], c[1], c[4], c[3], c[4])));
  instanced(mb, new THREE.CylinderGeometry(1, 1.15, 1, 10).translate(0, 0.5, 0), mWhite,
    cols.map(c => M(c[0], c[2], c[1], c[4] * 1.5, 0.3, c[4] * 1.5)));
  for (const c of cols) if (c[5]) mb.pillar(c[0], c[1], c[4] + 0.05, c[3], c[2]);

  // ---- 铜鼎 + 香 ----
  const CX = 0, CZ = -6;
  sBox(mb, mWhite, CX, 0.2, CZ, 2.8, 0.4, 2.8);
  const dingPts = [[0.01, 0], [0.85, 0.05], [1.1, 0.3], [1.15, 0.8], [1.25, 1.05], [1.1, 1.05], [1.02, 0.9]].map(p => new THREE.Vector2(p[0], p[1]));
  mb.static(new THREE.LatheGeometry(dingPts, 20), mBronze, M(CX, 1.0, CZ));
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    mb.static(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 8), mBronze, M(CX + Math.cos(a) * 0.65, 0.75, CZ + Math.sin(a) * 0.65));
  }
  for (const s of [-1, 1]) mb.static(new THREE.TorusGeometry(0.28, 0.07, 6, 12, Math.PI), mBronze, M(CX + s * 0.9, 2.05, CZ, 1, 1, 1, Math.PI / 2));
  mb.static(new THREE.CircleGeometry(1.05, 16).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 1 }), M(CX, 1.85, CZ));
  for (let i = 0; i < 5; i++) {
    mb.static(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4), mWood, M(CX - 0.4 + i * 0.2, 2.25, CZ + (i % 2) * 0.15));
    mb.static(new THREE.SphereGeometry(0.05, 6, 4), mGlow, M(CX - 0.4 + i * 0.2, 2.72, CZ + (i % 2) * 0.15));
  }
  mb.pillar(CX, CZ, 1.4, 2.4);
  const smokes = [];
  const smokeMat = new THREE.SpriteMaterial({ map: T.smoke, transparent: true, depthWrite: false, opacity: 0.3 });
  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Sprite(smokeMat.clone()); mb.add(sp);
    smokes.push({ sp, ph: i / 12 });
  }
  mb.updaters.push((dt, t) => {
    for (const s of smokes) {
      const f = (t * 0.18 + s.ph) % 1;
      s.sp.position.set(CX + Math.sin(t * 0.7 + s.ph * 9) * 0.4 * f + f * 1.2, 2.8 + f * 5, CZ + Math.cos(t * 0.5 + s.ph * 7) * 0.3 * f);
      s.sp.scale.setScalar(0.5 + f * 2.4);
      s.sp.material.opacity = Math.sin(f * Math.PI) * 0.32;
    }
    mGlow.emissiveIntensity = 0.6 + Math.sin(t * 6.3) * 0.08 + Math.sin(t * 13.1) * 0.05;
  });

  // ---- 石灯 ----
  const lanterns = [[-8, -10], [8, -10], [-8, 10], [8, 10], [-3, 24], [3, 24]];
  const capGeo = new THREE.ConeGeometry(0.62, 0.4, 4).rotateY(Math.PI / 4);
  for (const [x, z] of lanterns) {
    sBox(mb, mWhite, x, 0.15, z, 0.8, 0.3, 0.8);
    sBox(mb, mWhite, x, 0.75, z, 0.3, 0.9, 0.3);
    sBox(mb, mWhite, x, 1.25, z, 0.7, 0.15, 0.7);
    mb.static(new THREE.BoxGeometry(0.5, 0.45, 0.5), mGlow, M(x, 1.55, z));
    mb.static(capGeo, mWhite, M(x, 1.97, z));
    mb.static(new THREE.SphereGeometry(0.1, 6, 4), mWhite, M(x, 2.22, z));
    mb.pillar(x, z, 0.45, 2.3);
  }

  // ---- 古松与银杏 ----
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x2f4a32, roughness: 0.9, flatShading: true });
  const ginkMat = new THREE.MeshStandardMaterial({ color: 0xe5b23a, roughness: 0.8, flatShading: true });
  const trunks = [], cones = [], crowns = [];
  const addPine = (x, z, s) => {
    const H = 5 * s; const ry = R() * 6.28;
    trunks.push(M(x, 0, z, s, H, s, ry));
    for (let k = 0; k < 3; k++) cones.push(M(x, H * 0.45 + k * 1.5 * s, z, (2.8 - k * 0.75) * s, 2.4 * s, (2.8 - k * 0.75) * s, ry + k));
  };
  const addGinkgo = (x, z, s) => {
    const H = 6 * s;
    trunks.push(M(x, 0, z, s * 1.1, H, s * 1.1));
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7;
      crowns.push(M(x + Math.cos(a) * 1.3 * s, H + (k % 2) * 1.2 * s, z + Math.sin(a) * 1.3 * s, 2.4 * s, 2.0 * s, 2.4 * s, a));
    }
  };
  const inPines = [[-21, -22], [21, -22], [-20.5, -13], [20.5, -13]];
  for (const [x, z] of inPines) { addPine(x, z, 1.15); mb.pillar(x, z, 0.45, 5); }
  const ginkgos = [[-11, 23], [11, 23]];
  for (const [x, z] of ginkgos) { addGinkgo(x, z, 1.2); mb.pillar(x, z, 0.5, 6); }
  for (let i = 0, n = 0; i < 400 && n < 110; i++) {
    const a = R() * Math.PI * 2, d = 34 + R() * 55;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(x) < 32 && Math.abs(z) < 32) continue;
    if (Math.abs(x) < 6 && z > 30 && z < 60) continue; // 山门前留路
    if (R() < 0.12) addGinkgo(x, z, 1 + R() * 0.5); else addPine(x, z, 1 + R() * 0.9);
    n++;
  }
  instanced(mb, new THREE.CylinderGeometry(0.2, 0.32, 1, 7).translate(0, 0.5, 0), trunkMat, trunks);
  instanced(mb, new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0), pineMat, cones);
  instanced(mb, new THREE.IcosahedronGeometry(1, 1), ginkMat, crowns);

  // 地上落叶
  const leafGround = [];
  for (const [x, z] of ginkgos) for (let i = 0; i < 160; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()) * 5.5;
    leafGround.push(new THREE.Matrix4().compose(V(x + Math.cos(a) * d, 0.02, z + Math.sin(a) * d),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, R() * 6.28)), V(1, 1, 1)));
  }
  const lg = instanced(mb, new THREE.CircleGeometry(0.08, 5), new THREE.MeshStandardMaterial({ color: 0xf2c24a, roughness: 0.9 }), leafGround, false);
  const tmpC = new THREE.Color();
  for (let i = 0; i < leafGround.length; i++) lg.setColorAt(i, tmpC.setHSL(0.11 + R() * 0.03, 0.75, 0.45 + R() * 0.15));

  // 飘落的银杏叶
  const NL = 180;
  const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14, 0.1),
    new THREE.MeshStandardMaterial({ color: 0xf0c040, side: THREE.DoubleSide, roughness: 0.8 }), NL);
  mb.add(leaves);
  const LS = [];
  const resetLeaf = (l, top) => {
    const g = ginkgos[(R() * ginkgos.length) | 0], a = R() * 6.28, d = R() * 4;
    l.x = g[0] + Math.cos(a) * d; l.z = g[1] + Math.sin(a) * d;
    l.y = top ? 6 + R() * 3.5 : R() * 9; l.ph = R() * 6.28; l.sp = 0.5 + R() * 0.5;
  };
  for (let i = 0; i < NL; i++) { const l = {}; resetLeaf(l, false); LS.push(l); }
  const dummy = new THREE.Object3D();
  mb.updaters.push((dt, t) => {
    for (let i = 0; i < NL; i++) {
      const l = LS[i];
      l.y -= dt * l.sp; l.x += Math.sin(t * 1.3 + l.ph) * dt * 0.6 + dt * 0.25; l.z += Math.cos(t * 0.9 + l.ph) * dt * 0.4;
      if (l.y < 0.03) resetLeaf(l, true);
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(t * 2 + l.ph, t * 1.5 + l.ph * 2, l.ph);
      dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
    }
    leaves.instanceMatrix.needsUpdate = true;
  });

  // ---- 幡旗 ----
  const banners = [];
  for (const [s, ch] of [[-1, '禅'], [1, '武']]) {
    const px = s * 6, pz = 26;
    mb.static(new THREE.CylinderGeometry(0.08, 0.1, 7, 6), mWood, M(px, 3.5, pz));
    mb.static(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 5).rotateZ(Math.PI / 2), mWood, M(px - s * 0.6, 6.7, pz));
    mb.pillar(px, pz, 0.2, 7);
    const geo = new THREE.PlaneGeometry(1, 3.2, 2, 10);
    const bm = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: canvasTex('tp-ban-' + ch, 128, 384, (c, w, h) => {
        c.fillStyle = '#9c2418'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#d4a63c'; c.lineWidth = 8; c.strokeRect(6, 6, w - 12, h - 12);
        c.fillStyle = '#e8c060'; c.font = 'bold 96px serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(ch, w / 2, h / 2);
      }), side: THREE.DoubleSide, roughness: 0.85,
    }));
    bm.position.set(px - s * 0.6, 6.7 - 1.65, pz); bm.castShadow = true; mb.add(bm);
    banners.push({ geo, base: Float32Array.from(geo.attributes.position.array), ph: s });
  }
  mb.updaters.push((dt, t) => {
    for (const b of banners) {
      const p = b.geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = b.base[i * 3], y = b.base[i * 3 + 1], d = (1.6 - y) / 3.2;
        p.setZ(i, Math.sin(t * 2.4 + y * 1.6 + x * 2 + b.ph) * 0.16 * d);
      }
      p.needsUpdate = true; b.geo.computeVertexNormals();
    }
  });

  // ---- 远山与云雾 ----
  const mtnGeo = new THREE.ConeGeometry(1, 1, 7, 1).translate(0, 0.5, 0);
  const layers = [
    { r: 105, n: 16, h: [28, 50], col: 0x55684f },
    { r: 155, n: 18, h: [45, 80], col: 0x7d8c80 },
    { r: 215, n: 20, h: [65, 115], col: 0xa3ab9f },
  ];
  for (const L of layers) {
    const ms = [];
    for (let i = 0; i < L.n; i++) {
      const a = (i / L.n) * Math.PI * 2 + R() * 0.3, d = L.r + (R() - 0.5) * 25;
      const h = L.h[0] + R() * (L.h[1] - L.h[0]);
      ms.push(M(Math.cos(a) * d, -2, Math.sin(a) * d, h * (0.9 + R() * 0.6), h, h * (0.8 + R() * 0.5), R() * 6));
    }
    if (L.r === 105) ms.push(M(0, -2, -78, 55, 42, 40)); // 寺后主峰
    instanced(mb, mtnGeo, new THREE.MeshStandardMaterial({ color: L.col, roughness: 1, flatShading: true }), ms, false);
  }
  const mistRings = [];
  for (const [rad, y, hgt, sp] of [[85, 6, 22, 0.004], [135, 12, 34, -0.003], [185, 20, 40, 0.002]]) {
    const tex = T.mist.clone(); tex.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, hgt, 48, 1, true),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, opacity: 0.85 }));
    m.position.y = y; mb.add(m); mistRings.push({ tex, sp });
  }
  mb.updaters.push((dt) => { for (const m of mistRings) m.tex.offset.x += m.sp * dt; });

  // ---- 出生点与武器点 ----
  const sp = [[-12, 0, -4], [12, 0, -4], [-14, 0, 10], [14, 0, 10], [0, 0, 6], [-5, 0, 18], [6, 0, 18],
    [-8, TH, -17.5], [8, TH, -17.5], [-20, 0, 0], [20, 0, 0]];
  for (const p of sp) mb.spawnPoints.push(V(...p));

  // 回血包：三红一青。青团（毒）放在大殿高台最深处，得冒险上去拿
  mb.health(0, -22); mb.health(-19, 22); mb.health(18, 23); mb.health(-21, -18, true);
  const ws = [[-5, 0, 0], [5, 0, 0], [0, 0, 12], [-18, 0, 6], [18, 0, 6], [0, TH, -17.5], [-13, TH, -19], [13, TH, -19]];
  for (const p of ws) mb.weaponSpawns.push(V(...p));

  return mb.finish();
}
