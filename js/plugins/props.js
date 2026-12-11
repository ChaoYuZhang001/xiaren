// 可破坏场景道具插件：每张地图在地面摆一批石灯、酒坛、木箱、雪堆/竹筒。
// 兵器从旁边扫过（或角色高速撞上去）就会被扫碎：碎片走简单抛体 + 弹地，扬尘、火花、木屑，
// 碎裂时对附近站着的对手也有少量伤害（连人带道具一起扫最爽）。
// 全部在插件里完成，不改 main.js、不改地图文件：位置按地图 id 从一张表里取，
// 高度用 world.groundAt 贴地，碰撞体不注册进 world.colliders，不影响移动和镜头。

const MAX_PER_MAP = 14;
const BREAK_R = 0.62;        // 兵器扫过时的判定半径（米）
const SHOVE_R = 0.9;         // 角色高速冲撞的判定半径
const SHOVE_SPD = 5.6;       // 撞碎的移动速度阈值
const DEBRIS_LIFE = 2.6;
const SPLASH_DMG = 6;        // 碎裂溅伤
const SPLASH_R = 2.2;

// 打碎后掉什么。掉率按道具体量走：酒坛最容易出东西（本来就装着酒），
// 石灯/树桩是实心的，什么都没有。掉出来的东西走 WeaponPickups.spawnAt()，
// 是 dynamic + oneShot 项，不进 pickState()，纯本地表现。
//   health  红团    weight 越大越常见
//   toxic   青团（有毒）
//   weapon  随机兵器
const DROP = {
  jar:    [{ kind: 'health', p: 0.34 }, { kind: 'toxic', p: 0.10 }, { kind: 'weapon', p: 0.16 }],
  barrel: [{ kind: 'health', p: 0.26 }, { kind: 'toxic', p: 0.08 }, { kind: 'weapon', p: 0.14 }],
  crate:  [{ kind: 'weapon', p: 0.22 }, { kind: 'health', p: 0.12 }],
  snow:   [{ kind: 'health', p: 0.08 }],
};

// 地图 × 道具类型
// kind: jar 酒坛 / crate 木箱 / lamp 石灯 / barrel 木桶 / stump 树桩 / snow 雪堆
const PLACE = {
  temple: [
    ['jar', -7.2, 3.4], ['jar', -6.1, 4.2], ['jar', 7.4, 3.0], ['jar', 8.3, 3.9],
    ['crate', -9.0, 8.6], ['crate', -8.2, 9.3], ['crate', -8.8, 10.1],
    ['jar', 9.2, -7.4], ['jar', 10.0, -8.1], ['crate', 6.8, 12.4],
    ['barrel', -11.2, -6.0], ['barrel', -10.4, -6.7], ['jar', -3.6, 14.2], ['jar', 2.2, 13.4],
  ],
  bamboo: [
    ['stump', -6.0, 6.2], ['stump', 7.2, -4.8], ['stump', -9.4, -8.2],
    ['jar', 5.0, 8.0], ['jar', 5.8, 8.6], ['crate', -7.6, 11.0], ['crate', -6.9, 11.7],
    ['barrel', 9.2, 5.4], ['barrel', 10.0, 6.0], ['jar', -2.4, -11.0],
    ['stump', 11.4, 10.2], ['crate', 3.4, -9.6], ['jar', 0.8, 15.2], ['stump', -12.2, 2.4],
  ],
  snow: [
    ['snow', -6.4, 5.0], ['snow', 6.8, 4.2], ['snow', -8.0, -6.6], ['snow', 8.6, -7.2],
    ['snow', 2.4, 10.4], ['snow', -2.0, 11.2], ['snow', 10.2, 2.0], ['snow', -10.8, 1.2],
    ['crate', -5.0, -9.4], ['crate', -4.2, -10.1], ['jar', 5.6, -11.2], ['snow', 0.0, -12.6],
  ],
  town: [
    ['barrel', -6.4, 4.2], ['barrel', -5.6, 4.9], ['crate', 6.2, 5.6], ['crate', 7.0, 6.3],
    ['crate', 6.0, 7.0], ['jar', -8.4, -6.0], ['jar', -7.6, -6.8], ['jar', 8.8, -5.2],
    ['barrel', 9.6, 9.0], ['crate', -4.0, 10.8], ['jar', 3.2, -10.4], ['barrel', -9.8, 8.4],
  ],
  maple: [
    ['stump', -5.8, 6.8], ['stump', 7.6, 5.2], ['stump', -9.2, -7.4],
    ['jar', 4.6, 9.4], ['jar', 5.4, 10.0], ['crate', -7.4, 11.6],
    ['barrel', 10.4, 6.6], ['jar', -3.0, -10.2], ['crate', 8.2, -9.2], ['stump', 12.0, -3.4],
  ],
};

