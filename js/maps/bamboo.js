// 竹海：雾气缭绕的竹林空地，溪流横穿，木拱桥与踏石，高台茅亭。
import * as THREE from 'three';
import { MapBuilder, canvasTex, rng, noise, standardLights } from './common.js';

export const INFO = { id: 'bamboo', name: '竹海', desc: '雾气缭绕的竹林、溪流与木桥' };

// ---------- 地形 ----------
const zc = x => 4 + 2 * Math.sin(x * 0.1) + 0.6 * Math.sin(x * 0.27 + 1); // 溪流中心线
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function groundFn(x, z) {
  const d = Math.abs(z - zc(x));
  let y = -0.45 * (1 - smooth(1.8, 3.2, d));
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m > 33) y += ((m - 33) * 0.12 + Math.sin(x * 0.21) * Math.cos(z * 0.17) * 0.6 * smooth(33, 45, m)) * smooth(3, 6, d);
  return y;
}

// ---------- 纹理 ----------
const groundTex = () => canvasTex('bb-ground', 512, 512, (c, w, h) => {
  const R = rng(11);
  c.fillStyle = '#56703f'; c.fillRect(0, 0, w, h);
  const cols = ['#4a6435', '#6a8248', '#3f5a30', '#7c8a4a', '#8a7a45', '#a08f55', '#5f7a3c'];
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = cols[(R() * cols.length) | 0];
    c.globalAlpha = 0.25 + R() * 0.5;
    c.beginPath();
    c.ellipse(R() * w, R() * h, 1 + R() * 5, 0.6 + R() * 1.5, R() * Math.PI, 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1; noise(c, w, h, 22, R);
}, { repeat: [40, 40] });

const woodTex = (rep = [1, 2]) => canvasTex('bb-wood', 256, 256, (c, w, h) => {
  const R = rng(3);
  c.fillStyle = '#6e4a2c'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    c.strokeStyle = `rgba(${40 + R() * 50 | 0},${25 + R() * 25 | 0},12,0.35)`;
    c.lineWidth = 0.5 + R() * 1.5;
    const y = R() * h; c.beginPath(); c.moveTo(0, y);
    c.bezierCurveTo(w * 0.3, y + R() * 6 - 3, w * 0.7, y + R() * 6 - 3, w, y + R() * 4 - 2); c.stroke();
  }
  for (let i = 0; i < 8; i++) { c.fillStyle = 'rgba(20,10,4,0.55)'; c.fillRect(0, i * 32, w, 2); }
  noise(c, w, h, 18, R);
}, { repeat: rep });

const stoneTex = () => canvasTex('bb-stone', 256, 256, (c, w, h) => {
  const R = rng(5);
  c.fillStyle = '#6f736a'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 500; i++) {
    c.fillStyle = R() < 0.55 ? `rgba(70,110,50,${0.2 + R() * 0.4})` : `rgba(${80 + R() * 60 | 0},${85 + R() * 55 | 0},80,0.35)`;
    c.beginPath(); c.arc(R() * w, R() * h, 2 + R() * 12, 0, Math.PI * 2); c.fill();
  }
  noise(c, w, h, 30, R);
}, { repeat: [1, 1] });

