// 宣传片：实时渲染的电影化预告（约 70 秒）。
// 每个镜头 = 地图 + 演员布置 + 镜头运动 + 字幕；演员由 AI 驱动或脚本按招式出手。
// 可用 ?trailer=1 直接播放，?trailer=rec 播放并录制为 webm。
import * as THREE from 'three';

const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 演员动作脚本：在第 t 秒按下某个键
// a: 演员序号；k: light/heavy/special/dodge/jump；或 face: 目标序号
const SHOTS = [
  // 1 古刹航拍 + 开场字
  { dur: 7, map: 'temple', bars: true, cast: [], card: null,
    cam: { from: [0, 26, 46], to: [0, 9, 20], look0: [0, 4, -10], look1: [0, 3, -14] },
    cap: [[1.2, 6.2, '山门之内', '人人皆有一段恩怨']] },
  // 2 正面对峙，慢推
  { dur: 6, map: 'temple', bars: true,
    cast: [{ w: 'sword', robe: 0, hair: 'bun', at: [-2.2, 0, 2], face: 1 }, { w: 'blade', robe: 2, hair: 'long', at: [2.2, 0, 2], face: 0 }],
    cam: { from: [0, 1.3, 9], to: [0, 1.5, 6.5], look0: [0, 1.3, 2], look1: [0, 1.4, 2] },
    cap: [[0.8, 5.5, '一剑', '一刀']] },
  // 3 交手（侧面跟拍，AI 激烈对攻）
  { dur: 7, map: 'temple', bars: true, ai: 'hard',
    cast: [{ w: 'sword', robe: 0, hair: 'bun', at: [-1.4, 0, 2], face: 1 }, { w: 'blade', robe: 2, hair: 'long', at: [1.4, 0, 2], face: 0 }],
    act: [[0.1, 0, 'light'], [0.45, 0, 'light'], [0.8, 0, 'light'], [1.2, 1, 'heavy'], [1.4, 0, 'dodge'], [1.75, 0, 'light'], [2.1, 0, 'light'], [2.4, 0, 'heavy']],
    follow: { side: 6.5, height: 1.6, orbit: 0.18 },
    cap: [[4.2, 6.8, '连招 · 破防 · 弹反', '']] },
  // 4 竹海：枪横扫
  { dur: 7, map: 'bamboo', bars: true, ai: 'hard',
    cast: [{ w: 'spear', robe: 4, hair: 'hat', at: [-6, 0, -4], face: 1 }, { w: 'daggers', robe: 5, hair: 'long', at: [-3.4, 0, -4], face: 0 }, { w: 'fists', robe: 6, hair: 'bald', at: [-5, 0, -1.5], face: 0 }],
    act: [[0.3, 0, 'light'], [0.75, 0, 'light'], [1.2, 0, 'light'], [1.8, 0, 'light']],
    follow: { side: 7.5, height: 2.4, orbit: -0.22 },
    cap: [[1, 6.5, '竹 海', '一寸长 一寸强']] },
  // 5 雪峰：锤，慢镜
  { dur: 7, map: 'snow', bars: true, ai: 'hard', slow: [[1.0, 2.6, 0.3]],
    cast: [{ w: 'hammer', robe: 1, hair: 'bald', at: [6, 0, 0], face: 1 }, { w: 'sword', robe: 7, hair: 'bun', at: [8.6, 0, 0], face: 0 }],
    act: [[0.4, 0, 'heavy']],
    follow: { side: 5.2, height: 2.0, orbit: 0.12 },
    cap: [[3.4, 6.8, '雪 峰', '断崖之上 一步生死']] },
  // 6 江南镇夜战：群战，高机位环绕
  { dur: 8, map: 'town', bars: true, ai: 'hard',
    cast: [{ w: 'blade', robe: 2, at: [-2, 0, 2], face: 1 }, { w: 'spear', robe: 3, at: [1, 0, 3], face: 0 }, { w: 'fists', robe: 6, at: [0, 0, -1], face: 0 }, { w: 'daggers', robe: 5, at: [3, 0, 0], face: 2 }, { w: 'sword', robe: 0, at: [-3, 0, -1.5], face: 3 }],
    orbit: { center: [0, 1, 1], r: 9, h: 5.5, a0: 0.4, a1: 1.6 },
    cap: [[1, 7.5, '江 南 镇', '六人混战 · 房间码联机']] },
  // 7 绝招特写：气满 → 绝招
  { dur: 7, map: 'temple', bars: true, slow: [[1.6, 3.2, 0.35]],
    cast: [{ w: 'blade', robe: 0, hair: 'long', at: [0, 0, 4], face: 1, qi: 100 }, { w: 'sword', robe: 2, at: [0, 0, 6.6], face: 0 }, { w: 'fists', robe: 6, at: [1.8, 0, 6.0], face: 0 }, { w: 'spear', robe: 4, at: [-1.8, 0, 6.0], face: 0 }],
    act: [[0.9, 0, 'special']],
    cam: { from: [3.2, 0.9, 1.2], to: [5.5, 2.4, 3.0], look0: [0, 1.3, 4.5], look1: [0, 1.2, 5.5] },
    cap: [[0.2, 1.6, '气 满', ''], [3.6, 6.8, '绝 招', '破天一刀']] },
  // 8 片尾
  { dur: 9, map: 'temple', bars: false, end: true, cast: [{ w: 'sword', robe: 0, hair: 'bun', at: [0, 0, 6], face: -1, victory: true }],
    cam: { from: [0, 1.6, 12], to: [0, 2.2, 15], look0: [0, 1.6, 4], look1: [0, 2.4, 0] } },
];

