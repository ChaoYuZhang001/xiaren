// 搓招：方向指令 + 轻/重击 → 指令技。
// 方向按「角色朝向」记成 前/后/左/右：一串连续方向以第一下时角色的朝向为基准（之后角色转身不影响判定）；
// 同时接受按键字面方向（W 前 S 后 A 左 D 右）作为后备，角色侧身时照样能搓出来。
// 指令技的动作复用 moves.js 里同一兵器的现有关键帧（缩放时间、首尾拼接），只改判定与数值，
// 并登记到 EXTRA_MOVES，联机远端可按 id 取到同一招。

const TAU = Math.PI * 2;
const GAP = 0.35;                                       // 相邻两个方向的最大间隔（秒）
const BTN_GAP = 0.38;                                   // 最后一个方向到出招键的最大间隔
const windowFor = n => 0.9 + 0.1 * Math.max(0, n - 2);  // 首个方向到出招键的总时限
const CHAIN_MAX = 1.2;                                  // 连续方向串超过此时长就重新取朝向基准
const TR = 0.07;                                        // 拼接招式时段与段之间的过渡

const DIRS = ['F', 'B', 'L', 'R'];
const ARROW = { F: '↑', B: '↓', L: '←', R: '→' };
const KEY = { F: 'W', B: 'S', L: 'A', R: 'D' };
const BTN = { light: '轻', heavy: '重' };
const BTN_KEY = { light: 'J / 左键', heavy: 'K / 右键' };
const CODE = { KeyW: 'F', ArrowUp: 'F', KeyS: 'B', ArrowDown: 'B', KeyA: 'L', ArrowLeft: 'L', KeyD: 'R', ArrowRight: 'R' };
const LIGHT_IDS = new Set(['light1', 'light2', 'light3', 'light4']);
const HEAVY_IDS = new Set(['heavy1', 'branchA', 'branchB']);
const BOT_RATE = { easy: 0.15, normal: 0.25, hard: 0.35 };

// 指令表（展示顺序）。所有兵器同一套指令，招式名各不相同。
const CMDS = [
  { id: 'cmd_rush', seqs: [['F', 'F']], btn: 'light', kind: '突进', color: 0x9fd8ff, desc: '疾冲数步出招，命中把对手撞退。' },
  { id: 'cmd_break', seqs: [['B', 'F']], btn: 'heavy', kind: '破防', color: 0xff9a5a, desc: '霸体重击，必定破防，专克举兵格挡的对手。' },
  { id: 'cmd_sweep', seqs: [['L', 'R'], ['R', 'L']], btn: 'heavy', kind: '横扫', color: 0xe8dcc0, desc: '原地回旋两周，伤及周身所有敌人，末击扫倒。' },
  { id: 'cmd_flurry', seqs: [['F', 'B', 'F']], btn: 'light', kind: '连击', color: 0xcfe6ff, desc: '一气呵成的多段快攻，末击将对手打退。' },
  { id: 'cmd_launch', seqs: [['F', 'F', 'B', 'B']], btn: 'heavy', kind: '挑飞', color: 0xbfe0ff, desc: '破防上挑，把对手挑上半空，随即凌空追击下劈。' },
  { id: 'cmd_ult', seqs: [['F', 'B', 'L', 'R']], btn: 'light', kind: '大招', color: 0xffd27a, desc: '耗 30 点气。几乎全程无敌、无法格挡的连环大招，末击震开周身敌人。' },
];
const CMD_BY_ID = Object.fromEntries(CMDS.map(c => [c.id, c]));
const ORDER = CMDS.slice().sort((a, b) => b.seqs[0].length - a.seqs[0].length); // 长指令优先

