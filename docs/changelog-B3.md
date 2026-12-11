# B3 · 连击伤害递减

## 目标

连续挨打时每一下都变轻，让"起手 → 试探"变成有价值的循环，而不是一套连招直接打死。

- 第 1 段 100%，之后每段 −12%，最低 35%
- 1.5 秒内没再挨打，连段计数归零
- 绝招（`special`）与破防（`guardBreak`）不递减
- 弹反不递减、也不计入连段（弹反本身就是"跳出来"的机制）

## 实现

### `js/fighter.js`

新增两个字段（构造函数）：

```js
this.hitChain = 0; this.hitChainT = 0;
```

`hitChain` 记在**受击方**身上。原因是联机下受害方权威：挨打的那一端自己算伤害，攻击端收到 `hitres` 后照抄结果，天然不会两端算出差值。如果记在攻击方身上，就会出现"本地算 17.6、远端算 20"的情况。

`update()` 里递减：

```js
if (this.hitChainT > 0) { this.hitChainT -= dt; if (this.hitChainT <= 0) this.hitChain = 0; }
```

`receiveHit()` 里挂在 `pushS` 之后、任何分支之前先算缩放：

```js
const chainScale = (info.special || info.guardBreak)
  ? 1
  : Math.max(0.35, 1 - (this.hitChain || 0) * 0.12);
if (chainScale < 1) dmg = Math.round(dmg * chainScale * 10) / 10;
const bumpChain = () => { this.hitChain = (this.hitChain || 0) + 1; this.hitChainT = 1.5; };
```

关键点：**缩放是"预演"，递增放在确认造成伤害之后**。`bumpChain()` 分别插在三处：

1. 破防分支（`dmg *= 0.4` 之后）
2. 举盾分支（`dmg *= 0.2` 之后）
3. 正常命中（`this._hitN = ...` 之后）

弹反走的是提前 `return { type: 'parry', dmg: 0 }`，根本走不到 `bumpChain()`，所以弹反既不吃递减也不推高连段——这正是想要的：弹反是断连，不是接续。

`special` 分支过不了 `this.state === 'block'` 之外的判断，但 `chainScale` 里显式给 `special` 和 `guardBreak` 放行，是基于设计意图而不是靠路径偶然绕开。

### `js/main.js`

`applyHitResult()` 里让递减生效时的飘字转灰：

```js
const chained = !info.special && !info.guardBreak && (vic.hitChain || 0) >= 2;
fx.text(..., chained ? 0xc8c0b4 : info.special ? 0xffcc55 : heavy ? 0xffb070 : 0xffffff);
```

`>= 2` 而不是 `>= 1`：第 1 段是满伤，第 2 段起才真的变轻，第 1 段跟着变灰会误导玩家。

同一份 `applyHitResult` 同时服务本地与联机（`case 'hit'` / `case 'hitres'`），所以飘字颜色联机下一致。

## 验收（浏览器实测，temple）

受击方取玩家之外的 fighter，直接喂 `receiveHit`；递减推进显式调 `fighter.update(dt)`，绕开预览页 rAF 节流。

| 检查项 | 期望 | 实测 |
|---|---|---|
| 5 段轻击（基础 20） | 20 / 17.6 / 15.2 / 12.8 / 10.4 | ✅ 完全一致 |
| 连段中 1.4s 时 | chain 仍为 5 | ✅ `chain: 5, T: 0.1` |
| 1.6s 后 | chain 归零 | ✅ `chain: 0, T: −0.1` |
| 归零后第 1 段 | 满伤 20 | ✅ 20 |
| 2 段 `special: true` | 20 / 20 | ✅ 不递减 |
| 2 段 `guardBreak: true` | 20 / 20 | ✅ 不递减 |
| 20 段末段 | ≥ 35%（≥ 7.0） | ✅ 7.0，正好卡在下限 |
| 举盾 3 段（基础 20×0.2=4） | 4 / 3.52 / 3.04 | ✅ 与 `hitChain` 一致递增 |
| 弹反 | `{type:'parry', dmg:0}`，且不推高 hitChain | ✅ `dmg:0`、`hitChain:0` |
| 飘字颜色 | 第 1 段白，第 2 段起灰 | ✅ `#ffffff` → `#c8c0b4` ×3 |

飘字那一条是通过劫持 `fx.text` 抓参数验的，走的是完整 `dealHit → applyHitResult` 链路，不是直接调 `applyHitResult`。

## 与既有机制的关系

- **浮空连击上限**（`this.juggle >= 5` 打落）不动。递减和打落是两个独立的抑制手段：递减压伤害，打落断节奏。都保留。
- **气**（qi）不受递减影响，挨打仍然 +5、+3。气是"挨打也要攒"的设计，压伤害不影响攒气。
- **破防**（`guardBroken`）拿到的仍然是 `dmg * 0.4` 再乘递减，所以连段中第五下破防只有 `0.4 × 0.52`。这是对的——破防本身的价值在于开盾后的必中窗口，不在那一点伤害。