const stalkTex = () => canvasTex('bb-stalk', 64, 256, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#4f7a2e'); g.addColorStop(0.45, '#8db552'); g.addColorStop(1, '#3e6526');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  const R = rng(9);
  for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(230,240,190,${R() * 0.15})`; c.fillRect(R() * w, R() * h, 1, 10 + R() * 30); }
  for (let k = 0; k < 4; k++) {
    const y = k * 64 + 60;
    c.fillStyle = 'rgba(40,60,20,0.8)'; c.fillRect(0, y, w, 2);
    c.fillStyle = 'rgba(210,225,160,0.6)'; c.fillRect(0, y + 2, w, 2);
  }
}, { repeat: [1, 3] });

const leafTex = () => canvasTex('bb-leaf', 128, 128, (c, w, h) => {
  const R = rng(21);
  c.fillStyle = '#2f5a22'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    c.save(); c.translate(R() * w, R() * h); c.rotate(R() * Math.PI);
    c.fillStyle = `rgb(${50 + R() * 60 | 0},${100 + R() * 70 | 0},${30 + R() * 30 | 0})`;
    c.beginPath(); c.ellipse(0, 0, 10 + R() * 8, 2 + R() * 1.5, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }
}, { repeat: [1, 1] });

const thatchTex = () => canvasTex('bb-thatch', 256, 256, (c, w, h) => {
  const R = rng(13);
  c.fillStyle = '#9a7f45'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    c.strokeStyle = `rgba(${120 + R() * 80 | 0},${95 + R() * 60 | 0},${40 + R() * 30 | 0},0.6)`;
    const x = R() * w, y = R() * h; c.beginPath(); c.moveTo(x, y); c.lineTo(x + R() * 4 - 2, y + 18 + R() * 20); c.stroke();
  }
  for (let k = 0; k < 6; k++) { c.fillStyle = 'rgba(50,35,15,0.35)'; c.fillRect(0, k * 43, w, 3); }
  noise(c, w, h, 16, R);
}, { repeat: [3, 2] });

const waterTex = () => canvasTex('bb-water', 256, 128, (c, w, h) => {
  const R = rng(17);
  c.fillStyle = '#3f6f6a'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 140; i++) {
    c.strokeStyle = `rgba(200,235,225,${0.08 + R() * 0.2})`; c.lineWidth = 1 + R();
    const x = R() * w, y = R() * h, l = 10 + R() * 40;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y + R() * 4 - 2, x + l, y); c.stroke();
  }
}, { repeat: [24, 1] });

const skyTex = () => canvasTex('bb-sky', 4, 256, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#8fb4bd'); g.addColorStop(0.42, '#d7dcc4'); g.addColorStop(0.52, '#f0dcb4'); g.addColorStop(0.62, '#c9dac6'); g.addColorStop(1, '#bcd2bd');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
}, { repeat: [1, 1] });

const mistTex = () => canvasTex('bb-mist', 128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(235,245,235,0.9)'); g.addColorStop(1, 'rgba(235,245,235,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
}, { repeat: [1, 1] });

// 竹子摆动：在实例矩阵之后按世界高度偏移顶点
const SWAY = `
vec4 mvPosition = vec4( transformed, 1.0 );
float swPh = 0.0;
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  swPh = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.17;
#endif
float swH = max(mvPosition.y, 0.0);
float swA = swH * swH * 0.0028;
mvPosition.x += sin(uTime * 0.8 + swPh) * swA + sin(uTime * 2.3 + swPh * 3.0) * swA * 0.2;
mvPosition.z += cos(uTime * 0.6 + swPh * 1.3) * swA * 0.6;
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;
function addSway(mat, uTime) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <project_vertex>', SWAY);
  };
  mat.customProgramCacheKey = () => 'bamboo-sway';
}

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

