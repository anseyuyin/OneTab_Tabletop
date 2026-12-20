'use strict';

/**
 * 《UNO · 星灯牌桌》座位环 / 视角公式 / 落座纯函数单测
 * 运行：node --test tests/uno_seat.test.js
 * 从 games/uno.html 提取 UNO_SEAT 脚本块（无 DOM / Three 依赖）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const GAME_HTML = fs.readFileSync(path.join(ROOT, 'games', 'uno.html'), 'utf8');
const S = (() => {
  const out = []; const re = /<script[^>]*>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(GAME_HTML))) if (m[1].includes('var UNO_SEAT = (function')) out.push(m[1]);
  assert.equal(out.length, 1, '应恰有一个 UNO_SEAT 脚本块');
  return new Function(out[0] + '\nreturn UNO_SEAT;')();
})();

const NS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
function near(a, b, eps) { assert.ok(Math.abs(a - b) <= (eps == null ? 1e-9 : eps), a + ' ≈ ' + b); }

test('1. 座位环半径分档：2→3.0，3–4→3.6，5–6→4.4，7–8→5.2，9–10→6.0', () => {
  const exp = { 2: 3.0, 3: 3.6, 4: 3.6, 5: 4.4, 6: 4.4, 7: 5.2, 8: 5.2, 9: 6.0, 10: 6.0 };
  for (const N of NS) assert.equal(S.radiusFor(N), exp[N]);
});

test('2. P(s) 几何：s=0 在 (0,0,+R)，s=1 在左侧，s=N−1 在右侧，s=N/2 在正对面', () => {
  for (const N of NS) {
    const R = S.radiusFor(N);
    const p0 = S.P(0, N);
    near(p0.x, 0, 1e-9); near(p0.z, R, 1e-9); assert.equal(p0.y, 0);
    const p1 = S.P(1, N);
    if (N > 2) assert.ok(p1.x < -1e-9, 'N=' + N + ' s=1 应在 −x 左侧'); else near(p1.x, 0, 1e-9);
    near(Math.hypot(p1.x, p1.z), R, 1e-9);
    const pl = S.P(N - 1, N);
    if (N > 2) assert.ok(pl.x > 1e-9, 'N=' + N + ' s=N−1 应在 +x 右侧'); else near(pl.x, 0, 1e-9);
    for (let s = 0; s < N; s++) {
      const p = S.P(s, N);
      near(Math.hypot(p.x, p.z), R, 1e-9, '座位都在环上');
      near(p.z, R * Math.cos(2 * Math.PI * s / N), 1e-9);
      near(p.x, -R * Math.sin(2 * Math.PI * s / N), 1e-9);
    }
    if (N % 2 === 0) {
      const ph = S.P(N / 2, N);
      near(ph.x, 0, 1e-9); near(ph.z, -R, 1e-9);
    }
  }
});

test('3. delta 与相对方位标签', () => {
  for (const N of NS) for (let my = 0; my < N; my++) for (let s = 0; s < N; s++) {
    const d = S.delta(s, my, N);
    assert.ok(d >= 0 && d < N);
    assert.equal((my + d) % N, s);
    const side = S.screenSide(s, my, N);
    if (s === my) assert.equal(side, 'self');
    else if (N % 2 === 0 && d === N / 2) assert.equal(side, 'opposite');
    else assert.equal(side, d < N / 2 ? 'left' : 'right');
  }
  // δ=1 永远是左侧（N=2 为对面）；δ=N−1 永远是右侧（N=2 为对面）
  for (const N of NS) {
    const my = 0;
    if (N === 2) { assert.equal(S.screenSide(1, 0, 2), 'opposite'); continue; }
    assert.equal(S.screenSide(1, my, N), 'left');
    assert.equal(S.screenSide(N - 1, my, N), 'right');
  }
});

test('4. 现实语义标签 seatLabel：主持人 / 左手第 k 位 / 正对面 / 右手第 k 位', () => {
  assert.equal(S.seatLabel(0, 4), '主持人');
  assert.equal(S.seatLabel(1, 4), '主持人左手第 1 位');
  assert.equal(S.seatLabel(2, 4), '主持人正对面');
  assert.equal(S.seatLabel(3, 4), '主持人右手第 1 位');
  assert.equal(S.seatLabel(1, 2), '主持人正对面');
  assert.equal(S.seatLabel(1, 3), '主持人左手第 1 位');
  assert.equal(S.seatLabel(2, 3), '主持人右手第 1 位');
  for (const N of NS) {
    const labels = []; for (let s = 0; s < N; s++) labels.push(S.seatLabel(s, N));
    assert.equal(new Set(labels).size, N, 'N=' + N + ' 标签互不重复');
    labels.forEach(l => assert.ok(!/第 0 位/.test(l), l));
  }
  assert.equal(S.seatLabel(5, 10), '主持人正对面');
  assert.equal(S.seatLabel(6, 10), '主持人右手第 4 位');
  assert.equal(S.seatLabel(3, 10), '主持人左手第 3 位');
  assert.equal(S.relativeLabel(0, 0, 4), '你');
  assert.equal(S.relativeLabel(1, 0, 4), '你左手第 1 位');
  assert.equal(S.relativeLabel(2, 0, 4), '正对面');
  assert.equal(S.relativeLabel(3, 0, 4), '你右手第 1 位');
});

test('5. 相机公式：eye = P(mySeat)×1.65 + (0, 0.62R+1.2, 0)，lookAt (0,0.35,0)，竖 44° / 横 38°', () => {
  for (const N of NS) for (let my = 0; my < N; my++) {
    const cam = S.camera(my, N, 750 / 1334);
    const R = S.radiusFor(N), p = S.P(my, N);
    near(cam.eye.x, p.x * 1.65); near(cam.eye.z, p.z * 1.65); near(cam.eye.y, 0.62 * R + 1.2);
    near(cam.lookAt.x, 0); near(cam.lookAt.y, 0.35); near(cam.lookAt.z, 0);
    assert.equal(cam.fov, 44);
    near(Math.hypot(cam.eye.x, cam.eye.z), 1.65 * R);
    assert.equal(S.camera(my, N, 1334 / 750).fov, 38);
    // 镜头在座位径向外侧、高于座位
    const dotp = (cam.eye.x * p.x + cam.eye.z * p.z) / (Math.hypot(cam.eye.x, cam.eye.z) * R);
    near(dotp, 1, 1e-9);
  }
  assert.equal(S.fovFor(0.5), 44); assert.equal(S.fovFor(1), 38);
});

test('5b. 坐姿第一人称 seatCamera：镜头落在本席座位（眼高 2.28）、近景取景且 FOV 随桌型/宽高比自适应', () => {
  const cases = [
    { W: 750, H: 1623, name: '竖屏 19.5:9' },
    { W: 750, H: 1334, name: '竖屏 16:9' },
    { W: 750, H: 1133, name: '竖屏较矮' },
    { W: 750, H: 1000, name: '竖屏近方' },
    { W: 1623, H: 750, name: '横屏' }
  ];
  for (const c of cases) {
    const aspect = c.W / c.H, land = aspect >= 1;
    for (const N of NS) for (let my = 0; my < N; my++) {
      const cam = S.seatCamera(my, N, aspect);
      const R = S.radiusFor(N), p = S.P(my, N, R);
      assert.equal(cam.seatPov, true);
      assert.equal(cam.aspect, aspect);
      assert.equal(cam.mySeat, my); assert.equal(cam.seatCount, N);
      assert.deepEqual(cam.up, { x: 0, y: 1, z: 0 });
      assert.ok(cam.fov >= (land ? 44 : 46) - 1e-9 && cam.fov <= (land ? 66 : 72) + 1e-9, c.name + ' N=' + N + ' fov=' + cam.fov);
      near(cam.eye.y, 2.28, 1e-9);
      /* 镜头就在自己座位上、略向后靠（不是被外推到展台远景） */
      const back = Math.max(0.28, Math.min(0.55, 1.0 - 0.15 * R));
      const hr = Math.hypot(cam.eye.x, cam.eye.z);
      near(hr, R + back, 1e-6);
      near(cam.eye.x / hr, p.x / R, 1e-9); near(cam.eye.z / hr, p.z / R, 1e-9);
      /* 光轴朝桌心并明显俯视，且在座位径向竖直平面内 */
      const lx = cam.lookAt.x - cam.eye.x, lz = cam.lookAt.z - cam.eye.z;
      assert.ok(lx * (-p.x) + lz * (-p.z) > 0, '朝向桌心');
      assert.ok(cam.lookAt.y < cam.eye.y - 1, '明显俯视');
      near(cam.lookAt.x * lz - cam.lookAt.z * lx, 0, 1e-6);
      /* 桌心：水平居中，落在画面中下部（竖屏至少高于操作栏；横屏高于手牌坞） */
      const pc = S.project(cam, { x: 0, y: 0.06, z: 0 });
      near(pc.x, 0, 1e-6); assert.ok(!pc.behind);
      if (land) assert.ok(pc.y >= -0.36 && pc.y <= -0.24, c.name + ' N=' + N + ' 桌心 NDC y=' + pc.y.toFixed(3));
      else assert.ok(pc.y >= -0.37 && pc.y <= -0.03, c.name + ' N=' + N + ' 桌心 NDC y=' + pc.y.toFixed(3));
      /* 对座锚点（偶数正对面 / 奇数最近两席）：画面中上部、回合横幅之下（留出名牌高度） */
      const opp = N % 2 === 0 ? [(my + N / 2) % N] : [(my + (N - 1) / 2) % N, (my + (N + 1) / 2) % N];
      for (const s of opp) {
        const q = S.P(s, N, R), pa = S.project(cam, { x: q.x, y: 1.78, z: q.z });
        assert.ok(!pa.behind, '对座在镜头前方');
        if (land) assert.ok(pa.y >= 0.36 && pa.y <= 0.44, c.name + ' N=' + N + ' 对座锚点 NDC y=' + pa.y.toFixed(3));
        else assert.ok(pa.y >= 0.44 && pa.y <= 0.70, c.name + ' N=' + N + ' 对座锚点 NDC y=' + pa.y.toFixed(3));
        if (N % 2 === 0) near(pa.x, 0, 1e-6);
      }
      /* 所有其余座位都在镜头前方（镜头只朝桌心，不会有人落到身后） */
      for (let s = 0; s < N; s++) {
        if (s === my) continue;
        const q = S.P(s, N, R), pj = S.project(cam, { x: q.x, y: 1.78, z: q.z });
        assert.ok(pj.z > 0.5, c.name + ' N=' + N + ' s=' + s + ' 在镜头前方 z=' + pj.z);
      }
    }
  }
});

