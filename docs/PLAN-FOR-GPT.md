# 侠刃 · 一/二/三档实现方案

> 给实现方（GPT）的施工文档。**Claude 出方案与验收标准，GPT 写代码，Claude 逐条审核。**

---

## 0. 总则（先读，违反任何一条直接打回）

### 0.1 工程约束

- **无构建步骤**。three.js r170 走 importmap，纯 ES module，浏览器直接加载。
- **不许引入新依赖**。能用现有 three.js 就不要再加库。
- **不许改 `js/audio.js` 和 `style.css`**——这两个文件有另一条工作流未提交的改动，动它们会冲突。需要新样式时，写在 `js/plugins/xxx.js` 里以内联 `<style>` 注入。
- **地图必须是原创**。任何名字、结构、美术不得复刻《流星蝴蝶剑》的原版地图。四方阵只借"四角对称竞技场"这一通用结构，布局、尺寸、装饰全部自己设计。

### 0.2 代码风格

- 文件头写一段中文注释说明这个文件干什么、为什么这么设计。
- 关键判断处写中文行内注释，说明"为什么"，不写"是什么"。
- 不用 TypeScript 语法。不用可选链超过一层。
- 所有对外暴露的调试句柄统一挂在 `api.debugXxx` 上，并加 `// 调试句柄` 注释（参考 `js/plugins/props.js:361`）。

### 0.3 交付物

每个任务提交：
1. 改动的源文件
2. 一段 `docs/changelog-<任务编号>.md`：改了什么、怎么自测的、已知问题
3. 自测截图或数据（见各任务的"验收标准"）

### 0.4 禁止事项

- 不许改 `js/moves.js` 里已有招式的 `dmg` / `dur` / hitbox 时间窗（除非任务明确要求）。
- 不许动 `js/net.js` 的拓扑与协议字段名（`type:'state'` 等的字段名是跨版本兼容的）。
- 不许删现有功能。发现要删，先写进 changelog 说明理由。

---

## 1. 任务总览与依赖

| 编号 | 名称 | 档 | 依赖 | 预估 |
|---|---|---|---|---|
| **A1** | 可破坏容器掉落 | 一 | A2 | 0.5 天 |
| **A2** | 血包与拾取物通用化 | 一 | 无 | 1 天 |
| **A3** | 二段跳 + 蹬墙 + 土狼时间 | 一 | 无 | 1.5 天 |
| **A4** | 方向性受击指示 | 一 | 无 | 0.5 天 |
| **B1** | 远程投掷物（飞镖/飞轮/火铳） | 二 | A1, A2 | 3 天 |
| **B2** | 主/副武器双槽 | 二 | 无 | 2 天 |
| **B3** | 连击伤害递减 | 二 | 无 | 0.5 天 |
| **B4** | 四方阵 + 团队模式 | 二 | 无 | 3 天 |
| **C1** | 招式密度扩充（空中表 + 派生） | 三 | 无 | 5 天 |
| **C2** | 气分档 + 兵器人格 | 三 | 无 | 3 天 |
| **C3** | 拼刀（同帧相杀） | 三 | 无 | 0.5 天 |
| **C4** | 闯关剧情化（截取版） | 三 | 无 | 4 天 |
| **C5** | 地图扩充 5→8 | 三 | 无 | 5 天 |

**建议施工顺序**：A2 → A1 → A4 → A3 → B3 → B2 → B1 → B4 → C2 → C1 → C3 → C4 → C5

理由：A2 是基础设施（所有掉落都靠它），A1 立刻见效，B3 最便宜，B1/B4 是玩法大件放中段，C 档每项独立可插队。

---

# 第一档

## A2 · 血包与拾取物通用化

### 目标
把现有的 `WeaponPickups`（只服务兵器）抽象成通用拾取物系统，新增血包类型。

### 现状（不用重写，改造）
- `js/fighter.js:1003-1090` `class WeaponPickups`：`items[]`，每项 `{i, pos, node, beam, ring, glow, model, weapon, active, timer}`，`take(i)` 取走并 15 秒重生，`setItem(i, weapon, active)` 供联机同步。
- `js/main.js:167` `ctx.tryPickup(f)`：按键 E 时找最近的可拾取项。
- `js/main.js:280` 每张图用 `world.weaponSpawns` 初始化。
- `js/ai.js:162-175` AI 的 `pickup` 状态机：找 `ctx.pickups()` 最近的项、走过去、`f.press('pickup')`。
- `js/main.js:719` `pickState()` 与 `:741` `applyPick`：联机同步拾取状态。

### 改动清单

**1. 抽象成通用 Pickup 系统**

新建 `js/pickups.js`，把 `WeaponPickups` 的逻辑搬过来，改成支持 `kind` 字段：

```js
// kind: 'weapon' | 'health' | 'buff' | 'ammo'
// 每项：{ i, kind, weapon, amount, pos, node, beam, ring, glow, model, active, timer, respawn }
```

保留原类的所有公开方法名（`take` / `setItem` / `update` / `dispose` / `autoRespawn` / `onRespawn` / `items`），
`Fighter` 里原来的 `WeaponPickups` 保留为薄包装（`export { Pickups as WeaponPickups }`），
**避免改动 `js/main.js` 里 6 处引用**。

**2. 血包外观**

