// 武器数据、通用动画、招式表。
// 姿势约定见 character.js 顶部注释：角色面向 +Z，左侧 +X。
//  肩/髋 rx<0 向前抬；右肩 rz<0、左肩 rz>0 向外平举，平举后右臂 ry>0 / 左臂 ry<0 向前扫；
//  肘 rx<0 前弯；膝 rx>0 后弯；脊柱 rx>0 前倾、ry>0 上身左转（右肩向前）；
//  手 rx=+π/2 时兵器沿手臂伸出，rx=0 时垂直于前臂。
// 未指定 rootY 时自动按腿长贴地；未指定脚时自动放平。
import { THIGH, SHIN } from './character.js';

const PI = Math.PI, H = PI / 2;
const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'lShoulder', 'lElbow', 'lHand', 'rShoulder', 'rElbow', 'rHand',
  'lHip', 'lKnee', 'lFoot', 'rHip', 'rKnee', 'rFoot'];

export const WEAPON_IDS = ['sword', 'blade', 'spear', 'daggers', 'hammer', 'fists'];
export const WEAPONS = {
  sword: { id: 'sword', name: '剑', desc: '轻灵迅捷，刺击与回旋并重。招式衔接流畅，适合新手。', speed: 1.05, reach: 1.5, dmgMul: 1.0, color: 0xcfe6ff },
  blade: { id: 'blade', name: '刀', desc: '大开大合，劈砍势大力沉。重击可破防。', speed: 0.95, reach: 1.45, dmgMul: 1.12, color: 0xffe0b0 },
  spear: { id: 'spear', name: '枪', desc: '一寸长一寸强。攻击距离最远，横扫可击中多人。', speed: 0.9, reach: 2.4, dmgMul: 1.0, color: 0xffd0d0 },
  daggers: { id: 'daggers', name: '双刺', desc: '贴身快攻，连击数高但单击伤害低，攻击距离短。', speed: 1.25, reach: 1.0, dmgMul: 0.72, color: 0xd8ffd8 },
  hammer: { id: 'hammer', name: '锤', desc: '迟缓沉重，重击带霸体，一锤便能击飞对手。', speed: 0.78, reach: 1.6, dmgMul: 1.4, color: 0xffc070 },
  fists: { id: 'fists', name: '拳', desc: '拳脚并用，出手最快，上挑可将敌人打上半空。', speed: 1.2, reach: 1.05, dmgMul: 0.82, color: 0xfff2c0 },
};

// ---------------- 姿势工具 ----------------
function legDrop(hipsRx, hip, knee) {
  const a = hipsRx + (hip ? hip[0] : 0);
  const z = hip ? hip[2] || 0 : 0;
  const k = knee ? knee[0] : 0;
  return (THIGH * Math.cos(a) + SHIN * Math.cos(a + k)) * Math.cos(z);
}
// 构建完整姿势：自动贴地、自动放平脚
function P(def) {
  const p = {};
  for (const k in def) {
    const v = def[k];
    p[k] = Array.isArray(v) ? [v[0] || 0, v[1] || 0, v[2] || 0] : v;
  }
  const hx = p.hips ? p.hips[0] : 0;
  for (const s of ['l', 'r']) {
    if (!p[s + 'Foot']) {
      const a = hx + (p[s + 'Hip'] ? p[s + 'Hip'][0] : 0) + (p[s + 'Knee'] ? p[s + 'Knee'][0] : 0);
      p[s + 'Foot'] = [Math.max(-1.2, Math.min(1.2, -a)), 0, 0];
    }
  }
  if (p.rootY == null) {
    const d = Math.max(legDrop(hx, p.lHip, p.lKnee), legDrop(hx, p.rHip, p.rKnee));
    p.rootY = d - (THIGH + SHIN) + (p.dy || 0);
  }
  delete p.dy;
  return p;
}
const M = (...parts) => P(Object.assign({}, ...parts));

// 腿部预设
const LEGS = {
  stand: { lHip: [-0.04, 0, 0.05], lKnee: [0.1], rHip: [0.04, 0, -0.05], rKnee: [0.1] },
  guard: { lHip: [-0.42, 0.1, 0.12], lKnee: [0.55], rHip: [0.28, -0.15, -0.12], rKnee: [0.5] },
  lunge: { lHip: [-0.95, 0, 0.1], lKnee: [1.0], rHip: [0.55, 0, -0.1], rKnee: [0.12] },
  lungeR: { rHip: [-0.95, 0, -0.1], rKnee: [1.0], lHip: [0.55, 0, 0.1], lKnee: [0.12] },
  horse: { lHip: [-0.75, 0, 0.5], lKnee: [1.15], rHip: [-0.75, 0, -0.5], rKnee: [1.15] },
  crouch: { lHip: [-1.0, 0, 0.15], lKnee: [1.6], rHip: [-0.3, 0, -0.15], rKnee: [1.5] },
  back: { lHip: [-0.3, 0, 0.12], lKnee: [0.25], rHip: [0.1, 0, -0.12], rKnee: [0.9] },
  tuck: { lHip: [-1.3, 0, 0.12], lKnee: [1.9], rHip: [-0.8, 0, -0.12], rKnee: [1.7], rootY: 0.05 },
  air: { lHip: [-0.6, 0, 0.1], lKnee: [1.0], rHip: [0.2, 0, -0.1], rKnee: [0.8], rootY: 0.05 },
  kickR: { rHip: [-1.55, 0, -0.05], rKnee: [0.15], rFoot: [0.6], lHip: [0.15, 0, 0.08], lKnee: [0.3] },
  kickRhi: { rHip: [-2.1, 0, -0.1], rKnee: [0.05], rFoot: [0.7], lHip: [0.25, 0, 0.08], lKnee: [0.2], spine: [-0.35] },
  kickL: { lHip: [-1.55, 0, 0.05], lKnee: [0.15], lFoot: [0.6], rHip: [0.15, 0, -0.08], rKnee: [0.3] },
  chamberR: { rHip: [-1.4, 0, -0.05], rKnee: [1.7], rFoot: [0.5], lHip: [0.05, 0, 0.08], lKnee: [0.35] },
};
const ra = (s, e, h, hy = 0) => ({ rShoulder: s, rElbow: [e], rHand: [h, hy] });
const la = (s, e, h = 0, hy = 0) => ({ lShoulder: s, lElbow: [e], lHand: [h, hy] });
const body = (sx = 0, sy = 0, cx = 0, cy = 0, hx = 0) => ({ spine: [sx, sy], chest: [cx, cy], head: [hx, -(sy + cy) * 0.6] });

// 插值：关键帧之间用平滑曲线（可按帧指定 ease:'lin'|'out'|'in'）
function ease(k, e) {
  if (e === 'lin') return k;
  if (e === 'out') return 1 - (1 - k) * (1 - k) * (1 - k);
  if (e === 'in') return k * k;
  return k * k * (3 - 2 * k);
}
function lerpPose(a, b, w, wrap) {
  const out = {};
  for (const j of JOINTS) {
    const x = a[j], y = b[j];
    if (!x && !y) continue;
    const p = x || ZERO, q = y || ZERO;
    if (wrap) out[j] = [p[0] + wa(q[0] - p[0]) * w, p[1] + wa(q[1] - p[1]) * w, p[2] + wa(q[2] - p[2]) * w];
    else out[j] = [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w, p[2] + (q[2] - p[2]) * w];
  }
  out.rootY = (a.rootY || 0) + ((b.rootY || 0) - (a.rootY || 0)) * w;
  out.rootZ = (a.rootZ || 0) + ((b.rootZ || 0) - (a.rootZ || 0)) * w;
  return out;
}
const ZERO = [0, 0, 0];
const wa = d => Math.atan2(Math.sin(d), Math.cos(d));

