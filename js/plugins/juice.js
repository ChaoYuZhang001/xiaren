// 打击手感插件：按武器区分的命中音、击杀慢镜、重击闪白、连斩里程碑、弹反定格、镜头震动微调。
// 全部通过钩子实现，不改 main.js。DOM 元素只创建一次并复用；音效在本插件内用 WebAudio 合成。

const MILESTONES = [
  { n: 10, text: '十连斩', cls: 't1' },
  { n: 20, text: '二十连斩', cls: 't2' },
  { n: 30, text: '三十连斩', cls: 't3' },
  { n: 50, text: '五十连斩·无双', cls: 't4' },
];
const BUS_VOL = 0.35;        // 本插件总音量（再乘 settings.vol）
const HEAR_DIST = 15;        // 与玩家无关的命中，离镜头多远以内才出声（米）
const MAIN_SLOW = 0.35;      // main.js 终结慢动作系数（G.slowT > 0 时 dt *= 0.35），用来避免两层慢镜叠乘
const SLOW_SCALE = 0.25, SLOW_HOLD = 0.55, SLOW_EASE = 0.25, SLOW_COOLDOWN = 1.4;
const FREEZE_SCALE = 0.02, FREEZE_T = 0.12;
const KILL_HOLD = 0.45, KILL_FADE = 0.4;
const FLASH_GAP = 0.34;      // 两次闪白至少间隔（秒），保证每秒不超过 3 次
const PENTA = [0, 2, 4, 7, 9]; // 宫商角徵羽（半音偏移）

const STYLE = `
#jz-flash,#jz-kill{position:fixed;inset:0;pointer-events:none;z-index:9;display:none;opacity:0}
#jz-flash{background:#fff;will-change:opacity}
#jz-kill{background:radial-gradient(ellipse at center,rgba(0,0,0,0) 34%,rgba(90,10,6,.34) 70%,rgba(0,0,0,.8) 100%);box-shadow:inset 18px 0 110px rgba(255,46,30,.42),inset -18px 0 110px rgba(40,210,255,.34);will-change:opacity}
#jz-kill.bf{-webkit-backdrop-filter:blur(3px) saturate(1.6) contrast(1.1);backdrop-filter:blur(3px) saturate(1.6) contrast(1.1);-webkit-mask-image:radial-gradient(ellipse at center,transparent 18%,#000 68%);mask-image:radial-gradient(ellipse at center,transparent 18%,#000 68%)}
.jz-ms{position:absolute;right:6vw;top:calc(32vh + 104px);text-align:right;font-family:var(--brush,serif);font-weight:900;font-size:clamp(40px,8.5vmin,104px);line-height:1.05;letter-spacing:.08em;white-space:nowrap;color:#f6ecd6;opacity:0;pointer-events:none;transform-origin:right center;text-shadow:3px 4px 0 rgba(0,0,0,.6),0 0 26px rgba(0,0,0,.55)}
.jz-ms.t2{color:#f3d48a;text-shadow:3px 4px 0 rgba(0,0,0,.6),0 0 30px rgba(255,190,80,.55)}
.jz-ms.t3{color:#ff9e62;text-shadow:3px 4px 0 rgba(60,0,0,.7),0 0 32px rgba(255,110,40,.65)}
.jz-ms.t4{color:#ffe7a8;text-shadow:3px 4px 0 rgba(120,0,0,.75),0 0 34px rgba(255,170,60,.9),0 0 70px rgba(255,80,30,.55)}
.jz-ms::after{content:'';display:block;height:.11em;width:0;margin:.06em 0 0 auto;border-radius:.06em;background:linear-gradient(90deg,transparent,#b8231b 30%,#8e140f)}
.jz-ms.on{animation:jzms 1.5s cubic-bezier(.2,1.1,.3,1) forwards}
.jz-ms.on::after{animation:jzink .45s .08s ease-out forwards}
@keyframes jzms{0%{opacity:0;transform:translateX(40px) scale(1.6) skewX(-10deg);filter:blur(8px)}12%{opacity:1;transform:none;filter:none}78%{opacity:1;transform:translateX(-6px)}100%{opacity:0;transform:translateX(-24px)}}
@keyframes jzink{to{width:100%}}
@media (max-width:700px){.jz-ms{top:calc(32vh + 70px);font-size:44px}}
`;

