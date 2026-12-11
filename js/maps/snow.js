// 雪峰：雪山之巅的断崖平台。东侧为开放断崖（可坠落），吊桥通往小侧峰。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MapBuilder, canvasTex, rng, noise, standardLights } from './common.js';

export const INFO = { id: 'snow', name: '雪峰', desc: '雪山之巅的断崖平台，风雪中的决斗' };

const EDGE = 22;          // 主平台断崖边 x
const PEAK = { x: 40, z: 0, r: 7 };
const BR = { x0: 22, x1: 34, hw: 1.3, sag: 0.4 };

// ---------- 纹理 ----------
const texSnow = rep => canvasTex('snow-ground', 256, 256, (g, w, h) => {
  const r = rng(11);
  g.fillStyle = '#e4ebf5'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(160,182,215,0.16)' : 'rgba(255,255,255,0.5)';
    g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 10, 0, Math.PI * 2); g.fill();
  }
  noise(g, w, h, 12, r);
}, { repeat: rep });

const texRock = rep => canvasTex('snow-rock', 256, 256, (g, w, h) => {
  const r = rng(23);
  g.fillStyle = '#5b616c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 120; i++) {
    const c = 70 + r() * 50 | 0;
    g.fillStyle = `rgba(${c},${c + 4},${c + 12},0.5)`;
    g.beginPath(); g.ellipse(r() * w, r() * h, 4 + r() * 26, 3 + r() * 12, r() * 3, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(28,30,36,0.6)'; g.lineWidth = 1.5;
  for (let i = 0; i < 25; i++) {
    let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 40; y += r() * 30; g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 80; i++) { g.fillStyle = 'rgba(235,240,250,0.35)'; g.fillRect(r() * w, r() * h, 6 + r() * 20, 2 + r() * 3); }
  noise(g, w, h, 20, r);
}, { repeat: rep });

const texStone = rep => canvasTex('snow-stone', 256, 256, (g, w, h) => {
  const r = rng(37);
  g.fillStyle = '#353840'; g.fillRect(0, 0, w, h);
  const rows = 4, bh = h / rows;
  for (let y = 0; y < rows; y++) {
    let x = -(y % 2) * 32;
    while (x < w) {
      const bw = 48 + r() * 40, c = 100 + r() * 35 | 0;
      g.fillStyle = `rgb(${c},${c + 3},${c + 9})`; g.fillRect(x + 2, y * bh + 2, bw - 4, bh - 4); x += bw;
    }
    g.fillStyle = 'rgba(240,245,255,0.5)'; g.fillRect(0, y * bh + 2, w, 2 + r() * 3);
  }
  noise(g, w, h, 22, r);
}, { repeat: rep });

const texWood = rep => canvasTex('snow-wood', 128, 256, (g, w, h) => {
  const r = rng(5);
  g.fillStyle = '#6a4a30'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(${40 + r() * 30 | 0},${25 + r() * 20 | 0},15,0.5)`; g.lineWidth = 1 + r() * 2;
    const x = r() * w; g.beginPath(); g.moveTo(x, 0);
    g.bezierCurveTo(x + (r() - 0.5) * 20, h / 3, x + (r() - 0.5) * 20, 2 * h / 3, x, h); g.stroke();
  }
  noise(g, w, h, 16, r);
}, { repeat: rep });

const texCloud = (key, seed) => canvasTex(key, 512, 512, (g, w, h) => {
  const r = rng(seed);
  for (let i = 0; i < 220; i++) {
    const x = r() * w, y = r() * h, rad = 20 + r() * 70;
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      const cx = x + ox, cy = y + oy;
      if (cx + rad < 0 || cx - rad > w || cy + rad < 0 || cy - rad > h) continue;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
      gr.addColorStop(0, 'rgba(255,244,240,0.35)'); gr.addColorStop(1, 'rgba(255,244,240,0)');
      g.fillStyle = gr; g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  }
}, { repeat: [3, 3] });

const texDot = () => canvasTex('snow-dot', 64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

const texFlag = () => canvasTex('snow-flag', 64, 64, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  g.beginPath(); g.arc(w / 2, h / 2, 12, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(10, 46 + i * 3); g.lineTo(54, 46 + i * 3); g.stroke(); }
});

// 平台外的雪坡起伏（边界内恒为 0；断崖边附近淡出为 0）
function terrainY(x, z) {
  const d = Math.max(0, -31 - x, Math.abs(z) - 31);
  if (d <= 0) return 0;
  const f = THREE.MathUtils.clamp((EDGE - x) / 14, 0, 1);
  return (d * 0.3 + (Math.sin(x * 0.3) * Math.cos(z * 0.27) + 1) * Math.min(d, 4) * 0.4) * f;
}

const M = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

export function build(scene, renderer) {
  const mb = new MapBuilder(scene, INFO.id, INFO.name);
  const r = rng(2024);

  // ---------- 天空、雾、光 ----------
  scene.background = canvasTex('snow-sky', 4, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#14234a'); gr.addColorStop(0.35, '#3c5d96'); gr.addColorStop(0.55, '#8ea6cf');
    gr.addColorStop(0.67, '#f2b27a'); gr.addColorStop(0.77, '#e08a5c'); gr.addColorStop(1, '#a07a8a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog(0xa8a8c4, 45, 330);
  const { sun } = standardLights(mb, { sky: 0x8fa8d8, ground: 0x4a5570, hemi: 0.9, sun: 0xffa566, sunI: 2.6, sunPos: [63, 28, -25], size: 50 });
  sun.target.position.set(8, 0, 0);

  const sunDir = new THREE.Vector3(1, 0.12, -0.45).normalize();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texDot(), color: 0xffa050, blending: THREE.AdditiveBlending, fog: false, depthWrite: false, transparent: true }));
  glow.position.copy(sunDir).multiplyScalar(320); glow.scale.set(140, 140, 1); mb.add(glow);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false }));
  disc.position.copy(sunDir).multiplyScalar(310); disc.lookAt(0, 0, 0); mb.add(disc);

  // ---------- 材质 ----------
  const matSnow = new THREE.MeshStandardMaterial({ map: texSnow([30, 45]), roughness: 0.92, color: 0xf4f7ff });
  const matSnowS = new THREE.MeshStandardMaterial({ map: texSnow([2, 2]), roughness: 0.9, color: 0xf4f7ff });
  const matRock = new THREE.MeshStandardMaterial({ map: texRock([2, 2]), roughness: 0.95 });
  const matCliff = new THREE.MeshStandardMaterial({ map: texRock([18, 9]), roughness: 0.95 });
  const matStone = new THREE.MeshStandardMaterial({ map: texStone([2, 1]), roughness: 0.85 });
  const matWood = new THREE.MeshStandardMaterial({ map: texWood([1, 1]), roughness: 0.8 });
  const matRope = new THREE.MeshStandardMaterial({ color: 0x8a7458, roughness: 1 });

  // ---------- 地面与断崖 ----------
  mb.baseGround = -100;
  mb.groundFn = (x, z) => (x <= EDGE && x >= -70 && Math.abs(z) <= 70) ? 0 : -100;
  mb.killY = -15;
  mb.bounds = { minX: -30, maxX: 48, minZ: -30, maxZ: 30 };

  const gGeo = new THREE.PlaneGeometry(92, 140, 46, 70);
  gGeo.rotateX(-Math.PI / 2); gGeo.translate(-24, 0, 0);
  const gp = gGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, terrainY(gp.getX(i), gp.getZ(i)));
  gGeo.computeVertexNormals();
  const ground = new THREE.Mesh(gGeo, matSnow); ground.receiveShadow = true; mb.add(ground);
  const cliff = new THREE.Mesh(new THREE.BoxGeometry(92, 46, 140), matCliff);
  cliff.position.set(-24, -23.2, 0); mb.add(cliff);

  // 侧峰岩柱
  mb.static(new THREE.CylinderGeometry(PEAK.r, 3.5, 60, 9), matRock, M(PEAK.x, -30.15, PEAK.z));
  mb.static(new THREE.CylinderGeometry(PEAK.r + 0.15, PEAK.r, 0.3, 9), matSnowS, M(PEAK.x, -0.15, PEAK.z));
  mb.platform(33.5, 46.5, -2.5, 2.5, 0);
  mb.platform(35, 45, -4.5, 4.5, 0);
  mb.platform(37.5, 42.5, -6.5, 6.5, 0);

  // ---------- 岩石（实例化）----------
  const rocks = [];
  for (let i = 0; i < 60; i++) { const s = 1.5 + r() * 3; rocks.push(M(EDGE + 0.3 + r() * 2, -s * 1.3 - r() * 38, -70 + r() * 140, r() * 6, s, s * (0.7 + r() * 0.6), s, r(), r())); }
  for (let i = 0; i < 24; i++) {
    const a = r() * Math.PI * 2, s = 1.5 + r() * 2.5, y = -2 - s - r() * 45;
    const rr = PEAK.r * (1 - (-y) / 60 * 0.5) + 0.5;
    rocks.push(M(PEAK.x + Math.cos(a) * rr, y, PEAK.z + Math.sin(a) * rr, r() * 6, s, s, s, r(), r()));
  }
  for (let i = 0; i < 45; i++) {
    let x, z;
    do { x = -70 + r() * 88; z = -70 + r() * 140; } while (x > -34 && Math.abs(z) < 34);
    const s = 2 + r() * 6;
    rocks.push(M(x, terrainY(x, z) - s * 0.3, z, r() * 6, s, s * (0.6 + r() * 0.5), s * (0.8 + r() * 0.4), r() * 0.4, r() * 0.4));
  }
  const boulders = [[-12, -21, 1.4], [-12, 22, 1.6], [19, -7, 1.2]];
  for (const [x, z, s] of boulders) {
    rocks.push(M(x, 0.3 * s, z, r() * 6, 1.3 * s, 0.9 * s, 1.1 * s));
    mb.box(x, 0.4 * s, z, 2.2 * s, 1.2 * s, 2.2 * s);
  }
  const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), matRock, rocks.length);
  rocks.forEach((m, i) => rockMesh.setMatrixAt(i, m));
  rockMesh.castShadow = rockMesh.receiveShadow = true; mb.add(rockMesh);

  // ---------- 中央祭坛（高 1.6，两侧台阶）----------
  const AH = 1.6;
  mb.staticBox(matStone, -9, AH / 2 - 0.1, 0, 10, AH - 0.2, 10);
  mb.staticBox(matStone, -9, AH - 0.1, 0, 10.4, 0.2, 10.4);
  mb.platform(-14, -4, -5, 5, AH);
  mb.box(-9, 0.5, 0, 10, 1.0, 10);
  for (let i = 0; i < 4; i++) {
    const top = AH * (1 - (i + 0.5) / 4);
    mb.staticBox(matStone, -4 + 0.75 * i + 0.375, top / 2, 0, 0.75, top, 4);
    mb.staticBox(matStone, -9, top / 2, -5 - 0.75 * i - 0.375, 4, top, 0.75);
  }
  mb.ramp(-4, -1, -2, 2, 'x', AH, 0);
  mb.ramp(-11, -7, -8, -5, 'z', 0, AH);
  for (let i = 0; i < 9; i++) mb.staticBox(matSnowS, -13 + r() * 8, AH + 0.02, -4 + r() * 8, 1 + r() * 2, 0.05, 0.6 + r() * 1.2, r() * 3);

  // 断柱：祭坛四角 + 场地散布
  const pillarAt = (x, z, h, y0) => {
    mb.staticBox(matStone, x, y0 + 0.2, z, 1.5, 0.4, 1.5);
    mb.static(new THREE.CylinderGeometry(0.5, 0.6, h, 10), matStone, M(x, y0 + 0.4 + h / 2, z));
    mb.static(new THREE.CylinderGeometry(0.52, 0.5, 0.12, 10), matSnowS, M(x, y0 + 0.4 + h + 0.04, z, 0, 1, 1, 1, 0.12, 0.08));
    mb.box(x, y0 + (h + 0.4) / 2, z, 1.5, h + 0.4, 1.5);
  };
  for (const [x, z, h] of [[-13, -4, 2.5], [-13, 4, 4], [-5, -4, 1.4], [-5, 4, 3.2]]) pillarAt(x, z, h, AH);
  const field = [[9, -7, 3.5], [9, 7, 1.8], [-3, -17, 2.6], [-3, 17, 4.2], [-19, -12, 1.5], [-19, 12, 3], [16, -22, 2.2], [16, 22, 3.8]];
  for (const [x, z, h] of field) pillarAt(x, z, h, 0);
  // 倒下的柱段
  for (const [x, z, ry] of [[10.5, -5, 0.6], [-17.3, -13.5, 2.1], [17.5, 20.5, 1.2]]) {
    mb.static(new THREE.CylinderGeometry(0.45, 0.45, 2.2, 10), matStone, M(x, 0.45, z, ry, 1, 1, 1, 0, Math.PI / 2));
    mb.box(x, 0.45, z, 2.2, 0.9, 2.2);
  }
  // 碎石
  const rub = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matStone, 40);
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2, d = 6 + r() * 5, s = 0.15 + r() * 0.3;
    rub.setMatrixAt(i, M(-9 + Math.cos(a) * d, s * 0.3, Math.sin(a) * d, r() * 3, s * 1.6, s, s * 1.2, r() * 0.4, r() * 0.4));
  }
  rub.castShadow = rub.receiveShadow = true; mb.add(rub);

  // 火盆（祭坛上）
  const BZ = [-6.5, 2.5];
  mb.static(new THREE.CylinderGeometry(0.2, 0.32, 0.7, 8), matStone, M(BZ[0], AH + 0.35, BZ[1]));
  mb.static(new THREE.CylinderGeometry(0.55, 0.32, 0.45, 10), matStone, M(BZ[0], AH + 0.9, BZ[1]));
  mb.pillar(BZ[0], BZ[1], 0.55, 1.2, AH);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 8), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9 }));
  flame.position.set(BZ[0], AH + 1.5, BZ[1]); mb.add(flame);
  const fire = new THREE.PointLight(0xff8a3a, 25, 14, 2); fire.position.set(BZ[0], AH + 1.9, BZ[1]); mb.add(fire);
  mb.updaters.push((dt, t) => {
    const f = 0.85 + 0.15 * Math.sin(t * 17) + 0.1 * Math.sin(t * 29.3);
    flame.scale.set(1 + 0.1 * Math.sin(t * 13), f, 1 + 0.1 * Math.cos(t * 11));
    fire.intensity = 22 * f;
  });

  // ---------- 吊桥 ----------
  const sagAt = x => -BR.sag * (1 - Math.abs(2 * (x - BR.x0) / (BR.x1 - BR.x0) - 1));
  const xm = (BR.x0 + BR.x1) / 2;
  mb.ramp(BR.x0, xm, -BR.hw, BR.hw, 'x', 0, -BR.sag);
  mb.ramp(xm, BR.x1, -BR.hw, BR.hw, 'x', -BR.sag, 0);
  const nPl = 28, planks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.08, 2.7), matWood, nPl);
  for (let i = 0; i < nPl; i++) {
    const x = BR.x0 - 0.2 + i * (BR.x1 - BR.x0 + 0.4) / (nPl - 1);
    planks.setMatrixAt(i, M(x, sagAt(THREE.MathUtils.clamp(x, BR.x0, BR.x1)) - 0.04, (r() - 0.5) * 0.1, (r() - 0.5) * 0.06));
  }
  planks.castShadow = planks.receiveShadow = true; mb.add(planks);
  const posts = [[21.6, -1.6], [21.6, 1.6], [34, -1.6], [34, 1.6]];
  for (const [x, z] of posts) { mb.staticBox(matWood, x, 1.2, z, 0.25, 2.4, 0.25); mb.pillar(x, z, 0.2, 2.4); }
  const rope = (a, b, sag, rad = 0.03) => {
    const pts = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0))); }
    mb.static(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, rad, 4), matRope);
    return t => new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0));
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const s of [-1, 1]) {
    rope(V(21.6, 1.1, 1.4 * s), V(34, 1.1, 1.4 * s), BR.sag + 0.1);
    rope(V(21.6, 0.0, 1.35 * s), V(34, 0.0, 1.35 * s), BR.sag, 0.04);
  }

  // ---------- 经幡 ----------
  const flags = [];
  const flagLine = (a, b, sag, n) => {
    const at = rope(a, b, sag, 0.015);
    const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    for (let i = 1; i < n; i++) flags.push({ p: at(i / n), yaw, ph: r() * 6 });
  };
  const PT = [-12, AH + 7, 0];
  mb.static(new THREE.CylinderGeometry(0.08, 0.11, 7, 6), matWood, M(-12, AH + 3.5, 0));
  mb.pillar(-12, 0, 0.2, 7, AH);
  for (const [x, z] of [[-22, -16], [-22, 16], [-26, 0]]) {
    mb.static(new THREE.CylinderGeometry(0.07, 0.09, 3.6, 6), matWood, M(x, 1.8, z));
    mb.pillar(x, z, 0.2, 3.6);
    flagLine(V(...PT), V(x, 3.5, z), 0.9, 16);
  }
  mb.static(new THREE.CylinderGeometry(0.07, 0.1, 6, 6), matWood, M(42, 3, 3));
  mb.pillar(42, 3, 0.2, 6);
  for (const s of [-1, 1]) flagLine(V(21.6, 2.35, 1.6 * s), V(34, 2.35, 1.6 * s), 0.5, 18);
  flagLine(V(42, 5.9, 3), V(34, 2.35, -1.6), 0.4, 10);
  flagLine(V(42, 5.9, 3), V(46, 0.3, -3.5), 0.3, 8);
  const fGeo = new THREE.PlaneGeometry(0.42, 0.55); fGeo.translate(0, -0.3, 0);
  const flagMesh = new THREE.InstancedMesh(fGeo, new THREE.MeshStandardMaterial({ map: texFlag(), side: THREE.DoubleSide, roughness: 0.9 }), flags.length);
  const FC = [0x2a5fc0, 0xf2f2f2, 0xc83a2a, 0x2f9a4a, 0xe8c53a].map(c => new THREE.Color(c));
  flags.forEach((f, i) => flagMesh.setColorAt(i, FC[i % 5]));
  flagMesh.castShadow = true; mb.add(flagMesh);
  const dummy = new THREE.Object3D(); dummy.rotation.order = 'YXZ';
  mb.updaters.push((dt, t) => {
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i];
      dummy.position.copy(f.p);
      dummy.rotation.set(0.5 + 0.35 * Math.sin(t * 3 + f.ph) + 0.15 * Math.sin(t * 7.3 + f.ph * 2), f.yaw, 0.08 * Math.sin(t * 5 + f.ph));
      dummy.updateMatrix(); flagMesh.setMatrixAt(i, dummy.matrix);
    }
    flagMesh.instanceMatrix.needsUpdate = true;
  });

  // ---------- 出生点 / 武器点 ----------
  const spawns = [[-20, 0, -20], [-20, 0, 20], [0, 0, -20], [0, 0, 20], [14, 0, -12], [14, 0, 12], [6, 0, 0], [-8, AH, -1.5], [-22, 0, 5], [39, 0, 0]];
  const weps = [[0, 0, -10], [0, 0, 10], [-9, AH, 3.2], [17, 0, 0], [41, 0, -3], [-23, 0, -8], [-14, 0, 14], [10, 0, -24]];
  for (const p of spawns) mb.spawnPoints.push(new THREE.Vector3(...p));
  for (const p of weps) mb.weaponSpawns.push(new THREE.Vector3(...p));

  // 回血包：三红一青。雪峰西侧雪原开阔，毒包丢在最远的西南角
  mb.health(-11, 6); mb.health(-27, -7); mb.health(12, -25); mb.health(12, 25, true);

  // ---------- 雪松（实例化）----------
  const keep = [...spawns, ...weps].map(p => [p[0], p[2]]).concat(field.map(p => [p[0], p[1]]), boulders.map(b => [b[0], b[1]]), [[-22, -16], [-22, 16], [-26, 0]]);
  const trees = [];
  const ok = (x, z, rad) => keep.every(p => (p[0] - x) ** 2 + (p[1] - z) ** 2 > rad * rad) && trees.every(t => (t[0] - x) ** 2 + (t[1] - z) ** 2 > 6.25);
  for (let k = 0; k < 600 && trees.length < 34; k++) {
    const x = -29.5 + r() * 46, z = -29.5 + r() * 59;
    if (!(x < -25 || Math.abs(z) > 25.5) || !ok(x, z, 3.5)) continue;
    const s = 0.8 + r() * 0.5; trees.push([x, z, s, 0]);
    mb.pillar(x, z, 0.35 * s, 3);
  }
  for (let k = 0; k < 2000 && trees.length < 210; k++) {
    const x = -70 + r() * 86, z = -70 + r() * 140;
    if ((x > -31.5 && Math.abs(z) < 31.5) || !ok(x, z, 0)) continue;
    trees.push([x, z, 0.9 + r() * 0.9, terrainY(x, z)]);
  }
  const cones = [[1.6, 2.4, 2.4], [1.25, 2.0, 3.6], [0.85, 1.6, 4.7]];
  const leafGeo = mergeGeometries(cones.map(([rad, h, y]) => new THREE.ConeGeometry(rad, h, 8).translate(0, y, 0)));
  const capGeo = mergeGeometries(cones.map(([rad, h, y]) => { const ch = h * 0.52; return new THREE.ConeGeometry(rad * 0.62, ch, 8).translate(0, y + h / 2 + 0.05 - ch / 2, 0); }));
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 2, 6).translate(0, 1, 0);
  const tMeshes = [
    new THREE.InstancedMesh(trunkGeo, matWood, trees.length),
    new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x1f3d32, roughness: 0.9, flatShading: true }), trees.length),
    new THREE.InstancedMesh(capGeo, new THREE.MeshStandardMaterial({ color: 0xf0f4fb, roughness: 0.85, flatShading: true }), trees.length),
  ];
  trees.forEach(([x, z, s, y], i) => { const m = M(x, y - 0.1, z, r() * 6, s, s * (0.9 + r() * 0.3), s); tMeshes.forEach(t => t.setMatrixAt(i, m)); });
  for (const t of tMeshes) { t.castShadow = t.receiveShadow = true; mb.add(t); }

  // ---------- 远山 ----------
  const mts = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + r() * 0.2, d = 130 + r() * 130;
    mts.push(M(Math.cos(a) * d, -45, Math.sin(a) * d, r() * 6, 40 + r() * 40, 70 + r() * 70, 40 + r() * 40));
  }
  for (let i = 0; i < 7; i++) {
    const a = -0.9 + r() * 1.8, d = 65 + r() * 45;
    mts.push(M(Math.cos(a) * d, -45, Math.sin(a) * d, r() * 6, 8 + r() * 8, 45 + r() * 30, 8 + r() * 8));
  }
  const mtGeo = new THREE.ConeGeometry(1, 1, 7, 1).translate(0, 0.5, 0);
  const capM = new THREE.ConeGeometry(0.385, 0.36, 7, 1).translate(0, 0.82, 0);
  const mt1 = new THREE.InstancedMesh(mtGeo, new THREE.MeshStandardMaterial({ map: texRock([3, 3]), color: 0x8a93a8, flatShading: true }), mts.length);
  const mt2 = new THREE.InstancedMesh(capM, new THREE.MeshStandardMaterial({ color: 0xf2f0f6, flatShading: true }), mts.length);
  mts.forEach((m, i) => { mt1.setMatrixAt(i, m); mt2.setMatrixAt(i, m); });
  mb.add(mt1); mb.add(mt2);

  // ---------- 云海 ----------
  const base = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: 0xc2aebb }));
  base.rotation.x = -Math.PI / 2; base.position.y = -44; mb.add(base);
  const clouds = [];
  for (const [y, seed, op] of [[-36, 3, 0.9], [-28, 9, 0.6]]) {
    const tex = texCloud('snow-cloud' + seed, seed);
    const c = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ map: tex, color: 0xffe2d4, transparent: true, opacity: op, depthWrite: false }));
    c.rotation.x = -Math.PI / 2; c.position.y = y; mb.add(c); clouds.push(tex);
  }
  mb.updaters.push(dt => { clouds[0].offset.x += dt * 0.003; clouds[1].offset.x += dt * 0.005; clouds[1].offset.y += dt * 0.001; });

  // ---------- 飘雪 ----------
  const N = 2500, sp = new Float32Array(N * 3), spd = new Float32Array(N);
  for (let i = 0; i < N; i++) { sp[i * 3] = -45 + r() * 100; sp[i * 3 + 1] = -10 + r() * 40; sp[i * 3 + 2] = -45 + r() * 90; spd[i] = 1 + r() * 1.5; }
  const sGeo = new THREE.BufferGeometry(); sGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const snow = new THREE.Points(sGeo, new THREE.PointsMaterial({ size: 0.22, map: texDot(), transparent: true, depthWrite: false, color: 0xffffff }));
  snow.frustumCulled = false; mb.add(snow);
  mb.updaters.push((dt, t) => {
    const w = 2.5 + Math.sin(t * 0.4) * 1.5;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      sp[k] += (w + Math.sin(t * 0.9 + i) * 0.6) * dt;
      sp[k + 1] -= spd[i] * dt;
      sp[k + 2] += Math.cos(t * 0.7 + i * 0.37) * 0.5 * dt;
      if (sp[k + 1] < -12 || sp[k] > 55) { sp[k] = -45 + r() * 100; sp[k + 1] = 28; sp[k + 2] = -45 + r() * 90; }
    }
    sGeo.attributes.position.needsUpdate = true;
  });

  return mb.finish();
}