export function samplePose(frames, t, loop = false) {
  if (!frames || !frames.length) return {};
  if (frames.length === 1) return frames[0].pose;
  const last = frames[frames.length - 1];
  if (loop) {
    const dur = last.t;
    t = ((t % dur) + dur) % dur;
  }
  if (t <= frames[0].t) return frames[0].pose;
  if (t >= last.t) return last.pose;
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i], b = frames[i + 1];
    if (t >= a.t && t <= b.t) {
      const k = (t - a.t) / Math.max(1e-5, b.t - a.t);
      return lerpPose(a.pose, b.pose, ease(k, b.ease), false);
    }
  }
  return last.pose;
}
// 状态间淡入淡出：角度取最短路径，避免旋转类招式结束时倒转
export function blendPose(a, b, w) { return lerpPose(a || {}, b || {}, w, true); }

const F = (...pairs) => pairs.map(([t, pose, e]) => ({ t, pose, ease: e }));
const anim = (dur, loop, frames) => ({ dur, loop, frames });

// ---------------- 各武器的站姿 / 持握 ----------------
const STYLE = {
  // 剑：右手斜指前下，左手剑指护胸，重心后坐
  sword: {
    idle: M(LEGS.guard, body(0.06, -0.22, 0, -0.08), ra([-0.65, 0.52, -0.12], -0.21, 1.45, -0.07), la([0.3, 0.08, 0.11], -2.2, 0.2, 0)),
    carry: { ...ra([0.03, 0.08, -0.26], -1.18, 0.1, -0.4), ...la([0.4, 0.23, 0.11], -1.43, 0.2, 0) },
    block: M(LEGS.guard, body(0.05, -0.05), ra([-0.76, 0.7, -0.1], -0.89, 0.45, 0.4), la([0.03, -0.57, 0.16], -2.16, 0.2, 0)),
  },
  // 刀：反手扛肩，刃斜指后上，左手散在体侧，架子大开
  blade: {
    idle: M(LEGS.guard, body(0.05, -0.16, 0, -0.04), ra([-0.48, -0.41, 0.16], -1.24, -0.15, 0), la([0.19, 0.2, 0.24], -0.52, -0.3, 0)),
    carry: { ...ra([0.04, 0.14, -0.23], -0.88, -0.14, -0.4), ...la([0.18, 0.17, 0.17], -0.84, -0.3, 0) },
    block: M(LEGS.guard, body(0.05, -0.05), ra([-0.74, 0.63, -0.15], -1.24, 0.85, 0.4), la([0.06, -0.5, 0.08], -2.11, -0.3, 0)),
  },
  // 枪：双手持杆，枪尖斜指天，右手在上，左手托杆，身形拧成一条斜线
  spear: {
    idle: M(LEGS.guard, body(0.04, -0.24, 0, -0.08), ra([-0.78, -0.04, -0.37], -2.01, 1.05, -0.4), la([-0.42, -0.75, -0.2], -0.45, 0.2, 0)),
    carry: { ...ra([0.4, -0.41, 0.05], -0.59, 2.67, -0.4), ...la([-0.32, 0.29, 0.19], -0.1, 0.2, 0) },
    block: M(LEGS.guard, body(0.02, -0.05), ra([-0.04, 0.43, -0.37], -2.2, 1.47, 0.9), la([-0.31, -0.79, -0.18], -1.32, 0.2, 0)),
  },
  // 双刺：反握，刃朝后下方，双肘夹紧，上身压低
  daggers: {
    idle: M(LEGS.guard, body(0.16, -0.12, 0.03, 0), ra([-0.48, -0.34, 0.06], -0.36, 2.65, -0.4), la([-0.36, -0.07, 0.15], -0.6, 2.8, -0.11)),
    carry: { ...ra([-0.3, -0.3, -0.13], -0.29, 2.8, -0.4), ...la([-0.09, 0.26, 0.16], -0.44, 2.8, 0.19) },
    block: M(LEGS.guard, body(0.05, 0), ra([-0.24, 0.44, -0.11], -1.89, 1.11, 0.69), la([-0.12, -0.41, 0.17], -2.01, 1.1, -0.69)),
  },
  // 锤：马步，右手把锤垂在身侧，锤头几乎擦地，左手横在身前
  hammer: {
    idle: M(LEGS.horse, body(0.1, -0.08), ra([0.08, 0.33, -0.26], -0.02, 1.35, 0), la([0.34, 0.02, 0.18], -2.01, 0.3, 0)),
    carry: { ...ra([-0.18, -0.31, -0.19], -0.16, 1.35, 0), ...la([0.09, 0.28, 0.2], -0.54, 0.3, 0) },
    block: M(LEGS.horse, body(0.05, 0), ra([-0.81, 0.56, -0.54], -1.07, 0.54, 0.11), la([-0.85, -0.03, 0.04], -2.01, 0.3, 0)),
  },
  // 拳：拳击架势，双拳护在颌前，前脚虚点
  fists: {
    idle: M(LEGS.guard, body(0.12, -0.22), ra([-0.66, 0.29, -0.06], -2.18, 0.3, 0), la([-0.47, 0.03, 0.21], -2.2, 0.3, 0)),
    carry: { ...ra([-0.07, -0.21, 0.02], -1.19, 0.3, 0), ...la([0.04, 0.1, 0.15], -1.29, 0.3, 0) },
    block: M(LEGS.guard, body(0.1, 0), ra([-0.75, 0.58, -0.5], -2.2, 0.3, 0), la([-0.77, -0.54, 0.42], -2.2, 0.3, 0)),
  },
};

// 呼吸：在站姿上叠加起伏
function breathe(base) {
  const b = { ...base, chest: [(base.chest || ZERO)[0] - 0.035, (base.chest || ZERO)[1], 0], rootY: base.rootY - 0.012 };
  return anim(2.6, true, F([0, base], [1.3, b], [2.6, base]));
}
const IDLE = {}, BLOCK = {}, RUN = {};
for (const w of WEAPON_IDS) {
  IDLE[w] = breathe(STYLE[w].idle);
  BLOCK[w] = anim(0.4, true, F([0, STYLE[w].block], [0.4, STYLE[w].block]));
}

// ---------------- 通用动画 ----------------
const runFrames = (arms) => {
  const lean = { spine: [0.28, 0], chest: [-0.05, 0], head: [-0.15, 0] };
  const A = (lH, lK, rH, rK, sw, dy) => M(lean, arms(sw), { lHip: [lH, 0, 0.05], lKnee: [lK], rHip: [rH, 0, -0.05], rKnee: [rK], dy });
  return F(
    [0, A(-0.95, 0.35, 0.55, 1.1, 1, -0.02)],
    [0.16, A(-0.15, 0.3, -0.5, 1.9, 0, 0.04)],
    [0.32, A(0.55, 1.1, -0.95, 0.35, -1, -0.02)],
    [0.48, A(-0.5, 1.9, -0.15, 0.3, 0, 0.04)],
    [0.64, A(-0.95, 0.35, 0.55, 1.1, 1, -0.02)],
  );
};
const swingArms = sw => ({ ...ra([0.7 * sw, 0, -0.12], -1.4, 0), ...la([-0.7 * sw, 0, 0.12], -1.4, 0) });
for (const w of WEAPON_IDS) {
  const carry = STYLE[w].carry;
  const twoHand = w === 'spear' || w === 'hammer' || w === 'daggers' || w === 'fists';
  RUN[w] = anim(0.64, true, runFrames(sw => {
    if (twoHand && w !== 'fists') return carry;
    if (w === 'fists') return { ...ra([0.5 * sw, 0, -0.15], -1.7, 0), ...la([-0.5 * sw, 0, 0.15], -1.7, 0) };
    return { ...carry, ...la([-0.7 * sw, 0, 0.12], -1.3, 0) };
  }));
}

