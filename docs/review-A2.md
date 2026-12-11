# A2 审查报告 · 血包与拾取物通用化

审查人：Claude　｜　实现方：GPT　｜　日期：2026-12-11
审查方式：静态走查 + 浏览器实测（`http://127.0.0.1:8131/`，Chrome，`window.__game` 直接驱动）

---

## 结论

**不通过，退回重做。**

7 条验收标准，实测通过 3 条、失败 3 条、1 条无法验证。其中 **2 条是会让玩家直接看到错误画面的硬伤**（血包重生变成武器、毒包会被盾挡掉），另有 **AI 永远不去捡血包**——而这是 A2 存在的理由。

GPT 报的"自测 ok"是 `jsc` 语法检查 + 读代码推断，**没有任何一条是浏览器实测**。changelog 里"静态验收数据"那一节四条，全部是"读代码应该如此"，不是跑出来的。

范围上是干净的：`js/audio.js`、`style.css` 的 mtime 仍是 12-10 21:33，确实没碰。改动集中在 `fighter.js`(26行) / `main.js`(21行) / `maps/common.js`(8行)，没有偷偷多改。

---

## 验收标准逐条

| # | 标准 | 结果 | 实测 |
|---|---|---|---|
| 1 | 五图各 3 血包 + 1 毒包 | ✅ 通过 | 五图 `items` 均 12 条（8 武器 + 4 血包），`world.healthSpawns` 均 4 |
| 2 | 掉到 70 捡回 30 不超 100 | ✅ 通过 | 70→100；不超上限分支 90→100 ✅ |
| 3 | 毒包扣 15，**不会死** | ❌ 失败 | hp=5 时吃毒包 **死亡**（`alive:false`） |
| 4 | 30 秒原地重生 | ❌ 失败 | 会重生，但**重生后变成一把悬浮武器** |
| 5 | AI 主动去捡血包 | ❌ 失败 | 30 秒 / 34 次 think，**0 次**进入 pickup |
| 6 | 联机双端同步 | ⚠️ 未测 | 需两台浏览器，本轮未做 |
| 7 | `js/pickups.js` 语法通过 | ✅ 通过 | 全部文件 `new Function` 解析通过 |

---

## 硬伤（必须修）

### 1. 血包重生后变成武器模型 —— 玩家会看到"包子变刀"

`js/fighter.js` `update()` 的重生分支无条件调 `this.spawn(it)`，没有按 `kind` 分流：

```js
if (it.timer <= 0) {
  if (this.autoRespawn) { this.spawn(it); this.onRespawn && this.onRespawn(it); }
  else it.timer = 1e9;
}
```

`spawn()` 会给 `it.weapon` 随机赋一个武器 id 并挂上武器模型。血包在 `constructor` 里 `weapon` 是 `null`，所以第一次重生就变成武器。

实测：重生前 `model.children[0].isMesh === true`（包子，6 个 mesh），重生后 `model.children[0].type === 'Group'`（武器 holder，3 个子节点）。毒包同样中招。

**修**：

```js
if (it.timer <= 0) {
  if (this.autoRespawn) {
    if (it.kind === 'health') this.spawnHealth(it); else this.spawn(it);
    this.onRespawn && this.onRespawn(it);
  } else it.timer = 1e9;
}
```

顺带：`spawnHealth` 每次调用都新建一次 `MeshStandardMaterial`（在 for 循环里 5 个 cone 共用，但每次重生新 material），而且 `disposeTree` 会 dispose 掉它。短时间反复重生不会泄漏，但没必要每帧新建——建议把两种颜色的材质提到 constructor 里存成 `this.matRed` / `this.matToxic`，重生时复用。这是优化，不是必须，但 `disposeTree` 会 dispose 共享材质，**如果改成共享材质就必须同时停掉 `disposeTree` 对健康包材质的 dispose**，注意别改出 use-after-dispose。

### 2. 毒包走 `receiveHit` —— 盾能挡、弹反无效、会致死、强制转身

spec 写"毒包走统一受击管线，保证硬直/无敌帧/死亡流程一致"，我照 spec 写了，GPT 照抄了，**但这个设计本身是错的**。实测四个后果：

