// 战斗角色：状态机、连招、受击、气、物理、动画混合；外加地上的武器拾取点。
import * as THREE from 'three';
import * as CH from './character.js';
import * as M from './moves.js';

export const GRAVITY = 22, JUMP_V = 8.5, WALK = 4.2, RUN = 6.5, BLOCK_WALK = 1.8;
const BODY_R = 0.4, PUSH_R = 0.45, HIT_R = 0.45;
const DODGE_DUR = 0.5, DODGE_SPEED = 9.5, IFRAME0 = 0.05, IFRAME1 = 0.35;
const PARRY_WIN = 0.15;
const BUF_T = 0.22;
// 轻功（A3）：土狼时间、二段跳、贴墙滑落、蹬墙反弹
const COYOTE_T = 0.12;          // 走出边缘后还能起跳的宽限
const AIR_JUMP_V = JUMP_V * 0.88;
const WALL_SLIDE_SPEED = 2.4;  // 贴墙时的下落速度上限
const WALL_JUMP_OUT = 6.5;     // 蹬墙的水平弹开速度
const WALL_JUMP_UP = JUMP_V * 1.05;
const WALL_STICK = 0.16;       // 贴墙窗口：每帧贴到墙就续期，离开墙 0.16s 后失效
const TOUCH = BODY_R + 0.1;    // 贴墙容差：身体表面离墙这么近就算贴着
// 双武器（B2）
const SWAP_CD = 0.25;          // 切武器冷却，期间不能出招（防止"切武器取消后摇"变成无敌）
const SWAP_ANIM_MIN = 0.5;     // 两次重建武器模型的最短间隔，给 GC 留点余地

export const ROBES = [
  { name: '青衫', primary: 0x2f5d62, secondary: 0xd9cfb4 },
  { name: '玄墨', primary: 0x1d1f24, secondary: 0xb08d57 },
  { name: '朱砂', primary: 0x9b2226, secondary: 0x2b2b2b },
  { name: '月白', primary: 0xdfe3e6, secondary: 0x4a6fa5 },
  { name: '竹翠', primary: 0x4f7942, secondary: 0xe9dcc0 },
  { name: '绛紫', primary: 0x5e3a6e, secondary: 0xc9a227 },
  { name: '赭石', primary: 0x8b5a2b, secondary: 0x2e2a24 },
  { name: '霜蓝', primary: 0x3b5f8a, secondary: 0xf0e6d2 },
];

const _top = new THREE.Vector3();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
const nowS = () => performance.now() / 1000;
const _warned = new Set();
function warnOnce(kind, f) {
  if (_warned.has(kind)) return;
  _warned.add(kind);
  console.warn('[fighter] 已自动修复异常状态 ' + kind, { name: f.name, state: f.state, move: f.moveId, anim: f.animKey });
}

function weaponInfo(w) { return (M.WEAPONS && M.WEAPONS[w]) || { id: w, name: w, speed: 1, reach: 1.4, dmgMul: 1, color: 0xffffff }; }
export function weaponName(w) { return weaponInfo(w).name || w; }
function anim(name) { return M.ANIMS ? M.ANIMS[name] : null; }
function animFor(fn, name, w) {
  try { if (typeof M[fn] === 'function') { const a = M[fn](w); if (a) return a; } } catch (e) { /* ignore */ }
  return anim(name);
}
function sampleAnim(a, t) {
  if (!a || !a.frames || !a.frames.length) return {};
  const dur = a.dur || (a.frames[a.frames.length - 1].t) || 1;
  if (a.loop) return M.samplePose(a.frames, ((t % dur) + dur) % dur, true);
  return M.samplePose(a.frames, clamp(t, 0, dur), false);
}
function blend(a, b, w) {
  if (w <= 0.001) return a;
  if (w >= 0.999) return b;
  return M.blendPose(a, b, w);
}
// 插件注册的额外招式（指令技等）：EXTRA_MOVES[weapon][id] = Move
export const EXTRA_MOVES = {};
export function getMove(w, id) {
  const t = M.MOVES && M.MOVES[w];
  return (t && t[id]) || (EXTRA_MOVES[w] && EXTRA_MOVES[w][id]) || null;
}

// 线段-线段最近距离
function segSegDist(p1, q1, p2, q2) {
  const d1 = _v1.subVectors(q1, p1), d2 = _v2.subVectors(q2, p2), r = _v3.subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
  let s, t;
  if (a <= 1e-8 && e <= 1e-8) return p1.distanceTo(p2);
  if (a <= 1e-8) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1.dot(r);
    if (e <= 1e-8) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1.dot(d2), den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const cx = p1.x + d1.x * s - (p2.x + d2.x * t), cy = p1.y + d1.y * s - (p2.y + d2.y * t), cz = p1.z + d1.z * s - (p2.z + d2.z * t);
  return Math.sqrt(cx * cx + cy * cy + cz * cz);
}

let _uid = 0;

// 把身体（半径 BODY_R 的竖直圆柱，脚底以上 0.25–1.7 米）推出碰撞盒，并限制在地图边界内。
// fromX/fromZ 是这次移动前的位置：中心已经进了盒子时，从进来的那一面推出去，不会被推到墙对面。
// vel 不为空时去掉朝墙的速度分量。
// 返回 { hit, push, nx, nz }：hit 是被推动过，push 是水平推出量，nx/nz 是墙面法线
// （指向"离开墙"的方向）。没穿进去但已经贴到墙的，也会给法线但 push 为 0——蹬墙判定要靠它：
// 人贴着墙不动时不可能每帧都穿进墙里，只认穿透量的话贴墙一瞬间就被判成离墙了。
// 所有 return 路径都给对象，调用方忽略返回值也不报错。
function resolveWorld(p, vel, world, fromX, fromZ) {
  const cols = world.colliders || [];
  const ox = p.x, oz = p.z, y0 = p.y + 0.25, y1 = p.y + 1.7;
  let nx0 = 0, nz0 = 0, push = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < cols.length; i++) {
      const b = cols[i];
      if (b.max.y <= y0 || b.min.y >= y1) continue;
      if (p.x < b.min.x - BODY_R || p.x > b.max.x + BODY_R || p.z < b.min.z - BODY_R || p.z > b.max.z + BODY_R) continue;
      const dx = p.x - clamp(p.x, b.min.x, b.max.x), dz = p.z - clamp(p.z, b.min.z, b.max.z), d2 = dx * dx + dz * dz;
      let nx = 0, nz = 0;
      if (d2 > 1e-8) {
        if (d2 >= BODY_R * BODY_R) continue;
        const d = Math.sqrt(d2);
        nx = dx / d; nz = dz / d;
        p.x += nx * (BODY_R - d); p.z += nz * (BODY_R - d);
        push = Math.max(push, BODY_R - d); nx0 = nx; nz0 = nz;
      } else {
        // 中心在盒子里：沿移动线段找进来的那一面；找不到（本来就在里面）再沿最短轴推出
        let side = -1;
        if (fromX != null) {
          const mx = p.x - fromX, mz = p.z - fromZ;
          let best = -Infinity;
          if (fromX <= b.min.x && mx > 1e-9) { const t = (b.min.x - fromX) / mx; if (t > best) { best = t; side = 0; } }
          if (fromX >= b.max.x && mx < -1e-9) { const t = (b.max.x - fromX) / mx; if (t > best) { best = t; side = 1; } }
          if (fromZ <= b.min.z && mz > 1e-9) { const t = (b.min.z - fromZ) / mz; if (t > best) { best = t; side = 2; } }
          if (fromZ >= b.max.z && mz < -1e-9) { const t = (b.max.z - fromZ) / mz; if (t > best) { best = t; side = 3; } }
        }
        if (side < 0) {
          const l = p.x - b.min.x, r = b.max.x - p.x, n = p.z - b.min.z, f = b.max.z - p.z, m = Math.min(l, r, n, f);
          side = m === l ? 0 : m === r ? 1 : m === n ? 2 : 3;
        }
        if (side === 0) { p.x = b.min.x - BODY_R; nx = -1; }
        else if (side === 1) { p.x = b.max.x + BODY_R; nx = 1; }
        else if (side === 2) { p.z = b.min.z - BODY_R; nz = -1; }
        else { p.z = b.max.z + BODY_R; nz = 1; }
        // 中心在盒子里属于"已经进去了"，不是撞墙，这里只记法线不记推出量——
        // 否则卡在墙里的角色会一直被当成贴墙，能无限蹬墙往上爬。
        nx0 = nx; nz0 = nz;
      }
      if (vel) { const vn = vel.x * nx + vel.z * nz; if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; } }
    }
  }
  const bd = world.bounds;
  if (bd) { p.x = clamp(p.x, bd.minX + 0.3, bd.maxX - 0.3); p.z = clamp(p.z, bd.minZ + 0.3, bd.maxZ - 0.3); }
  const dxT = p.x - ox, dzT = p.z - oz;
  return {
    hit: Math.abs(dxT) + Math.abs(dzT) > 1e-6,
    push,
    nx: nx0, nz: nz0,
  };
}

// 贴墙探测（A3）：身体侧面是否紧贴竖直墙面，返回墙法线或 null。
// 为什么不复用 resolveWorld 的返回值：人贴着墙站着时根本不会每帧穿进墙里，resolveWorld 的 push
// 一直是 0，只认穿透量会在贴上去的下一帧就"脱离墙面"。这里单算距离，TOUCH 之内就算贴着。
// 只认竖直面（盒子侧面），不认盒子顶面——站到箱子顶上不该能蹬墙。
function probeWall(p, world) {
  const cols = world.colliders || [];
  const y0 = p.y + 0.35, y1 = p.y + 1.5;   // 躯干高度，脚和头顶都不算
  let bestD = TOUCH, nx = 0, nz = 0;
  for (let i = 0; i < cols.length; i++) {
    const b = cols[i];
    if (b.max.y <= y0 || b.min.y >= y1) continue;   // 墙必须覆盖躯干高度
    if (p.y + 0.1 >= b.max.y) continue;             // 站在/高于这个盒子的顶面：不是墙
    const cx = clamp(p.x, b.min.x, b.max.x), cz = clamp(p.z, b.min.z, b.max.z);
    const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
    if (d <= 1e-6 || d >= bestD) continue;
    bestD = d; nx = dx / d; nz = dz / d;
  }
  if (!nx && !nz) return null;
  return { nx, nz, dist: bestD };
}

