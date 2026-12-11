// 侠刃 · 主程序：渲染、主循环、菜单流程、模式（闯关 / 自由混战 / 联机）。
import * as THREE from 'three';
import { MAPS, buildWorld } from './world.js';
import { WEAPONS, WEAPON_IDS, MOVES } from './moves.js';
import { createFX } from './fx.js';
import { createAudio } from './audio.js';
import { createNet } from './net.js';
import { Fighter, WeaponPickups, separateFighters, ROBES, weaponName, EXTRA_MOVES, getMove } from './fighter.js';
import { AIController, DIFFICULTY } from './ai.js';
import { createInput } from './input.js';
import { createCameraRig } from './camera.js';
import { createHUD } from './hud.js';
import { PLUGINS } from './plugins/index.js';

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const pick = a => a[Math.floor(Math.random() * a.length)];
const WIDS = (WEAPON_IDS && WEAPON_IDS.length) ? WEAPON_IDS : Object.keys(WEAPONS || {});
const wInfo = w => (WEAPONS && WEAPONS[w]) || { name: w, desc: '' };

// ------------------------------------------------------------------ 设置
const SKEY = 'xiaren.settings.v1';
const settings = Object.assign({
  vol: 0.8, music: true, quality: 1, sens: 1, invert: false,
  name: '', weapon: 'sword', robe: 0,
  ai: 3, diff: 'normal', win: 'k10',
}, (() => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } })());
if (!WIDS.includes(settings.weapon)) settings.weapon = WIDS[0] || 'sword';
const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } };

// ------------------------------------------------------------------ 渲染
const canvas = $('#game');
// 中/高画质走后处理（look.js），场景渲染进多重采样目标，canvas 自身的 MSAA 就是白花的钱；
// 低画质不开后处理，那时才需要 canvas 的抗锯齿。多重采样目标要 WebGL2，老设备上保留 canvas 抗锯齿。
const hasWebGL2 = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } })();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !(settings.quality >= 1 && hasWebGL2), powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 600);
camera.position.set(0, 6, 14);

function applyQuality() {
  const q = settings.quality;
  const dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(q === 0 ? Math.min(dpr, 1) * 0.75 : q === 1 ? Math.min(dpr, 1.5) : Math.min(dpr, 2));
  const sh = q > 0;
  const type = q === 2 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  if (renderer.shadowMap.enabled !== sh || renderer.shadowMap.type !== type) {
    renderer.shadowMap.enabled = sh; renderer.shadowMap.type = type;
    scene.traverse(o => {
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; });
    });
  }
  renderer.setSize(innerWidth, innerHeight, false);
}
function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
}
window.addEventListener('resize', onResize);
applyQuality(); onResize();

// ------------------------------------------------------------------ 子系统
const fx = createFX(scene, camera);
const audio = createAudio();
audio.setVolume(settings.vol);
const input = createInput(canvas);
input.sensitivity = settings.sens;
input.state.invertY = settings.invert;
const rig = createCameraRig(camera);
const hud = createHUD($('#hud'));

// ------------------------------------------------------------------ 插件
// 每个插件是 (api) => ({ ...钩子 })。钩子见 SPEC.md 的「插件」一节。
const hooks = {};
function emit(name, ...args) {
  const list = hooks[name];
  if (!list) return undefined;
  let ret;
  for (const fn of list) { try { const r = fn(...args); if (r !== undefined) ret = r; } catch (e) { console.warn('[plugin ' + name + ']', e); } }
  return ret;
}
// 慢镜头系数：所有插件返回的数字相乘（emit 只保留最后一个返回值，会吃掉别的插件的慢镜）
function emitScale(name, ...args) {
  const list = hooks[name];
  let k = 1;
  if (list) for (const fn of list) { try { const r = fn(...args); if (typeof r === 'number' && r >= 0 && r < 1e3) k *= r; } catch (e) { console.warn('[plugin ' + name + ']', e); } }
  return k;
}
let pluginApi = null;
const lockHint = document.createElement('div');
lockHint.id = 'lockHint'; lockHint.textContent = '点击画面锁定鼠标 · 鼠标转动镜头';
lockHint.style.display = 'none';
document.body.appendChild(lockHint);

// ------------------------------------------------------------------ 游戏状态
const G = {
  mode: null,          // 'attract' | 'story' | 'free' | 'online'
  running: false, paused: false, over: false,
  world: null, mapId: null, pickups: null,
  fighters: [], player: null, ais: new Map(),
  time: 0, matchT: 0, timeLimit: 0, killTarget: 10, lockT: 0,
  diff: 'normal',
  wave: 0, score: 0, waveState: 'idle', waveT: 0,
  net: null, online: null, // { roster, scores, profiles }
  lastMatch: null,
};

const SURNAMES = ['萧', '柳', '韩', '沈', '顾', '秦', '燕', '楚', '陆', '苏', '裴', '温', '厉', '闻', '谢', '霍', '岳', '庞'];
const GIVEN = ['寒舟', '青崖', '无咎', '惊鸿', '孤城', '听雨', '断水', '长风', '白石', '望川', '霜行', '乘云', '不归', '夜阑', '松年', '照影', '归鸿', '铁衣'];
const TITLES = ['', '', '', '刀客', '剑客', '游侠', '镖师', '浪人', '护法'];
function botName(used) {
  for (let i = 0; i < 30; i++) {
    const n = pick(SURNAMES) + pick(GIVEN);
    if (!used || !used.has(n)) { used && used.add(n); return n; }
  }
  return '无名客';
}
const HAIRS = ['bun', 'long', 'bald', 'hat'];
function robeColors(i, hair) {
  const r = ROBES[((i % ROBES.length) + ROBES.length) % ROBES.length];
  return { primary: r.primary, secondary: r.secondary, hair: hair || 'bun' };
}

// ------------------------------------------------------------------ 战斗上下文（Fighter 回调）
const _tmp = new THREE.Vector3();
const ctx = {
  scene, fx,
  fighters: () => G.fighters,
  sfx(name, pos, opts = {}) {
    if (G.mode === 'attract' || !G.running) return;
    let vol = opts.vol == null ? 1 : opts.vol;
    if (pos) {
      const ref = G.player ? G.player.pos : camera.position;
      const d = ref.distanceTo(pos);
      vol *= clamp(1.15 - d / 28, 0, 1);
    }
    if (vol > 0.02) audio.play(name, { vol, pitch: opts.pitch || 1 });
  },
  shake(i, d) { if (G.mode !== 'attract') rig.shake(i, d); },
  dealHit, onDeath,
  resolveMove(f, id) { return emit('resolveMove', f, id) || null; },
  onMoveStart(f, mv, id) {
    emit('moveStart', f, mv, id);
    if (mv.qiCost) {
      fx.burst(_tmp.set(f.pos.x, f.pos.y + 1, f.pos.z).clone(), 0xffd27a);
      ctx.sfx('special', f.pos, { vol: 1 });
      if (f === G.player) { rig.kick(10); rig.shake(0.15, 0.3); }
    }
    if (f === G.player) {
      if (mv.name && !/^light/.test(id)) hud.moveName(mv.name);
      if (id === 'dashAtk') rig.kick(5);
    }
  },
  onHitWindow(f, h) {
    if (h.aoe) {
      fx.ring(new THREE.Vector3(f.pos.x, f.pos.y + 0.08, f.pos.z), h.aoe, f.move && f.move.qiCost ? 0xffd27a : 0xe8dcc0);
      if (G.player && G.player.pos.distanceTo(f.pos) < 10) rig.shake(0.18, 0.25);
    }
  },
  tryPickup(f) {
    const pk = G.pickups;
    if (!pk) return false;
    const it = pk.nearest(f.pos, 1.5);
    if (!it) return false;
    const got = pk.take(it.i);
    if (!got) return false;
    const at = new THREE.Vector3(it.pos.x, it.pos.y + 1.2, it.pos.z);
    if (got.kind === 'weapon') {
      // 双槽（B2）：优先填空的副槽；两槽都满就换下当前槽，旧武器掉回地上，能再捡回来
      const old = f.gainWeapon(got.weapon);
      if (old) dropWeaponAt(f, old, at);
      fx.burst(new THREE.Vector3(it.pos.x, it.pos.y + 1, it.pos.z), 0xffd38a);
      if (f === G.player) hud.hint('获得兵器：' + wInfo(got.weapon).name + (old ? '（换下 ' + wInfo(old).name + '）' : ''), 2);
    } else {
      // 血包/毒包不进受击管线：那条路会被盾挡、被弹反返气、被复活无敌吞掉，还会把人强行转 180°
      const d = got.amount || (got.toxic ? 15 : 30);
      if (got.toxic) {
        f.hp = Math.max(1, f.hp - d);            // 保底 1 点，毒包不可致死
        f.flash = 0.7; f.hitStop = 0.05;
        fx.burst(new THREE.Vector3(it.pos.x, it.pos.y + 1, it.pos.z), 0x5fa9a0);
        if (f === G.player) { fx.text(at, '-' + d, 0x8fd0c4); hud.hint('青团有毒！', 1.4); }
      } else {
        f.hp = Math.min(f.maxHp, f.hp + d);
        fx.burst(new THREE.Vector3(it.pos.x, it.pos.y + 1, it.pos.z), 0x9fe0b0);
        if (f === G.player) fx.text(at, '+' + d, 0x9fe0b0);
      }
    }
    ctx.sfx('pickup', f.pos);
    if (G.mode === 'online' && G.net) G.net.send({ type: 'pick', i: it.i, k: got.kind, w: got.weapon || null, by: f.id });
    return true;
  },
  onQiFull(f) {
    if (f === G.player) { audio.play('qiFull', { vol: 0.8 }); hud.hint('气已满 · 按 Q 施展绝招', 2.2); }
  },
  // 主动丢弃武器（H 键）：掉在脚边，走 dynamic 拾取物，30 秒没人捡就消失。
  // 地上的东西是纯本地表现（和 A1 打碎坛子掉落一致，两端各自不同步）；
  // "手上现在拿什么"由快照里的 slots/slot 同步，对方看得到换手。
  onDrop(f, w) {
    dropWeaponAt(f, w, new THREE.Vector3(f.pos.x, f.pos.y + 1.0, f.pos.z));
    if (f === G.player) hud.hint('丢下 ' + wInfo(w).name, 1.4);
  },
};

