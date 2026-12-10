// 闯关首领与剧情（插件）
// - 第 3 / 6 / 9 / 12 波为首领战：具名首领、红金气焰、气增长更快、气满且玩家在 4 米内必放绝招，
//   半血进入「狂怒」（增伤提速、召唤两名门人）。第 12 波为终局首领：两段形态，半血时弃枪换剑。
// - 首领在场时屏幕上方显示首领血条（墨底金边，50% 处有分段标记），倒下后盖「诛」字印并显示遗言。
// - 普通波次的开场字换成与地图相关的短句。
// 首领 Fighter 上会挂 isBoss = true、bossWave = 波次，供其他插件（例如击杀慢镜）识别；门人 id 以 'bm' 开头。
import * as THREE from 'three';

const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五'];
const cn = n => CN[n] || String(n);

// 普通波次开场（每张地图两句，对应该地图的第 1、2 波）
const BEATS = {
  temple: ['山门之外，来者不善', '钟声未歇，又有人来'],
  bamboo: ['竹影深处，杀机暗伏', '溪声掩步，四面皆敌'],
  snow: ['风雪封山，退路已断', '崖边寒气，刀光更冷'],
  town: ['灯火阑珊，暗巷藏刀', '石桥之上，再无退路'],
};
const BEATS_ANY = ['来者不善', '杀气未散', '前路未明', '再闯一程'];

// 首领（按地图选）。minion：门人外观与兵器
const BOSSES = {
  temple: {
    title: '古刹护法', epithet: '铁罗汉', name: '宗镇岳', weapon: 'hammer', robe: 2, hair: 'bald',
    minion: { robe: 6, hair: 'bald', weapons: ['fists', 'spear'] },
    enter: '收人钱财，替人守门。施主请回。', rage: '佛门也有雷霆！', fall: '雇我的人……在竹海等你。',
  },
  bamboo: {
    title: '竹海刺客', epithet: '无声', name: '柳听蝉', weapon: 'daggers', robe: 1, hair: 'hat',
    minion: { robe: 4, hair: 'hat', weapons: ['daggers', 'sword'] },
    enter: '听见竹叶响时，你已经慢了。', rage: '……你竟逼我出声。', fall: '楼主的信……在雪峰上。',
  },
  snow: {
    title: '雪峰刀客', epithet: '断霜', name: '霍寒川', weapon: 'blade', robe: 3, hair: 'long',
    minion: { robe: 7, hair: 'long', weapons: ['blade', 'spear'] },
    enter: '雪落无声，刀落无痕。', rage: '好！再接我十刀！', fall: '江南镇，千灯楼……去吧。',
  },
};
const ORDER = ['temple', 'bamboo', 'snow'];
const FINAL = {
  title: '千灯楼主', epithet: '千灯', name: '晏孤灯', weapon: 'spear', weapon2: 'sword', robe: 5, hair: 'bun',
  minion: { robe: 1, hair: 'bun', weapons: ['sword', 'blade', 'spear'] },
  enter: '一路杀到楼下，只为见我一面？', rage: '枪是给外人看的。剑，才是我的。', fall: '千灯……尽灭了。',
};

const AURA = 0xff5a3a, AURA_RAGE = 0xff2a14;
const BANNER_T = 3.4; // 首领倒下后血条停留秒数