test('5c. 座位编排 arrange：主视角对称等距、相邻桌心角 ≥20°（可行时优先）、间隙充足不重叠；俯视仍 360° 整圈', () => {
  const ASPECTS = [750 / 1334, 1334 / 750, 1, 750 / 1623];
  const DEG20 = Math.PI / 9;
  for (const aspect of ASPECTS) for (const N of NS) {
    const R = S.radiusFor(N), k = N - 1;
    const lay = S.povLayout(N, aspect, R);
    const tag = 'N=' + N + ' aspect=' + aspect.toFixed(3);
    /* 正中席规则：其他玩家 k 为奇数（N 偶）→ δ0=N/2 必有正对席；k 偶（N 奇）→ 无正中席（全部成对） */
    assert.equal(S.arrangeCenter(N), N % 2 === 0 ? N / 2 : 0, tag + ' 正中席规则');
    assert.equal(lay.slots.length, k, tag + ' 槽位数 = N−1');
    assert.ok(lay.scale >= 0.4 - 1e-9 && lay.scale <= 1 + 1e-9, tag + ' 缩放 ∈ [0.4,1] (' + lay.scale.toFixed(3) + ')');
    assert.ok(lay.outEdge <= 0.985 + 1e-6, tag + ' 最外席外缘 ≤ 0.985 NDC (' + lay.outEdge.toFixed(3) + ')');
    for (let i = 1; i < k; i++) {
      const gap = (lay.slots[i].nx - lay.slots[i - 1].nx) - lay.slots[i].hw - lay.slots[i - 1].hw;
      if (lay.scale > 0.4001) assert.ok(gap >= 0.10 - 1e-6, tag + ' 相邻小灵间隙 ≥ 0.10 NDC (' + gap.toFixed(3) + ')');
      else assert.ok(gap >= 0.06, tag + ' 极多人最小缩放下仍不重叠 (' + gap.toFixed(3) + ')');
    }
    if (k > 1) {
      if (lay.mode === 'angle') {
        /* 角度模式：相邻桌心角严格 20°（等角优先） */
        near(lay.pitchU, DEG20, 1e-9, tag + ' 角度模式间距 20°');
        for (let i = 1; i < k; i++) near(lay.slots[i].u - lay.slots[i - 1].u, DEG20, 1e-9, tag + ' 等角 20°');
      } else {
        /* 铺满模式：屏幕中心间距等距铺开（至少有一侧贴满取景区） */
        const pch = lay.slots[1].nx - lay.slots[0].nx;
        for (let i = 1; i < k; i++) near(lay.slots[i].nx - lay.slots[i - 1].nx, pch, 1e-9, tag + ' 槽位等距');
      }
    }
    for (let i = 0; i < k; i++) {
      near(lay.slots[i].u, -lay.slots[k - 1 - i].u, 1e-9, tag + ' 桌心角左右对称');
      near(lay.slots[i].nx, -lay.slots[k - 1 - i].nx, 1e-9, tag + ' 投影左右对称');
      if (k - 1 - i === i) { near(lay.slots[i].nx, 0, 1e-9, tag + ' 正中槽位在 0'); near(lay.slots[i].u, 0, 1e-9, tag + ' 正中槽位桌心角 0'); }
    }
    for (let my = 0; my < N; my++) {
      /* 俯视：与 P(s) 完全一致、不缩放 */
      const top = S.arrange(my, N, R, 'top');
      for (let s = 0; s < N; s++) {
        const p = S.P(s, N, R);
        near(top[s].x, p.x, 1e-9); near(top[s].z, p.z, 1e-9); assert.equal(top[s].scale, 1);
      }
      /* 主视角 */
      const pov = S.arrange(my, N, R, 'pov', aspect);
      const p0 = S.P(my, N, R), f = { x: -p0.x / R, z: -p0.z / R }, r = { x: -f.z, z: f.x };
      const cam = S.seatCamera(my, N, aspect);
      near(pov[my].x, p0.x, 1e-9); near(pov[my].z, p0.z, 1e-9); assert.equal(pov[my].self, true);
      for (let s = 0; s < N; s++) near(Math.hypot(pov[s].x, pov[s].z), R, 1e-9, 'N=' + N + ' 座位在半径 R 圆上');
      const ndc = new Array(N).fill(null);
      for (let d = 1; d < N; d++) {
        const s = (my + d) % N, seat = pov[s];
        assert.equal(S.delta(s, my, N), d);
        assert.equal(seat.self, false);
        assert.equal(seat.scale, lay.scale, 'N=' + N + ' 对手统一缩放');
        const vx = seat.x - p0.x, vz = seat.z - p0.z;
        assert.ok(vx * f.x + vz * f.z > 0, `N=${N} my=${my} s=${s} 应在正前方`);
        const pj = S.project(cam, { x: seat.x, y: 0.9, z: seat.z });
        assert.equal(pj.behind, false);
        ndc[d] = pj.x;
        /* 实际投影 = 槽位 NDC（左 → 右按 δ 递增） */
        near(pj.x, lay.slots[d - 1].nx, 1e-6, 'N=' + N + ' δ=' + d + ' 屏幕槽位');
        /* 方位角与几何一致，且左右对称 u(δ) = −u(N−δ) → 方位角同样对称 */
        const vb = S.arrangeBearing(my, s, N, aspect), geo = Math.atan2(vx * r.x + vz * r.z, vx * f.x + vz * f.z);
        near(vb, geo, 1e-9, 'N=' + N + ' 方位角与几何一致');
        near(vb, lay.slots[d - 1].u / 2, 1e-9);
        if (k % 2 === 1 && d === N / 2) near(vb, 0, 1e-9, '正中席在正前中轴');
        else near(vb, -S.arrangeBearing(my, (my + N - d) % N, N, aspect), 1e-9, 'N=' + N + ' 两翼镜像');
        if (d > 1) assert.ok(vb > S.arrangeBearing(my, (my + d - 1) % N, N, aspect), 'δ 递增方位角递增（左 → 右）');
      }
      if (k % 2 === 1) {
        /* 其他玩家为奇数：正中必有正对席（δ = N/2，位置为 P(mySeat) 的对径点，屏幕 x = 0） */
        const opp = (my + N / 2) % N, d0 = N / 2;
        near(ndc[d0], 0, 1e-6, 'N=' + N + ' 正对方屏心居中');
        near(pov[opp].x, -p0.x, 1e-9); near(pov[opp].z, -p0.z, 1e-9);
        near(S.arrangeBearing(my, opp, N, aspect), 0, 1e-9);
      } else {
        /* 其他玩家为偶数：无正中席，最中两队关于中轴对称 */
        for (let d = 1; d < N; d++) assert.ok(Math.abs(ndc[d]) > 0.05, 'N=' + N + ' 奇数人数不应有正中席 (δ=' + d + ' ndc=' + ndc[d].toFixed(3) + ')');
        near(ndc[k / 2], -ndc[k / 2 + 1], 1e-6, 'N=' + N + ' 中间两席关于中轴对称');
      }
    }
  }
  /* 手机竖屏（390×844 → 逻辑 750×1623）实测：N=3/4 用 20° 等角模式（3 人局 20° 直排、4 人局 ±20° 并缩到 0.4~0.6）；5+ 人回退铺满并保间隙 ≥0.10 */
  const p32 = S.povLayout(3, 750 / 1623), p42 = S.povLayout(4, 750 / 1623);
  assert.equal(p32.mode, 'angle'); near(p32.pitchU, DEG20, 1e-9);
  near(p32.slots[0].u, -DEG20 / 2, 1e-9); near(p32.slots[1].u, DEG20 / 2, 1e-9);
  assert.equal(p32.scale, 1, '3 人局 2 名对手 20° 等角不缩放');
  assert.equal(p42.mode, 'angle'); near(p42.pitchU, DEG20, 1e-9);
  near(p42.slots[0].u, -DEG20, 1e-9); near(p42.slots[1].u, 0, 1e-9); near(p42.slots[2].u, DEG20, 1e-9);
  assert.ok(p42.scale > 0.4 && p42.scale < 0.65, '4 人局竖屏为满足 20° 最小间隔等比缩小（' + p42.scale.toFixed(3) + '）');
  assert.ok(p42.minGap > 0.4, '4 人局 20° 间隔下小灵之间留出明显空隙（' + p42.minGap.toFixed(3) + '）');
  const p52 = S.povLayout(5, 750 / 1623), p62 = S.povLayout(6, 750 / 1623);
  assert.equal(p52.mode, 'fill'); assert.equal(p62.mode, 'fill');
  assert.ok(p62.scale > 0.55 && p62.scale < 0.8, '6 人竖屏缩排（' + p62.scale.toFixed(3) + '）');
  assert.ok(p62.minGap >= 0.10 - 1e-6, '6 人竖屏相邻间隙 ≥0.10');
  /* 标准竖屏 750×1334：4 人局铺满屏宽时桌心角已超过 20°（无需缩角） */
  const l4 = S.povLayout(4, 750 / 1334);
  assert.ok(l4.mode === 'fill' && l4.pitchU > DEG20 && l4.scale === 1, '750×1334 4 人局屏幕更宽，间距已 >20°');
  /* 2 人正对；6 人 750×1334 居中 + 轻微缩小；横屏 6 人不缩 */
  assert.ok(Math.abs(S.povLayout(2, 750 / 1334).slots[0].nx) < 1e-9, '2 人局正对');
  const l6p = S.povLayout(6, 750 / 1334), l6l = S.povLayout(6, 1334 / 750);
  near(l6p.slots[2].nx, 0, 0.02, '6 人局（5 对手）正中一席');
  near(l6p.slots[1].nx, -l6p.slots[3].nx, 1e-9); near(l6p.slots[0].nx, -l6p.slots[4].nx, 1e-9);
  assert.ok(l6p.scale > 0.7 && l6p.scale < 1, '6 人竖屏轻微缩排（' + l6p.scale.toFixed(3) + '）');
  assert.equal(l6l.scale, 1, '6 人横屏无需缩放');
  const l5p = S.povLayout(5, 750 / 1334);
  near(l5p.slots[0].nx, -l5p.slots[3].nx, 1e-9); near(l5p.slots[1].nx, -l5p.slots[2].nx, 1e-9);
  near(l5p.slots[0].nx + l5p.slots[1].nx + l5p.slots[2].nx + l5p.slots[3].nx, 0, 1e-9, '5 人（4 对手）成对对称');
});

