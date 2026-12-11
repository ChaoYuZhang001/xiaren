// 环境音插件：纯 WebAudio 合成的地图环境层，无音频文件。
// 通用风声 + 每张地图的专属声音；事件音按帧累计时间调度，页面隐藏时不排。
// 节点直连 destination，不碰 audio.js 的音乐总线，两边自然叠加。

const MASTER = 0.3;      // 总音量 = settings.vol × 此值
const FADE_IN = 1.4;     // 新环境淡入（秒）
const FADE_OUT = 0.9;    // 旧环境淡出（秒）
const TREM = 0.72;       // 风声颤音的中心增益（LFO 在这上下摆）
const NORM = 0.25;       // 噪声缓冲归一化后的 RMS，下面的 level 都按它算

// 各图风声基调：level 增益、f 滤波中心（Hz）、rate LFO 频率、fmod 频率摆幅。
// level 是按实测滤波 RMS 反推的：0.8 音量下铺底约 -40 dBFS，比音乐低十来 dB，刚好垫在底下。
const WIND0 = { level: 1.06, f: 380, rate: 0.06, fmod: 150 };
const WIND = {
  temple: { level: 1.06, f: 380, rate: 0.05, fmod: 170 },
  bamboo: { level: 1.02, f: 330, rate: 0.07, fmod: 140 },
  snow: { level: 2.06, f: 200, rate: 0.035, fmod: 90 },
  town: { level: 0.75, f: 360, rate: 0.06, fmod: 130 },
};