export class Fighter {
  constructor(opts) {
    this.id = opts.id || ('f' + (++_uid));
    this.name = opts.name || '无名';
    this.team = opts.team || this.id;
    // 双槽（B2）：主槽必备，副槽可为空。this.weapon 是只读视图，指向当前槽。
    this.slots = [opts.weapon || 'sword', opts.weapon2 || null];
    this.slot = 0;
    this.swapCd = 0;
    this.colors = Object.assign({ primary: 0x2f5d62, secondary: 0xd9cfb4 }, opts.colors || {});
    this.local = opts.local !== false;
    this.isPlayer = !!opts.isPlayer;
    this.isBot = !!opts.isBot;
    this.ctx = opts.ctx || {};
    this.char = CH.createCharacter(this.colors);
    this.root = this.char.root;
    this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.ctx.scene && this.ctx.scene.add(this.root);
    try { this.char.setWeapon(this.weapon); } catch (e) { console.warn('setWeapon', e); }
    this.pos = this.root.position;
    this.ry = 0;
    this.vel = new THREE.Vector3();
    this.vy = 0; this.grounded = true;
    this.maxHp = 100; this.hp = 100; this.qi = 0;
    this.alive = true;
    this.state = 'idle'; this.st = 0;
    this.move = null; this.t = 0;
    this.buf = {}; this.queued = null;
    this.intent = { move: new THREE.Vector3(), block: false };
    this.hitsDone = new Set();
    this.hitStop = 0; this.stunDur = 0; this.heavyStun = false;
    this.spawnProt = 0; this.blockPressAge = 9; this.sinceDodge = 9; this.blockHitT = 0;
    this.airAtkUsed = false; this.flash = 0; this.opacity = 1; this.deadT = 0;
    // 轻功（A3）：空中跳次数、贴墙窗口、墙法线、土狼时间
    this.airJumps = 1; this.wallSlide = 0; this.wallNX = 0; this.wallNZ = 0; this.coyote = 0;
    this.kills = 0; this.deaths = 0; this.dmgDealt = 0; this.combo = 0; this.comboT = 0; this.maxCombo = 0;
    // 连段受击计数（受击方自己的，和上面的 combo 不是一回事）：
    // 1.5 秒没再挨打就归零，用来做连击伤害递减
    this.hitChain = 0; this.hitChainT = 0;
    this.lastAttacker = null; this.lastAttackerT = 0;
    // 动画
    this.idleT = Math.random() * 3; this.runT = 0; this.speed = 0;
    this.animKey = ''; this.animT = 0; this.lastPose = null; this.fromPose = null; this.fadeT = 1; this.fadeDur = 0.1;
    this.trailOn = false; this.auraOn = false; this.sfxDone = new Set();
    // 远端
    this.snaps = []; this.remoteInv = false; this.lastSnapT = 0;
    this.facing = new THREE.Vector3(0, 0, 1);
    this.updatePose(0);
  }

  // ---------- 输入接口（玩家 / AI 共用） ----------
  press(a) {
    this.buf[a] = BUF_T;
    if (a === 'block') this.blockPressAge = 0;
  }
  take(a) { if (this.buf[a] > 0) { delete this.buf[a]; return true; } return false; }
  peek(a) { return this.buf[a] > 0; }

