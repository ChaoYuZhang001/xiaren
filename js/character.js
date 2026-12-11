// 武侠角色：基本几何体拼装 + 关节层级。
// 坐标约定（与 moves.js 一致）：角色面向本地 +Z，左侧在 +X，右侧在 -X。
// 所有关节静止旋转为 0：手臂、腿自然下垂（沿 -Y），身体直立。
//  - 肩/髋 rx < 0：手臂/腿向前抬；rx > 0：向后。
//  - 右肩 rz < 0 / 左肩 rz > 0：手臂向外侧平举。平举后 ry 水平扫动（右臂 ry>0 向前扫，左臂 ry<0 向前扫）。
//  - 肘 rx < 0：前臂向前弯；膝 rx > 0：小腿向后弯。
//  - 脊柱/胸 rx > 0：向前弯腰；ry > 0：上身转向左侧（+X）。头 rx > 0：低头。
//  - 手 rx = 0 时刃垂直于前臂（手臂前举时刃朝上）；rx = +π/2 时刃沿手臂方向伸出。
import * as THREE from 'three';

const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head',
  'lShoulder', 'lElbow', 'lHand', 'rShoulder', 'rElbow', 'rHand',
  'lHip', 'lKnee', 'lFoot', 'rHip', 'rKnee', 'rFoot'];

export const HIP_HEIGHT = 0.95;
export const THIGH = 0.43, SHIN = 0.42;

// ---- 体型 ----
// 由袍色确定性推出：联机两端、重开一局算出来都一样，不用走网络。
// 色值就是 fighter.js 里 ROBES 的 primary，8 种袍色按 2/3/3 分给三种体型，尽量均摊。
const BUILD_BY_COLOR = {
  0x2f5d62: 'slim',   // 青衫
  0x1d1f24: 'normal', // 玄墨
  0x9b2226: 'burly',  // 朱砂
  0xdfe3e6: 'slim',   // 月白
  0x4f7942: 'normal', // 竹翠
  0x5e3a6e: 'burly',  // 绛紫
  0x8b5a2b: 'normal', // 赭石
  0x3b5f8a: 'burly',  // 霜蓝
};
const BUILD_IDS = ['slim', 'normal', 'burly'];
function buildFor(primary) {
  if (typeof primary !== 'number') return 'normal';
  const hit = BUILD_BY_COLOR[primary >>> 0];
  if (hit) return hit;
  return BUILD_IDS[(primary >>> 0) % 3];   // 表外的自定义配色：按色值取模兜底，仍然确定
}
// 只动横向：肩宽 / 臂粗 / 胸围 / 腰围 / 头围微调。腿长、臂长、髋高一律不动（姿势与落地都依赖它们）
const BUILDS = {
  slim:   { shoulder: 0.9,  arm: 0.88, chest: 0.9,  waist: 0.9,  head: 0.97 },
  normal: { shoulder: 1,    arm: 1,    chest: 1,    waist: 1,    head: 1 },
  burly:  { shoulder: 1.15, arm: 1.18, chest: 1.18, waist: 1.15, head: 1.04 },
};

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

const geoCache = new Map();
function cached(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

// 从关节原点向下延伸的锥台
function limbGeo(len, r0, r1, seg = 8) {
  return cached(`limb${len}_${r0}_${r1}_${seg}`, () => {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg, 1);
    g.translate(0, -len / 2, 0);
    return g;
  });
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c;
}