const CSS = `
.xrb{position:absolute;top:56px;left:50%;width:min(620px,76vw);transform:translate(-50%,-10px);opacity:0;transition:opacity .45s ease,transform .45s ease;text-align:center;pointer-events:none;z-index:2}
.xrb.on{opacity:1;transform:translate(-50%,0)}
.xrb-head{display:flex;align-items:baseline;justify-content:center;gap:6px;margin-bottom:6px;text-shadow:0 2px 4px #000,0 0 14px rgba(0,0,0,.85)}
.xrb-ep{font-family:var(--brush);font-size:16px;color:var(--gold,#d8b25a);letter-spacing:.12em}
.xrb-name{font-family:var(--brush);font-size:28px;line-height:1;color:#f6ecd6;letter-spacing:.28em;transition:color .4s}
.xrb-rage{align-self:center;font-family:var(--brush);font-size:14px;line-height:1;color:#fff0e0;background:#a3261f;border:1px solid #e0523f;padding:3px 6px 2px;border-radius:2px;letter-spacing:.2em;opacity:0;transform:scale(1.8) rotate(-6deg);transition:opacity .25s,transform .35s cubic-bezier(.2,1.6,.4,1);box-shadow:0 0 12px rgba(255,80,40,.6)}
.xrb.rage .xrb-rage{opacity:1;transform:rotate(-6deg)}
.xrb-bar{position:relative;height:12px;background:linear-gradient(180deg,rgba(8,6,5,.88),rgba(34,27,20,.88));border:1px solid rgba(216,178,90,.8);box-shadow:0 0 0 1px rgba(0,0,0,.75),0 4px 14px rgba(0,0,0,.6)}
.xrb-bar::before,.xrb-bar::after{content:'';position:absolute;top:50%;width:10px;height:10px;margin-top:-6px;background:#d8b25a;border:1px solid #2a241d;transform:rotate(45deg)}
.xrb-bar::before{left:-8px}.xrb-bar::after{right:-8px}
.xrb-bar i{position:absolute;left:0;top:0;bottom:0;width:100%;transform-origin:left center}
.xrb-trail{background:linear-gradient(180deg,#f3d98e,#a8823f)}
.xrb-fill{background:linear-gradient(180deg,#e85a44 0%,#a3261f 55%,#5e1410 100%)}
.xrb.rage .xrb-fill{background:linear-gradient(180deg,#ff7a42 0%,#c81e10 55%,#5e0a06 100%);animation:xrbPulse .7s ease-in-out infinite alternate}
.xrb.final .xrb-bar{border-color:#f3d98e;box-shadow:0 0 0 1px rgba(0,0,0,.75),0 0 16px rgba(243,217,142,.35),0 4px 14px rgba(0,0,0,.6)}
.xrb-mark{position:absolute;left:50%;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:#f3d98e;box-shadow:0 0 6px rgba(255,210,120,.9);transition:opacity .4s}
.xrb.rage .xrb-mark,.xrb.dead .xrb-mark{opacity:.25}
.xrb-num{position:absolute;right:8px;top:0;bottom:0;display:flex;align-items:center;font:600 10px/1 Menlo,Consolas,monospace;color:#f6ecd6;text-shadow:0 1px 2px #000;letter-spacing:.05em}
.xrb-sub{margin-top:6px;font-size:13px;color:var(--paper2,#d9ccb0);letter-spacing:.3em;text-shadow:0 1px 3px #000,0 0 8px rgba(0,0,0,.8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.xrb-seal{position:absolute;right:-14px;top:-16px;width:44px;height:44px;box-sizing:border-box;border:3px solid #c0392b;border-radius:5px;color:#c0392b;font-family:var(--brush);font-size:30px;line-height:38px;text-align:center;background:rgba(239,230,210,.12);opacity:0;transform:rotate(14deg) scale(2.4);transition:opacity .2s,transform .4s cubic-bezier(.2,1.6,.4,1)}
.xrb.dead .xrb-seal{opacity:.95;transform:rotate(14deg) scale(1)}
.xrb.dead .xrb-name{color:#8f8677}
@keyframes xrbPulse{from{filter:brightness(1)}to{filter:brightness(1.4)}}
@media (max-width:720px){.xrb{top:48px}.xrb-name{font-size:20px}.xrb-ep{font-size:13px}.xrb-bar{height:9px}.xrb-num{display:none}.xrb-sub{font-size:11px;letter-spacing:.15em}}
`;

