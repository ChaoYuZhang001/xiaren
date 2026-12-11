# A3 · 二段跳 + 蹬墙 + 土狼时间

## 目标

补"轻功"。原版《流星蝴蝶剑》靠跑墙 + 蹬墙反弹做垂直机动，没有二段跳；我们两个都做，但蹬墙是重点：它才是"墙间上升"的来源，二段跳只负责补一次容错。

## 改动

### `js/fighter.js`

**新常量**

```js
const COYOTE_T = 0.12;          // 走出边缘后还能起跳的宽限
const AIR_JUMP_V = JUMP_V * 0.88;
const WALL_SLIDE_SPEED = 2.4;  // 贴墙时的下落速度上限
const WALL_JUMP_OUT = 6.5;     // 蹬墙的水平弹开速度
const WALL_JUMP_UP = JUMP_V * 1.05;
const WALL_STICK = 0.16;       // 贴墙窗口，每帧贴到墙就续期
const TOUCH = BODY_R + 0.1;    // 贴墙容差
```

**`resolveWorld` 改返回值**

原来返回 `boolean`，现在返回 `{ hit, push, nx, nz }`。所有 return 路径都给对象，调用方照旧能用 `.hit`，老调用点（`separateFighters` 里的 `pinned` 判定）已同步改成 `.hit`。

`push` 记录的是水平推出量，`nx/nz` 是墙面法线（指向离开墙的方向）。中心已经在盒子里的情况只记法线不记 `push`——否则卡在墙里的角色会一直被当成贴墙，能无限蹬墙往上爬。

**新增 `probeWall(p, world)`**

单独的贴墙探测，不复用 `resolveWorld` 的返回值。原因写进注释了：**人贴着墙站着时根本不会每帧穿进墙里**，`resolveWorld` 的 `push` 一直是 0，只认穿透量会在贴上去的下一帧就判成"脱离墙面"。这里直接算身体表面到盒子侧面的距离，`TOUCH` 之内就算贴着。

只认覆盖躯干高度（`p.y+0.35 ~ p.y+1.5`）且顶面高于脚底的盒子——站到箱子顶上不该能蹬墙。

**新字段**

```js
this.airJumps = 1; this.wallSlide = 0; this.wallNX = 0; this.wallNZ = 0; this.coyote = 0;
```

**`doJump()` / `airTry()` / `wallTry()`**

- `doJump()`：地面起跳，顺手把 `coyote` 清零。
- `airTry()`：`airJumps--`、`vy = AIR_JUMP_V`，脚下放一个 `fx.ring` 气环（没有 `ring` 就退回 `dust`），音高 1.25 和地面跳区分。
- `wallTry()`：`vy = WALL_JUMP_UP`、水平速度 `= 法线 × 6.5`、`ry = atan2(nx, nz)` 让身体朝弹开方向（不转的话动画会反着跑）、**`airJumps = 1`**（这是墙间上升的关键）、`airAtkUsed = false`。

**状态机**

- `idle/move/land` 分支的土狼判断从 `if (!this.grounded) → fall` 改成 `if (!this.grounded && !(this.coyote > 0 && this.peek('jump'))) → fall`。按着跳且土狼还没过期，就先留在原地分支让下面的 `take('jump')` 吃掉。
- `jump/fall` 分支加：

```js
if (this.take('jump')) {
  if (this.wallSlide > 0 && this.wallTry(world)) break;
  if (this.airJumps > 0) { this.airTry(world); break; }
}
```

**`physics()`**

- 只在 `!grounded` 时调 `probeWall`，命中就把法线记下来、`wallSlide = WALL_STICK`。
- `grounded` 时 `coyote = COYOTE_T`；离地后按 `dt` 倒数到 0。
- 下落时若 `wallSlide > 0` 且 `vy < -WALL_SLIDE_SPEED`，把 `vy` 夹到 `-WALL_SLIDE_SPEED`。
- 落地统一重置 `airJumps = 1; wallSlide = 0; coyote = COYOTE_T`。

**`respawn()`** 也补了这三项重置，免得死在空中带着 `airJumps = 0` 复活。

## 验收（浏览器实测）

单跳/二段/土狼/贴墙/蹬墙都在 temple 实测，`update(1/60)` 手动步进（预览页 rAF 会被节流，直接步进才稳定）。墙间循环用一对内净距 3.0m、高 12m 的假碰撞体。

| 检查项 | 期望 | 实测 |
|---|---|---|
| 单跳高度 | ≈ 1.64m | 1.57m（60Hz 离散，理论 1.642，可接受） |
| 二段跳累计高度 | ≈ 3m | 2.60m |
| 二段后 `airJumps` | 0 | 0 |
| 第三段跳 | 不出新推力 | `vy 4.18 → 3.81`（只有重力，无推力）✅ |
| 落地后 `airJumps` | 恢复 1 | 1 ✅ |
| 起跳瞬间二段速度 | 8.5 × 0.88 = 7.48 | 7.11（已过一帧重力）✅ |
| 土狼：脚下悬空后按跳 | 能起跳 | `vy 8.13`，state `jump` ✅ |
| 土狼过期（0.2s 后） | 只剩二段跳 | 走 `airTry`，`airJumps 1 → 0` ✅ |
| 贴墙下落速度 | ≥ −2.4 m/s | `−2.40`，夹得住 ✅ |
| 贴墙法线 | 指向墙外 | `nx = −1`（左墙）✅ |
| 蹬墙垂直速度 | > 普通跳 8.5 | 8.56 ✅ |
| 蹬墙水平速度 | 6.5，朝墙外 | `vx = −6.5` ✅ |
| 蹬墙后 `airJumps` | 重置为 1 | 1 ✅ |
| 蹬墙后再二段跳 | 能跳 | `airJumps 1 → 0`，`vy 7.11` ✅ |
| 两墙间连续蹬 4 次 | 上升 ≥ 3m | 5.48m ✅ |
| 平地上贴墙 | 不触发贴墙 | `wallSlide = 0`，起跳 `vx = 0` ✅ |
| 招式 `rise` 不受影响 | 照常升空 | `branchA` 升到 1.21m，`rise speed 6.5` 生效 ✅ |

## 已知取舍

- **蹬墙会覆盖二段跳**：贴着墙按跳优先蹬墙。这是设计选择——贴墙时玩家要的是弹开，不是原地再往上抬一下。
- **`WALL_MIN_PUSH` 没用上**：本来想用它过滤"平地误判"，最后改成 `probeWall` 只看空中（`!grounded`）+ 只认覆盖躯干高度的盒子，两个条件已经足够，就不再需要一个额外的穿透量阈值。常量已删。
- **`resolveWorld` 的 `push` 目前没有消费方**，保留是因为它是判断"真的撞到墙"最直接的数据，后面做撞击音效/顿帧时要用。
- 联机：`airJumps`/`wallSlide`/`coyote` 都是纯本机状态，不进网络快照。远端角色的跳跃轨迹由它自己的客户端算、用 `snaps` 插值，行为天然一致。