test('6. 投影不变量：左 / 右 / 正对面半平面（每 N、每 mySeat、竖横屏）', () => {
  for (const aspect of [750 / 1334, 1334 / 750]) for (const N of NS) for (let my = 0; my < N; my++) {
    const cam = S.camera(my, N, aspect);
    for (let s = 0; s < N; s++) {
      const p = S.P(s, N);
      const n = S.project(cam, { x: p.x, y: 1.5, z: p.z });
      assert.equal(n.behind, false);
      const d = S.delta(s, my, N);
      if (d === 0) { near(n.x, 0, 1e-9, '自己永远正中'); continue; }
      if (N === 2) { near(n.x, 0, 1e-9, '2 人局对手在正对面'); assert.ok(n.y > 0, '对手在桌心另一侧'); continue; }
      if (N % 2 === 0 && d === N / 2) {
        near(n.x, 0, 1e-9, '正对面 N=' + N + ' my=' + my);
      } else if (d < N / 2) {
        assert.ok(n.x < -1e-6, '左邻应在屏幕左侧 N=' + N + ' my=' + my + ' s=' + s + ' x=' + n.x);
      } else {
        assert.ok(n.x > 1e-6, '右邻应在屏幕右侧 N=' + N + ' my=' + my + ' s=' + s + ' x=' + n.x);
      }
      assert.ok(n.y > -1e-9 || d > 0, '对手在桌心上方或同高');
      assert.ok(n.z > 0.5, '所有座位都在镜头前方');
    }
  }
});