// 把一把武器丢到场上（脚边向外轻抛）。动态拾取物不进 pickState，纯本地表现。
function dropWeaponAt(f, w, at) {
  const pk = G.pickups;
  if (!pk || !pk.spawnAt) return;
  const fx0 = Math.sin(f.ry), fz0 = Math.cos(f.ry);
  const pos = new THREE.Vector3(f.pos.x + fx0 * 0.6, f.pos.y + 0.9, f.pos.z + fz0 * 0.6);
  const it = pk.spawnAt('weapon', pos, { weapon: w });
  it.vx = fx0 * 1.6; it.vz = fz0 * 1.6; it.vy = 2.4;
  it.grounded = false;
  fx.burst(new THREE.Vector3(pos.x, pos.y, pos.z), 0xffd38a);
  ctx.sfx('pickup', f.pos, { pitch: 0.9 });
}

function byId(id) { return G.fighters.find(f => f.id === id) || null; }
function ownedLocally(f) { return f && f.local; }

// 命中：攻击方本地检测
function dealHit(att, vic, info) {
  if (vic.local) {
    const r = vic.receiveHit(info, att);
    if (!r) return;
    applyHitResult(att, vic, info, r);
    if (G.mode === 'online' && G.net) G.net.send({ type: 'hitres', a: att.id, v: vic.id, r, info: slimInfo(info) });
  } else if (G.mode === 'online' && G.net) {
    if (vic.isInvulnerable()) return;
    // 受害方权威：发送命中请求
    G.net.send({ type: 'hit', target: vic.id, attacker: att.id, info });
    att.hitStop = Math.max(att.hitStop, 0.04); // 本地手感预测
  }
}
function slimInfo(i) { return { knock: i.knock, special: i.special, dir: i.dir, weapon: i.weapon, moveName: i.moveName }; }

function applyHitResult(att, vic, info, r) {
  const dir = info.dir || { x: 0, z: 1 };
  const pos = new THREE.Vector3(vic.pos.x - dir.x * 0.25, vic.pos.y + 1.15, vic.pos.z - dir.z * 0.25);
  const dv = new THREE.Vector3(dir.x, 0.25, dir.z).normalize();
  const involved = att === G.player || vic === G.player;
  const heavy = info.knock && info.knock !== 'light';
  emit('hit', att, vic, info, r, pos);
  if (r.type === 'hit') {
    fx.spark(pos, dv, heavy ? 0xffd9a0 : 0xfff2d8);
    fx.blood(pos, dv, heavy ? 1.4 : 0.8);
    // 连段递减生效时飘字转灰，让玩家看得见"这一下变轻了"（第 1 段仍是正常色）
    const chained = !info.special && !info.guardBreak && (vic.hitChain || 0) >= 2;
    fx.text(pos.clone().setY(pos.y + 0.6), String(Math.max(1, Math.round(r.dmg))),
      chained ? 0xc8c0b4 : info.special ? 0xffcc55 : heavy ? 0xffb070 : 0xffffff);
    ctx.sfx(heavy || info.special ? 'hitHeavy' : 'hit', vic.pos, { pitch: 0.9 + Math.random() * 0.2 });
    if (info.special) fx.burst(pos, 0xffd27a);
    if (involved) rig.shake(info.special ? 0.35 : heavy ? 0.22 : 0.1, heavy ? 0.25 : 0.14);
    if (vic === G.player) {
      hud.flashDamage();
      // 方向指示：info.dir 是"打在身上的方向"，正好是从攻击者指向受害者的向量
      if (hud.hitFrom) hud.hitFrom(dir.x, dir.z, !!(heavy || info.special), rig.yaw);
    }
    if (r.killed) { ctx.sfx('ko', vic.pos); if (involved) rig.kick(6); }
  } else if (r.type === 'block') {
    fx.spark(pos, dv, 0xffe2a0);
    ctx.sfx('block', vic.pos, { pitch: 0.95 + Math.random() * 0.1 });
    if (involved) rig.shake(0.06, 0.1);
  } else if (r.type === 'guardBreak') {
    fx.spark(pos, dv, 0xff8a50); fx.burst(pos, 0xff7040);
    fx.text(pos.clone().setY(pos.y + 0.7), '破防', 0xff6a48);
    ctx.sfx('guardBreak', vic.pos);
    if (involved) rig.shake(0.25, 0.25);
  } else if (r.type === 'parry') {
    fx.spark(pos, dv, 0xfff0b0); fx.spark(pos, dv.clone().negate(), 0xfff0b0);
    fx.ring(new THREE.Vector3(vic.pos.x, vic.pos.y + 1.1, vic.pos.z), 1.2, 0xfff0b0);
    fx.text(pos.clone().setY(pos.y + 0.7), '弹反', 0xffe08a);
    ctx.sfx('parry', vic.pos);
    if (involved) { rig.shake(0.2, 0.2); if (vic === G.player) hud.hint('弹反！趁势反击', 1.2); }
  }
  if (att.local) att.onHitConfirmed(r, info);
}

// 死亡（由所有者调用）
function onDeath(f, killer, cause) {
  if (G.mode === 'attract') { f.respawnT = 2.5; return; }
  emit('death', f, killer, cause);
  const wn = killer ? weaponName(killer.weapon) : '';
  if (G.mode === 'online') {
    f.respawnT = 3;
    G.net && G.net.send({ type: 'death', v: f.id, k: killer ? killer.id : null, w: killer ? killer.weapon : null, cause: cause || null });
    handleDeathFeed(f, killer, wn, cause);
    if (G.net && G.net.isHost) hostScoreDeath(f.id, killer ? killer.id : null);
    return;
  }
  handleDeathFeed(f, killer, wn, cause);
  if (killer && killer !== f) killer.kills++;
  if (G.mode === 'free') f.respawnT = 3;
  if (G.mode === 'story') {
    if (f === G.player) { G.waveState = 'dead'; G.waveT = 2.8; hud.center('败 北', '侠客倒下了', 2.6, 'red'); }
    else { f.removeT = 3.2; if (killer === G.player) G.score += 100 + Math.min(10, G.player.combo) * 10; }
  }
}
function handleDeathFeed(f, killer, wn, cause) {
  const me = killer && killer === G.player, meDied = f === G.player;
  hud.kill(killer && killer !== f ? killer.name : null, f.name, wn, { me, meDied, cause });
  if (meDied && G.mode !== 'story') hud.center('阵 亡', '三息之后重返战场', 2.6, 'red');
  if (me && !meDied) hud.hint('击败 ' + f.name, 1.6);
}

