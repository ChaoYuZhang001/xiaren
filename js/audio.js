// 合成音效与生成式背景音乐（WebAudio，无外部音频文件）。
// 音乐：D 宫五声音阶，古筝式拨弦（预渲染 Karplus-Strong）、低音鼓、持续低音，前瞻调度。

const SCALE = [0, 2, 4, 7, 9];          // 五声音阶（宫 商 角 徵 羽）
const D2 = 73.4162;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// 音阶序号 n（0 = D2，每 5 个一个八度）→ 频率
function degFreq(n) {
  const oct = Math.floor(n / 5), d = ((n % 5) + 5) % 5;
  return D2 * Math.pow(2, (oct * 12 + SCALE[d]) / 12);
}

export function createAudio() {
  let ctx = null;
  let master, comp, sfxBus, musicBus, pluckBus, revIn, sfxRev, musicRev, shaper;
  let noiseBuf = null;
  let plucks = null;           // { [oct]: [ {buf, fix} x5 ] }，oct = 1 / 2 / 3（音阶序号 n 的八度：floor(n/5)）
  let volume = 0.8;
  let musicWanted = false;
  const lastPlay = new Map();
  const recent = [];

  // ------------------------------------------------------------------------
  // 初始化
  // ------------------------------------------------------------------------
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return null; }

    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(comp);
    comp.connect(ctx.destination);

    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(master);

    // 混响（程序生成脉冲响应）
    const rev = ctx.createConvolver();
    rev.buffer = makeIR(2.3);
    revIn = ctx.createGain(); revIn.gain.value = 1;
    const revOut = ctx.createGain(); revOut.gain.value = 0.55;
    revIn.connect(rev); rev.connect(revOut); revOut.connect(master);
    sfxRev = ctx.createGain(); sfxRev.gain.value = 0.22; sfxRev.connect(revIn);
    musicRev = ctx.createGain(); musicRev.gain.value = 0.42; musicRev.connect(revIn);
    sfxBus.connect(sfxRev);
    musicBus.connect(musicRev);

    // 拨弦音色：琴身共鸣 + 柔化高频
    const body = ctx.createBiquadFilter();
    body.type = 'peaking'; body.frequency.value = 280; body.Q.value = 1.1; body.gain.value = 3;
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = 4500; shelf.gain.value = -5;
    pluckBus = ctx.createGain(); pluckBus.gain.value = 1;
    pluckBus.connect(body); body.connect(shelf); shelf.connect(musicBus);

    // 白噪声
    const sr = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, sr * 2, sr);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // 失真曲线（重击、绝招）
    shaper = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      shaper[i] = Math.tanh(x * 3) / Math.tanh(3);
    }

    renderPlucks();
    return ctx;
  }

  function makeIR(dur) {
    const sr = ctx.sampleRate, len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        const a = 0.08 + 0.85 * k;                  // 越往后越暗
        lp += (Math.random() * 2 - 1 - lp) * (1 - a);
        const pre = i < sr * 0.012 ? 0 : 1;         // 预延迟
        d[i] = lp * Math.pow(1 - k, 2.6) * pre * 0.9;
      }
    }
    return buf;
  }

  // Karplus-Strong 预渲染（每个音阶音一个缓冲，播放时用 playbackRate 移八度）
  function renderPluck(freq, dur) {
    const sr = ctx.sampleRate;
    const N = Math.floor(sr * dur);
    const L = Math.max(2, Math.round(sr / freq - 0.5));
    const actual = sr / (L + 0.5);
    const line = new Float32Array(L);
    // 初始激励：低通噪声 + 少量三角形（拨片位置感）
    let lp = 0;
    const bright = Math.min(0.85, 0.35 + freq / 1400);
    for (let i = 0; i < L; i++) {
      lp += (Math.random() * 2 - 1 - lp) * bright;
      const tri = 1 - Math.abs((i / L) * 2 - 1) * 2;
      line[i] = lp * 0.8 + tri * 0.35;
    }
    let mean = 0;
    for (let i = 0; i < L; i++) mean += line[i];
    mean /= L;
    for (let i = 0; i < L; i++) line[i] -= mean;
    const T60 = Math.min(3.6, Math.max(1.1, 3.2 * Math.pow(220 / freq, 0.4)));
    const rho = Math.pow(0.001, 1 / (actual * T60));
    const raw = new Float32Array(N);
    let idx = 0;
    for (let i = 0; i < N; i++) {
      const a = line[idx], nx = idx + 1 === L ? 0 : idx + 1;
      raw[i] = a;
      line[idx] = rho * (0.5 * (a + line[nx]));
      idx = nx;
    }
    // 拨弦位置梳状滤波 → 古筝的"空"音色
    const buf = ctx.createBuffer(1, N, sr);
    const out = buf.getChannelData(0);
    const P = Math.max(1, Math.round(L * 0.17));
    let peak = 0;
    for (let i = 0; i < N; i++) {
      const v = raw[i] - 0.55 * (i >= P ? raw[i - P] : 0);
      out[i] = v;
      const av = v < 0 ? -v : v;
      if (av > peak) peak = av;
    }
    const norm = peak > 0 ? 0.85 / peak : 1;
    const fade = Math.floor(sr * 0.06);
    for (let i = 0; i < N; i++) {
      let g = norm;
      if (i > N - fade) g *= (N - i) / fade;
      if (i < 24) g *= i / 24;
      out[i] *= g;
    }
    return { buf, fix: freq / actual };
  }

  function renderPlucks() {
    plucks = { 1: [], 2: [], 3: [] };
    for (let d = 0; d < 5; d++) {
      plucks[1].push(renderPluck(degFreq(5 + d), 3.2));    // D3 八度
      plucks[2].push(renderPluck(degFreq(10 + d), 2.6));   // D4 八度
      plucks[3].push(renderPluck(degFreq(15 + d), 2.0));   // D5 八度
    }
  }

  // ------------------------------------------------------------------------
  // 基础构件
  // ------------------------------------------------------------------------
  function G(v = 1) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function F(type, f, Q = 0.707) {
    const b = ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = Q;
    return b;
  }
  function O(type, f, t, stop) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f, t);
    o.start(t); o.stop(stop);
    return o;
  }
  function Nz(t, dur) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.02);
    return s;
  }
  function Sh() {
    const w = ctx.createWaveShaper();
    w.curve = shaper;
    w.oversample = '2x';
    return w;
  }
  // 包络：起音 a 秒到 peak，再指数衰减 d 秒
  function env(param, t, a, peak, d) {
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function chain(...nodes) {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }
  function sweep(param, t, pts) {   // pts: [[dt, value], ...]，指数过渡
    param.setValueAtTime(pts[0][1], t + pts[0][0]);
    for (let i = 1; i < pts.length; i++) param.exponentialRampToValueAtTime(pts[i][1], t + pts[i][0]);
  }

  // 正弦分音（钟、锣、金属）
  function partials(t, out, base, list, opts = {}) {
    const { attack = 0.002, bend = 0 } = opts;
    for (const [ratio, amp, dec] of list) {
      const f = base * ratio;
      if (f > 18000) continue;
      const o = O('sine', f * (1 + bend), t, t + attack + dec + 0.05);
      if (bend) o.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.6, dec));
      const g = G(0);
      env(g.gain, t, attack, amp, dec);
      chain(o, g, out);
    }
  }

  // 噪声块：滤波类型/频率/包络
  function noiseHit(t, out, type, f, Q, a, peak, d, fTo) {
    const n = Nz(t, a + d);
    const fl = F(type, f, Q);
    if (fTo) fl.frequency.exponentialRampToValueAtTime(fTo, t + a + d);
    const g = G(0);
    env(g.gain, t, a, peak, d);
    chain(n, fl, g, out);
    return g;
  }

  // 低频"咚"：正弦从 f0 降到 f1
  function thump(t, out, f0, f1, fall, peak, d, dist = false) {
    const o = O('sine', f0, t, t + d + 0.05);
    o.frequency.exponentialRampToValueAtTime(f1, t + fall);
    const g = G(0);
    env(g.gain, t, 0.003, peak, d);
    if (dist) chain(o, Sh(), g, out); else chain(o, g, out);
  }

  // 拨弦：n 为音阶序号（0 = D2）
  function pluckAt(t, n, vol, dest, o = {}) {
    if (!plucks) return null;
    const oct = Math.floor(n / 5), d = ((n % 5) + 5) % 5;
    const bank = oct <= 1 ? 1 : oct >= 3 ? 3 : 2;
    const src = plucks[bank][d];
    const rate = Math.pow(2, oct - bank);
    const s = ctx.createBufferSource();
    s.buffer = src.buf;
    const r = rate * src.fix * (o.detune ? Math.pow(2, o.detune / 1200) : 1);
    s.playbackRate.setValueAtTime(r, t);
    if (o.bend) {   // 按音：拨后上滑大二度再回落
      s.playbackRate.setValueAtTime(r, t + 0.12);
      s.playbackRate.linearRampToValueAtTime(r * 1.1225, t + 0.3);
      s.playbackRate.setValueAtTime(r * 1.1225, t + 0.55);
      s.playbackRate.linearRampToValueAtTime(r, t + 0.75);
    } else if (o.slideUp) { // 从下方滑入
      s.playbackRate.setValueAtTime(r / 1.1225, t);
      s.playbackRate.linearRampToValueAtTime(r, t + 0.09);
    }
    let lfo = null;
    if (o.vib) {    // 揉弦
      lfo = ctx.createOscillator();
      lfo.frequency.value = rnd(4.8, 5.8);
      const lg = G(0);
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(r * 0.012, t + 0.45);
      lfo.connect(lg); lg.connect(s.playbackRate);
      lfo.start(t); lfo.stop(t + 2.8);
    }
    const g = G(vol);
    if (o.cut) {
      g.gain.setValueAtTime(vol, t + o.cut);
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.cut + 0.25);
    }
    s.connect(g); g.connect(dest);
    s.start(t);
    const len = src.buf.duration / r;
    s.stop(t + Math.min(len, o.cut ? o.cut + 0.3 : len));
    return s;
  }

  // ------------------------------------------------------------------------
  // 音效
  // ------------------------------------------------------------------------
  const SFX = {
    swing(t, out, p, rv) {
      const dur = 0.24 / Math.sqrt(p);
      const n = Nz(t, dur + 0.05);
      const bp = F('bandpass', 550 * p, 1.6);
      sweep(bp.frequency, t, [[0, 550 * p], [dur * 0.4, 2600 * p], [dur, 900 * p]]);
      const g = G(0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.75, t + dur * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      chain(n, bp, g, out);
      // 刃风嘶声
      const hp = F('highpass', 4200 * p, 0.7);
      const g2 = G(0);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.12, t + dur * 0.4);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.9);
      chain(n, hp, g2, out);
    },
    swingHeavy(t, out, p, rv) {
      const dur = 0.42 / Math.sqrt(p);
      const n = Nz(t, dur + 0.05);
      const bp = F('bandpass', 260 * p, 1.1);
      sweep(bp.frequency, t, [[0, 260 * p], [dur * 0.45, 1500 * p], [dur, 320 * p]]);
      const g = G(0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.95, t + dur * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      chain(n, bp, g, out);
      const o = O('sine', 95 * p, t, t + dur + 0.05);
      o.frequency.exponentialRampToValueAtTime(55 * p, t + dur);
      const g2 = G(0);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.35, t + dur * 0.45);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      chain(o, g2, out);
    },
    hit(t, out, p, rv) {
      thump(t, out, 165 * p, 48 * p, 0.12, 0.9, 0.17);
      const tri = O('triangle', 320 * p, t, t + 0.08);
      tri.frequency.exponentialRampToValueAtTime(110 * p, t + 0.05);
      const tg = G(0); env(tg.gain, t, 0.002, 0.35, 0.06); chain(tri, tg, out);
      noiseHit(t, out, 'highpass', 1800 * p, 0.7, 0.001, 0.55, 0.055);
      noiseHit(t, out, 'bandpass', 950 * p, 1, 0.002, 0.5, 0.1);
    },
    hitHeavy(t, out, p, rv) {
      thump(t, out, 130 * p, 36 * p, 0.25, 0.95, 0.38, true);
      thump(t, out, 62 * p, 28 * p, 0.5, 0.75, 0.7);
      noiseHit(t, out, 'highpass', 1500 * p, 0.7, 0.001, 0.8, 0.09);
      noiseHit(t, out, 'bandpass', 700 * p, 0.9, 0.002, 0.7, 0.16);
      noiseHit(t, rv, 'lowpass', 2500 * p, 0.7, 0.002, 0.45, 0.35, 300);
    },
    block(t, out, p, rv) {
      const base = 480 * p * rnd(0.97, 1.03);
      partials(t, out, base, [
        [1, 0.26, 0.6], [2.03, 0.12, 0.5], [2.76, 0.16, 0.45], [5.4, 0.1, 0.3],
        [8.93, 0.06, 0.2], [13.34, 0.04, 0.12],
      ]);
      partials(t, rv, base, [[1, 0.12, 0.9], [2.76, 0.08, 0.6]]);
      noiseHit(t, out, 'highpass', 3000, 0.7, 0.001, 0.5, 0.025);
      noiseHit(t, out, 'bandpass', 2500 * p, 2, 0.001, 0.35, 0.08);
      thump(t, out, 140 * p, 70 * p, 0.05, 0.3, 0.07);
    },
    parry(t, out, p, rv) {
      const base = 1250 * p;
      partials(t, out, base, [
        [1, 0.24, 1.4], [2.0, 0.12, 1.0], [2.99, 0.09, 0.7], [4.2, 0.06, 0.5], [5.43, 0.04, 0.35],
      ]);
      partials(t, rv, base, [[1, 0.2, 1.8], [2.0, 0.1, 1.2]]);
      noiseHit(t, out, 'bandpass', 3000 * p, 1.5, 0.004, 0.4, 0.16, 8000 * p);
      noiseHit(t, out, 'highpass', 5000, 0.7, 0.001, 0.4, 0.02);
      // 弹开时轻微上扬
      const o = O('triangle', 620 * p, t, t + 0.2);
      o.frequency.exponentialRampToValueAtTime(1240 * p, t + 0.12);
      const g = G(0); env(g.gain, t, 0.004, 0.12, 0.15); chain(o, g, out);
    },
    guardBreak(t, out, p, rv) {
      const n = Nz(t, 0.85);
      const lp = F('lowpass', 6000 * p, 0.8);
      lp.frequency.exponentialRampToValueAtTime(250, t + 0.75);
      const g = G(0); env(g.gain, t, 0.002, 0.85, 0.8);
      chain(n, Sh(), lp, g, out);
      partials(t, out, 330 * p, [
        [1, 0.18, 0.35], [2.31, 0.12, 0.28], [3.9, 0.09, 0.2], [6.1, 0.06, 0.14], [1.06, 0.12, 0.3],
      ]);
      thump(t, out, 120 * p, 38 * p, 0.25, 0.9, 0.4, true);
      // 碎裂声
      for (let i = 0; i < 6; i++) {
        noiseHit(t + rnd(0.01, 0.18), out, 'bandpass', rnd(2000, 6500) * p, 6, 0.001, rnd(0.15, 0.3), rnd(0.03, 0.07));
      }
      noiseHit(t, rv, 'lowpass', 3000, 0.7, 0.002, 0.6, 0.6, 400);
    },
    step(t, out, p, rv) {
      noiseHit(t, out, 'bandpass', 380 * p, 0.9, 0.004, 0.22, 0.06);
      noiseHit(t + 0.012, out, 'lowpass', 900 * p, 0.7, 0.003, 0.12, 0.05);
    },
    jump(t, out, p, rv) {
      noiseHit(t, out, 'bandpass', 400 * p, 1.2, 0.03, 0.32, 0.16, 1500 * p);
      const o = O('sine', 160 * p, t, t + 0.12);
      o.frequency.exponentialRampToValueAtTime(240 * p, t + 0.08);
      const g = G(0); env(g.gain, t, 0.005, 0.18, 0.08); chain(o, g, out);
    },
    land(t, out, p, rv) {
      thump(t, out, 115 * p, 40 * p, 0.12, 0.7, 0.2);
      noiseHit(t, out, 'lowpass', 900 * p, 0.7, 0.003, 0.4, 0.14);
      noiseHit(t + 0.015, out, 'bandpass', 2200 * p, 0.8, 0.002, 0.08, 0.08);
    },
    dodge(t, out, p, rv) {
      const dur = 0.32;
      const n = Nz(t, dur + 0.05);
      const bp = F('bandpass', 500 * p, 1.2);
      sweep(bp.frequency, t, [[0, 500 * p], [dur * 0.4, 2000 * p], [dur, 700 * p]]);
      const g = G(0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.55, t + dur * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      // 衣袂翻飞：幅度调制
      const am = G(0.65);
      const lfo = O('sine', 26, t, t + dur + 0.05);
      const lg = G(0.35);
      lfo.connect(lg); lg.connect(am.gain);
      chain(n, bp, am, g, out);
      noiseHit(t + 0.24, out, 'lowpass', 320 * p, 0.7, 0.01, 0.35, 0.1);
    },
    special(t, out, p, rv) {
      const rise = 0.72;
      const lp = F('lowpass', 300, 2);
      lp.frequency.setValueAtTime(300, t);
      lp.frequency.exponentialRampToValueAtTime(4200, t + rise);
      const g = G(0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32, t + rise);
      g.gain.exponentialRampToValueAtTime(0.0001, t + rise + 0.08);
      for (const [type, f, det] of [['sawtooth', 110, 0], ['sawtooth', 110, 0.008], ['square', 55, 0]]) {
        const o = O(type, f * p * (1 + det), t, t + rise + 0.12);
        o.frequency.exponentialRampToValueAtTime(f * 4 * p * (1 + det), t + rise);
        chain(o, lp);
      }
      chain(lp, g, out);
      noiseHit(t, out, 'bandpass', 400, 1.5, rise, 0.35, 0.06, 5000);
      // 爆发
      const tb = t + rise;
      thump(tb, out, 95 * p, 24 * p, 0.7, 1.0, 1.0, true);
      noiseHit(tb, out, 'lowpass', 3500, 0.7, 0.002, 0.9, 0.8, 180);
      noiseHit(tb, out, 'highpass', 2500, 0.7, 0.001, 0.5, 0.08);
      partials(tb, rv, 140 * p, [[1, 0.25, 2.0], [1.52, 0.14, 1.6], [2.48, 0.1, 1.2], [3.53, 0.06, 0.8]]);
      noiseHit(tb, rv, 'lowpass', 2000, 0.7, 0.002, 0.8, 1.2, 200);
    },
    qiFull(t, out, p, rv) {
      const bell = [[1, 0.2, 1.3], [2.0, 0.07, 0.8], [3.0, 0.03, 0.5], [4.07, 0.03, 0.4]];
      partials(t, out, degFreq(18) * p, bell);                 // A5
      partials(t + 0.09, out, degFreq(20) * p, bell);          // D6
      partials(t + 0.09, rv, degFreq(20) * p, [[1, 0.15, 1.8]]);
      if (plucks) pluckAt(t + 0.18, 22, 0.3, out);              // F#6 拨弦点缀
      noiseHit(t, out, 'highpass', 7000, 0.7, 0.05, 0.08, 0.5);
    },
    death(t, out, p, rv) {
      const o = O('triangle', 330 * p, t, t + 1.1);
      o.frequency.exponentialRampToValueAtTime(105 * p, t + 0.95);
      const lp = F('lowpass', 1400, 0.8);
      lp.frequency.exponentialRampToValueAtTime(300, t + 1.0);
      const g = G(0); env(g.gain, t, 0.02, 0.32, 1.0);
      chain(o, lp, g, out);
      thump(t + 0.04, out, 90 * p, 32 * p, 0.3, 0.8, 0.45);
      noiseHit(t, out, 'lowpass', 900, 0.7, 0.05, 0.16, 0.5);
      partials(t + 0.05, rv, 98 * p, [[1, 0.18, 2.2], [2.01, 0.08, 1.5], [2.98, 0.04, 1.0]]);
    },
    pickup(t, out, p, rv) {
      noiseHit(t, out, 'highpass', 5000, 0.7, 0.01, 0.2, 0.12);
      const bell = [[1, 0.16, 0.35], [2.76, 0.05, 0.2]];
      partials(t, out, 784 * p, bell);
      partials(t + 0.07, out, 1175 * p, bell);
      partials(t + 0.07, rv, 1175 * p, [[1, 0.08, 0.6]]);
    },
    ui(t, out, p, rv) {
      const o = O('triangle', 1100 * p, t, t + 0.06);
      o.frequency.exponentialRampToValueAtTime(800 * p, t + 0.04);
      const g = G(0); env(g.gain, t, 0.001, 0.22, 0.045); chain(o, g, out);
      noiseHit(t, out, 'highpass', 4000, 0.7, 0.001, 0.12, 0.012);
    },
    ko(t, out, p, rv) {
      const base = 98 * p;
      partials(t, out, base, [
        [1, 0.3, 3.5], [1.52, 0.18, 2.8], [2.01, 0.16, 2.6], [2.48, 0.12, 2.0],
        [2.98, 0.08, 1.6], [3.53, 0.06, 1.3], [4.3, 0.04, 1.0], [5.6, 0.03, 0.7],
      ], { bend: 0.012 });
      partials(t, rv, base, [[1, 0.25, 4.0], [2.01, 0.12, 3.0], [2.98, 0.06, 2.0]]);
      // 锣声"开花"：高分音延后起振
      for (const [r, a] of [[6.8, 0.05], [8.2, 0.035], [5.05, 0.05]]) {
        const o = O('sine', base * r, t, t + 2.6);
        const g = G(0);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(a, t + rnd(0.4, 0.7));
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
        chain(o, g, out);
      }
      thump(t, out, 70 * p, 40 * p, 0.3, 0.6, 1.2);
      noiseHit(t, out, 'lowpass', 1500, 0.7, 0.002, 0.5, 0.18);
    },
    countdown(t, out, p, rv) {
      // 木鱼式提示音
      const f = 1050 * p;
      partials(t, out, f, [[1, 0.32, 0.13], [2.43, 0.1, 0.05], [0.5, 0.08, 0.08]]);
      noiseHit(t, out, 'bandpass', 2200 * p, 1.5, 0.001, 0.2, 0.015);
    },
    win(t, out, p, rv) {
      if (!plucks) { partials(t, out, 587 * p, [[1, 0.2, 1]]); return; }
      const run = [10, 11, 12, 13, 14, 15, 16, 17];       // D4 → F#5
      run.forEach((n, i) => pluckAt(t + i * 0.065, n, 0.38, out, { detune: rnd(-3, 3) }));
      const ts = t + 0.62;
      [15, 18, 20].forEach((n, i) => pluckAt(ts + i * 0.025, n, 0.45, out));   // 扫弦和音
      [5, 10].forEach((n) => pluckAt(ts, n, 0.5, out));
      pluckAt(ts + 0.55, 22, 0.42, out, { vib: true });                         // 揉弦长音
      pluckAt(ts + 0.55, 17, 0.3, out);
      daguHit(t, out, 0.6);
      daguHit(ts, out, 0.8);
      partials(ts, rv, 196 * p, [[1, 0.18, 2.5], [1.52, 0.1, 2.0], [2.01, 0.08, 1.8], [2.98, 0.04, 1.2]]);
      partials(ts, out, 196 * p, [[1, 0.12, 2.0], [2.01, 0.06, 1.4], [3.53, 0.03, 0.8]]);
    },
  };

  const NO_VARIANCE = new Set(['ui', 'countdown', 'ko', 'win', 'qiFull']);
  const MIN_GAP = { step: 0.06, hit: 0.025, hitHeavy: 0.04, block: 0.03, swing: 0.03, ui: 0.03 };

  function play(name, { vol = 1, pitch = 1 } = {}) {
    if (!ctx || ctx.state === 'closed') return;
    const fn = SFX[name];
    if (!fn) return;
    const now = ctx.currentTime;
    // 同名音效节流
    const gap = MIN_GAP[name] ?? 0.02;
    const last = lastPlay.get(name);
    if (last !== undefined && now - last < gap) return;
    // 全局密度限制
    while (recent.length && now - recent[0] > 0.12) recent.shift();
    if (recent.length > 22) return;
    recent.push(now);
    lastPlay.set(name, now);
    const v = Math.max(0, Math.min(3, Number(vol) || 0));
    if (v <= 0.001) return;
    let p = Math.max(0.25, Math.min(4, Number(pitch) || 1));
    if (!NO_VARIANCE.has(name)) p *= 1 + (Math.random() * 2 - 1) * 0.045;
    const out = G(v);
    out.connect(sfxBus);
    const rv = G(v);
    rv.connect(sfxRev);
    try {
      fn(now + 0.004, out, p, rv);
    } catch (e) {
      /* 忽略单次合成失败 */
    }
    // 播放结束后断开输出节点
    setTimeout(() => { try { out.disconnect(); rv.disconnect(); } catch (e) { /* */ } }, 7000);
  }

  // ------------------------------------------------------------------------
  // 打击乐（音乐与胜利音效共用）
  // ------------------------------------------------------------------------
  function daguHit(t, out, vol) {   // 大鼓
    const o = O('sine', 108, t, t + 0.7);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.28);
    const g = G(0); env(g.gain, t, 0.004, vol, 0.6);
    chain(o, g, out);
    const o2 = O('sine', 172, t, t + 0.2);
    o2.frequency.exponentialRampToValueAtTime(90, t + 0.1);
    const g2 = G(0); env(g2.gain, t, 0.002, vol * 0.35, 0.12);
    chain(o2, g2, out);
    noiseHit(t, out, 'lowpass', 320, 0.7, 0.002, vol * 0.5, 0.12);
  }
  function banHit(t, out, vol) {     // 拍板
    noiseHit(t, out, 'bandpass', 2300, 2.5, 0.001, vol, 0.035);
    const o = O('sine', 1750, t, t + 0.05);
    const g = G(0); env(g.gain, t, 0.001, vol * 0.5, 0.03);
    chain(o, g, out);
  }
  function bellHit(t, out, vol) {    // 碰铃
    const b = degFreq(25);
    for (const [r, a, d] of [[1, 1, 1.6], [2.76, 0.35, 0.8], [5.4, 0.15, 0.4]]) {
      const o = O('sine', b * r, t, t + d + 0.05);
      const g = G(0); env(g.gain, t, 0.002, vol * a, d);
      chain(o, g, out);
    }
  }

  // ------------------------------------------------------------------------
  // 生成式音乐
  // ------------------------------------------------------------------------
  const BPM = 76;
  const STEP = 60 / BPM / 4;     // 十六分音符
  const LOOKAHEAD = 0.18;
  const PROGS = [[0, 0, 3, 4], [0, 4, 3, 0], [4, 3, 0, 0], [0, 1, 3, 0], [3, 4, 1, 0], [0, 3, 0, 4]];
  const RHYTHMS = [
    'L.......x.x.b.......L.......x.x.',
    'x.x.L.......x.x.x...L...........',
    'L...x...L...x.x.b.......L.......',
    'x..xL.......x..xL.......xxx.L...',
    'b.......x.x.x.x.L...............',
    'L...............x.x.x.x.L.......',
    '................L.......x.x.....',
    'x.xxL...x.x.b...x.xxL...........',
  ].map((s) => s.padEnd(32, '.').slice(0, 32));

  const M = {
    running: false, timer: null, nextTime: 0, step: 0,
    prog: PROGS[0], phrase: 0, rhythm: RHYTHMS[0], cur: 13, intense: false,
    gliss: false, drone: null,
  };

  function newPhrase() {
    const idx = M.phrase % 4;
    if (idx === 0) {
      M.prog = pick(PROGS);
      M.intense = M.phrase === 0 ? false : !M.intense || Math.random() < 0.3;
    }
    M.rhythm = (!M.intense && Math.random() < 0.25) ? RHYTHMS[6] : pick(RHYTHMS);
    M.gliss = Math.random() < (M.intense ? 0.35 : 0.18);
  }

  function chordRoot() { return M.prog[M.phrase % 4]; }

  function nextMelodyNote(strong) {
    const root = chordRoot();
    let n = M.cur + pick([-2, -1, -1, 0, 1, 1, 2, -3, 3]);
    if (strong) {
      // 强拍偏向和弦音（根音或五度）
      let best = n, bd = 99;
      for (let k = 5; k <= 20; k++) {
        const d = k % 5;
        if (d !== root && d !== (root + 3) % 5) continue;
        const dist = Math.abs(k - n);
        if (dist < bd) { bd = dist; best = k; }
      }
      n = best;
    }
    if (n < 9) n = 9 + Math.abs(9 - n);
    if (n > 20) n = 20 - (n - 20);
    M.cur = n;
    return n;
  }

  function scheduleStep(s, t) {
    const inPhrase = s % 32, inBar = s % 16;
    if (inPhrase === 0) newPhrase();
    const root = chordRoot();

    // 旋律
    if (M.gliss && inPhrase === 26) {
      const top = Math.min(22, M.cur + 5 + ((Math.random() * 3) | 0));
      const len = 7;
      for (let i = 0; i < len; i++) {
        pluckAt(t + i * 0.042, top - (len - 1 - i), 0.14 + i * 0.03, pluckBus, { detune: rnd(-4, 4) });
      }
      M.cur = top;
      pluckAt(t + len * 0.042 + 0.02, top, 0.4, pluckBus, { vib: true });
    } else if (!(M.gliss && inPhrase > 26)) {
      const c = M.rhythm[inPhrase];
      if (c !== '.') {
        const strong = inBar % 8 === 0 || c === 'L';
        const n = nextMelodyNote(strong);
        const vol = (c === 'L' ? 0.46 : 0.34) * rnd(0.85, 1.05) * (M.intense ? 1.05 : 0.9);
        pluckAt(t + rnd(0, 0.008), n, vol, pluckBus, {
          vib: c === 'L' && Math.random() < 0.7,
          bend: c === 'b',
          slideUp: c === 'x' && Math.random() < 0.08,
          detune: rnd(-3, 3),
        });
        // 偶尔加八度双音
        if (c === 'L' && Math.random() < 0.3) pluckAt(t + 0.012, n - 5, vol * 0.45, pluckBus);
      }
    }

    // 低音
    if (inBar === 0) pluckAt(t, root, 0.55, pluckBus);
    else if (inBar === 8) pluckAt(t, Math.random() < 0.6 ? root + 3 : root + 5, 0.34, pluckBus);
    else if (inBar === 14 && Math.random() < 0.3) pluckAt(t, root + pick([2, 4]), 0.22, pluckBus);
    if (M.intense && (inBar === 4 || inBar === 12) && Math.random() < 0.45) {
      pluckAt(t, root + 5 + pick([0, 3]), 0.16, pluckBus, { cut: 0.12 });
    }

    // 打击乐
    const barInSection = Math.floor(s / 16) % 8;
    if (inBar === 0) daguHit(t, musicBus, M.intense ? 0.5 : 0.36);
    if (M.intense) {
      if (inBar === 6) daguHit(t, musicBus, 0.24);
      if (inBar === 10) daguHit(t, musicBus, 0.32);
      if (inBar === 4 || inBar === 12) banHit(t, musicBus, 0.1);
      if (barInSection === 7 && inBar >= 12) daguHit(t, musicBus, 0.18 + (inBar - 12) * 0.07);
    } else {
      if (inBar === 10 && Math.random() < 0.4) daguHit(t, musicBus, 0.22);
      if (inBar === 12 && Math.random() < 0.35) banHit(t, musicBus, 0.07);
    }
    if (inBar === 0 && barInSection % 4 === 0) bellHit(t + STEP * 0.02, musicRev, 0.05);

    if (inPhrase === 31) M.phrase++;
  }

  function tick() {
    if (!M.running || !ctx) return;
    const now = ctx.currentTime;
    if (M.nextTime < now - 0.05) M.nextTime = now + 0.05;   // 标签页被挂起后跳过积压
    while (M.nextTime < now + LOOKAHEAD) {
      try { scheduleStep(M.step, M.nextTime); } catch (e) { /* */ }
      // 轻微摇摆
      M.nextTime += STEP * (M.step % 2 === 0 ? 1.04 : 0.96);
      M.step++;
    }
  }

  function startDrone() {
    const t = ctx.currentTime;
    const g = G(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.055, t + 3);
    const lp = F('lowpass', 380, 0.7);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.06;
    const lfoG = G(160);
    lfo.connect(lfoG); lfoG.connect(lp.frequency);
    const trem = ctx.createOscillator(); trem.frequency.value = 0.13;
    const tremG = G(0.018);
    const tg = G(1);
    trem.connect(tremG); tremG.connect(tg.gain);
    const oscs = [lfo, trem];
    for (const [type, f, det, a] of [
      ['triangle', D2, 0, 0.9], ['triangle', D2 * 1.4983, 4, 0.55], ['sawtooth', D2 * 2, -3, 0.35], ['sine', D2 / 2, 0, 0.6],
    ]) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = f; o.detune.value = det;
      const og = G(a);
      o.connect(og); og.connect(lp);
      oscs.push(o);
    }
    chain(lp, tg, g, musicBus);
    for (const o of oscs) o.start(t);
    M.drone = { g, oscs };
  }

  function stopDrone() {
    if (!M.drone) return;
    const t = ctx.currentTime;
    const { g, oscs } = M.drone;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + 0.8);
    for (const o of oscs) { try { o.stop(t + 1); } catch (e) { /* */ } }
    M.drone = null;
  }

  function startMusic() {
    if (M.running || !ctx || !plucks) return;
    M.running = true;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setValueAtTime(musicBus.gain.value, t);
    musicBus.gain.linearRampToValueAtTime(0.55, t + 1.5);
    M.step = 0; M.phrase = 0; M.cur = 13;
    M.nextTime = t + 0.15;
    startDrone();
    tick();
    M.timer = setInterval(tick, 25);
  }

  function stopMusic() {
    if (!M.running) return;
    M.running = false;
    clearInterval(M.timer);
    M.timer = null;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setValueAtTime(musicBus.gain.value, t);
    musicBus.gain.linearRampToValueAtTime(0, t + 0.8);
    stopDrone();
  }

  // ------------------------------------------------------------------------
  // 公共接口
  // ------------------------------------------------------------------------
  function resume() {
    if (!ensure()) return Promise.resolve();
    let pr = Promise.resolve();
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      try { pr = ctx.resume(); } catch (e) { /* */ }
    }
    if (musicWanted && !M.running) startMusic();
    return pr;
  }

  function setMusic(on) {
    musicWanted = !!on;
    if (!ctx) return;          // 等待 resume()（首次用户手势）再启动
    if (musicWanted) startMusic(); else stopMusic();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (master) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(volume, t, 0.03);
    }
  }

  // 首次用户手势自动解锁（main 也可显式调用 resume()）
  if (typeof window !== 'undefined') {
    const unlock = () => {
      resume();
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  return {
    resume, play, setMusic, setVolume,
    get context() { return ctx; },
    // 录制宣传片用：返回一条混音后的音轨
    captureStream() {
      ensure();
      if (!ctx || !comp || !ctx.createMediaStreamDestination) return null;
      const dest = ctx.createMediaStreamDestination();
      comp.connect(dest);
      return dest.stream;
    },
  };
}