export default function (api) {
  const bosses = new Map(); // Fighter -> 状态
  let dom = null, domFailed = false, shown = null, auraT = 0;

  const safe = fn => { try { return fn(); } catch (e) { console.warn('[bosses]', e); return undefined; } };
  const V = (p, dy = 0) => new THREE.Vector3(p.x, p.y + dy, p.z);
  const wname = w => (api.WEAPONS && api.WEAPONS[w] && api.WEAPONS[w].name) || w;
  const isBossWave = w => w >= 3 && w % 3 === 0;
  function defFor(wave, cfg) {
    if (wave >= 12) return FINAL;
    return BOSSES[cfg && cfg.map] || BOSSES[ORDER[(Math.floor(wave / 3) - 1) % ORDER.length]];
  }

  // weaponInfo 是 Fighter 原型上的只读 getter，直接赋值会在严格模式下报错；
  // 这里在实例上定义同名 getter，按当前兵器缓存加成后的数值（换兵器后自动跟随）。
  function buffWeapon(f, dmgMul, spdMul) {
    const W = api.WEAPONS || {};
    let key = null, val = null;
    Object.defineProperty(f, 'weaponInfo', {
      configurable: true,
      get() {
        if (key !== this.weapon || !val) {
          const b = W[this.weapon] || { id: this.weapon, name: this.weapon, speed: 1, reach: 1.4, dmgMul: 1, color: 0xffffff };
          val = Object.assign({}, b, { dmgMul: (b.dmgMul || 1) * dmgMul, speed: (b.speed || 1) * spdMul });
          key = this.weapon;
        }
        return val;
      },
    });
  }

  function spawnMinion(st, diff, hpBase) {
    const G = api.G;
    const used = new Set(G.fighters.map(f => f.name));
    const m = st.def.minion || {};
    const k = st.mN++;
    const opts = { id: 'bm' + st.wave + '-' + k, name: api.botName(used), team: 'foe' };
    if (m.weapons && m.weapons.length) opts.weapon = m.weapons[k % m.weapons.length];
    if (m.robe != null) opts.robe = m.robe;
    if (m.hair) opts.hair = m.hair;
    const b = api.addBot(opts, diff);
    b.maxHp = b.hp = Math.round(hpBase * ((st.cfg && st.cfg.hpMul) || 1));
    api.placeAt(b, api.spawnFar(b));
    b.spawnProt = 1.0;
    safe(() => api.fx.burst(V(b.pos, 1), 0x8a6a4a));
    return b;
  }

  function spawnBoss(wave, cfg) {
    const def = defFor(wave, cfg);
    const boss = api.addBot({ id: 'boss' + wave, name: def.name, weapon: def.weapon, team: 'foe', robe: def.robe, hair: def.hair }, 'hard');
    const st = {
      f: boss, def, wave, cfg, final: def === FINAL, name: def.name, rage: false, dead: false, deadT: 0, mN: 0,
      anchor: null, trail: 1, lastFrac: 1, trailDelay: 0, pendingWeapon: null,
    };
    bosses.set(boss, st);
    boss.isBoss = true; boss.bossWave = wave;
    boss.maxHp = boss.hp = 260 + wave * 25;
    api.placeAt(boss, api.spawnFar(boss));
    boss.spawnProt = 1.0;
    safe(() => boss.root.scale.setScalar(1.15));
    // 气焰挂在独立的子节点上，避免和角色自带的「气满」光晕（挂在 root 上）互相开关
    safe(() => {
      const a = new THREE.Object3D();
      a.name = 'bossAura';
      boss.root.add(a);
      st.anchor = a;
      api.fx.aura(a, AURA, true);
    });
    const n = wave >= 9 ? 2 : wave >= 6 ? 1 : 0;
    for (let i = 0; i < n; i++) safe(() => spawnMinion(st, wave >= 12 ? 'hard' : 'normal', 90));
    safe(() => {
      const p = boss.pos;
      api.fx.burst(V(p, 1), AURA);
      api.fx.ring(V(p, 0.1), 3.6, 0xffb060);
      api.rig.shake(0.18, 0.35);
      api.audio.play('guardBreak', { vol: 0.7, pitch: 0.6 });
    });
    safe(() => api.hud.hint(def.name + '：「' + def.enter + '」', 3.2));
    return st;
  }

  function enterRage(st) {
    const f = st.f;
    st.rage = true;
    safe(() => api.hud.center('狂 怒', st.name + (st.final ? ' 弃枪换剑' : ' 气势暴涨'), 1.6, 'red'));
    safe(() => buffWeapon(f, 1.3, 1.15));
    safe(() => {
      // 复制一份难度参数再改，不动共享的 DIFFICULTY
      const ai = api.G.ais && api.G.ais.get(f);
      if (ai && ai.d) ai.d = Object.assign({}, ai.d, { aggro: 1, think: Math.max(0.1, (ai.d.think || 0.2) * 0.75), special: 1 });
    });
    if (st.anchor) safe(() => api.fx.aura(st.anchor, AURA_RAGE, true));
    if (st.final) {
      st.pendingWeapon = st.def.weapon2;
      f.spawnProt = Math.max(f.spawnProt || 0, 1.2);
      f.qi = 100;
    } else {
      f.qi = Math.max(f.qi, 50);
    }
    for (let i = 0; i < 2; i++) safe(() => spawnMinion(st, 'normal', 80));
    safe(() => {
      const p = f.pos;
      api.fx.ring(V(p, 0.1), 4.8, AURA_RAGE);
      api.fx.burst(V(p, 1), AURA_RAGE);
      api.rig.shake(0.3, 0.45);
      api.audio.play('special', { vol: 0.8, pitch: 0.7 });
    });
    safe(() => api.hud.hint(st.name + '：「' + st.def.rage + '」', 2.6));
  }

  function onBossDeath(st) {
    if (st.dead) return;
    st.dead = true; st.deadT = 0;
    if (st.anchor) safe(() => api.fx.aura(st.anchor, AURA, false));
    if (api.G.mode !== 'story') return;
    safe(() => api.hud.center('击败 ' + st.name, '', 2.2, 'gold'));
    api.G.score += Math.round(1000 * (st.wave / 3));
    safe(() => {
      const p = st.f.pos;
      api.fx.ring(V(p, 0.1), 4, 0xffd27a);
      api.fx.burst(V(p, 1), 0xffd27a);
    });
  }

  function drop(st) {
    if (st.anchor) safe(() => {
      api.fx.aura(st.anchor, AURA, false);
      if (st.anchor.parent) st.anchor.parent.remove(st.anchor); // 无父节点后 fx 会回收光晕
    });
    st.anchor = null;
    bosses.delete(st.f);
    if (shown === st) shown = null;
  }
  function resetAll() {
    for (const st of [...bosses.values()]) drop(st);
    hideBar();
  }

  // ---------------- 首领血条 ----------------
  function ensureDom() {
    if (dom || domFailed) return dom;
    try {
      if (!document.getElementById('xrb-style')) {
        const s = document.createElement('style');
        s.id = 'xrb-style';
        s.textContent = CSS;
        document.head.appendChild(s);
      }
      const root = (api.hud && api.hud.root) || document.getElementById('hud') || document.body;
      const d = document.createElement('div');
      d.className = 'xrb';
      d.innerHTML = '<div class="xrb-head"><span class="xrb-ep"></span><span class="xrb-name"></span><span class="xrb-rage">狂怒</span></div>'
        + '<div class="xrb-bar"><i class="xrb-trail"></i><i class="xrb-fill"></i><b class="xrb-mark"></b><span class="xrb-num"></span></div>'
        + '<div class="xrb-sub"></div><div class="xrb-seal">诛</div>';
      root.appendChild(d);
      const q = s => d.querySelector(s);
      dom = { d, ep: q('.xrb-ep'), name: q('.xrb-name'), fill: q('.xrb-fill'), trail: q('.xrb-trail'), num: q('.xrb-num'), sub: q('.xrb-sub'), on: false, cache: {} };
    } catch (e) {
      console.warn('[bosses] dom', e);
      domFailed = true; dom = null;
    }
    return dom;
  }
  function hideBar() {
    if (dom && dom.on) { dom.d.classList.remove('on'); dom.on = false; }
    shown = null;
  }
  function setText(el, key, s) { if (dom.cache[key] !== s) { dom.cache[key] = s; el.textContent = s; } }
  function setTf(el, key, s) { if (dom.cache[key] !== s) { dom.cache[key] = s; el.style.transform = s; } }
  function setCls(name, on) { if (!!dom.cache['c:' + name] !== on) { dom.cache['c:' + name] = on; dom.d.classList.toggle(name, on); } }

  function updateBar(dt) {
    const G = api.G;
    let cur = null;
    if (G.mode === 'story' && G.running && !G.over) {
      for (const st of bosses.values()) if (!st.dead && st.f.alive) cur = st; // 取最近出场的
      if (!cur) for (const st of bosses.values()) if (st.dead && st.deadT < BANNER_T) cur = st;
    }
    if (!cur) { hideBar(); return; }
    const d = ensureDom();
    if (!d) return;
    const f = cur.f;
    const max = f.maxHp || 1;
    const frac = cur.dead ? 0 : Math.max(0, Math.min(1, f.hp / max));
    if (shown !== cur) {
      shown = cur;
      cur.trail = Math.max(cur.trail, frac); cur.lastFrac = frac;
      setText(d.ep, 'ep', '「' + cur.def.epithet + '」');
      setText(d.name, 'name', cur.name);
      setCls('final', cur.final);
    }
    if (frac < cur.lastFrac) cur.trailDelay = 0.45;
    cur.lastFrac = frac;
    if (cur.trail > frac) {
      if (cur.trailDelay > 0) cur.trailDelay -= dt;
      else cur.trail = Math.max(frac, cur.trail - dt * 0.6);
    } else cur.trail = frac;
    setTf(d.fill, 'fill', 'scaleX(' + frac.toFixed(4) + ')');
    setTf(d.trail, 'trail', 'scaleX(' + cur.trail.toFixed(4) + ')');
    setText(d.num, 'num', (cur.dead ? 0 : Math.ceil(f.hp)) + ' / ' + Math.round(max));
    setText(d.sub, 'sub', cur.dead
      ? cur.name + '：「' + cur.def.fall + '」'
      : (cur.final ? '终局 · ' : '') + cur.def.title + (cur.rage ? ' · 狂怒' : ''));
    setCls('rage', cur.rage && !cur.dead);
    setCls('dead', cur.dead);
    if (!d.on) { d.on = true; d.d.classList.add('on'); }
  }

  // ---------------- 钩子 ----------------
  return {
    matchStart() { resetAll(); },

    waveIntro(wave, cfg) {
      if (api.G.mode !== 'story') return undefined;
      try {
        if (isBossWave(wave)) {
          const def = defFor(wave, cfg);
          return ['第' + cn(wave) + '波 · ' + def.title, '「' + def.epithet + '」' + def.name + ' · ' + wname(def.weapon)];
        }
        const lines = BEATS[cfg && cfg.map];
        const line = lines ? lines[Math.min(lines.length - 1, (wave - 1) % 3)] : BEATS_ANY[(wave - 1) % BEATS_ANY.length];
        if (cfg) safe(() => {
          const dn = api.DIFFICULTY && api.DIFFICULTY[cfg.diff] ? api.DIFFICULTY[cfg.diff].name : '';
          api.hud.hint((cfg.count || 1) + ' 名敌人' + (dn ? ' · 难度 ' + dn : ''), 2.4);
        });
        return ['第' + cn(wave) + '波', line];
      } catch (e) {
        console.warn('[bosses] waveIntro', e);
        return undefined;
      }
    },

    spawnWave(wave, cfg) {
      if (api.G.mode !== 'story' || !isBossWave(wave)) return undefined;
      try {
        spawnBoss(wave, cfg);
        return true;
      } catch (e) {
        console.warn('[bosses] spawnWave', e);
        // 首领已经上场就算我们刷过了；否则交回 main 按普通波次刷怪
        return api.G.fighters.some(f => f.id === 'boss' + wave) ? true : undefined;
      }
    },

    update(dt) {
      const G = api.G;
      if (G.mode !== 'story' || !bosses.size || G.over) return;
      const p = G.player;
      auraT -= dt;
      const reassert = auraT <= 0;
      if (reassert) auraT = 1;
      for (const st of bosses.values()) {
        const f = st.f;
        if (st.dead || !f.alive) continue;
        try {
          if (reassert && st.anchor) api.fx.aura(st.anchor, st.rage ? AURA_RAGE : AURA, true); // 防止被 fx.clear 清掉
          if (st.pendingWeapon && f.state !== 'attack') {
            const w = st.pendingWeapon;
            st.pendingWeapon = null;
            f.setWeapon(w);
            safe(() => {
              api.fx.burst(V(f.pos, 1.2), 0xcfe6ff);
              api.fx.ring(V(f.pos, 0.1), 3, 0xcfe6ff);
              api.audio.play('pickup', { vol: 0.8, pitch: 0.8 });
            });
          }
          f.qi = Math.min(100, f.qi + dt * (st.rage ? 9 : 6));
          if (!st.rage && f.hp < f.maxHp * 0.5) enterRage(st);
          if (f.qi >= 100 && p && p.alive) {
            const dx = p.pos.x - f.pos.x, dz = p.pos.z - f.pos.z;
            if (dx * dx + dz * dz < 16 && Math.abs(p.pos.y - f.pos.y) < 2.5) f.press('special');
          }
        } catch (e) {
          console.warn('[bosses] update', e);
        }
      }
    },

    death(f) {
      const st = bosses.get(f);
      if (st) safe(() => onBossDeath(st));
    },

    afterFrame(realDt) {
      if (!bosses.size) { if (dom && dom.on) hideBar(); return; }
      const G = api.G;
      // main 的 updateStory / 换图 / clearFighters 移除角色后，在这里收尾
      for (const st of [...bosses.values()]) if (!G.fighters.includes(st.f)) drop(st);
      const dt = G.paused ? 0 : realDt;
      for (const st of bosses.values()) if (st.dead) st.deadT += dt;
      safe(() => updateBar(dt));
    },
  };
}
