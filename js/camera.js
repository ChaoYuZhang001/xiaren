// 第三人称环绕镜头：鼠标转向、平滑跟随、墙体碰撞拉近、震动、FOV 冲击。
import * as THREE from 'three';

export function createCameraRig(camera) {
  const rig = {
    yaw: 0,              // 镜头绕 Y 轴角度（镜头在角色背后：朝向 = yaw）
    pitch: 0.22,         // 正值 = 俯视
    dist: 4.6,
    curDist: 4.6,
    height: 1.55,        // 注视点高度（相对脚底）
    shoulder: 0.35,      // 越肩偏移
    target: new THREE.Vector3(),
    smoothTarget: new THREE.Vector3(),
    lockTarget: null,    // 可选锁定对象 (Vector3)
    baseFov: camera.fov,
    fovKick: 0,
    _shakes: [],
    _initialized: false,
  };
  const tmpDir = new THREE.Vector3(), tmpPos = new THREE.Vector3(), tmpLook = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();

  // 碰撞改用世界的轴对齐碰撞体做射线-盒测试（比对合并大网格逐三角形求交便宜得多）
  rig.world = null;
  // 另外对地图里的实体网格做射线检测（屋顶、屋檐等超出碰撞盒的部分）。
  // 只收集大的不透明静态网格；粒子、透明物、实例化的小物件不参与。
  const ray = new THREE.Raycaster();
  let solidMeshes = [];
  rig.setWorld = function (world) {
    rig.world = world || null;
    solidMeshes = [];
    const grp = world && world.group;
    if (!grp) return;
    grp.updateMatrixWorld(true);
    grp.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.isPoints || o.isSprite) return;
      const m = o.material;
      if (!m || m.transparent || m.side === THREE.BackSide) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      if (o.geometry.boundingSphere.radius < 1.5) return;
      if (o.geometry.boundingSphere.radius > 60) return; // 天空、远山、大地面由 groundAt 处理
      solidMeshes.push(o);
    });
  };
  function castMeshes(o, d, far) {
    if (!solidMeshes.length) return far;
    ray.set(o, d); ray.near = 0.2; ray.far = far;
    const hits = ray.intersectObjects(solidMeshes, false);
    return hits.length ? hits[0].distance : far;
  }
  function rayAABB(o, d, b, far) {
    let t0 = 0, t1 = far;
    for (const ax of ['x', 'y', 'z']) {
      const inv = 1 / (d[ax] || 1e-9);
      let a = (b.min[ax] - o[ax]) * inv, c = (b.max[ax] - o[ax]) * inv;
      if (a > c) { const t = a; a = c; c = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, c);
      if (t0 > t1) return -1;
    }
    return t0;
  }
  function castWorld(o, d, far) {
    const w = rig.world;
    if (!w) return far;
    let best = far;
    if (w.colliders) for (const b of w.colliders) {
      // 跳过包含注视点的盒子（例如矮栏杆上方站人时）
      if (o.x > b.min.x && o.x < b.max.x && o.z > b.min.z && o.z < b.max.z && o.y > b.min.y && o.y < b.max.y) continue;
      const t = rayAABB(o, d, b, best);
      if (t >= 0 && t < best) best = t;
    }
    return best;
  }

  rig.look = function (dx, dy) {
    rig.yaw -= dx * 0.0026;
    rig.pitch += dy * 0.0022;
    rig.pitch = Math.max(-0.45, Math.min(1.1, rig.pitch));
  };

  rig.shake = function (intensity = 0.2, duration = 0.2) {
    rig._shakes.push({ i: intensity, d: duration, t: 0 });
    if (rig._shakes.length > 6) rig._shakes.shift();
  };
  rig.kick = function (amount = 8) { rig.fovKick = Math.max(rig.fovKick, amount); };

  // 镜头前方（水平面）向量与右向量，用于把 WASD 转成世界方向
  rig.forward = function (out = new THREE.Vector3()) {
    return out.set(-Math.sin(rig.yaw), 0, -Math.cos(rig.yaw));
  };
  rig.right = function (out = new THREE.Vector3()) {
    return out.set(Math.cos(rig.yaw), 0, -Math.sin(rig.yaw));
  };

  rig.snapBehind = function (pos, facingY) {
    // 角色面向 +Z 旋转 facingY；镜头放在其背后
    rig.yaw = facingY + Math.PI;
    rig.target.set(pos.x, pos.y + rig.height, pos.z);
    rig.smoothTarget.copy(rig.target);
    rig._initialized = true;
  };

  let frameCount = 0;
  rig.update = function (dt, focusPos) {
    frameCount++;
    if (focusPos) rig.target.set(focusPos.x, focusPos.y + rig.height, focusPos.z);
    if (!rig._initialized) { rig.smoothTarget.copy(rig.target); rig._initialized = true; }
    // 平滑跟随（水平快、竖直略慢，避免跳跃时镜头晃）
    const kx = 1 - Math.exp(-dt * 14), ky = 1 - Math.exp(-dt * 7);
    rig.smoothTarget.x += (rig.target.x - rig.smoothTarget.x) * kx;
    rig.smoothTarget.z += (rig.target.z - rig.smoothTarget.z) * kx;
    rig.smoothTarget.y += (rig.target.y - rig.smoothTarget.y) * ky;

    // 锁定：轻微把 yaw 拉向锁定目标
    if (rig.lockTarget) {
      const dx = rig.lockTarget.x - rig.smoothTarget.x, dz = rig.lockTarget.z - rig.smoothTarget.z;
      if (dx * dx + dz * dz > 1) {
        const want = Math.atan2(-dx, -dz);
        let d = want - rig.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        rig.yaw += d * Math.min(1, dt * 3);
      }
    }

    const cp = Math.cos(rig.pitch), sp = Math.sin(rig.pitch);
    tmpDir.set(Math.sin(rig.yaw) * cp, sp, Math.cos(rig.yaw) * cp); // 从目标指向镜头
    rig.right(tmpRight);
    tmpLook.copy(rig.smoothTarget).addScaledVector(tmpRight, rig.shoulder);

    // 碰撞：从注视点往镜头方向射线
    let want = rig.dist;
    let hit = castWorld(tmpLook, tmpDir, rig.dist + 0.3);
    // 网格射线较贵：每两帧做一次，结果缓存
    if (frameCount % 2 === 0 || rig._meshHit == null) rig._meshHit = castMeshes(tmpLook, tmpDir, rig.dist + 0.3);
    hit = Math.min(hit, rig._meshHit);
    if (hit < rig.dist + 0.3) want = Math.max(0.8, hit - 0.3);
    // 拉近快，推远慢
    const k = want < rig.curDist ? 1 - Math.exp(-dt * 25) : 1 - Math.exp(-dt * 3);
    rig.curDist += (want - rig.curDist) * k;

    tmpPos.copy(tmpLook).addScaledVector(tmpDir, rig.curDist);
    // 不钻到地面以下
    if (rig.world && rig.world.groundAt) {
      const g = rig.world.groundAt(tmpPos.x, tmpPos.z, tmpPos.y) + 0.3;
      if (tmpPos.y < g) tmpPos.y = g;
    }

    // 震动
    let sx = 0, sy = 0, sz = 0;
    for (let i = rig._shakes.length - 1; i >= 0; i--) {
      const s = rig._shakes[i];
      s.t += dt;
      if (s.t >= s.d) { rig._shakes.splice(i, 1); continue; }
      const f = 1 - s.t / s.d;
      const a = s.i * f * f;
      sx += (Math.random() - 0.5) * a; sy += (Math.random() - 0.5) * a; sz += (Math.random() - 0.5) * a;
    }
    camera.position.set(tmpPos.x + sx, tmpPos.y + sy, tmpPos.z + sz);
    camera.lookAt(tmpLook.x + sx * 0.5, tmpLook.y + sy * 0.5, tmpLook.z + sz * 0.5);

    // FOV 冲击
    rig.fovKick += (0 - rig.fovKick) * (1 - Math.exp(-dt * 4));
    const f = rig.baseFov + rig.fovKick;
    if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
  };

  return rig;
}