低面数包子：`SphereGeometry(0.2, 10, 8)` 压扁 `scale(1, 0.75, 1)`，
顶部 5 个褶子用 `ConeGeometry(0.05, 0.09, 4)` 围绕顶点摆一圈。
颜色用现有共享材质思路，新建两色：
- 红色（回血）`0xd9573f`
- **青色（毒包，吃了掉血）** `0x5fa9a0`

毒包是原版的设计，保留它——增加"看颜色决定捡不捡"的决策。

**3. 摆放**

在 `js/maps/*.js` 的 `build()` 里，除了 `mb.weaponSpawns` 再加：

```js
mb.healthSpawns = [];   // Vector3[]
mb.buffSpawns = [];
```

`mb.finish()` 返回时带出去（改 `js/maps/common.js:116` 的返回值，加两个字段）。
在每张图各摆 3 个血包 + 1 个毒包。位置要满足：
- 不在出生点 5 米内
- 至少在 2 个不同高度层（有平台的图，放一个在平台上）
- 彼此间隔 > 12 米

**4. 数值**
- 血包：回 `maxHp * 0.3`（30 点），不许超上限
- 毒包：扣 15 点，不可致死（最低留 1 点）
- 重生：`respawn = 30` 秒（原版 120 秒太长，我们节奏更快）

**5. 拾取处理**

先看现状（**这是 A2 最容易写错的地方**）：

```js
// js/fighter.js:1064  nearest() 返回 item 对象（含 i）
// js/fighter.js:1073  take(i) 目前返回武器 id 字符串，不是 item
take(i) {
  const it = this.items[i];
  if (!it || !it.active) return null;
  it.active = false; it.node.visible = false; it.timer = 15;
  ...
}

// js/main.js:167  tryPickup() 直接把 take() 的结果当武器 id 用：
const w = pk.take(it.i);
if (!w) return false;
f.setWeapon(w);
```

**必改**：`take(i)` 改成返回 **item 对象**（`it`），
`tryPickup` 改成按 `it.kind` 分支。否则血包会被当成武器传给 `setWeapon`。

```js
tryPickup(f) {
  const pk = G.pickups;
  if (!pk) return false;
  const it = pk.nearest(f.pos, 1.5);
  if (!it) return false;
  const got = pk.take(it.i);
  if (!got) return false;

  if (got.kind === 'weapon') {
    f.setWeapon(got.weapon);
    fx.burst(new THREE.Vector3(it.pos.x, it.pos.y + 1, it.pos.z), 0xffd38a);
    if (f === G.player) hud.hint('获得兵器：' + wInfo(got.weapon).name, 2);
  } else if (got.kind === 'health') {
    if (got.toxic) {
      // 毒包走统一受击管线，保证硬直/无敌帧/死亡流程一致
      f.receiveHit({ dmg: 15, knock: 'light', dir: { x: 0, z: 1 }, push: 0 }, null);
    } else {
      f.hp = Math.min(f.maxHp, f.hp + got.amount);
      if (f === G.player) fx.text(new THREE.Vector3(it.pos.x, it.pos.y + 1.2, it.pos.z), '+' + got.amount, 0x9fe0b0);
    }
    fx.burst(new THREE.Vector3(it.pos.x, it.pos.y + 1, it.pos.z), 0x9fe0b0);
  }
  ctx.sfx('pickup', f.pos);
  if (G.mode === 'online' && G.net) G.net.send({ type: 'pick', i: it.i, k: got.kind, w: got.weapon || null, by: f.id });
  return true;
}
```

**6. 联机同步**

三处格式全要改，且都要**兼容旧格式**（`k` 缺失按 `'weapon'` 处理）：

| 位置 | 现状 | 改成 |
|---|---|---|
| `js/main.js:719` `pickState()` | `{ w, a }` | `{ k, w, a }` |
| `js/main.js:880` `case 'pick'` | `setItem(msg.i, null, false)` | `setItem(msg.i, null, false, msg.k)` |
| `js/main.js:282` `onRespawn` 的 `wspawn` | `{ i, w }` | `{ i, k, w }` |
| `js/main.js:884` `case 'wspawn'` | `setItem(msg.i, msg.w, true)` | `setItem(msg.i, msg.w, true, msg.k)` |

`setItem(i, weapon, active, kind)` 加第 4 个参数，`kind` 缺省为 `'weapon'`。

**7. spawnAt（供 A1 调用）**

```js
// 在运行时往场上加一个拾取物，A1 的 breakProp 会调
spawnAt(kind, pos, opts = {}) {
  // 复用 items 池里空闲的一项，或 push 新的
  // 返回该 item，供调用方设置 vy/vx/vz 做抛物线
}
```

### 验收标准（我会逐条测）
1. 五张图各生成 3 个血包 + 1 个毒包，`scene` 里能找到对应 group，数量正确。
2. 站在血包旁按 E，`hp` 从 100 掉到 70 后捡回 30（不超 100）。
3. 站在毒包旁按 E，`hp` 减 15，不会死。
4. 捡完 30 秒后原地重生。
5. **AI 会主动去捡血包**——让 bot 掉到 50 血，3 秒内它走向最近血包并按 E。
6. 联机两台机器：一端捡血包，另一端看到该血包消失、30 秒后重生。
7. `js/pickups.js` 通过 jsc 语法检查。

### 坑
- `tryPickup` 现在按 `it.weapon` 判断，改成 kind 后要同步改 AI 的 `pickupGoal`，否则 AI 走到血包前按 E 没反应。
- 血包模型不要用 `MeshStandardMaterial` 的高光，会像糖果。用 `roughness: 0.85`。
- `fx.text` 的签名是 `text(pos, str, color)`，确认位置别写错。