const NAMES = {
  sword: { cmd_rush: '孤鸿掠影', cmd_break: '断金式', cmd_sweep: '回环剑轮', cmd_flurry: '落英七式', cmd_launch: '青冥直上', cmd_ult: '星河倒悬' },
  blade: { cmd_rush: '猛虎出柙', cmd_break: '劈山断岳', cmd_sweep: '卷云回刀', cmd_flurry: '叠浪三刀', cmd_launch: '怒涛冲霄', cmd_ult: '刀狂八荒' },
  spear: { cmd_rush: '穿云一点', cmd_break: '破甲锥', cmd_sweep: '横江断流', cmd_flurry: '疾雨连星', cmd_launch: '擎天一挑', cmd_ult: '龙吟九霄' },
  daggers: { cmd_rush: '影随形', cmd_break: '穿骨钉', cmd_sweep: '回风旋刃', cmd_flurry: '乱蝶纷飞', cmd_launch: '燕掠长空', cmd_ult: '千影噬魂' },
  hammer: { cmd_rush: '蛮牛冲阵', cmd_break: '开碑碎石', cmd_sweep: '横扫千军', cmd_flurry: '雷鼓三通', cmd_launch: '平地惊雷', cmd_ult: '撼天动地' },
  fists: { cmd_rush: '猛虎下山', cmd_break: '崩山靠', cmd_sweep: '扫堂旋风', cmd_flurry: '连珠快打', cmd_launch: '腾龙升天', cmd_ult: '百劫拳狱' },
};

// ---------------- 招式构建：复用现有关键帧 ----------------
const hipsY = p => (p && p.hips ? p.hips[1] || 0 : 0);
function shiftHips(pose, off) {
  if (!off || !pose) return pose;
  const h = pose.hips || [0, 0, 0];
  return Object.assign({}, pose, { hips: [h[0], h[1] + off, h[2]] });
}
// 把若干现有招式按 k 倍时长首尾拼成一招：中间段去掉回到站姿的帧；
// 髋部旋转补上整圈，避免回旋类招式接下一段时倒转。
function chain(T, ids, k) {
  const parts = ids.map(id => T[id]).filter(m => m && m.frames && m.frames.length);
  if (!parts.length) return null;
  const idle = T.light1 && T.light1.frames[0] && T.light1.frames[0].pose;
  const frames = [], hits = [], lunge = [], rise = [];
  let off = 0, hipsOff = 0, dur = 0, cancelAt = 0;
  parts.forEach((m, i) => {
    const last = i === parts.length - 1;
    const fr = m.frames.slice();
    if (i > 0 && fr.length > 2 && fr[0].pose === idle) fr.shift();
    if (!last && fr.length > 2 && fr[fr.length - 1].pose === idle) fr.pop();
    if (i > 0) {
      const prev = frames[frames.length - 1];
      off = prev.t + TR - fr[0].t * k;
      hipsOff = TAU * Math.round((hipsY(prev.pose) - hipsY(fr[0].pose)) / TAU);
    }
    for (const f of fr) frames.push({ t: f.t * k + off, pose: shiftHips(f.pose, hipsOff), ease: f.ease });
    for (const h of m.hits || []) {
      const len = Math.max(0.02, h.t1 - h.t0), t0 = h.t0 * k + off;
      hits.push(Object.assign({}, h, { t0, t1: t0 + Math.max(len * k, Math.min(len, 0.07)), _s: i }));
    }
    for (const l of m.lunge || []) lunge.push({ t0: l.t0 * k + off, t1: l.t1 * k + off, speed: l.speed });
    for (const r of m.rise || []) rise.push({ t0: r.t0 * k + off, t1: r.t1 * k + off, speed: r.speed, _s: i });
    if (last) { dur = m.dur * k + off; cancelAt = (m.cancelAt != null ? m.cancelAt : m.dur * 0.7) * k + off; }
  });
  // 收招回站姿时同样补整圈，回旋招收尾不再倒转
  const fe = frames[frames.length - 1], pe = frames[frames.length - 2];
  if (pe) fe.pose = shiftHips(fe.pose, TAU * Math.round((hipsY(pe.pose) - hipsY(fe.pose)) / TAU));
  return { dur, frames, hits, lunge, rise, cancelAt, next: {}, trail: true, superArmor: parts.some(p => p.superArmor) || undefined };
}
function scaleDmg(m, total, mul) {
  const s = m.hits.reduce((a, h) => a + (h.dmg || 0), 0);
  if (s <= 0) return;
  const f = total / (s * mul);
  for (const h of m.hits) h.dmg = Math.max(2, Math.round((h.dmg || 0) * f * 10) / 10);
}
const lastHit = m => m.hits[m.hits.length - 1];

