// 电脑对手：与玩家一样只产生输入意图（移动向量 / 按键 / 按住格挡）。
import * as THREE from 'three';

export const DIFFICULTY = {
  easy:   { name: '易', react: 0.45, block: 0.18, dodge: 0.10, parry: 0.0,  combo: [1, 2], aggro: 0.45, punish: 0.25, special: 0.4, think: 0.5 },
  normal: { name: '中', react: 0.28, block: 0.40, dodge: 0.22, parry: 0.12, combo: [2, 3], aggro: 0.65, punish: 0.55, special: 0.7, think: 0.32 },
  hard:   { name: '难', react: 0.15, block: 0.62, dodge: 0.32, parry: 0.35, combo: [3, 5], aggro: 0.85, punish: 0.85, special: 0.95, think: 0.2 },
};

const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
const _v = new THREE.Vector3();

export class AIController {
  constructor(fighter, difficulty = 'normal', ctx = {}) {
    this.f = fighter;
    this.setDifficulty(difficulty);
    this.ctx = ctx;            // { fighters(), world(), pickups() }
    this.target = null;
    this.retargetT = 0;
    this.thinkT = Math.random() * 0.3;
    this.mode = 'approach';    // approach / strafe / attack / retreat / pickup / wait
    this.modeT = 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.comboLeft = 0;
    this.comboKind = [];
    this.nextPressT = 0;
    this.reactQueue = [];      // 延迟反应 { t, act }
    this.seenThreat = new WeakMap();
    this.blockHold = 0;
    this.pickupGoal = null;
    this.idealRange = 1.6;
    this.stuckT = 0; this.lastPos = new THREE.Vector3();
  }
  setDifficulty(d) { this.diffKey = DIFFICULTY[d] ? d : 'normal'; this.d = DIFFICULTY[this.diffKey]; }

  chooseTarget() {
    const list = this.ctx.fighters ? this.ctx.fighters() : [];
    const f = this.f;
    let best = null, bs = 1e9;
    for (const o of list) {
      if (o === f || !o.alive || o.team === f.team) continue;
      const d = o.pos.distanceTo(f.pos);
      // 近的优先，残血优先，稍微偏好玩家
      let s = d + (o.hp / o.maxHp) * 4 - (o.isPlayer || !o.isBot ? 1.5 : 0);
      if (o === this.target) s -= 2.5; // 粘性
      if (o.spawnProt > 0) s += 6;
      if (s < bs) { bs = s; best = o; }
    }
    this.target = best;
  }