export default function (api) {
  const G = api.G;
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const now = () => performance.now() / 1000;
  let reduceMotion = false;
  try { reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* */ }

  const S = {
    flashT: 0, flashDur: 0.06, flashPeak: 0, flashColor: '', lastFlashAt: -9, flashVis: false,
    killT: -1, killVis: false,
    slowT: -1, lastSlowAt: -9, freezeT: 0, prevMainSlowT: 0,
    lastKillId: null, lastKillAt: -9,
    lastCombo: 0, lastImpactAt: -9,
  };

  // ------------------------------------------------------------------ DOM（只建一次）
  let dom = null;
  function ensureDom() {
    if (dom) return dom;
    try {
      const st = document.createElement('style');
      st.id = 'jz-css'; st.textContent = STYLE;
      document.head.appendChild(st);
      const flash = document.createElement('div'); flash.id = 'jz-flash';
      const kill = document.createElement('div'); kill.id = 'jz-kill';
      document.body.appendChild(flash); document.body.appendChild(kill);
      const ms = document.createElement('div'); ms.className = 'jz-ms';
      const hudRoot = document.getElementById('hud');
      if (hudRoot) hudRoot.appendChild(ms);
      else { ms.style.position = 'fixed'; ms.style.zIndex = '11'; document.body.appendChild(ms); }
      let bf = false;
      try { bf = !!(window.CSS && (window.CSS.supports('backdrop-filter', 'blur(2px)') || window.CSS.supports('-webkit-backdrop-filter', 'blur(2px)'))); } catch (e) { /* */ }
      dom = { flash, kill, ms, bf };
    } catch (e) { dom = null; }
    return dom;
  }
  function showEl(el) { if (!el._jzShown) { el.style.display = 'block'; el._jzShown = true; } }
  function hideEl(el) { if (el._jzShown) { el.style.display = 'none'; el.style.opacity = '0'; el._jzShown = false; } }

  function flash(color, peak, dur) {
    const t = now();
    if (t - S.lastFlashAt < FLASH_GAP) return;
    const d = ensureDom(); if (!d) return;
    S.lastFlashAt = t;
    if (reduceMotion) peak *= 0.5;
    if (S.flashColor !== color) { d.flash.style.background = color; S.flashColor = color; }
    S.flashPeak = peak; S.flashDur = dur; S.flashT = dur;
    showEl(d.flash); d.flash.style.opacity = peak.toFixed(3); S.flashVis = true;
  }
  function showKill() {
    const d = ensureDom(); if (!d) return;
    const q = Number(api.settings && api.settings.quality);
    d.kill.classList.toggle('bf', d.bf && !reduceMotion && !(q === 0));
    S.killT = 0;
    showEl(d.kill); d.kill.style.opacity = '1'; S.killVis = true;
  }
  function hideAll() {
    if (!dom) return;
    hideEl(dom.flash); hideEl(dom.kill);
    S.flashT = 0; S.killT = -1; S.flashVis = false; S.killVis = false;
  }

  // ------------------------------------------------------------------ 音频（独立总线，直连 destination）
  let actx = null, bus = null, noiseBuf = null, shapeCurve = null, busVol = -1;
  let AMP = 1; // 当前这次发声的整体音量系数（由调用方设置）
  function settingsVol() {
    const v = Number(api.settings && api.settings.vol);
    return Number.isFinite(v) ? clamp01(v) : 0.8;
  }
  function audioReady() {
    let c = null;
    try { c = api.audio && api.audio.context; } catch (e) { c = null; }
    if (!c || c.state !== 'running') return null;
    if (c !== actx) {
      try {
        const g = c.createGain();
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 6;
        comp.attack.value = 0.002; comp.release.value = 0.15;
        g.connect(comp); comp.connect(c.destination);
        const sr = c.sampleRate, buf = c.createBuffer(1, sr, sr), ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
        const curve = new Float32Array(512);
        for (let i = 0; i < 512; i++) { const x = i / 255.5 - 1; curve[i] = Math.tanh(x * 6) * 0.9; }
        actx = c; bus = g; noiseBuf = buf; shapeCurve = curve; busVol = -1;
      } catch (e) { actx = null; bus = null; return null; }
    }
    const vol = settingsVol();
    if (vol <= 0.001) return null;
    if (Math.abs(vol - busVol) > 1e-3) { bus.gain.value = BUS_VOL * vol; busVol = vol; }
    return c;
  }
  // 单个振荡器：频率 f0→f1 指数滑动，音量快起慢落
  function tone(c, out, t, type, f0, f1, dur, peak, att = 0.002) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + att + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak * AMP), t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + att + dur);
    o.connect(g); g.connect(out);
    o.onended = () => { try { g.disconnect(); } catch (e) { /* */ } };
    o.start(t); o.stop(t + att + dur + 0.03);
  }
  // 滤波噪声；shape=true 时过一道失真（锤的碎裂声）
  function noise(c, out, t, dur, peak, ftype, f0, f1, q, shape) {
    const s = c.createBufferSource(); s.buffer = noiseBuf;
    const f = c.createBiquadFilter(); f.type = ftype;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    if (q) f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak * AMP), t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.0015 + dur);
    s.connect(f); f.connect(g);
    let ws = null;
    if (shape) { ws = c.createWaveShaper(); ws.curve = shapeCurve; g.connect(ws); ws.connect(out); }
    else g.connect(out);
    s.onended = () => { try { g.disconnect(); if (ws) ws.disconnect(); } catch (e) { /* */ } };
    const off = Math.random() * Math.max(0, noiseBuf.duration - dur - 0.1);
    s.start(t, off, dur + 0.06);
  }

  // 各武器的命中声（h: 是否重击 0/1，p: 音高系数）
  const IMPACT = {
    blade(c, o, t, h, p) { // 刀：金属劈切 + 噪声
      noise(c, o, t, 0.13 + 0.05 * h, 0.75, 'bandpass', 4200 * p, 1600 * p, 1.1);
      tone(c, o, t, 'sine', 2380 * p, 2300 * p, 0.22 + 0.1 * h, 0.16);
      tone(c, o, t, 'sine', 3540 * p, 3480 * p, 0.16, 0.1);
      tone(c, o, t + 0.004, 'sine', 4870 * p, 4800 * p, 0.1, 0.07);
      tone(c, o, t, 'sine', 170 * p, 70 * p, 0.1 + 0.08 * h, 0.45 + 0.25 * h);
    },
    sword(c, o, t, h, p) { // 剑：细长的铮鸣
      noise(c, o, t, 0.035, 0.45, 'highpass', 5200, 0, 0.7);
      tone(c, o, t, 'sine', 2960 * p, 2930 * p, 0.42 + 0.15 * h, 0.2);
      tone(c, o, t, 'sine', 4440 * p, 4400 * p, 0.24, 0.09);
      tone(c, o, t, 'triangle', 1480 * p, 1460 * p, 0.16, 0.08);
      if (h) tone(c, o, t, 'sine', 220 * p, 110 * p, 0.12, 0.35);
    },
    spear(c, o, t, h, p) { // 枪：木杆顶入的闷响
      tone(c, o, t, 'sine', 210 * p, 92 * p, 0.15 + 0.06 * h, 0.62 + 0.2 * h);
      noise(c, o, t, 0.07, 0.6, 'bandpass', 760 * p, 520 * p, 2.4);
      tone(c, o, t + 0.002, 'triangle', 390 * p, 270 * p, 0.06, 0.22);
      noise(c, o, t, 0.02, 0.25, 'highpass', 2400, 0, 0.7);
    },
    daggers(c, o, t, h, p) { // 双匕：连续短促的嗒嗒声
      for (let i = 0; i < 2 + h; i++) {
        const ti = t + i * 0.036;
        noise(c, o, ti, 0.018, 0.55, 'highpass', 3600 * p, 0, 0.8);
        tone(c, o, ti, 'sine', 3650 * p * (1 + i * 0.06), 3500 * p, 0.03, 0.12);
      }
      tone(c, o, t, 'sine', 320 * p, 170 * p, 0.05, 0.22);
    },
    hammer(c, o, t, h, p) { // 锤：低沉的轰响 + 碎裂
      tone(c, o, t, 'sine', 92 * p, 34 * p, 0.48 + 0.15 * h, 0.95);
      tone(c, o, t, 'triangle', 58 * p, 30 * p, 0.34, 0.4);
      noise(c, o, t, 0.22 + 0.06 * h, 0.5, 'lowpass', 1500 * p, 500 * p, 0.9, true);
      noise(c, o, t + 0.006, 0.08, 0.35, 'bandpass', 2600 * p, 1800 * p, 0.9);
    },
    fists(c, o, t, h, p) { // 拳：结实的肉击
      tone(c, o, t, 'sine', 155 * p, 55 * p, 0.13 + 0.05 * h, 0.85);
      noise(c, o, t, 0.09 + 0.03 * h, 0.6, 'lowpass', 950 * p, 400 * p, 0.8);
      noise(c, o, t, 0.025, 0.35, 'bandpass', 2200 * p, 0, 1.0);
    },
  };
  function impact(w, heavy, amp) {
    const c = audioReady(); if (!c) return;
    const t = c.currentTime;
    if (t - S.lastImpactAt < 0.03) return; // 横扫同时打中多人时不叠成一团
    S.lastImpactAt = t;
    const fn = IMPACT[w] || IMPACT.sword;
    AMP = amp * (heavy ? 1.25 : 1);
    const p = (0.94 + Math.random() * 0.12) * (heavy ? 0.88 : 1);
    try { fn(c, bus, t + 0.005, heavy ? 1 : 0, p); } catch (e) { /* */ }
    AMP = 1;
  }
  function bell() { // 弹反：清亮的高音钟
    const c = audioReady(); if (!c) return;
    const t = c.currentTime + 0.005, f = 1318.5;
    AMP = 1;
    const parts = [[1, 1, 1.0], [2.0, 0.5, 0.7], [2.76, 0.38, 0.55], [5.4, 0.2, 0.3], [8.93, 0.1, 0.18]];
    try {
      for (const [r, a, d] of parts) tone(c, bus, t, 'sine', f * r, f * r, d, 0.24 * a);
      noise(c, bus, t, 0.015, 0.3, 'highpass', 6500, 0, 0.7);
    } catch (e) { /* */ }
  }
  function pentaFreq(base, k) { return base * Math.pow(2, (PENTA[k % 5] + 12 * Math.floor(k / 5)) / 12); }
  function chime(tier) { // 连斩：五声音阶上行琶音，层级越高音越多越高
    const c = audioReady(); if (!c) return;
    const t = c.currentTime + 0.01, base = 523.25;
    const n = 4 + tier;
    AMP = 1;
    try {
      for (let i = 0; i < n; i++) {
        const f = pentaFreq(base, tier + i), ti = t + i * 0.07;
        tone(c, bus, ti, 'sine', f, f, 0.55, 0.16, 0.003);
        tone(c, bus, ti, 'triangle', f * 2, f * 2, 0.25, 0.05, 0.003);
      }
      if (tier >= 3) {
        const te = t + n * 0.07;
        for (let k = 0; k < 3; k++) { const f = pentaFreq(base, tier + n - 1 - k * 2); tone(c, bus, te, 'sine', f, f, 1.2, 0.1, 0.004); }
        tone(c, bus, te, 'sine', 98, 92, 1.4, 0.32, 0.004);
        tone(c, bus, te, 'sine', 235, 228, 0.9, 0.1, 0.004);
      }
    } catch (e) { /* */ }
  }

  // ------------------------------------------------------------------ 效果
  const canSlow = () => G.running && G.mode !== 'online' && G.mode !== 'attract';
  function killCam(vic) {
    const t = now();
    const id = vic ? (vic.id != null ? vic.id : vic) : null;
    if (id !== null && id === S.lastKillId && t - S.lastKillAt < 1.2) return; // death 与 hit 各报一次，只演一次
    S.lastKillId = id; S.lastKillAt = t;
    try { api.rig.kick(8); } catch (e) { /* */ }
    showKill();
    flash('#ffe6c8', 0.3, 0.09);
    if (canSlow() && t - S.lastSlowAt > SLOW_COOLDOWN) { S.slowT = 0; S.lastSlowAt = t; }
  }
  function showMilestone(i) {
    const d = ensureDom(); if (!d) return;
    const m = MILESTONES[i];
    try {
      d.ms.className = 'jz-ms';
      d.ms.textContent = m.text;
      void d.ms.offsetWidth; // 重新触发动画
      d.ms.className = 'jz-ms on ' + m.cls;
    } catch (e) { /* */ }
    chime(i);
  }
  function checkCombo() {
    const p = G.player;
    const c = p ? (p.combo | 0) : 0;
    const prev = S.lastCombo;
    S.lastCombo = c;
    if (c <= prev) return;
    let hit = -1;
    for (let i = 0; i < MILESTONES.length; i++) if (prev < MILESTONES[i].n && c >= MILESTONES[i].n) hit = i;
    if (hit >= 0) showMilestone(hit);
  }
  function audibleAmp(att, vic, pos) {
    const p = G.player;
    if (p && (att === p || vic === p)) return 1;
    const cam = api.camera;
    if (!cam || !pos) return 0;
    const d = cam.position.distanceTo(pos);
    return d > HEAR_DIST ? 0 : 0.35 + 0.55 * (1 - d / HEAR_DIST);
  }
  function reset() {
    hideAll();
    S.slowT = -1; S.freezeT = 0; S.lastCombo = 0; S.lastKillId = null;
    if (dom) dom.ms.className = 'jz-ms';
  }

  try { ensureDom(); } catch (e) { /* */ }

  // ------------------------------------------------------------------ 钩子
  return {
    matchStart() { try { reset(); } catch (e) { /* */ } },

    hit(att, vic, info, r, pos) {
      try {
        if (!r || !G.running || G.mode === 'attract') return;
        info = info || {};
        const p = G.player;
        const involved = !!p && (att === p || vic === p);
        const knockHeavy = !!info.knock && info.knock !== 'light';
        const w = info.weapon || (att && att.weapon) || 'sword';
        if (r.type === 'hit' || r.type === 'guardBreak') {
          const gb = r.type === 'guardBreak';
          const amp = audibleAmp(att, vic, pos);
          if (amp > 0) impact(w, knockHeavy || gb || !!info.special, amp * (info.special ? 1.3 : gb ? 1.15 : 1));
          if (involved) {
            if (knockHeavy || gb || info.special) {
              flash('#ffffff', info.special ? 0.4 : gb ? 0.36 : 0.26, 0.06);
              api.rig.kick(4);
            }
            if (knockHeavy && (w === 'hammer' || w === 'blade')) api.rig.shake(0.18, 0.2);
            if (r.killed) killCam(vic);
          }
        } else if (r.type === 'parry' && involved) {
          if (canSlow()) S.freezeT = FREEZE_T;
          if (pos) api.fx.ring(pos, 1.2, 0xfff0c0);
          bell();
        }
      } catch (e) { /* */ }
    },

    death(f, killer) {
      try {
        if (G.mode === 'attract') return;
        const p = G.player;
        if (p && (killer === p || f === p)) killCam(f);
      } catch (e) { /* */ }
    },

    timeScale(realDt) {
      try {
        // main 本帧是否乘过 0.35：它在 G.slowT > 0 时先减 realDt 再调用本钩子，所以要和上一帧的值比较
        const ms = typeof G.slowT === 'number' ? G.slowT : 0;
        const mainSlow = ms > 0 || (ms > -realDt && ms < S.prevMainSlowT);
        S.prevMainSlowT = ms;
        if (!G.running || G.mode === 'attract') { S.slowT = -1; S.freezeT = 0; return undefined; }
        if (G.paused) return undefined;
        let s = 1;
        if (S.freezeT > 0) { S.freezeT -= realDt; s = FREEZE_SCALE; }
        if (S.slowT >= 0) {
          const t = S.slowT;
          let k = 1;
          if (t < SLOW_HOLD) k = SLOW_SCALE;
          else if (t < SLOW_HOLD + SLOW_EASE) { const u = (t - SLOW_HOLD) / SLOW_EASE; k = SLOW_SCALE + (1 - SLOW_SCALE) * u * u * (3 - 2 * u); }
          S.slowT = t < SLOW_HOLD + SLOW_EASE ? t + realDt : -1;
          if (k < s) s = k;
        }
        if (s >= 0.999 || G.mode === 'online') return undefined;
        // main 的终结慢动作已经乘了 0.35：取两者较慢的一个，不叠乘
        if (mainSlow) s = Math.min(1, s / MAIN_SLOW);
        return s;
      } catch (e) { return undefined; }
    },

    afterFrame(realDt) {
      try {
        if (!G.running || G.mode === 'attract') {
          if (S.flashVis || S.killVis) hideAll();
          S.lastCombo = 0;
          return;
        }
        if (!dom) return;
        if (S.flashVis) {
          if (S.flashT > 0) { dom.flash.style.opacity = (S.flashPeak * clamp01(S.flashT / S.flashDur)).toFixed(3); S.flashT -= realDt; }
          else { hideEl(dom.flash); S.flashVis = false; }
        }
        if (S.killVis) {
          const t = S.killT;
          const o = t < KILL_HOLD ? 1 : 1 - (t - KILL_HOLD) / KILL_FADE;
          if (o <= 0) { hideEl(dom.kill); S.killVis = false; S.killT = -1; }
          else { dom.kill.style.opacity = o.toFixed(3); S.killT = t + realDt; }
        }
        checkCombo();
      } catch (e) { /* */ }
    },
  };
}