const walk = anim(0.9, true, F(
  [0, M(swingArms(0.4), { lHip: [-0.4, 0, 0.05], lKnee: [0.15], rHip: [0.3, 0, -0.05], rKnee: [0.3] })],
  [0.225, M(swingArms(0), { lHip: [0, 0, 0.05], lKnee: [0.1], rHip: [-0.2, 0, -0.05], rKnee: [0.8] })],
  [0.45, M(swingArms(-0.4), { lHip: [0.3, 0, 0.05], lKnee: [0.3], rHip: [-0.4, 0, -0.05], rKnee: [0.15] })],
  [0.675, M(swingArms(0), { lHip: [-0.2, 0, 0.05], lKnee: [0.8], rHip: [0, 0, -0.05], rKnee: [0.1] })],
  [0.9, M(swingArms(0.4), { lHip: [-0.4, 0, 0.05], lKnee: [0.15], rHip: [0.3, 0, -0.05], rKnee: [0.3] })],
));

const armsUp = { ...ra([-0.4, 0, -0.9], -0.6, 0.6), ...la([-0.4, 0, 0.9], -0.6, 0) };
const lying = M({ hips: [-H + 0.05], spine: [0.08], head: [0.25], ...ra([0.2, 0, -0.9], -0.3, 0.4), ...la([0.2, 0, 0.9], -0.3) },
  { lHip: [-0.15, 0, 0.15], lKnee: [0.3], rHip: [-0.45, 0, -0.1], rKnee: [0.8], rootY: -0.82 });

export const ANIMS = {
  idle: IDLE.fists,
  walk,
  run: RUN.fists,
  jump: anim(0.35, false, F([0, M(LEGS.crouch, armsUp, { spine: [0.2] })], [0.12, M(LEGS.tuck, armsUp, { spine: [0.15] })], [0.35, M(LEGS.air, armsUp)])),
  fall: anim(0.5, false, F([0, M(LEGS.air, armsUp)], [0.5, M(LEGS.stand, armsUp, { lHip: [-0.3, 0, 0.1], lKnee: [0.5], rootY: 0.02 })])),
  land: anim(0.2, false, F([0, M(LEGS.crouch, { spine: [0.35] }, armsUp)], [0.2, M(LEGS.guard, { spine: [0.1] })])),
  dodge: anim(0.5, false, F(
    [0, M(LEGS.crouch, { spine: [0.4], ...ra([-1, 0, -0.2], -1.5, 1.2), ...la([-1, 0, 0.2], -1.5) })],
    [0.1, M(LEGS.tuck, { hips: [1.5], spine: [0.6], neck: [0.4], ...ra([-1.2, 0, -0.1], -2, 1.2), ...la([-1.2, 0, 0.1], -2), rootY: -0.5 })],
    [0.24, M(LEGS.tuck, { hips: [3.4], spine: [0.6], neck: [0.4], ...ra([-1.2, 0, -0.1], -2, 1.2), ...la([-1.2, 0, 0.1], -2), rootY: -0.5 })],
    [0.38, M(LEGS.crouch, { hips: [5.6], spine: [0.5], ...ra([-1, 0, -0.2], -1.6, 1.2), ...la([-1, 0, 0.2], -1.6), rootY: -0.45 })],
    [0.5, M(LEGS.crouch, { hips: [2 * PI], spine: [0.3], ...ra([-0.8, 0, -0.2], -1.4, 1.2), ...la([-0.8, 0, 0.2], -1.4) })],
  )),
  block: BLOCK.sword,
  blockHit: anim(0.25, false, F([0, M(LEGS.back, { spine: [-0.2], head: [-0.2] })], [0.25, M(LEGS.guard)])),
  hitLight: anim(0.4, false, F(
    [0, M(LEGS.guard, { spine: [-0.1] })],
    [0.06, M(LEGS.back, { spine: [-0.35, 0.2], head: [-0.4], ...ra([0.3, 0, -0.5], -0.5, 1), ...la([0.3, 0, 0.5], -0.5) }), 'out'],
    [0.4, M(LEGS.guard, { spine: [0.05] })],
  )),
  hitHeavy: anim(0.6, false, F(
    [0, M(LEGS.guard)],
    [0.08, M(LEGS.back, { spine: [-0.55, -0.3], head: [-0.6], ...ra([0.4, 0, -1.1], -0.4, 1), ...la([0.4, 0, 1.1], -0.4) }), 'out'],
    [0.35, M(LEGS.crouch, { spine: [0.45], head: [0.3], ...ra([-0.3, 0, -0.4], -0.8, 1), ...la([-0.3, 0, 0.4], -0.8) })],
    [0.6, M(LEGS.guard, { spine: [0.1] })],
  )),
  knockdown: anim(1.0, false, F(
    [0, M(LEGS.back, { spine: [-0.5], head: [-0.6], ...armsUp })],
    [0.25, M(LEGS.air, { hips: [-1.1], spine: [-0.2], head: [-0.4], ...armsUp, rootY: -0.2 })],
    [0.45, lying, 'out'],
    [1.0, lying],
  )),
  getup: anim(0.55, false, F(
    [0, lying],
    [0.2, M({ hips: [-0.6], spine: [0.9], head: [0.2], ...ra([0.5, 0, -0.3], -0.2, 1), ...la([0.5, 0, 0.3], -0.2) },
      { lHip: [-1.0, 0, 0.2], lKnee: [2.0], rHip: [-1.4, 0, -0.1], rKnee: [1.3], rootY: -0.7 })],
    [0.4, M(LEGS.crouch, { spine: [0.5] })],
    [0.55, M(LEGS.guard, { spine: [0.1] })],
  )),
  guardBroken: anim(0.8, false, F(
    [0, M(LEGS.guard)],
    [0.1, M(LEGS.back, { spine: [-0.45, 0.3], head: [-0.5], ...ra([-0.5, -0.8, -1.4], -0.2, 1.4), ...la([-0.5, 0.8, 1.4], -0.2) }), 'out'],
    [0.55, M(LEGS.back, { spine: [-0.3, 0.2], head: [-0.2], ...ra([-0.2, -0.5, -1.0], -0.4, 1.4), ...la([-0.2, 0.5, 1.0], -0.4) })],
    [0.8, M(LEGS.guard)],
  )),
  death: anim(1.2, false, F(
    [0, M(LEGS.back, { spine: [-0.4], head: [-0.6], ...armsUp })],
    [0.3, M(LEGS.crouch, { spine: [0.6], head: [0.4], ...ra([0.2, 0, -0.5], -0.3, 1), ...la([0.2, 0, 0.5], -0.3) })],
    [0.75, lying, 'in'],
    [1.2, lying],
  )),
  victory: anim(1.2, false, F(
    [0, M(LEGS.guard)],
    [0.4, M(LEGS.stand, { spine: [-0.05], ...ra([-2.9, 0, -0.25], -0.1, 0.9), ...la([-0.9, -0.6, 0.2], -1.9) })],
    [1.2, M(LEGS.stand, { spine: [-0.05], ...ra([-2.95, 0, -0.25], -0.05, 0.9), ...la([-0.9, -0.6, 0.2], -1.9) })],
  )),
  pickup: anim(0.4, false, F(
    [0, M(LEGS.guard)],
    [0.18, M(LEGS.crouch, { spine: [0.7], ...ra([-1.0, 0, -0.2], -0.2, 1.2) })],
    [0.4, M(LEGS.guard)],
  )),
};

export function getIdle(w) { return IDLE[w] || IDLE.fists; }
export function getRun(w) { return RUN[w] || RUN.fists; }
export function getBlock(w) { return BLOCK[w] || BLOCK.fists; }