test('7. 互看一致性：甲看乙在左 ⇔ 乙看甲在右；正对面互相正对；不镜像', () => {
  const mirror = { left: 'right', right: 'left', opposite: 'opposite', self: 'self' };
  for (const N of NS) for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
    assert.equal(S.screenSide(a, b, N), mirror[S.screenSide(b, a, N)], 'N=' + N + ' ' + a + '↔' + b);
  }
  // 具体 4 人示例（设计 §3.3.2 表）：每台设备下左邻 = 顺时针下一位
  const tbl = [
    [0, 1, 2, 3], // my=0: 左=1 对=2 右=3
    [1, 2, 3, 0],
    [2, 3, 0, 1],
    [3, 0, 1, 2]
  ];
  for (const [my, left, opp, right] of tbl) {
    assert.equal(S.screenSide(left, my, 4), 'left');
    assert.equal(S.screenSide(opp, my, 4), 'opposite');
    assert.equal(S.screenSide(right, my, 4), 'right');
  }
  // 投影方向复核：以座位 1 为视角时，座位 2 在其屏幕左侧
  const cam = S.camera(1, 4, 750 / 1334);
  const n2 = S.project(cam, S.P(2, 4)), n0 = S.project(cam, S.P(0, 4));
  assert.ok(n2.x < 0, '小满(1) 看老周(2) 在其左侧');
  assert.ok(n0.x > 0, '小满(1) 看阿柚(0) 在其右侧');
});