---

## A1 · 可破坏容器掉落

### 目标
`js/plugins/props.js` 里打碎的坛子/木箱按表掉落东西，形成"先砸坛子再开打"的开局节奏。

### 现状
- `PLACE` 表（`props.js:17-45`）每项是 `[kind, x, z]`。
- `breakProp(p, dir, power)`（`props.js:234`）里只做特效 + 溅伤 + 碎片，**不掉任何东西**。

### 改动清单

**1. PLACE 加第 4 字段**

```js
// [kind, x, z, drop?]
['jar', -7.2, 3.4, 'health'],
['crate', -9.0, 8.6, 'ammo'],
['barrel', -11.2, -6.0, 'buff'],
// 省略 = 不掉
```
掉落概率规则（写死在表里，不要随机，随机会让玩家反复重开刷）：
- 酒坛（jar）30% 的表项标 `'health'`，15% 标 `'ammo'`
- 木箱（crate）20% 标 `'ammo'`
- 木桶（barrel）10% 标 `'buff'`
- 石灯（lamp）/树桩（stump）/雪堆（snow）**不掉**（它们是地形，不是容器）

**2. 掉落实现**

```js
function dropAt(p, kind) {
  if (!kind) return;
  const it = G.pickups.spawnAt(kind, new THREE.Vector3(p.x, p.y + 0.3, p.z));
  // 向上小抛一下：给 it 一个初速，由 Pickups.update 处理落体
}
```

**3. 拾取物飞出的动画**

不要让东西凭空出现在原地。给它一个 `vy = 3.2` 和随机水平初速，
在 `Pickups.update` 里做简单抛物线 + 落地停住（复用 `props.js` 里 `updateDebris` 的重力/弹地思路，重力 16，弹 -0.32）。

**4. 防重复**

`breakProp` 已经保证 `p.alive` 只触发一次，掉落也放在同一个函数里，天然防重。

### 验收标准
1. 古刹地图：`S.props` 里有 drop 标记的项数量与 PLACE 表一致。
2. 挥剑打碎一个标了 `'health'` 的坛子，场景里出现血包，位置在坛子碎处 ±0.5 米。
3. 血包有抛物线落地动画，不是瞬移。
4. 打碎没有 drop 标记的坛子，**不掉任何东西**。
5. 打碎石灯/树桩/雪堆，永远不掉。
6. 连打 5 个坛子，掉的种类符合表格比例。

### 坑
- `G.pickups` 在 `setWorld` 之后才创建（`main.js:280`）。`props.js` 的 `breakProp` 要判空。
- 掉出来的拾取物别用 `world.groundAt` 算落点——坛子位置已经在地面上了，直接沿用 `p.y`。

---

## A3 · 二段跳 + 蹬墙 + 土狼时间

### 目标
补上"轻功"的核心手感。原版靠跑墙+蹬墙反弹构建垂直移动，不是二段跳；我们两者都做，但**蹬墙优先**。

### 现状
- `js/fighter.js:6` `GRAVITY=22, JUMP_V=8.5`。
- `js/fighter.js:326-334` `jump/fall` 分支：只处理 `airAtk` 和满气 `special`，**从不处理 `jump`**。
- `js/fighter.js:86` `resolveWorld(p, vel, world, fromX, fromZ)`：有碰撞体推离逻辑，但**不返回法线**。
- 没有任何攀爬/墙滑状态。

### 改动清单

**1. `resolveWorld` 返回接触法线**

改成返回 `{ hitX, hitZ, nx, nz }`，其中 `nx/nz` 是最后一次被推出时的方向（墙面法线的反向）。
调用方忽略返回值不报错（现有调用点不用改）。

**2. 新增 Fighter 字段**

```js
this.airJumps = 1;        // 剩余空中跳次数，落地重置
this.wallSlide = 0;       // >0 表示正在贴墙滑落
this.wallNormal = { x: 0, z: 0 };
this.coyote = 0;          // 土狼时间，离地后 0.12 秒内仍可起跳
this.airDashUsed = false; // 空中冲刺（可选，A3b）
```

**3. jump/fall 分支**

```js
case 'jump': case 'fall': {
  // 土狼时间
  if (this.grounded) this.coyote = COYOTE_T;

  // 二段跳
  if (this.take('jump') && this.airJumps > 0) {
    this.airJumps--;
    this.vy = JUMP_V * 0.88;
    // 特效：脚下一个小气环
    fx.ring(this.pos, 0.6, 0xbfe0ff);
    this.sfx('jump', { pitch: 1.25 });
    this.setState('jump');
    break;
  }

  // 蹬墙反弹
  if (this.take('jump') === false && this.wallSlide > 0) { /* 见下 */ }

  // 贴墙滑落
  if (this.wallSlide > 0 && this.vy < 0) {
    this.vy = Math.max(this.vy, -WALL_SLIDE_SPEED); // -2.4
    // 限制下落，产生"贴墙"手感
  }
}
```

**4. 贴墙检测**

每帧物理后调用一次 `probeWall()`：
- 用 `resolveWorld` 的返回值判断是否被推离
- 若被推离且 `vy < 0` 且角色朝墙方向有输入 → `wallSlide = 0.15`（一个短暂的窗口）
- `wallSlide -= dt`

**5. 蹬墙跳**