// ---------------- 招式构建工具 ----------------
// 单手兵器挥砍：手臂平举后用 ry 扫动，hand 控制刃与手臂夹角
function move(def) {
  const m = Object.assign({ next: {}, trail: true }, def);
  m.frames = F(...def.frames);
  if (m.cancelAt == null) m.cancelAt = m.dur * 0.62;
  return m;
}
const S = w => STYLE[w].idle;

// 模板：不同武器复用，参数决定手臂角度与时长
function thrust(w, o) {
  const two = o.two;
  const lArmBack = two ? la([-1.45, -0.25, -0.05], -0.2, 0.2) : la([0.5, 0, 0.75], -0.4, 0);
  const lArmWind = two ? la([-1.2, -0.3, 0.0], -0.9, 0.2) : la([-0.6, -0.3, 0.5], -1.9, 0.2);
  const t1 = o.t1, d = o.dur;
  return move({
    id: o.id, name: o.name, dur: d, sfx: o.sfx,
    frames: [
      [0, S(w)],
      [t1 * 0.55, M(LEGS.guard, body(0.05, -0.55, 0, -0.1), ra([-1.0, 0.2, -0.35], -1.7, 1.75), lArmWind)],
      [t1, M(o.legs || LEGS.lunge, body(0.25, 0.25, 0.05, 0.2), ra([-1.55, 0.05, -0.05], -0.05, 1.55), lArmBack), 'out'],
      [t1 + 0.08, M(o.legs || LEGS.lunge, body(0.25, 0.25, 0.05, 0.2), ra([-1.55, 0.05, -0.05], -0.05, 1.55), lArmBack)],
      [d, S(w)],
    ],
    hits: [{ t0: t1 - 0.05, t1: t1 + 0.06, dmg: o.dmg, knock: o.knock || 'light', push: o.push ?? 1.2, guardBreak: o.gb }],
    lunge: [{ t0: t1 * 0.5, t1: t1 + 0.02, speed: o.lunge ?? 4 }],
    cancelAt: o.cancel ?? t1 + 0.1, next: o.next || {},
  });
}
// 横扫：from/to 为右臂平举时的 ry（负=身后右侧，正=身前左侧）
function slash(w, o) {
  const two = o.two, t0 = o.t0, t1 = o.t1, d = o.dur;
  const hand = o.hand ?? 1.3;
  const tilt = o.tilt ?? -0.25;       // 肩 rx：负值手臂略抬高
  const arm = (ry, e) => ra([tilt, ry, o.rz ?? -1.35], e, hand);
  const lA = (ry) => two ? la([tilt - 0.3, ry * 0.6 - 0.6, 0.2], -1.0, 0.3) : la([-0.3, 0, 0.7], -0.6, 0);
  return move({
    id: o.id, name: o.name, dur: d, sfx: o.sfx,
    frames: [
      [0, S(w)],
      [t0, M(o.legsA || LEGS.guard, body(0.1, -0.7 * Math.sign(o.to - o.from), 0, -0.25 * Math.sign(o.to - o.from)), arm(o.from, o.eA ?? -0.6), lA(o.from)), 'out'],
      [t1, M(o.legsB || LEGS.lunge, body(0.2, 0.55 * Math.sign(o.to - o.from), 0.05, 0.25 * Math.sign(o.to - o.from)), arm(o.to, o.eB ?? -0.15), lA(o.to)), 'lin'],
      [t1 + 0.07, M(o.legsB || LEGS.lunge, body(0.2, 0.6 * Math.sign(o.to - o.from), 0.05, 0.25 * Math.sign(o.to - o.from)), arm(o.to + 0.15 * Math.sign(o.to - o.from), o.eB ?? -0.15), lA(o.to)), 'out'],
      [d, S(w)],
    ],
    hits: [{ t0: t0 + (t1 - t0) * 0.15, t1: t1 + 0.04, dmg: o.dmg, knock: o.knock || 'light', push: o.push ?? 1.2, guardBreak: o.gb, aoe: o.aoe }],
    lunge: [{ t0: t0, t1: t1, speed: o.lunge ?? 2.5 }],
    cancelAt: o.cancel ?? t1 + 0.1, next: o.next || {}, superArmor: o.armor,
  });
}
// 竖劈：手臂从头顶劈下
function chop(w, o) {
  const two = o.two, t0 = o.t0, t1 = o.t1, d = o.dur;
  const lUp = two ? la([-2.7, -0.2, -0.3], -0.5, 0.3) : la([-0.5, 0, 0.6], -0.8);
  const lDn = two ? la([-0.9, -0.3, -0.25], -0.3, 0.3) : la([0.4, 0, 0.7], -0.4);
  return move({
    id: o.id, name: o.name, dur: d, sfx: o.sfx || 'swingHeavy',
    frames: [
      [0, S(w)],
      [t0, M(o.legsA || LEGS.back, body(-0.25, -0.2, -0.1, 0, -0.1), ra([-2.95, 0.1, -0.15], -0.5, o.hand ?? 1.0), lUp), 'out'],
      [t0 + (t1 - t0) * 0.35, M(o.legsA || LEGS.back, body(-0.2, -0.2, -0.1, 0, -0.1), ra([-3.05, 0.1, -0.15], -0.4, o.hand ?? 1.0), lUp)],
      [t1, M(o.legsB || LEGS.lunge, body(0.5, 0.1, 0.1, 0, 0.1), ra([-0.75, 0.05, -0.1], -0.05, o.handB ?? 1.6), lDn), 'in'],
      [t1 + 0.12, M(o.legsB || LEGS.lunge, body(0.55, 0.1, 0.1, 0, 0.1), ra([-0.6, 0.05, -0.1], -0.05, o.handB ?? 1.6), lDn)],
      [d, S(w)],
    ],
    hits: [{ t0: t0 + (t1 - t0) * 0.55, t1: t1 + 0.05, dmg: o.dmg, knock: o.knock || 'heavy', push: o.push ?? 2.5, guardBreak: o.gb ?? true, aoe: o.aoe }],
    lunge: [{ t0: t0, t1: t1, speed: o.lunge ?? 3 }],
    cancelAt: o.cancel ?? t1 + 0.2, next: o.next || {}, superArmor: o.armor,
  });
}
// 上挑：挑飞
function rising(w, o) {
  const two = o.two, t0 = o.t0, t1 = o.t1, d = o.dur;
  return move({
    id: o.id, name: o.name, dur: d, sfx: 'swingHeavy',
    frames: [
      [0, S(w)],
      [t0, M(LEGS.crouch, body(0.45, -0.4, 0, -0.1), ra([0.45, -0.2, -0.3], -0.2, 1.5), two ? la([-0.4, -0.4, 0], -0.8, 0.2) : la([-0.5, 0, 0.5], -1.2)), 'out'],
      [t1, M(LEGS.stand, body(-0.25, 0.2, -0.1, 0.1, -0.2), ra([-2.8, 0.1, -0.2], -0.1, 1.2), two ? la([-2.4, -0.3, 0], -0.4, 0.2) : la([0.3, 0, 0.9], -0.3), { dy: 0.05 })],
      [t1 + 0.1, M(LEGS.stand, body(-0.25, 0.2, -0.1, 0.1, -0.2), ra([-2.9, 0.1, -0.2], -0.1, 1.2), two ? la([-2.4, -0.3, 0], -0.4, 0.2) : la([0.3, 0, 0.9], -0.3), { dy: 0.05 })],
      [d, S(w)],
    ],
    hits: [{ t0: t0 + (t1 - t0) * 0.25, t1: t1 + 0.04, dmg: o.dmg, knock: 'launch', push: 0.8, guardBreak: o.gb }],
    lunge: [{ t0: t0 * 0.5, t1: t1, speed: o.lunge ?? 2 }],
    rise: o.rise ? [{ t0: t1 - 0.04, t1: t1 + 0.04, speed: o.rise }] : undefined,
    cancelAt: o.cancel ?? t1 + 0.12, next: o.next || {},
  });
}
// 旋转斩：hips ry 转若干圈，手臂平举
function spin(w, o) {
  const two = o.two, t0 = o.t0, t1 = o.t1, d = o.dur, turns = o.turns || 1;
  const arm = ra([-0.25, 0.5, -1.4], -0.15, o.hand ?? 1.35);
  const lA = two ? la([-0.6, -0.2, 0.1], -1.2, 0.3) : la([-0.2, 0, 1.3], -0.2);
  const n = Math.max(2, Math.ceil(turns * 4));
  const frames = [[0, S(w)], [t0, M(LEGS.guard, body(0.1, -0.8, 0, -0.3), ra([-0.25, -0.6, -1.4], -0.5, o.hand ?? 1.35), lA), 'out']];
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    frames.push([t0 + (t1 - t0) * k, M(o.legs || LEGS.horse, { hips: [0, turns * 2 * PI * k] }, body(0.15, 0.2, 0, 0), arm, lA, { dy: o.air ? 0.1 : 0 }), 'lin']);
  }
  frames.push([d, S(w)]);
  const hits = [];
  const nh = o.hits || Math.max(1, Math.round(turns));
  for (let i = 0; i < nh; i++) {
    const a = t0 + (t1 - t0) * (i / nh), b = t0 + (t1 - t0) * ((i + 1) / nh);
    hits.push({ t0: a, t1: b, dmg: o.dmg, knock: i === nh - 1 ? (o.lastKnock || 'heavy') : 'light', push: i === nh - 1 ? (o.push ?? 3) : 0.6, aoe: o.aoe, guardBreak: i === nh - 1 && o.gb });
  }
  return move({
    id: o.id, name: o.name, dur: d, sfx: o.sfx || 'swingHeavy', frames, hits,
    lunge: [{ t0, t1, speed: o.lunge ?? 3 }], cancelAt: o.cancel ?? t1 + 0.12, next: o.next || {},
    invuln: o.invuln, superArmor: o.armor, qiCost: o.qi, rise: o.rise,
  });
}
// 空中下劈
function airChop(w, o) {
  const two = o.two;
  return move({
    id: 'airAtk', name: o.name, dur: o.dur, air: true, sfx: 'swingHeavy',
    frames: [
      [0, M(LEGS.tuck, body(-0.2, -0.2), ra([-2.9, 0, -0.2], -0.6, 1.0), two ? la([-2.6, -0.2, -0.2], -0.6) : la([-0.6, 0, 0.9], -0.5))],
      [o.t1, M(LEGS.air, body(0.6, 0.1, 0.1), ra([-0.6, 0, -0.1], -0.05, 1.6), two ? la([-0.8, -0.3, -0.2], -0.3) : la([0.4, 0, 0.9], -0.3)), 'in'],
      [o.dur, M(LEGS.crouch, body(0.4), ra([-0.6, 0, -0.1], -0.1, 1.6), la([0.2, 0, 0.6], -0.4))],
    ],
    hits: [{ t0: o.t1 * 0.4, t1: o.t1 + 0.12, dmg: o.dmg, knock: o.knock || 'down', push: 1.5, guardBreak: o.gb }],
    rise: [{ t0: 0, t1: 0.05, speed: 2.5 }],
    cancelAt: o.dur * 0.85,
  });
}
// 连续多段（以若干帧给出的拳/刺）
function multi(id, name, w, dur, strikes, o = {}) {
  const frames = [[0, S(w)]];
  const hits = [];
  for (const s of strikes) {
    frames.push([s.tw, s.wind]);
    frames.push([s.t, s.pose, 'out']);
    hits.push({ t0: s.t - 0.05, t1: s.t + 0.05, dmg: s.dmg, knock: s.knock || 'light', push: s.push ?? 0.7, guardBreak: s.gb, aoe: s.aoe });
  }
  frames.push([dur, S(w)]);
  return move({ id, name, dur, frames, hits, lunge: o.lunge, rise: o.rise, cancelAt: o.cancel ?? dur * 0.7, next: o.next || {}, invuln: o.invuln, superArmor: o.armor, qiCost: o.qi, sfx: o.sfx, air: o.air });
}
// 绝招统一加上耗气与无敌
function special(m, inv) { m.qiCost = 100; m.invuln = inv; m.superArmor = true; m.sfx = 'special'; return m; }