// ------------------------------------------------------------------ 地图 / 角色管理
function setWorld(mapId) {
  if (G.world && G.mapId === mapId) return G.world;
  emit('worldWillChange', mapId);
  if (G.pickups) { G.pickups.dispose(); G.pickups = null; }
  if (G.world) { try { G.world.dispose(); } catch (e) { console.warn(e); } G.world = null; }
  scene.fog = null; scene.background = null;
  G.world = buildWorld(scene, renderer, mapId);
  G.mapId = G.world.id || mapId;
  // 特效的地面函数：火花落地弹跳、血滴留渍、脚印贴合桥面/台阶都靠它；不接就默认 y=0
  try { fx.setGround(G.world.groundAt ? (x, z, y) => G.world.groundAt(x, z, y) : null); } catch (e) { fx.setGround(null); }
  rig.setWorld(G.world);
  emit('worldChanged', G.world);
  G.pickups = new WeaponPickups(scene, G.world, (Math.random() * 1e9) | 0);
  G.pickups.autoRespawn = !(G.mode === 'online' && G.net && !G.net.isHost);
  G.pickups.onRespawn = it => { if (G.mode === 'online' && G.net && G.net.isHost) G.net.send({ type: 'wspawn', i: it.i, k: it.kind, w: it.weapon }); };
  applyQuality();
  renderer.compile && renderer.compile(scene, camera);
  return G.world;
}

function clearFighters() {
  for (const f of G.fighters) f.dispose();
  G.fighters = []; G.ais.clear(); G.player = null;
}
function removeFighter(f) {
  const i = G.fighters.indexOf(f);
  if (i >= 0) G.fighters.splice(i, 1);
  G.ais.delete(f);
  f.dispose();
}

function addFighter(opts) {
  const f = new Fighter(Object.assign({ ctx }, opts));
  f.robe = opts.robe || 0; f.hair = (opts.colors && opts.colors.hair) || 'bun';
  G.fighters.push(f);
  return f;
}
function addBot(opts, diff) {
  const robe = opts.robe != null ? opts.robe : Math.floor(Math.random() * ROBES.length);
  const hair = opts.hair || pick(HAIRS);
  const f = addFighter(Object.assign({ isBot: true, local: true, weapon: pick(WIDS), colors: robeColors(robe, hair), robe }, opts));
  const ai = new AIController(f, diff || 'normal', { fighters: () => G.fighters, world: () => G.world, pickups: () => G.pickups });
  G.ais.set(f, ai);
  return f;
}

function spawnFar(exclude) {
  const pts = (G.world && G.world.spawnPoints) || [new THREE.Vector3()];
  let best = pts[0], bs = -1;
  for (const p of pts) {
    let md = 1e9;
    for (const o of G.fighters) if (o !== exclude && o.alive) md = Math.min(md, o.pos.distanceTo(p));
    md += Math.random() * 3;
    if (md > bs) { bs = md; best = p; }
  }
  return best;
}
function faceCenter(p) {
  const b = G.world && G.world.bounds;
  const cx = b ? (b.minX + b.maxX) / 2 : 0, cz = b ? (b.minZ + b.maxZ) / 2 : 0;
  return Math.atan2(cx - p.x, cz - p.z);
}
function placeAt(f, p) {
  const ry = faceCenter(p);
  f.respawn(p, ry);
  f.spawnProt = 0.5;
}

// ------------------------------------------------------------------ 屏幕切换
let navStack = [];
function show(id, push = true) {
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 'scr-' + id));
  if (push) navStack.push(id);
  const anyMenu = !!id;
  hudVisible();
  if (anyMenu) input.setPointerLockWanted(false);
}
function hideScreens() { $$('.screen').forEach(s => s.classList.remove('on')); navStack = []; }
function back() {
  navStack.pop();
  const prev = navStack[navStack.length - 1];
  if (prev) show(prev, false);
  else if (G.running) hideScreens();
  else show('menu');
}
$$('[data-back]').forEach(b => b.addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); back(); }));
function hudVisible() {
  const on = G.running && G.mode !== 'attract';
  hud.show(on);
}

function fade(on) { $('#fade').classList.toggle('on', on); }
const wait = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ 演示（标题背景）
function startAttract() {
  G.mode = 'attract'; G.running = false; G.over = false; G.paused = false;
  clearFighters();
  const mid = G.mapId || (MAPS[0] && MAPS[0].id);
  setWorld(mid);
  const used = new Set();
  for (let i = 0; i < 2; i++) {
    const f = addBot({ id: 'demo' + i, name: botName(used) }, 'hard');
    placeAt(f, G.world.spawnPoints[i * 3 % G.world.spawnPoints.length] || new THREE.Vector3(i * 3, 0, 0));
  }
  // 两人站近一些
  if (G.fighters.length === 2) {
    const a = G.fighters[0], b = G.fighters[1];
    const p = G.world.spawnPoints[0] || new THREE.Vector3();
    a.pos.copy(p); b.pos.set(p.x + 3, a.pos.y, p.z);
    b.pos.y = G.world.groundAt(b.pos.x, b.pos.z, p.y + 1);
  }
  hudVisible();
}
let attractAng = 0;
function updateAttract(dt) {
  for (const [f, ai] of G.ais) ai.update(dt);
  for (const f of G.fighters) f.update(dt, G.world);
  separateFighters(G.fighters);
  for (const f of G.fighters) {
    if (!f.alive && f.respawnT != null) {
      f.respawnT -= dt;
      if (f.respawnT <= 0) { f.respawnT = null; const p = spawnFar(f); f.respawn(p, faceCenter(p)); f.setWeapon(pick(WIDS)); }
    }
  }
  attractAng += dt * 0.07;
  const a = G.fighters[0], b = G.fighters[1];
  const c = a && b ? _tmp.copy(a.pos).add(b.pos).multiplyScalar(0.5) : _tmp.set(0, 0, 0);
  const R = 9;
  const tx = c.x + Math.sin(attractAng) * R, tz = c.z + Math.cos(attractAng) * R, ty = c.y + 3.2;
  const k = 1 - Math.exp(-dt * 1.5);
  camera.position.x += (tx - camera.position.x) * k;
  camera.position.y += (ty - camera.position.y) * k;
  camera.position.z += (tz - camera.position.z) * k;
  if (!G._attLook) G._attLook = c.clone();
  G._attLook.lerp(c, k);
  camera.lookAt(G._attLook.x, G._attLook.y + 1.1, G._attLook.z);
}

// ------------------------------------------------------------------ 开始比赛（通用）
function makePlayer(id) {
  const name = (settings.name || '').trim() || '无名侠客';
  const robe = settings.robe | 0;
  const hair = settings.hair || 'bun';
  const f = addFighter({ id: id || 'me', name, isPlayer: true, local: true, weapon: settings.weapon, colors: robeColors(robe, hair), robe });
  G.player = f;
  return f;
}

function beginMatchCommon() {
  G.running = true; G.over = false; G.paused = false;
  G.matchT = 0; G.countdown = 4.2; G.lastCount = 5; G.endT = 0; G.slowT = 0; G.menuOpen = false;
  hideScreens();
  hud.reset();
  hudVisible();
  input.clearBuffer();
  input.setPointerLockWanted(true);
  input.requestLock();
  // 同一张图重开一局时 world 被复用，拾取物状态还停在上一局，这里复原
  if (G.pickups) G.pickups.reset();
  if (G.pickups) G.pickups.autoRespawn = !(G.mode === 'online' && G.net && !G.net.isHost);
  if (G.player) rig.snapBehind(G.player.pos, G.player.ry);
  rig.curDist = rig.dist;
  audio.setMusic(settings.music);
  emit('matchStart', G.mode);
}

async function startFree(opts = {}) {
  fade(true); await wait(350);
  G.mode = 'free';
  G.diff = opts.diff || settings.diff;
  const win = opts.win || settings.win;
  G.killTarget = win[0] === 'k' ? parseInt(win.slice(1), 10) : 0;
  G.timeLimit = win[0] === 't' ? parseInt(win.slice(1), 10) * 60 : 0;
  clearFighters();
  setWorld(opts.map || G.selMap || (MAPS[0] && MAPS[0].id));
  const used = new Set([settings.name]);
  const p = makePlayer();
  placeAt(p, G.world.spawnPoints[0]);
  const n = clamp(opts.ai != null ? opts.ai : settings.ai, 1, 5);
  for (let i = 0; i < n; i++) {
    const b = addBot({ id: 'bot' + i, name: botName(used) }, G.diff);
    placeAt(b, spawnFar(b));
  }
  G.lastMatch = { kind: 'free', opts: Object.assign({}, opts) };
  beginMatchCommon();
  G.startMsg = ['开 战', G.killTarget ? '先击败 ' + G.killTarget + ' 人者胜' : '限时 ' + (G.timeLimit / 60) + ' 分钟'];
  hud.center('回合开始', MAPS.find(m => m.id === G.mapId) ? MAPS.find(m => m.id === G.mapId).name : '', 1.1, 'gold');
  fade(false);
}