  update(dt) {
    const f = this.f;
    const intent = f.intent;
    intent.move.set(0, 0, 0);
    if (!f.alive) { intent.block = false; return; }
    if (f.state === 'victory') { intent.block = false; return; }
    const world = this.ctx.world ? this.ctx.world() : null;

    this.retargetT -= dt;
    if (this.retargetT <= 0 || !this.target || !this.target.alive) { this.chooseTarget(); this.retargetT = 1.5 + Math.random() * 2; }
    const tg = this.target;

    // 处理延迟反应
    const now = performance.now() / 1000;
    for (let i = this.reactQueue.length - 1; i >= 0; i--) {
      const r = this.reactQueue[i];
      if (now >= r.t) {
        this.reactQueue.splice(i, 1);
        if (r.act === 'block') { this.blockHold = r.hold || 0.5; if (r.parry) f.press('block'); }
        else if (r.act === 'dodge') { f.press('dodge'); r.dir && intent.move.copy(r.dir); this.dodgeDir = r.dir; this.dodgeDirT = 0.15; }
      }
    }
    if (this.dodgeDirT > 0) this.dodgeDirT -= dt;

    if (!tg) {
      intent.block = false;
      this.wander(dt, world);
      return;
    }

    const dx = tg.pos.x - f.pos.x, dz = tg.pos.z - f.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const toT = _v.set(dx / dist, 0, dz / dist);
    const reach = (f.weaponInfo.reach || 1.4);
    this.idealRange = reach + 0.35;

    // ---- 防守反应：看到对手出招前摇 ----
    const threat = tg.attackThreat && tg.attackThreat();
    if (threat && dist < (tg.weaponInfo.reach || 1.4) + 2.5) {
      const last = this.seenThreat.get(tg);
      const fresh = !last || last.m !== tg.move || tg.t < last.t;
      if (last) { last.m = tg.move; last.t = tg.t; }
      if (fresh) {
        if (!last) this.seenThreat.set(tg, { m: tg.move, t: tg.t });
        const tAhead = threat.timeToHit;
        const can = f.state === 'idle' || f.state === 'move' || f.state === 'block' || f.state === 'land' ||
          (f.state === 'attack' && f.move && f.t >= (f.move.cancelAt || 0));
        if (can && this.d.react < tAhead + 0.18) {
          const r = Math.random();
          const heavyish = threat.hit && (threat.hit.guardBreak || threat.hit.knock !== 'light') || tg.move.qiCost;
          if (r < this.d.dodge * (heavyish ? 1.6 : 1)) {
            // 侧闪
            const side = new THREE.Vector3(-toT.z * this.strafeDir, 0, toT.x * this.strafeDir).addScaledVector(toT, -0.4).normalize();
            this.reactQueue.push({ t: now + this.d.react * 0.8, act: 'dodge', dir: side });
          } else if (r < this.d.dodge + this.d.block && !heavyish) {
            // 弹反需要卡时机
            const parry = Math.random() < this.d.parry;
            const delay = parry ? Math.max(this.d.react * 0.5, tAhead - 0.08) : this.d.react;
            this.reactQueue.push({ t: now + delay, act: 'block', parry, hold: 0.45 + Math.random() * 0.4 });
          }
        }
      }
    }
    if (this.blockHold > 0) {
      this.blockHold -= dt;
      intent.block = true;
      // 格挡时慢慢面对目标
      intent.move.copy(toT).multiplyScalar(0.001);
      if (this.blockHold <= 0 && Math.random() < this.d.punish && dist < this.idealRange + 0.8) this.startCombo(true);
      return;
    }
    intent.block = false;

    // ---- 惩罚：对手出招落空/被弹反/倒地起身 ----
    if (this.comboLeft <= 0 && (tg.state === 'parried' || tg.state === 'guardBroken' ||
        (tg.state === 'attack' && tg.move && tg.t > (tg.move.cancelAt || tg.move.dur * 0.7) - 0.05 && tg.hitsDone && tg.hitsDone.size === 0))) {
      if (dist < this.idealRange + 1.6 && Math.random() < this.d.punish * dt * 8) this.startCombo(true);
    }

    // ---- 思考 ----
    this.thinkT -= dt; this.modeT += dt;
    if (this.thinkT <= 0) { this.thinkT = this.d.think * (0.7 + Math.random() * 0.6); this.think(dist, tg, world); }

    // 绝招
    if (f.qi >= 100 && dist < 3.2 && Math.random() < this.d.special * dt * 2 && tg.state !== 'dead') f.press('special');

    // ---- 执行模式 ----
    let mv = intent.move;
    switch (this.mode) {
      case 'approach':
        mv.copy(toT);
        if (dist < this.idealRange) { this.mode = Math.random() < this.d.aggro ? 'attack' : 'strafe'; this.modeT = 0; if (this.mode === 'attack') this.startCombo(); }
        break;
      case 'strafe': {
        const side = new THREE.Vector3(-toT.z * this.strafeDir, 0, toT.x * this.strafeDir);
        const want = this.idealRange + 1.6;
        const radial = (dist - want) * 0.6;
        mv.copy(side).addScaledVector(toT, Math.max(-0.8, Math.min(0.8, radial)));
        if (mv.lengthSq() > 1) mv.normalize();
        mv.multiplyScalar(0.7);
        break;
      }
      case 'attack':
        if (dist > this.idealRange + 0.3 && f.state !== 'attack') mv.copy(toT);
        else mv.copy(toT).multiplyScalar(0.25);
        break;
      case 'retreat':
        mv.copy(toT).multiplyScalar(-1).addScaledVector(new THREE.Vector3(-toT.z, 0, toT.x), this.strafeDir * 0.5).normalize();
        if (dist > 9 || this.modeT > 2.5) { this.mode = 'strafe'; this.modeT = 0; }
        break;
      case 'pickup':
        if (this.pickupGoal) {
          const pdx = this.pickupGoal.pos.x - f.pos.x, pdz = this.pickupGoal.pos.z - f.pos.z;
          const pd = Math.hypot(pdx, pdz);
          if (!this.pickupGoal.active || this.modeT > 5) { this.pickupGoal = null; this.mode = 'approach'; break; }
          if (pd < 1.1) { f.press('pickup'); this.pickupGoal = null; this.mode = 'approach'; this.modeT = 0; }
          else mv.set(pdx / pd, 0, pdz / pd);
        } else this.mode = 'approach';
        break;
      case 'wait':
        mv.copy(toT).multiplyScalar(0.001);
        break;
    }

    // 连招按键：在招式可取消窗口内按
    if (this.comboLeft > 0) {
      this.nextPressT -= dt;
      const inMove = f.state === 'attack' && f.move;
      const ready = !inMove || f.t >= (f.move.cancelAt != null ? f.move.cancelAt : f.move.dur * 0.7) - 0.12;
      if (this.nextPressT <= 0 && ready && dist < this.idealRange + 1.2) {
        const k = this.comboKind.shift() || 'light';
        f.press(k);
        this.comboLeft--;
        this.nextPressT = 0.12 + Math.random() * 0.1;
        if (this.comboLeft <= 0) { this.mode = Math.random() < 0.5 ? 'strafe' : 'approach'; this.modeT = 0; }
      } else if (dist > this.idealRange + 2.5) { this.comboLeft = 0; this.mode = 'approach'; }
    }

    // 闪避方向优先
    if (this.dodgeDirT > 0 && this.dodgeDir) mv.copy(this.dodgeDir);
    // 防坠崖
    if (world && mv.lengthSq() > 0.01) this.avoidEdges(mv, world);

    // 卡住检测：偶尔跳一下
    this.stuckT += dt;
    if (this.stuckT > 0.8) {
      const moved = this.lastPos.distanceTo(f.pos);
      if (moved < 0.25 && mv.lengthSq() > 0.25 && (f.state === 'move' || f.state === 'idle')) {
        if (Math.random() < 0.5) f.press('jump'); else this.strafeDir *= -1;
      }
      this.lastPos.copy(f.pos); this.stuckT = 0;
    }
  }