// ---------------- 招式表 ----------------
export const MOVES = {};

// 剑
MOVES.sword = {
  light1: thrust('sword', { id: 'light1', name: '白虹贯日', dur: 0.42, t1: 0.15, dmg: 7, lunge: 4.5, next: { light: 'light2', heavy: 'heavy1' } }),
  light2: slash('sword', { id: 'light2', name: '横云断峰', dur: 0.46, t0: 0.07, t1: 0.18, from: -0.6, to: 1.7, dmg: 8, next: { light: 'light3', heavy: 'branchA' } }),
  light3: slash('sword', { id: 'light3', name: '回风拂柳', dur: 0.46, t0: 0.07, t1: 0.18, from: 1.9, to: -0.5, eA: -1.3, hand: 1.1, tilt: -0.5, dmg: 8, next: { light: 'light4', heavy: 'branchB' } }),
  light4: spin('sword', { id: 'light4', name: '流星赶月', dur: 0.62, t0: 0.08, t1: 0.36, turns: 1, hits: 2, dmg: 6, lastKnock: 'heavy', push: 3.2, lunge: 4 }),
  heavy1: chop('sword', { id: 'heavy1', name: '泰山压顶', dur: 0.72, t0: 0.2, t1: 0.33, dmg: 16 }),
  branchA: rising('sword', { id: 'branchA', name: '燕子穿云', dur: 0.62, t0: 0.1, t1: 0.22, dmg: 12, rise: 6.5, next: { light: 'airAtk' } }),
  branchB: multi('branchB', '梅花五弄', 'sword', 0.85, [0.12, 0.24, 0.36, 0.48, 0.62].map((t, i) => ({
    tw: t - 0.06, t,
    wind: M(LEGS.guard, body(0.1, -0.3), ra([-1.3 + (i % 2) * 0.3, 0.2, -0.3], -1.5, 1.7), la([-0.6, -0.3, 0.5], -1.9, 0.2)),
    pose: M(LEGS.lunge, body(0.25, 0.3), ra([-1.55 + (i % 2) * 0.35, 0.05 + (i % 3 - 1) * 0.2, -0.05], -0.05, 1.55), la([0.5, 0, 0.75], -0.4)),
    dmg: i === 4 ? 9 : 4, knock: i === 4 ? 'heavy' : 'light', push: i === 4 ? 2.5 : 0.5,
  })), { lunge: [{ t0: 0.05, t1: 0.6, speed: 2.2 }], cancel: 0.72 }),
  dashAtk: thrust('sword', { id: 'dashAtk', name: '惊鸿一瞥', dur: 0.55, t1: 0.2, dmg: 12, knock: 'heavy', lunge: 11, push: 2.5, cancel: 0.38 }),
  airAtk: airChop('sword', { name: '飞燕回翔', dur: 0.5, t1: 0.18, dmg: 10 }),
  special: special(spin('sword', { id: 'special', name: '剑气纵横', dur: 1.2, t0: 0.15, t1: 0.95, turns: 3, hits: 6, dmg: 9, aoe: 3.6, lastKnock: 'down', push: 5, lunge: 6, gb: true, cancel: 1.1 }), [0, 1.0]),
};

