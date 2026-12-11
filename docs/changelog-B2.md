# B2 · 主/副武器双槽

## 目标

一个人带两把武器，`G` 切换、`H` 丢弃、`E` 拾取（优先填空槽）。这是原版最大的一块未开发基础设施。

## 改动

### `js/fighter.js`

**数据模型**

```js
this.slots = [opts.weapon || 'sword', opts.weapon2 || null];
this.slot = 0;
this.swapCd = 0;
```

`this.weapon` 改成存取器：

```js
get weapon() { return this.slots[this.slot] || 'fists'; }
set weapon(w) { this.slots[this.slot] = w; }
```

用存取器而不是每帧同步一个镜像字段，是因为 `weapon` 在 `snapshot()`、`checkHits()`、`getMove()`、`weaponInfo`、动画里被大量读取，任何一处漏同步都会造成"手上是刀、招式表是剑"的分裂状态。

**`setWeapon(w)`** 语义改成"填当前槽"，其余行为（重建模型、`_wset`、`endTrails`）不变。

**`swapSlot()`**：另一槽有武器才生效；出招/受击/倒地/被击飞中不能切（只允许 `idle/move/land/block/jump/fall`），免得用来取消后摇；切换后 `swapCd = 0.25`。

**`dropSlot()`**：返回丢出的武器 id。
- 主槽丢、无副槽 → 退化成空手（`'fists'`，拳本来就是六种武器之一，招式表完整）
- 主槽丢、有副槽 → 副武器提到主槽，丢原来那把
- 副槽丢 → 副槽清空，切回主槽

**`gainWeapon(w)`**：优先填空的副槽；两槽都满就换下当前槽，返回旧武器 id 由调用方丢到地上。

**`tryStartAttack()`** 开头加 `if (this.swapCd > 0) return false;`——这是"切武器不能取消后摇"的落点。

### `js/input.js`

```js
KeyG: 'swap', KeyH: 'drop',
```

手柄：`LB` 单独按 = 切槽（`edge(4) && !cur[5]`）。`LB+RB` 仍是绝招，所以要排除同时按着 RB 的情况。

### `js/fighter.js` 状态机

- `idle/move/land` 分支：`take('swap') → swapSlot()`；`take('drop') → dropSlot()` 后回调 `ctx.onDrop(f, w)`。
- `jump/fall` 分支：也允许 `swap`（空中换武器是合理操作，落地前换好）。

### `js/main.js`

- `tryPickup` 改用 `gainWeapon`，被换下的武器走 `dropWeaponAt()` 掉在脚边。
- 新增 `ctx.onDrop(f, w)` + `dropWeaponAt(f, w, at)`：在角色正前方 0.6m 生成一个 `dynamic` 武器拾取物，给一点向前向上的初速做抛物线，30 秒寿命（复用 A1 的 `spawnAt`）。

### `js/hud.js`

`#hudWeapon` 换成 `#hudSlots`，两格小标签：

```js
let slotKey = '';
function updateSlots(p) {
  const key = slots.map(s => s || '').join('|') + '#' + p.slot;
  if (key === slotKey) return;      // 只在真的变化时才动 DOM
  ...
  d.classList.toggle('on', i === p.slot && !!id);
  d.classList.toggle('empty', !id);
}
```

每帧都跑，所以必须做 key 比较短路，不能每帧重建。

### `style.css`

`.hud-weapon` 换成 `.hud-slots` / `.hud-slot` / `.hud-slot.on` / `.hud-slot.empty`。当前槽金色发光，空槽 45% 透明显示 `—`。

### 联机

`snapshot()` 同时发 `w`（当前武器，老客户端兼容）和 `sl`（两槽数组）+ `sn`（当前槽索引）。`updateRemote` 还原：

```js
if (Array.isArray(s.sl) && s.sl.length === 2) {
  const n0 = s.sl[0] || 'fists', n1 = s.sl[1] || null;
  const nSlot = s.sn === 1 && n1 ? 1 : 0;
  if (n0 !== this.slots[0] || n1 !== this.slots[1] || nSlot !== this.slot) this._wset = false;
  this.slots[0] = n0; this.slots[1] = n1; this.slot = nSlot;
}
if (s.w !== this.weapon) this.setWeapon(s.w);
```

`_wset = false` 那一行是必须的：`this.weapon` 是 getter，槽位一改它立刻就等于 `s.w` 了，后面 `if (s.w !== this.weapon)` 会判成"没变"，武器模型不重建，远端看到的还是旧武器。

地上的掉落物**不同步**（和 A1 打碎坛子掉落一致：两端道具数量不同，索引会错位）。对方看到的是"你手上换成了什么"，不是"你脚下多了什么"。

### `js/ai.js`

捡武器判定从 `it.weapon === f.weapon` 改成 `f.slots.includes(it.weapon)`——双槽后，副槽已有的武器不值得再跑一趟。

## 验收（浏览器实测，temple / town）

| 检查项 | 期望 | 实测 |
|---|---|---|
| 开局槽位 | `['sword', null]` | ✅ |
| 副槽空时按 G | 无反应 | `swapSlot() → false` ✅ |
| 捡刀 → 进副槽 | `['sword','blade']`，手上仍是剑 | ✅ |
| HUD 两格 | 剑高亮 / — 空 | ✅ |
| 按 G 切刀 | `weapon: blade`，`weaponInfo.name: 刀` | ✅ |
| 切换冷却 | 0.25s | `swapCd: 0.25` ✅ |
| 冷却期间切槽 | 无效 | `false` ✅ |
| 冷却期间出招 | 打不出 | `tryStartAttack() → false`，`move: null` ✅ |
| 冷却后出招 | 用新武器招式表 | 锤 `light1`，`speed: 0.78` ✅ |
| 两槽满时捡第三把 | 换下当前槽，旧武器落地 | `slots: ['sword','hammer']`，地上多出 `blade` ✅ |
| 地上的刀能捡回来 | 回到副槽 | `['sword','blade']` ✅ |
| 按 H 丢当前武器 | 地上出现，手上换成另一把 | 丢 `hammer`，地上 `[blade, hammer]`，`slots: ['sword', null]` ✅ |
| 只剩一把时再按 H | 变空手 `fists` | `slots: ['fists', null]` ✅ |
| 空手能打 | 出招成功 | `startMove('light1') → true` ✅ |
| 武器模型真的重建 | 换武器后网格更新 | 剑→枪，77 个 mesh，`weaponInfo.reach: 2.4` ✅ |
| 联机切槽同步 | 远端看到 `weapon` 变化 | `slot 0→1`，`weapon sword→blade` ✅ |
| 联机切回主槽 | 远端跟着回 | `slot 1→0`，`weapon blade→sword` ✅ |
| 招式/连招/绝招不坏 | 正常出招 | 移动 2.77m、`light1` 正常起手、town 跑 3 秒无 `console.error` ✅ |

## 已知取舍

- **HUD 只在变化时更新**：`updateSlots` 用 `slotKey` 短路。第一次写的时候忘了，导致每帧 `textContent` 赋值两次——虽然不崩，但会持续触发样式重算。
- **贴墙/墙面探测与双槽互不影响**：A3 的 `probeWall` 用的是碰撞体，跟武器无关。
- **`dropSlot()` 在 `jump/fall` 里不生效**：只允许 `idle/move/land`，避免空中丢武器砸到自己脚下形成"瞬移拾取"的怪状。
- **`onDrop` 不同步网络**：见上。如果以后要让地上掉落跨端一致，得把动态拾取物也纳入 `pickState`，那是另一件事（会牵动 A1 的索引设计）。