  get weaponInfo() { return weaponInfo(this.weapon); }
  // 双槽（B2）：对外只暴露"当前手上的武器"。写 this.weapon 的旧代码极少，都改成走 setWeapon。
  get weapon() { return this.slots[this.slot] || 'fists'; }
  set weapon(w) { this.slots[this.slot] = w; }
  forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.ry), 0, Math.cos(this.ry)); }
  isAttacking() { return this.state === 'attack' && !!this.move; }
  // 是否处于出招前摇（给 AI 判断防御）
  attackThreat() {
    if (!this.isAttacking()) return null;
    const hits = this.move.hits || [];
    for (const h of hits) if (this.t < h.t1) return { timeToHit: Math.max(0, h.t0 - this.t) / (this.weaponInfo.speed || 1), hit: h };
    return null;
  }
  firstHitT() { const h = this.move && this.move.hits && this.move.hits[0]; return h ? h.t0 : 0.15; }
  isInvulnerable() {
    if (!this.alive) return true;
    if (!this.local) return this.remoteInv;
    if (this.spawnProt > 0) return true;
    if (this.state === 'dodge' && this.st >= IFRAME0 && this.st <= IFRAME1) return true;
    if (this.state === 'getup' || (this.state === 'down' && this.st > 0.15)) return true;
    if (this.state === 'attack' && this.move && this.move.invuln && this.t >= this.move.invuln[0] && this.t <= this.move.invuln[1]) return true;
    return false;
  }
  isBlocking() { return this.state === 'block'; }
  canAct() { return ['idle', 'block', 'land'].includes(this.state); }

  setState(s) { this.state = s; this.st = 0; }

  sfx(name, opts) { this.ctx.sfx && this.ctx.sfx(name, this.pos, opts); }

  setWeapon(w) {
    if (!w || (w === this.weapon && this._wset)) return;
    this.slots[this.slot] = w;
    this._wset = true;
    try { this.char.setWeapon(w); } catch (e) { console.warn('setWeapon', e); }
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.endTrails();
  }

  // 切槽（B2）：另一槽有武器才生效；出招/受击/倒地中不能切，免得用来取消后摇。
  swapSlot() {
    const other = this.slot === 0 ? 1 : 0;
    if (!this.slots[other]) return false;
    if (this.swapCd > 0) return false;
    if (!['idle', 'move', 'land', 'block', 'jump', 'fall'].includes(this.state)) return false;
    this.slot = other;
    this.swapCd = SWAP_CD;
    this.move = null; this.queued = null; this.endTrails();
    try { this.char.setWeapon(this.slots[other]); } catch (e) { console.warn('setWeapon', e); }
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.sfx('pickup', { vol: 0.5, pitch: 1.3 });
    return true;
  }

  // 丢当前槽的武器，返回丢出来的武器 id（null = 没东西可丢）。
  // 主槽不能丢成"空槽"：有副槽就先把副武器提上来，没有就退化成空手（拳）。
  dropSlot() {
    if (!['idle', 'move', 'land'].includes(this.state)) return null;
    const w = this.slots[this.slot];
    if (!w) return null;
    if (this.slot === 0 && !this.slots[1]) {
      this.slots[0] = 'fists';
      this.slot = 0;
    } else if (this.slot === 0) {
      this.slots[0] = this.slots[1]; this.slots[1] = null; this.slot = 0;
    } else {
      this.slots[1] = null; this.slot = 0;
    }
    this.swapCd = SWAP_CD;
    this.move = null; this.queued = null; this.endTrails();
    try { this.char.setWeapon(this.weapon); } catch (e) { console.warn('setWeapon', e); }
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return w;
  }

  // 捡到武器：优先填空的副槽（主槽永远有东西：拳也算），两槽都满就换下当前槽，
  // 返回被换下来的武器 id（没有换下任何东西则 null），由调用方负责掉到地上。
  gainWeapon(w) {
    if (!w) return null;
    if (!this.slots[1]) { this.slots[1] = w; return null; }
    const old = this.slots[this.slot];
    if (old === w) return null;
    this.slots[this.slot] = w;
    try { this.char.setWeapon(w); } catch (e) { console.warn('setWeapon', e); }
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.endTrails();
    return old;
  }

  // ---------- 出招 ----------
  findLockTarget(range = 4, cone = 70 * Math.PI / 180) {
    const list = this.ctx.fighters ? this.ctx.fighters() : [];
    let best = null, bd = 1e9;
    const baseDir = this.intent.move.lengthSq() > 0.04 ? Math.atan2(this.intent.move.x, this.intent.move.z) : this.ry;
    for (const o of list) {
      if (o === this || !o.alive || o.team === this.team) continue;
      const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range || Math.abs(o.pos.y - this.pos.y) > 2.5) continue;
      const ang = Math.abs(wrapA(Math.atan2(dx, dz) - baseDir));
      if (ang > cone) continue;
      const score = d + ang * 1.2;
      if (score < bd) { bd = score; best = o; }
    }
    return best;
  }
  faceToward(o, maxStep = Infinity) {
    const want = Math.atan2(o.pos.x - this.pos.x, o.pos.z - this.pos.z);
    const d = wrapA(want - this.ry);
    this.ry += clamp(d, -maxStep, maxStep);
  }

  startMove(id) {
    // 插件可改写招式（例如搓招指令把 light1 换成指令技）
    if (this.ctx.resolveMove) { const r = this.ctx.resolveMove(this, id); if (r) return this.startMoveObj(r.id, r.move); }
    const mv = getMove(this.weapon, id);
    if (!mv) return false;
    if (mv.qiCost) { if (this.qi < mv.qiCost) return false; this.qi -= mv.qiCost; }
    // 先朝输入方向
    if (this.intent.move.lengthSq() > 0.04) this.ry = Math.atan2(this.intent.move.x, this.intent.move.z);
    this.lockTarget = this.findLockTarget(id === 'special' ? 7 : 4.5);
    if (this.lockTarget) this.faceToward(this.lockTarget);
    this.move = mv; this.moveId = id; this.t = 0;
    this.hitsDone.clear(); this.queued = null; this.sfxDone.clear();
    this.setState('attack');
    if (!mv.air && this.grounded) { this.vel.multiplyScalar(0.3); }
    if (mv.air) this.airAtkUsed = true;
    this.ctx.onMoveStart && this.ctx.onMoveStart(this, mv, id);
    return true;
  }

  // 直接以招式对象出招（指令技等不在 MOVES 表里的招式）
  startMoveObj(id, mv) {
    if (!mv) return false;
    if (mv.qiCost) { if (this.qi < mv.qiCost) return false; this.qi -= mv.qiCost; }
    if (this.intent.move.lengthSq() > 0.04) this.ry = Math.atan2(this.intent.move.x, this.intent.move.z);
    this.lockTarget = this.findLockTarget(mv.qiCost ? 7 : 5);
    if (this.lockTarget) this.faceToward(this.lockTarget);
    this.move = mv; this.moveId = id; this.t = 0;
    this.hitsDone.clear(); this.queued = null; this.sfxDone.clear();
    this.setState('attack');
    if (!mv.air && this.grounded) { this.vel.multiplyScalar(0.3); }
    if (mv.air) this.airAtkUsed = true;
    this.ctx.onMoveStart && this.ctx.onMoveStart(this, mv, id);
    return true;
  }

  startDodge() {
    const m = this.intent.move;
    if (m.lengthSq() > 0.04) this.ry = Math.atan2(m.x, m.z);
    this.dodgeDir = this.forward(new THREE.Vector3());
    this.endTrails();
    this.move = null;
    this.setState('dodge');
    this.sfx('dodge', { vol: 0.7 });
    this.ctx.fx && this.ctx.fx.dust(this.pos.clone().setY(this.pos.y + 0.05), 0.6);
  }

  // ---------- 轻功 ----------
  // 地面起跳。土狼时间在这里处理：状态机进 idle/move/land 分支前已经用 !grounded 拦了一道，
  // 真正"走出边缘 0.12 秒内还能跳"的窗口由 physics 里的 coyote 计时 + 这里的判断共同给出。
  doJump() {
    this.vy = JUMP_V;
    this.grounded = false; this.coyote = 0;
    this.setState('jump');
    this.sfx('jump', { vol: 0.6 });
  }

  // 空中二段跳：脚下一个小气环，音高抬一点，和地面跳区分开
  airTry(world) {
    this.airJumps--;
    this.vy = AIR_JUMP_V;
    this.grounded = false;
    this.setState('jump');
    const fx = this.ctx.fx;
    if (fx) {
      if (fx.ring) fx.ring(this.pos.clone().setY(this.pos.y + 0.1), 0.9, 0xbfe0ff);
      else if (fx.dust) fx.dust(this.pos.clone().setY(this.pos.y + 0.05), 0.6);
    }
    this.sfx('jump', { vol: 0.55, pitch: 1.25 });
  }

  // 蹬墙：沿墙法线弹开，垂直速度略高于普通跳，并把空中跳重置回 1 次
  wallTry(world) {
    const nx = this.wallNX, nz = this.wallNZ;
    if (!nx && !nz) return false;
    this.vy = WALL_JUMP_UP;
    this.grounded = false;
    this.vel.x = nx * WALL_JUMP_OUT;
    this.vel.z = nz * WALL_JUMP_OUT;
    // 面朝弹开方向：动画才不会反着跑
    this.ry = Math.atan2(nx, nz);
    this.airJumps = 1;      // 关键：蹬墙重置二段跳，墙与墙之间能一直往上
    this.airAtkUsed = false;
    this.wallSlide = 0;
    this.setState('jump');
    const fx = this.ctx.fx;
    if (fx && fx.ring) fx.ring(this.pos.clone().setY(this.pos.y + 0.9), 0.8, 0xd8e8ff);
    this.sfx('jump', { vol: 0.7, pitch: 1.1 });
    return true;
  }

  tryStartAttack() {
    if (this.swapCd > 0) return false;   // 切武器冷却期间不能出招
    const recentDodge = this.sinceDodge < 0.25 || (this.state === 'dodge' && this.st > 0.12);
    if (this.peek('special') && this.qi >= 100 && getMove(this.weapon, 'special')) { this.take('special'); return this.startMove('special'); }
    if (this.peek('light')) { this.take('light'); return this.startMove(recentDodge && getMove(this.weapon, 'dashAtk') ? 'dashAtk' : 'light1'); }
    if (this.peek('heavy')) { this.take('heavy'); return this.startMove(recentDodge && getMove(this.weapon, 'dashAtk') ? 'dashAtk' : 'heavy1'); }
    return false;
  }

  // ---------- 主更新（本地模拟） ----------
  update(dt, world) {
    if (!this.local) { this.updateRemote(dt); return; }
    for (const k in this.buf) { this.buf[k] -= dt; if (this.buf[k] <= 0) delete this.buf[k]; }
    this.blockPressAge += dt; this.sinceDodge += dt;
    if (this.wallSlide > 0) this.wallSlide -= dt;
    if (this.swapCd > 0) this.swapCd -= dt;
    if (this.spawnProt > 0) this.spawnProt -= dt;
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; }
    if (this.hitChainT > 0) { this.hitChainT -= dt; if (this.hitChainT <= 0) this.hitChain = 0; }
    if (this.blockHitT > 0) this.blockHitT -= dt;
    this.flash = Math.max(0, this.flash - dt * 6);
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      this.char.setFlash && this.char.setFlash(this.flash);
      return;
    }
    this.st += dt;
    const im = this.intent.move;
    const spd = this.weaponInfo.speed || 1;

    switch (this.state) {
      case 'idle': case 'move': case 'land': {
        if (this.state === 'land' && this.st > 0.14) this.setState('idle');
        // 土狼时间：脚下已经悬空，但脱离地面前 0.12 秒内按跳仍然算起跳（走过去掉下平台时的手感）
        if (!this.grounded && !(this.coyote > 0 && this.peek('jump'))) { this.setState('fall'); break; }
        if (this.take('dodge')) { this.startDodge(); break; }
        if (this.take('jump')) { this.doJump(); break; }
        if (this.take('swap') && this.swapSlot()) break;
        if (this.take('drop')) { const dw = this.dropSlot(); if (dw && this.ctx.onDrop) this.ctx.onDrop(this, dw); break; }
        if (this.tryStartAttack()) break;
        if (this.intent.block) { this.setState('block'); break; }
        if (this.take('pickup') && this.ctx.tryPickup && this.ctx.tryPickup(this)) { this.setState('pickup'); break; }
        this.locomote(dt, RUN, 14);
        if (this.state !== 'land') this.state = this.speed > 0.4 ? 'move' : 'idle';
        break;
      }
      case 'pickup':
        this.friction(dt, 14);
        if (this.st > 0.4) this.setState('idle');
        break;
      case 'jump': case 'fall': {
        if (this.vy < 0 && this.state === 'jump') this.state = 'fall';
        if (this.peek('light') || this.peek('heavy')) {
          if (!this.airAtkUsed && getMove(this.weapon, 'airAtk')) { this.take('light'); this.take('heavy'); this.startMove('airAtk'); break; }
        }
        if (this.peek('special') && this.qi >= 100) { this.take('special'); if (this.startMove('special')) break; }
        if (this.take('swap') && this.swapSlot()) break;
        // 轻功：先判蹬墙（优先级最高——贴着墙按跳，玩家要的是弹开，不是原地再二段）
        if (this.take('jump')) {
          if (this.wallSlide > 0 && this.wallTry(world)) break;
          if (this.airJumps > 0) { this.airTry(world); break; }
        }
        this.locomote(dt, RUN, 3.5);
        break;
      }
      case 'block': {
        if (!this.intent.block) { this.setState('idle'); break; }
        if (this.take('dodge')) { this.startDodge(); break; }
        if (this.st > 0.08 && this.tryStartAttack()) break;
        if (this.take('jump')) { this.vy = JUMP_V; this.grounded = false; this.setState('jump'); break; }
        this.locomote(dt, BLOCK_WALK, 12, true);
        const t = this.findLockTarget(6, Math.PI);
        if (t) this.faceToward(t, dt * 10);
        break;
      }
      case 'dodge': {
        const k = this.st / DODGE_DUR;
        const s = DODGE_SPEED * (k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4)) ;
        this.vel.x = this.dodgeDir.x * s; this.vel.z = this.dodgeDir.z * s;
        if (this.st > 0.28 && (this.peek('light') || this.peek('heavy'))) { if (this.tryStartAttack()) break; }
        if (this.st >= DODGE_DUR) { this.sinceDodge = 0; this.setState(this.grounded ? 'idle' : 'fall'); }
        break;
      }
      case 'attack': this.updateAttack(dt, spd); break;
      case 'hitstun': case 'guardBroken': case 'parried':
        this.friction(dt, 6);
        if (this.st >= this.stunDur) this.setState(this.grounded ? 'idle' : 'fall');
        break;
      case 'launched':
        this.friction(dt, 0.8);
        if (this.grounded && this.st > 0.1) {
          this.setState('down'); this.sfx('land', { vol: 1 });
          this.ctx.fx && this.ctx.fx.dust(this.pos.clone(), 1.2);
          this.ctx.shake && this.isPlayer && this.ctx.shake(0.12, 0.2);
        }
        break;
      case 'down':
        this.friction(dt, 8);
        if (this.st > 0.7 || (this.st > 0.35 && (this.take('dodge') || this.take('jump')))) this.setState('getup');
        break;
      case 'getup':
        this.friction(dt, 10);
        if (this.st > 0.55) this.setState('idle');
        break;
      case 'victory':
        this.friction(dt, 10);
        break;
      case 'dead':
        this.deadT += dt;
        this.friction(dt, 4);
        if (this.deadT > 1.6) this.char.setOpacity && this.char.setOpacity(this.opacity = Math.max(0, 1 - (this.deadT - 1.6) / 1.0));
        break;
    }

    this.physics(dt, world);
    this.updatePose(dt);
    // 刃的世界坐标依赖最新矩阵
    if (this.state === 'attack' || this.trailOn) this.root.updateMatrixWorld(true);
    if (this.state === 'attack' && this.move) this.checkHits();
    this.updateTrails();
    this.updateAura();
    // 跑动足迹：只在本机模拟的角色上留，远端由各自的客户端处理
    if (this.alive && this.grounded && this.speed > 3 && world) this.footstep(world);
  }

  // 正前方（±60°）dist 米内有没有别的活人：突进到贴身时减速用
  bodyAhead(dist) {
    const list = this.ctx.fighters ? this.ctx.fighters() : [];
    const fx = Math.sin(this.ry), fz = Math.cos(this.ry);
    for (const o of list) {
      if (o === this || !o.alive || Math.abs(o.pos.y - this.pos.y) > 1.5) continue;
      const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < dist && (d < 1e-3 || dx * fx + dz * fz > d * 0.5)) return true;
    }
    return false;
  }

  // 跑动足迹：每约 0.9 米留一个印，0.18 秒一次封顶，免得小碎步刷爆特效
  footstep(world) {
    const fx = this.ctx.fx;
    if (!fx || !fx.footstep) return;
    const t = performance.now();
    if (t - (this._stepT || 0) < 180) return;
    const dx = this.pos.x - (this._stepX ?? this.pos.x), dz = this.pos.z - (this._stepZ ?? this.pos.z);
    if (dx * dx + dz * dz < 0.81) return;
    this._stepT = t; this._stepX = this.pos.x; this._stepZ = this.pos.z;
    fx.footstep(this.pos, this.ry, world.id);
  }

  locomote(dt, maxSpeed, accel, keepFacing = false) {
    const im = this.intent.move;
    const tx = im.x * maxSpeed, tz = im.z * maxSpeed;
    const k = 1 - Math.exp(-accel * dt);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    if (!keepFacing && im.lengthSq() > 0.01) {
      const want = Math.atan2(im.x, im.z);
      this.ry += wrapA(want - this.ry) * Math.min(1, dt * (this.grounded ? 14 : 5));
    }
  }
  friction(dt, k) {
    if (!this.grounded && k > 2) k = 0.8;
    const f = Math.exp(-k * dt);
    this.vel.x *= f; this.vel.z *= f;
  }

  updateAttack(dt, spd) {
    const mv = this.move;
    const prevT = this.t;
    this.t += dt * spd;
    const t = this.t;
    // 软锁定：命中前持续转向目标
    if (this.lockTarget && this.lockTarget.alive && t < this.firstHitT() + 0.05) this.faceToward(this.lockTarget, dt * 12);
    // 突进
    let lunging = false;
    if (mv.lunge) for (const l of mv.lunge) {
      if (t >= l.t0 && t <= l.t1) {
        lunging = true;
        let s = l.speed;
        // 正前方贴身有人（不只是锁定目标）时减速，不硬挤进对方身体
        if (!mv.qiCost && this.bodyAhead(PUSH_R * 2 + 0.2)) s *= 0.15;
        const f = this.forward(_v4);
        this.vel.x = f.x * s; this.vel.z = f.z * s;
      }
    }
    if (!lunging) this.friction(dt, 12);
    if (mv.rise) for (const r of mv.rise) if (t >= r.t0 && t <= r.t1) { this.vy = r.speed; this.grounded = false; }
    if (mv.air && !this.grounded && !(mv.rise && mv.rise.length)) { /* 空中招下坠加速 */ }
    // 挥砍音效
    const hits = mv.hits || [];
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i], st0 = Math.max(0, h.t0 - 0.06);
      if (prevT <= h.t0 && t > h.t0) this.ctx.onHitWindow && this.ctx.onHitWindow(this, h, i);
      if (prevT <= st0 && t > st0 && !this.sfxDone.has(i)) {
        this.sfxDone.add(i);
        const name = mv.sfx || (h.knock === 'light' ? 'swing' : 'swingHeavy');
        this.sfx(name === 'special' ? 'swingHeavy' : name, { vol: 0.8, pitch: 0.9 + Math.random() * 0.2 });
      }
    }
    // 连招输入
    const cancelAt = mv.cancelAt != null ? mv.cancelAt : mv.dur * 0.7;
    if (t >= Math.max(0.08, cancelAt - 0.45)) {
      if (this.take('light')) this.queued = 'light';
      else if (this.take('heavy')) this.queued = 'heavy';
    }
    if (t >= cancelAt) {
      if (this.peek('special') && this.qi >= 100 && this.moveId !== 'special') { this.take('special'); if (this.startMove('special')) return; }
      if (this.queued) {
        const q = this.queued; this.queued = null;
        let nid = mv.next && mv.next[q];
        if (!nid && q === 'heavy' && /^light/.test(this.moveId || '')) nid = 'heavy1';
        if (!nid && q === 'light' && !mv.next && !mv.air && this.moveId !== 'light1') nid = 'light1';
        if (nid && getMove(this.weapon, nid) && (!getMove(this.weapon, nid).air || !this.grounded || nid === 'airAtk')) { if (this.startMove(nid)) return; }
      }
      if (this.take('dodge') && this.grounded) { this.startDodge(); return; }
      if (this.grounded && this.intent.block && t > cancelAt + 0.1) { this.move = null; this.setState('block'); return; }
    }
    // 空中招式落地
    if (mv.air && this.grounded && t > 0.12 && !(mv.rise && mv.rise.some(r => t <= r.t1))) {
      if (t < mv.dur - 0.15) this.t = Math.max(this.t, mv.dur - 0.15);
    }
    if (this.t >= mv.dur) {
      this.move = null; this.moveId = null; this.lockTarget = null;
      this.endTrails();
      this.setState(this.grounded ? 'idle' : 'fall');
      // 连招结束后的跟手：保留缓冲让玩家立刻重新起手
    }
  }

  physics(dt, world) {
    if (!world) return;
    const p = this.pos;
    this._world = world;
    // 分小步移动（每步不超过 0.15 米），每步都推出碰撞体：低帧率下的击飞、突进也不会一步跨过薄墙和栏杆
    const n = Math.min(12, Math.max(1, Math.ceil(Math.hypot(this.vel.x, this.vel.z) * dt / 0.15)));
    for (let s = 0; s < n; s++) {
      const fx = p.x, fz = p.z;
      p.x += this.vel.x * dt / n; p.z += this.vel.z * dt / n;
      resolveWorld(p, this.vel, world, fx, fz);
    }
    // 贴墙探测：只在空中做。落地/平地不做，避免站在箱子边上被当成贴墙
    if (!this.grounded) {
      const w = probeWall(p, world);
      if (w) {
        this.wallNX = w.nx; this.wallNZ = w.nz;
        this.wallSlide = WALL_STICK;
      }
    }
    // 竖直
    const g = world.groundAt ? world.groundAt(p.x, p.z, p.y) : 0;
    if (this.grounded) {
      // 站在地面上：土狼计时常满；一旦脚下悬空（走出边缘）就开始倒数
      this.coyote = COYOTE_T;
      if (g < p.y - 0.4) { this.grounded = false; this.vy = 0; }
      else p.y = g;
    } else if (this.coyote > 0) {
      this.coyote -= dt; if (this.coyote < 0) this.coyote = 0;
    }
    if (!this.grounded) {
      const grav = this.state === 'launched' ? GRAVITY * 0.85 : GRAVITY;
      this.vy -= grav * dt;
      // 贴墙下滑：下落速度被限制住，产生"抓墙"的手感。只在真的在下落时生效
      if (this.wallSlide > 0 && this.vy < -WALL_SLIDE_SPEED) this.vy = -WALL_SLIDE_SPEED;
      if (this.vy < -30) this.vy = -30;
      p.y += this.vy * dt;
      const g2 = world.groundAt ? world.groundAt(p.x, p.z, p.y) : 0;
      if (p.y <= g2 && this.vy <= 0) {
        p.y = g2; const impact = -this.vy; this.vy = 0; this.grounded = true; this.airAtkUsed = false;
        // 落地恢复：二段跳次数、贴墙窗口、土狼计时全部重置
        this.airJumps = 1; this.wallSlide = 0; this.coyote = COYOTE_T;
        if (this.state === 'jump' || this.state === 'fall') {
          this.setState('land'); this.sfx('land', { vol: Math.min(1, impact / 10) });
          if (impact > 6 && this.ctx.fx) this.ctx.fx.dust(p.clone(), 0.5);
        }
        // 重落地冲击环：impact 是归零前的下落速度，落地后就用不到了，所以在这里判断
        if (impact > 9 && this.ctx.fx && this.ctx.fx.groundRing) this.ctx.fx.groundRing(p.clone(), 1.6, 0xcfc3a8);
      }
    }
    if (world.killY != null && p.y < world.killY && this.alive) { this.hp = 0; this.die(this.lastAttackerT > nowS() - 6 ? this.lastAttacker : null, 'fall'); }
  }

  // ---------- 命中检测（攻击方） ----------
  checkHits() {
    const mv = this.move, hits = mv.hits || [];
    const t = this.t;
    let segs = null;
    const list = this.ctx.fighters ? this.ctx.fighters() : [];
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (t < h.t0 || t > h.t1) continue;
      for (const o of list) {
        if (o === this || !o.alive || o.team === this.team) continue;
        const key = i + ':' + o.id;
        if (h.hitOnce === false) {
          const last = this.hitsDone.has(key) ? this['_hk' + key] || 0 : -1;
          if (last >= 0 && t - last < 0.15) continue;
        } else if (this.hitsDone.has(key)) continue;
        const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z, dy = o.pos.y - this.pos.y;
        const hd = Math.hypot(dx, dz);
        let hit = false;
        if (h.aoe) hit = hd <= h.aoe + 0.3 && Math.abs(dy) < 2.6;
        else {
          if (hd > 6 || Math.abs(dy) > 3) continue;
          if (!segs) { try { segs = this.char.weaponSegments() || []; } catch (e) { segs = []; } }
          _v4.set(o.pos.x, o.pos.y + 0.35, o.pos.z);
          const top = _top.set(o.pos.x, o.pos.y + 1.55, o.pos.z);
          for (const s of segs) { if (segSegDist(s.base, s.tip, _v4, top) < HIT_R) { hit = true; break; } }
          if (!hit) {
            const reach = (this.weaponInfo.reach || 1.4) + 0.55;
            const ang = Math.abs(wrapA(Math.atan2(dx, dz) - this.ry));
            hit = hd <= reach && ang < 0.9 && dy > -1.2 && dy < 1.6;
          }
        }
        if (!hit) continue;
        this.hitsDone.add(key); this['_hk' + key] = t;
        const len = hd > 1e-4 ? hd : 1;
        const dir = hd > 1e-4 ? { x: dx / len, z: dz / len } : { x: Math.sin(this.ry), z: Math.cos(this.ry) };
        const info = {
          dmg: Math.round((h.dmg || 8) * (this.weaponInfo.dmgMul || 1) * 10) / 10,
          knock: h.knock || 'light', push: h.push != null ? h.push : 1,
          guardBreak: !!h.guardBreak, dir, weapon: this.weapon,
          moveId: this.moveId, moveName: mv.name || '', special: !!mv.qiCost,
          attacker: this.id,
        };
        this.ctx.dealHit && this.ctx.dealHit(this, o, info);
      }
    }
  }

  // 攻击方收到命中确认（本地或远端结果）
  onHitConfirmed(result, info) {
    if (!result) return;
    if (result.type === 'hit' || result.type === 'guardBreak') {
      this.qi = Math.min(100, this.qi + (info && info.special ? 0 : 8));
      this.combo++; this.comboT = 1.5;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.dmgDealt += result.dmg || 0;
      this.hitStop = Math.max(this.hitStop, info && info.knock !== 'light' ? 0.11 : 0.065);
    } else if (result.type === 'block') {
      this.hitStop = Math.max(this.hitStop, 0.05);
      this.dmgDealt += result.dmg || 0;
    } else if (result.type === 'parry') {
      this.applyParried();
    }
  }
  applyParried() {
    if (!this.alive) return;
    this.move = null; this.endTrails();
    this.stunDur = 0.7; this.setState('parried');
    this.vel.multiplyScalar(0);
  }

  // ---------- 受击（受害方权威） ----------
  receiveHit(info, attacker) {
    if (!this.alive || this.isInvulnerable()) return null;
    const dir = info.dir || { x: 0, z: 1 };
    const fx = Math.sin(this.ry), fz = Math.cos(this.ry);
    const facingAtt = -(fx * dir.x + fz * dir.z) > -0.15; // 攻击方在前方
    if (attacker) { this.lastAttacker = attacker; this.lastAttackerT = nowS(); }
    let dmg = info.dmg || 0;
    const pushS = Math.min(16, (info.push != null ? info.push : 1) * 4.5);
    // 连击伤害递减：挨打的是自己，chain 记在自己身上，所以联机下受害端算、天然一致。
    // 第 1 段 100%，之后每段 -12%，最低 35%。破防/绝招不递减（绝招是 100 气换的），
    // 弹反走上面的提前 return，根本不会递增。
    // 注意：这是"这一下会掉多少血"的预演，真正递增放在确认造成伤害之后。
    const chainScale = (info.special || info.guardBreak)
      ? 1
      : Math.max(0.35, 1 - (this.hitChain || 0) * 0.12);
    if (chainScale < 1) dmg = Math.round(dmg * chainScale * 10) / 10;
    const bumpChain = () => { this.hitChain = (this.hitChain || 0) + 1; this.hitChainT = 1.5; };
    if (this.state === 'block' && facingAtt && !info.special) {
      if (this.blockPressAge <= PARRY_WIN && !info.guardBreak) {
        this.qi = Math.min(100, this.qi + 6);
        this.blockPressAge = 9;
        return { type: 'parry', dmg: 0 };
      }
      if (info.guardBreak || info.knock === 'heavy' || info.knock === 'launch' || info.knock === 'down') {
        dmg *= 0.4;
        bumpChain();
        this.hp -= dmg; this.qi = Math.min(100, this.qi + 3);
        this.stunDur = 0.8; this.setState('guardBroken');
        this.vel.x = dir.x * pushS * 0.6; this.vel.z = dir.z * pushS * 0.6;
        this.hitStop = 0.1; this.flash = 0.6;
        // 破防挨得重，侧倒幅度按重击算；纯表现，不影响任何判定
        this.char.hit && this.char.hit(dir.x, dir.z, true);
        if (this.hp <= 0) { this.hp = 0; this.die(attacker); return { type: 'guardBreak', dmg, killed: true }; }
        return { type: 'guardBreak', dmg };
      }
      dmg *= 0.2;
      bumpChain();
      this.hp -= dmg; this.qi = Math.min(100, this.qi + 3);
      this.blockHitT = 0.25;
      this.vel.x = dir.x * pushS * 0.4; this.vel.z = dir.z * pushS * 0.4;
      this.hitStop = 0.05;
      if (this.hp <= 0) { this.hp = 0; this.die(attacker); return { type: 'block', dmg, killed: true }; }
      return { type: 'block', dmg };
    }
    // 正常受击
    this._hitN = ((this._hitN || 0) + 1) % 8;
    bumpChain();
    this.hp -= dmg;
    this.qi = Math.min(100, this.qi + 5);
    this.flash = 1;
    this.hitStop = info.knock === 'light' ? 0.065 : 0.11;
    // 受击侧倒（纯表现）：dir 是攻击者指向受击者的世界方向，转换在 character 里按 root.rotation.y 做。
    // 必须放在下面 this.ry 掉头之前：用挨打那一刻的身体朝向分正面/侧面/背后，掉头之后再看就全是正面了
    this.char.hit && this.char.hit(dir.x, dir.z, info.knock !== 'light');
    if (this.hp <= 0) {
      this.hp = 0;
      this.vel.x = dir.x * pushS * 1.3; this.vel.z = dir.z * pushS * 1.3;
      if (info.knock !== 'light') { this.vy = 4.5; this.grounded = false; }
      this.die(attacker);
      return { type: 'hit', dmg, killed: true };
    }
    const armored = this.state === 'attack' && this.move && this.move.superArmor;
    if (armored) return { type: 'hit', dmg, armored: true };
    this.move = null; this.endTrails();
    const airborne = !this.grounded || this.state === 'launched';
    if (airborne) this.juggle = (this.juggle || 0) + 1; else this.juggle = 0;
    // 浮空连击上限：第 5 下起直接打落
    const kn = airborne && this.juggle >= 5 ? 'down' : info.knock;
    if (kn === 'launch' || kn === 'down' || airborne) {
      this.setState('launched');
      this.vy = kn === 'launch' ? (airborne ? 6.2 : 7.8) : kn === 'down' ? (airborne ? -2 : 3.6) : Math.max(this.vy, 4.2);
      this.grounded = false;
      const hs = kn === 'down' ? pushS * 1.4 : airborne ? pushS * 0.5 : pushS * 0.35;
      this.vel.x = dir.x * hs; this.vel.z = dir.z * hs;
    } else {
      this.heavyStun = info.knock === 'heavy';
      this.stunDur = this.heavyStun ? 0.6 : 0.36;
      this.setState('hitstun');
      const hs = this.heavyStun ? pushS : pushS * 0.55;
      this.vel.x = dir.x * hs; this.vel.z = dir.z * hs;
    }
    // 受击时转向攻击者
    this.ry = Math.atan2(-dir.x, -dir.z);
    return { type: 'hit', dmg };
  }

  die(killer, cause) {
    if (!this.alive) return;
    this.alive = false; this.hp = 0;
    this.move = null; this.endTrails();
    this.setState('dead'); this.deadT = 0; this.deaths++;
    this.combo = 0; this.qi = 0;
    if (this.auraOn) { this.ctx.fx && this.ctx.fx.aura(this.root, 0xffd27a, false); this.auraOn = false; }
    this.sfx('death');
    this.ctx.onDeath && this.ctx.onDeath(this, killer, cause);
  }

  respawn(pos, ry = 0) {
    this.alive = true; this.hp = this.maxHp; this.qi = 0;
    this.pos.copy(pos); this.vel.set(0, 0, 0); this.vy = 0; this.grounded = true;
    this.ry = ry; this.setState('idle'); this.move = null;
    this.moveId = null; this.lockTarget = null; this.queued = null; this.t = 0; // 清掉上一条命的招式，避免联机同步发出旧招式
    this.endTrails();
    this.spawnProt = 1.5; this.opacity = 1; this.deadT = 0;
    this.char.setOpacity && this.char.setOpacity(1);
    this.buf = {}; this.fromPose = null; this.animKey = '';
    this.snaps.length = 0;
    this.airJumps = 1; this.wallSlide = 0; this.coyote = COYOTE_T; // 复活重置轻功状态
    this._sx = this.pos.x; this._sz = this.pos.z; // 复活是瞬移：从新位置算起，不沿用上一条命的位置
  }

  setVictory() { if (this.alive) { this.move = null; this.endTrails(); this.setState('victory'); } }

  // ---------- 动画 ----------
  currentAnim() {
    const w = this.weapon, s = this.state;
    switch (s) {
      case 'attack': return this.move ? ['mv:' + (this.moveId || this.move.id), this.move, this.t] : ['idle', animFor('getIdle', 'idle', w), this.idleT];
      case 'jump': return ['jump', anim('jump'), this.st];
      case 'fall': return ['fall', anim('fall'), this.st];
      case 'land': return ['land', anim('land'), this.st];
      case 'block': return ['block', animFor('getBlock', 'block', w), this.st];
      case 'dodge': { const a = anim('dodge'); return ['dodge', a, this.st / DODGE_DUR * ((a && a.dur) || DODGE_DUR)]; }
      case 'hitstun': { const a = anim(this.heavyStun ? 'hitHeavy' : 'hitLight'); return ['hit' + (this.heavyStun ? 'H' : 'L') + (this._hitN || 0), a, this.st / (this.stunDur || 0.4) * ((a && a.dur) || 0.4)]; }
      case 'guardBroken': case 'parried': { const a = anim('guardBroken'); return ['gb', a, this.st / (this.stunDur || 0.8) * ((a && a.dur) || 0.8)]; }
      case 'launched': { const a = anim('knockdown'); return ['kd', a, Math.min(this.st, ((a && a.dur) || 0.6) * 0.45)]; }
      case 'down': { const a = anim('knockdown'); const d = (a && a.dur) || 0.6; return ['kd', a, d * 0.45 + this.st * 1.5]; }
      case 'getup': { const a = anim('getup'); return ['getup', a, this.st / 0.55 * ((a && a.dur) || 0.55)]; }
      case 'dead': return ['death', anim('death'), this.st];
      case 'victory': return ['victory', anim('victory'), this.st];
      case 'pickup': { const a = anim('pickup'); return ['pickup', a, this.st / 0.4 * ((a && a.dur) || 0.4)]; }
      default: return ['loco', null, 0];
    }
  }

  updatePose(dt) {
    this.idleT += dt;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.speed = this.local ? hs : this.speed;
    const [key, a, t] = this.currentAnim();
    let pose;
    if (key === 'loco') {
      const w = this.weapon;
      const idle = sampleAnim(animFor('getIdle', 'idle', w), this.idleT);
      const sp = this.speed;
      if (sp > 0.15) {
        const run = animFor('getRun', 'run', w);
        const rd = (run && run.dur) || 0.7;
        const prev = this.runT;
        this.runT += dt * (0.55 + 0.45 * Math.min(1, sp / RUN));
        // 脚步声：每半个周期一次
        const ph0 = Math.floor(prev / rd * 2), ph1 = Math.floor(this.runT / rd * 2);
        if (ph1 !== ph0 && this.grounded && sp > 1.5) this.sfx('step', { vol: 0.35, pitch: 0.85 + Math.random() * 0.3 });
        const walk = anim('walk');
        let moving = sampleAnim(run, this.runT);
        if (walk && sp < 3) moving = blend(sampleAnim(walk, this.runT * 0.8), moving, clamp((sp - 1) / 2, 0, 1));
        pose = blend(idle, moving, clamp(sp / 2.5, 0, 1));
      } else pose = idle;
    } else {
      pose = sampleAnim(a, t);
      if (key === 'block' && this.blockHitT > 0 && anim('blockHit')) pose = blend(pose, sampleAnim(anim('blockHit'), 0.25 - this.blockHitT), Math.min(1, this.blockHitT * 6));
    }
    if (key !== this.animKey) {
      // 连招间切换更快
      this.fadeDur = key.startsWith('mv:') && this.animKey.startsWith('mv:') ? 0.06 : key.startsWith('hit') ? 0.04 : 0.1;
      if (this.lastPose) { this.fromPose = this.lastPose; this.fadeT = 0; }
      this.animKey = key;
    }
    if (this.fromPose && this.fadeT < this.fadeDur) {
      this.fadeT += dt;
      pose = blend(this.fromPose, pose, clamp(this.fadeT / this.fadeDur, 0, 1));
    } else this.fromPose = null;
    this.lastPose = pose;
    // 披风的风感来自速度与转向：转向速率取这一帧 ry 的变化量（先写进去，applyPose 当帧就能用上）
    if (this.char.setLocomotion) {
      const turn = dt > 0.001 ? wrapA(this.ry - (this._pry ?? this.ry)) / dt : 0;
      this._pry = this.ry;
      try { this.char.setLocomotion(this.speed, clamp(turn, -6, 6), !this.grounded); } catch (e) { /* ignore */ }
    }
    try { this.char.applyPose(pose); } catch (e) { /* 姿势数据异常时忽略 */ }
    // 自愈：朝向变成 NaN 或活着却还是半透明，模型都会看不见、只剩血条和名字
    if (!Number.isFinite(this.ry)) { this.ry = 0; warnOnce('ry', this); }
    this.root.rotation.y = this.ry;
    const robe = this.alive && this.char.materials && this.char.materials.robe;
    if (robe && robe.opacity < 0.999 && this.char.setOpacity) { this.char.setOpacity(1); this.opacity = 1; warnOnce('fade', this); }
    let fl = this.flash;
    if (this.spawnProt > 0) fl = Math.max(fl, (Math.sin(this.spawnProt * 30) * 0.5 + 0.5) * 0.35);
    this.char.setFlash && this.char.setFlash(fl);
  }

  updateTrails() {
    const fx = this.ctx.fx;
    if (!fx) return;
    const mv = this.move;
    let on = false;
    if (this.state === 'attack' && mv && mv.trail !== false && this.alive) {
      for (const h of mv.hits || []) if (this.t >= h.t0 - 0.05 && this.t <= h.t1 + 0.06) { on = true; break; }
    }
    if (on) {
      let segs = [];
      try { segs = this.char.weaponSegments() || []; } catch (e) { /* ignore */ }
      const col = mv.qiCost ? 0xffd27a : (this.weaponInfo.color || 0xdfe8ff);
      // 最后一参是武器 id：fx 侧据此换刀光形态（拳脚短、枪长）
      segs.forEach((s, i) => fx.trail(this.id + ':' + i, s.base, s.tip, col, this.weapon));
      this._trailN = segs.length; this.trailOn = true;
    } else if (this.trailOn) this.endTrails();
  }
  endTrails() {
    if (!this.trailOn || !this.ctx.fx) { this.trailOn = false; return; }
    // 拳脚有 4 段（双肘 + 双膝），只关 0/1 会留下不散的刀光
    const n = this._trailN || 2;
    for (let i = 0; i < n; i++) this.ctx.fx.endTrail(this.id + ':' + i);
    this.trailOn = false;
  }
  updateAura() {
    const want = this.alive && (this.qi >= 100 || (this.state === 'attack' && this.move && this.move.qiCost));
    if (want !== this.auraOn) {
      this.auraOn = want;
      this.ctx.fx && this.ctx.fx.aura(this.root, 0xffc65a, want);
      if (want && this.qi >= 100) this.ctx.onQiFull && this.ctx.onQiFull(this);
    }
  }

  // ---------- 联机：快照 ----------
  snapshot() {
    const r = v => Math.round(v * 100) / 100;
    return {
      id: this.id, p: [r(this.pos.x), r(this.pos.y), r(this.pos.z)], ry: r(this.ry),
      s: this.state, m: this.moveId || null, mt: r(this.t), st: r(this.st),
      hp: Math.round(this.hp * 10) / 10, qi: Math.round(this.qi), w: this.weapon,
      // 双槽（B2）：w 仍然是"当前手上的"，老客户端照旧能读；slots/slot 给新客户端还原完整状态
      sl: this.slots.map(s => s || null), sn: this.slot,
      inv: this.isInvulnerable() ? 1 : 0, al: this.alive ? 1 : 0, hs: this.heavyStun ? 1 : 0, sd: r(this.stunDur || 0),
      bh: this.blockHitT > 0 ? 1 : 0,
      k: this.kills, d: this.deaths, dd: Math.round(this.dmgDealt), mc: this.maxCombo,
    };
  }
  pushSnapshot(s) {
    const now = nowS();
    this.snaps.push({ t: now, s });
    while (this.snaps.length > 12) this.snaps.shift();
    this.lastSnapT = now;
  }
  updateRemote(dt) {
    this.flash = Math.max(0, this.flash - dt * 6);
    this.idleT += dt;
    const snaps = this.snaps;
    if (!snaps.length) { this.updatePose(dt); return; }
    const rt = nowS() - 0.1;
    let a = snaps[0], b = snaps[snaps.length - 1];
    for (let i = 0; i < snaps.length - 1; i++) {
      if (snaps[i].t <= rt && snaps[i + 1].t >= rt) { a = snaps[i]; b = snaps[i + 1]; break; }
    }
    let k = b.t > a.t ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 1;
    if (rt > b.t) { a = b; k = 1; }
    // 复活/传送：大位移直接跳过插值
    if (Math.abs(a.s.p[0] - b.s.p[0]) + Math.abs(a.s.p[2] - b.s.p[2]) > 6) { a = b; k = 1; }
    const sa = a.s, sb = b.s;
    const px = sa.p[0] + (sb.p[0] - sa.p[0]) * k, py = sa.p[1] + (sb.p[1] - sa.p[1]) * k, pz = sa.p[2] + (sb.p[2] - sa.p[2]) * k;
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.set(px, py, pz);
    this.ry = sa.ry + wrapA(sb.ry - sa.ry) * k;
    if (dt > 0) {
      const sp = Math.hypot(px - ox, pz - oz) / dt;
      this.speed += (Math.min(sp, 9) - this.speed) * Math.min(1, dt * 10);
    }
    const s = k > 0.5 ? sb : sa;
    const sameMove = s.m && s.m === sa.m && s.m === sb.m;
    this.state = s.s; this.heavyStun = !!s.hs; this.stunDur = s.sd || 0.4;
    this.blockHitT = s.bh ? 0.15 : 0;
    this.st = sameMove ? sa.st + (sb.st - sa.st) * k : s.st;
    if (s.m) {
      const mv = getMove(s.w, s.m);
      if (mv !== this.move) { this.move = mv; this.moveId = s.m; }
      this.t = sameMove ? sa.mt + (sb.mt - sa.mt) * k : s.mt;
    } else { this.move = null; this.moveId = null; }
    if (Array.isArray(s.sl) && s.sl.length === 2) {
      const n0 = s.sl[0] || 'fists', n1 = s.sl[1] || null;
      const nSlot = s.sn === 1 && n1 ? 1 : 0;
      // 槽位变了要让下面那句 setWeapon 真的重建武器模型。
      // 因为 this.weapon 是 getter，上面赋值完它已经等于 s.w 了，光靠"值不同"判断会漏掉重建。
      if (n0 !== this.slots[0] || n1 !== this.slots[1] || nSlot !== this.slot) this._wset = false;
      this.slots[0] = n0; this.slots[1] = n1; this.slot = nSlot;
    }
    if (s.w !== this.weapon) this.setWeapon(s.w);
    this.hp = s.hp; this.qi = s.qi; this.remoteInv = !!s.inv;
    this.dmgDealt = s.dd || 0; this.maxCombo = s.mc || 0;
    const wasAlive = this.alive;
    this.alive = !!s.al;
    if (!this.alive) { this.deadT += dt; if (this.deadT > 1.6) this.char.setOpacity && this.char.setOpacity(Math.max(0, 1 - (this.deadT - 1.6))); }
    else if (!wasAlive) { this.deadT = 0; this.char.setOpacity && this.char.setOpacity(1); }
    this.grounded = !(this.state === 'jump' || this.state === 'fall' || this.state === 'launched');
    this.updatePose(dt);
    if (this.state === 'attack' || this.trailOn) this.root.updateMatrixWorld(true);
    this.updateTrails();
    this.updateAura();
  }

  dispose() {
    this.endTrails();
    if (this.auraOn && this.ctx.fx) this.ctx.fx.aura(this.root, 0xffc65a, false);
    this.root.parent && this.root.parent.remove(this.root);
    try { this.char.dispose(); } catch (e) { /* ignore */ }
  }
}