// 布料纹理：细微织纹 + 边缘
function clothTexture(hex) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const col = new THREE.Color(hex);
  g.fillStyle = '#' + col.getHexString();
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 2) {
    g.fillStyle = `rgba(0,0,0,${0.04 + (i % 4 ? 0.03 : 0)})`;
    g.fillRect(0, i, 64, 1);
    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.fillRect(i, 0, 1, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

// ---------------- 武器 ----------------
// 每把武器：group（挂到手上，刃沿 +Z）、segs：手局部坐标的 base/tip
function buildWeapon(id, mats) {
  const steel = mats.steel, wood = mats.wood, gold = mats.gold, red = mats.tassel, dark = mats.grip;
  const parts = [];
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = mesh(geo, mat, x, y, z);
    m.rotation.set(rx, ry, rz);
    parts.push(m);
    return m;
  };
  const H = Math.PI / 2;
  switch (id) {
    case 'sword': {
      // 直剑：剑身、剑格、剑柄、剑穗
      const blade = new THREE.BoxGeometry(0.045, 0.008, 0.86);
      add(blade, steel, 0, 0, 0.52);
      add(new THREE.ConeGeometry(0.023, 0.07, 4), steel, 0, 0, 0.985, H, 0, 0);
      add(new THREE.BoxGeometry(0.15, 0.03, 0.035), gold, 0, 0, 0.08);
      add(limbGeo(0.17, 0.016, 0.016, 6), dark, 0, 0, 0.06, -H);
      add(new THREE.SphereGeometry(0.025, 8, 6), gold, 0, 0, -0.12);
      add(limbGeo(0.16, 0.012, 0.03, 5), red, 0, -0.005, -0.13, 0.25);
      return { parts, segs: [[new THREE.Vector3(0, 0, 0.12), new THREE.Vector3(0, 0, 1.02)]] };
    }
    case 'blade': {
      // 弯刀：用几段盒子拼出弧线刀身
      const n = 6;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const w = 0.075 - t * 0.02;
        const seg = new THREE.BoxGeometry(0.01, w, 0.16);
        const z = 0.18 + i * 0.145;
        const y = Math.pow(t, 1.8) * 0.12;
        add(seg, steel, 0, y + w * 0.3, z, -0.1 - t * 0.22);
      }
      add(new THREE.ConeGeometry(0.035, 0.12, 3), steel, 0, 0.17, 1.03, H - 0.4, 0, 0);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10), gold, 0, 0, 0.1, H);
      add(limbGeo(0.2, 0.019, 0.019, 6), dark, 0, 0, 0.09, -H);
      add(new THREE.SphereGeometry(0.03, 8, 6), gold, 0, 0, -0.12);
      add(limbGeo(0.13, 0.013, 0.03, 5), red, 0, -0.01, -0.13, 0.3);
      return { parts, segs: [[new THREE.Vector3(0, 0.03, 0.15), new THREE.Vector3(0, 0.17, 1.05)]] };
    }
    case 'spear': {
      // 长枪：枪杆从手后 0.9m 到前 1.7m，枪头、红缨
      add(limbGeo(2.6, 0.02, 0.023, 7), wood, 0, 0, 1.7, H);
      add(new THREE.ConeGeometry(0.035, 0.32, 4), steel, 0, 0, 1.88, H, 0, 0);
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8), gold, 0, 0, 1.69, H);
      add(new THREE.ConeGeometry(0.075, 0.18, 8, 1, true), red, 0, 0, 1.6, -H);
      add(new THREE.CylinderGeometry(0.026, 0.026, 0.05, 8), gold, 0, 0, -0.9, H);
      return { parts, segs: [[new THREE.Vector3(0, 0, 1.15), new THREE.Vector3(0, 0, 2.04)]] };
    }
    case 'daggers': {
      // 双刺：一只手一把，主手刃朝前
      const blade = new THREE.ConeGeometry(0.022, 0.36, 4);
      add(blade, steel, 0, 0, 0.27, H, H / 2, 0);
      add(new THREE.BoxGeometry(0.1, 0.022, 0.025), gold, 0, 0, 0.075);
      add(limbGeo(0.13, 0.015, 0.015, 6), dark, 0, 0, 0.065, -H);
      add(new THREE.TorusGeometry(0.03, 0.007, 5, 10), gold, 0, 0, -0.085);
      return { parts, segs: [[new THREE.Vector3(0, 0, 0.08), new THREE.Vector3(0, 0, 0.46)]] };
    }
    case 'hammer': {
      // 双锤之一：长柄 + 瓜形锤头（八棱 + 尖钉）
      add(limbGeo(0.95, 0.02, 0.024, 7), wood, 0, 0, 0.72, H);
      add(new THREE.CylinderGeometry(0.028, 0.028, 0.05, 8), gold, 0, 0, -0.22, H);
      const head = add(new THREE.SphereGeometry(0.16, 10, 8), steel, 0, 0, 0.84);
      head.scale.set(1, 1, 1.25);
      add(new THREE.TorusGeometry(0.16, 0.022, 6, 14), gold, 0, 0, 0.84);
      add(new THREE.TorusGeometry(0.16, 0.022, 6, 14), gold, 0, 0, 0.84, 0, H, 0);
      add(new THREE.ConeGeometry(0.035, 0.12, 6), steel, 0, 0, 1.08, H, 0, 0);
      add(new THREE.CylinderGeometry(0.06, 0.045, 0.06, 10), gold, 0, 0, 0.66, H);
      return { parts, segs: [[new THREE.Vector3(0, 0, 0.62), new THREE.Vector3(0, 0, 1.08)]] };
    }
    default: { // fists：护手
      add(new THREE.BoxGeometry(0.1, 0.06, 0.1), gold, 0, -0.035, 0.0);
      for (let i = 0; i < 4; i++) add(new THREE.SphereGeometry(0.014, 6, 4), steel, -0.035 + i * 0.023, -0.075, 0.045);
      return { parts, segs: null };
    }
  }
}