// 刀
MOVES.blade = {
  light1: slash('blade', { id: 'light1', name: '劈风', dur: 0.48, t0: 0.08, t1: 0.2, from: -0.5, to: 1.6, tilt: -0.55, rz: -1.2, hand: 1.0, dmg: 8, next: { light: 'light2', heavy: 'heavy1' } }),
  light2: slash('blade', { id: 'light2', name: '回刀', dur: 0.48, t0: 0.08, t1: 0.2, from: 1.8, to: -0.4, eA: -1.3, tilt: -0.2, hand: 1.0, dmg: 8, next: { light: 'light3', heavy: 'branchA' } }),
  light3: chop('blade', { id: 'light3', name: '断流', dur: 0.55, t0: 0.1, t1: 0.22, dmg: 9, knock: 'light', gb: false, push: 1.2, cancel: 0.34, next: { light: 'light4', heavy: 'branchB' } }),
  light4: spin('blade', { id: 'light4', name: '狂风卷地', dur: 0.7, t0: 0.1, t1: 0.42, turns: 1, hits: 2, dmg: 8, lastKnock: 'down', push: 3.5, lunge: 4, hand: 1.1 }),
  heavy1: slash('blade', { id: 'heavy1', name: '开山', dur: 0.8, t0: 0.28, t1: 0.42, from: -1.0, to: 1.9, tilt: -0.1, rz: -1.45, hand: 1.2, dmg: 18, knock: 'heavy', push: 3, gb: true, lunge: 3.5, cancel: 0.58, legsA: LEGS.back, legsB: LEGS.horse }),
  branchA: rising('blade', { id: 'branchA', name: '旋龙升', dur: 0.66, t0: 0.12, t1: 0.25, dmg: 13, rise: 6, next: { light: 'airAtk' } }),
  branchB: spin('blade', { id: 'branchB', name: '刀轮', dur: 0.95, t0: 0.12, t1: 0.7, turns: 2, hits: 4, dmg: 6, lastKnock: 'heavy', push: 3.5, lunge: 3, aoe: 2.2, hand: 1.1, legs: LEGS.horse }),
  dashAtk: slash('blade', { id: 'dashAtk', name: '一刀两断', dur: 0.6, t0: 0.06, t1: 0.2, from: -0.8, to: 1.9, tilt: -0.1, rz: -1.4, dmg: 13, knock: 'heavy', push: 3, lunge: 10, cancel: 0.42 }),
  airAtk: airChop('blade', { name: '鹰击长空', dur: 0.55, t1: 0.2, dmg: 12, gb: true }),
  special: special(chop('blade', { id: 'special', name: '破天一刀', dur: 1.25, t0: 0.4, t1: 0.62, dmg: 42, knock: 'down', push: 6, aoe: 4, lunge: 8, cancel: 1.1, legsB: LEGS.horse }), [0, 1.0]),
};
// 破天一刀：蓄力时缓慢抬刀，加一段起手的升空
MOVES.blade.special.rise = [{ t0: 0.15, t1: 0.25, speed: 5 }];

// 枪
const SP = 'spear';
MOVES.spear = {
  light1: thrust(SP, { id: 'light1', name: '灵蛇出洞', dur: 0.46, t1: 0.17, dmg: 8, two: true, lunge: 3, next: { light: 'light2', heavy: 'heavy1' } }),
  light2: thrust(SP, { id: 'light2', name: '毒龙钻', dur: 0.46, t1: 0.17, dmg: 8, two: true, lunge: 3.5, legs: LEGS.lungeR, next: { light: 'light3', heavy: 'branchA' } }),
  light3: slash(SP, { id: 'light3', name: '横扫六合', dur: 0.6, t0: 0.1, t1: 0.26, from: -0.8, to: 1.9, rz: -1.3, hand: 1.5, two: true, dmg: 9, aoe: 2.6, push: 1.6, next: { light: 'light4', heavy: 'branchB' } }),
  light4: spin(SP, { id: 'light4', name: '霸王卸甲', dur: 0.8, t0: 0.12, t1: 0.5, turns: 1, hits: 2, dmg: 8, lastKnock: 'down', push: 4, aoe: 2.8, hand: 1.5, two: true }),
  heavy1: chop(SP, { id: 'heavy1', name: '枪挑山河', dur: 0.8, t0: 0.24, t1: 0.38, dmg: 17, two: true, hand: 1.3, handB: 1.65, push: 3 }),
  branchA: rising(SP, { id: 'branchA', name: '青龙摆尾', dur: 0.66, t0: 0.12, t1: 0.25, dmg: 12, two: true, rise: 5, next: { light: 'airAtk' } }),
  branchB: multi('branchB', '百鸟朝凤', SP, 0.9, [0.14, 0.26, 0.38, 0.5, 0.64].map((t, i) => ({
    tw: t - 0.06, t,
    wind: M(LEGS.guard, body(0.05, -0.5), ra([-0.6, 0.15, -0.3], -1.5, 1.7), la([-1.2, -0.3, 0], -0.9, 0.2)),
    pose: M(LEGS.lunge, body(0.25, 0.25), ra([-1.55 + (i % 3 - 1) * 0.15, 0.05 + (i % 2 ? 0.15 : -0.1), -0.05], -0.05, 1.55), la([-1.45, -0.25, -0.05], -0.2, 0.2)),
    dmg: i === 4 ? 10 : 4, knock: i === 4 ? 'heavy' : 'light', push: i === 4 ? 3 : 0.5,
  })), { lunge: [{ t0: 0.05, t1: 0.66, speed: 1.6 }], cancel: 0.76 }),
  dashAtk: thrust(SP, { id: 'dashAtk', name: '白马踏营', dur: 0.62, t1: 0.22, dmg: 14, two: true, knock: 'heavy', lunge: 12, push: 3, cancel: 0.42 }),
  airAtk: airChop(SP, { name: '流星坠', dur: 0.55, t1: 0.2, dmg: 11, two: true }),
  special: special(multi('special', '龙战于野', SP, 1.35, [
    ...[0.15, 0.27, 0.39, 0.51, 0.63, 0.75].map((t, i) => ({
      tw: t - 0.05, t,
      wind: M(LEGS.guard, body(0.05, -0.5), ra([-0.6, 0.15, -0.3], -1.5, 1.7), la([-1.2, -0.3, 0], -0.9, 0.2)),
      pose: M(LEGS.lunge, body(0.25, 0.25), ra([-1.55 + (i % 3 - 1) * 0.2, (i % 2 ? 0.2 : -0.15), -0.05], -0.05, 1.55), la([-1.45, -0.25, -0.05], -0.2, 0.2)),
      dmg: 5, knock: 'light', push: 0.4,
    })),
    { tw: 0.9, t: 1.02, wind: M(LEGS.crouch, body(0.45, -0.4), ra([0.45, -0.2, -0.3], -0.2, 1.5), la([-0.4, -0.4, 0], -0.8, 0.2)),
      pose: M(LEGS.stand, body(-0.25, 0.2), ra([-2.8, 0.1, -0.2], -0.1, 1.2), la([-2.4, -0.3, 0], -0.4, 0.2)), dmg: 14, knock: 'launch', push: 2, aoe: 3.5, gb: true },
  ], { lunge: [{ t0: 0.05, t1: 0.8, speed: 4 }], cancel: 1.25 }), [0, 1.1]),
};

// 双刺
const DG = 'daggers';
const dgStab = (side, up = 0, legs = LEGS.lunge) => side === 'r'
  ? M(legs, body(0.3, 0.35), ra([-1.5 - up, 0.05, -0.05], -0.05, 1.5), la([-0.95, -0.2, 0.15], -1.4, 1.6))
  : M(legs === LEGS.lunge ? LEGS.lungeR : legs, body(0.3, -0.35), la([-1.5 - up, -0.05, 0.05], -0.05, 1.5), ra([-0.85, 0.2, -0.15], -1.25, 1.6));