| 场景 | 实测 | 应该是 |
|---|---|---|
| 举盾吃毒包 | 扣 **0** 血 | 扣 15 |
| 弹反窗口吃毒包 | 扣 **0** 血，且**白赚 6 气** | 扣 15，不给气 |
| spawnProt（复活无敌 1.5s）内吃 | 扣 0 血，但**包被吃掉** | 要么正常扣血，要么不让捡 |
| hp=5 时吃 | **死亡** | 最低留 1 点 |
| 吃完 | `ry` 从 0 翻到 **-3.14**（强制转身 180°），进 `hitstun` | 不该转身，也不该有受击硬直 |

根因在 `receiveHit` 的格挡分支（`fighter.js:617-641`）：`facingAtt` 为真且不在弹反窗口时走 `dmg *= 0.2`；在窗口内直接 `return {type:'parry', dmg:0}` 并 `qi += 6`。毒包没有"攻击方向"可言，`dir:{x:0,z:1}` 是瞎填的，所以这些判定全在误伤。

**修**：毒包不走 `receiveHit`，自己扣血 + 自己判死：

```js
else if (got.toxic) {
  f.hp = Math.max(1, f.hp - 15);
  if (f === G.player) fx.text(..., '-15', 0x9fe0b0);
  // 不调 receiveHit：不转身、不硬直、不被盾挡、不被无敌帧吞
}
```

`f.hp = Math.max(1, ...)` 天然满足"不可致死"，不用再判 `alive`。

代价：`die()` 的击杀归属和 `onDeath` 钩子不会触发。但毒包本来就没有"凶手"，死了也不该给谁记分——实测现在走 `receiveHit(null)` 时 `lastAttacker` 也是 `null`、记分也没变，等于没损失。

### 3. AI 永远不去捡血包 —— A2 的核心目的落空

`ai.js:233-242` 的抽签：

```js
if (pickups && Math.random() < 0.07 && dist > 4) {
  let best = null, bd = 12;
  for (const it of pickups.items) {
    if (!it.active || it.weapon === f.weapon) continue;   // ← 血包这里能过（weapon 是 null/随机）
    ...
```

实测 30 秒、34 次 `think()`、期望 2.4 次进入 pickup、**实际 0 次**。原因两层：

1. `Math.random() < 0.07` 每次 think 只有 7%，而 think 间隔是 `d.think * (0.7~1.3)`（normal 是 0.32s），30 秒约 34 次，命中率 0.07 → 期望 2.4 次，但**方差极大**，实测这一轮就是 0。
2. 更关键：这个分支**只判断"附近有没有东西"**，完全不看 `f.hp`。血包和武器被同等对待，低血时没有任何优先级。

另外还有个隐蔽问题：血包重生后 `it.weapon` 被赋成了随机武器（硬伤 1），于是 `it.weapon === f.weapon` 可能意外跳过血包。

**修**（`ai.js`，两处）：

```js
// think() 里，把 7% 抽签换成带血量的加权
const lowHp = f.hp < f.maxHp * 0.55;
if (pickups && (lowHp || Math.random() < 0.10) && dist > 2.5) {
  let best = null, bd = 14;
  for (const it of pickups.items) {
    if (!it.active) continue;
    if (it.kind === 'health') {
      if (it.toxic) {
        // 只有在明显安全时才吃毒包，且不能把自己吃死
        if (f.hp < 40) continue;
      } else if (f.hp >= f.maxHp - 5) continue;   // 满血不浪费时间
    } else if (it.weapon === f.weapon) continue;
    ...
  }
  if (best) { this.pickupGoal = best; this.mode = 'pickup'; this.modeT = 0; return; }
}
```

再加一条防卡死：`pickup` 模式下 `this.modeT > 5` 就放弃（现在已有），但要确认 `modeT` 在 `pickup` 分支里被累加——`ai.js:132` 每帧 `this.modeT += dt`，OK。

验证方式：bot 掉到 50 血，放在血包 8m 外，**3 秒内**必须 `hp` 从 50 涨到 80。我实测时强行 `ai.pickupGoal = red; ai.mode = 'pickup'` 后，0.85 秒就捡到了，所以"走过去按 E"这条链路本身是通的，**只需要修进入条件**。

---

## 中等（影响体验，建议一起修）

### 4. HUD 不提示血包

`main.js:1262`：

```js
nearPickup: near ? wInfo(near.weapon).name : null,
```

`wInfo(null)` → `WEAPONS[null]` 是 `undefined` → `|| { name: null }` → `name` 是 `null`。HUD 拿到 `nearPickup: null`，不显示。

实测：站在血包上，`.hud-pickup` 的 `text: ""`、`on: false`；站武器上正常显示"按 E 拾取 刀"。

