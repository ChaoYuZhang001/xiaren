# 侠刃 · Xia Ren — 技术规格（模块契约）

浏览器 3D 武侠动作格斗游戏。纯静态文件，部署到 GitHub Pages。所有界面文字用简体中文。
原创作品：地图、人物、名字全部原创，不复刻任何现有游戏。

## 技术栈
- 原生 ES modules，无构建步骤。`index.html` 里 importmap：
  - `three` → `https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js`
  - `three/addons/` → `https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/`
- 联机：PeerJS 1.5.4（`<script src="https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js">`，全局 `window.Peer`）。
- 不加载任何外部图片/模型/音频：纹理用 canvas 生成，模型用 three 基本几何体拼，音效用 WebAudio 合成。
- 坐标：Y 轴向上，单位米。角色身高约 1.75m。
- 目录：
  ```
  xiaren/
    index.html  style.css
    js/main.js      主循环、菜单流程、模式管理（核心）
    js/fighter.js   战斗角色状态机、连招、受击、气（核心）
    js/ai.js        电脑对手（核心）
    js/input.js     键鼠输入（核心）
    js/camera.js    第三人称镜头（核心）
    js/hud.js       血条、气槽、连击数、提示、击杀信息（核心）
    js/world.js     地图（世界）
    js/character.js 人物模型与骨骼（动画）
    js/moves.js     武器数据、姿势、招式表（动画）
    js/fx.js        特效
    js/audio.js     合成音效与音乐
    js/net.js       PeerJS 联机封装
  ```

## world.js
```js
export const MAPS = [ { id, name, desc } ... ]   // 至少 4 张
export function buildWorld(scene, renderer, mapId) -> World
World = {
  id, name,
  spawnPoints: THREE.Vector3[],      // >= 8 个，分散，彼此 >= 6m
  weaponSpawns: THREE.Vector3[],     // >= 6 个武器架/掉落点
  colliders: { min:{x,y,z}, max:{x,y,z} }[],  // 轴对齐实心障碍（墙、柱、箱、树干），角色水平方向被推出
  groundAt(x, z, y) -> number,       // (x,z) 处、高度 <= y+0.6 的最高可站立表面高度（台阶、平台、楼梯、桥）；最低为地面
  bounds: { minX, maxX, minZ, maxZ },// 活动范围硬边界
  killY: number,                     // 低于此高度判定坠落死亡；无悬崖时 -1000
  update(dt, time),                  // 水面、雨雪、旗帜、火光、落叶等动画
  dispose(),                         // 从 scene 移除并释放
}
```
- buildWorld 负责 scene.background / scene.fog / 全部灯光（含一个投影的 DirectionalLight，shadow.mapSize 2048，阴影相机覆盖整个场地）。
- 场地尺寸约 60m × 60m 可活动区，周围有远景（山、城墙、林海）。
- 性能：桌面集显 60fps。重复物体用 InstancedMesh，静态网格合并，三角形总数 < 40 万。

## character.js
```js
export function createCharacter({ primary:0xRRGGBB, secondary:0xRRGGBB, skin?:0xRRGGBB, hair?:'bun'|'long'|'bald'|'hat' }) -> Char
Char = {
  root: THREE.Group,   // 脚底为原点，面向本地 +Z；外部只改 root.position 和 root.rotation.y
  joints: { hips, spine, chest, neck, head,
            lShoulder, lElbow, lHand, rShoulder, rElbow, rHand,
            lHip, lKnee, lFoot, rHip, rKnee, rFoot },   // 全是 THREE.Object3D
  setWeapon(weaponId),          // 挂武器网格到手上（双刺两只手；拳 = 护手）
  weaponSegments() -> [{ base:THREE.Vector3, tip:THREE.Vector3 }],  // 世界坐标，每把刃一段；拳为两只手腕→拳头
  applyPose(pose),              // 见下方 Pose
  setFlash(amount 0..1),        // 受击白闪
  setOpacity(a),                // 死亡渐隐
  dispose(),
}
```