在 `wallSlide > 0` 且按 jump 时：
- `vy = JUMP_V * 1.05`
- 水平速度沿墙法线反方向 `6.5`
- `airJumps` 重置为 1（这是关键：蹬墙能重置二段跳，形成"墙间上升"）

**6. 土狼时间**

`coyote` 在 `idle/move/land` 分支里，`!grounded` 但 `coyote > 0` 时仍允许 `take('jump')`。

**7. 常量**

```js
const COYOTE_T = 0.12;        // 土狼时间
const WALL_SLIDE_SPEED = 2.4; // 贴墙下落速度上限
const WALL_JUMP_OUT = 6.5;    // 蹬墙水平弹开速度
const WALL_JUMP_UP = 8.9;     // 蹬墙垂直速度
```

### 验收标准
1. 起跳后 0.1 秒内再按空格，能出第二段跳，高度约为第一段的 0.88 倍。
2. 落地后 `airJumps` 恢复为 1。
3. 从平台边缘走出去（不跳），0.12 秒内按空格仍能起跳（土狼时间）。
4. 贴着墙下落时速度不超过 2.4 m/s。
5. 贴墙时按空格，角色朝反方向弹开，垂直速度高于普通跳。
6. **蹬墙后能再二段跳**（`airJumps` 被重置）。
7. 在两面对墙之间连续蹬墙，能上升 ≥ 3 米。
8. 跳跃总高度：单跳 1.64m → 二段跳累计约 3m → 蹬墙可继续上升。
9. 不改动任何现有招式的 `rise` 窗口，招式升空照常工作。

### 坑
- `resolveWorld` 现有调用点是 `resolveWorld(this.pos, this.vel, world, this._bx, this._bz)`，改返回值不影响调用方，但要确保**所有 return 路径**都返回对象，别只在末尾加。
- 贴墙检测必须在 `separateFighters` 之后，否则会被其他角色推开的位移误判成撞墙。
- 蹬墙时角色朝向要转向墙的反方向（`ry = atan2(-nx, -nz)`），否则动画会反。
- 别让蹬墙在平地生效：要求被推离的位移 > 0.02 米且 `!grounded`。

---

## A4 · 方向性受击指示

### 目标
被击时告诉玩家"从哪个方向来的"。现在是整屏均匀红闪（`style.css` 的 `.dmg`），混战里完全不知道背后有没有人。

### 现状
- `js/hud.js:178` `root.classList.add('dmg')` 加全屏红内阴影。
- `js/fighter.js:648` `receiveHit` 里调 `char.hit(dir.x, dir.z, heavy)` 做角色侧倾（有方向），但 HUD 层没有。

### 改动清单

**1. 新建 4 段弧形指示器（DOM）**

在 `js/hud.js` 里创建 8 个（或 4 个）扇形 div，围绕屏幕中心排布：

```html
<div class="hud-hitdir">
  <i style="--a:0deg"></i>  <!-- 8 个，每 45° 一个 -->
  ...
</div>
```

样式（**内联注入**，不改 `style.css`）：
- 每个 `i` 是一个径向渐变的弧形，分布在屏幕边缘
- 用 `transform: rotate(var(--a)) translateY(-38vh)`
- 触发时 `opacity: 0.9` → 0.4 秒内淡到 0

**2. 触发**

`hud.hitFrom(dirX, dirZ, strong)`：
- 把世界方向转成相对镜头的角度（用 `camera` 的 yaw）
- 算最近的 45° 扇区
- 点亮那个 `i`
- `strong` 为真时用更亮的红色

**3. 调用点**

`js/main.js` 的 `receiveHit` 结果处理处（`applyHitResult` 或 `receiveHit` 分发点），
仅当 `f === G.player` 时调用。

### 验收标准
1. 被正面攻击：指示器出现在屏幕上方。
2. 被背后攻击：出现在下方。
3. 被左侧攻击：出现在左侧。
4. 四人混战同时被两人夹击，两个方向各亮一次。
5. 0.4 秒内淡出，不残留。
6. 指示器不遮挡血条和连击数。
7. 关闭 HUD（如果有这个功能）时不显示。

### 坑
- 镜头是第三人称跟随，yaw 是 `rig` 的朝向，不是 `camera.rotation.y`。查 `js/camera.js` 拿当前 yaw。
- 别用 `requestAnimationFrame` 自己驱动淡出，统一在 `hud.update()` 里递减计时器，避免和主循环脱节。

---

# 第二档

## B3 · 连击伤害递减

### 目标
防止无限连一套带走。这是 PvP 公平性最关键的一条。

### 现状
- `js/fighter.js:537-605` `checkHits`：算 `dmg = h.dmg * dmgMul`，没有递减。
- `js/fighter.js:660-662`：只有浮空 5 次强制落地（`juggle >= 5`），**没有伤害递减**。
- `this.combo` 只是计数（`fighter.js:588`），不参与伤害计算。

### 改动清单

**1. 在 `receiveHit` 里加递减**

受击方维护一个"连段受击数" `this.hitChain`：
- 每次成功受击 `hitChain++`
- `comboT`（现有，受击方 1.5 秒无受击清零）归零时 `hitChain = 0`
- 递减系数：

```js
// 第 1 段 100%，之后每段 -12%，最低 35%
const scale = Math.max(0.35, 1 - (this.hitChain - 1) * 0.12);
dmg = Math.round(dmg * scale * 10) / 10;
```

**2. 破防/弹反/绝招不受递减**