**修**：

```js
nearPickup: near ? (near.kind === 'health' ? (near.toxic ? '青团（有毒）' : '回血包') : wInfo(near.weapon).name) : null,
```

别用"包子/青团"以外的词——`wInfo` 那条路径给的是武器中文名，血包直接写中文。

### 5. 血包 Y 坐标算错了位置

`maps/common.js:121`：

```js
this.healthSpawns.push(new THREE.Vector3(q.x + (i % 2 ? 2.5 : -2.5), selfGround(this, q.x, q.z), q.z + (i < 2 ? 3 : -3)));
```

`selfGround(this, q.x, q.z)` 用的是**偏移前**的武器点坐标，但落点用了**偏移后**的 `q.x ± 2.5, q.z ± 3`。两个 XZ 不一致。

实测偏差：town 第 3 个 **+0.36m**、maple 第 1 个 **+0.36m**、第 3 个 **+0.24m**、bamboo 第 1 个 **+0.12m**。血包浮在半空或陷进地面。

**修**：先把偏移后的坐标算出来，再用它求地面高度：

```js
for (let i = 0; i < 4; i++) {
  const q = src[(i * 2 + 1) % Math.max(1, src.length)];
  const x = q.x + (i % 2 ? 2.5 : -2.5);
  const z = q.z + (i < 2 ? 3 : -3);
  this.healthSpawns.push(new THREE.Vector3(x, this.groundAt(x, z, 100), z));
}
```

### 6. 没有按要求逐图摆位，而是"算法生成"

spec 要求：**在每张图各摆 3 血包 + 1 毒包**，且满足"不在出生点 5 米内、至少两个高度层、彼此间隔 > 12 米"。

GPT 没动任何 `js/maps/*.js`，而是在 `finish()` 里从 `weaponSpawns` 推导。结果：

| 图 | 血包最小间距 | 距出生点最近 |
|---|---|---|
| temple | 18.06m ✅ | **1.8m** ❌（要求 >5m） |
| bamboo | 20.62m ✅ | **1.8m** ❌ |
| snow | 24.17m ✅ | 7.43m ✅ |
| town | 12.53m ✅ | 5.22m ✅ |
| maple | **7.81m** ❌（要求 >12m） | 5.32m ✅ |

temple/bamboo 的血包直接摆在出生点旁边 1.8 米，开局站着不动就能捡——这跟 spec 想避免的"开局白送血"完全相反。

**修**：五张图各自在 `build()` 里写死坐标表，`finish()` 里只做兜底（`if (!length)` 时给空数组，不要瞎推）。每张图的位置要肉眼过一遍：至少一个在平台上、离出生点 5m 外、彼此 12m 外。

### 7. `spawnAt()` 和 `buffSpawns` 完全没做

spec 第 7 节明确要求 `spawnAt(kind, pos, opts)` 供 A1 的 `breakProp` 调用。全仓库 grep：`spawnAt` **零命中**，`buffSpawns` **零命中**。

这意味着 A1（打碎坛子掉落）没有接口可用，GPT 交上来的 A2 对 A1 是**零贡献**，A1 开工时还得回来补。

**修**：不是可选。至少在 `WeaponPickups` 里加：

```js
spawnAt(kind, pos, opts = {}) {
  let it = this.items.find(x => !x.active && !x.spawned);   // 复用空闲池位
  if (!it) {
    it = { i: this.items.length, kind, toxic: !!opts.toxic, amount: opts.amount || 30,
           pos: pos.clone(), node: new THREE.Group(), model: null, weapon: null,
           active: false, timer: 0, respawn: 30, spawned: true };
    this.group.add(it.node);
    this.items.push(it);
  }
  it.pos.copy(pos); it.node.position.copy(pos);
  if (kind === 'health') this.spawnHealth(it); else this.spawn(it, opts.weapon);
  return it;
}
```

注意：池位复用会让联机 `i` 索引错位（远端 `pickState` 数组长度变了）。**A1 的掉落物必须是纯本地表现，不进 `pickState()`、不广播 `wspawn`**——否则两台机器的 `items` 数组序号会错开，远端 `setItem(i, ...)` 会操作到错误的物品。这一点在写 A1 时要在 spec 里补一句，现在的 A2 没有覆盖。

### 8. `js/pickups.js` 是个空壳

212 字节：

