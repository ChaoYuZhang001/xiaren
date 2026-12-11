// 地图共用工具：程序纹理、碰撞体、可站立平台、静态网格合并。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const texCache = new Map();

// 用 canvas 画纹理。draw(ctx, w, h) 负责绘制；key 用于缓存。
export function canvasTex(key, w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const ck = key + ':' + repeat.join('x');
  if (texCache.has(ck)) return texCache.get(ck);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(ck, t);
  return t;
}

// 简单可复现的伪随机
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// 给纹理加噪点
export function noise(ctx, w, h, amount = 18, rand = Math.random) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// 地图构建上下文：收集碰撞体、平台、出生点，最后生成 World 对象。
export class MapBuilder {
  constructor(scene, id, name) {
    this.scene = scene;
    this.id = id; this.name = name;
    this.group = new THREE.Group();
    this.group.name = 'map-' + id;
    scene.add(this.group);
    this.colliders = [];
    this.platforms = [];   // { minX,maxX,minZ,maxZ, y } 或 { ..., ramp:{axis:'x'|'z', y0, y1} }
    this.spawnPoints = [];
    this.weaponSpawns = [];
    this.healthSpawns = [];
    this.updaters = [];
    this.bounds = { minX: -30, maxX: 30, minZ: -30, maxZ: 30 };
    this.killY = -1000;
    this.baseGround = 0;
    this.groundFn = null;  // 可选：(x,z)=>高度 的地形函数
    this._merge = new Map(); // material -> geometries[]
  }
  add(obj) { this.group.add(obj); return obj; }

  // 实心盒子碰撞体（世界坐标中心与尺寸）
  box(cx, cy, cz, sx, sy, sz) {
    this.colliders.push({
      min: { x: cx - sx / 2, y: cy - sy / 2, z: cz - sz / 2 },
      max: { x: cx + sx / 2, y: cy + sy / 2, z: cz + sz / 2 },
    });
  }
  // 圆柱近似成方块
  pillar(cx, cz, r, h, y0 = 0) { this.box(cx, y0 + h / 2, cz, r * 2, h, r * 2); }

  // 可站立的平面（顶面高度 y）
  platform(minX, maxX, minZ, maxZ, y) { this.platforms.push({ minX, maxX, minZ, maxZ, y }); }
  // 坡道/楼梯：沿 axis 方向从 y0 线性升到 y1（minX→maxX 或 minZ→maxZ）
  ramp(minX, maxX, minZ, maxZ, axis, y0, y1) { this.platforms.push({ minX, maxX, minZ, maxZ, ramp: { axis, y0, y1 } }); }

  // 静态网格合并：同一材质的几何体最后合成一个 Mesh
  static(geo, mat, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this._merge.has(mat)) this._merge.set(mat, []);
    this._merge.get(mat).push(g);
  }
  // 便捷：静态盒子 (中心, 尺寸, 旋转Y)
  staticBox(mat, cx, cy, cz, sx, sy, sz, ry = 0, collide = false) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
    this.static(new THREE.BoxGeometry(sx, sy, sz), mat, m);
    if (collide) this.box(cx, cy, cz, Math.abs(ry) > 0.1 ? Math.max(sx, sz) : sx, sy, Math.abs(ry) > 0.1 ? Math.max(sx, sz) : sz);
  }
  flush({ castShadow = true, receiveShadow = true } = {}) {
    for (const [mat, geos] of this._merge) {
      if (!geos.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow;
      this.group.add(mesh);
    }
    this._merge.clear();
  }

  groundAt(x, z, y = 100) {
    let best = this.groundFn ? this.groundFn(x, z) : this.baseGround;
    for (const p of this.platforms) {
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      let h = p.y;
      if (p.ramp) {
        const t = p.ramp.axis === 'x' ? (x - p.minX) / (p.maxX - p.minX) : (z - p.minZ) / (p.maxZ - p.minZ);
        h = p.ramp.y0 + (p.ramp.y1 - p.ramp.y0) * t;
      }
      if (h <= y + 0.6 && h > best) best = h;
    }
    return best;
  }

  // 某点是否被实心碰撞体占住（血包不能生在墙里，否则玩家和 AI 都碰不到）
  solidAt(x, y, z, m = 0.55) {
    for (const c of this.colliders) {
      if (x > c.min.x - m && x < c.max.x + m && z > c.min.z - m && z < c.max.z + m &&
          y + 1.4 > c.min.y && y < c.max.y) return true;
    }
    return false;
  }

  // 血包落点：写死坐标，但若该点被建筑占住，就在 0.5m 一圈圈向外找最近的空位。
  // 三红一青，最后一项（index 3）固定是毒包。
  health(x, z, toxic) {
    let bx = x, bz = z, by = this.groundAt(x, z, 100);
    if (this.solidAt(bx, by, bz)) {
      outer:
      for (let r = 1; r <= 8; r += 0.5) {
        const steps = Math.max(8, Math.round(r * 8));
        for (let s = 0; s < steps; s++) {
          const a = s / steps * Math.PI * 2;
          const tx = x + Math.cos(a) * r, tz = z + Math.sin(a) * r;
          const ty = this.groundAt(tx, tz, 100);
          if (!this.solidAt(tx, ty, tz)) { bx = tx; bz = tz; by = ty; break outer; }
        }
      }
    }
    const v = new THREE.Vector3(bx, by, bz);
    v.toxic = !!toxic;
    this.healthSpawns.push(v);
    return v;
  }

  finish() {
    this.flush();
    const self = this;
    return {
      id: this.id, name: this.name,
      group: this.group,
      spawnPoints: this.spawnPoints,
      weaponSpawns: this.weaponSpawns,
      healthSpawns: this.healthSpawns,
      colliders: this.colliders,
      bounds: this.bounds,
      killY: this.killY,
      groundAt: (x, z, y) => self.groundAt(x, z, y),
      update(dt, time) { for (const u of self.updaters) u(dt, time); },
      dispose() {
        self.scene.remove(self.group);
        self.group.traverse(o => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
        });
      },
    };
  }
}


// 标准灯光：半球光 + 投影太阳光
export function standardLights(mb, { sky = 0xbfd4e6, ground = 0x4a3f30, hemi = 0.6, sun = 0xfff1d6, sunI = 2.2, sunPos = [30, 45, 20], size = 45 } = {}) {
  const h = new THREE.HemisphereLight(sky, ground, hemi);
  mb.add(h);
  const d = new THREE.DirectionalLight(sun, sunI);
  d.position.set(...sunPos);
  d.castShadow = true;
  d.shadow.mapSize.set(2048, 2048);
  const c = d.shadow.camera;
  c.left = -size; c.right = size; c.top = size; c.bottom = -size; c.near = 1; c.far = 160;
  d.shadow.bias = -0.0004; d.shadow.normalBias = 0.03;
  mb.add(d); mb.add(d.target);
  return { hemi: h, sun: d };
}