// 两两推开，不让身体互相穿过：
//  · 迭代 3 轮，几个人挤在一起时也能推干净；
//  · 每轮推完把人推出墙和摆设；被墙顶住的一方不再让位，由另一方退开；
//  · 法线默认取当前相对方向；一帧内已经跨过对方（高速击飞、低帧率突进）时取上一帧的方向，推回原来那一侧；
//  · 推开时去掉相向的速度，下一帧不会又挤进去。anchored（木人桩等）不动；联机时只推本机模拟的角色。
export function separateFighters(list) {
  const R = PUSH_R * 2, pinned = new Set();
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (const f of list) { f._bx = f.pos.x; f._bz = f.pos.z; }
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || Math.abs(b.pos.y - a.pos.y) > 1.5) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
        const known = a._sx != null && b._sx != null;
        const px = known ? b._sx - a._sx : 0, pz = known ? b._sz - a._sz : 0, pl = Math.hypot(px, pz);
        if (d2 >= R * R) {
          // 扫掠：这一帧相对位移从上一帧的 p 走到现在的 d，中途贴近到 R 以内并换了边，也算撞上
          // （高速对冲一帧错开超过 R 的情况）；相对位移超过 4 米视为瞬移，不算
          if (!known) continue;
          const ex = dx - px, ez = dz - pz, ee = ex * ex + ez * ez;
          if (ee < 1e-8 || ee > 16 || dx * px + dz * pz >= 0) continue;
          const t = clamp(-(px * ex + pz * ez) / ee, 0, 1), cx = px + ex * t, cz = pz + ez * t;
          if (cx * cx + cz * cz >= R * R) continue;
        }
        let ma = a.local && !a.anchored ? 1 : 0, mb = b.local && !b.anchored ? 1 : 0;
        if (ma && mb && pinned.has(a) !== pinned.has(b)) { if (pinned.has(a)) ma = 0; else mb = 0; }
        if (!ma && !mb) continue;
        const d = Math.sqrt(d2);
        let nx = 1, nz = 0;
        if (pl > 0.05 && (d < 0.02 || dx * px + dz * pz < 0)) { nx = px / pl; nz = pz / pl; }
        else if (d > 1e-6) { nx = dx / d; nz = dz / d; }
        const push = R - (dx * nx + dz * nz);
        if (!(push > 0)) continue;
        const wa = ma / (ma + mb), wb = mb / (ma + mb);
        a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa;
        b.pos.x += nx * push * wb; b.pos.z += nz * push * wb;
        if (ma) { const v = a.vel.x * nx + a.vel.z * nz; if (v > 0) { a.vel.x -= v * nx; a.vel.z -= v * nz; } }
        if (mb) { const v = b.vel.x * nx + b.vel.z * nz; if (v < 0) { b.vel.x -= v * nx; b.vel.z -= v * nz; } }
        moved = true;
      }
    }
    if (!moved) break;
    for (const f of list) {
      if (!f.alive || !f.local || f.anchored || !f._world || (f.pos.x === f._bx && f.pos.z === f._bz)) continue;
      if (resolveWorld(f.pos, null, f._world, f._bx, f._bz).hit) pinned.add(f);
    }
  }
  for (const f of list) { f._sx = f.pos.x; f._sz = f.pos.z; }
}