export function build(scene, renderer) {
  const mb = new MapBuilder(scene, INFO.id, INFO.name);
  mb.groundFn = groundFn;
  mb.bounds = { minX: -29.5, maxX: 29.5, minZ: -29.5, maxZ: 29.5 };
  mb.killY = -1000;
  const R = rng(2024);
  const uTime = { value: 0 };

  scene.background = skyTex();
  scene.fog = new THREE.FogExp2(0xbcd2bd, 0.02);
  standardLights(mb, { sky: 0xd8ecdc, ground: 0x3d5a35, hemi: 0.9, sun: 0xffd6a0, sunI: 2.1, sunPos: [-34, 32, 26], size: 42 });

  // ---------- 材质 ----------
  const matGround = new THREE.MeshStandardMaterial({ map: groundTex(), roughness: 0.95, vertexColors: true });
  const matWood = new THREE.MeshStandardMaterial({ map: woodTex([1, 2]), roughness: 0.8 });
  const matWoodDark = new THREE.MeshStandardMaterial({ map: woodTex([1, 1]), color: 0x8a6a52, roughness: 0.85 });
  const matStone = new THREE.MeshStandardMaterial({ map: stoneTex(), roughness: 0.92 });
  const matThatch = new THREE.MeshStandardMaterial({ map: thatchTex(), roughness: 1, side: THREE.DoubleSide });
  const matGlow = new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xffb050, emissiveIntensity: 1.6 });
  const matStalk = new THREE.MeshStandardMaterial({ map: stalkTex(), roughness: 0.6 });
  const matLeaf = new THREE.MeshStandardMaterial({ map: leafTex(), color: 0xb8d8a0, roughness: 0.8, flatShading: true });
  addSway(matStalk, uTime); addSway(matLeaf, uTime);

  // ---------- 地面 ----------
  const gGeo = new THREE.PlaneGeometry(170, 170, 170, 170);
  gGeo.rotateX(-Math.PI / 2);
  const gp = gGeo.attributes.position, gc = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i), y = groundFn(x, z);
    gp.setY(i, y);
    const wet = smooth(0, -0.4, y);
    gc[i * 3] = 1 - wet * 0.45; gc[i * 3 + 1] = 1 - wet * 0.3; gc[i * 3 + 2] = 1 - wet * 0.35;
  }
  gGeo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
  gGeo.computeVertexNormals();
  const ground = new THREE.Mesh(gGeo, matGround);
  ground.receiveShadow = true; mb.add(ground);

  // ---------- 溪水 ----------
  const wTex = waterTex();
  const wGeo = new THREE.PlaneGeometry(170, 7.2, 170, 1);
  wGeo.rotateX(-Math.PI / 2);
  const wp = wGeo.attributes.position;
  for (let i = 0; i < wp.count; i++) wp.setZ(i, wp.getZ(i) + zc(wp.getX(i)));
  wGeo.computeVertexNormals();
  const water = new THREE.Mesh(wGeo, new THREE.MeshStandardMaterial({ map: wTex, color: 0x9fd0c4, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.72, depthWrite: false }));
  water.position.y = -0.12; water.receiveShadow = true; mb.add(water);
  mb.updaters.push(dt => { wTex.offset.x -= dt * 0.035; });

  // ---------- 木拱桥 ----------
  const bx = -8, bz = zc(bx), half = 4.6, peak = 1.3, bw = 2.6;
  mb.ramp(bx - bw / 2, bx + bw / 2, bz - half, bz, 'z', 0, peak);
  mb.ramp(bx - bw / 2, bx + bw / 2, bz, bz + half, 'z', peak, 0);
  const slope = Math.atan2(peak, half), segL = Math.hypot(half, peak);
  for (const s of [-1, 1]) {
    const cz = bz + s * half / 2, ang = s * slope;
    mb.static(new THREE.BoxGeometry(bw, 0.14, segL + 0.1), matWood, mat4(bx, peak / 2 - 0.07, cz, ang));
    for (const sx of [-1, 1]) {
      mb.static(new THREE.BoxGeometry(0.22, 0.32, segL), matWoodDark, mat4(bx + sx * (bw / 2 - 0.1), peak / 2 - 0.3, cz, ang));
      mb.static(new THREE.BoxGeometry(0.09, 0.09, segL), matWoodDark, mat4(bx + sx * (bw / 2 - 0.05), peak / 2 + 0.85, cz, ang));
    }
  }
  for (let i = 0; i <= 8; i++) {
    const z = bz - half + i * (2 * half / 8), y = peak * (1 - Math.abs(z - bz) / half);
    for (const sx of [-1, 1]) mb.staticBox(matWoodDark, bx + sx * (bw / 2 - 0.05), y + 0.45, z, 0.12, 0.95, 0.12);
  }
  // 栏杆碰撞：每一段按这段较低一端的桥面高度起算，人不会从栏杆中间穿出去
  for (let i = 0; i < 8; i++) {
    const za = bz - half + i * (2 * half / 8), zb = za + 2 * half / 8;
    const ya = Math.min(peak * (1 - Math.abs(za - bz) / half), peak * (1 - Math.abs(zb - bz) / half));
    for (const sx of [-1, 1]) mb.box(bx + sx * (bw / 2 - 0.05), ya + 0.5, (za + zb) / 2, 0.14, 1.0 + peak / 8, zb - za);
  }
  mb.staticBox(matStone, bx, -0.1, bz - half - 0.3, bw + 0.6, 0.3, 0.8);
  mb.staticBox(matStone, bx, -0.1, bz + half + 0.3, bw + 0.6, 0.3, 0.8);

  // 石灯笼（桥两端）
  const lantern = (x, z) => {
    mb.staticBox(matStone, x, 0.2, z, 0.7, 0.4, 0.7);
    mb.static(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 8), matStone, mat4(x, 0.85, z));
    mb.staticBox(matStone, x, 1.45, z, 0.55, 0.4, 0.55);
    mb.staticBox(matGlow, x, 1.45, z, 0.36, 0.26, 0.58);
    mb.static(new THREE.ConeGeometry(0.55, 0.4, 4), matStone, mat4(x, 1.85, z, 0, Math.PI / 4));
    mb.pillar(x, z, 0.38, 2.1);
  };
  lantern(bx - 2.4, bz - half - 1.2);
  lantern(bx + 2.4, bz + half + 1.2);

  // ---------- 踏石 ----------
  const sxs = 10, szc = zc(sxs);
  for (let i = -2; i <= 2; i++) {
    const x = sxs + (R() - 0.5) * 0.5, z = szc + i * 1.3, r = 0.5 + R() * 0.1;
    mb.static(new THREE.CylinderGeometry(r * 0.9, r, 0.6, 9), matStone, mat4(x, -0.22, z, 0, R() * 3));
    mb.platform(x - r * 0.8, x + r * 0.8, z - r * 0.8, z + r * 0.8, 0.08);
  }

  // ---------- 高台茅亭 ----------
  const px = 12, pz = -17, dh = 1.2;
  mb.staticBox(matStone, px, 0.4, pz, 9.6, 0.8, 9.6);
  mb.staticBox(matWood, px, dh - 0.2, pz, 10, 0.4, 10);
  mb.platform(px - 5, px + 5, pz - 5, pz + 5, dh);
  mb.box(px, 0.5, pz, 10, 1.0, 10); // 侧面挡住，台面上可站
  // 台阶（南侧）
  mb.ramp(px - 2, px + 2, pz + 5, pz + 8, 'z', dh, 0);
  for (let i = 0; i < 4; i++) {
    const h = dh * (4 - i) / 4;
    mb.staticBox(matWood, px, h / 2, pz + 5 + (i + 0.5) * 0.75, 4, h, 0.75);
  }
  const ph = 3.0;
  for (const [ox, oz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    mb.static(new THREE.CylinderGeometry(0.16, 0.2, ph, 10), matWoodDark, mat4(px + ox, dh + ph / 2, pz + oz));
    mb.pillar(px + ox, pz + oz, 0.22, ph, dh);
  }
  for (const s of [-4, 4]) {
    mb.staticBox(matWoodDark, px, dh + ph - 0.1, pz + s, 8.6, 0.22, 0.22);
    mb.staticBox(matWoodDark, px + s, dh + ph - 0.1, pz, 0.22, 0.22, 8.6);
  }
  mb.static(new THREE.ConeGeometry(7.4, 2.8, 4, 1, true), matThatch, mat4(px, dh + ph + 1.3, pz, 0, Math.PI / 4));
  mb.static(new THREE.ConeGeometry(0.5, 0.7, 4), matWoodDark, mat4(px, dh + ph + 2.75, pz, 0, Math.PI / 4));
  // 亭中石桌
  mb.static(new THREE.CylinderGeometry(0.7, 0.5, 0.75, 10), matStone, mat4(px, dh + 0.37, pz - 2));
  mb.pillar(px, pz - 2, 0.7, 0.8, dh);
  // 吊灯，轻轻摆动
  const lamp = new THREE.Group();
  lamp.position.set(px, dh + ph - 0.1, pz);
  const lampMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.45, 10), matGlow);
  lampMesh.position.y = -0.9;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 4), matWoodDark);
  cord.position.y = -0.35;
  const plight = new THREE.PointLight(0xffb060, 3, 9, 2);
  plight.position.y = -0.9;
  lamp.add(lampMesh, cord, plight); mb.add(lamp);
  mb.updaters.push((dt, t) => { lamp.rotation.z = Math.sin(t * 1.3) * 0.07; lamp.rotation.x = Math.sin(t * 0.9 + 1) * 0.05; });

  // ---------- 竹子 ----------
  const stalks = [];
  const clumps = [[-12, -6], [24, -12], [-22, 12], [10, 24]];
  for (const [cx, cz] of clumps) {
    for (let i = 0; i < 16; i++) {
      const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 1.1;
      stalks.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r, 9 + R() * 5, 0.06 + R() * 0.04]);
    }
    mb.pillar(cx, cz, 1.25, 14);
  }
  while (stalks.length < 2800) {
    const x = (R() * 2 - 1) * 64, z = (R() * 2 - 1) * 64, m = Math.max(Math.abs(x), Math.abs(z));
    if (m < 31.5) continue;
    if (R() > 1.15 - (m - 31.5) / 40) continue;
    if (Math.abs(z - zc(x)) < 3.4) continue;
    stalks.push([x, z, 8 + R() * 7, 0.05 + R() * 0.06]);
  }
  const stalkGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  const stalkIM = new THREE.InstancedMesh(stalkGeo, matStalk, stalks.length);
  const leafGeo = new THREE.IcosahedronGeometry(1, 0);
  const LPS = 2;
  const leafIM = new THREE.InstancedMesh(leafGeo, matLeaf, stalks.length * LPS);
  const tint = new THREE.Color();
  stalks.forEach(([x, z, h, r], i) => {
    const g = groundFn(x, z);
    E.set((R() - 0.5) * 0.08, 0, (R() - 0.5) * 0.08); Q.setFromEuler(E);
    M4.compose(V.set(x, g + h / 2, z), Q, S.set(r, h, r));
    stalkIM.setMatrixAt(i, M4);
    for (let k = 0; k < LPS; k++) {
      const y = g + h * (0.72 + k * 0.2 + R() * 0.08), s = 1.1 + R() * 1.1;
      E.set((R() - 0.5) * 0.4, R() * 6.28, (R() - 0.5) * 0.4); Q.setFromEuler(E);
      M4.compose(V.set(x + (R() - 0.5) * 0.5, y, z + (R() - 0.5) * 0.5), Q, S.set(s, s * 0.45, s));
      leafIM.setMatrixAt(i * LPS + k, M4);
      leafIM.setColorAt(i * LPS + k, tint.setHSL(0.24 + R() * 0.07, 0.45, 0.38 + R() * 0.2));
    }
  });
  stalkIM.castShadow = leafIM.castShadow = true;
  stalkIM.receiveShadow = leafIM.receiveShadow = true;
  stalkIM.frustumCulled = leafIM.frustumCulled = false;
  mb.add(stalkIM); mb.add(leafIM);
  // 竹海外圈碰撞（四块大盒）
  mb.box(42, 7, 0, 22, 14, 110);
  mb.box(-42, 7, 0, 22, 14, 110);
  mb.box(0, 7, 42, 62, 14, 22);
  mb.box(0, 7, -42, 62, 14, 22);

  // ---------- 青苔石 ----------
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    V.fromBufferAttribute(rp, i);
    V.multiplyScalar(1 + 0.2 * Math.sin(V.x * 3.1 + V.y * 2.3) * Math.cos(V.z * 2.7 + V.x));
    rp.setXYZ(i, V.x, V.y, V.z);
  }
  rockGeo.computeVertexNormals();
  const rocks = [[-14, -15, 1.4], [4, -15, 1.0], [-25, -1, 1.6], [27, -18, 1.3], [-10, 15, 1.2], [14, 14, 1.5],
    [27, 8, 1.0], [-26, 25, 1.4], [-4, 25, 0.9], [4, zc(4) + 1.6, 0.7], [-20, zc(-20) - 2.2, 0.6]];
  for (let i = 0; i < 50; i++) {
    const x = (R() * 2 - 1) * 55, z = (R() * 2 - 1) * 55;
    if (Math.max(Math.abs(x), Math.abs(z)) > 32) rocks.push([x, z, 0.8 + R() * 2]);
  }
  const rockIM = new THREE.InstancedMesh(rockGeo, matStone, rocks.length);
  rocks.forEach(([x, z, s], i) => {
    E.set(0, R() * 6.28, 0); Q.setFromEuler(E);
    M4.compose(V.set(x, groundFn(x, z) + s * 0.25, z), Q, S.set(s, s * 0.65, s * 0.9));
    rockIM.setMatrixAt(i, M4);
    if (Math.max(Math.abs(x), Math.abs(z)) < 31) mb.box(x, s * 0.4, z, s * 1.7, s * 0.9, s * 1.5);
  });
  rockIM.castShadow = rockIM.receiveShadow = true;
  mb.add(rockIM);

  // ---------- 远山 ----------
  const mR = rng(77);
  const layers = [[110, 0x7f9c88, 30], [140, 0x98b2a2, 42], [175, 0xb0c6b6, 55]];
  for (const [dist, col, hMax] of layers) {
    const m = new THREE.MeshBasicMaterial({ color: col, fog: false });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + mR() * 0.4, h = hMax * (0.6 + mR() * 0.5);
      mb.static(new THREE.ConeGeometry(h * 1.4, h, 7), m, mat4(Math.cos(a) * dist, h / 2 - 2, Math.sin(a) * dist, 0, mR() * 3));
    }
  }
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex(), color: 0xffe2b0, fog: false, depthWrite: false, transparent: true }));
  sunGlow.position.set(-150, 30, 115); sunGlow.scale.set(60, 60, 1); mb.add(sunGlow);

  // ---------- 低雾 ----------
  const mists = [];
  const mistMat = new THREE.SpriteMaterial({ map: mistTex(), color: 0xe6f0e2, transparent: true, opacity: 0.3, depthWrite: false });
  for (let i = 0; i < 14; i++) {
    const sp = new THREE.Sprite(mistMat);
    sp.position.set((R() * 2 - 1) * 40, 0.8 + R() * 1.5, (R() * 2 - 1) * 40);
    sp.scale.set(18 + R() * 10, 4 + R() * 2, 1);
    sp.userData.v = 0.3 + R() * 0.4;
    mists.push(sp); mb.add(sp);
  }

  // ---------- 飘落竹叶 ----------
  const NL = 160;
  const fallMat = new THREE.MeshStandardMaterial({ color: 0x9fb85a, side: THREE.DoubleSide, roughness: 0.8 });
  const fallIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.18, 0.05), fallMat, NL);
  fallIM.frustumCulled = false;
  const fl = [];
  const resetLeaf = (s, top) => {
    s.x = (Math.random() * 2 - 1) * 32; s.z = (Math.random() * 2 - 1) * 32;
    s.y = top ? 9 + Math.random() * 5 : Math.random() * 13;
    s.ph = Math.random() * 6.28; s.sp = 0.4 + Math.random() * 0.5;
  };
  for (let i = 0; i < NL; i++) { const s = {}; resetLeaf(s, false); fl.push(s); }
  const dummy = new THREE.Object3D();
  mb.add(fallIM);

  mb.updaters.push((dt, t) => {
    uTime.value = t;
    for (let i = 0; i < NL; i++) {
      const s = fl[i];
      s.y -= dt * s.sp;
      s.x += (Math.sin(t * 0.9 + s.ph) * 0.6 + 0.35) * dt;
      s.z += Math.cos(t * 0.7 + s.ph) * 0.4 * dt;
      if (s.y < Math.max(groundFn(s.x, s.z), -0.12) + 0.02) resetLeaf(s, true);
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(t * 2.1 * s.sp + s.ph, t * 0.8 + s.ph, Math.sin(t * 3 + s.ph) * 0.8);
      dummy.updateMatrix();
      fallIM.setMatrixAt(i, dummy.matrix);
    }
    fallIM.instanceMatrix.needsUpdate = true;
    for (const sp of mists) {
      sp.position.x += sp.userData.v * dt;
      if (sp.position.x > 45) sp.position.x = -45;
    }
  });

  // ---------- 出生点 / 武器点 ----------
  const SP = [[-22, -22], [-4, -24], [12, -17], [25, -25], [-24, -8], [2, -8], [20, -6], [-18, 20], [2, 16], [20, 21]];
  for (const [x, z] of SP) mb.spawnPoints.push(new THREE.Vector3(x, mb.groundAt(x, z, 10), z));

  // 回血包：三红一青。竹海层次多，毒包藏在竹林深处
  mb.health(6, -20); mb.health(-24, 5); mb.health(-12, -13); mb.health(-3, 4, true);
  const WP = [[bx, bz], [sxs, szc], [px, pz + 3], [-16, -10], [16, -2], [-14, 22], [24, 14], [0, -17]];
  for (const [x, z] of WP) mb.weaponSpawns.push(new THREE.Vector3(x, mb.groundAt(x, z, 10), z));

  return mb.finish();
}