```js
if (info.special || result.type === 'parry' || result.type === 'guardBreak') scale = 1;
```

绝招是 100 气换的，不该被递减。

**3. 给 HUD 一个可读反馈**

递减生效时（`scale < 1`），伤害飘字颜色从白变灰（`0xc8c0b4`），让玩家看得见"这一下变轻了"。

### 验收标准
1. 连续 5 段轻击打木人，伤害为 100% → 88% → 76% → 64% → 52%。
2. 停手 1.5 秒后重新起手，第 1 段回到 100%。
3. 绝招（`special`）永远 100%，不递减。
4. 破防招（`guardBreak: true`）不递减。
5. 弹反的回报伤害不递减。
6. 20 段连招的末段伤害不低于 35%。
7. 数值不受联机影响（各端独立计算，因为受击方权威）。

### 坑
- `receiveHit` 是**受击方权威**（联机时由受害端算），所以 `hitChain` 在受击方身上，天然一致。
- 格挡时 `dmg *= 0.2` 的路径也要走递减，否则格挡的连段不掉血但会一直破防。
- 别用 `this.combo`（那是攻击方的计数），用受击方自己的 `hitChain`。

---

## B2 · 主/副武器双槽

### 目标
一个人带两把武器，E 切换、G 丢弃。这是原版最大的一块未开发基础设施，我们把它接上战斗。

### 现状
- `js/fighter.js:206` `setWeapon(w)`：直接替换，没有槽位概念。
- `js/fighter.js:1003` `WeaponPickups`：地上有武器可以捡。
- `js/fighter.js:144` 构造函数里 `char.setWeapon(this.weapon)`。
- `KEYMAP`（`js/input.js:4-9`）没有 G 键。

### 改动清单

**1. 数据模型**

```js
this.slots = ['sword', null];  // 主槽必有，副槽可空
this.slot = 0;                 // 当前槽
```

`this.weapon` 改成 getter（或每次切换时同步）：
```js
get weapon() { return this.slots[this.slot]; }
```

**注意**：`weapon` 在 `snapshot()`、`checkHits`、`getMove()` 里被大量读取，
用 getter 最省事，但 `Fighter` 是 class，getter 可以。

**2. 切换**

`setWeapon(w)` 的语义改成"填当前槽"。新增：
- `swapSlot()`：切到另一个非空槽
- `dropSlot()`：丢出当前槽的武器（主槽不能丢，除非副槽有武器）

**3. 输入**
- `E`（`pickup`）：地上有武器且靠近 → 拾取并填入**空槽**；两槽都满 → 替换当前槽，旧武器掉地上
- `G`（新增 `swap`）：切换槽位
- `H`（新增 `drop`）：丢弃当前槽（若主槽有副槽，则主副互换再丢）

`KEYMAP` 加：`KeyG: 'swap', KeyH: 'drop'`。
操作说明页（`index.html` 的 help 面板）加两行。

**4. 切换冷却**

切武器有 0.25 秒冷却，期间不能出招，防止"切武器取消后摇"变成无敌帧。

**5. 双手动画**

现有 `char.setWeapon(w)` 会重建武器模型。切槽时调它即可。
但**不要**重建角色身体，只换武器挂点。

**6. 联机**

`snapshot()` 加 `slots` 和 `slot` 两个字段（数组 + 数字）。
`updateRemote` 里同步。

### 验收标准
1. 开局手里是主武器，按 G 无反应（副槽空）。
2. 地上捡一把刀，进副槽，HUD 显示两个武器图标，当前高亮。
3. 按 G 切到刀，`weapon` 变 `blade`，招式表跟着变。
4. 切换有 0.25 秒冷却，期间按键无效。
5. 两槽都满时捡第三把，当前槽的武器掉在地上，可再捡回。
6. 按 H 丢当前武器，地上出现拾取物，手变空拳（`fists`）。
7. 空拳状态能打，能捡武器。
8. 联机：一端切槽，另一端看到武器模型变化。
9. 不破坏现有的招式、连招、绝招。

### 坑
- `snapshot()` 现在发 `w: this.weapon`（字符串），改成 slots 后要**同时发** `w` 保持兼容，否则老客户端会崩。`w` 发当前槽。
- `char.setWeapon` 会 `dispose` 旧武器几何，切太频繁可能有 GC 压力。加一个 0.5 秒的最短间隔。
- AI 的 `pickup` 逻辑会捡武器，双槽后要让它优先填空槽。
- 空手套（`fists`）本来就是 6 种武器之一，空手状态直接 `setWeapon('fists')` 即可，不用特殊处理。

---

## B1 · 远程投掷物（飞镖 / 飞轮 / 火铳）

### 目标
补上中距离。原版三件远程 + "气即弹药" + "远程没有连招"（原版自己承认的短板）。我们补的时候做得比它好：给远程一条"点射→位移→气招"的两段语法。

### 现状
- 6 种武器全近战（`js/moves.js` `WEAPONS`）。
- 没有任何 projectile 代码。
- `checkHits` 只处理近战（武器线段 + 扇形兜底）。

### 改动清单

**1. 三种远程武器的定位**

| id | 名 | 射程 | 特点 | 弹药 |
|---|---|---|---|---|
| `darts` | 飞镖 | 14m | 单发直线，快，伤害 6 | 无限，2 秒间隔 |
| `chakram` | 飞轮 | 11m | 回旋，去程不伤、回程伤，伤害 9 | 无限，2.5 秒 |
| `blunderbuss` | 火铳 | 20m | 霰弹扇形，近距离伤害高 18 / 远处 6 | 需气 20% |