// ---------- 地上武器 ----------
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.3, 'rgba(255,200,110,0.55)'); gr.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildWeaponModel(w, color = 0xd8e0ea) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.28, emissive: 0x332a18, emissiveIntensity: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2c1a, roughness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.9, roughness: 0.35 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x9b2226, roughness: 0.9 });
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
  switch (w) {
    case 'sword':
      add(new THREE.BoxGeometry(0.045, 0.85, 0.012), metal, 0, 0.55);
      add(new THREE.ConeGeometry(0.032, 0.08, 4), metal, 0, 1.01, 0, 0, Math.PI / 4);
      add(new THREE.BoxGeometry(0.16, 0.03, 0.05), gold, 0, 0.12);
      add(new THREE.CylinderGeometry(0.018, 0.02, 0.2, 8), wood, 0, 0);
      add(new THREE.SphereGeometry(0.028, 8, 6), gold, 0, -0.11);
      break;
    case 'blade':
      add(new THREE.BoxGeometry(0.09, 0.78, 0.014), metal, 0.015, 0.52, 0, 0, 0, -0.04);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12), gold, 0, 0.12, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.02, 0.022, 0.24, 8), wood, 0, -0.01);
      add(new THREE.BoxGeometry(0.03, 0.12, 0.01), cloth, 0.03, -0.16, 0, 0, 0, 0.3);
      break;
    case 'spear':
      add(new THREE.CylinderGeometry(0.022, 0.025, 2.1, 8), wood, 0, 0.6);
      add(new THREE.ConeGeometry(0.045, 0.3, 4), metal, 0, 1.8);
      add(new THREE.SphereGeometry(0.06, 8, 6), cloth, 0, 1.6);
      break;
    case 'daggers':
      for (const s of [-1, 1]) {
        const d = new THREE.Group(); d.position.x = s * 0.12; d.rotation.z = s * 0.15; g.add(d);
        const b = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.38, 4), metal); b.position.y = 0.28; b.castShadow = true; d.add(b);
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 6), wood); h.position.y = 0.02; d.add(h);
        const gd = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.03), gold); gd.position.y = 0.09; d.add(gd);
      }
      break;
    case 'hammer':
      add(new THREE.CylinderGeometry(0.025, 0.03, 1.1, 8), wood, 0, 0.3);
      add(new THREE.CylinderGeometry(0.13, 0.13, 0.26, 12), metal, 0, 0.9, 0, 0, 0, Math.PI / 2);
      add(new THREE.TorusGeometry(0.13, 0.02, 6, 16), gold, 0.13, 0.9, 0, 0, Math.PI / 2);
      add(new THREE.TorusGeometry(0.13, 0.02, 6, 16), gold, -0.13, 0.9, 0, 0, Math.PI / 2);
      break;
    default: // fists
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.055, 0.05, 0.16, 10), cloth, s * 0.12, 0.2);
        add(new THREE.BoxGeometry(0.1, 0.06, 0.08), metal, s * 0.12, 0.31);
      }
  }
  return g;
}