test('8. 本席锚点恒在画面下方中央（|x−W/2| 极小、y 靠下），名牌 / 手牌锚定区域稳定', () => {
  for (const aspect of [[750, 1334], [1334, 750]]) {
    const [W, H] = aspect;
    for (const N of NS) for (let my = 0; my < N; my++) {
      const cam = S.camera(my, N, W / H);
      const p = S.P(my, N);
      const l = S.projectLogical(cam, { x: p.x, y: 1.55, z: p.z }, W, H);
      assert.ok(Math.abs(l.x - W / 2) < 0.12 * W, '本席锚点在水平中央区域');
      assert.ok(l.y > 0.62 * H, '本席锚点在画面下半部 y=' + l.y.toFixed(1) + '/' + H);
      assert.ok(l.y < H, '本席锚点在画面内');
    }
  }
});

test('9. 俯瞰相机与 spec 输出', () => {
  for (const N of NS) {
    const t = S.topCamera(N, 750 / 1334);
    assert.ok(t.eye.y > 2 * S.radiusFor(N));
    assert.deepEqual(t.up, { x: 0, y: 0, z: -1 });
    const spec = S.cameraSpec(S.camera(2, 4, 0.6));
    assert.equal(spec.eye.length, 3); assert.equal(spec.fov, 44); assert.equal(spec.lookAt[1], 0.35);
  }
});

