// 江南镇：夜色水乡。石板广场南侧是运河，石拱桥通往对岸街巷；北侧酒楼有外挂楼梯和可走的二层阳台。
import * as THREE from 'three';
import { MapBuilder, canvasTex, rng, noise, standardLights } from './common.js';

export const INFO = { id: 'town', name: '江南镇', desc: '夜色中的水乡小镇，灯笼、石桥与酒楼' };

const V2 = (x, y) => new THREE.Vector2(x, y);
function M(x, y, z, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
}
// 盒子几何，UV 按米缩放（k = 每米纹理重复次数）
function bgeo(sx, sy, sz, k = 0.5) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let i = 0; i < uv.count; i++) {
    const d = dims[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * d[0] * k, uv.getY(i) * d[1] * k);
  }
  return g;
}
// 沿 x 方向的三角屋顶棱柱，底面 y=0
function prism(len, dep, rise) {
  const s = new THREE.Shape([V2(-dep / 2, 0), V2(dep / 2, 0), V2(0, rise)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
  g.translate(0, 0, -len / 2); g.rotateY(Math.PI / 2);
  return g;
}

function makeTextures() {
  const R = rng(17);
  const T = {};
  T.plaster = canvasTex('tw_plaster', 256, 256, (c, w, h) => {
    c.fillStyle = '#d9d5c9'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = `rgba(80,85,80,${R() * 0.09})`;
      c.beginPath(); c.ellipse(R() * w, R() * h, 10 + R() * 40, 6 + R() * 30, 0, 0, 7); c.fill();
    }
    noise(c, w, h, 14, R);
  });
  T.tiles = canvasTex('tw_tiles', 128, 128, (c, w, h) => {
    c.fillStyle = '#17191d'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
      c.fillStyle = '#2d3037'; c.beginPath(); c.arc(x + 8, y + 16, 8, Math.PI, 0); c.fill();
      c.strokeStyle = '#0d0e11'; c.lineWidth = 2; c.stroke();
    }
    noise(c, w, h, 10, R);
  }, { repeat: [0.7, 0.7] });
  T.stone = canvasTex('tw_stone', 256, 256, (c, w, h) => {
    c.fillStyle = '#3b3e44'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      const off = ((y / 32) % 2) * 32;
      for (let x = -64; x < w; x += 64) {
        c.fillStyle = `hsl(215,7%,${34 + R() * 14}%)`; c.fillRect(x + off + 2, y + 2, 60, 28);
      }
    }
    noise(c, w, h, 20, R);
  });
  const pave = (c, w, h) => {
    c.fillStyle = '#25282e'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      c.fillStyle = `hsl(220,6%,${30 + R() * 12}%)`;
      c.fillRect(x * 64 + 2 + (y % 2) * 20, y * 64 + 2, 60, 60);
    }
    c.fillStyle = `hsl(220,6%,36%)`; c.fillRect(0, 0, 22, 64 * 4);
    noise(c, w, h, 22, R);
  };
  T.pave = canvasTex('tw_pave', 256, 256, pave, { repeat: [40, 25] });
  T.pave2 = canvasTex('tw_pave', 256, 256, pave, { repeat: [40, 13] });
  T.wood = canvasTex('tw_wood', 128, 128, (c, w, h) => {
    c.fillStyle = '#7a5434'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      c.strokeStyle = `rgba(30,15,5,${0.1 + R() * 0.25})`; c.beginPath();
      const y = R() * h; c.moveTo(0, y); c.bezierCurveTo(w * 0.3, y + R() * 6 - 3, w * 0.6, y + R() * 6 - 3, w, y); c.stroke();
    }
    noise(c, w, h, 12, R);
  });
  T.crate = canvasTex('tw_crate', 128, 128, (c, w, h) => {
    c.fillStyle = '#8a6438'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#4a321a'; c.lineWidth = 3;
    for (let y = 0; y < h; y += 21) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.lineWidth = 12; c.strokeRect(6, 6, w - 12, h - 12);
    c.lineWidth = 9; c.beginPath(); c.moveTo(10, 10); c.lineTo(w - 10, h - 10); c.stroke();
    noise(c, w, h, 18, R);
  });
  T.barrel = canvasTex('tw_barrel', 128, 128, (c, w, h) => {
    c.fillStyle = '#6b4526'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3a2412'; c.lineWidth = 2;
    for (let x = 0; x < w; x += 11) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    c.fillStyle = '#222'; c.fillRect(0, 18, w, 8); c.fillRect(0, h - 26, w, 8);
    noise(c, w, h, 16, R);
  });
  T.lattice = canvasTex('tw_lat', 128, 128, (c, w, h) => {
    c.fillStyle = '#ffd38a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3a2210'; c.lineWidth = 5;
    for (let i = 0; i <= w; i += 21) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.stroke();
      c.beginPath(); c.moveTo(0, i); c.lineTo(w, i); c.stroke();
    }
    c.lineWidth = 12; c.strokeRect(0, 0, w, h);
  });
  T.lantern = canvasTex('tw_lan', 64, 64, (c, w, h) => {
    c.fillStyle = '#ff5530'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(120,10,0,0.6)';
    for (let x = 0; x < w; x += 8) c.fillRect(x, 0, 2, h);
    c.fillStyle = '#ffd040'; c.fillRect(0, 28, w, 8);
  });
  const textTex = (key, w, h, bg, fg, txt, font, border) => canvasTex(key, w, h, (c) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    if (border) { c.strokeStyle = border; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10); }
    c.fillStyle = fg; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (h > w) [...txt].forEach((ch, i, a) => c.fillText(ch, w / 2, h * (i + 0.5) / a.length));
    else c.fillText(txt, w / 2, h / 2);
  });
  T.plaque = textTex('tw_plaque', 256, 64, '#1c1410', '#d8b050', '醉仙楼', 'bold 44px serif', '#7a5020');
  T.gate = textTex('tw_gate', 256, 96, '#2a3a4a', '#e8d8a0', '江南', 'bold 64px serif', '#c8a050');
  T.banner = textTex('tw_banner', 96, 224, '#efe4c8', '#1a1a1a', '酒', 'bold 80px serif', '#b02018');
  T.cloth = canvasTex('tw_cloth', 64, 64, (c, w, h) => {
    for (let x = 0; x < w; x += 16) { c.fillStyle = (x / 16) % 2 ? '#e8dcc0' : '#2e5a8a'; c.fillRect(x, 0, 16, h); }
  });
  T.water = canvasTex('tw_water', 256, 256, (c, w, h) => {
    c.fillStyle = '#808080'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      c.strokeStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},255,0.25)`; c.lineWidth = 1 + R() * 2;
      c.beginPath(); c.ellipse(R() * w, R() * h, 4 + R() * 18, 1 + R() * 3, 0, 0, 7); c.stroke();
    }
  }, { repeat: [24, 1.5], srgb: false });
  T.sky = canvasTex('tw_sky', 4, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#03050d'); g.addColorStop(0.55, '#0d1428'); g.addColorStop(1, '#2a2f4a');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  T.glow = canvasTex('tw_glow', 128, 128, (c, w, h) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.25, 'rgba(200,215,255,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  return T;
}

export function build(scene, renderer) {
  const mb = new MapBuilder(scene, INFO.id, INFO.name);
  const T = makeTextures();
  const R = rng(4242);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const mat = {
    stone: std({ map: T.stone, roughness: 0.9 }),
    plaster: std({ map: T.plaster, roughness: 0.95 }),
    tile: std({ map: T.tiles, roughness: 0.7 }),
    tileDark: std({ color: 0x15161a, roughness: 0.6 }),
    wood: std({ map: T.wood, roughness: 0.8 }),
    woodDark: std({ map: T.wood, color: 0x4a3426, roughness: 0.8 }),
    red: std({ map: T.wood, color: 0xb03a28, roughness: 0.7 }),
    winOn: std({ map: T.lattice, emissive: 0xffa040, emissiveMap: T.lattice, emissiveIntensity: 1.1 }),
    winOff: std({ map: T.lattice, color: 0x403830, emissive: 0x804010, emissiveMap: T.lattice, emissiveIntensity: 0.12 }),
    glow: std({ color: 0xffd080, emissive: 0xffb050, emissiveIntensity: 1.6 }),
    crate: std({ map: T.crate, roughness: 0.85 }),
    barrel: std({ map: T.barrel, roughness: 0.75 }),
  };
  const B = (m, x, y, z, sx, sy, sz, k = 0.5, rx = 0, ry = 0, rz = 0) => mb.static(bgeo(sx, sy, sz, k), m, M(x, y, z, rx, ry, rz));

  // ---- 天空、雾、灯光 ----
  scene.background = T.sky;
  scene.fog = new THREE.Fog(0x161c30, 35, 170);
  standardLights(mb, { sky: 0x5a6ea8, ground: 0x221a12, hemi: 0.55, sun: 0xb0c4ff, sunI: 1.4, sunPos: [-33, 40, 40], size: 42 });
  const moon = mb.add(new THREE.Mesh(new THREE.SphereGeometry(6, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff2d8, fog: false })));
  moon.position.set(-90, 80, 110);
  const halo = mb.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: 0xbfd0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
  halo.position.copy(moon.position); halo.scale.set(70, 70, 1);
  const starPos = [];
  for (let i = 0; i < 700; i++) {
    const a = R() * Math.PI * 2, e = 0.15 + R() * 1.35;
    starPos.push(Math.cos(a) * Math.cos(e) * 190, Math.sin(e) * 190, Math.sin(a) * Math.cos(e) * 190);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xdfe6ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true });
  mb.add(new THREE.Points(starGeo, starMat));

  // ---- 地面与运河 ----
  const ground = (tex, w, d, cz) => {
    const g = mb.add(new THREE.Mesh(new THREE.PlaneGeometry(w, d), std({ map: tex, roughness: 0.85 })));
    g.rotation.x = -Math.PI / 2; g.position.set(0, 0, cz); g.receiveShadow = true;
  };
  ground(T.pave, 120, 75, -22.5);    // 广场 z -60..15
  ground(T.pave2, 120, 39, 40.5);    // 对岸 z 21..60
  const bed = mb.add(new THREE.Mesh(new THREE.PlaneGeometry(120, 6), std({ color: 0x0a0d10 })));
  bed.rotation.x = -Math.PI / 2; bed.position.set(0, -1.8, 18);
  const waterMat = std({ color: 0x0b1a2c, roughness: 0.08, metalness: 0.5, bumpMap: T.water, bumpScale: 0.6 });
  const water = mb.add(new THREE.Mesh(new THREE.PlaneGeometry(120, 5.6), waterMat));
  water.rotation.x = -Math.PI / 2; water.position.set(0, -0.8, 18); water.receiveShadow = true;
  for (const z of [15.2, 20.8]) {
    B(mat.stone, 0, -0.9, z, 120, 1.8, 0.4);
    for (const side of [-1, 1]) {
      const cx = side * 31.7;
      B(mat.stone, cx, 0.62, z, 56.6, 0.14, 0.3);            // 栏杆扶手
      for (let x = 3.6; x < 60; x += 2) B(mat.stone, side * x, 0.35, z, 0.25, 0.7, 0.25);
      mb.box(cx, 1.5, z, 56.6, 3, 0.5);                        // 河岸不可越过
    }
  }

  // ---- 石拱桥（x -3..3, z 11..25）----
  const prof = new THREE.Shape([V2(-7, 0), V2(-2, 1.8), V2(2, 1.8), V2(7, 0), V2(7, -1.8), V2(-7, -1.8)]);
  const hole = new THREE.Path(); hole.moveTo(2.6, -1.7); hole.absarc(0, -1.7, 2.6, 0, Math.PI, false); hole.lineTo(2.6, -1.7);
  prof.holes.push(hole);
  const bridgeGeo = new THREE.ExtrudeGeometry(prof, { depth: 6, bevelEnabled: false });
  bridgeGeo.scale(1, 1, 1); bridgeGeo.rotateY(-Math.PI / 2); bridgeGeo.translate(3, 0, 18);
  bridgeGeo.attributes.uv.array.forEach((v, i, a) => { a[i] = v * 0.5; });
  mb.static(bridgeGeo, mat.stone);
  for (let i = 0; i < 10; i++) {
    const top = 1.8 * (i + 1) / 10;
    B(mat.stone, 0, top - 0.1, 11.25 + i * 0.5, 5.6, 0.2, 0.5, 1);
    B(mat.stone, 0, top - 0.1, 24.75 - i * 0.5, 5.6, 0.2, 0.5, 1);
  }
  const phi = Math.atan2(1.8, 5), rl = Math.hypot(1.8, 5);
  for (const x of [-2.85, 2.85]) {
    B(mat.stone, x, 2.25, 18, 0.3, 0.9, 4.2);
    B(mat.stone, x, 1.35, 13.5, 0.3, 0.9, rl, 0.5, -phi);
    B(mat.stone, x, 1.35, 22.5, 0.3, 0.9, rl, 0.5, phi);
    mb.box(x > 0 ? 3.1 : -3.1, 2, 18, 0.5, 4, 9);
  }
  mb.ramp(-3, 3, 11, 16, 'z', 0, 1.8);
  mb.platform(-3, 3, 16, 20, 1.8);
  mb.ramp(-3, 3, 20, 25, 'z', 1.8, 0);

  const lanterns = [];
  const lantern = (x, y, z, L = 0.5) => lanterns.push({ x, y, z, L, ph: R() * 6.28 });

  // ---- 桥头牌坊 ----
  for (const x of [-4.5, 4.5]) { B(mat.stone, x, 2.75, 9, 0.6, 5.5, 0.6); B(mat.stone, x, 0.3, 9, 1.1, 0.6, 1.1); mb.pillar(x, 9, 0.4, 5.5); }
  B(mat.stone, 0, 5.05, 9, 10.6, 0.45, 0.6); B(mat.stone, 0, 4.0, 9, 9, 0.35, 0.5);
  mb.static(new THREE.BoxGeometry(2.6, 0.62, 0.1), std({ map: T.gate, roughness: 0.6 }), M(0, 4.55, 9.28));
  mb.static(prism(11.2, 1.8, 0.6), mat.tile, M(0, 5.27, 9));
  B(mat.tileDark, 0, 5.9, 9, 11.4, 0.16, 0.2);
  lantern(-2.6, 3.8, 9.3, 0.45); lantern(2.6, 3.8, 9.3, 0.45);

  // ---- 白墙黛瓦马头墙民居 ----
  const house = (cx, cz, len, dep, h, ry, lit = true) => {
    const P = M(cx, 0, cz, 0, ry, 0);
    const S = (g, m, l) => mb.static(g, m, P.clone().multiply(l));
    const Bx = (m, x, y, z, sx, sy, sz, k = 0.5) => S(bgeo(sx, sy, sz, k), m, M(x, y, z));
    Bx(mat.stone, 0, 0.3, 0, len + 0.1, 0.6, dep + 0.1);
    Bx(mat.plaster, 0, h / 2, 0, len, h, dep);
    const rise = dep * 0.32, dr = dep + 1;
    S(prism(len - 0.2, dr, rise), mat.tile, M(0, h, 0));
    Bx(mat.tileDark, 0, h + rise + 0.05, 0, len - 0.2, 0.22, 0.3);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      const w = (dep + 0.4) * (1 - i / 3), wn = (dep + 0.4) * (1 - (i + 1) / 3);
      const top = h + rise * (1 - wn / dr) + 0.4;
      Bx(mat.plaster, sx * len / 2, (h - 0.3 + top) / 2, 0, 0.35, top - h + 0.3, w);
      Bx(mat.tileDark, sx * len / 2, top + 0.08, 0, 0.55, 0.16, w + 0.2);
    }
    Bx(mat.woodDark, 0, 1.15, dep / 2 + 0.03, 1.5, 2.3, 0.1);
    for (const sx of [-1, 1]) {
      S(new THREE.BoxGeometry(1.3, 1.1, 0.08), lit && R() > 0.3 ? mat.winOn : mat.winOff, M(sx * len * 0.3, 1.7, dep / 2 + 0.03));
      if (h >= 5.5) S(new THREE.BoxGeometry(1.1, 0.9, 0.08), lit && R() > 0.4 ? mat.winOn : mat.winOff, M(sx * len * 0.22, h - 1.4, dep / 2 + 0.03));
    }
    const rot = Math.abs(Math.sin(ry)) > 0.5;
    mb.box(cx, h / 2 + 1, cz, rot ? dep : len, h + 2, rot ? len : dep);
    if (lit) for (const sx of [-1, 1]) {
      const p = new THREE.Vector3(sx * len * 0.3, h - 0.1, dep / 2 + 0.45).applyMatrix4(P);
      lantern(p.x, p.y, p.z, 0.5);
    }
  };
  const W = Math.PI / 2;
  [-13, 0, 12].forEach((z, i) => house(-31, z, 10, 8, 5 + (i % 2) * 1.5, W));
  [-16, -4, 8].forEach((z, i) => house(31, z, 10, 8, 6 - (i % 2), -W));
  house(4, -30, 13, 8, 6.2, 0); house(19, -30, 11, 8, 5, 0);
  [-16, 0, 16].forEach((x, i) => house(x, 31, 12, 8, 5.5 + (i % 2), Math.PI));
  // 远处一圈屋顶
  [-15, 0, 13].forEach(z => house(-42, z, 11, 8, 5 + R() * 2, W, false));
  [-12, 5].forEach(z => house(42, z, 12, 8, 5 + R() * 2, -W, false));
  [-18, 2, 22].forEach(x => house(x, -42, 12, 8, 5 + R() * 2, 0, false));
  [-22, 8, 26].forEach(x => house(x, 42, 12, 8, 5 + R() * 2, Math.PI, false));

  // ---- 两层酒楼（x -24..-12, z -29..-22）与阳台 ----
  B(mat.stone, -18, 0.3, -25.5, 12.2, 0.6, 7.2);
  B(mat.plaster, -18, 1.75, -25.5, 12, 3.5, 7);
  B(mat.woodDark, -18, 5.25, -25.5, 12, 3.5, 7);
  B(mat.red, -18, 3.45, -25.5, 12.3, 0.25, 7.3);
  for (let i = 0; i < 4; i++) mb.static(new THREE.BoxGeometry(2, 1.6, 0.08), mat.winOn, M(-22.5 + i * 3, 5.2, -21.96));
  mb.static(new THREE.BoxGeometry(2.4, 2.5, 0.08), mat.winOn, M(-18, 1.25, -21.96));
  for (const x of [-22, -14]) mb.static(new THREE.BoxGeometry(1.8, 1.2, 0.08), mat.winOn, M(x, 1.7, -21.96));
  mb.static(new THREE.BoxGeometry(3.2, 0.7, 0.1), std({ map: T.plaque, emissive: 0x302010, roughness: 0.5 }), M(-18, 2.85, -21.9));
  mb.static(prism(13.6, 11.2, 2.4), mat.tile, M(-18, 7, -24.5));
  B(mat.tileDark, -18, 9.45, -24.5, 13.2, 0.3, 0.35);
  for (const s of [-1, 1]) B(mat.tileDark, -18 + s * 6.9, 9.75, -24.5, 1.2, 0.25, 0.3, 0.5, 0, 0, -s * 0.5);
  B(mat.wood, -18, 3.4, -20.75, 12, 0.2, 2.5);
  mb.platform(-24, -12, -22, -19.5, 3.5);
  for (const x of [-23.8, -20, -16, -12.2]) { B(mat.red, x, 3.5, -19.7, 0.3, 7, 0.3); mb.pillar(x, -19.7, 0.18, 7); lantern(x + 1.9, 6.85, -19.5, 0.7); }
  B(mat.red, -18, 4.45, -19.6, 12, 0.12, 0.14); B(mat.red, -18, 3.7, -19.6, 12, 0.1, 0.1);
  B(mat.red, -24, 4.45, -20.75, 0.14, 0.12, 2.5);
  for (let x = -23.4; x < -12.3; x += 0.6) B(mat.red, x, 4.05, -19.6, 0.06, 0.75, 0.06);
  mb.box(-18, 4.1, -19.55, 12, 1.2, 0.25);
  mb.box(-24, 4.1, -20.75, 0.25, 1.2, 2.5);
  mb.box(-18, 4, -25.5, 12, 8, 7);
  // 外挂石阶：x=-5 处 y=0，升到 x=-12 处 y=3.5
  for (let i = 0; i < 14; i++) { const top = (i + 1) * 0.25; B(mat.stone, -5.25 - i * 0.5, top / 2, -21.1, 0.5, top, 1.8, 1); }
  const sl = Math.hypot(7, 3.5);
  B(mat.red, -8.5, 2.75, -20.25, sl, 0.1, 0.1, 0.5, 0, 0, -Math.atan2(3.5, 7));
  mb.ramp(-12, -5, -22, -20.2, 'x', 3.5, 0);
  // 酒旗
  B(mat.woodDark, -11.5, 6.3, -19.5, 1.5, 0.08, 0.08);
  const flagPivot = mb.add(new THREE.Group()); flagPivot.position.set(-11.1, 6.26, -19.5);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 2.1), std({ map: T.banner, side: THREE.DoubleSide, roughness: 0.9 }));
  flag.position.y = -1.05; flag.castShadow = true; flagPivot.add(flag);

  // ---- 集市摊位 (19,-14) ----
  B(mat.wood, 19, 0.45, -14, 3, 0.9, 1.2);
  for (const [x, z, hh] of [[17.4, -14.7, 2.6], [20.6, -14.7, 2.6], [17.4, -13.2, 2.1], [20.6, -13.2, 2.1]]) B(mat.woodDark, x, hh / 2, z, 0.12, hh, 0.12);
  mb.static(new THREE.BoxGeometry(3.6, 0.05, 2.2), std({ map: T.cloth, roughness: 0.9 }), M(19, 2.4, -13.95, 0.3));
  const bowl = std({ color: 0xd8d0c0, roughness: 0.4 }), fruit = std({ color: 0xd06020, roughness: 0.6 });
  for (let i = 0; i < 6; i++) mb.static(new THREE.CylinderGeometry(0.18, 0.12, 0.12, 10), bowl, M(17.9 + i * 0.45, 0.96, -14 + (i % 2) * 0.3));
  for (let i = 0; i < 5; i++) mb.static(new THREE.SphereGeometry(0.1, 8, 6), fruit, M(18.2 + i * 0.5, 1.02, -14.35));
  mb.box(19, 0.6, -14, 3.4, 1.2, 1.6);
  lantern(20.6, 2.2, -12.9, 0.4);

  // ---- 石灯柱 ----
  for (const x of [-9, 9]) {
    B(mat.stone, x, 0.2, 5, 0.8, 0.4, 0.8); B(mat.stone, x, 1.2, 5, 0.35, 1.8, 0.35);
    B(mat.glow, x, 2.3, 5, 0.42, 0.4, 0.42); B(mat.stone, x, 2.6, 5, 0.75, 0.2, 0.75);
    mb.pillar(x, 5, 0.4, 2.8);
  }

  // ---- 木箱与酒桶（掩体）----
  const crates = [[12.4, 0.55, -6.4], [13.6, 0.55, -6.3], [13, 0.55, -5.1], [13, 1.65, -5.9], [-16.5, 0.55, 3], [-15.4, 0.55, 3.2], [-16, 1.65, 3.1],
    [20.5, 0.55, 10], [21.6, 0.55, 10.5], [21, 0.55, 11.5], [-8, 0.55, -17.2]];
  const crateIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), mat.crate, crates.length);
  const d = new THREE.Object3D();
  crates.forEach((p, i) => { d.position.set(...p); d.rotation.set(0, (R() - 0.5) * 0.4, 0); d.updateMatrix(); crateIM.setMatrixAt(i, d.matrix); });
  crateIM.castShadow = crateIM.receiveShadow = true; mb.add(crateIM);
  mb.box(13, 1.1, -5.8, 2.5, 2.2, 2.5); mb.box(-15.95, 1.1, 3.1, 2.4, 2.2, 1.5);
  mb.box(21.05, 0.6, 10.75, 2.5, 1.2, 2.5); mb.box(-8, 0.6, -17.2, 1.3, 1.2, 1.3);
  const barrels = [[-7, -15], [-6.1, -15.6], [9, -17], [9.9, -17.4], [9.4, -16.3], [-22, -10], [-22.6, -10.9], [23, -4], [23.4, -3.1], [-9.6, -17.9]];
  const barrelIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14), mat.barrel, barrels.length);
  barrels.forEach(([x, z], i) => { d.position.set(x, 0.55, z); d.rotation.set(0, R() * 6, 0); d.updateMatrix(); barrelIM.setMatrixAt(i, d.matrix); });
  barrelIM.castShadow = barrelIM.receiveShadow = true; mb.add(barrelIM);
  mb.box(-6.55, 0.6, -15.3, 1.8, 1.2, 1.5); mb.box(9.45, 0.6, -16.85, 1.8, 1.2, 1.9);
  mb.box(-22.3, 0.6, -10.45, 1.5, 1.2, 1.8); mb.box(23.2, 0.6, -3.55, 1.3, 1.7, 1.8); mb.box(-9.6, 0.6, -17.9, 0.9, 1.2, 0.9);

  // ---- 跨街灯笼串 ----
  const lineMat = new THREE.LineBasicMaterial({ color: 0x1a1410 });
  const string = (a, b, n, sag) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0))); }
    mb.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    for (let i = 1; i < n; i++) { const t = i / n; const p = new THREE.Vector3().lerpVectors(a, b, t); lantern(p.x, p.y - sag * 4 * t * (1 - t), p.z, 0.35); }
  };
  string(new THREE.Vector3(-26.5, 5.6, -8), new THREE.Vector3(26.5, 5.6, -12), 12, 0.9);
  string(new THREE.Vector3(-26.5, 5.2, 12.5), new THREE.Vector3(26.5, 5.4, 12.5), 11, 0.8);

  // ---- 灯笼实例 ----
  const n = lanterns.length;
  const bodyGeo = new THREE.SphereGeometry(0.3, 14, 10); bodyGeo.scale(1, 1.2, 1);
  const lanMat = std({ map: T.lantern, color: 0xffffff, emissive: 0xff3a14, emissiveMap: T.lantern, emissiveIntensity: 2.2, roughness: 0.6 });
  const bodyIM = new THREE.InstancedMesh(bodyGeo, lanMat, n);
  const capIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10), std({ color: 0x2a1a0a, metalness: 0.4, roughness: 0.5 }), n * 2);
  bodyIM.castShadow = capIM.castShadow = true;
  bodyIM.frustumCulled = capIM.frustumCulled = false;
  mb.add(bodyIM); mb.add(capIM);
  const mTmp = new THREE.Matrix4(), tBody = [], tUp = [], tDn = [];
  lanterns.forEach(l => {
    tBody.push(new THREE.Matrix4().makeTranslation(0, -l.L, 0));
    tUp.push(new THREE.Matrix4().makeTranslation(0, -l.L + 0.37, 0));
    tDn.push(new THREE.Matrix4().makeTranslation(0, -l.L - 0.37, 0));
  });
  const ld = new THREE.Object3D(); // 灯笼专用，避免与其他实例共用的 d 带着缩放
  const placeLanterns = (t) => {
    lanterns.forEach((l, i) => {
      ld.position.set(l.x, l.y, l.z);
      ld.rotation.set(Math.cos(t * 1.1 + l.ph * 1.3) * 0.06, 0, Math.sin(t * 1.6 + l.ph) * 0.08);
      ld.updateMatrix();
      bodyIM.setMatrixAt(i, mTmp.copy(ld.matrix).multiply(tBody[i]));
      capIM.setMatrixAt(i * 2, mTmp.copy(ld.matrix).multiply(tUp[i]));
      capIM.setMatrixAt(i * 2 + 1, mTmp.copy(ld.matrix).multiply(tDn[i]));
    });
    bodyIM.instanceMatrix.needsUpdate = capIM.instanceMatrix.needsUpdate = true;
  };
  placeLanterns(0);

  // ---- 暖色点光（6 盏）----
  const lights = [[-18, 5.2, -18.6, 30], [0, 4.0, 10.5, 25], [19, 2.4, -12.5, 18], [-24, 4.2, 2, 22], [24, 4.4, -6, 22], [0, 3.6, 25, 20]].map(([x, y, z, I]) => {
    const p = new THREE.PointLight(0xff8a40, I, 20, 1.6); p.position.set(x, y, z); mb.add(p); return { p, I, ph: R() * 6 };
  });

  // ---- 乌篷船 ----
  const boat = mb.add(new THREE.Group());
  const hull = new THREE.Mesh(bgeo(4, 0.5, 1.2), mat.woodDark); hull.castShadow = true; boat.add(hull);
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.8, 12, 1, true, -Math.PI / 2, Math.PI), std({ color: 0x111214, side: THREE.DoubleSide }));
  canopy.rotation.z = Math.PI / 2; canopy.position.y = 0.25; canopy.castShadow = true; boat.add(canopy);
  const boatLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), mat.glow); boatLamp.position.set(1.7, 0.6, 0); boat.add(boatLamp);

  // ---- 远景：树、山、宝塔 ----
  const trees = [];
  for (const s of [-1, 1]) for (let x = 30; x < 58; x += 5 + R() * 3) { trees.push([s * x, 13.2]); trees.push([s * (x + 2), 23]); }
  const trunkIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.32, 3.2, 6), mat.woodDark, trees.length);
  const leafIM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2, 1), std({ color: 0x1e3424, roughness: 1, flatShading: true }), trees.length);
  trees.forEach(([x, z], i) => {
    const s = 0.8 + R() * 0.5;
    d.position.set(x, 1.6 * s, z); d.rotation.set(0, 0, 0); d.scale.set(s, s, s); d.updateMatrix(); trunkIM.setMatrixAt(i, d.matrix);
    d.position.y = 3.6 * s; d.scale.set(s * 1.2, s * 0.9, s * 1.2); d.updateMatrix(); leafIM.setMatrixAt(i, d.matrix);
  });
  d.scale.set(1, 1, 1);
  trunkIM.castShadow = leafIM.castShadow = true; mb.add(trunkIM); mb.add(leafIM);
  const mounts = 18;
  const mtIM = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), std({ color: 0x1a2236, roughness: 1, flatShading: true }), mounts);
  for (let i = 0; i < mounts; i++) {
    const a = (i / mounts) * Math.PI * 2 + R() * 0.2, r = 125 + R() * 35;
    d.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); const w = 30 + R() * 25, hh = 25 + R() * 30;
    d.position.y = hh / 2 - 2; d.scale.set(w, hh, w * 0.8); d.updateMatrix(); mtIM.setMatrixAt(i, d.matrix);
  }
  mb.add(mtIM);
  const pg = [-30, 0, 95];
  let py = 0;
  B(mat.stone, pg[0], 1, pg[2], 10, 2, 10); py = 2;
  for (let i = 0; i < 7; i++) {
    const r = 4.2 - i * 0.45, h = 3.2 - i * 0.15;
    mb.static(new THREE.CylinderGeometry(r * 0.72, r * 0.75, h, 8), mat.plaster, M(pg[0], py + h / 2, pg[2]));
    mb.static(new THREE.CylinderGeometry(r * 0.73, r * 0.73, 0.5, 8, 1, true), mat.glow, M(pg[0], py + h * 0.55, pg[2]));
    mb.static(new THREE.CylinderGeometry(r * 0.45, r * 1.25, 0.7, 8), mat.tileDark, M(pg[0], py + h + 0.2, pg[2]));
    py += h + 0.5;
  }
  mb.static(new THREE.ConeGeometry(0.4, 3, 8), mat.tileDark, M(pg[0], py + 1.5, pg[2]));

  // ---- 规则数据 ----
  mb.bounds = { minX: -26, maxX: 26, minZ: -25, maxZ: 26 };
  mb.killY = -1000;
  for (const [x, y, z] of [[-16, 0, -12], [-4, 0, -6], [6, 0, -8], [16, 0, -1], [-20, 0, 10], [0, 0, 4], [14, 0, 11],
    [-10, 0, 23], [10, 0, 23], [-2, 0, -18], [-18, 3.5, -20.8]]) mb.spawnPoints.push(new THREE.Vector3(x, y, z));
  for (const [x, y, z] of [[0, 0, -2], [-10, 0, -9], [6, 0, -13], [-21, 0, 2], [20, 0, 3], [0, 1.8, 18], [-22, 3.5, -20.8], [15, 0, 24]])
    mb.weaponSpawns.push(new THREE.Vector3(x, y, z));

  // 回血包：三红一青。江南镇屋顶多，一个放在望楼平台上
  mb.health(0, 14); mb.health(-23, 23); mb.health(11, -20); mb.health(21, -13, true);

  // ---- 动画 ----
  mb.updaters.push((dt, t) => {
    placeLanterns(t);
    T.water.offset.x = t * 0.012; T.water.offset.y = Math.sin(t * 0.3) * 0.05;
    flagPivot.rotation.x = Math.sin(t * 1.3) * 0.12 - 0.05; flagPivot.rotation.z = Math.sin(t * 0.9) * 0.05;
    for (const L of lights) L.p.intensity = L.I * (0.88 + 0.08 * Math.sin(t * 11 + L.ph) + 0.04 * Math.sin(t * 23 + L.ph * 2));
    const bx = ((t * 0.9 + 40) % 110) - 55;
    boat.position.set(bx, -0.7 + Math.sin(t * 1.4) * 0.05, 17.2);
    boat.rotation.z = Math.sin(t * 1.1) * 0.03;
    starMat.opacity = 0.8 + 0.2 * Math.sin(t * 0.7);
  });

  return mb.finish();
}