function buildWeapon(w, T, info) {
  const mul = Math.sqrt(info.dmgMul || 1), reach = info.reach || 1.4;
  const out = {};
  let m;
  // 前前 + 轻：突进
  m = chain(T, ['dashAtk'], 0.9);
  if (m && m.hits.length) {
    const fin = lastHit(m);
    m.lunge = [{ t0: 0.02, t1: Math.max(0.14, fin.t1 - 0.02), speed: 12.5 }];
    scaleDmg(m, 15, mul);
    for (const h of m.hits) if (h !== fin) { h.knock = 'light'; h.push = Math.min(h.push ?? 0.7, 0.8); }
    if (fin.knock !== 'down') fin.knock = 'heavy';
    fin.push = Math.max(fin.push ?? 1, 3.5);
    m.next = { light: 'light2', heavy: 'heavy1' };
    out.cmd_rush = m;
  }
  // 后前 + 重：破防重击
  m = chain(T, ['heavy1'], 0.85);
  if (m && m.hits.length) {
    scaleDmg(m, 19, mul);
    for (const h of m.hits) { h.guardBreak = true; if (h.knock === 'light') h.knock = 'heavy'; h.push = Math.max(h.push ?? 1, 3.2); }
    m.lunge = m.lunge.length ? m.lunge.map(l => ({ t0: l.t0, t1: l.t1, speed: Math.max(l.speed, 4.5) })) : [{ t0: 0.04, t1: m.hits[0].t0, speed: 4.5 }];
    m.superArmor = true; m.sfx = 'swingHeavy';
    m.next = { light: 'light1' };
    out.cmd_break = m;
  }
  // 左右 / 右左 + 重：回旋横扫两周
  m = chain(T, ['light4', 'light4'], 0.85);
  if (m && m.hits.length) {
    const R = Math.round((2.2 + reach * 0.5) * 10) / 10, fin = lastHit(m);
    scaleDmg(m, 22, mul);
    for (const h of m.hits) {
      h.aoe = Math.max(h.aoe || 0, R);
      if (h === fin) { h.knock = 'down'; h.push = 4.5; } else { h.knock = 'light'; h.push = 0.6; }
    }
    m.lunge = m.lunge.map(l => ({ t0: l.t0, t1: l.t1, speed: Math.min(l.speed, 2) }));
    m.superArmor = true;
    m.next = { light: 'light1' };
    out.cmd_sweep = m;
  }
  // 前后前 + 轻：多段连击
  m = chain(T, ['light2', 'light3', 'branchB'], 0.8);
  if (m && m.hits.length) {
    const fin = lastHit(m);
    scaleDmg(m, 28, mul);
    for (const h of m.hits) {
      if (h === fin) { if (h.knock === 'light') h.knock = 'heavy'; h.push = Math.max(h.push ?? 1, 3); }
      else { h.knock = 'light'; h.push = Math.min(h.push ?? 0.6, 0.7); h.guardBreak = false; }
    }
    m.next = { heavy: 'heavy1' };
    out.cmd_flurry = m;
  }
  // 前前后后 + 重：上挑挑飞，随即凌空下劈
  m = chain(T, ['branchA', 'airAtk'], 0.9);
  if (m && m.hits.length) {
    for (const h of m.hits) {
      if (h._s === 0) { h.knock = 'launch'; h.guardBreak = true; h.push = 0.8; }
      else { h.knock = 'down'; h.push = 2; }
    }
    scaleDmg(m, 22, mul);
    m.rise = m.rise.filter(r => r._s === 0);
    if (m.rise.length) for (const r of m.rise) r.speed = Math.max(r.speed, 7.5);
    else { const h0 = m.hits[0]; m.rise.push({ t0: h0.t1 - 0.04, t1: h0.t1 + 0.04, speed: 7.5 }); }
    m.sfx = 'swingHeavy';
    out.cmd_launch = m;
  }
  // 前后左右 + 轻：大招（耗 30 气）
  m = chain(T, ['dashAtk', 'branchB', 'light4', 'heavy1'], 0.72);
  if (m && m.hits.length) {
    const R = Math.round((2.6 + reach * 0.3) * 10) / 10, fin = lastHit(m);
    scaleDmg(m, 32, mul);
    for (const h of m.hits) {
      if (h._s > 0) h.aoe = Math.max(h.aoe || 0, R);
      if (h === fin) { h.knock = 'down'; h.push = 5; h.guardBreak = true; } else { h.knock = 'light'; h.push = 0.6; }
    }
    m.qiCost = 30; m.invuln = [0, Math.max(0.2, m.dur - 0.12)]; m.superArmor = true; m.sfx = 'special';
    out.cmd_ult = m;
  }
  for (const id in out) {
    const mv = out[id];
    mv.id = id; mv._cmd = id;
    mv.name = (NAMES[w] && NAMES[w][id]) || CMD_BY_ID[id].kind;
    mv.trail = w !== 'fists' || id === 'cmd_sweep' || id === 'cmd_ult';
    for (const h of mv.hits) delete h._s;
    for (const r of mv.rise) delete r._s;
    if (!mv.rise.length) delete mv.rise;
    if (!mv.lunge.length) delete mv.lunge;
  }
  return out;
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nowS = () => performance.now() / 1000;
const typing = () => { const el = document.activeElement; return !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); };