export function createTrailer(api) {
  // api: { G, scene, camera, renderer, rig, fx, audio, setWorld, clearFighters, addBot, WIDS, hud, onExit }
  const { G, camera } = api;
  const root = document.createElement('div');
  root.id = 'trailer';
  root.innerHTML = `
    <div class="tr-bar top"></div><div class="tr-bar bot"></div>
    <div class="tr-cap"><div class="tr-c1"></div><div class="tr-c2"></div></div>
    <div class="tr-end">
      <div class="tr-logo">侠<span>刃</span></div>
      <div class="tr-tag">XIA REN · 浏览器 3D 武侠动作</div>
      <div class="tr-feat">六种兵器 · 连招绝招 · 四张地图 · 房间码联机</div>
      <div class="tr-play">即刻游玩 · 无需下载</div>
      <div class="tr-url">chaoyuzhang001.github.io/xiaren</div>
      <div class="tr-gh">github.com/ChaoYuZhang001/xiaren</div>
    </div>
    <div class="tr-flash"></div>
    <div class="tr-ui"><span class="tr-rec"></span><button class="tr-skip">跳过 ▸</button></div>`;
  document.body.appendChild(root);
  const $ = s => root.querySelector(s);
  const c1 = $('.tr-c1'), c2 = $('.tr-c2'), cap = $('.tr-cap'), end = $('.tr-end'), flash = $('.tr-flash');

  let shotI = -1, shotT = 0, shot = null, actors = [], acted = new Set(), done = false;
  let recorder = null, chunks = [];
  const camPos = V(0, 0, 0), camLook = V(0, 0, 0);

  let resumeIn = 0;
  function setupShot(i) {
    // 换地图会卡顿一两秒：录制暂停，避免成片里出现定格
    if (recorder && recorder.state === 'recording') recorder.pause();
    resumeIn = 3;
    shotI = i; shotT = 0; shot = SHOTS[i]; acted = new Set();
    api.setWorld(shot.map);
    if (G.pickups && G.pickups.group) G.pickups.group.visible = false; // 片中不显示武器光柱
    api.clearFighters();
    actors = shot.cast.map((c, j) => {
      const f = api.addBot({ id: 'tr' + i + '_' + j, name: '', weapon: c.w, robe: c.robe ?? j, hair: c.hair }, shot.ai || 'hard');
      const p = V(c.at[0], 0, c.at[2]);
      p.y = G.world.groundAt(p.x, p.z, 5);
      f.respawn(p, 0); f.spawnProt = 0;
      if (c.qi) f.qi = c.qi;
      f.respawnT = 999;
      return f;
    });
    shot.cast.forEach((c, j) => {
      const f = actors[j];
      if (c.face >= 0 && actors[c.face]) { const o = actors[c.face].pos; f.ry = Math.atan2(o.x - f.pos.x, o.z - f.pos.z); }
      else if (c.face === -1) f.ry = 0;
      if (c.victory) f.setVictory();
    });
    // 无 AI 的镜头：停用 AI
    if (!shot.ai) for (const [f] of G.ais) G.ais.delete(f);
    // 演员脚本出手前先由 AI 接管；脚本出手的演员在脚本期间不由 AI 控制
    cap.classList.remove('on');
    root.classList.toggle('bars', !!shot.bars);
    end.classList.toggle('on', !!shot.end);
    flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
    // 初始化镜头位置，避免切镜时插值
    computeCam(0, true);
  }

  function computeCam(t, snap) {
    const s = shot, k = ease(Math.min(1, t / s.dur));
    if (s.cam) {
      camPos.set(lerp(s.cam.from[0], s.cam.to[0], k), lerp(s.cam.from[1], s.cam.to[1], k), lerp(s.cam.from[2], s.cam.to[2], k));
      camLook.set(lerp(s.cam.look0[0], s.cam.look1[0], k), lerp(s.cam.look0[1], s.cam.look1[1], k), lerp(s.cam.look0[2], s.cam.look1[2], k));
    } else if (s.orbit) {
      const o = s.orbit, a = lerp(o.a0, o.a1, k);
      camPos.set(o.center[0] + Math.sin(a) * o.r, o.center[1] + o.h, o.center[2] + Math.cos(a) * o.r);
      const c = centroid();
      camLook.set(c.x, c.y + 1, c.z);
    } else if (s.follow) {
      const c = centroid(), f = s.follow;
      const a = actors[0], b = actors[1] || actors[0];
      // 侧面：垂直于两人连线
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const base = Math.atan2(dx, dz) + Math.PI / 2 + f.orbit * (t - s.dur / 2);
      const want = V(c.x + Math.sin(base) * f.side, c.y + f.height, c.z + Math.cos(base) * f.side);
      if (snap || !s._fp) s._fp = want.clone(); else s._fp.lerp(want, 0.05);
      camPos.copy(s._fp);
      camLook.set(c.x, c.y + 1.1, c.z);
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }
  function centroid() {
    const c = V(0, 0, 0); let n = 0;
    for (const f of actors) if (f.alive) { c.add(f.pos); n++; }
    return n ? c.multiplyScalar(1 / n) : c;
  }

  function caption(t) {
    const list = shot.cap || [];
    let cur = null;
    for (const c of list) if (t >= c[0] && t <= c[1]) cur = c;
    if (cur) {
      if (c1.textContent !== cur[2]) { c1.textContent = cur[2]; c2.textContent = cur[3]; cap.classList.remove('on'); void cap.offsetWidth; }
      cap.classList.add('on');
    } else cap.classList.remove('on');
  }

  function timeScale(t) {
    for (const [a, b, s] of shot.slow || []) if (t >= a && t <= b) return s;
    return 1;
  }

  // 片中截图：[镜头序号, 秒, 文件名]
  const STILLS = [[3, 3.2, 'shot-bamboo.jpg'], [5, 4.5, 'shot-town.jpg'], [6, 2.6, 'shot-special.jpg'], [7, 6.5, 'poster.jpg']];
  const stillsDone = new Set();
  let wantStill = null;
  function afterRender(canvas) {
    if (resumeIn > 0 && --resumeIn === 0 && recorder && recorder.state === 'paused') recorder.resume();
    if (!wantStill || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { wantStill = null; return; }
    const name = wantStill; wantStill = null;
    canvas.toBlob(b => { if (b) fetch('/__upload?name=' + name, { method: 'POST', body: b }).catch(() => {}); }, 'image/jpeg', 0.9);
  }

  function update(realDt) {
    if (done) return;
    if (shotI < 0) setupShot(0);
    if (resumeIn > 0) realDt = Math.min(realDt, 1 / 30); // 刚换镜头时不跳帧
    for (const [si, st, name] of STILLS) if (si === shotI && shotT >= st && !stillsDone.has(name)) { stillsDone.add(name); wantStill = name; }
    const ts = timeScale(shotT);
    const dt = realDt * ts;
    shotT += realDt;
    // 脚本动作
    for (let i = 0; i < (shot.act || []).length; i++) {
      const [t, a, k] = shot.act[i];
      if (!acted.has(i) && shotT >= t && actors[a]) {
        acted.add(i);
        const f = actors[a];
        // 先面向最近的对手
        const o = actors.find(x => x !== f && x.alive);
        if (o) f.ry = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
        if (k === 'special') f.qi = 100;
        f.press(k);
      }
    }
    // 脚本演员在脚本最后一个动作后 0.8 秒内不由 AI 控制
    const lastAct = (shot.act || []).reduce((m, x) => Math.max(m, x[0]), -1);
    for (const [f, ai] of G.ais) {
      const scripted = (shot.act || []).some(x => actors[x[1]] === f);
      if (scripted && shotT < lastAct + 0.8) { f.intent.move.set(0, 0, 0); f.intent.block = false; continue; }
      if (shot.act && shot.act.length && shotT < lastAct + 0.8 && !scripted) {
        // 被攻击者：原地挨打，偶尔格挡
        f.intent.move.set(0, 0, 0); f.intent.block = false; continue;
      }
      ai.update(dt);
    }
    for (const f of G.fighters) f.update(dt, G.world);
    api.separate(G.fighters);
    // 没人倒下太久：片中不让人死透
    for (const f of actors) if (!f.alive && f.deadT > 1.2 && !shot.end) { /* 保持倒地 */ }
    G.world.update(dt, G.time);
    api.fx.update(dt);
    computeCam(shotT, false);
    caption(shotT);
    if (shotT >= shot.dur) {
      if (shotI + 1 < SHOTS.length) setupShot(shotI + 1);
      else finish();
    }
  }

  function startRecording() {
    const canvas = api.renderer.domElement;
    if (!canvas.captureStream || !window.MediaRecorder) return false;
    const vs = canvas.captureStream(30);
    const as = api.audio.captureStream && api.audio.captureStream();
    const tracks = [...vs.getVideoTracks(), ...(as ? as.getAudioTracks() : [])];
    const stream = new MediaStream(tracks);
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const type = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5_000_000 });
    chunks = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: type || 'video/webm' });
      window.__trailerBlob = blob;
      // 本地开发服务器：直接上传保存（线上则走浏览器下载）
      if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { fetch('/__upload?name=xiaren-trailer.webm', { method: 'POST', body: blob }).catch(() => {}); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '侠刃-宣传片.' + (type.includes('mp4') ? 'mp4' : 'webm');
      document.body.appendChild(a); a.click(); a.remove();
    };
    recorder.start(250);
    $('.tr-rec').textContent = '● REC';
    return true;
  }

  function finish() {
    if (done) return;
    done = true;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    root.classList.add('out');
    if (G.pickups && G.pickups.group) G.pickups.group.visible = true;
    setTimeout(() => { root.remove(); api.onExit(); }, 700);
  }

  $('.tr-skip').addEventListener('click', e => { e.stopPropagation(); finish(); });
  window.addEventListener('keydown', function esc(e) { if (e.code === 'Escape' && !done) { window.removeEventListener('keydown', esc); finish(); } });

  return {
    update, finish, startRecording, afterRender,
    get done() { return done; },
    get duration() { return SHOTS.reduce((s, x) => s + x.dur, 0); },
  };
}