// ---- 闯关 ----
function waveConfig(n) {
  return {
    count: Math.min(5, 1 + Math.floor(n / 2)),
    diff: n <= 2 ? 'easy' : n <= 5 ? 'normal' : 'hard',
    hpMul: 1 + Math.max(0, n - 6) * 0.12,
    map: MAPS.length ? MAPS[Math.floor((n - 1) / 3) % MAPS.length].id : null,
  };
}
async function startStory() {
  fade(true); await wait(350);
  G.mode = 'story';
  G.wave = 0; G.score = 0;
  clearFighters();
  const cfg = waveConfig(1);
  setWorld(cfg.map);
  const p = makePlayer();
  p.team = 'hero';
  placeAt(p, G.world.spawnPoints[0]);
  G.lastMatch = { kind: 'story' };
  beginMatchCommon();
  G.countdown = 0;
  nextWave();
  fade(false);
}
function nextWave() {
  G.wave++;
  G.waveState = 'intro'; G.waveT = 2.6;
  const cfg = waveConfig(G.wave);
  const intro = emit('waveIntro', G.wave, cfg);
  if (intro) hud.center(intro[0], intro[1], 2.8, 'gold');
  else hud.center('第 ' + G.wave + ' 波', cfg.count + ' 名敌人 · ' + DIFFICULTY[cfg.diff].name, 2.4, 'gold');
  audio.play('countdown', { vol: 0.7 });
}
async function spawnWave() {
  const cfg = waveConfig(G.wave);
  if (cfg.map && cfg.map !== G.mapId) {
    fade(true); await wait(350);
    // 移除残余敌人
    for (const f of G.fighters.slice()) if (f !== G.player) removeFighter(f);
    setWorld(cfg.map);
    placeAt(G.player, G.world.spawnPoints[0]);
    rig.snapBehind(G.player.pos, G.player.ry);
    const m = MAPS.find(x => x.id === cfg.map);
    if (m) hud.hint('来到 · ' + m.name, 2.5);
    fade(false);
  }
  const used = new Set(G.fighters.map(f => f.name));
  if (!emit('spawnWave', G.wave, cfg)) for (let i = 0; i < cfg.count; i++) {
    const b = addBot({ id: 'w' + G.wave + '-' + i, name: botName(used), team: 'foe' }, cfg.diff);
    b.maxHp = b.hp = Math.round(100 * cfg.hpMul);
    placeAt(b, spawnFar(b));
    b.spawnProt = 1.0;
    fx.burst(new THREE.Vector3(b.pos.x, b.pos.y + 1, b.pos.z), 0x8a6a4a);
  }
  G.waveState = 'fight';
}
function updateStory(dt) {
  if (G.waveState === 'intro') {
    G.waveT -= dt;
    if (G.waveT <= 0) { G.waveState = 'spawning'; spawnWave(); }
  } else if (G.waveState === 'fight') {
    const left = G.fighters.filter(f => f !== G.player && (f.alive || f.removeT > 0)).length;
    const aliveFoes = G.fighters.filter(f => f !== G.player && f.alive).length;
    if (aliveFoes === 0 && G.player.alive && G.wave >= 12) {
      G.waveState = 'won'; G.score += 2000 + Math.round(G.player.hp) * 5;
      endMatch(true, '十二关尽破 · 总得分 ' + G.score);
    } else if (aliveFoes === 0 && G.player.alive) {
      G.waveState = 'clear'; G.waveT = 3;
      const bonus = 200 * G.wave + Math.round(G.player.hp);
      G.score += bonus;
      const heal = Math.round(G.player.maxHp * 0.5);
      G.player.hp = Math.min(G.player.maxHp, G.player.hp + heal);
      hud.center('过 关', '奖励 ' + bonus + ' 分 · 回复 ' + heal + ' 点气血', 2.6, 'gold');
      audio.play('win', { vol: 0.7 });
      fx.burst(new THREE.Vector3(G.player.pos.x, G.player.pos.y + 1, G.player.pos.z), 0x9fe0b0);
    }
    void left;
  } else if (G.waveState === 'clear') {
    G.waveT -= dt;
    if (G.waveT <= 0) nextWave();
  } else if (G.waveState === 'dead') {
    G.waveT -= dt;
    if (G.waveT <= 0 && !G.over) endMatch(false, '止步第 ' + G.wave + ' 波 · 得分 ' + G.score);
  }
  // 清理倒下的敌人
  for (const f of G.fighters.slice()) {
    if (f !== G.player && !f.alive && f.removeT != null) {
      f.removeT -= dt;
      if (f.removeT <= 0) removeFighter(f);
    }
  }
}

// ------------------------------------------------------------------ 联机
G.profiles = new Map();   // id -> { name, weapon, robe, hair }
G.lobbyCfg = { map: MAPS[0] ? MAPS[0].id : null, ai: 1, diff: 'normal', kills: 10 };
G.hostId = null;

function myProfile() {
  return { name: (settings.name || '').trim() || '无名侠客', weapon: settings.weapon, robe: settings.robe | 0, hair: settings.hair || 'bun' };
}
function netErr(text) { const e = $('#netErr'); if (e) e.textContent = text || ''; }

function setupNet(net) {
  net.on('message', (msg, from) => { try { onNetMsg(msg, from); } catch (e) { console.error('[net msg]', e, msg); } });
  net.on('join', (id, name) => {
    const p = G.profiles.get(id) || {};
    G.profiles.set(id, Object.assign({ weapon: 'sword', robe: 0, hair: 'bun' }, p, { name: p.name || name }));
    if (net.isHost) {
      broadcastLobby();
      if (G.mode === 'online' && G.running && !G.over) sendStartTo(id);
    }
    renderLobby();
    if (G.mode === 'online' && G.running) hud.hint((name || '侠客') + ' 加入了战局', 2);
  });
  net.on('leave', id => {
    const p = G.profiles.get(id);
    G.profiles.delete(id);
    const f = byId(id);
    if (f && !f.local) removeFighter(f);
    if (net.isHost) { delete (G.scores || {})[id]; broadcastLobby(); }
    renderLobby();
    if (G.mode === 'online' && G.running && p) hud.hint(p.name + ' 离开了战局', 2);
  });
  net.on('error', err => {
    console.warn('[net]', err);
    const text = (err && err.message) || '联机出错';
    if (err && err.code === 'host-left') {
      leaveOnline();
      show('menu'); navStack = ['menu'];
      if (G.mode !== 'attract') startAttract();
      setTimeout(() => alertBox(text), 50);
      return;
    }
    netErr(text);
  });
}

function alertBox(text) {
  hud.show(false);
  const d = document.createElement('div');
  d.className = 'screen overlay on';
  d.style.zIndex = 40;
  d.innerHTML = `<div class="panel narrow"><h2>提示</h2><p class="note" style="text-align:center;font-size:15px"></p><div class="btns"><button class="primary">好</button></div></div>`;
  d.querySelector('p').textContent = text;
  d.querySelector('button').onclick = () => d.remove();
  $('#ui').appendChild(d);
}

function leaveOnline() {
  if (G.net) { try { G.net.close(); } catch (e) { /* ignore */ } }
  G.net = null; G.profiles.clear(); G.hostId = null;
  if (G.mode === 'online') { G.running = false; G.over = false; clearFighters(); }
  $('#lobby').style.display = 'none';
  $('#onlineEntry').style.display = '';
  $('#onlineBack').style.display = '';
}

async function hostRoom() {
  netErr('正在创建房间…');
  leaveOnline();
  const net = createNet();
  G.net = net; setupNet(net);
  try {
    const code = await net.host(myProfile().name);
    G.hostId = net.myId;
    G.profiles.set(net.myId, myProfile());
    netErr('');
    enterLobby(code);
  } catch (e) { netErr((e && e.message) || '创建房间失败'); leaveOnline(); }
}
async function joinRoom() {
  const code = ($('#inCode').value || '').trim().toUpperCase();
  if (code.length !== 5) { netErr('请输入 5 位房间码'); return; }
  netErr('正在加入房间…');
  leaveOnline();
  const net = createNet();
  G.net = net; setupNet(net);
  try {
    await net.join(code, myProfile().name);
    G.profiles.set(net.myId, myProfile());
    net.send({ type: 'profile', p: myProfile() });
    netErr('');
    enterLobby(net.roomCode || code);
  } catch (e) { netErr((e && e.message) || '加入失败'); leaveOnline(); }
}

function enterLobby(code) {
  $('#onlineEntry').style.display = 'none';
  $('#onlineBack').style.display = 'none';
  $('#lobby').style.display = '';
  $('#roomCode').textContent = code;
  const host = G.net && G.net.isHost;
  $('#hostOpts').style.display = host ? '' : 'none';
  $('#btnStartNet').style.display = host ? '' : 'none';
  $('#lobbyNote').textContent = host ? '把房间码发给好友。人齐后点击「开始」，比赛中途也可加入。' : '已入座，等待房主开始…';
  buildLobbyOpts();
  renderLobby();
  if (host) broadcastLobby();
}