const CSS = `
#cmdStrip{position:absolute;left:28px;bottom:26px;display:flex;align-items:center;gap:6px;pointer-events:none}
#cmdStrip .tap{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;font-size:18px;color:#fff3d8;background:rgba(12,10,8,.55);border:1px solid rgba(216,178,90,.45);border-bottom-width:2px;border-radius:3px;text-shadow:0 1px 2px #000;transition:background .15s,color .15s}
#cmdStrip .tap.hit{color:#2a1a08;background:linear-gradient(180deg,#f3d98e,#d8b25a);border-color:#fff3d8;text-shadow:none}
#cmdStrip em{font-style:normal;font-family:var(--brush,serif);font-size:24px;color:var(--gold2,#f3d98e);margin-left:8px;letter-spacing:.12em;text-shadow:2px 2px 0 rgba(0,0,0,.6)}
@media (pointer:coarse){#cmdStrip{bottom:auto;top:118px}}
#scr-cmdlist .cmdl-tip{text-align:center;color:#cbbd9f;font-size:14px;line-height:1.8;margin:-4px 0 14px}
#scr-cmdlist .cmdl-tip b{color:var(--gold2,#f3d98e);font-weight:normal}
#scr-cmdlist .cmdl-tabs{justify-content:center;margin-bottom:12px}
#scr-cmdlist .cmdl-tabs button{min-width:64px}
#scr-cmdlist table{width:100%;border-collapse:collapse}
#scr-cmdlist th{font-weight:normal;text-align:left;color:var(--gold,#d8b25a);font-size:13px;letter-spacing:.25em;padding:6px 10px;border-bottom:1px solid rgba(216,178,90,.35)}
#scr-cmdlist td{padding:10px;border-bottom:1px solid rgba(216,178,90,.12);vertical-align:middle}
#scr-cmdlist td.seq{white-space:nowrap}
#scr-cmdlist .ar,#scr-cmdlist .bt{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin-right:4px;font-size:17px;border-radius:3px;border:1px solid rgba(216,178,90,.5);border-bottom-width:2px;background:rgba(0,0,0,.35);color:#fff3d8;vertical-align:middle}
#scr-cmdlist .bt{width:auto;padding:0 9px;font-size:14px;background:linear-gradient(180deg,#b0322a,#7f1c16);border-color:#d8b25a}
#scr-cmdlist .bt.heavy{background:linear-gradient(180deg,#6d4a1e,#3e2810)}
#scr-cmdlist .or,#scr-cmdlist .plus{color:#8a7d66;margin:0 6px 0 2px;font-size:13px;vertical-align:middle}
#scr-cmdlist .keys{display:block;margin-top:5px;color:#8a7d66;font-size:12px;letter-spacing:.08em}
#scr-cmdlist .kd{display:inline-block;margin-right:8px;padding:0 6px;font-size:12px;color:var(--gold,#d8b25a);border:1px solid rgba(216,178,90,.35);border-radius:2px;vertical-align:middle}
#scr-cmdlist .nm{font-family:var(--brush,serif);font-size:22px;color:var(--gold2,#f3d98e);letter-spacing:.1em;white-space:nowrap;vertical-align:middle}
#scr-cmdlist .ds{color:#d9cfb8;font-size:14px;line-height:1.6}
@media (max-width:640px){#scr-cmdlist .ds{font-size:12px}#scr-cmdlist .nm{font-size:18px}}
`;