## moves.js
```js
export const WEAPON_IDS = ['sword','blade','spear','daggers','hammer','fists']
export const WEAPONS = { sword:{ id, name:'剑', desc, speed:1.0, reach, dmgMul, color }, ... }
// 姿势
Pose = { [jointName]: [rx, ry, rz] (弧度, Euler XYZ, 相对静止站姿), rootY?: 米 (身体上下偏移), lean?: 弧度 }
export function samplePose(frames, t, loop=false) -> Pose   // frames:[{t, pose}] 平滑插值
export function blendPose(a, b, w) -> Pose
// 通用动画（与武器无关，或按武器覆盖）
export const ANIMS = {
  idle, walk, run, jump, fall, land, dodge, block, blockHit, hitLight, hitHeavy,
  knockdown, getup, guardBroken, death, victory, pickup
}   // Anim = { dur, loop:boolean, frames:[{t,pose}] }
export function getIdle(weaponId) / getRun(weaponId) / getBlock(weaponId) -> Anim  // 持武器的站姿差异
// 招式表
export const MOVES = { [weaponId]: { [moveId]: Move } }
Move = {
  id, name,                 // 中文招式名，例如 '回风拂柳'
  dur,                      // 秒
  frames: [{t, pose}],
  hits: [{ t0, t1, dmg, knock:'light'|'heavy'|'launch'|'down', push, guardBreak?:bool, aoe?:radius, hitOnce?:true }],
  lunge?: [{ t0, t1, speed }],     // 向前位移 m/s
  rise?: [{ t0, t1, speed }],      // 向上速度（升龙、跳斩）
  cancelAt,                 // 此时刻之后可接下一招（连招窗口开始）
  next?: { light?:moveId, heavy?:moveId },
  invuln?: [t0, t1],        // 无敌帧（绝招）
  superArmor?: bool,        // 霸体：受击不硬直
  qiCost?: number,          // 绝招 100
  sfx?: 'swing'|'swingHeavy'|'special',
  air?: bool,               // 空中招式
  trail?: bool,             // 显示刀光
}
```
每把武器至少：`light1..light4`（轻击 4 连）、`heavy1`、至少两条分支（如 light2 后接 heavy → `branchA`，light3 后接 heavy → `branchB`）、`dashAtk`（冲刺/闪避后攻击）、`airAtk`（空中）、`special`（绝招，耗 100 气，带 aoe 或长距离突进，有无敌帧）。
数值基准：轻击 dmg 6–10，重击 14–22，绝招 35–50；角色血量 100。

## fx.js
```js
export function createFX(scene, camera) -> FX
FX = {
  trail(key, base, tip, color),  // 每帧调用，延续刀光带；key 区分不同刃
  endTrail(key),
  spark(pos, dir, color?), blood(pos, dir, amount=1), dust(pos, amount=1),
  ring(pos, radius, color),      // 冲击波环（绝招、落地重击）
  burst(pos, color),             // 气爆
  aura(object3D, color, on),     // 气满/绝招时角色周身光晕
  text(pos, str, color),         // 飘字（伤害、招式名、"破防"）
  update(dt),
}
```

## audio.js
```js
export function createAudio() -> Audio
Audio = { resume(), play(name, { vol=1, pitch=1 } = {}), setMusic(on), setVolume(v) }
// name: swing, swingHeavy, hit, hitHeavy, block, parry, guardBreak, step, jump, land, dodge,
//       special, qiFull, death, pickup, ui, ko, countdown, win
```

## net.js
```js
export function createNet() -> Net
Net = {
  host(name) -> Promise<roomCode>      // 5 位大写字母数字房间码，PeerJS id = 'xiaren-' + code.toLowerCase()
  join(code, name) -> Promise<void>
  send(msg, to?)                        // 客户端→主机；主机→全部或指定 peer。msg 为可 JSON 化对象
  on(type, fn)                          // type: 'message' (msg, fromId) | 'join' (id, name) | 'leave' (id) | 'error' (err)
  isHost, myId, roomCode, peers: Map<id,{name}>
  close()
}
```
星形拓扑：客户端只连主机，主机自动把客户端的消息转发给其他客户端（消息带 `from`）。

## 核心（fighter / ai / input / camera / hud / main）
- 操作：WASD 移动（相对镜头），鼠标左键 / J 轻击，右键 / K 重击，空格跳，Shift 闪避翻滚，F 或鼠标中键 格挡（按住），Q 绝招（气满），E 拾取武器，鼠标转镜头（指针锁定），Esc 暂停。
- 格挡减伤 80%；重击/带 guardBreak 的招破防 → 硬直 0.8s；受击前 0.15s 内按下格挡 = 弹反，攻击方硬直。
- 气：打中 +8，被打 +5，格挡 +3，满 100 后 Q 释放绝招。
- 受击停顿（hit stop）60–120ms，镜头震动，被击飞、倒地、起身。
- 模式：单人闯关（波次 AI，越来越强）、自由混战（选地图、AI 数量 1–5、难度）、联机对战（建房/加房间码，2–6 人，主机可加 AI，主机选地图）。
- 联机同步：每个客户端模拟自己的角色，20Hz 广播状态；攻击方检测命中后发 hit 事件给受害方，受害方结算血量（受害方权威）。AI 由主机模拟。