function lobbyPlayers() {
  const out = [];
  if (!G.net) return out;
  const ids = [G.net.myId, ...G.net.peers.keys()];
  for (const id of ids) {
    const p = G.profiles.get(id) || { name: (G.net.peers.get(id) || {}).name || '侠客', weapon: 'sword', robe: 0 };
    out.push(Object.assign({ id }, p));
  }
  return out;
}
function broadcastLobby() {
  if (!G.net || !G.net.isHost) return;
  G.net.send({ type: 'lobby', hostId: G.net.myId, players: lobbyPlayers(), cfg: G.lobbyCfg });
}
function renderLobby() {
  const ul = $('#plist');
  if (!ul || !G.net) return;
  const list = lobbyPlayers();
  ul.innerHTML = '';
  for (const p of list) {
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.textContent = p.name + (p.id === G.net.myId ? '（你）' : '');
    const t = document.createElement('span');
    t.className = 'tag';
    t.textContent = wInfo(p.weapon).name + (p.id === G.hostId ? ' · 房主' : '');
    li.append(n, t); ul.appendChild(li);
  }
  if (G.lobbyCfg.ai > 0) {
    const li = document.createElement('li');
    li.innerHTML = `<span>电脑对手 × ${G.lobbyCfg.ai}</span><span class="tag">${DIFFICULTY[G.lobbyCfg.diff] ? DIFFICULTY[G.lobbyCfg.diff].name : ''}</span>`;
    ul.appendChild(li);
  }
  const m = MAPS.find(x => x.id === G.lobbyCfg.map);
  if (!G.net.isHost) $('#lobbyNote').textContent = '已入座，等待房主开始… 地图：' + (m ? m.name : '') + ' · 击败 ' + G.lobbyCfg.kills + ' 人获胜';
}
function buildLobbyOpts() {
  seg('#lobMap', MAPS.map(m => [m.id, m.name]), G.lobbyCfg.map, v => { G.lobbyCfg.map = v; broadcastLobby(); renderLobby(); });
  seg('#lobAi', [0, 1, 2, 3, 4].map(n => [n, String(n)]), G.lobbyCfg.ai, v => { G.lobbyCfg.ai = v; broadcastLobby(); renderLobby(); });
  seg('#lobDiff', Object.keys(DIFFICULTY).map(k => [k, DIFFICULTY[k].name]), G.lobbyCfg.diff, v => { G.lobbyCfg.diff = v; broadcastLobby(); renderLobby(); });
  seg('#lobKills', [5, 10, 20].map(n => [n, String(n)]), G.lobbyCfg.kills, v => { G.lobbyCfg.kills = v; broadcastLobby(); renderLobby(); });
}

function hostStartMatch() {
  if (!G.net || !G.net.isHost) return;
  const world = setWorld(G.lobbyCfg.map);
  const sp = world.spawnPoints;
  const players = lobbyPlayers().map((p, i) => Object.assign({}, p, { sp: v3a(sp[i % sp.length]) }));
  const used = new Set(players.map(p => p.name));
  const bots = [];
  for (let i = 0; i < G.lobbyCfg.ai; i++) {
    bots.push({ id: 'hb' + i + '-' + (G.net.roomCode || 'x'), name: botName(used), weapon: pick(WIDS), robe: Math.floor(Math.random() * ROBES.length), hair: pick(HAIRS), bot: true, sp: v3a(sp[(players.length + i) % sp.length]) });
  }
  G.scores = {};
  for (const p of players.concat(bots)) G.scores[p.id] = { k: 0, d: 0 };
  const msg = { type: 'start', map: G.mapId, cfg: { kills: G.lobbyCfg.kills, diff: G.lobbyCfg.diff }, players, bots, picks: pickState(), scores: G.scores };
  G.net.send(msg);
  startOnlineMatch(msg);
}
const v3a = v => v ? [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)] : [0, 0, 0];
function pickState() { return G.pickups ? G.pickups.items.filter(it => !it.dynamic).map(it => ({ k: it.kind || 'weapon', w: it.weapon, a: it.active ? 1 : 0 })) : []; }

// 中途加入：把当前战局发给新人
function sendStartTo(id) {
  const players = [], bots = [];
  for (const f of G.fighters) {
    const e = { id: f.id, name: f.name, weapon: f.weapon, robe: f.robe || 0, hair: f.hair || 'bun', sp: v3a(f.pos), ry: f.ry };
    (f.isBot ? bots : players).push(e);
  }
  const prof = G.profiles.get(id) || { name: '侠客', weapon: 'sword', robe: 0 };
  const sp = spawnFar(null);
  players.push(Object.assign({ id }, prof, { sp: v3a(sp) }));
  if (!G.scores[id]) G.scores[id] = { k: 0, d: 0 };
  G.net.send({ type: 'start', map: G.mapId, cfg: { kills: G.killTarget, diff: G.lobbyCfg.diff }, players, bots, picks: pickState(), scores: G.scores, elapsed: G.matchT, late: true }, id);
  G.net.send({ type: 'score', scores: G.scores });
}

function startOnlineMatch(msg) {
  G.mode = 'online';
  G.over = false;
  clearFighters();
  setWorld(msg.map);
  if (G.pickups && msg.picks) msg.picks.forEach((p, i) => G.pickups.setItem(i, p.w, !!p.a));
  G.pickups.autoRespawn = !!(G.net && G.net.isHost);
  G.killTarget = (msg.cfg && msg.cfg.kills) || 10; G.timeLimit = 0;
  G.scores = msg.scores || {};
  const me = G.net ? G.net.myId : 'me';
  const mk = (p, bot) => {
    const colors = robeColors(p.robe | 0, p.hair || 'bun');
    const pos = new THREE.Vector3().fromArray(p.sp || [0, 0, 0]);
    if (p.id === me) {
      settings.weapon = WIDS.includes(settings.weapon) ? settings.weapon : WIDS[0];
      const f = makePlayer(me);
      placeAt(f, pos);
      f.spawnProt = 1.5;
      return f;
    }
    if (bot && G.net && G.net.isHost) {
      const f = addBot({ id: p.id, name: p.name, weapon: p.weapon, robe: p.robe, hair: p.hair, colors }, (msg.cfg && msg.cfg.diff) || 'normal');
      placeAt(f, pos);
      return f;
    }
    const f = addFighter({ id: p.id, name: p.name, local: false, isBot: !!bot, weapon: p.weapon, colors, robe: p.robe });
    f.pos.copy(pos); f.ry = p.ry != null ? p.ry : faceCenter(pos); f.root.rotation.y = f.ry;
    return f;
  };
  for (const p of msg.players || []) { G.profiles.set(p.id, Object.assign(G.profiles.get(p.id) || {}, { name: p.name, weapon: p.weapon, robe: p.robe, hair: p.hair })); mk(p, false); }
  for (const b of msg.bots || []) mk(b, true);
  if (!G.player) { const f = makePlayer(me); placeAt(f, spawnFar(f)); }
  applyScores();
  beginMatchCommon();
  G.matchT = msg.elapsed || 0;
  if (msg.late) G.countdown = 0;
  G.startMsg = ['开 战', '先击败 ' + G.killTarget + ' 人者胜'];
  hud.center(msg.late ? '加入战局' : '回合开始', msg.late ? G.startMsg[1] : '', msg.late ? 2.4 : 1, 'gold');
}

function getOrCreateRemote(id) {
  let f = byId(id);
  if (f) return f.local ? null : f;
  if (!G.running || G.mode !== 'online') return null;
  const p = G.profiles.get(id) || { name: '侠客', weapon: 'sword', robe: 0 };
  f = addFighter({ id, name: p.name, local: false, weapon: p.weapon, colors: robeColors(p.robe | 0, p.hair), robe: p.robe });
  return f;
}

function applyScores() {
  for (const f of G.fighters) {
    const s = G.scores && G.scores[f.id];
    if (s) { f.kills = s.k; f.deaths = s.d; }
  }
}
function hostScoreDeath(vId, kId) {
  if (!G.scores) G.scores = {};
  const sv = G.scores[vId] || (G.scores[vId] = { k: 0, d: 0 });
  sv.d++;
  if (kId && kId !== vId) { const sk = G.scores[kId] || (G.scores[kId] = { k: 0, d: 0 }); sk.k++; }
  G.net && G.net.send({ type: 'score', scores: G.scores });
  applyScores();
  if (!G.over && kId && G.scores[kId] && G.scores[kId].k >= G.killTarget) {
    const rows = boardRows();
    G.net && G.net.send({ type: 'end', winner: kId, rows });
    endOnline(kId, rows);
  }
}
function endOnline(winnerId, rows) {
  if (G.over) return;
  const w = byId(winnerId);
  const win = G.player && winnerId === G.player.id;
  endMatch(win, (w ? w.name : '有人') + ' 率先击败 ' + G.killTarget + ' 人', rows, w);
}