test('9b. 俯瞰安全区拟合 topCameraFit：整圈座位（含小灵余量）落入可用矩形，桌心对准矩形中心', () => {
  const cases = [
    { W: 750, H: 1333, rect: { x: 10, y: 398, w: 730, h: 769 } },   /* 竖屏 19.5:9 */
    { W: 750, H: 977, rect: { x: 10, y: 398, w: 730, h: 413 } },    /* 竖屏较矮 */
    { W: 1333, H: 750, rect: { x: 16, y: 184, w: 963, h: 422 } }    /* 横屏避开右侧操作坞 */
  ];
  for (const c of cases) {
    for (const N of NS) {
      const aspect = c.W / c.H;
      const cam = S.topCameraFit(N, aspect, c.rect, c.W, c.H);
      const R = S.radiusFor(N);
      assert.ok(cam.eye.y > 2 * R, '机位在桌心上方');
      assert.deepEqual(cam.up, { x: 0, y: 0, z: -1 });
      assert.equal(cam.top, true);
      /* 桌心 → 矩形中心（屏幕向下坐标） */
      const c0 = S.projectLogical(cam, { x: 0, y: 0, z: 0 }, c.W, c.H);
      assert.ok(Math.abs(c0.x - (c.rect.x + c.rect.w / 2)) < 0.05, '桌心 x 对准矩形中心');
      assert.ok(Math.abs(c0.y - (c.H - (c.rect.y + c.rect.h / 2))) < 0.05, '桌心 y 对准矩形中心');
      /* 座位环 + 0.62 小灵余量 不越出矩形 */
      assert.ok((R + 0.62) * cam.pxPerWorld <= Math.min(c.rect.w, c.rect.h) / 2 + 0.05, '座位环内切于可用矩形');
      for (let s = 0; s < N; s++) {
        const p = S.P(s, N, R), l = S.projectLogical(cam, { x: p.x, y: 0, z: p.z }, c.W, c.H);
        const ly = c.H - l.y;
        assert.ok(!l.behind && l.x >= c.rect.x - 1 && l.x <= c.rect.x + c.rect.w + 1, 'N=' + N + ' 席 ' + s + ' x 在矩形内');
        assert.ok(ly >= c.rect.y - 1 && ly <= c.rect.y + c.rect.h + 1, 'N=' + N + ' 席 ' + s + ' y 在矩形内');
      }
    }
  }
});

test('10. 昵称清洗：去控制字符与尖括号、压缩空白、≤16 字符、空回退「玩家」', () => {
  assert.equal(S.cleanName('  小  满  '), '小 满');
  assert.equal(S.cleanName('阿柚<script>'), '阿柚script');
  assert.equal(S.cleanName('a\tb\nc'), 'abc');
  assert.equal(S.cleanName(''), '玩家');
  assert.equal(S.cleanName(null), '玩家');
  assert.equal(S.cleanName('   '), '玩家');
  const long = '一二三四五六七八九十一二三四五六七八';
  const out = S.cleanName(long);
  assert.equal(Array.from(out).length, 16);
  assert.equal(out, '一二三四五六七八九十一二三四五六');
  assert.ok(Array.from(S.cleanName('😀'.repeat(20))).length <= 16, '按字符而非 UTF-16 单元截断');
  assert.equal(S.cleanAvatar('owl'), 'owl'); assert.equal(S.cleanAvatar('nope'), 'cat');
});

test('11. 展示名去重：重名自动追加 ·2、·3，不改写原始 name', () => {
  const seats = S.newSeats({ pid: 'p_host', name: '阿柚', avatar: 'cat' });
  seats.push({ seat: 1, pid: 'p2', name: '小满', avatar: 'fox', kind: 'human', aiLevel: null, confirmed: false, online: true, isHost: false });
  seats.push({ seat: 2, pid: 'p3', name: '小满', avatar: 'bear', kind: 'human', aiLevel: null, confirmed: false, online: true, isHost: false });
  seats.push({ seat: 3, pid: 'p4', name: '小满', avatar: 'owl', kind: 'ai', aiLevel: 'standard', confirmed: true, online: true, isHost: false });
  assert.deepEqual(S.displayNames(seats), ['阿柚', '小满', '小满·2', '小满·3']);
  assert.equal(seats[1].name, '小满', '原值不改写');
  assert.equal(S.displayNameOf(seats, 2), '小满·2');
  const roster = S.rosterFromSeats(seats);
  assert.deepEqual(roster.map(r => r.name), ['阿柚', '小满', '小满·2', '小满·3']);
  assert.equal(roster[3].kind, 'ai'); assert.equal(roster[3].aiLevel, 'standard');
});