const dgWind = side => side === 'r'
  ? M(LEGS.guard, body(0.2, -0.3), ra([-0.6, 0.1, -0.3], -1.8, 1.6), la([-0.95, -0.2, 0.15], -1.4, 1.6))
  : M(LEGS.guard, body(0.2, 0.3), la([-0.6, -0.1, 0.3], -1.8, 1.6), ra([-0.85, 0.2, -0.15], -1.25, 1.6));
MOVES.daggers = {
  light1: multi('light1', '蜂刺', DG, 0.36, [{ tw: 0.06, t: 0.12, wind: dgWind('r'), pose: dgStab('r'), dmg: 6 }], { lunge: [{ t0: 0.04, t1: 0.14, speed: 4 }], cancel: 0.18, next: { light: 'light2', heavy: 'heavy1' } }),
  light2: multi('light2', '蝶影', DG, 0.36, [{ tw: 0.06, t: 0.12, wind: dgWind('l'), pose: dgStab('l'), dmg: 6 }], { lunge: [{ t0: 0.04, t1: 0.14, speed: 4 }], cancel: 0.18, next: { light: 'light3', heavy: 'branchA' } }),
  light3: multi('light3', '双燕', DG, 0.46, [
    { tw: 0.06, t: 0.12, wind: dgWind('r'), pose: dgStab('r', 0.3), dmg: 5 },
    { tw: 0.18, t: 0.24, wind: dgWind('l'), pose: dgStab('l', 0.3), dmg: 5 },
  ], { lunge: [{ t0: 0.04, t1: 0.26, speed: 3.5 }], cancel: 0.3, next: { light: 'light4', heavy: 'branchB' } }),
  light4: spin(DG, { id: 'light4', name: '风车', dur: 0.62, t0: 0.08, t1: 0.4, turns: 2, hits: 3, dmg: 5, lastKnock: 'heavy', push: 3, hand: 1.55, two: true, lunge: 4 }),
  heavy1: multi('heavy1', '穿心', DG, 0.66, [{
    tw: 0.2, t: 0.3, wind: M(LEGS.crouch, body(0.4, 0), ra([-0.4, 0.3, -0.2], -1.9, 1.6), la([-0.4, -0.3, 0.2], -1.9, 1.6)),
    pose: M(LEGS.lunge, body(0.35, 0), ra([-1.5, 0.25, -0.05], 0, 1.5), la([-1.5, -0.25, 0.05], 0, 1.5)), dmg: 15, knock: 'heavy', push: 2.5, gb: true,
  }], { lunge: [{ t0: 0.2, t1: 0.32, speed: 7 }], cancel: 0.46 }),
  branchA: rising(DG, { id: 'branchA', name: '燕回头', dur: 0.56, t0: 0.08, t1: 0.2, dmg: 10, rise: 6.5, two: true, next: { light: 'airAtk' } }),
  branchB: multi('branchB', '暴雨梨花', DG, 0.9, [0.1, 0.18, 0.26, 0.34, 0.42, 0.5, 0.6].map((t, i) => ({
    tw: t - 0.04, t, wind: dgWind(i % 2 ? 'l' : 'r'), pose: dgStab(i % 2 ? 'l' : 'r', (i % 3) * 0.2),
    dmg: i === 6 ? 7 : 3, knock: i === 6 ? 'heavy' : 'light', push: i === 6 ? 2.5 : 0.3,
  })), { lunge: [{ t0: 0.05, t1: 0.62, speed: 2.5 }], cancel: 0.72 }),
  dashAtk: multi('dashAtk', '鬼影', DG, 0.5, [
    { tw: 0.04, t: 0.12, wind: dgWind('r'), pose: dgStab('r'), dmg: 6 },
    { tw: 0.16, t: 0.22, wind: dgWind('l'), pose: dgStab('l'), dmg: 7, knock: 'heavy', push: 2 },
  ], { lunge: [{ t0: 0.02, t1: 0.22, speed: 11 }], cancel: 0.34 }),
  airAtk: airChop(DG, { name: '鹞子翻身', dur: 0.45, t1: 0.16, dmg: 9, two: true }),
  special: special(spin(DG, { id: 'special', name: '千蛛万毒', dur: 1.15, t0: 0.1, t1: 0.95, turns: 4, hits: 8, dmg: 5, aoe: 3, lastKnock: 'down', push: 4.5, lunge: 7, hand: 1.55, two: true, cancel: 1.05 }), [0, 1.0]),
};

// 锤
const HM = 'hammer';
MOVES.hammer = {
  light1: slash(HM, { id: 'light1', name: '撼山', dur: 0.62, t0: 0.14, t1: 0.3, from: -0.7, to: 1.7, rz: -1.25, hand: 1.45, two: true, dmg: 9, push: 1.8, next: { light: 'light2', heavy: 'heavy1' } }),
  light2: slash(HM, { id: 'light2', name: '回旋锤', dur: 0.62, t0: 0.14, t1: 0.3, from: 1.8, to: -0.5, eA: -1.0, hand: 1.45, two: true, dmg: 9, push: 1.8, next: { light: 'light3', heavy: 'branchA' } }),
  light3: chop(HM, { id: 'light3', name: '震岳', dur: 0.8, t0: 0.18, t1: 0.36, dmg: 12, two: true, hand: 1.2, handB: 1.9, knock: 'heavy', gb: false, push: 2.5, aoe: 1.8, cancel: 0.5, next: { light: 'light4', heavy: 'branchB' } }),
  light4: spin(HM, { id: 'light4', name: '流星锤', dur: 0.95, t0: 0.14, t1: 0.62, turns: 1.5, hits: 2, dmg: 11, lastKnock: 'down', push: 5, aoe: 2.6, hand: 1.45, two: true, armor: true }),
  heavy1: chop(HM, { id: 'heavy1', name: '天崩', dur: 1.0, t0: 0.38, t1: 0.52, dmg: 20, two: true, hand: 1.2, handB: 1.9, push: 4, aoe: 2.2, armor: true, legsB: LEGS.horse }),
  branchA: rising(HM, { id: 'branchA', name: '冲天锤', dur: 0.85, t0: 0.18, t1: 0.34, dmg: 15, two: true, gb: true, rise: 4 }),
  branchB: spin(HM, { id: 'branchB', name: '金刚旋', dur: 1.2, t0: 0.15, t1: 0.95, turns: 2.5, hits: 4, dmg: 8, lastKnock: 'down', push: 5, aoe: 2.8, hand: 1.45, two: true, armor: true, lunge: 2 }),
  dashAtk: slash(HM, { id: 'dashAtk', name: '野牛冲', dur: 0.8, t0: 0.1, t1: 0.28, from: -0.6, to: 1.8, rz: -1.25, hand: 1.45, two: true, dmg: 15, knock: 'down', push: 4, lunge: 9, armor: true }),
  airAtk: airChop(HM, { name: '陨石', dur: 0.65, t1: 0.24, dmg: 16, two: true, gb: true }),
  special: special(chop(HM, { id: 'special', name: '地裂山崩', dur: 1.45, t0: 0.5, t1: 0.72, dmg: 46, two: true, hand: 1.2, handB: 1.9, knock: 'launch', push: 4, aoe: 5, lunge: 5, cancel: 1.3, legsB: LEGS.horse }), [0, 1.2]),
};
MOVES.hammer.special.rise = [{ t0: 0.25, t1: 0.38, speed: 6 }];

// 拳
const FI = 'fists';
const fGuard = S(FI);
const punch = (side, up = 0) => side === 'r'
  ? M(LEGS.lunge, body(0.15, 0.5, 0, 0.15), ra([-1.55 - up, 0.1, -0.05], -0.05, 0.1), la([-0.95, -0.2, 0.15], -1.85, 0.3))
  : M(LEGS.lungeR, body(0.15, -0.5, 0, -0.15), la([-1.55 - up, -0.1, 0.05], -0.05, 0.1), ra([-0.75, 0.25, -0.15], -2.0, 0.3));