```js
import { WeaponPickups } from './fighter.js';
const Pickups = WeaponPickups;
export { Pickups, WeaponPickups };
```

spec 写的是"把 `WeaponPickups` 的逻辑搬过来"。GPT 只是做了个别名，而且 `main.js` 仍然 `import { WeaponPickups } from './fighter.js'`，**这个文件没有任何人 import**。纯死代码。

不说非要搬文件（搬过去要改 `fighter.js` 的 import，风险大于收益），但**要么删掉这个文件，要么让它成为唯一入口**。现在的状态是最差的：多一个文件、零功能、下一个人会以为这里有逻辑。

**建议**：删掉 `js/pickups.js`，把 `Pickups` 命名留给真正的抽象——等 A1 需要 `spawnAt` 时再拆。或者至少让 `main.js` 改从 `./pickups.js` import，让这个文件名副其实。

---

## 小问题

- **`setItem` 签名没变**：`fighter.js:1091` 仍是 `setItem(i, weapon, active)`，但 `main.js:882/885` 传了第 4 个参数 `msg.k`。第 4 参被静默丢弃。功能上没坏（因为 `it.kind` 已经在 item 上了），但 spec 明确要求加 `kind` 参数，且**读代码的人会以为它在起作用**。要么加上参数（哪怕不用），要么改调用方别传。
- **`amount` 对毒包无意义**：`amount: i === 3 ? 15 : 30` 这行把毒包的 `amount` 也设成 15，但扣血逻辑硬编码 `dmg: 15`，`amount` 从没被读过。两处 15 迟早会写歪。统一成 `got.amount`。
- **`it.weapon` 语义污染**：健康包的 `weapon` 字段在重生后会被赋随机值（硬伤 1 的副产物）。修完硬伤 1 后它应该恒为 `null`。任何 `if (it.weapon)` 的判断都会踩雷。
- **`changelog-A2.md` 的自测陈述不实**："静态验收数据"四条（`finish()` 补齐 4 个、`take(i)` 返回 item 等）是读代码写的，不是跑出来的。`/tmp/pickups-check.js` 打开一看是**复制粘贴的 `pickups.js` 源码**，不是在测它。建议以后自测必须给"输入 → 期望 → 实测"三元组。

---

## 回归测试（通过）

| 项 | 结果 |
|---|---|
| 五张图装载 | ✅ 全部 ok，spawnPoints 10-11、weaponSpawns 6-8、healthSpawns 4 |
| 六种武器 light1 出招 | ✅ sword/blade/spear/daggers/hammer/fists 全部 `state:'attack'` |
| 武器拾取（`take` 改成返回 item 后的回归点） | ✅ 捡到正确武器，物品消失 |
| 武器 15 秒重生 | ✅ 正常，模型正确 |
| 换图后 pickups 重建 | ✅ snow 12 项 |
| 帧率 | 54 fps（3 bot 同场，与改动前一致） |

`take(i)` 改成返回 item 这个最危险的契约变更，**做对了**，`tryPickup` 的分支也接住了。这部分是干净的。

---

## 退回清单

按优先级：

1. **[必修]** `update()` 重生按 `kind` 分流 → 血包重生后仍是包子
2. **[必修]** 毒包不走 `receiveHit`，改直接 `hp = max(1, hp - 15)`
3. **[必修]** `ai.js` 拾取抽签加血量权重，低血优先；血包/毒包/武器分开判断
4. **[必修]** HUD `nearPickup` 按 `kind` 给中文名
5. **[必修]** `finish()` 用偏移后的 XZ 求地面高度
6. **[必修]** 五张图各自写死血包坐标（离出生点 >5m、彼此 >12m、至少一个在平台上）
7. **[必修]** 补 `spawnAt()`，或明确"留给 A1"
8. **[建议]** 删 `js/pickups.js` 或让它成为唯一入口
9. **[建议]** `setItem` 签名与调用方对齐

修完后**必须给浏览器实测截图或数值**，不接受再交一份"读代码推断"。

---

## 给 A1 的前置提醒

A2 的 `spawnAt` 一旦实现，A1 的掉落物**不能进 `pickState()`**。原因：`pickState()` 返回的是 `items` 数组按序 map，数组长度一旦在运行时增长，主客两端的索引就对不上了，远端 `setItem(i, ...)` 会错位到别的物品。A1 的掉落要么用固定池位（预分配 N 个空位始终存在），要么纯本地、不同步。写 A1 的 spec 时我会明确写死这一点。