test('12. 添加 / 移除 AI：追加环尾、名字不撞、上限 10、移出后高位座位前移', () => {
  let seats = S.newSeats({ pid: 'p_host', name: '阿柚', avatar: 'cat' });
  const r1 = S.addAi(seats, { aiLevel: 'rookie', name: '团子', avatar: 'bear', pid: 'p_ai_1' });
  assert.equal(r1.ok, true); seats = r1.seats;
  assert.equal(seats.length, 2); assert.equal(seats[1].seat, 1); assert.equal(seats[1].aiLevel, 'rookie');
  assert.equal(seats[1].confirmed, true);
  // 名字自动避让
  let r2 = S.addAi(seats, { pid: 'p_ai_2' }); seats = r2.seats;
  assert.ok(seats[2].name && seats[2].name !== '阿柚' && seats[2].name !== '团子');
  assert.equal(seats[2].aiLevel, 'standard');
  while (seats.length < 10) seats = S.addAi(seats, { pid: 'p_ai_x' + seats.length }).seats;
  assert.equal(seats.length, 10);
  const full = S.addAi(seats, { pid: 'p_ai_11' });
  assert.equal(full.ok, false); assert.equal(full.error, 'ROOM_FULL');
  // 删除中间 AI
  const rm = S.removeAi(seats, 3);
  assert.equal(rm.ok, true); assert.equal(rm.seats.length, 9);
  assert.equal(rm.seats[3].seat, 3);
  for (let i = 0; i < 9; i++) assert.equal(rm.seats[i].seat, i);
  assert.equal(rm.seats[0].isHost, true);
  // 不能移除真人 / 主持人
  assert.equal(S.removeAi(seats, 0).ok, false);
  assert.equal(S.removeHuman(seats, 0).ok, false);
  // 切换 AI 档位循环
  const c1 = S.cycleAi(r1.seats, 1); assert.equal(c1.aiLevel, 'standard');
  const c2 = S.cycleAi(c1.seats, 1); assert.equal(c2.aiLevel, 'shark');
  const c3 = S.cycleAi(c2.seats, 1); assert.equal(c3.aiLevel, 'rookie');
  assert.equal(S.cycleAi(seats, 0).ok, false);
});

test('13. 房主换座：只能在 seat 1..N−1 交换；主持人固定；被移动真人置已确认', () => {
  let seats = S.newSeats({ pid: 'p_host', name: '阿柚' });
  seats.push({ seat: 1, pid: 'p2', name: '小满', avatar: 'fox', kind: 'human', aiLevel: null, confirmed: false, online: true, isHost: false });
  seats.push({ seat: 2, pid: 'p_ai', name: '墨墨', avatar: 'owl', kind: 'ai', aiLevel: 'shark', confirmed: true, online: true, isHost: false });
  const sw = S.hostSwap(seats, 1, 2);
  assert.equal(sw.ok, true);
  assert.equal(sw.seats[1].pid, 'p_ai');
  assert.equal(sw.seats[2].pid, 'p2');
  assert.equal(sw.seats[2].confirmed, true, '被房主移动的真人视为已确认');
  assert.equal(sw.seats[0].pid, 'p_host');
  assert.equal(sw.seats[0].isHost, true);
  assert.equal(S.hostSwap(seats, 0, 1).ok, false, 'S0 固定不参与交换');
  assert.equal(S.hostSwap(seats, 0, 2).error, 'SEAT_FIXED');
  const all = S.hostConfirmAll(seats);
  assert.ok(all.every(s => s.kind !== 'human' || s.confirmed));
  assert.equal(seats[1].confirmed, false, '纯函数不修改输入');
});