const pWind = side => side === 'r'
  ? M(LEGS.guard, body(0.1, -0.35), ra([-0.4, 0.2, -0.2], -2.2, 0.3), la([-0.95, -0.2, 0.15], -1.85, 0.3))
  : M(LEGS.guard, body(0.1, 0.35), la([-0.4, -0.2, 0.2], -2.2, 0.3), ra([-0.75, 0.25, -0.15], -2.0, 0.3));
const kickPose = (hi) => M(hi ? LEGS.kickRhi : LEGS.kickR, body(hi ? -0.35 : -0.15, 0.2), ra([0.2, 0, -0.6], -1.2, 0.3), la([-0.9, -0.2, 0.3], -1.8, 0.3));
MOVES.fists = {
  light1: multi('light1', '冲拳', FI, 0.34, [{ tw: 0.05, t: 0.11, wind: pWind('l'), pose: punch('l'), dmg: 6 }], { lunge: [{ t0: 0.03, t1: 0.12, speed: 3.5 }], cancel: 0.17, next: { light: 'light2', heavy: 'heavy1' } }),
  light2: multi('light2', '崩拳', FI, 0.36, [{ tw: 0.05, t: 0.11, wind: pWind('r'), pose: punch('r'), dmg: 7 }], { lunge: [{ t0: 0.03, t1: 0.12, speed: 3.5 }], cancel: 0.18, next: { light: 'light3', heavy: 'branchA' } }),
  light3: multi('light3', '弹腿', FI, 0.46, [{ tw: 0.1, t: 0.18, wind: M(LEGS.chamberR, body(-0.1), ra([0.2, 0, -0.5], -1.4, 0.3), la([-0.9, -0.2, 0.3], -1.8, 0.3)), pose: kickPose(false), dmg: 8, push: 1.5 }],
    { lunge: [{ t0: 0.05, t1: 0.2, speed: 3 }], cancel: 0.28, next: { light: 'light4', heavy: 'branchB' } }),
  light4: spin(FI, { id: 'light4', name: '旋风腿', dur: 0.7, t0: 0.1, t1: 0.42, turns: 1, hits: 2, dmg: 7, lastKnock: 'heavy', push: 3.5, lunge: 3, legs: LEGS.kickR, hand: 0, two: true, rise: [{ t0: 0.1, t1: 0.16, speed: 4 }] }),
  heavy1: multi('heavy1', '铁山靠', FI, 0.72, [{
    tw: 0.22, t: 0.32, wind: M(LEGS.horse, body(0.2, -0.9), ra([-0.6, 0.2, -0.3], -1.9, 0.3), la([-0.9, -0.2, 0.3], -1.9, 0.3)),
    pose: M(LEGS.lungeR, body(0.1, 1.2, 0, 0.3), ra([-0.2, 0, -0.5], -1.4, 0.3), la([-0.4, 0, 0.6], -1.0, 0.3)), dmg: 16, knock: 'heavy', push: 4, gb: true,
  }], { lunge: [{ t0: 0.22, t1: 0.34, speed: 7 }], cancel: 0.5 }),
  branchA: multi('branchA', '冲天炮', FI, 0.6, [{
    tw: 0.1, t: 0.2, wind: M(LEGS.crouch, body(0.4, -0.4), ra([0.2, 0.1, -0.2], -2.2, 0.3), la([-0.9, -0.2, 0.3], -1.9, 0.3)),
    pose: M(LEGS.stand, body(-0.2, 0.4), ra([-2.8, 0.2, -0.1], -0.2, 0.2), la([-0.6, -0.2, 0.3], -1.9, 0.3), { dy: 0.05 }), dmg: 11, knock: 'launch', push: 0.8,
  }], { lunge: [{ t0: 0.05, t1: 0.2, speed: 2.5 }], rise: [{ t0: 0.17, t1: 0.24, speed: 6.5 }], cancel: 0.32, next: { light: 'airAtk' } }),
  branchB: multi('branchB', '连环腿', FI, 0.9, [
    { tw: 0.1, t: 0.17, wind: M(LEGS.chamberR, body(-0.1), ra([0.2, 0, -0.5], -1.4, 0.3), la([-0.9, -0.2, 0.3], -1.8, 0.3)), pose: kickPose(false), dmg: 5 },
    { tw: 0.27, t: 0.34, wind: M(LEGS.chamberR, body(-0.1), ra([0.2, 0, -0.5], -1.4, 0.3), la([-0.9, -0.2, 0.3], -1.8, 0.3)), pose: kickPose(true), dmg: 5 },
    { tw: 0.46, t: 0.56, wind: M(LEGS.chamberR, body(-0.2), ra([0.2, 0, -0.5], -1.4, 0.3), la([-0.9, -0.2, 0.3], -1.8, 0.3)), pose: kickPose(true), dmg: 9, knock: 'heavy', push: 3.5 },
  ], { lunge: [{ t0: 0.05, t1: 0.58, speed: 2.5 }], cancel: 0.7 }),
  dashAtk: multi('dashAtk', '飞身踢', FI, 0.6, [{ tw: 0.06, t: 0.18, wind: M(LEGS.tuck, body(-0.1), ra([0.2, 0, -0.5], -1.4, 0.3), la([-0.9, -0.2, 0.3], -1.8, 0.3)), pose: M(kickPose(true), { rootY: 0.1 }), dmg: 12, knock: 'down', push: 3 }],
    { lunge: [{ t0: 0.02, t1: 0.26, speed: 10 }], rise: [{ t0: 0.02, t1: 0.08, speed: 3.5 }], cancel: 0.42 }),
  airAtk: multi('airAtk', '流星坠地', FI, 0.5, [{ tw: 0.06, t: 0.18, wind: M(LEGS.tuck, body(-0.2), ra([-2.6, 0, -0.3], -1.2, 0.3), la([-2.6, 0, 0.3], -1.2, 0.3)),
    pose: M(LEGS.air, body(0.6), ra([-0.7, 0.1, -0.1], -0.05, 0.2), la([-0.7, -0.1, 0.1], -0.05, 0.2)), dmg: 9, knock: 'down', push: 1.5 }], { air: true, rise: [{ t0: 0, t1: 0.05, speed: 2.5 }], cancel: 0.42 }),
  special: special(multi('special', '百裂拳', FI, 1.3, [
    ...[0.1, 0.18, 0.26, 0.34, 0.42, 0.5, 0.58, 0.66].map((t, i) => ({ tw: t - 0.04, t, wind: pWind(i % 2 ? 'l' : 'r'), pose: punch(i % 2 ? 'l' : 'r', (i % 3) * 0.15), dmg: 3, push: 0.25 })),
    { tw: 0.8, t: 0.95, wind: M(LEGS.crouch, body(0.4, -0.4), ra([0.2, 0.1, -0.2], -2.2, 0.3), la([-0.9, -0.2, 0.3], -1.9, 0.3)),
      pose: M(LEGS.stand, body(-0.2, 0.4), ra([-2.8, 0.2, -0.1], -0.2, 0.2), la([-0.6, -0.2, 0.3], -1.9, 0.3), { dy: 0.05 }), dmg: 16, knock: 'launch', push: 2.5, aoe: 3, gb: true },
  ], { lunge: [{ t0: 0.05, t1: 0.7, speed: 3 }], rise: [{ t0: 0.9, t1: 0.98, speed: 5 }], cancel: 1.2 }), [0, 1.05]),
};

// 每个招式的 trail 与默认值
for (const w of WEAPON_IDS) for (const id in MOVES[w]) {
  const m = MOVES[w][id];
  m.id = id;
  if (!m.next) m.next = {};
  if (w === 'fists') m.trail = id === 'special' || id === 'light4' || id === 'branchB';
}