export default function ambience(api) {
  const settings = api.settings || {};

  let ctx = null;        // 音频上下文（手势前 suspended，等它自己 running 再建节点）
  let master = null;     // 本插件总输出
  let noise = null;      // 2 秒循环噪声
  let lastG = -1;        // 上次写进 master 的音量，避免每帧重复排自动化
  let wantMap = null;    // worldChanged 报来的地图 id
  let curMap = null;     // 已经建好的地图 id
  let cur = null;        // 当前环境组
  let retryAt = 0;       // 建组失败后的退避时刻
  let retryN = 0;        // 连续失败次数
  const dying = [];      // 淡出中的旧组，到点再断开

  // ------------------------------------------------------------------ 基础
  // 2 秒循环噪声：首尾 60ms 交叉淡化，循环点不会咔嗒；最后归一到 RMS 0.25
  function makeNoise(c) {
    const sr = c.sampleRate;
    const n = Math.floor(sr * 2);
    const xf = Math.floor(sr * 0.06);
    const buf = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      const tmp = new Float32Array(n + xf);
      let lp = 0;
      for (let i = 0; i < tmp.length; i++) {
        // 轻微低通的白噪声：比纯白噪声柔和，还留着高频给竹叶和水声
        lp += (Math.random() * 2 - 1 - lp) * 0.85;
        tmp[i] = lp * 0.55;
      }
      // 尾部提前叠到开头，循环回到 0 时波形是接上的
      for (let i = 0; i < n; i++) d[i] = tmp[i];
      for (let i = 0; i < xf; i++) {
        const k = i / xf;
        d[i] = tmp[i] * k + tmp[n + i] * (1 - k);
      }
    }
    // 两声道一起算 RMS 再缩放，音量才好预测
    let s = 0;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) s += d[i] * d[i];
    }
    const g = s > 0 ? NORM / Math.sqrt(s / (n * 2)) : 1;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] *= g;
    }
    return buf;
  }

  // 包络：起音 a 秒到 peak，再指数衰减 d 秒（与 audio.js 同款）
  function env(param, t, a, peak, d) {
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  // 一次性音的节点包：记到所属组里，按放完的时刻整组断开。
  // 不依赖 onended（节点被 stop 或浏览器的时序差异都可能让它不触发），到点就扫掉。
  function pack(g) {
    const list = [];
    let endT = 0;
    const keep = (n) => { list.push(n); return n; };
    const G = (v) => { const n = ctx.createGain(); n.gain.value = v; return keep(n); };
    const F = (type, f, q) => {
      const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f;
      if (q != null) n.Q.value = q;
      return keep(n);
    };
    const O = (type, f) => { const n = ctx.createOscillator(); n.type = type; n.frequency.value = f; return keep(n); };
    const N = () => { const n = ctx.createBufferSource(); n.buffer = noise; return keep(n); };
    const pan = (p) => {
      if (!ctx.createStereoPanner) return null;
      const n = ctx.createStereoPanner(); n.pan.value = p; return keep(n);
    };
    // 起停一对，记下最晚结束的时刻
    const at = (node, t0, dur, off) => {
      try {
        if (off != null) node.start(t0, off, dur + 0.05); else node.start(t0);
        node.stop(t0 + dur + 0.05);
      } catch (e) { /* 已起过就跳过 */ }
      if (t0 + dur > endT) endT = t0 + dur;
      return node;
    };
    const end = () => {
      if (list.length) g.packs.push({ at: endT + 0.15, nodes: list });
    };
    return { G, F, O, N, pan, at, end };
  }

  // 常驻节点工具箱：源节点同时记进 nodes，拆组时才断得干净
  function kit(g) {
    const G = (v) => { const n = ctx.createGain(); n.gain.value = v; g.nodes.push(n); return n; };
    const F = (type, fr, q) => {
      const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = fr;
      if (q != null) n.Q.value = q;
      g.nodes.push(n); return n;
    };
    const Nz = () => {
      const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true;
      n._isNoise = true;
      g.srcs.push(n); g.nodes.push(n); return n;
    };
    const Osc = (type, fr) => {
      const n = ctx.createOscillator(); n.type = type; n.frequency.value = fr;
      g.srcs.push(n); g.nodes.push(n); return n;
    };
    return { G, F, Nz, Osc };
  }

  // 按累计帧时间排一个重复动作：到点调用 fn，再随机续上 min–max 秒
  function every(g, min, max, fn) {
    g.timers.push({ min, max, left: min + Math.random() * (max - min), fn });
  }

  // 一层风声：两层噪声 + 极慢 LFO，同时推音量与滤波频率
  function wind(g, k, o) {
    const { G, F, Nz, Osc } = k;
    const bus = G(o.level);
    const trem = G(TREM);
    const f1 = F(o.type || 'lowpass', o.f, o.q || 0.8);
    const f2 = F(o.type || 'lowpass', o.f * 1.5, o.q || 0.8);
    const n1 = Nz(), n2 = Nz();
    n1.connect(f1); n2.connect(f2);
    f1.connect(trem); f2.connect(trem);
    trem.connect(bus); bus.connect(g.out);
    // 0.03–0.08Hz，一个周期十几秒，听起来才像风而不是颤音
    const lfo = Osc('sine', o.rate || 0.06);
    const gAmp = G(o.vol != null ? o.vol : 0.2);
    const fAmp = G(o.fmod || o.f * 0.4);
    lfo.connect(gAmp); gAmp.connect(trem.gain);
    lfo.connect(fAmp); fAmp.connect(f1.frequency); fAmp.connect(f2.frequency);
    // 中心频率偶尔漂移；setTargetAtTime 慢慢过去，不跳变也就不会爆音
    every(g, 3, 9, (t) => {
      f1.frequency.setTargetAtTime(o.f * (0.7 + Math.random() * 0.6), t, 2.5);
      f2.frequency.setTargetAtTime(o.f * 1.5 * (0.7 + Math.random() * 0.6), t, 2.5);
    });
    return bus;
  }

  // ------------------------------------------------------------------ 一次性音
  // 古寺梵钟：正弦基频 + 几个衰减泛音；基频双音差 0.35%，出来缓慢的拍音
  function templeBell(g, t) {
    const p = pack(g);
    const base = 78 + Math.random() * 16;
    const parts = [
      [1, 0.130, 6.2], [1.0035, 0.069, 6.2],
      [2.02, 0.052, 4.0], [2.75, 0.030, 2.8], [4.08, 0.013, 1.5],
    ];
    for (const [r, a, d] of parts) {
      const o = p.O('sine', base * r);
      o.frequency.setValueAtTime(base * r, t);
      const gn = p.G(0);
      env(gn.gain, t, 0.006, a, d);
      o.connect(gn); gn.connect(g.out);
      p.at(o, t, d + 0.1);
    }
    // 木杵撞上去的一下闷响
    const n = p.N();
    const lp = p.F('lowpass', 640, 0.9);
    const ng = p.G(0);
    env(ng.gain, t, 0.002, 0.18, 0.09);
    n.connect(lp); lp.connect(ng); ng.connect(g.out);
    p.at(n, t, 0.14, Math.random() * 1.2);
    p.end();
  }

  // 檐铃：比梵钟高得多也短得多，随机偏向一侧
  function eaveBell(g, t) {
    const p = pack(g);
    const base = 1350 + Math.random() * 700;
    const pan = p.pan(Math.random() * 1.6 - 0.8);
    const out = p.G(1);
    if (pan) { out.connect(pan); pan.connect(g.out); } else out.connect(g.out);
    for (const [r, a, d] of [[1, 0.60, 1.5], [2.76, 0.20, 0.7], [5.4, 0.09, 0.35]]) {
      const o = p.O('sine', base * r);
      o.frequency.setValueAtTime(base * r, t);
      const gn = p.G(0);
      env(gn.gain, t, 0.002, 0.15 * a, d);
      o.connect(gn); gn.connect(out);
      p.at(o, t, d + 0.05);
    }
    p.end();
  }

  // 鸟叫：2–4 个短促滑音，声像随机；上滑与下坠交替
  function bird(g, t) {
    const p = pack(g);
    const pan = p.pan(Math.random() * 2 - 1);
    const out = p.G(1);
    if (pan) { out.connect(pan); pan.connect(g.out); } else out.connect(g.out);
    const n = 2 + ((Math.random() * 3) | 0);
    const base = 2200 + Math.random() * 1800;
    const up = Math.random() < 0.5;
    for (let i = 0; i < n; i++) {
      const t0 = t + i * (0.055 + Math.random() * 0.07);
      const f0 = base * (1 + (Math.random() - 0.5) * 0.16);
      const f1 = f0 * (up ? 1.3 + Math.random() * 0.35 : 0.66 - Math.random() * 0.14);
      const dur = 0.045 + Math.random() * 0.06;
      const o = p.O('sine', f0);
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      const gn = p.G(0);
      env(gn.gain, t0, 0.004, 0.13, dur + 0.02);
      o.connect(gn); gn.connect(out);
      p.at(o, t0, dur + 0.06);
    }
    p.end();
  }

  // 冰裂：极轻的高频碎裂 + 一点低频闷响
  function iceCrack(g, t) {
    const p = pack(g);
    const n = p.N();
    const hp = p.F('highpass', 2400 + Math.random() * 2200, 0.7);
    const ng = p.G(0);
    env(ng.gain, t, 0.003, 0.06, 0.18);
    n.connect(hp); hp.connect(ng); ng.connect(g.out);
    p.at(n, t, 0.24, Math.random() * 1.5);
    const o = p.O('sine', 220);
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.22);
    const og = p.G(0);
    env(og.gain, t, 0.004, 0.05, 0.25);
    o.connect(og); og.connect(g.out);
    p.at(o, t, 0.32);
    p.end();
  }

  // 更鼓：三下，越敲越轻
  function watchDrum(g, t) {
    for (let i = 0; i < 3; i++) {
      const t0 = t + i * 0.42;
      const p = pack(g);
      const o = p.O('sine', 118);
      o.frequency.setValueAtTime(118, t0);
      o.frequency.exponentialRampToValueAtTime(54, t0 + 0.26);
      const og = p.G(0);
      env(og.gain, t0, 0.004, 0.17 - i * 0.045, 0.6);
      o.connect(og); og.connect(g.out);
      p.at(o, t0, 0.7);
      const n = p.N();
      const lp = p.F('lowpass', 420, 0.8);
      const ng = p.G(0);
      env(ng.gain, t0, 0.002, 0.07 - i * 0.015, 0.12);
      n.connect(lp); lp.connect(ng); ng.connect(g.out);
      p.at(n, t0, 0.16, Math.random() * 1.5);
      p.end();
    }
  }

  // 犬吠：锯齿波急降 + 带通共振，两声
  function dogBark(g, t) {
    for (let i = 0; i < 2; i++) {
      const t0 = t + i * (0.19 + Math.random() * 0.06);
      const f0 = 300 - i * 24;
      const p = pack(g);
      const o = p.O('sawtooth', f0);
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.5, t0 + 0.13);
      const bp = p.F('bandpass', 950, 2.2);
      const gn = p.G(0);
      env(gn.gain, t0, 0.006, 0.18, 0.13);
      o.connect(bp); bp.connect(gn); gn.connect(g.out);
      p.at(o, t0, 0.2);
      p.end();
    }
  }

  // ------------------------------------------------------------------ 地图环境
  const BUILD = {
    temple(g, k) {
      every(g, 35, 60, (t) => templeBell(g, t));
      every(g, 18, 40, (t) => eaveBell(g, t));
    },
    bamboo(g, k) {
      // 竹叶沙沙：高频带通噪声，缓慢起伏
      const s = k.Nz();
      const bp = k.F('bandpass', 4600, 0.8);
      const gn = k.G(0.30);
      s.connect(bp); bp.connect(gn); gn.connect(g.out);
      every(g, 4, 9, (t) => {
        bp.frequency.setTargetAtTime(3200 + Math.random() * 3000, t, 1.6);
        gn.gain.setTargetAtTime(0.17 + Math.random() * 0.26, t, 1.8);
      });
      every(g, 2, 5, (t) => bird(g, t));
    },
    snow(g, k) {
      // 多一层窄带呼啸，盖在通用风声上，风雪才显得厚
      wind(g, k, { level: 1.29, f: 620, q: 3.2, type: 'bandpass', rate: 0.025, fmod: 260, vol: 0.4 });
      every(g, 18, 45, (t) => iceCrack(g, t));
    },
    town(g, k) {
      // 水声：带通噪声缓慢起伏
      const s = k.Nz();
      const bp = k.F('bandpass', 900, 1.2);
      const gn = k.G(0.75);
      s.connect(bp); bp.connect(gn); gn.connect(g.out);
      every(g, 5, 11, (t) => {
        bp.frequency.setTargetAtTime(620 + Math.random() * 900, t, 2.8);
        gn.gain.setTargetAtTime(0.53 + Math.random() * 0.44, t, 3.2);
      });
      every(g, 40, 85, (t) => (Math.random() < 0.55 ? watchDrum(g, t) : dogBark(g, t)));
    },
  };

  // ------------------------------------------------------------------ 组建环境
  function newGroup() {
    const g = { out: ctx.createGain(), nodes: [], srcs: [], timers: [], packs: [], deadAt: 0 };
    g.out.gain.value = 0;
    g.out.connect(master);
    g.nodes.push(g.out);
    return g;
  }

  function build(id) {
    const g = newGroup();
    const k = kit(g);
    try {
      wind(g, k, WIND[id] || WIND0);
      const fn = BUILD[id];
      if (fn) fn(g, k);
    } catch (e) {
      // 半成品直接拆掉，别留一堆没接上的节点
      for (const s of g.srcs) { try { s.stop(); } catch (e2) { /* 忽略 */ } }
      drop(g);
      throw e;
    }
    const t = ctx.currentTime;
    g.out.gain.setValueAtTime(0.0001, t);
    g.out.gain.linearRampToValueAtTime(1, t + FADE_IN);
    // 噪声源用不同的相位偏移起播，两层叠起来就听不出 2 秒的循环周期；
    // 振荡器不能带偏移（start 的第二个参数它会当成时间偏移）
    let ni = 0;
    for (let i = 0; i < g.srcs.length; i++) {
      const s = g.srcs[i];
      try {
        if (s._isNoise) s.start(t, ((ni++ * 0.37) + Math.random() * 0.5) % 1.9);
        else s.start(t);
      } catch (e) { /* 已起过就跳过 */ }
    }
    return g;
  }

  function fadeOut(g) {
    const t = ctx.currentTime;
    try {
      g.out.gain.cancelScheduledValues(t);
      g.out.gain.setValueAtTime(g.out.gain.value, t);
      g.out.gain.linearRampToValueAtTime(0.0001, t + FADE_OUT);
    } catch (e) { /* 忽略 */ }
    for (const s of g.srcs) { try { s.stop(t + FADE_OUT + 0.1); } catch (e) { /* 忽略 */ } }
    g.deadAt = t + FADE_OUT + 0.4;
    dying.push(g);
  }

  function drop(g) {
    // 还没到点的一次性音也一起断掉，组没了就不该再出声
    for (const pk of g.packs) for (const n of pk.nodes) { try { n.disconnect(); } catch (e) { /* 忽略 */ } }
    g.packs.length = 0;
    for (const n of g.nodes) { try { n.disconnect(); } catch (e) { /* 忽略 */ } }
  }

  // 一次性音自然播完后断开。不靠 onended：分音长短不一，最短的那个先到时会把长尾剪掉
  function sweepPacks(g, t) {
    for (let i = g.packs.length - 1; i >= 0; i--) {
      const pk = g.packs[i];
      if (t < pk.at) continue;
      g.packs.splice(i, 1);
      for (const n of pk.nodes) { try { n.disconnect(); } catch (e) { /* 忽略 */ } }
    }
  }

  // 总音量：settings.vol × 0.3；ambient 明确关掉时为 0
  function targetGain() {
    if (settings.ambient === false) return 0;
    const v = Number(settings.vol);
    const vol = Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0.8;
    return vol * MASTER;
  }

  // ------------------------------------------------------------------ 每帧
  function step(dt) {
    let c = null;
    try { c = api.audio && api.audio.context; } catch (e) { c = null; }
    // 手势前上下文还是 suspended：什么都不建，也不主动 resume
    if (!c || c.state !== 'running') return;
    if (c !== ctx) {
      // 换了上下文就全部重建（正常只有一次）；旧节点先停掉再断开，不留声
      for (const d of dying) drop(d);
      dying.length = 0;
      if (cur) { for (const s of cur.srcs) { try { s.stop(); } catch (e) { /* 忽略 */ } } drop(cur); }
      if (master) { try { master.disconnect(); } catch (e) { /* 忽略 */ } }
      ctx = c; master = null; noise = null;
      cur = null; curMap = null; lastG = -1;
    }
    if (!master) {
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      noise = makeNoise(ctx);
      lastG = -1;
    }
    const gv = targetGain();
    if (Math.abs(gv - lastG) > 1e-4) {
      lastG = gv;
      master.gain.setTargetAtTime(gv, ctx.currentTime, 0.2);
    }

    if (wantMap !== curMap || (!cur && retryN && ctx.currentTime >= retryAt)) {
      if (cur) { fadeOut(cur); cur = null; }
      curMap = wantMap;
      try {
        cur = build(wantMap);
        retryN = 0;
      } catch (e) {
        cur = null;
        // 别每帧重试：连续失败按 2s、4s、8s… 退避，最多 30s 一次
        retryN++;
        retryAt = ctx.currentTime + Math.min(30, Math.pow(2, retryN));
      }
    }
    const t = ctx.currentTime;
    // 页面隐藏时整段不排，回来也不补放；dt 夹一下，切走再回来不会一次抖出好几个事件
    const el = dt > 0 ? (dt > 0.5 ? 0.5 : dt) : 0;
    if (cur && gv > 0.001 && !document.hidden) {
      for (const tm of cur.timers) {
        tm.left -= el;
        if (tm.left > 0) continue;
        // 用累加续期，别让“到点后重置”本身把节奏拖慢
        tm.left += tm.min + Math.random() * (tm.max - tm.min);
        if (tm.left <= 0) tm.left = tm.min;
        try { tm.fn(t); } catch (e) { /* 单个事件失败不影响别的 */ }
      }
    }
    // 下面两步和 cur 是否存在无关：建组失败时也要收尾，否则旧组和残留音会一直挂着
    // 淡出完毕的旧组统一断开
    for (let i = dying.length - 1; i >= 0; i--) {
      const d = dying[i];
      if (t < d.deadAt) continue;
      dying.splice(i, 1);
      drop(d);
    }
    // 播完的一次性音按时断开，不靠 onended
    if (cur) sweepPacks(cur, t);
    for (const d of dying) sweepPacks(d, t);
  }

  // ------------------------------------------------------------------ 钩子
  return {
    worldChanged(world) {
      try { wantMap = (world && world.id) || null; } catch (e) { wantMap = null; }
    },
    render(realDt) {
      try { step(realDt || 0); } catch (e) { /* 环境音出错不能影响渲染 */ }
      return undefined;
    },
  };
}