export default function (api) {
  const THREE = api.THREE;
  const scene = api.scene;
  const G = api.G;
  const fx = api.fx;
  const world = () => G.world;

  // ---- 材质（共享，不为每个道具新建）----
  const M = {
    clay: new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.85 }),
    clayDark: new THREE.MeshStandardMaterial({ color: 0x5f3d28, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4a3320, roughness: 0.85 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x3c3a38, roughness: 0.6, metalness: 0.4 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8e8b84, roughness: 0.95 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x67645e, roughness: 0.95 }),
    paper: new THREE.MeshStandardMaterial({ color: 0xf0d9a8, roughness: 0.7, emissive: 0xffb45a, emissiveIntensity: 0.55 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf2f6fb, roughness: 0.9 }),
    bamboo: new THREE.MeshStandardMaterial({ color: 0x8fa05a, roughness: 0.8 }),
    plum: new THREE.MeshStandardMaterial({ color: 0x8e3a2c, roughness: 0.75 }),
  };
  const debrisMats = [M.clay, M.clayDark, M.wood, M.woodDark, M.stone, M.stoneDark, M.snow, M.bamboo, M.plum];

  // ---- 道具外形（每种一个 builder，返回 Group；原点在底部中心）----
  const build = {
    jar(g) {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 9), M.clay);
      body.scale.set(1, 1.22, 1); body.position.y = 0.30; g.add(body);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 0.12, 10), M.clayDark);
      neck.position.y = 0.60; g.add(neck);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.018, 5, 12), M.clayDark);
      rim.rotation.x = Math.PI / 2; rim.position.y = 0.66; g.add(rim);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.015, 4, 14), M.plum);
      band.rotation.x = Math.PI / 2; band.position.y = 0.34; g.add(band);
      g.userData.h = 0.66; g.userData.w = 0.52;
      return g;
    },
    crate(g) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.56), M.wood);
      box.position.y = 0.28; g.add(box);
      for (const [ax, p] of [['x', 0.285], ['x', -0.285], ['z', 0.285], ['z', -0.285]]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(ax === 'x' ? 0.02 : 0.58, 0.055, ax === 'x' ? 0.58 : 0.02), M.woodDark);
        rail.position.set(ax === 'x' ? p : 0, 0.10, ax === 'z' ? p : 0); g.add(rail);
        const rail2 = rail.clone(); rail2.position.y = 0.46; g.add(rail2);
      }
      g.userData.h = 0.56; g.userData.w = 0.58;
      return g;
    },
    lamp(g) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.26, 0.16, 8), M.stoneDark);
      base.position.y = 0.08; g.add(base);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.52, 8), M.stone);
      post.position.y = 0.42; g.add(post);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.28, 0.30), M.stone);
      box.position.y = 0.82; g.add(box);
      const lit = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.16, 0.20), M.paper);
      lit.position.y = 0.82; g.add(lit);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.18, 6), M.stoneDark);
      roof.position.y = 1.04; g.add(roof);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), M.stone);
      cap.position.y = 1.16; g.add(cap);
      g.userData.h = 1.18; g.userData.w = 0.6;
      return g;
    },
    barrel(g) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.56, 12), M.wood);
      body.position.y = 0.28; g.add(body);
      const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.30, 12), M.wood);
      belly.position.y = 0.28; g.add(belly);
      for (const y of [0.09, 0.47]) {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.016, 4, 14), M.iron);
        hoop.rotation.x = Math.PI / 2; hoop.position.y = y; g.add(hoop);
      }
      g.userData.h = 0.56; g.userData.w = 0.56;
      return g;
    },
    stump(g) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.46, 9), M.woodDark);
      trunk.position.y = 0.23; g.add(trunk);
      const rings = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.02, 9), M.wood);
      rings.position.y = 0.47; g.add(rings);
      const shoot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 6), M.bamboo);
      shoot.position.set(0.10, 0.62, -0.04); shoot.rotation.z = -0.35; g.add(shoot);
      g.userData.h = 0.48; g.userData.w = 0.62;
      return g;
    },
    snow(g) {
      const pile = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.snow);
      pile.scale.set(1.0, 0.62, 0.9); g.add(pile);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.26, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow);
      top.scale.set(1, 0.8, 0.85); top.position.set(0.10, 0.24, -0.06); g.add(top);
      g.userData.h = 0.5; g.userData.w = 0.86;
      return g;
    },
  };

  // 每种道具破碎时的主色、环色、碎片数量，以及特效尺度
  // （fx.burst 的光团固定 3.2m、fx.ring 按给定半径铺开，碎个小酒坛不能按爆大招的力度打）
  const LOOK = {
    jar: { col: 0xb08a66, ring: 0xd8b58a, n: 9, rad: 0.42, dust: 0.5 },
    crate: { col: 0x9a7048, ring: 0xc9a06a, n: 10, rad: 0.45, dust: 0.55 },
    lamp: { col: 0xa9a49b, ring: 0xd8d2c4, n: 9, rad: 0.62, dust: 0.6, spark: true },
    barrel: { col: 0x9a7048, ring: 0xc9a06a, n: 10, rad: 0.48, dust: 0.6 },
    stump: { col: 0x7a5530, ring: 0xa8834c, n: 8, rad: 0.5, dust: 0.65 },
    snow: { col: 0xe6eef8, ring: 0xffffff, n: 12, rad: 0.7, dust: 0.85 },
  };

  const S = {
    props: [], debris: [], mapId: null, built: false,
    geoCache: new Map(), // 碎片几何（单位立方体共享，用 scale 变形）
  };

  let unitBox = null;
  function boxGeo() {
    if (!unitBox) unitBox = new THREE.BoxGeometry(1, 1, 1);
    return unitBox;
  }

  function clear() {
    for (const p of S.props) { p.node && p.node.parent && p.node.parent.remove(p.node); }
    for (const d of S.debris) { d.mesh && d.mesh.parent && d.mesh.parent.remove(d.mesh); }
    // group 本身也要从场景里摘掉：只删子节点会留下一个空的 'breakables' 壳，
    // 下次 spawnProps 再 add 一个同名 group，getObjectByName 就会先撞上那个空壳
    if (S.group && S.group.parent) S.group.parent.remove(S.group);
    S.group = null;
    S.props = []; S.debris = []; S.built = false; S.mapId = null;
  }

  function spawnProps() {
    const w = world();
    if (!w) return;
    const id = w.id || G.mapId;
    if (S.built && S.mapId === id) return;
    clear();
    S.mapId = id;
    const list = PLACE[id] || PLACE.temple;
    const gAt = typeof w.groundAt === 'function' ? w.groundAt : () => 0;
    const group = new THREE.Group();
    group.name = 'breakables';
    let n = 0;
    for (const [kind, x, z] of list) {
      if (n >= MAX_PER_MAP) break;
      const b = build[kind];
      if (!b) continue;
      const node = new THREE.Group();
      b(node);
      const y = gAt(x, z, 40) || 0;
      node.position.set(x, y, z);
      node.rotation.y = (x * 7.13 + z * 3.71) % 6.283;  // 稳定但看起来随机的朝向
      group.add(node);
      S.props.push({
        kind, x, y, z, node,
        h: node.userData.h || 0.6, wRad: (node.userData.w || 0.5) / 2,
        alive: true,
      });
      n++;
    }
    // 阴影只给大的道具，省 draw call
    group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(group);
    S.group = group;
    S.built = true;
  }

  // ---- 碎片 ----
  const _v = new THREE.Vector3();
  function shard(p, kind, dir) {
    const look = LOOK[kind] || LOOK.crate;
    const cnt = look.n;
    for (let i = 0; i < cnt; i++) {
      const mat = debrisMats[(i * 3 + p.x * 7 + p.z * 5 | 0) % debrisMats.length];
      const mesh = new THREE.Mesh(boxGeo(), mat);
      const s = 0.05 + Math.random() * 0.10;
      mesh.scale.set(s * (0.6 + Math.random()), s * (0.5 + Math.random() * 0.8), s * (0.6 + Math.random()));
      const a = Math.random() * Math.PI * 2;
      const sp = 1.0 + Math.random() * 2.4;
      mesh.position.set(p.x + Math.cos(a) * 0.12, p.y + p.h * (0.25 + Math.random() * 0.6), p.z + Math.sin(a) * 0.12);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      mesh.castShadow = false;
      scene.add(mesh);
      const out = dir || { x: Math.cos(a), z: Math.sin(a) };
      S.debris.push({
        mesh,
        vx: (out.x * 0.55 + Math.cos(a) * 0.45) * sp,
        vy: 1.4 + Math.random() * 2.6,
        vz: (out.z * 0.55 + Math.sin(a) * 0.45) * sp,
        rx: (Math.random() - 0.5) * 14, ry: (Math.random() - 0.5) * 14, rz: (Math.random() - 0.5) * 14,
        t: 0, life: DEBRIS_LIFE * (0.7 + Math.random() * 0.5), grounded: false,
      });
    }
  }

  // 打碎坛子/木桶后掉一个拾取物：走 WeaponPickups.spawnAt 建 dynamic 项，
  // 给一个向上的初速做抛物线，落地后就是正常的可拾取物，30 秒后自行消失。
  function dropFrom(p) {
    const table = DROP[p.kind];
    if (!table || !G.pickups) return;
    let r = Math.random(), pick = null;
    for (const e of table) { if ((r -= e.p) <= 0) { pick = e; break; } }
    if (!pick) return;
    let kind = pick.kind, toxic = false;
    if (kind === 'weapon' && (!api.WIDS || !api.WIDS.length)) kind = 'health';
    if (kind === 'toxic') { kind = 'health'; toxic = true; }
    const at = new THREE.Vector3(p.x, p.y + p.h * 0.6, p.z);
    const it = G.pickups.spawnAt(kind, at, { toxic });
    // 往碎裂方向弹出去一点，别跟碎片堆在同一个点上
    const a = Math.random() * Math.PI * 2;
    it.vx = Math.cos(a) * (1.4 + Math.random() * 1.2);
    it.vz = Math.sin(a) * (1.4 + Math.random() * 1.2);
    it.vy = 3.2 + Math.random() * 1.4;
    it.grounded = false;
    it.bornT = 0;
  }

  function breakProp(p, dir, power) {
    if (!p.alive) return;
    p.alive = false;
    const look = LOOK[p.kind] || LOOK.crate;
    const at = new THREE.Vector3(p.x, p.y + p.h * 0.55, p.z);
    // 声音：就近合成一次（走 main 的 ctx.sfx 拿不到，直接用 api.audio）
    try {
      const a = api.audio;
      if (a && a.play) {
        const d = G.player ? G.player.pos.distanceTo(at) : 20;
        const vol = Math.max(0, 1.1 - d / 26);
        if (vol > 0.03) a.play(p.kind === 'snow' ? 'block' : 'guardBreak', { vol: vol * 0.55, pitch: p.kind === 'snow' ? 1.5 : 1.15 + Math.random() * 0.25 });
      }
    } catch (e) { /* */ }
    // 特效：按道具体量给尺度。用 groundRing（贴地、没有竖直立壁）而不是 ring——
    // ring 是给大招的空中冲击波，套在 0.6m 的酒坛上会变成一根罩住人的光筒
    if (look.spark) fx.spark(at, dir ? new THREE.Vector3(dir.x, 0.5, dir.z) : new THREE.Vector3(0, 1, 0), look.ring);
    fx.dust(at, look.dust);
    fx.groundRing(new THREE.Vector3(p.x, p.y, p.z), look.rad, look.ring);
    shard(p, p.kind, dir);
    p.node.parent && p.node.parent.remove(p.node);
    dropFrom(p);
    // 溅伤：附近站着的角色掉一点血。只走 receiveHit（fighter.js 的公开受击入口），
    // 不碰私有字段，挡格、无敌帧、死亡流程都还是原逻辑
    const list = G.fighters || [];
    for (const f of list) {
      if (!f.alive || typeof f.receiveHit !== 'function') continue;
      const d = Math.hypot(f.pos.x - p.x, f.pos.z - p.z);
      if (d > SPLASH_R) continue;
      const k = 1 - d / SPLASH_R;
      const dir = { x: (f.pos.x - p.x) / (d || 1), z: (f.pos.z - p.z) / (d || 1) };
      try {
        const r = f.receiveHit({ dmg: SPLASH_DMG * k, knock: 'light', dir, push: 0.4 }, null);
        if (r && r.killed) api.emit && api.emit('death', f, null, 'splash');
      } catch (e) { /* */ }
    }
  }

  // ---- 命中判定：兵器扫过时 ----
  let scanT = 0;
  function scan(dt) {
    scanT += dt;
    if (scanT < 0.033) return;
    scanT = 0;
    const list = G.fighters || [];
    for (const f of list) {
      if (!f.alive) continue;
      // 兵器只有挥出去才有破坏力：待机/跑动时兵器本来就垂在身前，
      // 不设这个门槛的话人站在坛边不动就把坛子碰碎了
      const spd = Math.hypot(f.vel ? f.vel.x : 0, f.vel ? f.vel.z : 0);
      const bodyHit = spd > SHOVE_SPD;
      const swinging = typeof f.isAttacking === 'function' ? f.isAttacking() : true;
      if (!bodyHit && !swinging) continue;
      let segs = null;
      if (swinging) { try { segs = f.char.weaponSegments(); } catch (e) { segs = null; } }
      if (!Array.isArray(segs)) segs = null;
      if (!bodyHit && (!segs || !segs.length)) continue;
      for (const p of S.props) {
        if (!p.alive) continue;
        const cx = p.x, cz = p.z;
        let hit = false;
        if (bodyHit) {
          const d = Math.hypot(f.pos.x - cx, f.pos.z - cz);
          if (d < p.wRad + SHOVE_R) hit = true;
        }
        if (!hit) {
          // 兵器是线段，道具是竖直的一段柱子（从地面到 h）：按两线段的最近距离判定。
          // 只看中点会漏掉矮的道具（酒坛才 0.66m，兵器扫在胸口高度）
          for (const s of segs) {
            if (segNearAxis(s.base, s.tip, cx, p.y, p.y + p.h, cz, BREAK_R + p.wRad)) { hit = true; break; }
          }
        }
        if (hit) {
          const dx = cx - f.pos.x, dz = cz - f.pos.z;
          const L = Math.hypot(dx, dz) || 1;
          breakProp(p, { x: dx / L, z: dz / L }, 1);
        }
      }
    }
  }
  // 两条线段（世界坐标）最近距离是否小于 r：兵器线段 / 道具竖直轴。先判水平面距离再判高度重叠，够准也够快。
  // 沿兵器线段取几个采样点：只要有一个点落到道具竖轴附近、高度也在柱体范围内，就算扫中。
  // 采样比解析解简单，6 个点对 0.9m 长的兵器误差在 8cm 内，够用。
  const NEAR_N = 6;
  function segNearAxis(a, b, ax, y0, y1, az, r) {
    const r2 = r * r;
    for (let i = 0; i <= NEAR_N; i++) {
      const t = i / NEAR_N;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      if (y < y0 - 0.22 || y > y1 + 0.22) continue;
      const dx = x - ax, dz = z - az;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  // ---- 碎片物理 ----
  function updateDebris(dt) {
    const w = world();
    if (!S.debris.length) return;
    const gAt = w && typeof w.groundAt === 'function' ? w.groundAt : () => 0;
    for (let i = S.debris.length - 1; i >= 0; i--) {
      const d = S.debris[i];
      d.t += dt;
      d.vy -= 16 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      const gy = gAt(d.mesh.position.x, d.mesh.position.z, 60) || 0;
      if (d.mesh.position.y < gy + 0.03) {
        d.mesh.position.y = gy + 0.03;
        if (!d.grounded) {
          fx.dust(d.mesh.position, 0.25);
          d.grounded = true;
        }
        d.vy *= -0.32;
        d.vx *= 0.62; d.vz *= 0.62;
        d.rx *= 0.5; d.ry *= 0.5; d.rz *= 0.5;
        if (Math.abs(d.vy) < 0.4) { d.vy = 0; d.vx *= 0.7; d.vz *= 0.7; }
      }
      if (d.t > d.life || d.mesh.position.y < (w && w.killY ? w.killY : -40)) {
        d.mesh.parent && d.mesh.parent.remove(d.mesh);
        S.debris.splice(i, 1);
      }
    }
  }

  // 调试句柄：控制台/测试可以直接调 scan、breakProp 查问题，不影响正常运行
  api.propsDebug = { S, scan, breakProp, spawnProps, segNearAxis };

  return {
    worldWillChange() { clear(); },
    worldChanged() { spawnProps(); },
    // 开局把道具整个重建：同一张图 world 会复用，上一局打碎的坛子不该还是碎的
    matchStart() { clear(); spawnProps(); },
    update(dt) {
      if (!S.built) spawnProps();
      if (!G.running || G.mode === 'attract') return;
      scan(dt);
      updateDebris(dt);
    },
    // 提供调试/外部查询
    _props: S,
  };
}