function onNetMsg(msg, from) {
  const net = G.net;
  if (!net || !msg || !msg.type) return;
  switch (msg.type) {
    case 'profile':
      G.profiles.set(from, Object.assign({}, msg.p || {}));
      if (net.isHost) broadcastLobby();
      renderLobby();
      break;
    case 'lobby':
      if (net.isHost) break;
      G.hostId = msg.hostId || G.hostId;
      for (const p of msg.players || []) if (p.id !== net.myId) G.profiles.set(p.id, { name: p.name, weapon: p.weapon, robe: p.robe, hair: p.hair });
      if (msg.cfg) G.lobbyCfg = msg.cfg;
      renderLobby();
      break;
    case 'start':
      if (net.isHost) break;
      fade(true);
      setTimeout(() => { startOnlineMatch(msg); fade(false); }, 300);
      break;
    case 'lobbyback':
      if (net.isHost) break;
      G.running = false; G.over = false; clearFighters();
      startAttract();
      show('online'); navStack = ['menu', 'online'];
      enterLobby(net.roomCode);
      break;
    case 'state':
      if (G.mode !== 'online' || !G.running) break;
      for (const s of msg.f || []) {
        if (!s || !s.id) continue;
        const f = getOrCreateRemote(s.id);
        if (f) f.pushSnapshot(s);
      }
      break;
    case 'hit': {
      const vic = byId(msg.target);
      if (!vic || !vic.local) break;
      const att = byId(msg.attacker) || getOrCreateRemote(msg.attacker);
      const info = msg.info || {};
      const r = vic.receiveHit(info, att);
      if (!r) break;
      if (att) applyHitResult(att, vic, info, r);
      net.send({ type: 'hitres', a: msg.attacker, v: vic.id, r, info: slimInfo(info) });
      break;
    }
    case 'hitres': {
      const att = byId(msg.a), vic = byId(msg.v);
      if (!att || !vic || vic.local) break;
      applyHitResult(att, vic, msg.info || {}, msg.r || {});
      break;
    }
    case 'death': {
      const v = byId(msg.v), k = msg.k ? byId(msg.k) : null;
      if (v && v.local) break;
      if (v) handleDeathFeed(v, k, msg.w ? weaponName(msg.w) : '', msg.cause);
      if (net.isHost) hostScoreDeath(msg.v, msg.k);
      break;
    }
    case 'score':
      if (net.isHost) break;
      G.scores = msg.scores || {};
      applyScores();
      break;
    case 'end':
      if (net.isHost) break;
      endOnline(msg.winner, msg.rows);
      break;
    case 'pick':
      if (G.pickups) G.pickups.setItem(msg.i, null, false, msg.k || 'weapon');
      break;
    case 'wspawn':
      if (G.pickups && !net.isHost) G.pickups.setItem(msg.i, msg.w, true, msg.k || 'weapon');
      break;
  }
}