**2. 新文件 `js/projectile.js`**

```js
export class Projectiles {
  constructor(scene) { ... }
  spawn({ owner, type, from, dir, speed, dmg, radius, life }) { ... }
  update(dt, fighters, world) { ... }
  dispose() { ... }
}
```

- 每帧做**扫掠检测**（上一帧位置 → 当前帧位置的线段，对每个 fighter 的碰撞柱做距离判定），避免高速穿透。
- 命中后：调 `fighter.receiveHit({dmg, knock, dir, push}, attacker)`，走统一管线。
- 撞墙（用 `world.colliders` 的 AABB 检测）就消失并留一个火花。
- 飞轮回旋：飞到 `life*0.5` 后反向飞回起点，回程才判伤害。

**3. 招式表**

在 `js/moves.js` 加三个武器块，每把 4 招（比近战少，符合远程的特性）：
- `light1` 单发点射
- `dashAtk` 后撤步 + 射击（唯一位移）
- `special` 气招
- `airAtk` 空中点射

**4. "两段语法"**

远程不能连招，但要能"点射 → 位移 → 气招"：
- 点射后 0.3 秒内按方向 + 闪避 → 后撤步（`dashAtk` 的位移段）
- 后撤步中按气招 → 气招从后撤位置放出，不是原地

这条是我们在原版之上的改进，写进 README。

**5. 弹药/气**

飞镖飞轮无限但**有射击间隔**（`light1` 的 `dur` 就是间隔），不额外做弹药 UI。
火铳的气招消耗 20 气（`qiCost: 20`），需要改 `special()` 辅助函数支持传气量。

**6. 拾取**

三种远程武器要出现在 `mb.weaponSpawns` 里。给每张图加 1 个。

**7. HUD**

不需要弹药 UI。但气招的 20 气要在气条上有可读反馈（C2 任务会一起解决）。

### 验收标准
1. 拿着飞镖按轻击，射出一枚，飞 14m 后消失。
2. 命中木人，掉 6 血，出现火花。
3. 面对墙壁射击，弹道到墙消失。
4. 高速飞行不会穿透角色（在 30 FPS 下测，因为扫掠检测）。
5. 飞轮去程不伤，回程伤。
6. 火铳气不足时提示"气不足"，不消耗。
7. 五种近战武器的所有招式**完全不受影响**。
8. 联机：远程命中的伤害同步正确（走 `receiveHit` 的现有同步）。

### 坑
- `checkHits` 里的 `HIT_R` 是近战判定半径，远程别复用，单独设 `PROJ_R = 0.35`。
- 远程武器在 `WEAPONS` 表里要有 `reach`，但 `checkHits` 的近战路径要跳过它们（用 `WEAPONS[w].ranged === true` 判断）。
- 火铳的霰弹是 5 条射线，别做成 5 个独立 projectile 各自算伤害，会重复命中同一个目标。用"每帧对每个目标只结算一次"。

---

## B4 · 四方阵 + 团队模式

### 目标
原版最标志性的多人图 + 团队玩法。我们的联机现在只有自由混战（FFA）。

### 现状
- 5 张图，无对称竞技场。
- `js/net.js:14` `MAX_PLAYERS = 6`。
- `G.mode` 只有 `attract / level / free / online`。
- **没有 `team` 字段的玩法逻辑**（`Fighter.team` 存在，但只用于 `checkHits` 排除队友；`main.js:474` 里闯关模式设 `team='hero'`，bot 设 `team='foe'`）。

### 改动清单

**1. 新地图 `js/maps/square.js`**

原创的对称竞技场，只借"四角对称"这一通用结构：
- 尺寸 60×60，方形
- 四角各一个 2 米高的高台（8×8 米），四条通道
- 中央下沉 0.5 米（用 `ramp` 做缓坡，不做台阶，避免卡人）
- 四角高台各放一个血包 + 一个武器架
- 中央立一座**原创的**石制日晷（不要复刻原版的任何具体装饰）
- 光照用 `standardLights`，配色自己定

在 `js/world.js` 的 `ALL` 数组加一项，`MAPS` 自动收录。

**2. 团队模式**

```js
// G.mode 新增 'team'
// G.teams = { a: [], b: [] }
// Fighter.team = 'a' | 'b'
```

- 建房时房主可设"玩法"：自由混战 / 团队死斗
- 自动分配队伍（按加入顺序交替）
- 队友伤害：`checkHits` 已经排除同 `team`（`fighter.js:545`），确认生效
- 队伍配色：A 队暖色、B 队冷色，角色袍色强制覆盖
- 结算：哪队击杀总数先到目标

**3. 团队 HUD**

- 顶部显示两队比分
- 队友头顶血条已经支持（`hud.js` 的 `.ebar.ally` 青绿色），确认接到 `team` 字段

**4. 联机同步**

- `snapshot()` 加 `tm` 字段（team）
- 房间配置广播加 `mode: 'ffa' | 'team'`

### 验收标准
1. 地图列表里出现"四方阵"，能正常加载，无穿模、无卡地形。
2. 四角高台可跳上去，中央下沉可走进去。
3. 团队模式：2v2 时队友打不到队友（`checkHits` 排除）。
4. 队伍配色正确：A 队暖、B 队冷。
5. 顶部显示两队比分。
6. 一队达成击杀目标时，结算显示获胜队伍。
7. 自由混战模式不受影响。
8. 联机 4 人团队对战，两端看到一致的队伍分配和比分。