## 插件（第二轮新增功能都写成插件）
`js/plugins/<name>.js` 导出 `export default function (api) { ...初始化...; return { 钩子 } }`，在 `js/plugins/index.js` 里登记（已登记好 8 个）。插件**不要改** main.js / fighter.js / 其他插件的文件；需要新的钩子请在报告里说明。

`api` 字段：THREE, G（全局状态：mode 'attract'|'story'|'free'|'online', running, paused, over, fighters, player, ais(Map fighter→AI), world, mapId, wave, score, waveState, countdown, slowT, fps, menuOpen, net, ...）, scene, camera, renderer, rig（镜头：shake(i,d), kick(fov), forward(), right(), yaw, pitch, look(dx,dy)）, fx（见 fx.js）, audio（play(name,{vol,pitch}), context）, input（held(a), consume(a), moveAxis(), locked(), pad, state）, hud（hint(text,sec), center(title,sub,sec,color), moveName(name), show(on)）, settings, canvas, MAPS, WEAPONS, WIDS, MOVES, DIFFICULTY, EXTRA_MOVES（插件追加招式：EXTRA_MOVES[weapon][id] = Move，Move 格式同 moves.js）, getMove(w,id), Fighter, separateFighters, ROBES, show(screenId), hideScreens(), back(), fade(on), wait(ms), hudVisible(), beginMatchCommon(), setWorld(mapId), clearFighters(), addFighter(opts), addBot(opts, diff)→Fighter（opts: id, name, weapon, robe, hair, team），removeFighter(f), makePlayer(), placeAt(f, pos), spawnFar(f), faceCenter(pos), botName(usedSet), startFree(opts), startStory(), endMatch(win, sub), quitToMenu(), applyQuality(), emit(name,...args), navStack, on(hook, fn)。

钩子（返回值 undefined 表示不干预）：
- `update(dt)` 对局中每帧（AI/角色/拾取之后）
- `playerIntent(player, dt, canControl)` 键鼠已写入 player.intent.move/block 之后，可追加（触屏摇杆）
- `playerPress(player, action)` 玩家按下动作前；返回 false 吞掉这次按键
- `resolveMove(fighter, moveId)` 角色准备出招时（light1/heavy1/dashAtk/airAtk/special/连招下一招）；返回 `{ id, move }` 换成另一招
- `moveStart(fighter, move, id)`、`hit(attacker, victim, info, result, pos)`（result.type: hit|block|guardBreak|parry, result.dmg, result.killed）、`death(fighter, killer, cause)`
- `matchStart(mode)`、`matchEnd(win, sub)`、`worldWillChange(mapId)`、`worldChanged(world)`
- `timeScale(realDt)` 返回数字时乘到本帧 dt 上（慢镜头）
- `render(realDt)` 返回 true 表示插件自己完成了渲染（后处理）；`afterFrame(realDt)`
- `menuAct(act)` 主菜单按钮 data-act 被点击时；返回 true 表示处理了
- `spawnWave(wave, cfg)` 闯关刷怪前；返回 true 表示插件自己刷了怪；`waveIntro(wave, cfg)` 返回 [标题, 副标题] 替换波次开场字
- `bootQuery(URLSearchParams)` 启动时；返回 true 表示插件接管（例如 ?tutorial=1）

Fighter 常用字段：id, name, pos(Vector3), vel, vy, ry, hp, maxHp, qi, alive, state, move, moveId, t, weapon, weaponInfo, grounded, intent{move:Vector3, block}, combo, kills, deaths, isPlayer, isBot, local, team, root(Object3D), char(createCharacter 返回值), press(action), startMove(id), startMoveObj(id, move), setWeapon(w), receiveHit(info, att), isInvulnerable(), respawn(pos, ry), forward(out)。
DOM：菜单在 `#ui` 里，`section.screen#scr-xxx`，主菜单按钮在 `#scr-menu nav.menu-list`（插件可以往里插 `<button data-act="...">`）。HUD 根节点 `#hud`。
