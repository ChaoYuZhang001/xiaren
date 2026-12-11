// 枫谷：秋日山谷。浅溪自西向东横穿谷底，木拱桥与石墩是两处过溪的路；
// 东北的观枫台挑在东侧溪谷之上，台东不设栏杆，被打落就是深涧。
import * as THREE from 'three';
import { MapBuilder, canvasTex, rng, noise, standardLights } from './common.js';

export const INFO = { id: 'maple', name: '枫谷', desc: '秋枫漫谷，浅溪横穿，溪东是断崖深涧' };

// ---------- 地形 ----------
// 溪流中心线：自西向东缓缓摆过去
const zc = x => 6 + 2.4 * Math.sin(x * 0.085 + 0.3) + 0.7 * Math.sin(x * 0.27 + 2);
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// 地面是 180 宽、128 段的网格，格距固定；崖口落在格点上，网格才与地形函数严丝合缝，人不会悬在半坡
const CELL = 180 / 128;
const CLIFF = -90 + 81 * CELL, CLIFF2 = -90 + 83 * CELL;

// 谷底：中央 44×44 平整，浅溪下凹；东缘跌进深涧，西/北/南三面缓缓起山
function groundFn(x, z) {
  const d = Math.abs(z - zc(x));
  let y = -0.55 * (1 - smooth(1.5, 3.4, d));             // 浅溪河床
  // 东缘：崖口到台缘整段走直线，和网格的线性插值对得上，落差十一米半
  y -= 11.5 * Math.min(1, Math.max(0, (x - CLIFF) / (CLIFF2 - CLIFF)));
  // 三面山：往外指数收敛，九十米开外自然收成一道山脊，挡住地平线
  const out = Math.max(-22 - x, -22 - z, z - 22, 0);
  const hill = 16 * (1 - Math.exp(-out / 26));
  const wob = Math.sin(x * 0.23) * Math.cos(z * 0.19) * Math.min(out, 6) * 0.35;
  y += (hill + wob) * smooth(3.2, 7.5, d);               // 溪流走廊里不起山，谷口留缝
  // 溪谷对岸：从 x≈36 起抬起来，和其余三面接上
  const bank = 15 * (1 - Math.exp(-Math.max(0, x - 36) / 26));
  y += bank * smooth(7, 20, d);
  return y;
}

// 位置 + 欧拉 + 缩放 → 矩阵（静态件与实例共用）
function TM(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz));
}

// 按米缩放 UV 的静态盒子，木纹石纹不会被拉伸
function sBox(mb, mat, cx, cy, cz, sx, sy, sz, { ry = 0, k = 0.5 } = {}) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const j = f * 4 + i;
    uv.setXY(j, uv.getX(j) * dims[f][0] * k, uv.getY(j) * dims[f][1] * k);
  }
  mb.static(g, mat, TM(cx, cy, cz, 0, ry, 0));
}

// 秋枫的几种红橙
const AUT = [0xb8381c, 0xcf4d1e, 0xe0692a, 0xdc8a34, 0xc7a03a, 0x9c2a18, 0xd23c22, 0xb86a2a];