### 坑
- `separateFighters` 不能因为队友就不推挤——物理上还是要分开。
- AI 的 `findTarget` 要排除队友，否则 bot 会追着队友打。
- `G.mode === 'team'` 要加到所有 `G.mode` 的判断点（搜索 `G.mode ===`），漏一个就出 bug。

---

# 第三档

## C2 · 气分档 + 兵器人格

### 目标
气不是"满 100 放一招"，而是每把兵器有不同的分段阈值。原版近似的做法是 60/100 两档 + 少数例外；我们做得更明确：**每把兵器一套气阈值**。

### 现状
- `js/moves.js:416` `special(m, inv)`：硬写 `m.qiCost = 100`。
- `js/fighter.js:242` `if (mv.qiCost) { if (this.qi < mv.qiCost) return false; }`。
- 气上限 100，通过 `Math.min(100, ...)`。

### 改动清单

**1. 每兵器气表**

```js
const QI_TIERS = {
  sword:     { small: 40, big: 100 },
  blade:     { small: 50, big: 100 },
  spear:     { small: 45, big: 100 },
  daggers:   { small: 25, big: 60 },   // 高频小招
  hammer:    { small: 70, big: 100 },  // 一发定生死
  fists:     { small: 35, big: 80 },
  darts:     { small: 30, big: 60 },
  chakram:   { small: 40, big: 100 },
  blunderbuss:{ small: 20, big: 60 },  // 廉价破防
};
```

**2. 小气招**

每把兵器加第二套气招 `specialSmall`（消耗 `small`）：
- 伤害是大气招的 45%
- 无无敌帧（大气招有）
- 冷却短

`Q` 键：气够 100 放大的，够 small 不满 100 放小的。
输入逻辑：`if (qi >= big) special else if (qi >= small) specialSmall`。

**3. 气条可视化**

气条上画两条刻度线：`small` 位置一条细线，100 是满。
未达到 small 时气条是暗色，达到 small 变金，达到 big 闪光 + "绝招就绪"。

**4. 挨打涨气**

现状已经涨（`receiveHit` 里 `qi + 5`）。改成**按伤害比例涨**：
```js
this.qi = Math.min(100, this.qi + dmg * 0.35);
```
挨打越重涨越快，让劣势方有翻盘筹码（原版的核心设计）。

### 验收标准
1. 每把兵器有大小两套气招，数值符合表格。
2. 气 30 时用剑按 Q，提示"气不足（需 40）"，不放。
3. 气 45 时用剑按 Q，放出小气招。
4. 气 100 时用剑按 Q，放大气招（有无敌帧）。
5. 双刺气 25 就能放小气招，高频释放。
6. 挨 50 点伤害，气涨约 17.5。
7. 气条上有 small 阈值刻度。
8. 大气招的伤害与改动前一致（不改平衡）。

### 坑
- 现有 `special` 招式在 `MOVES` 里，`startMove('special')` 有硬编码的 `qi >= 100` 检查（`fighter.js:285, 331`），要一起改。
- AI 的 `f.qi >= 100 && ... f.press('special')`（`ai.js:136`）要改成按 tier 判断。
- 联机：气是本地权威，快照里已经同步（`snapshot` 的 `qi`），不用额外处理。

---

## C1 · 招式密度扩充

### 目标
原版每把兵器 12–18 个输入、地面+空中两张表。我们每把 10 招、只有 1 个空中招。

### 改动清单

**每把兵器新增 4 个输入：**

**1. 空中派生表（×2）**
- `airLight1` / `airLight2`：空中二连（现有 `airAtk` 保留为第三段）
- 落地可接地面招（现有的 `air` 落地逻辑已经支持）

**2. 方向派生（×2）**
- `upAtk`（前上 + 轻）：挑空
- `downAtk`（后下 + 重）：下劈，破防

**每把兵器 10 → 14 招，6 把共 84 招。**

**3. 派生逻辑**

在 `js/fighter.js` 的 cancel 窗口里加：
```js
// 空中普攻连段
if (this.moveId === 'airAtk' && !this.grounded) {
  if (this.take('light')) nid = 'airLight2';
}
```

**4. 招式名**

每把兵器的每个新招都要有中文名，且风格统一（两个字或四个字）。

### 验收标准
1. 6 把兵器各 14 招，总数 84。
2. 空中按轻击能打两段，第二段能接 `airAtk`。
3. 招式名不重复、不空。
4. 每招的 `dmg` 与同层级现有招式相当（±30%）。
5. 所有新招通过 jsc 语法检查。
6. 招式表 UI（`js/plugins/commands.js:368`）自动列出新招。

### 坑
- 新增招式必须写 `cancelAt` 和 `next`，不写会卡住。
- 姿势（pose）要对着真实骨骼调，不要凭感觉写角度。参考现有 `STYLE` 的数值。
- 空中招的 `air: true` 必须设，否则地面会放出来。

---

## C3 · 拼刀（同帧相杀）

### 目标
原版只在大刀上做了个"错刀流"就停了。我们做成通用规则——这是武侠动作游戏最有戏剧性的瞬间。

### 改动清单

**1. 检测**

