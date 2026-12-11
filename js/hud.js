// HUD：血条 / 气槽 / 敌人头顶血条 / 连击 / 招式名 / 击杀信息 / 计分板 / 中央提示 / 计时。
import * as THREE from 'three';
import { WEAPONS } from './moves.js';
const wName = id => (WEAPONS[id] && WEAPONS[id].name) || id || '';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _p = new THREE.Vector3();

export function createHUD(root) {
  root.innerHTML = `
    <div class="hud-player">
      <div class="hud-name"><span id="hudName"></span><span class="hud-slots" id="hudSlots"></span></div>
      <div class="bar hp"><i class="trail"></i><i class="fill"></i><span class="num"></span></div>
      <div class="bar qi"><i class="fill"></i></div>
      <div class="qi-ready">绝招就绪 <b>[Q]</b></div>
    </div>
    <div class="hud-top"><div class="hud-timer"></div><div class="hud-score"></div></div>
    <div class="hud-feed"></div>
    <div class="hud-combo"><b>0</b><span>连击</span></div>
    <div class="hud-move"></div>
    <div class="hud-center"></div>
    <div class="hud-hint"></div>
    <div class="hud-pickup"></div>
    <div class="hud-bars"></div>
    <div class="hud-board"></div>
    <div class="hud-hitdir"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="hud-vignette"></div>
  `;
  const $ = s => root.querySelector(s);
  const el = {
    name: $('#hudName'), slots: $('#hudSlots'),
    hpFill: $('.bar.hp .fill'), hpTrail: $('.bar.hp .trail'), hpNum: $('.bar.hp .num'),
    qiFill: $('.bar.qi .fill'), qiBar: $('.bar.qi'), qiReady: $('.qi-ready'),
    timer: $('.hud-timer'), score: $('.hud-score'), feed: $('.hud-feed'),
    combo: $('.hud-combo'), comboNum: $('.hud-combo b'), move: $('.hud-move'), center: $('.hud-center'),
    hint: $('.hud-hint'), pickup: $('.hud-pickup'), bars: $('.hud-bars'), board: $('.hud-board'), vig: $('.hud-vignette'),
    hitdir: $('.hud-hitdir'), hitdirSecs: Array.from(root.querySelectorAll('.hud-hitdir i')),
  };
  // 受击方向指示器：8 个方向各一段弧。
  // 画法：每段是一个"朝上的弧"（横向细长、上方圆角），以角色所在（屏幕中心）为旋转原点，
  // 整体绕原点转 45°×k 就到了对应方向。这样弧永远朝屏幕外侧鼓、内侧凹，
  // 不用管浏览器对 border/conic 的旋转方向，也不用第二次推导。
  const HITDIR_TX = 0.0;                 // 弧相对原点的横向偏移（0 = 正上/下/左/右）
  const HITDIR_RY = -27;                 // 弧离屏幕中心的距离（vh，负数 = 向上）
  const HITDIR_W = 17;                   // 弧宽（vw）
  const HITDIR_H = 2.0;                  // 弧线粗细（vh）
  {
    const dirBox = el.hitdir;
    dirBox.style.cssText = 'position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6';
    el.hitdirSecs.forEach(d => {
      d.style.cssText = [
        'position:absolute',
        `left:${HITDIR_TX - HITDIR_W / 2}vw`,
        `top:${HITDIR_RY}vh`,
        `width:${HITDIR_W}vw`,
        `height:${HITDIR_H}vh`,
        'border-radius:50%',
        'background:radial-gradient(ellipse at 50% 130%, rgba(255,120,96,.98) 0%, rgba(255,60,40,.9) 42%, rgba(220,30,20,.15) 78%, rgba(200,20,20,0) 100%)',
        'filter:drop-shadow(0 0 .9vh rgba(255,50,35,.75))',
        // 绕屏幕中心旋转。元素顶边在 HITDIR_RY，弧中心再往下 H/2，
        // 从弧中心到屏幕中心的距离就是 |HITDIR_RY| + H/2。
        `transform-origin:50% ${-HITDIR_RY + HITDIR_H / 2}vh`,
        'opacity:0', 'will-change:opacity,transform', 'pointer-events:none',
      ].join(';');
    });
  }
  const HITDIR_LIFE = 0.4;              // 淡出时长
  const hitdirT = new Array(8).fill(0);
  const hitdirStr = new Array(8).fill(0);
  const hitdirOn = () => root.style.display !== 'none' && !root.classList.contains('hud-off');
  let trailHp = 1, lastHp = 1, trailDelay = 0;
  let comboShown = 0, comboHideT = 0;
  let moveT = 0, centerT = 0, hintT = 0;
  const barPool = new Map();
  let lastQiFull = false;

  function enemyBar(f) {
    let b = barPool.get(f);
    if (!b) {
      const d = document.createElement('div');
      d.className = 'ebar';
      d.innerHTML = '<div class="en"></div><div class="eb"><i class="t"></i><i class="f"></i></div>';
      el.bars.appendChild(d);
      b = { d, name: d.querySelector('.en'), fill: d.querySelector('.f'), trail: d.querySelector('.t'), trailHp: 1, delay: 0, lastHp: 1, nameStr: '' };
      barPool.set(f, b);
    }
    return b;
  }

  // 双武器槽（B2）：两格小标签，当前槽高亮，空槽显示 "—"。
  // 只改文本和 class，不重建 DOM——每帧都跑，重建会掉帧。
  let slotKey = '';
  function updateSlots(p) {
    const slots = p.slots || [p.weapon, null];
    const key = slots.map(s => s || '').join('|') + '#' + p.slot;
    if (key === slotKey) return;
    slotKey = key;
    if (!el.slots) return;
    if (!el.slots.children.length) {
      for (let i = 0; i < 2; i++) {
        const d = document.createElement('i');
        d.className = 'hud-slot';
        el.slots.appendChild(d);
      }
    }
    for (let i = 0; i < 2; i++) {
      const d = el.slots.children[i];
      const id = slots[i];
      const info = id ? wName(id) : '';
      d.textContent = id ? info : '—';
      d.classList.toggle('on', i === p.slot && !!id);
      d.classList.toggle('empty', !id);
    }
    el.slots.classList.toggle('single', !slots[1]);
  }

  const hud = {
    root,
    show(v) { root.style.display = v ? '' : 'none'; },    reset() {
      el.feed.innerHTML = ''; el.center.className = 'hud-center'; el.center.innerHTML = '';
      el.combo.classList.remove('on'); comboShown = 0;
      trailHp = lastHp = 1;
      for (const [, b] of barPool) b.d.remove();
      barPool.clear();
      el.board.classList.remove('on');
      for (let i = 0; i < 8; i++) { hitdirT[i] = 0; if (el.hitdirSecs[i]) el.hitdirSecs[i].style.opacity = '0'; }
    },
    update(dt, { player, fighters, camera, timerText, scoreText, showBoard, boardRows, nearPickup, renderer }) {
      // 玩家
      if (player) {
        const hp = Math.max(0, player.hp / player.maxHp);
        if (hp < lastHp) trailDelay = 0.5;
        if (hp > trailHp) trailHp = hp;
        lastHp = hp;
        if (trailDelay > 0) trailDelay -= dt; else trailHp += (hp - trailHp) * Math.min(1, dt * 3);
        el.hpFill.style.transform = `scaleX(${hp})`;
        el.hpTrail.style.transform = `scaleX(${trailHp})`;
        el.hpNum.textContent = Math.ceil(player.hp) + ' / ' + player.maxHp;
        el.hpFill.classList.toggle('low', hp < 0.3);
        el.vig.style.opacity = hp < 0.3 && player.alive ? (0.35 + Math.sin(performance.now() / 180) * 0.15) : 0;
        const qi = Math.min(1, player.qi / 100);
        el.qiFill.style.transform = `scaleX(${qi})`;
        const full = qi >= 1;
        if (full !== lastQiFull) { el.qiBar.classList.toggle('full', full); el.qiReady.classList.toggle('on', full); lastQiFull = full; }
        if (el.name.textContent !== player.name) el.name.textContent = player.name;
        updateSlots(player);
        // 连击
        if (player.combo >= 2) {
          if (player.combo !== comboShown) {
            comboShown = player.combo;
            el.comboNum.textContent = comboShown;
            el.combo.classList.add('on');
            el.combo.classList.remove('pop'); void el.combo.offsetWidth; el.combo.classList.add('pop');
            el.combo.classList.toggle('hot', comboShown >= 10);
          }
          comboHideT = 0.2;
        } else if (comboShown) {
          comboHideT -= dt;
          if (comboHideT <= 0) { el.combo.classList.remove('on'); comboShown = 0; }
        }
      }
      // 计时与比分
      if (timerText !== undefined && el.timer.textContent !== timerText) el.timer.textContent = timerText || '';
      if (scoreText !== undefined && el.score.textContent !== scoreText) el.score.textContent = scoreText || '';
      // 拾取提示
      const pk = nearPickup ? `按 <b>E</b> 拾取 ${esc(nearPickup)}` : '';
      if (el.pickup.innerHTML !== pk) { el.pickup.innerHTML = pk; el.pickup.classList.toggle('on', !!pk); }
      // 受击方向指示器淡出：统一在主循环里递减，不用 rAF，避免和暂停/慢镜脱节
      for (let i = 0; i < 8; i++) {
        if (hitdirT[i] <= 0) continue;
        hitdirT[i] -= dt;
        const d = el.hitdirSecs[i];
        if (!d) continue;
        if (hitdirT[i] <= 0) { hitdirT[i] = 0; d.style.opacity = '0'; continue; }
        const k = hitdirT[i] / HITDIR_LIFE;
        d.style.opacity = String((hitdirOn() ? hitdirStr[i] : 0) * Math.min(1, k * 1.6));
      }
      // 定时淡出
      if (moveT > 0) { moveT -= dt; if (moveT <= 0) el.move.classList.remove('on'); }
      if (centerT > 0) { centerT -= dt; if (centerT <= 0) el.center.classList.remove('on'); }
      if (hintT > 0) { hintT -= dt; if (hintT <= 0) el.hint.classList.remove('on'); }
      // 敌人血条
      const W = root.clientWidth || window.innerWidth, H = root.clientHeight || window.innerHeight;
      const seen = new Set();
      if (camera && fighters) {
        for (const f of fighters) {
          if (f === player) continue;
          const b = enemyBar(f);
          seen.add(f);
          _p.set(f.pos.x, f.pos.y + 2.12, f.pos.z);
          const dist = camera.position.distanceTo(_p);
          let vis = f.alive && dist < 25;
          if (vis) { _p.project(camera); vis = _p.z < 1 && _p.z > -1 && Math.abs(_p.x) < 1.1 && Math.abs(_p.y) < 1.1; }
          if (!vis) { if (b.d.style.display !== 'none') b.d.style.display = 'none'; continue; }
          b.d.style.display = '';
          const x = (_p.x * 0.5 + 0.5) * W, y = (-_p.y * 0.5 + 0.5) * H;
          const sc = Math.max(0.6, Math.min(1.15, 9 / dist));
          b.d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%) scale(${sc.toFixed(2)})`;
          b.d.style.opacity = dist > 18 ? (1 - (dist - 18) / 7).toFixed(2) : '1';
          const hp = Math.max(0, f.hp / f.maxHp);
          if (hp < b.lastHp) b.delay = 0.45;
          if (hp > b.trailHp) b.trailHp = hp;
          b.lastHp = hp;
          if (b.delay > 0) b.delay -= dt; else b.trailHp += (hp - b.trailHp) * Math.min(1, dt * 3);
          b.fill.style.transform = `scaleX(${hp})`;
          b.trail.style.transform = `scaleX(${b.trailHp})`;
          const nm = f.name + (f.qi >= 100 ? ' ✦' : '');
          if (b.nameStr !== nm) { b.name.textContent = nm; b.nameStr = nm; }
          b.d.classList.toggle('ally', !!(player && f.team === player.team));
        }
      }
      for (const [f, b] of barPool) if (!seen.has(f)) { b.d.remove(); barPool.delete(f); }
      // 计分板
      el.board.classList.toggle('on', !!showBoard);
      if (showBoard && boardRows) {
        const html = '<div class="bt">战 绩</div><table><tr><th>侠客</th><th>武器</th><th>击败</th><th>阵亡</th><th>伤害</th><th>最高连击</th></tr>' +
          boardRows.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${esc(r.name)}</td><td>${esc(r.weapon)}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${Math.round(r.dmg)}</td><td>${r.combo}</td></tr>`).join('') + '</table>';
        if (el.board._h !== html) { el.board.innerHTML = html; el.board._h = html; }
      }
    },
    moveName(name) {
      if (!name) return;
      el.move.textContent = name;
      el.move.classList.remove('on'); void el.move.offsetWidth; el.move.classList.add('on');
      moveT = 1.1;
    },
    center(text, sub = '', dur = 2, cls = '') {
      el.center.className = 'hud-center ' + cls;
      el.center.innerHTML = `<div class="ct">${esc(text)}</div>${sub ? `<div class="cs">${esc(sub)}</div>` : ''}`;
      void el.center.offsetWidth;
      el.center.classList.add('on');
      centerT = dur;
    },
    hint(text, dur = 2.5) {
      el.hint.textContent = text;
      el.hint.classList.add('on');
      hintT = dur;
    },
    kill(killer, victim, weaponName, opts = {}) {
      const d = document.createElement('div');
      d.className = 'kf' + (opts.me ? ' me' : '') + (opts.meDied ? ' died' : '');
      if (killer) d.innerHTML = `<span class="k">${esc(killer)}</span> 以 <span class="w">${esc(weaponName || '')}</span> 击败 <span class="v">${esc(victim)}</span>`;
      else d.innerHTML = `<span class="v">${esc(victim)}</span> ${esc(opts.cause === 'fall' ? '失足坠落' : '倒下了')}`;
      el.feed.prepend(d);
      while (el.feed.children.length > 5) el.feed.lastChild.remove();
      setTimeout(() => d.classList.add('out'), 5000);
      setTimeout(() => d.remove(), 5600);
    },
    flashDamage() {
      root.classList.remove('dmg'); void root.offsetWidth; root.classList.add('dmg');
    },
    // dirX/dirZ 是"攻击打在身上的方向"（世界坐标，和 receiveHit 的 info.dir 一致）。
    // camYaw 是镜头 yaw。屏幕上：镜头正前方 = 屏幕上方。
    hitFrom(dirX, dirZ, strong, camYaw) {
      if (!dirX && !dirZ) return;
      // dir 是攻击者→受害者（receiveHit 的 info.dir），所以攻击者在受害者的 -dir 侧；
      // 但屏幕方位取的是"从受害者看向攻击者"的方向，正好又是 +dir 与世界方位的换算。
      // 镜头前向 = (-sin yaw, -cos yaw)，其世界方位角恰好就是 yaw（抵消了负号），
      // 所以 rel = atan2(dir) - camYaw 就是相对镜头的屏幕角，0 = 正前方 = 屏幕上方。
      const ax = Math.atan2(dirX, dirZ);          // 世界方位
      // CSS rotate 是顺时针为正，而 atan2(x,z) 的方位角也是从 +Z 顺时针算的；
      // 但屏幕坐标 y 向下，两者方向相反，取负号才是屏幕上的顺时针。
      let rel = -(ax - camYaw);                   // 转成"相对镜头前向"的屏幕角
      rel = ((rel % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const sec = Math.round(rel / (Math.PI / 4)) % 8;
      hitdirT[sec] = 0.4;
      hitdirStr[sec] = strong ? 1 : 0.6;
      const d = el.hitdirSecs[sec];
      if (!d || !hitdirOn()) return;
      d.style.opacity = String(strong ? 0.95 : 0.6);
      // 环本身已经以屏幕中心为圆心，转一下就对应到那一侧的屏幕边缘
      d.style.transform = `rotate(${sec * 45}deg)`;
    },
  };
  return hud;
}