export function createCharacter(opts = {}) {
  const primary = opts.primary ?? 0x2b4c7e;
  const secondary = opts.secondary ?? 0xd9c38a;
  const skin = opts.skin ?? 0xe8c4a0;
  const hairStyle = opts.hair || 'bun';
  // 体型只看袍色（联机两端各自算，不用同步）
  const build = buildFor(primary);
  const B = BUILDS[build] || BUILDS.normal;

  // 共享材质
  const mats = {
    robe: new THREE.MeshStandardMaterial({ color: primary, roughness: 0.85, map: clothTexture(primary) }),
    robeDark: new THREE.MeshStandardMaterial({ color: shade(primary, 0.6), roughness: 0.9 }),
    trim: new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.6, metalness: 0.15 }),
    skin: new THREE.MeshStandardMaterial({ color: skin, roughness: 0.65 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.8 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x141110, roughness: 0.55 }),
    under: new THREE.MeshStandardMaterial({ color: 0xece4d4, roughness: 0.9 }),
    eye: new THREE.MeshBasicMaterial({ color: 0x0c0a09 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.22, metalness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc8a050, roughness: 0.35, metalness: 0.8 }),
    tassel: new THREE.MeshStandardMaterial({ color: 0xb01c1c, roughness: 0.9 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.85 }),
    hat: new THREE.MeshStandardMaterial({ color: 0xb89a62, roughness: 0.9, side: THREE.DoubleSide }),
    // 披风：双面才不会被看穿，比袍身略深一点区分层次
    cape: new THREE.MeshStandardMaterial({ color: shade(primary, 0.74), roughness: 0.92, side: THREE.DoubleSide }),
  };
  const matList = Object.values(mats);
  for (const m of matList) if (m.emissive) m.userData.baseEmissive = m.emissive.clone();

  const root = new THREE.Group();
  root.name = 'fighter';
  const J = {};
  const joint = (name, parent, x, y, z) => {
    const o = new THREE.Group();
    o.name = name;
    o.position.set(x, y, z);
    parent.add(o);
    J[name] = o;
    return o;
  };

  // 躯干
  const hips = joint('hips', root, 0, HIP_HEIGHT, 0);
  const spine = joint('spine', hips, 0, 0.1, 0);
  const chest = joint('chest', spine, 0, 0.2, 0);
  const neck = joint('neck', chest, 0, 0.24, 0);
  const head = joint('head', neck, 0, 0.07, 0);

  // 盆骨 + 腰带（腰围只横向缩放，髋高不动）
  const pelvis = mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.2, 10), mats.robe, 0, 0.0, 0);
  pelvis.scale.set(B.waist, 1, 0.72 * B.waist); hips.add(pelvis);
  const belt = mesh(new THREE.CylinderGeometry(0.162, 0.162, 0.09, 12), mats.trim, 0, 0.1, 0);
  belt.scale.set(B.waist, 1, 0.74 * B.waist); hips.add(belt);
  const knot = mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), mats.trim, 0.06 * B.waist, 0.09, 0.12 * B.waist);
  hips.add(knot);
  const sashTail = mesh(limbGeo(0.3, 0.025, 0.04, 4), mats.trim, 0.07 * B.waist, 0.07, 0.125 * B.waist);
  sashTail.rotation.z = 0.12; hips.add(sashTail);
  J._sash = sashTail;

  // 腹部、胸部（交领长袍）
  const belly = mesh(new THREE.CylinderGeometry(0.15, 0.155, 0.22, 10), mats.robe, 0, 0.11, 0);
  belly.scale.set(B.waist, 1, 0.7 * B.waist); spine.add(belly);
  const torso = mesh(new THREE.CylinderGeometry(0.2, 0.155, 0.28, 10), mats.robe, 0, 0.12, 0);
  torso.scale.set(B.chest, 1, 0.66 * B.chest); chest.add(torso);
  const shoulders = mesh(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mats.robe, 0, 0.24, 0);
  shoulders.scale.set(B.shoulder, 0.38, 0.66 * B.chest); chest.add(shoulders);
  // 交领：两条斜向衣襟
  const collarGeo = new THREE.BoxGeometry(0.045, 0.3, 0.02);
  const cL = mesh(collarGeo, mats.trim, 0.035 * B.chest, 0.12, 0.132 * B.chest); cL.rotation.z = -0.5; chest.add(cL);
  const cR = mesh(collarGeo, mats.under, -0.03 * B.chest, 0.15, 0.128 * B.chest); cR.rotation.z = 0.5; chest.add(cR);

  // 脖子、头
  neck.add(mesh(limbGeo(0.09, 0.05, 0.055, 8), mats.skin, 0, 0.08, 0));
  // 头围只在头关节上等比缩放：脖子以下是姿势依赖的位置，一点不动
  if (B.head !== 1) head.scale.setScalar(B.head);
  const skull = mesh(new THREE.SphereGeometry(0.105, 14, 12), mats.skin, 0, 0.1, 0.005);
  skull.scale.set(0.92, 1.08, 1); head.add(skull);
  const jaw = mesh(new THREE.SphereGeometry(0.08, 10, 8), mats.skin, 0, 0.045, 0.025);
  jaw.scale.set(0.95, 0.8, 0.9); head.add(jaw);
  const nose = mesh(new THREE.ConeGeometry(0.014, 0.04, 4), mats.skin, 0, 0.09, 0.104);
  nose.rotation.x = Math.PI / 2 - 0.3; head.add(nose);
  for (const s of [1, -1]) {
    const eye = mesh(new THREE.SphereGeometry(0.011, 6, 4), mats.eye, 0.036 * s, 0.115, 0.093);
    eye.scale.set(1.5, 0.7, 0.6); eye.castShadow = false; head.add(eye);
    const brow = mesh(new THREE.BoxGeometry(0.04, 0.008, 0.01), mats.hair, 0.038 * s, 0.137, 0.094);
    brow.rotation.z = -0.18 * s; brow.castShadow = false; head.add(brow);
    const ear = mesh(new THREE.SphereGeometry(0.02, 6, 4), mats.skin, 0.098 * s, 0.1, 0);
    ear.scale.set(0.5, 1, 0.8); head.add(ear);
  }
  // 发型
  const hairCap = mesh(new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.hair, 0, 0.115, -0.006);
  hairCap.scale.set(0.95, 1.05, 1.04); hairCap.rotation.x = -0.25;
  if (hairStyle !== 'bald') head.add(hairCap);
  if (hairStyle === 'bun') {
    head.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mats.hair, 0, 0.225, -0.03));
    const band = mesh(new THREE.TorusGeometry(0.04, 0.009, 5, 10), mats.trim, 0, 0.21, -0.03);
    band.rotation.x = Math.PI / 2; head.add(band);
    const rib = mesh(limbGeo(0.22, 0.012, 0.02, 4), mats.trim, 0, 0.21, -0.07);
    rib.rotation.x = 0.35; head.add(rib); J._ribbon = rib;
  } else if (hairStyle === 'long') {
    const tail = mesh(limbGeo(0.42, 0.045, 0.02, 6), mats.hair, 0, 0.16, -0.09);
    tail.rotation.x = 0.28; head.add(tail); J._ribbon = tail;
    head.add(mesh(new THREE.TorusGeometry(0.03, 0.01, 5, 8), mats.trim, 0, 0.16, -0.1));
  } else if (hairStyle === 'hat') {
    const hat = mesh(new THREE.ConeGeometry(0.3, 0.13, 16, 1, true), mats.hat, 0, 0.245, 0);
    head.add(hat);
    const hatTop = mesh(new THREE.SphereGeometry(0.02, 6, 4), mats.hat, 0, 0.31, 0);
    head.add(hatTop);
  } else if (hairStyle === 'bald') {
    // 光头：戒疤
    for (let i = 0; i < 6; i++) {
      const d = mesh(new THREE.SphereGeometry(0.007, 4, 3), mats.dark, (i % 3 - 1) * 0.03, 0.2, 0.02 - Math.floor(i / 3) * 0.035);
      d.castShadow = false; head.add(d);
    }
  }

  // 手臂（臂长不变，只改横向粗细和肩点横向位置）
  const arm = (side) => {
    const s = side === 'l' ? 1 : -1;
    const sh = joint(side + 'Shoulder', chest, 0.2 * s * B.shoulder, 0.2, 0);
    const cap = mesh(new THREE.SphereGeometry(0.068, 10, 8), mats.robe, 0, -0.01, 0);
    sh.add(cap);
    // 宽袖
    const sleeve = mesh(limbGeo(0.29, 0.06, 0.075, 8), mats.robe, 0, 0, 0);
    sh.add(sleeve);
    const el = joint(side + 'Elbow', sh, 0, -0.29, 0);
    const fore = mesh(limbGeo(0.24, 0.045, 0.04, 8), mats.skin, 0, 0, 0);
    el.add(fore);
    // 护腕
    const cuff = mesh(limbGeo(0.13, 0.05, 0.048, 8), mats.dark, 0, -0.1, 0);
    el.add(cuff);
    const cuffR = mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.02, 8), mats.trim, 0, -0.1, 0);
    el.add(cuffR);
    const hand = joint(side + 'Hand', el, 0, -0.25, 0);
    const palm = mesh(new THREE.BoxGeometry(0.075, 0.09, 0.045), mats.skin, 0, -0.035, 0.0);
    hand.add(palm);
    const thumb = mesh(new THREE.BoxGeometry(0.022, 0.05, 0.025), mats.skin, 0.035 * s, -0.025, 0.025);
    thumb.rotation.z = 0.4 * s; hand.add(thumb);
    // 臂粗只放大网格本体：关节不缩放，手的落点和兵器朝向就不会被带偏（命中框不受影响）
    if (B.arm !== 1) {
      for (const m of [cap, sleeve, fore, cuff, cuffR, palm]) m.scale.x = m.scale.z = B.arm;
    }
  };
  arm('l'); arm('r');

  // 腿 + 袍摆
  const skirtGeo = new THREE.CylinderGeometry(0.12, 0.17, 0.5, 8, 1, true, -Math.PI / 2, Math.PI);
  skirtGeo.translate(0, -0.25, 0);
  const leg = (side) => {
    const s = side === 'l' ? 1 : -1;
    const hp = joint(side + 'Hip', hips, 0.095 * s, -0.05, 0);
    hp.add(mesh(limbGeo(THIGH, 0.075, 0.058, 8), mats.robeDark, 0, 0, 0));
    // 袍摆：前后各半片，随大腿摆动
    const front = mesh(skirtGeo, mats.robe, 0, 0.03, 0.0);
    front.material = mats.robe;
    hp.add(front);
    const back = mesh(skirtGeo, mats.robe, 0, 0.03, 0.0);
    back.rotation.y = Math.PI; hp.add(back);
    for (const m of [front, back]) { m.scale.set(1.02, 1, 0.95); }
    front.material.side = THREE.DoubleSide;
    const kn = joint(side + 'Knee', hp, 0, -THIGH, 0);
    kn.add(mesh(limbGeo(SHIN - 0.04, 0.056, 0.045, 8), mats.under, 0, 0, 0));
    // 绑腿
    kn.add(mesh(limbGeo(0.2, 0.05, 0.047, 8), mats.dark, 0, -0.18, 0));
    const ft = joint(side + 'Foot', kn, 0, -SHIN, 0);
    const boot = mesh(new THREE.BoxGeometry(0.095, 0.08, 0.23), mats.dark, 0, -0.01, 0.045);
    ft.add(boot);
    const toe = mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.095, 8, 1, false, 0, Math.PI), mats.dark, 0, -0.03, 0.16);
    toe.rotation.z = Math.PI / 2; toe.rotation.y = Math.PI / 2; ft.add(toe);
  };
  leg('l'); leg('r');

  // 后摆（随髋，不随腿）
  const tail = mesh(new THREE.BoxGeometry(0.22, 0.42, 0.012), mats.robe, 0, -0.27, -0.13);
  tail.rotation.x = 0.12; hips.add(tail); J._tail = tail;

  // ---- 披风 ----
  // 确定性规则：魁梧的加披风；披发（'long'）的也加一块，身形瘦的配长披风好看
  const hasCape = build === 'burly' || hairStyle === 'long';
  let capeLinks = null;
  if (hasCape) {
    // 挂在 chest 后侧、脖子根附近，三段链条逐段下垂；总长和袍摆齐，不拖地
    const SEG = 0.15, N = 3;
    const w0 = 0.2 * B.shoulder, w1 = 0.34 * B.shoulder;
    capeLinks = [];
    let parent = chest;
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      // 上窄下宽的梯形布片。用薄盒子而不是平面：描边是反向外壳，单面片会漏出一个错位的墨影
      const g = new THREE.BoxGeometry(1, SEG, 0.014, 1, 1, 1);
      const pos = g.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        const yy = pos.getY(k);          // -SEG/2 .. +SEG/2
        const ww = w0 + (w1 - w0) * (yy > 0 ? t0 : t1);
        pos.setX(k, pos.getX(k) * ww);
        pos.setY(k, yy - SEG / 2);       // 从关节原点向下延伸，和 limbGeo 一致
      }
      g.computeVertexNormals();
      // 顶点动过，包围盒/包围球重建，否则视锥剔除和描边粗细都会算错
      g.computeBoundingBox(); g.computeBoundingSphere();
      const seg = mesh(g, mats.cape, 0, i === 0 ? 0.16 : 0, i === 0 ? -0.13 * B.chest : 0);
      // 布片自身稍向后仰（rx > 0 底端向后），第一段贴住背，后面几段再多垂一点
      seg.rotation.x = i === 0 ? 0.11 : 0.05;
      parent.add(seg);
      // 记进 J：look.js 的描边会把“关节表里的网格”单独挂描边，跟着布料一起摆；不进表就会被烘进躯干描边里错位
      J['_cape' + i] = seg;
      capeLinks.push(seg);
      parent = seg;
    }
    // 金属扣：把布片和衣领连起来
    const clasp = mesh(new THREE.BoxGeometry(w0 * 1.1, 0.03, 0.02), mats.trim, 0, 0.17, -0.1 * B.chest);
    chest.add(clasp);
  }

  // ---- 武器 ----
  let weaponParts = [];
  let weaponSegs = [];   // [{ hand, base, tip }]
  let currentWeapon = null;
  const wMats = [mats.steel, mats.wood, mats.gold, mats.tassel, mats.grip];
  function clearWeapon() {
    for (const p of weaponParts) {
      p.parent && p.parent.remove(p);
      // 旧兵器的几何体每把都是新建的（描边插件还会在下面挂描边网格），不释放的话每换一次兵器漏 7–8 个，久了占满显存
      p.traverse(o => { if (o.geometry && !geoCacheHas(o.geometry)) o.geometry.dispose(); });
    }
    weaponParts = []; weaponSegs = [];
  }
  function setWeapon(id) {
    if (id === currentWeapon) return;
    currentWeapon = id;
    clearWeapon();
    const attach = (handName, built, mirror = false) => {
      const g = new THREE.Group();
      g.position.set(0, -0.06, 0.0);
      for (const p of built.parts) g.add(p);
      if (mirror) g.scale.x = -1;
      J[handName].add(g);
      weaponParts.push(g);
      if (built.segs) for (const [b, t] of built.segs) weaponSegs.push({ obj: g, base: b, tip: t });
    };
    if (id === 'daggers') {
      attach('rHand', buildWeapon('daggers', mats));
      attach('lHand', buildWeapon('daggers', mats), true);
    } else if (id === 'fists') {
      const r = buildWeapon('fists', mats), l = buildWeapon('fists', mats);
      attach('rHand', r); attach('lHand', l, true);
      // 拳：前臂到拳头
      weaponSegs.push({ obj: J.rElbow, base: new THREE.Vector3(0, -0.12, 0), tip: new THREE.Vector3(0, -0.36, 0) });
      weaponSegs.push({ obj: J.lElbow, base: new THREE.Vector3(0, -0.12, 0), tip: new THREE.Vector3(0, -0.36, 0) });
      // 腿踢：小腿到脚
      weaponSegs.push({ obj: J.rKnee, base: new THREE.Vector3(0, -0.15, 0), tip: new THREE.Vector3(0, -0.48, 0.1) });
      weaponSegs.push({ obj: J.lKnee, base: new THREE.Vector3(0, -0.15, 0), tip: new THREE.Vector3(0, -0.48, 0.1) });
    } else {
      attach('rHand', buildWeapon(id, mats));
    }
  }

  const _out = [];
  function weaponSegments() {
    root.updateMatrixWorld(true);
    _out.length = 0;
    for (const s of weaponSegs) {
      _out.push({ base: s.base.clone().applyMatrix4(s.obj.matrixWorld), tip: s.tip.clone().applyMatrix4(s.obj.matrixWorld) });
    }
    return _out;
  }

  // ---- 姿势 ----
  const jointList = JOINTS.map(n => J[n]);
  let clothT = 0;
  // 受击侧倒：世界方向的攻击来向 → 本地 lean/twist，约 0.25 秒衰减回 0
  // dirX/dirZ 是攻击者指向受击者的世界方向（和 receiveHit 里的 dir 同义）
  const hitFx = { lean: 0, twist: 0, lat: 0, t0: -1e9 };
  const HIT_DECAY = 250;   // 毫秒：用时间而不是帧数，低帧率下也是 0.25 秒回正
  function hit(dirX, dirZ, heavy) {
    const L = Math.hypot(dirX, dirZ);
    if (L < 1e-6) return;
    const dx = dirX / L, dz = dirZ / L;
    // 转到角色本地：root 绕 Y 转了 ry，本地 +Z 是正面，逆旋转即可
    const ry = root.rotation.y || 0;
    const c = Math.cos(ry), s = Math.sin(ry);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const k = heavy ? 1.6 : 1;
    // 前后：dir 是“攻击者→受击者”，从正面打来时 lz 为负，人往后仰（rx < 0）；背后打来 lz 为正，往前扑
    hitFx.lean = clamp(lz * 0.34 * k, -0.4, 0.4);
    // 左右：从左边（本地 +X）打来，左肩被推向后 → 上身跟着向左扭（ry > 0），重心往右让
    hitFx.twist = clamp(-lx * 0.3 * k, -0.36, 0.36);
    hitFx.lat = clamp(-lx * 0.22 * k, -0.26, 0.26);
    hitFx.t0 = performance.now();
  }
  // 披风用的运动量：速度、转向速率、是否腾空，fighter 每帧写一次
  const loco = { spd: 0, turn: 0, air: 0 };
  function setLocomotion(speed, turn, airborne) {
    loco.spd = speed || 0;
    loco.turn = turn || 0;
    loco.air = airborne ? 1 : 0;
  }
  function applyPose(pose) {
    pose = pose || {};
    for (let i = 0; i < JOINTS.length; i++) {
      const r = pose[JOINTS[i]];
      const o = jointList[i];
      if (r) o.rotation.set(r[0] || 0, r[1] || 0, r[2] || 0);
      else o.rotation.set(0, 0, 0);
    }
    hips.position.y = HIP_HEIGHT + (pose.rootY || 0);
    hips.position.z = pose.rootZ || 0;
    if (pose.lean) spine.rotation.x += pose.lean;
    // 受击侧倒：叠加在招式姿势上，不覆盖（0.25 秒内从 1 衰减到 0，二次曲线收得更自然）
    const e = Math.max(0, 1 - (performance.now() - hitFx.t0) / HIT_DECAY);
    if (e > 0.001) {
      const k = e * e;
      spine.rotation.x += hitFx.lean * k;
      chest.rotation.x += hitFx.lean * 0.45 * k;
      spine.rotation.y += hitFx.twist * 0.6 * k;
      chest.rotation.y += hitFx.twist * 0.4 * k;
      spine.rotation.z += hitFx.lat * k;
      head.rotation.x += hitFx.lean * 0.3 * k;   // 头比躯干甩得更开，和 hitLight/hitHeavy 动画一致
      head.rotation.z += hitFx.lat * 0.5 * k;
    }
    // 布料二次动作：后摆、腰带、发带随大腿和身体运动轻微摆动
    clothT += 0.016;
    const legSwing = (J.lHip.rotation.x + J.rHip.rotation.x) * 0.5;
    J._tail.rotation.x = 0.12 + Math.max(0, -legSwing) * 0.6 + Math.max(0, -J.lHip.rotation.x, -J.rHip.rotation.x) * 0.35;
    J._sash.rotation.x = 0.1 + Math.sin(clothT * 5) * 0.06 - legSwing * 0.4;
    if (J._ribbon) J._ribbon.rotation.x = 0.35 + Math.sin(clothT * 4.3) * 0.08 + Math.max(0, spine.rotation.x) * 0.5;
    // 披风：三段链式摆动。前段跟躯干前倾和跑动俯仰，后段带相位差追着摆
    if (capeLinks) {
      const lean = spine.rotation.x + chest.rotation.x;
      const spd = loco.spd, turn = loco.turn;
      for (let i = 0; i < capeLinks.length; i++) {
        const seg = capeLinks[i];
        const ph = clothT * (3.4 + spd * 0.5) - i * 0.7;
        const base = i === 0 ? 0.11 : 0.05;              // 静止时贴背下垂
        const back = Math.max(0, lean) * (i === 0 ? 0.9 : 0.35);   // 前倾被甩起来
        const run = spd * (i === 0 ? 0.075 : 0.045);     // 跑动整体后飘
        const wave = Math.sin(ph) * (0.03 + spd * 0.012 + loco.air * 0.05) * (i + 1) * 0.5;
        // 限幅：第一段贴背不能翻到身前，后段松一点
        seg.rotation.x = clamp(base + back + run + wave, -0.25, i === 0 ? 0.7 : 0.9);
        // 转向甩动 + 一点自然的左右摆，两轴都限幅防穿模
        seg.rotation.y = clamp(Math.sin(clothT * 2.1 + i * 0.9) * 0.06 + turn * (i === 0 ? 0.5 : 0.3), -0.35, 0.35);
      }
    }
  }

  function setFlash(a) {
    a = Math.max(0, Math.min(1, a || 0));
    for (const m of matList) {
      if (!m.emissive) continue;
      if (a <= 0.001) m.emissive.copy(m.userData.baseEmissive);
      else m.emissive.setRGB(a, a * 0.92, a * 0.85);
    }
  }
  function setOpacity(a) {
    for (const m of matList) {
      const tr = a < 0.999;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = a;
      m.depthWrite = !tr;
    }
  }
  function dispose() {
    root.parent && root.parent.remove(root);
    root.traverse(o => { if (o.geometry && !geoCacheHas(o.geometry)) o.geometry.dispose(); });
    for (const m of matList) { if (m.map) m.map.dispose(); m.dispose(); }
  }

  applyPose({});
  return { root, joints: J, build, setWeapon, weaponSegments, applyPose, hit, setLocomotion, setFlash, setOpacity, dispose, materials: mats, weaponMaterials: wMats };
}

function geoCacheHas(g) {
  for (const v of geoCache.values()) if (v === g) return true;
  return false;
}