// ---------- 程序纹理 ----------
function makeTextures() {
  const T = {};
  T.ground = canvasTex('mp-ground', 512, 512, (c, w, h) => {
    const R = rng(11);
    c.fillStyle = '#77703f'; c.fillRect(0, 0, w, h);     // 枯草混落叶的底色
    const cols = ['#6f6a3c', '#8a8046', '#5f6034', '#9a7a3e', '#b0622c', '#c87838', '#7d6a35', '#a5562a'];
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = cols[(R() * cols.length) | 0];
      c.globalAlpha = 0.25 + R() * 0.5;
      c.beginPath();
      c.ellipse(R() * w, R() * h, 1 + R() * 4, 0.6 + R() * 1.4, R() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 90; i++) {                        // 零星落叶
      c.fillStyle = `hsl(${10 + R() * 20},${60 + R() * 25}%,${34 + R() * 16}%)`;
      c.save(); c.translate(R() * w, R() * h); c.rotate(R() * 6.28);
      c.beginPath(); c.ellipse(0, 0, 3 + R() * 3, 2 + R() * 2, 0, 0, 7); c.fill();
      c.restore();
    }
    noise(c, w, h, 22, R);
  }, { repeat: [42, 42] });

  T.stone = canvasTex('mp-stone', 256, 256, (c, w, h) => {
    const R = rng(43);
    c.fillStyle = '#7d766a'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      c.fillStyle = R() < 0.5
        ? `rgba(${90 + R() * 50 | 0},${85 + R() * 45 | 0},${74 + R() * 40 | 0},0.5)`
        : `rgba(120,140,90,${R() * 0.25})`;               // 青苔
      c.beginPath(); c.ellipse(R() * w, R() * h, 3 + R() * 22, 2 + R() * 12, R() * 3, 0, 7); c.fill();
    }
    c.strokeStyle = 'rgba(52,48,42,0.5)'; c.lineWidth = 1.5;
    for (let i = 0; i < 18; i++) {
      let x = R() * w, y = R() * h; c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 50; y += (R() - 0.5) * 30; c.lineTo(x, y); }
      c.stroke();
    }
    noise(c, w, h, 24, R);
  });

  T.plank = canvasTex('mp-plank', 256, 256, (c, w, h) => {
    const R = rng(7);
    c.fillStyle = '#8a6544'; c.fillRect(0, 0, w, h);
    for (let j = 0; j < 4; j++) {
      const y = j * 64;
      c.fillStyle = `rgb(${130 + R() * 30 | 0},${96 + R() * 24 | 0},${62 + R() * 20 | 0})`;
      c.fillRect(0, y + 2, w, 60);
      c.strokeStyle = 'rgba(40,24,12,0.55)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
      for (let i = 0; i < 26; i++) {
        c.strokeStyle = `rgba(${60 + R() * 40 | 0},${40 + R() * 25 | 0},20,0.28)`;
        c.lineWidth = 0.6 + R();
        const yy = y + 6 + R() * 48;
        c.beginPath(); c.moveTo(R() * w, yy);
        c.bezierCurveTo(w * 0.3, yy + R() * 4 - 2, w * 0.7, yy + R() * 4 - 2, w, yy); c.stroke();
      }
    }
    noise(c, w, h, 14, R);
  });

  T.bark = canvasTex('mp-bark', 128, 256, (c, w, h) => {
    const R = rng(31);
    c.fillStyle = '#5a4632'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      c.strokeStyle = `rgba(${30 + R() * 40 | 0},${20 + R() * 25 | 0},12,0.45)`;
      c.lineWidth = 1 + R() * 3;
      const x = R() * w;
      c.beginPath(); c.moveTo(x, 0);
      c.bezierCurveTo(x + (R() - 0.5) * 18, h * 0.35, x + (R() - 0.5) * 18, h * 0.7, x, h);
      c.stroke();
    }
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(150,130,100,${R() * 0.12})`; c.fillRect(R() * w, R() * h, 2 + R() * 8, 4 + R() * 20); }
    noise(c, w, h, 16, R);
  }, { repeat: [1, 2] });

  T.water = canvasTex('mp-water', 256, 128, (c, w, h) => {
    const R = rng(19);
    c.fillStyle = '#3d5f58'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      c.strokeStyle = `rgba(214,236,224,${0.08 + R() * 0.22})`; c.lineWidth = 1 + R();
      const x = R() * w, y = R() * h, l = 8 + R() * 36;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y + R() * 4 - 2, x + l, y); c.stroke();
    }
  }, { repeat: [26, 1] });

  // 秋日天空：顶上偏冷，靠近山脊一层金橙
  T.sky = canvasTex('mp-sky', 4, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#5f7ea6');
    g.addColorStop(0.3, '#93a7b4');
    g.addColorStop(0.46, '#d6c4a0');
    g.addColorStop(0.58, '#f2d49e');
    g.addColorStop(0.7, '#f6cf94');
    g.addColorStop(0.84, '#dda568');
    g.addColorStop(1, '#b97c4c');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    const R = rng(5);
    for (let i = 0; i < 26; i++) {                        // 几缕薄云
      const y = h * (0.18 + R() * 0.5), rad = 8 + R() * 26;
      const gr = c.createRadialGradient(w / 2, y, 0, w / 2, y, rad);
      gr.addColorStop(0, `rgba(255,236,208,${0.05 + R() * 0.08})`);
      gr.addColorStop(1, 'rgba(255,236,208,0)');
      c.fillStyle = gr; c.fillRect(0, y - rad, w, rad * 2);
    }
  });

  // 枫叶剪影：五裂 + 叶柄，实例染色
  T.leaf = canvasTex('mp-leaf', 64, 64, (c) => {
    c.clearRect(0, 0, 64, 64);
    c.fillStyle = '#ffffff';
    c.translate(32, 30);
    for (let i = 0; i < 5; i++) {
      c.save(); c.rotate((i - 2) * 0.66);
      c.beginPath(); c.ellipse(0, -12, 5, 12, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    c.fillRect(-1.4, 2, 2.8, 20);
  });

  T.glow = canvasTex('mp-glow', 128, 128, (c, w, h) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.3, 'rgba(255,225,180,0.4)');
    g.addColorStop(1, 'rgba(255,200,140,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });

  T.sign = canvasTex('mp-sign', 256, 128, (c, w, h) => {
    c.fillStyle = '#4a3320'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#2a1a0c'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#e8d3a0'; c.font = 'bold 68px serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('枫 谷', w / 2, h / 2 + 4);
  });
  return T;
}

export function build(scene, renderer) {
  const mb = new MapBuilder(scene, INFO.id, INFO.name);
  const R = rng(404);
  const T = makeTextures();

  mb.groundFn = groundFn;
  mb.bounds = { minX: -24.5, maxX: 29.5, minZ: -24.5, maxZ: 24.5 };
  mb.killY = -2.2;   // 溪谷深十一米半，崖沿以外落下去就没了

  // ---------- 天空 / 雾 / 光 ----------
  scene.background = T.sky;
  scene.fog = new THREE.Fog(0xe3bd88, 48, 300);
  standardLights(mb, { sky: 0xffd9a8, ground: 0x5a4230, hemi: 0.85, sun: 0xffbd7a, sunI: 2.5, sunPos: [-34, 36, 26], size: 44 });

  // ---------- 材质 ----------
  const matGround = new THREE.MeshStandardMaterial({ map: T.ground, vertexColors: true, roughness: 0.95 });
  const matRock = new THREE.MeshStandardMaterial({ map: T.stone, roughness: 0.95 });
  const matWood = new THREE.MeshStandardMaterial({ map: T.plank, roughness: 0.8 });
  const matWoodDark = new THREE.MeshStandardMaterial({ map: T.plank, color: 0x7a5a40, roughness: 0.85 });
  const matBark = new THREE.MeshStandardMaterial({ map: T.bark, roughness: 1 });
  const matCrown = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
  const matGlow = new THREE.MeshStandardMaterial({ color: 0xffd8a8, emissive: 0xff9a4a, emissiveIntensity: 1.5 });

  // ---------- 地面 ----------
  const gGeo = new THREE.PlaneGeometry(180, 180, 128, 128);
  gGeo.rotateX(-Math.PI / 2);
  const gp = gGeo.attributes.position, gc = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i), y = groundFn(x, z);
    gp.setY(i, y);
    // 溪边压暗、崖面偏灰、山体偏深
    const d = Math.abs(z - zc(x));
    const wet = 1 - smooth(1.4, 4.2, d);
    const cliff = Math.min(1, Math.max(0, (x - CLIFF) / (CLIFF2 - CLIFF)));
    const hill = smooth(21.5, 27, Math.max(-x, -z, z));
    const n = 0.94 + R() * 0.12;
    gc[i * 3] = (1 - wet * 0.3 - cliff * 0.2 + hill * 0.04) * n;
    gc[i * 3 + 1] = (1 - wet * 0.26 - cliff * 0.26 - hill * 0.02) * n;
    gc[i * 3 + 2] = (1 - wet * 0.34 - cliff * 0.24 - hill * 0.1) * n;
  }
  gGeo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
  gGeo.computeVertexNormals();
  const ground = new THREE.Mesh(gGeo, matGround);
  ground.receiveShadow = true; mb.add(ground);
  // 谷底之外的远景地面：溪谷一路延伸到 90 米外，这块垫在更远处，免得看见世界的边
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshStandardMaterial({ color: 0x3f4030, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -12.4; mb.add(outer);

  // ---------- 溪水 ----------
  const wTex = T.water;
  const wGeo = new THREE.PlaneGeometry(80, 7.2, 80, 1);
  wGeo.rotateX(-Math.PI / 2);
  const wp = wGeo.attributes.position;
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i) - 16.5;                          // 西起 -56.5，东到崖口 23.5
    wp.setX(i, x); wp.setZ(i, wp.getZ(i) + zc(x));
  }
  wGeo.computeVertexNormals();
  const water = new THREE.Mesh(wGeo, new THREE.MeshStandardMaterial({
    map: wTex, color: 0x9fc0b0, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.72, depthWrite: false,
  }));
  water.position.y = -0.22; water.receiveShadow = true; mb.add(water);
  // 崖口的水帘：顺着崖面斜挂下去，从溪面一直铺到涧底
  const wfTex = wTex.clone(); wfTex.needsUpdate = true; wfTex.repeat.set(8, 2.4);
  const wfLen = Math.hypot(CLIFF2 - CLIFF, 11.5), wfMX = (CLIFF + CLIFF2) / 2;
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(6.6, wfLen), new THREE.MeshBasicMaterial({
    map: wfTex, color: 0xdfeee6, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide,
  }));
  // 局部 +X 顺着溪宽（世界 Z），+Y 沿崖面自下而上，法线朝外；矩阵直接拼，免得欧拉角凑不准
  const up = new THREE.Vector3(-(CLIFF2 - CLIFF), 11.5, 0).normalize();
  const nrm = new THREE.Vector3(0, 0, 1).cross(up).normalize();
  fall.matrixAutoUpdate = false;
  fall.matrix.makeBasis(new THREE.Vector3(0, 0, 1), up, nrm).setPosition(wfMX - 0.06, -5.75, zc(wfMX));
  mb.add(fall);

  // ---------- 木拱桥 ----------
  const bx = -12, bz = zc(bx), bHalf = 4.6, bPeak = 1.15, bw = 2.8;
  mb.ramp(bx - bw / 2, bx + bw / 2, bz - bHalf, bz, 'z', 0, bPeak);
  mb.ramp(bx - bw / 2, bx + bw / 2, bz, bz + bHalf, 'z', bPeak, 0);
  const slope = Math.atan2(bPeak, bHalf), segL = Math.hypot(bHalf, bPeak);
  for (const s of [-1, 1]) {
    const cz = bz + s * bHalf / 2;
    mb.static(new THREE.BoxGeometry(bw, 0.16, segL + 0.12), matWood, TM(bx, bPeak / 2 - 0.08, cz, s * slope));
    for (const sx of [-1, 1]) {
      mb.static(new THREE.BoxGeometry(0.2, 0.3, segL), matWoodDark, TM(bx + sx * (bw / 2 - 0.1), bPeak / 2 - 0.3, cz, s * slope));
      mb.static(new THREE.BoxGeometry(0.1, 0.1, segL), matWoodDark, TM(bx + sx * (bw / 2 - 0.05), bPeak / 2 + 0.82, cz, s * slope));
    }
  }
  for (let i = 0; i <= 8; i++) {
    const z = bz - bHalf + i * (2 * bHalf / 8), y = bPeak * (1 - Math.abs(z - bz) / bHalf);
    for (const sx of [-1, 1]) sBox(mb, matWoodDark, bx + sx * (bw / 2 - 0.05), y + 0.42, z, 0.12, 0.95, 0.12, { k: 1 });
  }
  // 栏杆碰撞：按每段较低的一端起算，人不会从栏杆中间穿出去
  for (let i = 0; i < 8; i++) {
    const za = bz - bHalf + i * (2 * bHalf / 8), zb = za + 2 * bHalf / 8;
    const ya = Math.min(bPeak * (1 - Math.abs(za - bz) / bHalf), bPeak * (1 - Math.abs(zb - bz) / bHalf));
    for (const sx of [-1, 1]) mb.box(bx + sx * (bw / 2 - 0.05), ya + 0.5, (za + zb) / 2, 0.14, 1.0 + bPeak / 8, zb - za);
  }
  mb.staticBox(matRock, bx, -0.12, bz - bHalf - 0.35, bw + 0.8, 0.3, 0.9);
  mb.staticBox(matRock, bx, -0.12, bz + bHalf + 0.35, bw + 0.8, 0.3, 0.9);

  // ---------- 石墩 ----------
  const px = 10, pz = zc(px), pierTop = 0.25;
  // 五块石条接成一道矮堤横过溪面，两头搭在岸上，走过去不用跳
  for (let i = 0; i < 5; i++) {
    sBox(mb, matRock, px + (R() - 0.5) * 0.12, (pierTop - 0.75) / 2, pz - 2.96 + i * 1.48, 1.6, pierTop + 0.75, 1.5, { k: 1 });
  }
  mb.platform(px - 0.8, px + 0.8, pz - 3.7, pz + 3.7, pierTop);

  // ---------- 观枫台 ----------
  const DY = 2.6, DX0 = 13, DX1 = 26.4, DZ0 = -18, DZ1 = -9;
  sBox(mb, matRock, 17.9, 1.16, -13.5, 9.8, 2.32, 9, { k: 0.55 });   // 石台基
  mb.box(17.9, 1.16, -13.5, 9.8, 2.32, 9);
  sBox(mb, matWood, (DX0 + DX1) / 2, DY - 0.14, -13.5, DX1 - DX0, 0.28, 9.2, { k: 0.7 }); // 木台面，东端挑在涧上
  mb.platform(DX0, DX1, DZ0, DZ1, DY);
  for (const tz of [-17.4, -10.4]) {                                // 挑空处的撑柱，扎到涧底
    const gy = groundFn(25.9, tz), top = DY - 0.16;
    mb.static(new THREE.CylinderGeometry(0.16, 0.22, top - gy, 6), matWoodDark, TM(25.9, (top + gy) / 2, tz));
  }
  // 栏杆：北、西、南三面；东面敞开
  const railX = (z, x0, x1) => {
    const n = Math.max(1, Math.round((x1 - x0) / 1.5));
    for (let i = 0; i <= n; i++) sBox(mb, matWoodDark, x0 + (x1 - x0) * i / n, DY + 0.5, z, 0.14, 1.0, 0.14, { k: 1 });
    sBox(mb, matWoodDark, (x0 + x1) / 2, DY + 0.95, z, x1 - x0, 0.12, 0.12, { k: 1 });
    sBox(mb, matWoodDark, (x0 + x1) / 2, DY + 0.56, z, x1 - x0, 0.09, 0.09, { k: 1 });
    mb.box((x0 + x1) / 2, DY + 0.55, z, x1 - x0, 1.0, 0.2);
  };
  const railZ = (x, z0, z1) => {
    const n = Math.max(1, Math.round((z1 - z0) / 1.5));
    for (let i = 0; i <= n; i++) sBox(mb, matWoodDark, x, DY + 0.5, z0 + (z1 - z0) * i / n, 0.14, 1.0, 0.14, { k: 1 });
    sBox(mb, matWoodDark, x, DY + 0.95, (z0 + z1) / 2, 0.12, 0.12, z1 - z0, { k: 1 });
    sBox(mb, matWoodDark, x, DY + 0.56, (z0 + z1) / 2, 0.09, 0.09, z1 - z0, { k: 1 });
    mb.box(x, DY + 0.55, (z0 + z1) / 2, 0.2, 1.0, z1 - z0);
  };
  railX(DZ0, DX0 + 0.06, DX1 - 0.3);
  railZ(DX0, DZ0 + 0.06, DZ1 - 0.06);
  railX(DZ1, DX0 + 0.06, 15.8);
  railX(DZ1, 20.2, DX1 - 0.3);
  sBox(mb, matWoodDark, DX1 - 0.15, DY + 0.06, -13.5, 0.16, 0.12, 8.8, { k: 1 }); // 东沿一道窄压边，提醒这是边

  // 上台的坡道：一块斜铺的木板，两侧加矮栏（只做视觉，翻下去也就两米多）
  mb.ramp(16, 20, DZ1, -4, 'z', DY, 0);
  const rl = Math.hypot(5, DY);
  // 坡道往 +z 走、y 往下掉，绕 x 轴得往正向转
  mb.static(new THREE.BoxGeometry(4.1, 0.16, rl + 0.15), matWood, TM(18, DY / 2 - 0.08, DZ1 + 2.5, Math.atan2(DY, 5)));
  for (const s of [-1, 1]) {
    mb.static(new THREE.BoxGeometry(0.14, 0.1, rl), matWoodDark, TM(18 + s * 2.0, DY / 2 + 0.82, DZ1 + 2.5, Math.atan2(DY, 5)));
    for (let i = 0; i <= 3; i++) {
      const t = i / 3, z = DZ1 + t * 5;
      sBox(mb, matWoodDark, 18 + s * 2.0, DY * (1 - t) + 0.42, z, 0.12, 0.85, 0.12, { k: 1 });
    }
  }

  // ---------- 石灯笼 ----------
  const lantern = (x, z, y = 0) => {
    sBox(mb, matRock, x, y + 0.2, z, 0.7, 0.4, 0.7, { k: 1 });
    mb.static(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 8), matRock, TM(x, y + 0.85, z));
    sBox(mb, matRock, x, y + 1.42, z, 0.55, 0.34, 0.55, { k: 1 });
    sBox(mb, matGlow, x, y + 1.42, z, 0.4, 0.3, 0.6, { k: 1 });
    mb.static(new THREE.ConeGeometry(0.55, 0.38, 4), matRock, TM(x, y + 1.82, z, 0, Math.PI / 4));
    mb.pillar(x, z, 0.36, 2.0, y);
  };
  lantern(bx - 2.4, bz - bHalf - 1.2);
  lantern(bx + 2.4, bz + bHalf + 1.2);
  lantern(px - 2.4, pz - 3.4);
  lantern(px + 2.4, pz + 3.4);
  lantern(15.4, -16.4, DY);

  // ---------- 桥头木牌 ----------
  const sgx = -14.6, sgz = bz - 5.4;
  for (const s of [-1, 1]) {
    mb.static(new THREE.CylinderGeometry(0.09, 0.11, 2.0, 6), matWoodDark, TM(sgx + s * 0.72, 1.0, sgz));
    mb.pillar(sgx + s * 0.72, sgz, 0.14, 2.0);
  }
  mb.static(new THREE.BoxGeometry(1.75, 0.88, 0.12), new THREE.MeshStandardMaterial({ map: T.sign, roughness: 0.8 }),
    TM(sgx, 1.45, sgz + 0.02));

  // ---------- 巨石 ----------
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position, rv = new THREE.Vector3();
  for (let i = 0; i < rp.count; i++) {                   // 顶点抖一抖，别是标准多面体
    rv.fromBufferAttribute(rp, i);
    rv.multiplyScalar(1 + 0.22 * Math.sin(rv.x * 3.1 + rv.y * 2.3) * Math.cos(rv.z * 2.7 + rv.x));
    rp.setXYZ(i, rv.x, rv.y, rv.z);
  }
  rockGeo.computeVertexNormals();
  // [x, z, 尺寸, 是否碰撞]
  const rocks = [
    [-16.5, -12.0, 1.45, 1], [5.5, -16.5, 1.15, 1], [-18.5, 14.0, 1.35, 1],
    [13.0, 12.5, 1.1, 1], [20.6, -1.5, 0.95, 1], [-4.0, 17.0, 0.9, 1],
    [-22.6, -6.0, 1.6, 1], [21.2, 16.0, 1.25, 1],
    [bx - 6.2, bz + 0.4, 0.7, 0], [px + 4.4, pz - 1.6, 0.6, 0],
  ];
  for (let i = 0; i < 44; i++) {                         // 外围散石
    const a = R() * 6.28, d = 24 + R() * 22;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (x > CLIFF) continue;
    rocks.push([x, z, 0.8 + R() * 1.7, 0]);
  }
  for (let i = 0; i < 24; i++) rocks.push([CLIFF + 0.2 + R() * 3.2, -25 + R() * 50, 1.0 + R() * 2.2, 0]); // 崖面上的石头
  const rockIM = new THREE.InstancedMesh(rockGeo, matRock, rocks.length);
  const rockCol = new THREE.Color();
  rocks.forEach(([x, z, s, c], i) => {
    const y = groundFn(x, z);
    rockIM.setMatrixAt(i, TM(x, y + s * 0.22, z, (R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3, s, s * 0.65, s * 0.9));
    rockIM.setColorAt(i, rockCol.setHSL(0.09 + R() * 0.04, 0.06 + R() * 0.06, 0.72 + R() * 0.14));
    if (c) mb.box(x, y + s * 0.38, z, s * 1.6, s * 0.85, s * 1.5);
  });
  rockIM.castShadow = rockIM.receiveShadow = true; rockIM.frustumCulled = false;
  mb.add(rockIM);

  // ---------- 枫树 ----------
  const trunks = [], crowns = [];
  const addMaple = (x, z, s, y = groundFn(x, z)) => {
    const H = 4.6 * s * (0.85 + R() * 0.3);
    trunks.push(TM(x, y, z, (R() - 0.5) * 0.06, R() * 6.28, (R() - 0.5) * 0.06, s * 0.9, H, s * 0.9));
    const n = 3 + (R() < 0.55 ? 1 : 0);
    for (let k = 0; k < n; k++) {                        // 树冠分三层，越往上越小
      const a = R() * 6.28, rr = k === 0 ? 0 : (0.5 + R() * 0.9) * s;
      const rs = (1.55 - k * 0.16 + R() * 0.5) * s;
      crowns.push(TM(x + Math.cos(a) * rr, y + H * (0.6 + k * 0.13 + R() * 0.05), z + Math.sin(a) * rr,
        R() * 3, R() * 3, R() * 3, rs, rs * 0.72, rs));
    }
  };
  // 场边一圈主枫，树干带碰撞
  const HERO = [
    [-23.5, -18, 1.25], [-21.0, -8.5, 1.0], [-23.0, 1.0, 1.15], [-21.5, 11.5, 0.95], [-23.8, 18.5, 1.3], [-19.0, 21.0, 0.9],
    [-13.5, 21.5, 1.2], [-6.0, 22.0, 1.0], [2.5, 21.0, 1.25], [10.0, 21.5, 0.95], [16.5, 20.5, 1.15], [21.5, 17.0, 1.0],
    [-15.5, -21.0, 1.1], [-7.0, -21.5, 1.25], [2.0, -21.0, 1.0], [10.0, -20.0, 1.15], [11.8, -18.6, 0.85],
    [-16.5, 8.5, 1.0], [-8.0, 9.5, 0.9],
  ];
  for (const [x, z, s] of HERO) {
    const y = groundFn(x, z);
    addMaple(x, z, s, y);
    mb.pillar(x, z, 0.3 * s, 3.0, y);
  }
  // 场外的枫林：谷坡、崖下都种满，看过去层层叠叠
  for (let i = 0, n = 0; i < 900 && n < 160; i++) {
    const x = -62 + R() * 124, z = -58 + R() * 116;
    if (x > -23.8 && x < 24 && z > -23.8 && z < 23.8) continue;   // 主战区里不种
    if (Math.abs(z - zc(x)) < 4.5) continue;                      // 溪里不长树
    if (x > CLIFF - 0.5 && x < CLIFF2 && z > -1 && z < 18) continue;  // 崖坡留给石头
    if (x > 11.5 && x < 27 && z > -19.5 && z < -7.5) continue;    // 观枫台与坡道
    addMaple(x, z, 0.85 + R() * 1.0);
    n++;
  }
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 1, 6).translate(0, 0.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1, 0);
  const trunkIM = new THREE.InstancedMesh(trunkGeo, matBark, trunks.length);
  const crownIM = new THREE.InstancedMesh(crownGeo, matCrown, crowns.length);
  trunks.forEach((m, i) => trunkIM.setMatrixAt(i, m));
  const tint = new THREE.Color();
  crowns.forEach((m, i) => {
    crownIM.setMatrixAt(i, m);
    crownIM.setColorAt(i, tint.setHex(AUT[(R() * AUT.length) | 0]).offsetHSL((R() - 0.5) * 0.02, (R() - 0.5) * 0.1, (R() - 0.5) * 0.12));
  });
  trunkIM.castShadow = crownIM.castShadow = true;
  trunkIM.receiveShadow = crownIM.receiveShadow = true;
  trunkIM.frustumCulled = crownIM.frustumCulled = false;
  mb.add(trunkIM); mb.add(crownIM);

  // ---------- 地上落叶 ----------
  const carpet = [];
  for (const [x, z, s] of HERO) {
    const y = groundFn(x, z);
    for (let i = 0; i < 20; i++) {
      const a = R() * 6.28, r = Math.sqrt(R()) * 4.2 * s;
      carpet.push(TM(x + Math.cos(a) * r, y + 0.03, z + Math.sin(a) * r, 0, R() * 6.28, 0, 0.7 + R() * 0.7, 1, 0.7 + R() * 0.7));
    }
  }
  const carpetGeo = new THREE.CircleGeometry(0.12, 4).rotateX(-Math.PI / 2);
  const carpetIM = new THREE.InstancedMesh(carpetGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), carpet.length);
  carpet.forEach((m, i) => {
    carpetIM.setMatrixAt(i, m);
    carpetIM.setColorAt(i, tint.setHex(AUT[(R() * AUT.length) | 0]).offsetHSL(0, 0, (R() - 0.3) * 0.1));
  });
  carpetIM.receiveShadow = true; carpetIM.frustumCulled = false;
  mb.add(carpetIM);

  // ---------- 飘落的枫叶 ----------
  const NL = 150;
  const fallIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.17, 0.12),
    new THREE.MeshStandardMaterial({ map: T.leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 }), NL);
  fallIM.frustumCulled = false;
  const fl = [];
  const resetLeaf = (s, top) => {
    s.x = (R() * 2 - 1) * 24; s.z = (R() * 2 - 1) * 24;
    s.y = top ? 8 + R() * 5 : R() * 13;
    s.ph = R() * 6.28; s.sp = 0.5 + R() * 0.6; s.sc = 0.7 + R() * 0.7;
  };
  for (let i = 0; i < NL; i++) { const s = {}; resetLeaf(s, false); fl.push(s); }
  for (let i = 0; i < NL; i++) fallIM.setColorAt(i, tint.setHex(AUT[(R() * AUT.length) | 0]));
  mb.add(fallIM);

  // ---------- 远山 / 落日 ----------
  const mR = rng(91);
  const mtnGeo = new THREE.ConeGeometry(1, 1, 7, 1).translate(0, 0.5, 0);
  for (const [dist, col, hMax] of [[105, 0x7d6a52, 26], [140, 0x96836b, 38], [185, 0xb0a08a, 52]]) {
    const mtl = new THREE.MeshStandardMaterial({ color: col, roughness: 1, flatShading: true });
    const ms = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + mR() * 0.4, hh = hMax * (0.6 + mR() * 0.6);
      ms.push(TM(Math.cos(a) * dist, -8, Math.sin(a) * dist, 0, mR() * 3, 0, hh * 1.5, hh, hh * 1.2));
    }
    const im = new THREE.InstancedMesh(mtnGeo, mtl, ms.length);
    ms.forEach((m, i) => im.setMatrixAt(i, m));
    im.frustumCulled = false; mb.add(im);
  }
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: T.glow, color: 0xffd9a8, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  }));
  sunGlow.position.set(-200, 66, 158); sunGlow.scale.set(140, 140, 1); mb.add(sunGlow);

  // ---------- 出生点 / 武器点 ----------
  const SP = [[-17, -16], [1, -17], [-20, 13], [18, 2], [-7, 18], [8, 17], [0, -3], [16.5, -13.5], [-22, -4], [11, 12]];
  for (const [x, z] of SP) mb.spawnPoints.push(new THREE.Vector3(x, mb.groundAt(x, z, 10), z));
  const WP = [[0, -11], [bx, bz - 5.6], [px, pz + 3.2], [17.5, -12.5], [-16, 11], [4, 13]];
  for (const [x, z] of WP) mb.weaponSpawns.push(new THREE.Vector3(x, mb.groundAt(x, z, 10), z));

  // 回血包：三红一青。枫谷断崖上放一个，毒包放在北侧林子
  mb.health(23, -15); mb.health(23, 17); mb.health(-10, 5); mb.health(-11, -7, true);

  // ---------- 动画 ----------
  const dummy = new THREE.Object3D();
  mb.updaters.push((dt, t) => {
    wTex.offset.x -= dt * 0.03;
    wfTex.offset.y += dt * 0.45;
    matGlow.emissiveIntensity = 1.4 + Math.sin(t * 5.3) * 0.12 + Math.sin(t * 11.7) * 0.06;
    for (let i = 0; i < NL; i++) {
      const s = fl[i];
      s.y -= dt * s.sp;
      s.x += (Math.sin(t * 0.8 + s.ph) * 0.7 + 0.28) * dt;
      s.z += Math.cos(t * 0.6 + s.ph) * 0.45 * dt;
      if (s.y < Math.max(groundFn(s.x, s.z), -0.18) + 0.03) resetLeaf(s, true);
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(t * 1.7 + s.ph, t * 1.1 + s.ph * 2, Math.sin(t * 2.2 + s.ph) * 0.9);
      dummy.scale.setScalar(s.sc);
      dummy.updateMatrix();
      fallIM.setMatrixAt(i, dummy.matrix);
    }
    fallIM.instanceMatrix.needsUpdate = true;
  });

  return mb.finish();
}