test('14. 成员认领座位 claimSeat / applyClaim：自己 / AI 立即换 / 真人待审批', () => {
  let seats = S.newSeats({ pid: 'p_host', name: '阿柚' });
  seats.push({ seat: 1, pid: 'p2', name: '小满', avatar: 'fox', kind: 'human', aiLevel: null, confirmed: false, online: true, isHost: false });
  seats.push({ seat: 2, pid: 'p_ai', name: '墨墨', avatar: 'owl', kind: 'ai', aiLevel: 'shark', confirmed: true, online: true, isHost: false });
  seats.push({ seat: 3, pid: 'p3', name: '老周', avatar: 'bear', kind: 'human', aiLevel: null, confirmed: true, online: true, isHost: false });
  assert.equal(S.claimSeat(seats, 'nobody', 1).error, 'NOT_IN_ROOM');
  assert.equal(S.claimSeat(seats, 'p2', 9).error, 'INVALID_SEAT');
  // 认自己
  const self = S.claimSeat(seats, 'p2', 1);
  assert.equal(self.kind, 'self'); assert.equal(self.seats[1].confirmed, true);
  // 认 AI：立即交换，AI 补原位
  const ai = S.claimSeat(seats, 'p2', 2);
  assert.equal(ai.kind, 'ai');
  assert.equal(ai.seats[2].pid, 'p2'); assert.equal(ai.seats[2].confirmed, true);
  assert.equal(ai.seats[1].pid, 'p_ai'); assert.equal(ai.seats[1].kind, 'ai');
  assert.equal(ai.seats[2].isHost, false);
  assert.equal(ai.seats[0].isHost, true, '换座后主持人锚点仍是 seat 0（回归：isHost 不得被清空）');
  assert.equal(S.canStart(ai.seats).ok, true, '换座后仍可开局');
  // 主持人锚点 S0 不可被认领 / 换出
  assert.equal(S.claimSeat(seats, 'p2', 0).error, 'HOST_SEAT_FIXED');
  assert.equal(S.claimSeat(seats, 'p_host', 2).error, 'HOST_SEAT_FIXED');
  assert.equal(S.applyClaim(seats, { fromPid: 'p2', fromSeat: 1, toSeat: 0 }, true).error, 'CLAIM_GONE');
  // 认真人：只生成 claim，不改 seats
  const cl = S.claimSeat(seats, 'p2', 3);
  assert.equal(cl.kind, 'human');
  assert.deepEqual(cl.claim, { fromPid: 'p2', fromSeat: 1, toSeat: 3 });
  assert.equal(cl.seats[1].pid, 'p2', '待审批不改变座位');
  // 房主拒绝
  const rej = S.applyClaim(seats, cl.claim, false);
  assert.equal(rej.ok, true); assert.equal(rej.accepted, false); assert.equal(rej.seats[1].pid, 'p2');
  // 房主同意：两人交换；发起者 confirmed=true，被换者 confirmed=false
  const acc = S.applyClaim(seats, cl.claim, true);
  assert.equal(acc.ok, true); assert.equal(acc.accepted, true);
  assert.equal(acc.seats[3].pid, 'p2'); assert.equal(acc.seats[3].confirmed, true, '发起者确认');
  assert.equal(acc.seats[1].pid, 'p3'); assert.equal(acc.seats[1].confirmed, false, '被换者需重新确认');
  assert.equal(acc.seats[0].pid, 'p_host'); assert.equal(acc.seats[0].isHost, true);
  for (let i = 0; i < 4; i++) assert.equal(acc.seats[i].seat, i);
  // 目标已变（座位不再是人）→ CLAIM_GONE
  assert.equal(S.applyClaim(ai.seats, { fromPid: 'p2', fromSeat: 2, toSeat: 1 }, true).error, 'CLAIM_GONE');
  assert.equal(S.applyClaim(ai.seats, { fromPid: 'gone', fromSeat: 1, toSeat: 3 }, true).error, 'CLAIM_GONE');
  // 改资料
  const prof = S.setProfile(seats, 'p3', { name: '  老  周<script> ', avatar: 'dragon' });
  assert.equal(prof.ok, true); assert.equal(prof.seats[3].name, '老 周script'); assert.equal(prof.seats[3].avatar, 'dragon');
  assert.equal(S.setProfile(seats, 'p2', { name: '小满' }).seats[1].avatar, 'fox', '仅改名时头像保留');
});

test('15. 开始条件与名单：2–10 人、离线真人阻挡并给出原因、不足 2 人提示', () => {
  let seats = S.newSeats({ pid: 'p_host', name: '阿柚' });
  assert.equal(S.canStart(seats).ok, false);
  assert.match(S.canStart(seats).reason, /至少需要 2 位玩家/);
  seats = S.addAi(seats, { pid: 'p_ai', name: '墨墨' }).seats;
  assert.equal(S.canStart(seats).ok, true);
  assert.equal(S.unconfirmedHumans(seats), 0);
  seats.push({ seat: 2, pid: 'p3', name: '老周', avatar: 'bear', kind: 'human', aiLevel: null, confirmed: false, online: false, isHost: false });
  const cs = S.canStart(seats);
  assert.equal(cs.ok, false); assert.match(cs.reason, /重连中/);
  assert.equal(S.unconfirmedHumans(seats), 1);
  seats[2].online = true;
  assert.equal(S.canStart(seats).ok, true);
  while (seats.length < 10) seats = S.addAi(seats, { pid: 'pa' + seats.length }).seats;
  assert.equal(S.canStart(seats).ok, true);
  seats[0].isHost = false;
  assert.equal(S.canStart(seats).ok, false);
});

test('16. 方位环图 ringPoint / ringHit：主持人 S0 在正下方，顺时针递增', () => {
  const N = 4, cx = 300, cy = 300, r = 100;
  const p0 = S.ringPoint(0, N, cx, cy, r);
  near(p0.x, cx, 1e-9); near(p0.y, cy + r, 1e-9);
  const p1 = S.ringPoint(1, N, cx, cy, r);
  near(p1.x, cx - r, 1e-9); near(p1.y, cy, 1e-9);
  const p2 = S.ringPoint(2, N, cx, cy, r);
  near(p2.x, cx, 1e-9); near(p2.y, cy - r, 1e-9);
  const p3 = S.ringPoint(3, N, cx, cy, r);
  near(p3.x, cx + r, 1e-9); near(p3.y, cy, 1e-9);
  for (let s = 0; s < N; s++) {
    const p = S.ringPoint(s, N, cx, cy, r);
    assert.equal(S.ringHit(p.x + 4, p.y - 3, N, cx, cy, r, 20), s);
  }
  assert.equal(S.ringHit(cx, cy, N, cx, cy, r, 20), -1);
});