  startCombo(punish = false) {
    const [a, b] = this.d.combo;
    let n = a + Math.floor(Math.random() * (b - a + 1));
    if (punish) n = Math.max(n, b);
    const kinds = [];
    // 模式：纯轻击、轻击接重击分支、单重击
    const r = Math.random();
    if (r < 0.15) kinds.push('heavy');
    else {
      for (let i = 0; i < n; i++) kinds.push('light');
      if (Math.random() < 0.55 && n >= 2) kinds[Math.min(n - 1, 1 + Math.floor(Math.random() * Math.max(1, n - 1)))] = 'heavy';
      // 重击后结束
      const hi = kinds.indexOf('heavy');
      if (hi >= 0) kinds.length = hi + 1;
    }
    this.comboKind = kinds;
    this.comboLeft = kinds.length;
    this.nextPressT = punish ? 0 : Math.random() * 0.1;
    this.mode = 'attack'; this.modeT = 0;
  }

  think(dist, tg, world) {
    const f = this.f;
    if (this.mode === 'attack' && this.comboLeft > 0) return;
    // 低血撤退
    if (f.hp < 25 && tg.hp > f.hp + 20 && Math.random() < 0.25) { this.mode = 'retreat'; this.modeT = 0; return; }
    // 捡东西：掉血了优先找回血包，满血才去换兵器
    const pickups = this.ctx.pickups ? this.ctx.pickups() : null;
    const hurt = f.hp < f.maxHp * 0.7;
    if (pickups && (hurt || Math.random() < 0.12) && dist > 3) {
      let best = null, bs = -1e9;
      for (const it of pickups.items) {
        if (!it.active) continue;
        const health = it.kind === 'health';
        if (health) {
          if (it.toxic && f.hp < 45) continue;            // 残血别把自己毒死
          if (!it.toxic && f.hp > f.maxHp - 8) continue;  // 快满了不值得跑一趟
        } else if (f.slots && f.slots.includes(it.weapon)) continue;   // 双槽里已经有了就不用跑一趟
        else if (!f.slots && it.weapon === f.weapon) continue;
        const d = Math.hypot(it.pos.x - f.pos.x, it.pos.z - f.pos.z);
        if (d > 18) continue;
        if (world && Math.abs((world.groundAt ? world.groundAt(it.pos.x, it.pos.z, f.pos.y + 1) : 0) - f.pos.y) > 1.6) continue;
        // 近的优先；回血包额外加权，血越少权重越高
        const s = -d + (health ? 6 + (1 - f.hp / f.maxHp) * 10 : 0);
        if (s > bs) { bs = s; best = it; }
      }
      if (best) { this.pickupGoal = best; this.mode = 'pickup'; this.modeT = 0; return; }
    }
    if (this.mode === 'pickup') return;
    if (dist > this.idealRange + 4) { this.mode = 'approach'; this.modeT = 0; return; }
    // 多个 AI 围攻时，其中一些保持游走，避免挤成一团
    const crowd = this.ctx.fighters ? this.ctx.fighters().filter(o => o !== f && o.alive && o.isBot && o.pos.distanceTo(tg.pos) < 2.6).length : 0;
    const aggro = this.d.aggro * (crowd >= 2 ? 0.45 : 1);
    const r = Math.random();
    if (dist <= this.idealRange + 1.5) {
      if (r < aggro) { this.mode = 'approach'; if (dist <= this.idealRange + 0.2) this.startCombo(); }
      else if (r < aggro + 0.15 && dist < 3) { f.press('dodge'); this.strafeDir *= -1; this.mode = 'strafe'; }
      else { this.mode = 'strafe'; if (Math.random() < 0.3) this.strafeDir *= -1; }
    } else {
      this.mode = r < aggro ? 'approach' : 'strafe';
      // 远距离冲刺攻击
      if (r < aggro * 0.25 && dist < this.idealRange + 3.2 && dist > this.idealRange + 1) { f.intent.move.copy(_v); f.press('dodge'); this.comboKind = ['light']; this.comboLeft = 1; this.nextPressT = 0.3; }
    }
    this.modeT = 0;
  }