在 `checkHits` 里，如果两个 fighter 在同一帧（误差 < 0.033 秒）互相命中：
- 双方都进入 `clash` 状态
- 双方都不掉血
- 巨大的火花 + 镜头震 + 一个短促的金属碰撞音

**2. 角力**

`clash` 状态持续 0.6 秒：
- 双方角色保持出招姿势
- 屏幕上出现"按住攻击键"的提示（可选）
- 按得久的一方获胜，对方进入 0.4 秒硬直

**3. 简化版（如果时间不够）**

先只做"同帧相杀 → 双方弹开 → 无伤害"，角力系统作为后续。

### 验收标准
1. 双方同时出轻击并互相命中，双方都不掉血。
2. 出现明显的火花和音效。
3. 双方被弹开 1.5 米。
4. 一方攻击、一方格挡，不算拼刀。
5. 联机：两端都判定为拼刀（用受击方权威 + 攻击方确认）。

### 坑
- 判定"同帧"要留足够容差，联机延迟下 33ms 太严，用 60ms。
- 拼刀不能和弹反冲突：弹反优先。

---

## C4 · 闯关剧情化（截取版）

### 目标
原版 9 关有文字简报 + 即时演算过场。我们不做 9 关，做 **5 关**，每关有简报、Boss、胜利条件差异。

### 改动清单

**1. 关卡结构**

```
第 1 关：古刹 · 清场（现有闯关的前 3 波压缩成 1 关）
第 2 关：竹海 · 限时（90 秒内击败 N 人）
第 3 关：雪峰 · Boss（现有 Boss 之一）
第 4 关：江南镇 · 保护（护送一个 NPC 走完一段路）
第 5 关：枫谷 · 终局 Boss（二段形态）
```

**2. 简报**

每关开始前一个全屏文字面板：关卡名、一句剧情、胜利条件。可跳过（Esc）。

**3. 过场**

不做 3D 过场动画。做**镜头推拉**：关卡开始时镜头绕角色转 180° 再回到背后，2 秒，配一行字。

### 验收标准
1. 5 关依次解锁。
2. 每关有简报面板，可跳过。
3. 每关胜利条件不同且生效。
4. 第 3、5 关有 Boss。
5. 通关后能重玩任意一关。

### 坑
- 现有的闯关模式是"无限波次"，改成 5 关是**破坏性改动**。保留旧模式，新增"剧情模式"入口。

---

## C5 · 地图扩充 5 → 8

### 改动清单

新增 3 张原创地图：

| id | 名 | 特色 |
|---|---|---|
| `cliff` | 断崖 | 窄道 + 深渊，地形杀为主（`killY` 设浅） |
| `courtyard` | 庭院 | 封闭小场地，适合 1v1（四方阵之外的小图） |
| `lake` | 湖心 | 浅水 + 浮台，移动受限 |

每张图：
- 原创，不复刻任何现有作品的布局
- 有独特地形机制
- 至少 2 层高度
- 3 个血包点

### 验收标准
1. 地图列表 8 张，都能加载。
2. 每张图 `bounds` 合理，不会走出边界。
3. 每张图 `groundAt` 正确，角色不会悬空或陷地。
4. 每张图有独立的光照与色调。
5. 每张图至少 2 层可站立高度。

---

# 2. 审核流程（Claude 负责）

每个任务交付后，我按以下顺序审：

### 第一关：静态检查
```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc \
  /tmp/chk2.js -- <所有改动文件>
```
任何语法错误直接打回。

### 第二关：契约检查
- 有没有改 `js/audio.js` / `style.css`？→ 打回
- 有没有新增依赖？→ 打回
- 有没有改现有招式的数值？→ 打回（除非任务要求）
- 有没有破坏 `snapshot()` 的字段兼容性？→ 打回

### 第三关：功能验证（浏览器实测）
起本地服务，用 CDP 驱动：
```bash
python3 /tmp/xiaren_server.py   # 端口 8790
```
逐条跑该任务的"验收标准"，把实测数据贴进审核报告。

### 第四关：回归
每个任务必须通过这套回归：
1. 五张地图都能加载
2. 六种兵器都能出招
3. 闯关模式能打到第 3 波
4. 自由混战能开
5. 联机建房 + 加入成功
6. 帧率不低于改动前

### 审核产出

每个任务我出一份 `docs/review-<任务编号>.md`：
- 通过 / 打回
- 逐条验收标准的结果（实测数字）
- 发现的问题（file:line）
- 需要返工的具体点

---

# 3. 可选加餐（原版的四个洞，我们的差异化）

这些不是"补原版"，是"比原版多做"。优先级低于上面，做完上面再考虑。

| 项目 | 说明 |
|---|---|
| **投技 / 拆投** | 原版完全空白。每把兵器一条贴身 Catch→二选一分支→对手拆投 |
| **连招图鉴** | 原版让玩家自学二十年。我们做成游戏内可查的连段树 |
| **训练场** | 木人 + 无限气 + 输入回放 + 帧数显示。原版没有，这是最容易获得社区口碑的 |
| **武器抢夺** | 双槽上线后，贴身按 H 可以抢对方武器 |

---

# 4. 怎么开始

1. 把仓库交给 GPT，告诉它先读 `docs/PLAN-FOR-GPT.md`。
2. 从 **A2** 开始做，做完自测、写 changelog、交给我。
3. 我审完出 `docs/review-A2.md`，通过后 GPT 再做 A1。
4. 一个任务一次交付，**不要一口气做三个**——出了问题定位不到。