// ------------------------------------------------------------------ 比赛结束 / 结算
function boardRows() {
  return G.fighters.map(f => ({ id: f.id, name: f.name, weapon: wInfo(f.weapon).name, kills: f.kills, deaths: f.deaths, dmg: Math.round(f.dmgDealt), combo: f.maxCombo, me: f === G.player }))
    .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.dmg - a.dmg);
}
function endMatch(win, sub, rows, winner) {
  emit('matchEnd', win, sub);
  if (G.over) return;
  G.over = true; G.endT = 0; G.slowT = 1.2;
  rows = (rows || boardRows()).map(r => Object.assign({}, r, { me: G.player && r.id === G.player.id }));
  if (winner) winner.setVictory && winner.local && winner.setVictory();
  if (win && G.player) G.player.setVictory();
  hud.center(win ? '胜' : '败', sub || '', 3, win ? 'gold' : 'red');
  audio.play(win ? 'win' : 'ko', { vol: 0.9 });
  setTimeout(() => showResults(win, sub, rows), 2600);
}
function showResults(win, sub, rows) {
  if (!G.over) return;
  input.setPointerLockWanted(false);
  $('#resTitle').textContent = win ? '胜' : '败';
  $('#resTitle').className = win ? 'win' : 'lose';
  let extra = '';
  if (G.mode === 'story') extra = `<p class="note" style="text-align:center;font-size:16px">闯过 <b>${G.waveState === 'won' ? G.wave : G.wave - 1}</b> 波 · 总得分 <b style="color:var(--gold2)">${G.score}</b></p>`;
  $('#resSub').textContent = sub || '';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  $('#resTable').innerHTML = extra + '<table class="res"><tr><th>侠客</th><th>兵器</th><th>击败</th><th>阵亡</th><th>伤害</th><th>最高连击</th></tr>' +
    rows.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${esc(r.name)}</td><td>${esc(r.weapon)}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.dmg}</td><td>${r.combo}</td></tr>`).join('') + '</table>';
  const again = $('#btnResAgain');
  if (G.mode === 'online') { again.textContent = G.net && G.net.isHost ? '回到房间' : '回到房间'; again.style.display = ''; }
  else { again.textContent = '再来一局'; again.style.display = ''; }
  show('results');
}
$('#btnResAgain').addEventListener('click', () => {
  audio.play('ui', { vol: 0.5 });
  if (G.mode === 'online') {
    if (G.net && G.net.isHost) G.net.send({ type: 'lobbyback' });
    G.running = false; G.over = false; clearFighters();
    startAttract();
    navStack = ['menu']; show('online');
    if (G.net) enterLobby(G.net.roomCode);
    return;
  }
  if (G.lastMatch && G.lastMatch.kind === 'story') startStory();
  else startFree(G.lastMatch ? G.lastMatch.opts : {});
});
$('#btnResMenu').addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); quitToMenu(); });

function quitToMenu() {
  if (G.mode === 'online') leaveOnline();
  G.running = false; G.over = false; G.paused = false; G.menuOpen = false;
  input.setPointerLockWanted(false);
  startAttract();
  navStack = [];
  show('menu');
}

// ------------------------------------------------------------------ 暂停
function pauseGame() {
  if (!G.running || G.over) return;
  if (G.paused) { resumeGame(); return; }
  G.paused = G.mode !== 'online'; // 联机不真正暂停模拟
  G.menuOpen = true;
  input.setPointerLockWanted(false);
  navStack = [];
  show('pause');
}
function resumeGame() {
  G.paused = false; G.menuOpen = false;
  hideScreens();
  hudVisible();
  input.clearBuffer();
  input.setPointerLockWanted(true);
  input.requestLock();
}
input.onPause(() => {
  if (!G.running) {
    const top = navStack[navStack.length - 1];
    if (top && top !== 'menu' && top !== 'title') back();
    return;
  }
  if (G.over) return;
  const top = navStack[navStack.length - 1];
  if (G.menuOpen && top && top !== 'pause') { back(); return; }
  if (G.menuOpen) resumeGame(); else pauseGame();
});
document.addEventListener('pointerlockchange', () => {
  // 玩家按 Esc 释放指针时浏览器会吞掉 keydown，这里补上暂停
  if (!input.locked() && G.running && !G.over && !G.menuOpen && G._wantedLock) setTimeout(() => { if (!input.locked() && !G.menuOpen && G.running && !G.over) pauseGame(); }, 60);
  G._wantedLock = input.locked();
});
$('#btnResume').addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); resumeGame(); });
$('#btnPauseSettings').addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); openSettings(); });
$('#btnPauseHelp').addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); show('help'); });
$('#btnQuit').addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); G.menuOpen = false; quitToMenu(); });

// ------------------------------------------------------------------ 菜单构建
function seg(sel, items, cur, onPick) {
  const el = $(sel);
  if (!el) return;
  el.innerHTML = '';
  for (const [v, label] of items) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    if (String(v) === String(cur)) b.classList.add('on');
    b.addEventListener('click', () => {
      el.querySelectorAll('button').forEach(x => x.classList.remove('on'));
      b.classList.add('on'); audio.play('ui', { vol: 0.4 });
      onPick(v);
    });
    el.appendChild(b);
  }
}

function buildCharScreen() {
  $('#inName').value = settings.name || '';
  const grid = $('#weaponGrid');
  grid.innerHTML = '';
  for (const id of WIDS) {
    const w = wInfo(id);
    const mv = (MOVES && MOVES[id]) || {};
    const d = document.createElement('div');
    d.className = 'wcard' + (id === settings.weapon ? ' on' : '');
    const st = (k, v) => `<span>${k} ${'▮'.repeat(clamp(Math.round(v), 1, 5))}</span>`;
    d.innerHTML = `<div class="wn"></div><div class="ws"></div><div class="wd"></div><div class="stats">${st('速', (w.speed || 1) * 3)}${st('距', (w.reach || 1.4) * 2.2)}${st('力', (w.dmgMul || 1) * 3)}</div>`;
    d.querySelector('.wn').textContent = w.name || id;
    d.querySelector('.ws').textContent = mv.special && mv.special.name ? '绝招 · ' + mv.special.name : '';
    d.querySelector('.wd').textContent = w.desc || '';
    d.addEventListener('click', () => {
      settings.weapon = id; saveSettings();
      grid.querySelectorAll('.wcard').forEach(x => x.classList.remove('on')); d.classList.add('on');
      audio.play('ui', { vol: 0.4 });
    });
    grid.appendChild(d);
  }
  const rg = $('#robeGrid');
  rg.innerHTML = '';
  ROBES.forEach((r, i) => {
    const d = document.createElement('div');
    d.className = 'robe' + (i === (settings.robe | 0) ? ' on' : '');
    const hex = c => '#' + c.toString(16).padStart(6, '0');
    d.innerHTML = `<i style="background:${hex(r.primary)};--sec:${hex(r.secondary)}"></i>`;
    d.appendChild(document.createTextNode(r.name));
    d.addEventListener('click', () => {
      settings.robe = i; saveSettings();
      rg.querySelectorAll('.robe').forEach(x => x.classList.remove('on')); d.classList.add('on');
      audio.play('ui', { vol: 0.4 });
    });
    rg.appendChild(d);
  });
  // 发型
  let hr = $('#hairRow');
  if (!hr) {
    hr = document.createElement('div'); hr.className = 'row'; hr.id = 'hairRow';
    hr.innerHTML = '<label>发式</label><div class="seg" id="hairSeg"></div>';
    rg.after(hr);
  }
  seg('#hairSeg', [['bun', '束髻'], ['long', '披发'], ['hat', '斗笠'], ['bald', '光头']], settings.hair || 'bun', v => { settings.hair = v; saveSettings(); });
}
$('#inName').addEventListener('input', e => { settings.name = e.target.value.slice(0, 8); saveSettings(); });

let charNext = null;
function openChar(next) { charNext = next; buildCharScreen(); show('char'); }
$('#btnCharOk').addEventListener('click', () => {
  audio.play('ui', { vol: 0.5 });
  settings.name = ($('#inName').value || '').trim().slice(0, 8); saveSettings();
  if (charNext) charNext();
});

function buildMapScreen(mode) {
  G.selMap = G.selMap || (MAPS[0] && MAPS[0].id);
  const grid = $('#mapGrid');
  grid.innerHTML = '';
  const tints = ['#6b5a44', '#3f5e3a', '#8a9aa8', '#5a4a6a', '#7a4a3a', '#3a5a6a'];
  MAPS.forEach((m, i) => {
    const d = document.createElement('div');
    d.className = 'mcard' + (m.id === G.selMap ? ' on' : '');
    const t = tints[i % tints.length];
    d.innerHTML = `<div class="thumb" style="background:linear-gradient(180deg,rgba(240,230,210,.35),transparent 60%),radial-gradient(ellipse 60% 80% at 30% 100%,rgba(0,0,0,.6),transparent),linear-gradient(160deg,${t},#15120f)"></div><div class="mn"></div><div class="md"></div>`;
    d.querySelector('.mn').textContent = m.name;
    d.querySelector('.md').textContent = m.desc || '';
    d.addEventListener('click', () => {
      G.selMap = m.id;
      grid.querySelectorAll('.mcard').forEach(x => x.classList.remove('on')); d.classList.add('on');
      audio.play('ui', { vol: 0.4 });
      // 背景预览
      if (G.mode === 'attract' && G.mapId !== m.id) { setWorld(m.id); startAttract(); }
    });
    grid.appendChild(d);
  });
  $('#freeOpts').style.display = mode === 'free' ? '' : 'none';
  seg('#optAi', [1, 2, 3, 4, 5].map(n => [n, String(n)]), settings.ai, v => { settings.ai = +v; saveSettings(); });
  seg('#optDiff', Object.keys(DIFFICULTY).map(k => [k, DIFFICULTY[k].name]), settings.diff, v => { settings.diff = v; saveSettings(); });
  seg('#optWin', [['k5', '击败 5'], ['k10', '击败 10'], ['k20', '击败 20'], ['t3', '限时 3 分'], ['t5', '限时 5 分']], settings.win, v => { settings.win = v; saveSettings(); });
}
$('#btnMapOk').addEventListener('click', () => { audio.play('ui', { vol: 0.6 }); startFree({ map: G.selMap }); });

function openSettings() {
  const vol = $('#setVol'), sens = $('#setSens');
  vol.value = settings.vol; $('#setVolV').textContent = Math.round(settings.vol * 100);
  sens.value = settings.sens; $('#setSensV').textContent = (+settings.sens).toFixed(2);
  seg('#setMusic', [[1, '开'], [0, '关']], settings.music ? 1 : 0, v => { settings.music = !!+v; saveSettings(); audio.setMusic(settings.music); });
  seg('#setQuality', [[0, '低'], [1, '中'], [2, '高']], settings.quality, v => { settings.quality = +v; saveSettings(); applyQuality(); });
  seg('#setInvert', [[0, '否'], [1, '是']], settings.invert ? 1 : 0, v => { settings.invert = !!+v; input.state.invertY = settings.invert; saveSettings(); });
  show('settings');
}
$('#setVol').addEventListener('input', e => { settings.vol = +e.target.value; $('#setVolV').textContent = Math.round(settings.vol * 100); audio.setVolume(settings.vol); saveSettings(); });
$('#setVol').addEventListener('change', () => audio.play('hit', { vol: 0.6 }));
$('#setSens').addEventListener('input', e => { settings.sens = +e.target.value; $('#setSensV').textContent = settings.sens.toFixed(2); input.sensitivity = settings.sens; saveSettings(); });

function menuAct(act) {
  if (act === 'story') openChar(() => startStory());
  else if (act === 'free') openChar(() => { $('#mapTitle').textContent = '自由混战 · 择地'; buildMapScreen('free'); show('map'); });
  else if (act === 'online') openChar(() => { leaveOnline(); netErr(''); show('online'); });
  else if (act === 'help') show('help');
  else if (emit('menuAct', act)) { /* 插件处理 */ }
  else if (act === 'settings') openSettings();
}
$$('.menu-list button').forEach(b => b.addEventListener('mouseenter', () => audio.play('ui', { vol: 0.15, pitch: 1.4 })));
// 点击用事件委托：插件在 installPlugins 里插入的 <button data-act> 也能触发 menuAct 钩子。
// 自己处理点击的插件按钮请 stopPropagation，避免触发两次。
$$('.menu-list').forEach(nav => nav.addEventListener('click', e => {
  const b = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
  if (!b || !nav.contains(b)) return;
  audio.play('ui', { vol: 0.6 });
  menuAct(b.dataset.act);
}));
$('#btnHost').addEventListener('click', () => { audio.play('ui', { vol: 0.6 }); hostRoom(); });
$('#btnJoin').addEventListener('click', () => { audio.play('ui', { vol: 0.6 }); joinRoom(); });
$('#inCode').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
$('#inCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
$('#btnLeave').addEventListener('click', () => { audio.play('ui', { vol: 0.5 }); leaveOnline(); });
$('#btnStartNet').addEventListener('click', () => { audio.play('ui', { vol: 0.6 }); hostStartMatch(); });
$('#btnCopy').addEventListener('click', async () => {
  const code = $('#roomCode').textContent;
  try { await navigator.clipboard.writeText(code); $('#btnCopy').textContent = '已复制'; }
  catch (e) {
    const r = document.createRange(); r.selectNodeContents($('#roomCode'));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    $('#btnCopy').textContent = '已选中，按 Ctrl+C';
  }
  setTimeout(() => { $('#btnCopy').textContent = '复制'; }, 1800);
});
$('#scr-title').addEventListener('click', () => {
  audio.resume(); audio.setMusic(settings.music);
  audio.play('ui', { vol: 0.8 });
  navStack = []; show('menu');
});
document.addEventListener('pointerdown', () => audio.resume(), { once: true });

// ------------------------------------------------------------------ 玩家输入 → 意图
const _fw = new THREE.Vector3(), _rt = new THREE.Vector3();
function playerInput(dt) {
  const p = G.player;
  if (!p) return;
  const canControl = !G.menuOpen && !G.over && G.countdown <= 0;
  const ax = canControl ? input.moveAxis() : { x: 0, y: 0 };
  rig.forward(_fw); rig.right(_rt);
  p.intent.move.set(0, 0, 0).addScaledVector(_fw, ax.y).addScaledVector(_rt, ax.x);
  if (p.intent.move.lengthSq() > 1) p.intent.move.normalize();
  p.intent.block = canControl && input.held('block');
  emit('playerIntent', p, dt, canControl);
  if (!canControl) return;
  for (const a of ['light', 'heavy', 'jump', 'dodge', 'block', 'special', 'pickup']) {
    if (!input.consume(a)) continue;
    if (a === 'special' && p.qi < 100) { hud.hint('气未满（' + Math.floor(p.qi) + ' / 100）', 1.2); continue; }
    if (emit('playerPress', p, a) === false) continue;
    p.press(a);
  }
}

// ------------------------------------------------------------------ 联机广播
let netAcc = 0;
function netTick(dt) {
  if (G.mode !== 'online' || !G.net || !G.running) return;
  netAcc += dt;
  if (netAcc < 0.05) return;
  netAcc = 0;
  const list = [];
  for (const f of G.fighters) if (f.local) list.push(f.snapshot());
  if (list.length) G.net.send({ type: 'state', f: list });
  // 断线超时的远端角色：长时间无数据则移除
  const now = performance.now() / 1000;
  for (const f of G.fighters.slice()) {
    if (!f.local && f.lastSnapT && now - f.lastSnapT > 8) removeFighter(f);
  }
}

// ------------------------------------------------------------------ 比赛更新
function updateMatch(dt) {
  G.matchT += dt;
  if (G.countdown > 0) {
    G.countdown -= dt;
    const n = Math.ceil(G.countdown);
    if (n !== G.lastCount && n >= 1 && n <= 3) { G.lastCount = n; audio.play('countdown', { vol: 0.6 }); hud.center(['', '一', '二', '三'][n], '', 0.9, ''); }
    if (G.countdown <= 0) {
      audio.play('countdown', { vol: 0.9, pitch: 1.5 });
      const m = G.startMsg || ['开 战', ''];
      hud.center(m[0], m[1], 1.6, 'gold');
    }
  }
  input.update(dt);
  // 镜头
  const ld = (!G.menuOpen && (input.locked() || input.pad.connected)) ? input.lookDelta(dt) : (input.lookDelta(dt), { x: 0, y: 0 });
  rig.look(ld.x, ld.y);
  playerInput(dt);
  // AI（只在本端拥有的机器人上运行）
  if (G.countdown <= 0 && !G.over) for (const [f, ai] of G.ais) ai.update(dt);
  else for (const [f] of G.ais) { f.intent.move.set(0, 0, 0); f.intent.block = false; }
  // 角色
  for (const f of G.fighters) f.update(dt, G.world);
  separateFighters(G.fighters);
  // 复活
  for (const f of G.fighters) {
    if (!f.local || f.alive || f.respawnT == null) continue;
    f.respawnT -= dt;
    if (f.respawnT <= 0) {
      f.respawnT = null;
      const p = spawnFar(f);
      f.respawn(p, faceCenter(p));
      fx.burst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xd8c8a0);
      if (f === G.player) rig.snapBehind(f.pos, f.ry);
    }
  }
  if (G.mode === 'story') updateStory(dt);
  if (G.mode === 'free' && !G.over) {
    const top = G.fighters.reduce((a, b) => (b.kills > (a ? a.kills : -1) ? b : a), null);
    if (G.killTarget && top && top.kills >= G.killTarget) endMatch(top === G.player, top.name + ' 率先击败 ' + G.killTarget + ' 人', null, top);
    if (G.timeLimit && G.matchT >= G.timeLimit) {
      const rows = boardRows();
      const win = rows[0] && rows[0].me;
      endMatch(win, '时辰已到 · ' + (rows[0] ? rows[0].name : '') + ' 拔得头筹', rows, byId(rows[0] && rows[0].id));
    }
  }
  if (G.pickups) G.pickups.update(dt, G.time);
  emit('update', dt);
  netTick(dt);
}

function timerText() {
  if (G.mode === 'story') return '';
  if (G.timeLimit) { const r = Math.max(0, G.timeLimit - G.matchT); return Math.floor(r / 60) + ':' + String(Math.floor(r % 60)).padStart(2, '0'); }
  const t = G.matchT; return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}
function scoreText() {
  if (G.mode === 'story') return '第 ' + G.wave + ' 波 · 得分 ' + G.score + ' · 余敌 ' + G.fighters.filter(f => f !== G.player && f.alive).length;
  if (!G.player) return '';
  return '击败 ' + G.player.kills + (G.killTarget ? ' / ' + G.killTarget : '');
}

// ------------------------------------------------------------------ 主循环
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0;
function frame() {
  requestAnimationFrame(frame);
  // 切到后台再回来时 getDelta 会很大，也会出现负值（系统时钟回拨）；钳住防止瞬移穿模
  const realDt = Math.min(0.05, Math.max(0, clock.getDelta()));
  let dt = realDt;
  if (G.slowT > 0) { G.slowT -= realDt; dt *= 0.35; } // 终结慢动作
  dt *= emitScale('timeScale', realDt);
  G.time += dt;
  if (G.mode === 'attract') {
    input.update(dt);
    updateAttract(dt);
  } else if (G.running && !G.paused) {
    updateMatch(dt);
    if (G.player) rig.update(realDt, G.player.pos);
  } else if (G.running && G.paused) {
    input.update(0);
  }
  if (G.world && !G.paused) G.world.update(dt, G.time);
  if (!G.paused) fx.update(dt);
  if (G.running && G.mode !== 'attract') {
    const near = G.player && G.player.alive && G.pickups ? G.pickups.nearest(G.player.pos, 1.5) : null;
    hud.update(realDt, {
      player: G.player, fighters: G.fighters, camera,
      timerText: timerText(), scoreText: scoreText(),
      showBoard: input.held('score') && !G.menuOpen, boardRows: input.held('score') ? boardRows() : null,
      nearPickup: near ? (near.kind === 'health' ? (near.toxic ? '青团（有毒）' : '回血包') : wInfo(near.weapon).name) : null,
    });
    lockHint.style.display = (!input.locked() && !G.menuOpen && !G.over && !input.pad.connected) ? '' : 'none';
  } else lockHint.style.display = 'none';
  if (!emit('render', realDt)) renderer.render(scene, camera);
  emit('afterFrame', realDt);
  fpsAcc += realDt; fpsN++;
  if (fpsAcc > 1) { G.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
}

// ------------------------------------------------------------------ 调试
window.__game = {
  G, scene, camera, renderer, rig, fx, audio, input, hud,
  get fighters() { return G.fighters; }, get world() { return G.world; }, get player() { return G.player; },
  startFree, startStory, settings,
  get api() { return pluginApi; },
};

// ------------------------------------------------------------------ 启动
function installPlugins() {
  pluginApi = {
    THREE, G, scene, camera, renderer, rig, fx, audio, input, hud, settings, canvas,
    MAPS, WEAPONS, WIDS, MOVES, DIFFICULTY, EXTRA_MOVES, getMove, Fighter, separateFighters, ROBES,
    show, hideScreens, back, fade, wait, hudVisible, beginMatchCommon,
    setWorld, clearFighters, addFighter, addBot, removeFighter, makePlayer, placeAt, spawnFar, faceCenter, botName,
    startFree, startStory, endMatch, quitToMenu, applyQuality, emit, pauseGame, resumeGame,
    get navStack() { return navStack; }, set navStack(v) { navStack = v; },
    on(name, fn) { (hooks[name] || (hooks[name] = [])).push(fn); },
  };
  for (const mk of PLUGINS) {
    try {
      const h = mk(pluginApi) || {};
      for (const k in h) if (typeof h[k] === 'function') pluginApi.on(k, h[k]);
    } catch (e) { console.warn('[plugin init]', e); }
  }
}

async function boot() {
  installPlugins();
  const bar = $('#scr-loading .loadbar i'), txt = $('#scr-loading .loadtxt');
  bar.style.width = '30%'; txt.textContent = '铺设山河…';
  await wait(30);
  const qs = new URLSearchParams(location.search);
  const qMap = qs.get('map');
  try {
    setWorld(qMap && MAPS.some(m => m.id === qMap) ? qMap : (MAPS[0] && MAPS[0].id));
  } catch (e) { console.error(e); txt.textContent = '地图加载失败：' + e.message; throw e; }
  bar.style.width = '75%'; txt.textContent = '召集侠客…';
  await wait(30);
  frame();
  if (qs.get('mode') === 'free' || qs.get('mode') === 'story') {
    if (qs.get('weapon') && WIDS.includes(qs.get('weapon'))) settings.weapon = qs.get('weapon');
    bar.style.width = '100%';
    if (qs.get('mode') === 'story') await startStory();
    else await startFree({ map: G.mapId, ai: clamp(parseInt(qs.get('ai') || '2', 10) || 2, 1, 5), diff: DIFFICULTY[qs.get('diff')] ? qs.get('diff') : settings.diff, win: qs.get('win') || settings.win });
    return;
  }
  startAttract();
  bar.style.width = '100%';
  await wait(250);
  if (emit('bootQuery', qs)) return;
  show('title');
}
boot();