  wander(dt, world) {
    const f = this.f;
    this.modeT += dt;
    if (!this.wanderDir || this.modeT > 3) { const a = Math.random() * Math.PI * 2; this.wanderDir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)); this.modeT = 0; }
    f.intent.move.copy(this.wanderDir).multiplyScalar(0.4);
    if (world) this.avoidEdges(f.intent.move, world);
  }

  avoidEdges(mv, world) {
    const f = this.f;
    const look = 1.4;
    const ok = (x, z) => {
      const b = world.bounds;
      if (b && (x < b.minX + 0.6 || x > b.maxX - 0.6 || z < b.minZ + 0.6 || z > b.maxZ - 0.6)) return false;
      if (world.killY == null || world.killY < -500) return true;
      const g = world.groundAt ? world.groundAt(x, z, f.pos.y) : 0;
      return g > f.pos.y - 2.5 && g > world.killY + 1;
    };
    const l = Math.hypot(mv.x, mv.z);
    if (ok(f.pos.x + mv.x / l * look, f.pos.z + mv.z / l * look)) return;
    // 试着旋转方向
    for (const a of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
      const c = Math.cos(a), s = Math.sin(a);
      const nx = mv.x * c - mv.z * s, nz = mv.x * s + mv.z * c;
      if (ok(f.pos.x + nx / l * look, f.pos.z + nz / l * look)) { mv.x = nx; mv.z = nz; return; }
    }
    mv.set(0, 0, 0);
  }
}
