// 新手教学 · 木人桩练习（插件）
// 主菜单「新手教学」或 ?tutorial=1 进入。十式循序渐进：行走、轻击、连招、重击、闪避、格挡、弹反、搓招、绝招、实战。
// 顶部说明面板显示键位与进度；完成一式亮金色对勾并鸣铃，自动进入下一式；最后「出师！」。

const SEEN = 'xiaren.tutorialSeen';
const CN = '一二三四五六七八九十';
const CUE_AT = 1.45, LEAD = 0.75;   // 木人桩出拳节奏：每 2.2 秒一拳，出拳前 0.75 秒头顶亮「！」
const PARRY_W = 0.14;               // 节拍条金色区宽度（弹反窗口约 0.15 秒）

export default function (api) {
  const G = api.G, THREE = api.THREE;
  const touchCap = typeof window !== 'undefined' && 'ontouchstart' in window;
  // touch.js（先于本插件安装）提供 api.touch.active：触屏笔记本用键鼠时也显示键盘键名
  const isTouch = () => (api.touch ? !!api.touch.active : touchCap);
  const $ = s => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const angTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const T = { active: false, starting: false, step: -1, now: 0, tipAt: -9 };
  let panel = null, P = {}, finalScr = null, badge = null, pBtns = null;
  let JAB = null, HIT_DELAY = 0.08;

  const seen = () => { try { return !!localStorage.getItem(SEEN); } catch (e) { return false; } };
  const markSeen = () => { try { localStorage.setItem(SEEN, '1'); } catch (e) { /* 隐私模式 */ } };
  const sfx = (n, o) => { try { api.audio.play(n, o || {}); } catch (e) { /* 无音频 */ } };
  const hint = (t, d) => { try { api.hud.hint(t, d || 1.8); } catch (e) { /* */ } };
  const tip = t => { if (T.now - T.tipAt < 1.6) return; T.tipAt = T.now; hint(t, 1.8); };
  const restart = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  // ---------------------------------------------------------------- 键位 / 触屏按钮名
  const K = s => `<kbd>${s}</kbd>`, B = s => `<kbd class="t">${s}</kbd>`, OR = '<em>或</em>';
  const KEY_T = {
    light: B('轻击'), heavy: B('重击'), dodge: B('闪避'), block: B('格挡'), special: B('绝招'),
    move: `用 ${B('摇杆')} 走动，在屏幕右侧滑动转动视角`, fwd2: `把 ${B('摇杆')} 快速前推两下`, blk: '格挡',
  }, KEY_K = {
    light: K('J') + OR + K('左键'), heavy: K('K') + OR + K('右键'), dodge: K('Shift'), block: K('F') + OR + K('中键'), special: K('Q'),
    move: `${K('W')}${K('A')}${K('S')}${K('D')} 走动，移动鼠标转动视角`, fwd2: `快速连按 ${K('W')}${K('W')}`, blk: 'F',
  };
  const KEY = new Proxy({}, { get: (_, k) => (isTouch() ? KEY_T : KEY_K)[k] });

  const STEPS = [
    { id: 'move', title: '行走', goal: 4, text: () => KEY.move, sub: '先绕着木人桩走几步，熟悉镜头', cnt: n => n.toFixed(1) + ' / 4 米' },
    { id: 'light', title: '轻击', goal: 3, text: () => `按 ${KEY.light} 轻击，打木人桩三下`, sub: '轻击出手最快，是一切连招的起手' },
    { id: 'combo', title: '连招', goal: 4, text: () => `连续按 ${KEY.light}，一口气打出四连击`, sub: '上一招快收势时再按下一下，节奏比手速更要紧', cnt: n => '第 ' + n + ' 段 / 4' },
    { id: 'heavy', title: '重击', goal: 1, text: () => `按 ${KEY.heavy} 重击`, sub: '重击势大力沉，能破开格挡；连招中途按重击还会变招' },
    { id: 'dodge', title: '闪避', goal: 2, text: () => `按 ${KEY.dodge} 翻滚，配合方向可往任意方向躲`, sub: '翻滚途中刀枪不入；滚完立刻轻击，能接一记突进' },
    { id: 'block', title: '格挡', goal: 2, beat: true, text: () => `木人桩开始出拳了！按住 ${KEY.block} 挡下两拳`, sub: '它头上亮起「！」就举起格挡，并面向对手；格挡可减八成伤害' },
    { id: 'parry', title: '弹反', goal: 1, beat: true, zone: true, skip: 25, text: () => `先松开格挡，拳头将到的一瞬间再按 ${KEY.block}`, sub: '节拍条走进金色区时按下；弹反成功，对手会僵直' },
    { id: 'cmd', title: '搓招', goal: 1, skip: 30, text: () => `${KEY.fwd2}（前、前），紧接着按 ${KEY.light}`, sub: '方向与攻击键组合能打出指令技，更多指令见主菜单「招式表」' },
    { id: 'special', title: '气与绝招', goal: 1, text: () => `气已蓄满！按 ${KEY.special} 放出绝招`, sub: '打中、格挡、挨打都会攒气，满一百即可释放' },
    { id: 'fight', title: '实战', goal: 1, text: () => '陪练上场。把学到的都用上，击败他！', sub: '攻守兼备，别一味贪刀' },
  ];

  // ---------------------------------------------------------------- 样式
  function css() {
    if (document.getElementById('tut-css')) return;
    const st = document.createElement('style');
    st.id = 'tut-css';
    st.textContent = `
#tutPanel{position:fixed;top:14px;left:50%;transform:translateX(-50%);width:min(580px,calc(100vw - 760px));min-width:340px;z-index:14;display:none;pointer-events:none;padding:10px 16px;color:var(--paper,#efe6d2);font-family:var(--serif,serif);text-align:center;background:linear-gradient(180deg,rgba(18,14,10,.88),rgba(12,10,8,.74));border:1px solid rgba(216,178,90,.45);border-radius:2px;box-shadow:0 12px 34px rgba(0,0,0,.45),inset 0 0 0 3px rgba(0,0,0,.35),inset 0 0 0 4px rgba(216,178,90,.12);transition:border-color .3s,box-shadow .3s}
#tutPanel.on{display:block;animation:tpIn .4s ease}
#tutPanel.ok{border-color:#f3d98e;box-shadow:0 12px 34px rgba(0,0,0,.45),0 0 26px rgba(243,217,142,.35),inset 0 0 0 3px rgba(0,0,0,.35),inset 0 0 0 4px rgba(243,217,142,.3)}
#tutPanel::before{content:'';position:absolute;left:12%;right:12%;top:-1px;height:2px;background:linear-gradient(90deg,transparent,var(--red,#a3261f),transparent)}
.tp-top{display:flex;align-items:center;gap:10px;text-align:left}
.tp-no{font-family:var(--brush,serif);font-size:14px;color:#fff3d8;background:linear-gradient(180deg,#b0322a,#7f1c16);padding:2px 8px;border-radius:2px;letter-spacing:.12em;white-space:nowrap}
.tp-title{font-family:var(--brush,serif);font-size:24px;color:var(--gold2,#f3d98e);letter-spacing:.25em;white-space:nowrap;text-shadow:0 2px 3px #000}
.tp-sp{flex:1}
.tp-top button{pointer-events:auto;background:rgba(255,255,255,.04);border:1px solid rgba(216,178,90,.4);color:var(--paper,#efe6d2);font-size:12px;padding:4px 10px;letter-spacing:.1em;border-radius:2px;white-space:nowrap}
.tp-top button:hover{background:rgba(216,178,90,.18);color:var(--gold2,#f3d98e)}
.tp-top button i{font-style:normal;opacity:.6;font-size:11px;margin-left:2px}
.tp-skip{display:none}
#tutPanel.skip .tp-skip{display:inline-block;border-color:#f3d98e;color:#f3d98e;animation:tpPulse 1.4s ease-in-out infinite}
.tp-text{font-size:19px;line-height:1.7;margin:8px 0 2px;text-shadow:0 2px 3px #000}
.tp-text em{font-style:normal;opacity:.55;font-size:14px;margin:0 3px}
#tutPanel kbd{font-size:15px;padding:0 8px;margin:0 2px;min-width:1.7em;text-align:center;line-height:1.5;vertical-align:1px}
#tutPanel kbd.t{border-radius:999px;padding:0 10px}
.tp-sub{font-size:13px;color:rgba(239,230,210,.6);letter-spacing:.04em;line-height:1.5}
.tp-row{display:flex;align-items:center;gap:10px;margin-top:8px}
.tp-bar{flex:1;height:6px;position:relative;overflow:hidden;background:rgba(255,255,255,.07);border:1px solid rgba(216,178,90,.25)}
.tp-bar i{position:absolute;inset:0;transform-origin:left center;transform:scaleX(0);background:linear-gradient(90deg,#8d6b2c,#f3d98e);transition:transform .2s}
.tp-cnt{font-family:Menlo,Consolas,monospace;font-size:13px;color:var(--gold2,#f3d98e);min-width:76px;text-align:right;white-space:nowrap}
.tp-beat{display:none;position:relative;height:12px;margin:18px 0 2px;background:rgba(0,0,0,.4);border:1px solid rgba(216,178,90,.3)}
#tutPanel.beat .tp-beat{display:block}
.tp-beat i{position:absolute;left:0;top:0;bottom:0;width:100%;transform-origin:left center;transform:scaleX(0);background:linear-gradient(90deg,rgba(163,38,31,.25),rgba(214,72,48,.95))}
.tp-zone{display:none;position:absolute;top:-3px;bottom:-3px;right:0;width:14%;background:rgba(243,217,142,.3);border-left:1px solid #f3d98e;border-right:1px solid #f3d98e}
#tutPanel.zone .tp-zone{display:block}
.tp-beat span{position:absolute;right:0;top:-17px;font-size:11px;color:var(--gold2,#f3d98e);letter-spacing:.1em}
.tp-foot{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:8px}
.tp-dots{display:flex;gap:7px}
.tp-dots b{width:7px;height:7px;transform:rotate(45deg);border:1px solid rgba(216,178,90,.55)}
.tp-dots b.done{background:#d8b25a}
.tp-dots b.cur{background:#fff3d8;box-shadow:0 0 6px #f3d98e}
.tp-esc{font-size:11px;opacity:.45;letter-spacing:.1em}
.tp-check{position:absolute;right:14px;top:40px;width:48px;height:48px;border-radius:50%;border:2px solid #f3d98e;color:#f3d98e;font-size:30px;line-height:44px;text-align:center;opacity:0;pointer-events:none;background:radial-gradient(circle,rgba(216,178,90,.4),rgba(14,11,8,.9) 70%);text-shadow:0 0 12px rgba(255,210,120,.9);box-shadow:0 0 18px rgba(243,217,142,.5)}
.tp-check.on{animation:tpCheck 1.3s ease forwards}
#tutPanel.swap .tp-text,#tutPanel.swap .tp-title{animation:tpSwap .45s ease}
@keyframes tpIn{from{opacity:0;margin-top:-14px}to{opacity:1;margin-top:0}}
@keyframes tpSwap{from{opacity:0;filter:blur(3px)}to{opacity:1;filter:none}}
@keyframes tpCheck{0%{opacity:0;transform:scale(.3) rotate(-25deg)}18%{opacity:1;transform:scale(1.18) rotate(0)}30%{transform:scale(1)}78%{opacity:1}100%{opacity:0;transform:scale(1.06)}}
@keyframes tpPulse{50%{box-shadow:0 0 10px rgba(243,217,142,.6)}}
@media (max-width:1100px){#tutPanel{left:384px;right:12px;transform:none;width:auto;min-width:0;max-width:580px}}
@media (max-width:720px){#tutPanel{top:112px;left:8px;right:8px;max-width:none;padding:8px 10px}.tp-title{font-size:19px}.tp-text{font-size:15px}}
@media (max-height:520px){.tp-sub,.tp-foot{display:none}.tp-text{font-size:15px;margin:4px 0 0}}
.menu-list button .tut-badge{position:absolute;left:176px;top:18px;white-space:nowrap;font:600 12px/1.6 var(--serif,serif);letter-spacing:.08em;color:#2a1d0c;background:linear-gradient(180deg,#f6dd96,#d2a447);padding:2px 10px;border-radius:2px;box-shadow:0 2px 10px rgba(0,0,0,.4),0 0 14px rgba(243,217,142,.35);pointer-events:none;animation:tutBadgeIn .5s .5s both,tutBadgeBob 2.6s 1.2s ease-in-out infinite}
.menu-list button .tut-badge::before{content:'';position:absolute;left:-6px;top:50%;margin-top:-5px;border-style:solid;border-width:5px 6px 5px 0;border-color:transparent #e3bd66 transparent transparent}
@keyframes tutBadgeIn{from{opacity:0;transform:translateX(-8px) scale(.9)}to{opacity:1;transform:none}}
@keyframes tutBadgeBob{50%{transform:translateX(4px)}}
#scr-tutdone h2{font-size:46px}
html.touch-ui #tutPanel{z-index:16}
html.touch-ui #tutPanel .tp-esc,html.touch-ui #tutPanel .tp-skip i{display:none}
@media (min-width:721px) and (max-width:1100px){html.touch-ui #tutPanel{right:180px}}
@media (min-width:721px) and (max-width:1100px) and (max-height:520px){html.touch-ui #tutPanel{left:290px}}
#scr-tutdone .tut-done-p{text-align:center;line-height:1.9;color:var(--paper2,#d9ccb0);font-size:15px;margin:0}
`;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- DOM：面板 / 菜单按钮 / 暂停按钮 / 出师页
  function guardBtn(b, fn) {
    for (const ev of ['pointerdown', 'touchstart', 'mousedown']) b.addEventListener(ev, e => e.stopPropagation(), { passive: true });
    b.addEventListener('click', e => { e.stopPropagation(); sfx('ui', { vol: 0.5 }); fn(); });
  }
  function buildPanel() {
    if (panel) return;
    panel = document.createElement('div');
    panel.id = 'tutPanel';
    panel.innerHTML = '<div class="tp-top"><span class="tp-no"></span><span class="tp-title"></span><span class="tp-sp"></span>' +
      `<button type="button" class="tp-skip">跳过<i>Enter</i></button><button type="button" class="tp-exit">退出教学</button></div>` +
      '<div class="tp-text"></div><div class="tp-sub"></div>' +
      '<div class="tp-row"><div class="tp-bar"><i></i></div><span class="tp-cnt"></span></div>' +
      '<div class="tp-beat"><b class="tp-zone"></b><i></i><span>拳到</span></div>' +
      '<div class="tp-foot"><span class="tp-dots">' + STEPS.map(() => '<b></b>').join('') + '</span>' + '<span class="tp-esc">Esc 暂停</span>' + '</div>' +
      '<div class="tp-check">✓</div>';
    document.body.appendChild(panel);
    const q = s => panel.querySelector(s);
    P = { no: q('.tp-no'), title: q('.tp-title'), text: q('.tp-text'), sub: q('.tp-sub'), bar: q('.tp-bar i'), cnt: q('.tp-cnt'), beat: q('.tp-beat i'), zone: q('.tp-zone'), dots: q('.tp-dots'), check: q('.tp-check') };
    guardBtn(q('.tp-skip'), skipStep);
    guardBtn(q('.tp-exit'), exitTutorial);
  }
  function buildMenuBtn() {
    const nav = $('#scr-menu nav.menu-list');
    if (!nav || nav.querySelector('[data-act="tutorial"]')) return;
    const b = document.createElement('button');
    b.dataset.act = 'tutorial';
    b.innerHTML = '<b>新手教学</b><small>一分钟学会连招与攻防</small>';
    if (!seen()) { badge = document.createElement('span'); badge.className = 'tut-badge'; badge.textContent = '初入江湖？先来练练'; b.appendChild(badge); }
    b.addEventListener('mouseenter', () => sfx('ui', { vol: 0.15, pitch: 1.4 }));
    // main.js 在插件安装前就给菜单按钮绑好了点击，插入的按钮得自己处理（并阻止冒泡，免得将来改成委托后重复触发）
    b.addEventListener('click', e => { e.stopPropagation(); sfx('ui', { vol: 0.6 }); start(); });
    nav.insertBefore(b, nav.firstChild);
  }
  function buildPauseBtns() {
    if (pBtns) return;
    const col = $('#scr-pause .btns');
    if (!col) return;
    const quit = $('#btnQuit');
    const mk = (txt, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = txt; b.style.display = 'none';
      b.addEventListener('click', () => { sfx('ui', { vol: 0.5 }); fn(); });
      col.insertBefore(b, quit && quit.parentNode === col ? quit : null);
      return b;
    };
    pBtns = {
      skip: mk('跳过此步', () => { skipStep(); if (api.resumeGame) api.resumeGame(); else { const r = $('#btnResume'); if (r) r.click(); } }),
      exit: mk('退出教学', exitTutorial),
    };
  }
  function buildFinal() {
    if (finalScr) return finalScr;
    finalScr = document.createElement('section');
    finalScr.className = 'screen overlay';
    finalScr.id = 'scr-tutdone';
    finalScr.innerHTML = '<div class="panel narrow"><h2>出师！</h2>' +
      '<p class="tut-done-p">轻重连招、闪避格挡、弹反搓招、气与绝招，<br>你都已入门。江湖路远，去闯一闯吧。</p>' +
      '<div class="btns col"><button type="button" class="primary" data-tut="story">开始闯关</button><button type="button" class="ghost" data-tut="menu">返回主菜单</button></div></div>';
    ($('#ui') || document.body).appendChild(finalScr);
    const once = fn => e => {
      finalScr.querySelectorAll('button').forEach(x => { x.disabled = true; });
      sfx('ui', { vol: 0.6 });
      try { fn(); } catch (err) { console.warn('[tutorial]', err); }
    };
    finalScr.querySelector('[data-tut="story"]').addEventListener('click', once(() => api.startStory()));
    finalScr.querySelector('[data-tut="menu"]').addEventListener('click', once(() => { G.menuOpen = false; api.quitToMenu(); }));
    return finalScr;
  }
  function hudTop(hide) { const e = $('#hud .hud-top'); if (e) e.style.display = hide ? 'none' : ''; }

  // ---------------------------------------------------------------- 面板刷新
  function renderStep() {
    const s = STEPS[T.step];
    if (!s || !panel) return;
    P.no.textContent = '第' + CN[T.step] + '式';
    P.title.textContent = s.title;
    P.text.innerHTML = s.text();
    P.sub.textContent = s.sub || '';
    panel.classList.toggle('beat', !!s.beat);
    panel.classList.toggle('zone', !!s.zone);
    panel.classList.remove('ok', 'skip');
    Array.from(P.dots.children).forEach((d, i) => { d.className = i < T.step ? 'done' : i === T.step ? 'cur' : ''; });
    P.beat.style.transform = 'scaleX(0)';
    restart(panel, 'swap');
    renderProg(true);
  }
  function renderProg(force) {
    const s = STEPS[T.step];
    if (!s || !panel) return;
    const n = Math.min(s.goal, s.id === 'move' ? T.count : Math.floor(T.count));
    const key = n.toFixed(1);
    if (!force && key === T.progKey) return;
    T.progKey = key;
    P.bar.style.transform = `scaleX(${clamp(n / s.goal, 0, 1)})`;
    P.cnt.textContent = s.cnt ? s.cnt(n) : n + ' / ' + s.goal;
  }
  function renderBeat() {
    const s = STEPS[T.step];
    if (!s || !s.beat || !P.beat) return;
    let f = 0;
    const b = T.beat;
    if (b) {
      f = (T.now - b.t0) / Math.max(0.05, b.hit - b.t0);
      if (T.now > b.hit + 0.35) T.beat = null;
    }
    P.beat.style.transform = `scaleX(${clamp(f, 0, 1).toFixed(3)})`;
  }

  // ---------------------------------------------------------------- 木人桩 / 陪练
  // 把拳的直拳放慢 3 倍，当作木人桩的示范拳（读得清出手），失败则退回普通轻击
  function prepJab() {
    JAB = null; HIT_DELAY = 0.08;
    try {
      const spd = (api.WEAPONS && api.WEAPONS.fists && api.WEAPONS.fists.speed) || 1;
      const base = api.getMove('fists', 'light1');
      if (!base || !Array.isArray(base.hits) || !base.hits.length) return;
      HIT_DELAY = base.hits[0].t0 / spd + 0.03;
      if (!Array.isArray(base.frames) || !base.frames.length) return;
      const k = 3;
      const m = Object.assign({}, base, { id: 'tut_jab', next: {}, qiCost: 0, superArmor: false, invuln: null });
      m.frames = base.frames.map(f => Object.assign({}, f, { t: f.t * k }));
      m.hits = base.hits.slice(0, 1).map(h => {
        const mid = (h.t0 + h.t1) / 2 * k;
        return Object.assign({}, h, { t0: mid - 0.05, t1: mid + 0.09, dmg: 4, knock: 'light', guardBreak: false, aoe: 0 });
      });
      if (Array.isArray(base.lunge)) m.lunge = base.lunge.map(l => Object.assign({}, l, { t0: l.t0 * k, t1: l.t1 * k, speed: (l.speed || 0) * 0.5 }));
      m.dur = base.dur * k; m.cancelAt = m.dur;
      JAB = m;
      HIT_DELAY = m.hits[0].t0 / spd + 0.012;
    } catch (e) { JAB = null; }
  }
  // 某角色前方 dist 米处的落脚点（限制在地图边界内，贴地）
  function spot(f, dist, useCam) {
    const dir = v3(0, 0, 1);
    try { if (useCam && api.rig && api.rig.forward) api.rig.forward(dir); else f.forward(dir); } catch (e) { f.forward(dir); }
    dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    dir.normalize();
    const p = v3(f.pos.x + dir.x * dist, f.pos.y, f.pos.z + dir.z * dist);
    const b = G.world && G.world.bounds;
    if (b && Number.isFinite(b.minX)) { p.x = clamp(p.x, b.minX + 1.2, b.maxX - 1.2); p.z = clamp(p.z, b.minZ + 1.2, b.maxZ - 1.2); }
    try {
      const g = G.world && G.world.groundAt ? G.world.groundAt(p.x, p.z, f.pos.y + 2) : NaN;
      if (Number.isFinite(g) && Math.abs(g - f.pos.y) < 2.5) p.y = g;
    } catch (e) { /* */ }
    return p;
  }
  function spawnDummy(p) {
    const robe = api.ROBES && api.ROBES.length > 6 ? 6 : 0; // 赭石，像木头
    const d = api.addBot({ id: 'dummy', name: '木人桩', weapon: 'fists', team: 'foe', robe, hair: 'bald' }, 'easy');
    G.ais.delete(d);
    d.maxHp = 160;
    const pos = spot(p, 3);
    d.respawn(pos, angTo(pos, p.pos));
    d.spawnProt = 0.2;
    d.intent.move.set(0, 0, 0); d.intent.block = false;
    T.dummy = d; T.home = pos.clone();
  }
  function spawnFoe() {
    const p = T.player;
    if (T.dummy) { try { api.removeFighter(T.dummy); } catch (e) { /* */ } T.dummy = null; }
    const f = api.addBot({ id: 'sparring', name: '陪练武僧', weapon: 'sword', team: 'foe', robe: 1, hair: 'bald' }, 'easy');
    f.maxHp = 80;
    const pos = spot(p, 5, true);
    f.respawn(pos, angTo(pos, p.pos));
    f.spawnProt = 0.8;
    T.foe = f;
    try { api.fx.burst(v3(pos.x, pos.y + 1, pos.z), 0xd8c8a0); } catch (e) { /* */ }
    if (p.alive) p.hp = p.maxHp;
  }
  const isFree = d => d.state === 'idle' || d.state === 'move' || d.state === 'land';
  // 平时：被打远了就走回原位，其余时间转身面向玩家
  function dummyIdle(dt, d, p) {
    T.beat = null; T.cued = false; T.cycle = 0;
    d.intent.block = false;
    if (!isFree(d)) { d.intent.move.set(0, 0, 0); return; }
    const hx = T.home.x - d.pos.x, hz = T.home.z - d.pos.z, hd = Math.hypot(hx, hz);
    if (hd > 2.5) T.homing = true; else if (hd < 0.35) T.homing = false;
    if (T.homing) d.intent.move.set(hx / hd, 0, hz / hd).multiplyScalar(0.45);
    else { d.intent.move.set(0, 0, 0); if (p.alive) d.faceToward(p, dt * 4); }
  }
  // 格挡 / 弹反两式：走近玩家，每 2.2 秒亮「！」后出一拳
  function dummyAttack(dt, d, p) {
    d.intent.block = false;
    const dx = p.pos.x - d.pos.x, dz = p.pos.z - d.pos.z, dist = Math.hypot(dx, dz) || 1e-4;
    if (!isFree(d)) {
      d.intent.move.set(0, 0, 0);
      if (d.state !== 'attack') {
        T.cued = false; T.cycle = 0;
        if (T.beat && T.now < T.beat.hit - 0.03) T.beat = null; // 出拳被打断
      }
      return;
    }
    if (!p.alive) { d.intent.move.set(0, 0, 0); return; }
    if (dist > 1.4) d.intent.move.set(dx / dist, 0, dz / dist).multiplyScalar(dist > 3 ? 0.8 : 0.45);
    else { d.intent.move.set(0, 0, 0); d.faceToward(p, dt * 8); }
    if (dist > 1.85) {
      if (T.cued) { T.cued = false; T.beat = null; }
      T.cycle = Math.min(T.cycle, CUE_AT - 0.3);
      return;
    }
    T.cycle += dt;
    if (!T.cued && T.cycle >= CUE_AT) {
      T.cued = true;
      T.beat = { t0: T.now, hit: T.now + LEAD + HIT_DELAY };
      try { api.fx.text(v3(d.pos.x, d.pos.y + 2.15, d.pos.z), '！', 0xffd27a); } catch (e) { /* */ }
      sfx('countdown', { vol: 0.3, pitch: 1.25 });
    }
    if (T.cued && T.cycle >= CUE_AT + LEAD) {
      T.cued = false; T.cycle = 0;
      d.ry = Math.atan2(dx, dz);
      d.intent.move.set(0, 0, 0);
      let ok = false;
      if (JAB) { try { ok = !!d.startMoveObj('tut_jab', JAB); } catch (e) { ok = false; } }
      if (!ok) d.press('light');
    }
  }

  // ---------------------------------------------------------------- 流程
  async function start() {
    if (T.starting) return;
    if (T.active) stop();
    T.starting = true;
    try {
      try { api.fade(true); } catch (e) { /* */ }
      await api.wait(350);
      setup();
    } catch (e) {
      console.warn('[tutorial] start', e);
      stop();
      try { api.quitToMenu(); } catch (e2) { /* */ }
    } finally {
      T.starting = false;
      try { api.fade(false); } catch (e) { /* */ }
    }
  }
  function setup() {
    css(); buildPanel(); buildPauseBtns();
    const maps = api.MAPS || [];
    const mapId = maps.some(m => m.id === 'temple') ? 'temple' : (maps[0] && maps[0].id);
    G.mode = 'free'; G.killTarget = 0; G.timeLimit = 0;
    api.clearFighters();
    api.setWorld(mapId);
    G.killTarget = 0; G.timeLimit = 0;
    const sp = G.world && G.world.spawnPoints && G.world.spawnPoints[0] ? G.world.spawnPoints[0] : v3(0, 0, 0);
    const p = api.makePlayer();
    api.placeAt(p, sp);
    T.player = p;
    spawnDummy(p);
    prepJab();
    api.beginMatchCommon();
    G.countdown = 0;
    G.tutorial = true;
    T.active = true; T.now = 0; T.tipAt = -9; T.foe = null;
    hudTop(true);
    P.zone.style.width = clamp(PARRY_W / (LEAD + HIT_DELAY) * 100, 6, 40).toFixed(1) + '%';
    panel.classList.add('on');
    if (pBtns) pBtns.exit.style.display = '';
    enterStep(0);
    try { api.hud.center('新手教学', '木人桩前，一分钟学会攻防', 2.2, 'gold'); } catch (e) { /* */ }
  }
  function enterStep(i) {
    if (i >= STEPS.length) { finish(); return; }
    const s = STEPS[i];
    Object.assign(T, { step: i, count: 0, stepT: 0, done: false, doneT: 0, cycle: 0, cued: false, beat: null, wasDodge: false, last: null, skipOn: false, homing: false, progKey: '' });
    if (T.dummy) T.home = T.dummy.pos.clone();
    if (pBtns) pBtns.skip.style.display = 'none';
    if (s.id === 'special' && T.player) T.player.qi = 100;
    if (s.id === 'block') hint('当心，木人桩要还手了！', 2.2);
    if (s.id === 'fight') { spawnFoe(); try { api.hud.center('实 战', '陪练上场', 1.4, 'gold'); } catch (e) { /* */ } }
    renderStep();
  }
  function complete() {
    if (T.done) return;
    const s = STEPS[T.step];
    T.done = true; T.doneT = 0;
    if (s) T.count = Math.max(T.count, s.goal);
    renderProg(true);
    sfx('pickup', { vol: 0.9 });
    const p = T.player;
    try { if (p) api.fx.ring(v3(p.pos.x, p.pos.y + 0.15, p.pos.z), 1.3, 0xf3d98e); } catch (e) { /* */ }
    if (panel) { panel.classList.add('ok'); panel.classList.remove('skip'); restart(P.check, 'on'); }
    if (pBtns) pBtns.skip.style.display = 'none';
  }
  function bump() {
    const s = STEPS[T.step];
    if (!s || T.done) return;
    T.count++;
    renderProg(true);
    if (T.count >= s.goal) complete();
  }
  function skipStep() {
    if (!T.active || T.done || !T.skipOn) return;
    enterStep(T.step + 1);
  }
  function finish() {
    const p = T.player;
    stop();
    markSeen();
    if (badge) { badge.remove(); badge = null; }
    G.over = true; // 冻结操作；Esc 不再弹暂停，失去指针锁也不暂停
    try { if (p && p.alive && p.setVictory) p.setVictory(); } catch (e) { /* */ }
    sfx('win', { vol: 0.85 });
    const scr = buildFinal();
    scr.querySelectorAll('button').forEach(b => { b.disabled = false; });
    setTimeout(() => { try { if (G.running && G.over && G.mode === 'free' && !T.active) api.show('tutdone'); } catch (e) { /* */ } }, 700);
  }
  function stop() {
    T.active = false; T.step = -1; T.done = false; T.skipOn = false;
    T.player = T.dummy = T.foe = null; T.beat = null;
    if (panel) panel.classList.remove('on', 'skip', 'beat', 'zone', 'ok', 'swap');
    hudTop(false);
    if (pBtns) { pBtns.skip.style.display = 'none'; pBtns.exit.style.display = 'none'; }
    if (G.tutorial) G.tutorial = false;
  }
  function exitTutorial() {
    stop();
    G.menuOpen = false;
    try { api.quitToMenu(); } catch (e) { console.warn('[tutorial] quit', e); }
  }

  function tick(dt) {
    const p = T.player, s = STEPS[T.step];
    if (!p || G.player !== p || !s) { stop(); return; }
    T.now += dt; T.stepT += dt;
    // 实战前不会被打死
    if (s.id !== 'fight' && p.alive) p.hp = Math.min(p.maxHp, Math.max(p.hp, p.maxHp * 0.35) + 12 * dt);
    const d = T.dummy;
    if (d && s.id !== 'fight') {
      if (G.ais.has(d)) G.ais.delete(d);
      if (!d.alive) { d.respawn(T.home, angTo(T.home, p.pos)); d.respawnT = null; d.spawnProt = 0; }
      d.hp = d.maxHp; d.qi = 0;
      if (s.beat && !T.done) dummyAttack(dt, d, p); else dummyIdle(dt, d, p);
    }
    if (T.foe && !T.foe.alive) T.foe.respawnT = null; // 陪练倒下就不再复活
    if (T.done) {
      T.doneT += dt;
      if (T.doneT >= (s.id === 'fight' ? 2.0 : 1.35)) { enterStep(T.step + 1); return; }
    } else {
      if (s.id === 'move') {
        if (T.last) { const dd = Math.hypot(p.pos.x - T.last.x, p.pos.z - T.last.z); if (dd < 0.6 && p.alive) T.count += dd; }
        else T.last = v3(0, 0, 0);
        T.last.copy(p.pos);
        if (T.count >= s.goal) complete();
      } else if (s.id === 'dodge') {
        const dg = p.state === 'dodge';
        if (dg && !T.wasDodge) bump();
        T.wasDodge = dg;
      } else if (s.id === 'special' && p.alive) p.qi = 100;
      if (s.skip && T.stepT >= s.skip && !T.skipOn && !T.done) {
        T.skipOn = true;
        if (panel) panel.classList.add('skip');
        if (pBtns) pBtns.skip.style.display = '';
        hint(isTouch() ? '实在不行，可以点「跳过」' : '实在不行，可以按 Enter 跳过', 2.6);
      }
    }
    renderProg(false);
    renderBeat();
  }

  // 跳过快捷键（鼠标锁定时点不到按钮）
  window.addEventListener('keydown', e => {
    if (!T.active || e.code !== 'Enter' || e.repeat || G.menuOpen || !T.skipOn) return;
    e.preventDefault();
    skipStep();
  });

  try { css(); buildMenuBtn(); buildPauseBtns(); } catch (e) { console.warn('[tutorial] init', e); }

  // ---------------------------------------------------------------- 钩子
  return {
    update(dt) { if (!T.active) return; try { tick(dt); } catch (e) { console.warn('[tutorial]', e); } },
    moveStart(f, mv, id) {
      if (!T.active || T.done || f !== T.player) return;
      try {
        const s = STEPS[T.step], k = String(id || '');
        if (!s) return;
        if (s.id === 'light') { if (/^light\d/.test(k)) bump(); }
        else if (s.id === 'combo') {
          const m = /^light(\d)/.exec(k);
          T.count = m ? +m[1] : 0;
          renderProg(true);
          if (T.count >= s.goal) complete();
        } else if (s.id === 'heavy') { if (/^(heavy|branch)/.test(k)) bump(); }
        else if (s.id === 'cmd') {
          if (/^cmd/i.test(k)) bump();
          else if (k === 'light1') tip('要快：前、前、轻击一气呵成');
        } else if (s.id === 'special') { if (k === 'special' || (mv && mv.qiCost >= 100)) bump(); }
      } catch (e) { /* */ }
    },
    hit(att, vic, info, r) {
      if (!T.active || T.done || !r) return;
      try {
        const s = STEPS[T.step], p = T.player;
        if (!s || !s.beat) return;
        if (vic === p && att === T.dummy) {
          if (s.id === 'block') {
            if (r.type === 'block' || r.type === 'parry') bump();
            else if (r.type === 'hit') tip(`要按住 ${KEY.blk} 不放，等拳头打过来`);
          } else if (r.type === 'parry') bump();
          else if (r.type === 'block') {
            const early = T.lastBlock != null ? T.now - T.lastBlock : 9;
            tip(early < 1.2 ? `按早了 ${early.toFixed(2)} 秒，等金色区再按` : '挡住了。这次先松开，拳到前一瞬再按');
          } else if (r.type === 'hit') { T.lastHurt = T.now; tip('拳到之前就要按下格挡'); }
        } else if (att === p && vic === T.dummy) tip('这一式只练防守：先别出手，等它出拳');
      } catch (e) { /* */ }
    },
    playerPress(pl, a) {
      if (!T.active || pl !== T.player || a !== 'block') return;
      T.lastBlock = T.now;
      const s = STEPS[T.step];
      if (s && s.id === 'parry' && !T.done && T.lastHurt != null && T.now - T.lastHurt < 0.4) {
        hint('晚了 ' + (T.now - T.lastHurt).toFixed(2) + ' 秒，再早一点', 1.8);
        T.tipAt = T.now; T.lastHurt = null;
      }
    },
    death(f) {
      if (!T.active) return;
      try {
        const s = STEPS[T.step];
        if (!s || s.id !== 'fight') return;
        if (f === T.foe && !T.done) {
          complete();
          G.slowT = Math.max(G.slowT || 0, 1.0);
          try { api.hud.center('漂 亮', '击败陪练', 1.6, 'gold'); } catch (e) { /* */ }
        } else if (f === T.player) hint('别灰心，三息之后再来', 2.4);
      } catch (e) { /* */ }
    },
    matchStart() { if (T.active && !T.starting) stop(); },
    worldWillChange() { if (T.active && !T.starting) stop(); },
    afterFrame() {
      if (!T.active || T.starting) return;
      if (G.mode !== 'free' || !G.running || !T.player || G.player !== T.player) stop();
    },
    menuAct(act) { if (act === 'tutorial') { start(); return true; } },
    bootQuery(qs) {
      try { if (qs && qs.get('tutorial') === '1') { start(); return true; } } catch (e) { /* */ }
    },
  };
}