export class WeaponPickups {
  constructor(scene, world, seed = 1) {
    this.scene = scene; this.world = world; this.group = new THREE.Group(); scene.add(this.group);
    this.items = [];
    this.autoRespawn = true; this.onRespawn = null;
    let s = seed >>> 0 || 1;
    this.rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const tex = glowTex();
    this.glowMat = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 });
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffcf7a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this.beamGeo = new THREE.CylinderGeometry(0.28, 0.4, 2.6, 16, 1, true);
    this.ringGeo = new THREE.RingGeometry(0.42, 0.5, 32);
    // 血包用的光柱/光环：单独一套暖色，跟兵器的金色区分开，老远就能看出那是个吃的
    this.hBeamMat = new THREE.MeshBasicMaterial({ color: 0xc9503c, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.hRingMat = new THREE.MeshBasicMaterial({ color: 0xd8604a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tRingMat = new THREE.MeshBasicMaterial({ color: 0x4fb3a6, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tBeamMat = new THREE.MeshBasicMaterial({ color: 0x3f8f85, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    // 共享几何与材质：血包重生时复用，不逐个 new，也不会被 disposeTree 销毁
    this.bunGeo = new THREE.SphereGeometry(0.2, 10, 8);
    this.foldGeo = new THREE.ConeGeometry(0.05, 0.09, 4);
    this.bunMat = new THREE.MeshStandardMaterial({ color: 0xd9573f, roughness: 0.85, metalness: 0.02, emissive: 0x40100c, emissiveIntensity: 0.25 });
    this.toxicMat = new THREE.MeshStandardMaterial({ color: 0x5fa9a0, roughness: 0.85, metalness: 0.02, emissive: 0x183a38, emissiveIntensity: 0.25 });
    this.keepMats = new Set([this.bunMat, this.toxicMat, this.glowMat, this.beamMat, this.ringMat, this.hBeamMat, this.hRingMat, this.tBeamMat, this.tRingMat]);

    const weaponPts = (world && world.weaponSpawns) || [];
    const healthPts = (world && world.healthSpawns) || [];
    const pts = weaponPts.map(p => ({ pos: p, kind: 'weapon' }))
      .concat(healthPts.map(p => ({ pos: p, kind: 'health', toxic: !!p.toxic })));
    pts.forEach((entry, i) => {
      const p = entry.pos;
      const toxic = !!entry.toxic;
      const node = new THREE.Group(); node.position.copy(p); this.group.add(node);
      const beam = new THREE.Mesh(this.beamGeo, entry.kind === 'health' ? (toxic ? this.tBeamMat : this.hBeamMat) : this.beamMat);
      beam.position.y = 1.3; node.add(beam);
      const ring = new THREE.Mesh(this.ringGeo, entry.kind === 'health' ? (toxic ? this.tRingMat : this.hRingMat) : this.ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; node.add(ring);
      const glow = new THREE.Sprite(this.glowMat); glow.scale.set(1.4, 1.4, 1); glow.position.y = 1.0;
      glow.material = this.glowMat; node.add(glow);
      const it = {
        i, kind: entry.kind, toxic, amount: entry.kind === 'health' ? (toxic ? 15 : 30) : 0,
        pos: p.clone(), node, beam, ring, glow, model: null, weapon: null,
        active: false, timer: 0, respawn: entry.kind === 'health' ? 30 : 15,
      };
      this.items.push(it);
      if (it.kind === 'weapon') this.spawn(it);
      else this.spawnHealth(it);
    });
  }

  makeBun(it) {
    const g = new THREE.Group();
    const mat = it.toxic ? this.toxicMat : this.bunMat;
    const bun = new THREE.Mesh(this.bunGeo, mat); bun.scale.y = 0.75; bun.position.y = 0.28; g.add(bun);
    for (let k = 0; k < 5; k++) {
      const fold = new THREE.Mesh(this.foldGeo, mat);
      const a = k * Math.PI * 2 / 5;
      fold.position.set(Math.cos(a) * 0.08, 0.43, Math.sin(a) * 0.08);
      g.add(fold);
    }
    return g;
  }

  spawnHealth(it) {
    if (it.model) { it.node.remove(it.model); disposeTree(it.model, this.keepMats); }
    it.model = this.makeBun(it);
    it.node.add(it.model);
    it.active = true; it.node.visible = true;
    it.weapon = null;
  }

  pickWeapon() {
    const ids = M.WEAPON_IDS || ['sword', 'blade', 'spear', 'daggers', 'hammer', 'fists'];
    return ids[Math.floor(this.rand() * ids.length) % ids.length];
  }
  spawn(it, w) {
    it.weapon = w || this.pickWeapon();
    if (it.model) { it.node.remove(it.model); disposeTree(it.model, this.keepMats); }
    const info = weaponInfo(it.weapon);
    const model = buildWeaponModel(it.weapon, info.color || 0xd8e0ea);
    const holder = new THREE.Group(); holder.add(model);
    model.rotation.z = Math.PI * 0.42;
    model.position.set(-0.3, 0, 0);
    if (it.weapon === 'spear') { model.scale.setScalar(0.7); model.position.x = -0.5; }
    it.holder = holder;
    it.model = holder;
    holder.position.y = 1.0;
    it.node.add(holder);
    it.active = true; it.node.visible = true;
  }

  // 运行时往场上放一个拾取物（A1 打碎坛子等），返回 item 供调用方设初速做抛物线。
  // 动态项不进 pickState()，纯本地表现——两端各自的道具数量不同，索引会错位。
  spawnAt(kind, pos, opts = {}) {
    const toxic = !!opts.toxic;
    const it = {
      i: this.items.length, kind, toxic,
      amount: opts.amount != null ? opts.amount : (kind === 'health' ? (toxic ? 15 : 30) : 0),
      pos: pos.clone(), node: new THREE.Group(),
      beam: null, ring: null, glow: null, model: null, weapon: null,
      active: false, timer: 0, respawn: 0, dynamic: true, oneShot: true,
      vx: 0, vy: 0, vz: 0, grounded: true,
      life: opts.life != null ? opts.life : 30,   // 没人捡就自己消失，别在场上越积越多
    };
    it.node.position.copy(pos);
    this.group.add(it.node);
    this.items.push(it);
    if (kind === 'health') this.spawnHealth(it); else this.spawn(it, opts.weapon);
    return it;
  }

  // 重开一局：同一张图 world 会被复用，被吃掉的血包/兵器要复原，上一局的临时掉落清掉
  reset() {
    for (const it of this.items) {
      // A1 打出来的动态掉落物不跨局保留，否则越攒越多
      if (it.oneShot) {
        if (it.active) { it.active = false; it.node.visible = false; it.node.parent && it.node.parent.remove(it.node); }
        it.expired = true;
        continue;
      }
      if (it.active) continue;
      if (it.kind === 'health') this.spawnHealth(it); else this.spawn(it);
    }
  }

  update(dt, time) {
    for (const it of this.items) {
      if (!it.active) {
        it.timer -= dt;
        if (it.timer <= 0) {
          if (it.oneShot) { it.timer = 1e9; continue; }
          if (this.autoRespawn) {
            if (it.kind === 'health') this.spawnHealth(it); else this.spawn(it);
            this.onRespawn && this.onRespawn(it);
          } else it.timer = 1e9; // 等待主机广播
        }
        continue;
      }
      if (!it.model) continue;
      // 动态掉落物：从碎裂点弹出去，落回地面后才算可拾取
      if (!it.grounded) {
        it.vy -= 22 * dt;
        it.pos.x += it.vx * dt; it.pos.y += it.vy * dt; it.pos.z += it.vz * dt;
        const g = this.world && this.world.groundAt ? this.world.groundAt(it.pos.x, it.pos.z, it.pos.y + 1) : 0;
        if (it.pos.y <= g && it.vy < 0) {
          it.pos.y = g; it.grounded = true; it.vx = 0; it.vz = 0; it.vy = 0;
        }
        it.node.position.copy(it.pos);
      }
      // 动态掉落物的寿命：30 秒没人捡就消失，别在场上越积越多
      if (it.dynamic) {
        it.life -= dt;
        if (it.life <= 0) it.expired = true;
      }
      if (it.kind === 'health') {
        it.model.rotation.y = time * 0.8 + it.i;
        it.model.position.y = Math.sin(time * 2 + it.i) * 0.06;
      } else {
        it.model.rotation.y = time * 1.6 + it.i;
        it.model.position.y = 1.0 + Math.sin(time * 2 + it.i) * 0.08;
      }
      if (it.glow) {
        const p = 0.75 + Math.sin(time * 3 + it.i) * 0.25;
        it.glow.scale.setScalar(1.2 + p * 0.4);
      }
      if (it.ring) it.ring.scale.setScalar(1 + (time * 0.6 + it.i * 0.3) % 1 * 0.35);
    }
    // 过期的动态掉落物：隐藏并永久失活。不能从 items 里删——索引是联机同步的键，
    // 两端动态项数量不同，一删就错位。留在池里不激活，代价只是一个空对象。
    if (this.items.some(it => it.expired)) {
      for (const it of this.items) {
        if (!it.expired) continue;
        it.active = false; it.node.visible = false; it.timer = 1e9;
        it.node.parent && it.node.parent.remove(it.node);
      }
    }
  }
  nearest(pos, r = 1.5) {
    let best = null, bd = r;
    for (const it of this.items) {
      if (!it.active) continue;
      const d = Math.hypot(it.pos.x - pos.x, it.pos.z - pos.z);
      if (d <= bd && Math.abs(it.pos.y - pos.y) < 1.6) { bd = d; best = it; }
    }
    return best;
  }
  take(i) {
    const it = this.items[i];
    if (!it || !it.active) return null;
    it.active = false; it.node.visible = false;
    it.timer = it.oneShot ? 1e9 : (it.respawn || 15);
    return it;
  }
  setItem(i, weapon, active, kind) {
    const it = this.items[i]; if (!it) return;
    void kind; // kind 已在 item 上；保留参数只为与联机消息对齐
    if (active) {
      if (it.kind === 'health') this.spawnHealth(it);
      else this.spawn(it, weapon || undefined);
    } else {
      it.active = false; it.node.visible = false;
      it.timer = it.respawn || 15;
    }
  }
  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group, this.keepMats);
    this.glowMat.map && this.glowMat.map.dispose();
    for (const m of this.keepMats) m.dispose && m.dispose();
    this.bunGeo.dispose(); this.foldGeo.dispose();
    this.beamGeo.dispose(); this.ringGeo.dispose();
  }
}
function disposeTree(o, keep) {
  o.traverse(c => {
    if (!c.isMesh) return;
    c.geometry && c.geometry.dispose();
    if (c.material && c.material.dispose && !(keep && keep.has(c.material))) c.material.dispose();
  });
}