export default function (api) {
  const G = api.G, THREE = api.THREE;
  const WEAPONS = api.WEAPONS || {};
  const WIDS = (api.WIDS && api.WIDS.length) ? api.WIDS : Object.keys(api.MOVES || {});
  const EX = api.EXTRA_MOVES || {};
  const CMD = {};                       // CMD[weapon][cmdId] = Move
  for (const w of Object.keys(api.MOVES || {})) {
    try {
      const set = buildWeapon(w, api.MOVES[w], WEAPONS[w] || {});
      if (!Object.keys(set).length) continue;
      CMD[w] = set;
      const ex = EX[w] || (EX[w] = {});
      for (const id in set) ex[id] = set[id];
    } catch (e) { console.warn('[commands] build ' + w, e); }
  }

  // ---------------- 方向输入缓冲 ----------------
  const taps = [];                      // { t, f: 相对角色, c: 按键字面 }
  let chainYaw = 0, chainT0 = 0, lastPress = null;
  const prevAx = { F: false, B: false, L: false, R: false };
  const kbDown = new Set();
  const _fw = new THREE.Vector3(), _rt = new THREE.Vector3();
  const sfx = (name, vol, pitch = 1) => { try { api.audio.play(name, { vol, pitch }); } catch (e) { /* 无声 */ } };

  function canTap() {
    const p = G.player;
    return !!(p && p.alive && p.local !== false && G.running && !G.paused && !G.menuOpen && !G.over && !(G.countdown > 0) && G.mode !== 'attract');
  }
  function kbHeld(d) { for (const c of kbDown) if (CODE[c] === d) return true; return false; }
  function tap(c) {
    const p = G.player;
    if (!p) return;
    const t = nowS(), last = taps[taps.length - 1];
    if (!last || t - last.t > GAP || t - chainT0 > CHAIN_MAX) { chainYaw = p.ry || 0; chainT0 = t; }
    api.rig.forward(_fw); api.rig.right(_rt);
    let x, z;
    if (c === 'F') { x = _fw.x; z = _fw.z; } else if (c === 'B') { x = -_fw.x; z = -_fw.z; }
    else if (c === 'R') { x = _rt.x; z = _rt.z; } else { x = -_rt.x; z = -_rt.z; }
    // 角色前方 (sin, cos)、左方 (cos, -sin)：角色面向 +Z 时左侧为 +X
    const s = Math.sin(chainYaw), co = Math.cos(chainYaw);
    const a = x * s + z * co, b = x * co - z * s;
    const f = Math.abs(a) >= Math.abs(b) ? (a >= 0 ? 'F' : 'B') : (b >= 0 ? 'L' : 'R');
    taps.push({ t, f, c });
    if (taps.length > 12) taps.shift();
    stripAdd(f, t);
  }
  // 手柄、触屏摇杆：按镜头基向量拆出 前后/左右 分量，取上升沿（键盘方向已由 keydown 记录）
  function sampleAxes() {
    const p = G.player;
    if (!canTap() || !p.intent || !p.intent.move) { for (const d of DIRS) prevAx[d] = false; return; }
    const m = p.intent.move;
    api.rig.forward(_fw); api.rig.right(_rt);
    const y = m.x * _fw.x + m.z * _fw.z, x = m.x * _rt.x + m.z * _rt.z;
    const st = { F: y > 0.5, B: y < -0.5, R: x > 0.5, L: x < -0.5 };
    for (const d of DIRS) { if (st[d] && !prevAx[d] && !kbHeld(d)) tap(d); prevAx[d] = st[d]; }
  }
  window.addEventListener('keydown', e => {
    try {
      const d = CODE[e.code];
      if (!d) return;
      kbDown.add(e.code);
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing()) return;
      if (api.input && api.input.enabled === false) return;
      if (canTap()) tap(d);
    } catch (err) { /* 忽略 */ }
  });
  window.addEventListener('keyup', e => { kbDown.delete(e.code); });
  window.addEventListener('blur', () => kbDown.clear());

  function seqMatch(list, seq, key, ref) {
    const n = seq.length;
    if (list.length < n) return false;
    const s = list.slice(list.length - n);
    if (ref - s[n - 1].t > BTN_GAP || ref - s[0].t > windowFor(n)) return false;
    for (let i = 0; i < n; i++) {
      if (s[i][key] !== seq[i]) return false;
      if (i && s[i].t - s[i - 1].t > GAP) return false;
    }
    return true;
  }
  function findCmd(btn, ref) {
    const list = taps.filter(x => x.t <= ref + 0.06);
    for (const c of ORDER) {
      if (c.btn !== btn) continue;
      for (const key of ['f', 'c']) for (const seq of c.seqs) if (seqMatch(list, seq, key, ref)) return { c, key };
    }
    return null;
  }
  function reset() {
    taps.length = 0; lastPress = null;
    for (const d of DIRS) prevAx[d] = false;
    if (strip) strip.textContent = '';
  }

  // ---------------- AI 偶尔搓招 ----------------
  function botPick(f, tg, d) {
    const r = Math.random();
    if (f.qi >= 30 && r < 0.18) return 'cmd_ult';
    if (tg.state === 'block' && r < 0.7) return 'cmd_break';
    let crowd = 0;
    for (const o of G.fighters || []) if (o !== f && o.alive && o.team !== f.team && Math.hypot(o.pos.x - f.pos.x, o.pos.z - f.pos.z) < 3) crowd++;
    if (crowd >= 2 && r < 0.6) return 'cmd_sweep';
    const pool = d > 1.8 ? ['cmd_rush', 'cmd_rush', 'cmd_flurry', 'cmd_launch'] : ['cmd_flurry', 'cmd_launch', 'cmd_break', 'cmd_sweep'];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  function botsUse(dt) {
    if (!G.ais || !G.running || G.paused || G.over || G.countdown > 0 || G.mode === 'attract') return;
    for (const [f, ai] of G.ais) {
      if (!f || !f.alive || f.local === false || !f.grounded || f.hitStop > 0 || (f.state !== 'idle' && f.state !== 'move')) continue;
      const set = CMD[f.weapon], tg = ai && ai.target;
      if (!set || !tg || !tg.alive || !tg.pos) continue;
      const dx = tg.pos.x - f.pos.x, dz = tg.pos.z - f.pos.z, d = Math.hypot(dx, dz);
      if (d > 3 || Math.abs(tg.pos.y - f.pos.y) > 1.5) continue;
      const rate = BOT_RATE[ai.diffKey] ?? 0.25;
      if (Math.random() >= rate * dt) continue;
      const id = botPick(f, tg, d), mv = id && set[id];
      if (!mv || (mv.qiCost && f.qi < mv.qiCost)) continue;
      if (d > 0.01) f.intent.move.set(dx / d, 0, dz / d);
      f.startMoveObj(id, mv);
    }
  }

  // ---------------- HUD：方向输入记录条 ----------------
  let strip = null;
  function ensureStrip() {
    if (strip && strip.isConnected) return strip;
    const hud = document.getElementById('hud');
    if (!hud) return null;
    strip = document.createElement('div'); strip.id = 'cmdStrip';
    hud.appendChild(strip);
    return strip;
  }
  function stripAdd(f, t) {
    const el = ensureStrip();
    if (!el) return;
    const s = document.createElement('span'); s.className = 'tap'; s.textContent = ARROW[f]; s._t = t;
    el.appendChild(s);
    while (el.children.length > 8) el.removeChild(el.firstChild);
  }
  function stripHit(name) {
    const el = ensureStrip();
    if (!el) return;
    const t = nowS();
    for (const s of el.children) { s.classList.add('hit'); s._t = t; }
    const n = document.createElement('em'); n.textContent = name; n._t = t;
    el.appendChild(n);
  }
  function stripTick(t) {
    if (!strip || !strip.firstChild) return;
    for (let i = strip.children.length - 1; i >= 0; i--) {
      const s = strip.children[i], age = t - (s._t || 0);
      const o = age < 0.7 ? 1 : 1 - (age - 0.7) / 0.8;
      if (o <= 0) s.remove(); else s.style.opacity = o.toFixed(2);
    }
  }

  // ---------------- 招式表 ----------------
  let scr = null;
  function ensureScreen() {
    if (scr && scr.isConnected) return scr;
    scr = document.createElement('section');
    scr.className = 'screen overlay'; scr.id = 'scr-cmdlist';
    scr.innerHTML = `<div class="panel wide"><h2>招式表</h2>
      <p class="cmdl-tip">方向以角色朝向为准：<b>↑ 前　↓ 后　← 左　→ 右</b>（角色背对镜头时就是 W S A D）。<br>
      约一秒内依次轻点方向，紧接着按轻击或重击即可出招。连招途中、格挡中都能搓招，手柄与触屏摇杆同样有效。</p>
      <div class="seg cmdl-tabs"></div>
      <table><thead><tr><th>指令</th><th>招式</th><th>效果</th></tr></thead><tbody></tbody></table>
      <div class="btns"><button class="primary" data-cmdl-close>明白了</button></div></div>`;
    (document.getElementById('ui') || document.body).appendChild(scr);
    const tabs = scr.querySelector('.cmdl-tabs');
    for (const w of WIDS) {
      if (!CMD[w]) continue;
      const b = document.createElement('button');
      b.dataset.w = w; b.textContent = (WEAPONS[w] && WEAPONS[w].name) || w;
      b.addEventListener('click', () => { sfx('ui', 0.4); renderTab(w); });
      tabs.appendChild(b);
    }
    scr.querySelector('[data-cmdl-close]').addEventListener('click', () => { sfx('ui', 0.5); closeList(); });
    return scr;
  }
  function renderTab(w) {
    if (!CMD[w]) w = WIDS.find(x => CMD[x]);
    if (!w || !scr) return;
    scr.querySelectorAll('.cmdl-tabs button').forEach(b => b.classList.toggle('on', b.dataset.w === w));
    scr.querySelector('tbody').innerHTML = CMDS.map(c => {
      const mv = CMD[w][c.id];
      const seq = c.seqs.map(s => s.map(d => `<span class="ar">${ARROW[d]}</span>`).join('')).join('<span class="or">或</span>');
      const keys = c.seqs.map(s => s.map(d => KEY[d]).join(' ')).join(' 或 ') + ' + ' + BTN_KEY[c.btn];
      return `<tr><td class="seq">${seq}<span class="plus">+</span><span class="bt ${c.btn}">${BTN[c.btn]}</span><small class="keys">${esc(keys)}</small></td>`
        + `<td><span class="kd">${c.kind}</span><span class="nm">${esc(mv ? mv.name : '—')}</span></td><td class="ds">${esc(c.desc)}</td></tr>`;
    }).join('');
  }
  function openList() {
    try {
      ensureScreen();
      renderTab((G.player && G.player.weapon) || (api.settings && api.settings.weapon) || 'sword');
      const ns = api.navStack || [];
      if (ns[ns.length - 1] === 'cmdlist' && scr.classList.contains('on')) return;
      api.show('cmdlist');
    } catch (e) { console.warn('[commands] open', e); }
  }
  function closeList() {
    const ns = api.navStack || [];
    if (ns[ns.length - 1] === 'cmdlist') api.back();
    else if (scr) scr.classList.remove('on');
  }

  // ---------------- 初始化 DOM ----------------
  try {
    if (!document.getElementById('cmdCss')) {
      const st = document.createElement('style'); st.id = 'cmdCss'; st.textContent = CSS;
      document.head.appendChild(st);
    }
    // 点击由 main.js 在 nav.menu-list 上的事件委托处理 → menuAct('cmdlist')
    const nav = document.querySelector('#scr-menu nav.menu-list');
    if (nav && !nav.querySelector('[data-act="cmdlist"]')) {
      const b = document.createElement('button');
      b.dataset.act = 'cmdlist';
      b.innerHTML = '<b>招式表</b><small>搓招指令一览</small>';
      nav.insertBefore(b, nav.querySelector('[data-act="help"]'));
      b.addEventListener('mouseenter', () => sfx('ui', 0.15, 1.4));
    }
    const ph = document.getElementById('btnPauseHelp');
    if (ph && ph.parentNode && !document.getElementById('btnPauseCmds')) {
      const b = document.createElement('button');
      b.id = 'btnPauseCmds'; b.textContent = '招式表';
      ph.parentNode.insertBefore(b, ph.nextSibling);
      b.addEventListener('click', () => { sfx('ui', 0.5); openList(); });
    }
    ensureStrip();
  } catch (e) { console.warn('[commands] dom', e); }

  return {
    update(dt) {
      try { sampleAxes(); botsUse(dt); stripTick(nowS()); } catch (e) { console.warn('[commands] update', e); }
    },
    playerPress(p, a) {
      if (a === 'light' || a === 'heavy') lastPress = { btn: a, t: nowS(), used: false };
    },
    resolveMove(f, id) {
      try {
        if (!f || f !== G.player || f.local === false || !f.grounded || !taps.length) return;
        const set = CMD[f.weapon];
        if (!set) return;
        const t = nowS();
        const lp = lastPress && !lastPress.used && t - lastPress.t < 0.6 ? lastPress : null;
        let btn;
        if (LIGHT_IDS.has(id)) btn = 'light';
        else if (HEAVY_IDS.has(id)) btn = 'heavy';
        else if (id === 'dashAtk') btn = lp ? lp.btn : 'light';
        else return;
        const ref = lp && lp.btn === btn ? lp.t : t;
        if (lp) lp.used = true;
        const found = findCmd(btn, ref);
        const mv = found && set[found.c.id];
        if (!mv) return;
        taps.length = 0;
        if (mv.qiCost && f.qi < mv.qiCost) { api.hud.hint('气不足：' + mv.name + ' 需 ' + mv.qiCost + ' 点气', 1.4); return; }
        // 按「后」「左」「右」时角色会转身走开，指令技要朝搓招时的「前」出手：
        // 按角色朝向认出的指令朝第一下方向键时的朝向，按键位认出的指令朝镜头前方。
        // 同时清掉这一帧的移动输入，否则出招朝向和锁定会跟着还按住的方向键（主循环下一帧会重写）。
        if (found.key === 'f') f.ry = chainYaw;
        else { api.rig.forward(_fw); f.ry = Math.atan2(_fw.x, _fw.z); }
        if (f.intent && f.intent.move) f.intent.move.set(0, 0, 0);
        return { id: found.c.id, move: mv };
      } catch (e) { console.warn('[commands] resolve', e); }
    },
    moveStart(f, mv) {
      try {
        if (!mv || !mv._cmd || !f || !f.pos) return;
        const col = (CMD_BY_ID[mv._cmd] || {}).color || 0xf3d98e;
        if (mv.qiCost) api.fx.ring(new THREE.Vector3(f.pos.x, f.pos.y + 0.08, f.pos.z), 3.4, 0xffd27a);
        else api.fx.burst(new THREE.Vector3(f.pos.x, f.pos.y + 1.0, f.pos.z), col);
        if (f === G.player) {
          if (!mv.qiCost) { sfx('special', 0.42, 1.5); if (api.rig.kick) api.rig.kick(4); }
          api.hud.moveName(mv.name);
          stripHit(mv.name);
        } else {
          api.fx.text(new THREE.Vector3(f.pos.x, f.pos.y + 2.25, f.pos.z), mv.name, mv.qiCost ? 0xffd27a : col);
          if (!mv.qiCost && G.player && G.player.pos) {
            const v = Math.max(0, 1.1 - G.player.pos.distanceTo(f.pos) / 22) * 0.3;
            if (v > 0.03) sfx('special', v, 1.6);
          }
        }
      } catch (e) { console.warn('[commands] moveStart', e); }
    },
    matchStart() { reset(); },
    matchEnd() { reset(); },
    menuAct(act) {
      if (act === 'cmdlist') { openList(); return true; }
    },
  };
}
