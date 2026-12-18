'use strict';

/**
 * 《步步为营》规则内核测试
 * 运行：node --test tests/bubuweiying_rules.test.js
 *
 * 直接读取单文件游戏 games/bubuweiying.html 中的规则内核脚本（不依赖 DOM / Three.js）。
 * 覆盖：配件常量、走子/跳跃/斜跳、挡板重叠/交叉/封路、回合与胜负、两种数字版和棋、
 *       预览纯函数、序列化校验与随机合法自对弈。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const GAME_PATH = path.join(ROOT, 'games', 'bubuweiying.html');
const GAME_HTML = fs.readFileSync(GAME_PATH, 'utf8');

function scriptBlocks(html) {
  const out = [];
  const re = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) if (m[1].trim()) out.push(m[1]);
  return out;
}

function loadRules() {
  const blocks = scriptBlocks(GAME_HTML);
  const idx = blocks.findIndex(b => b.includes('var BBWY_RULES = (function'));
  assert.ok(idx >= 0, '规则内核脚本块应存在');
  // 在宿主 realm 中执行，避免 vm 跨 realm 数组导致 deepStrictEqual 原型不一致
  const mod = { exports: {} };
  const fn = new Function('module', 'window', blocks[idx] + '\nreturn module.exports;');
  return fn(mod, {});
}

const K = loadRules();

/* ---------------- 测试辅助 ---------------- */

function clone(st) { return K.cloneState(st); }
function setPawns(st, pairs) {
  for (let s = 0; s < 4; s++) if (pairs[s] !== undefined) st.pawns[s] = pairs[s] ? pairs[s].slice() : null;
  return st;
}
function putWall(st, o, r, c, owner, charge) {
  const i = K.bitIndex(r, c);
  if (o === 'H') st.wallsH = K.setBit(st.wallsH, i); else st.wallsV = K.setBit(st.wallsV, i);
  if (charge && owner != null) st.wallsLeft[owner]--;
  return st;
}
function mk(opts, walls, pawns, turn) {
  const st = K.createGame(Object.assign({ mode: '2p', starter: 0, drawRule: true }, opts || {}));
  if (walls) for (const w of walls) putWall(st, w[0], w[1], w[2], w[3] === undefined ? null : w[3], w[4] !== false);
  if (pawns) setPawns(st, pawns);
  if (turn !== undefined) st.turn = turn;
  return st;
}
function norm(st) {
  return {
    v: st.v, mode: st.mode, drawRule: st.drawRule,
    pawns: st.pawns.map(p => (p ? [p[0], p[1]] : null)),
    wallsH: st.wallsH.toString(16), wallsV: st.wallsV.toString(16),
    wallsLeft: st.wallsLeft.slice(), turn: st.turn, starter: st.starter,
    moveNo: st.moveNo, noWallPlies: st.noWallPlies, rep: Object.assign({}, st.rep),
    phase: st.phase, winner: st.winner, draw: st.draw, overReason: st.overReason
  };
}
function sameState(a, b) { assert.deepEqual(norm(a), norm(b)); }
function hasMove(moves, r, c, kind) {
  return moves.some(m => m.to[0] === r && m.to[1] === c && (!kind || m.kind === kind));
}
function findMove(moves, r, c) { return moves.find(m => m.to[0] === r && m.to[1] === c); }
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function playSeq(st, seq) {
  for (const [seat, to] of seq) {
    const res = K.movePawn(st, seat, to);
    assert.equal(res.ok, true, `move ${seat}->${to} should be legal: ${res.reason}`);
    st = res.state;
  }
  return st;
}

/* ---------------- 用例 ---------------- */

test('1. 常量自检：棋盘 / 槽位 / 模式 / 起点 / 目标线', () => {
  assert.equal(K.N, 9);
  assert.equal(K.CELLS, 81);
  assert.equal(K.SLOT_N, 8);
  assert.equal(K.WALL_SLOTS, 128);
  assert.equal(K.DRAW_NO_WALL_PLIES, 60);
  assert.deepEqual(K.MODES['2p'].seats, [0, 2]);
  assert.equal(K.MODES['2p'].walls, 10);
  assert.deepEqual(K.MODES['4p'].seats, [0, 1, 2, 3]);
  assert.equal(K.MODES['4p'].walls, 5);
  assert.deepEqual(K.SEATS.map(s => s.colorName), ['朱方', '琥方', '靛方', '松方']);
  assert.deepEqual(K.SEATS.map(s => s.start), [[8, 4], [4, 0], [0, 4], [4, 8]]);

  const st2 = K.createGame({ mode: '2p', starter: 2 });
  assert.deepEqual(st2.pawns, [[8, 4], null, [0, 4], null]);
  assert.deepEqual(st2.wallsLeft, [10, null, 10, null]);
  assert.equal(st2.turn, 2); assert.equal(st2.starter, 2);
  assert.equal(st2.phase, 'playing'); assert.equal(st2.moveNo, 0);

  const st4 = K.createGame({ mode: '4p', starter: 1 });
  assert.deepEqual(st4.pawns, [[8, 4], [4, 0], [0, 4], [4, 8]]);
  assert.deepEqual(st4.wallsLeft, [5, 5, 5, 5]);
  assert.equal(st4.turn, 1);
  assert.equal(K.createGame({ mode: '4p', starter: 3 }).starter, 3);
  assert.deepEqual(K.activeSeats(st4), [0, 1, 2, 3]);

  for (let c = 0; c < 9; c++) assert.equal(K.isGoalCell(0, 0, c), true);
  for (let c = 0; c < 9; c++) assert.equal(K.isGoalCell(2, 8, c), true);
  for (let r = 0; r < 9; r++) assert.equal(K.isGoalCell(1, r, 8), true);
  for (let r = 0; r < 9; r++) assert.equal(K.isGoalCell(3, r, 0), true);
  assert.equal(K.isGoalCell(0, 1, 0), false);
  assert.equal(K.isGoalCell(1, 0, 7), false);
  assert.equal(K.isGoalCell(2, 7, 8), false);
  assert.equal(K.isGoalCell(3, 8, 1), false);
  assert.equal(K.isGoalCell(0, 0, 8), true); // 角落也属于两条边
});

test('2. 初始合法走子：2 人 / 4 人每席 3 个普通步', () => {
  const st2 = K.createGame({ mode: '2p', starter: 0 });
  for (const seat of [0, 2]) {
    const ms = K.legalPawnMoves(st2, seat);
    assert.equal(ms.length, 3);
    assert.ok(ms.every(m => m.kind === 'step' && m.over === null));
  }
  assert.deepEqual(K.legalPawnMoves(st2, 0).map(m => m.to).sort(), [[7, 4], [8, 3], [8, 5]].sort());
  const st4 = K.createGame({ mode: '4p', starter: 0 });
  for (const seat of [0, 1, 2, 3]) {
    const ms = K.legalPawnMoves(st4, seat);
    assert.equal(ms.length, 3, `seat ${seat}`);
    assert.ok(ms.every(m => m.kind === 'step'));
  }
});

test('3. 普通走子：四向一格、可后退可横走、不可斜走、不出界', () => {
  const st = mk({ mode: '2p', starter: 0 }, null, { 0: [4, 4], 2: [0, 0] });
  const ms = K.legalPawnMoves(st, 0);
  assert.equal(ms.length, 4);
  for (const [r, c] of [[3, 4], [5, 4], [4, 3], [4, 5]]) assert.ok(hasMove(ms, r, c, 'step'));
  for (const [r, c] of [[3, 3], [3, 5], [5, 3], [5, 5]]) assert.equal(hasMove(ms, r, c), false);
  // 中心向四个方向都能走（含后退、横走）
  for (const to of [[3, 4], [5, 4], [4, 3], [4, 5]]) {
    const r = K.movePawn(st, 0, to);
    assert.equal(r.ok, true);
    assert.equal(r.state.pawns[0][0], to[0]);
    assert.equal(r.state.pawns[0][1], to[1]);
    assert.equal(r.state.moveNo, 1);
    assert.equal(r.state.turn, 2);
  }
  // 角落 2 个合法步
  const corner = mk({ mode: '2p', starter: 0 }, null, { 0: [0, 0], 2: [8, 8] });
  assert.deepEqual(K.legalPawnMoves(corner, 0).map(m => m.to).sort(), [[0, 1], [1, 0]].sort());
  // 非法目标
  assert.equal(K.movePawn(st, 0, [3, 3]).reason, 'ILLEGAL_MOVE');
  assert.equal(K.movePawn(st, 0, [4, 4]).reason, 'ILLEGAL_MOVE');
  assert.equal(K.movePawn(st, 0, [9, 4]).reason, 'ILLEGAL_MOVE');
});

test('4. 挡板阻断走子与 edgeOpen 四方向公式（含边界）', () => {
  const st = mk({ mode: '2p', starter: 0 }, [['H', 3, 4], ['V', 4, 3]], { 0: [4, 4], 2: [0, 0] });
  let ms = K.legalPawnMoves(st, 0);
  assert.equal(hasMove(ms, 3, 4), false, 'H(3,4) 挡上方');
  assert.equal(hasMove(ms, 4, 3), false, 'V(4,3) 挡左方');
  assert.ok(hasMove(ms, 5, 4, 'step'));
  assert.ok(hasMove(ms, 4, 5, 'step'));
  assert.equal(ms.length, 2);

  const st2 = mk({ mode: '2p', starter: 0 }, [['H', 3, 4], ['V', 4, 3], ['V', 4, 4]], { 0: [4, 4], 2: [0, 0] });
  ms = K.legalPawnMoves(st2, 0);
  assert.equal(ms.length, 1);
  assert.ok(hasMove(ms, 5, 4, 'step'));

  // edgeOpen 公式逐项：H(3,3) 也封住 (4,4) 的上边；H(4,3) 封住下边
  assert.equal(K.edgeOpenRaw(K.setBit(0n, K.bitIndex(3, 3)), 0n, 4, 4, 'U'), false);
  assert.equal(K.edgeOpenRaw(K.setBit(0n, K.bitIndex(3, 4)), 0n, 4, 4, 'U'), false);
  assert.equal(K.edgeOpenRaw(K.setBit(0n, K.bitIndex(4, 3)), 0n, 4, 4, 'D'), false);
  assert.equal(K.edgeOpenRaw(K.setBit(0n, K.bitIndex(4, 4)), 0n, 4, 4, 'D'), false);
  assert.equal(K.edgeOpenRaw(0n, K.setBit(0n, K.bitIndex(3, 3)), 4, 4, 'L'), false);
  assert.equal(K.edgeOpenRaw(0n, K.setBit(0n, K.bitIndex(4, 3)), 4, 4, 'L'), false);
  assert.equal(K.edgeOpenRaw(0n, K.setBit(0n, K.bitIndex(3, 4)), 4, 4, 'R'), false);
  assert.equal(K.edgeOpenRaw(0n, K.setBit(0n, K.bitIndex(4, 4)), 4, 4, 'R'), false);
  // 不越界访问：边界格
  assert.equal(K.edgeOpenRaw(0n, 0n, 0, 0, 'U'), false);
  assert.equal(K.edgeOpenRaw(0n, 0n, 8, 8, 'D'), false);
  assert.equal(K.edgeOpenRaw(0n, 0n, 0, 0, 'L'), false);
  assert.equal(K.edgeOpenRaw(0n, 0n, 8, 8, 'R'), false);
  assert.equal(K.edgeOpenRaw(0n, K.setBit(0n, K.bitIndex(0, 0)), 0, 0, 'R'), false);
});

test('5. 不能停在其他棋子格；不可跳的方向不生成落点', () => {
  const st = mk({ mode: '2p', starter: 0 }, [['H', 2, 4], ['V', 3, 3], ['V', 3, 4]], { 0: [4, 4], 2: [3, 4] });
  const ms = K.legalPawnMoves(st, 0);
  assert.equal(hasMove(ms, 3, 4), false, '被占格不能作为普通步');
  // 正面被 H(2,4) 挡、两侧被 V(3,3)/V(3,4) 封；且这两块竖墙也封住己方左右两步 → 只能向下
  assert.deepEqual(ms.map(m => m.to).sort(), [[5, 4]]);
  assert.ok(ms.every(m => m.kind === 'step'));
  // 仅保留侧墙中的一块（不封己方左侧）：仍有普通步，但无任何跳跃落点
  const st2 = mk({ mode: '2p', starter: 0 }, [['H', 2, 4], ['V', 3, 3]], { 0: [4, 4], 2: [3, 4] });
  const ms2 = K.legalPawnMoves(st2, 0);
  assert.equal(ms2.some(m => m.kind === 'jump'), false);
  assert.equal(hasMove(ms2, 3, 3), false, '被侧墙封住的一侧不生成');
  assert.equal(hasMove(ms2, 3, 4), false);
  assert.ok(hasMove(ms2, 3, 5, 'jumpAside') && hasMove(ms2, 4, 5, 'step') && hasMove(ms2, 5, 4, 'step'));
});

test('6. 正面跳：正后方空且无墙 → jump，且所有普通步仍可选', () => {
  const st = mk({ mode: '2p', starter: 0 }, null, { 0: [4, 4], 2: [3, 4] });
  const ms = K.legalPawnMoves(st, 0);
  assert.equal(ms.length, 4);
  const j = findMove(ms, 2, 4);
  assert.ok(j); assert.equal(j.kind, 'jump'); assert.deepEqual(j.over, [3, 4]);
  assert.ok(hasMove(ms, 4, 3, 'step') && hasMove(ms, 4, 5, 'step') && hasMove(ms, 5, 4, 'step'));
  assert.equal(ms.some(m => m.kind === 'jumpAside'), false, '正面跳可行时不生成斜跳');
  const r = K.movePawn(st, 0, [2, 4]);
  assert.equal(r.ok, true);
  assert.equal(r.events[0].kind, 'jump');
  assert.deepEqual(r.events[0].over, [3, 4]);
});

test('7. 正面被挡板或被盘边挡住 → 两侧斜跳 jumpAside', () => {
  const st = mk({ mode: '2p', starter: 0 }, [['H', 2, 4]], { 0: [4, 4], 2: [3, 4] });
  let ms = K.legalPawnMoves(st, 0);
  assert.equal(hasMove(ms, 2, 4), false);
  assert.equal(ms.some(m => m.kind === 'jump'), false);
  const a1 = findMove(ms, 3, 3), a2 = findMove(ms, 3, 5);
  assert.ok(a1 && a1.kind === 'jumpAside' && a1.over[0] === 3 && a1.over[1] === 4);
  assert.ok(a2 && a2.kind === 'jumpAside');

  // 被盘边挡住：从 (1,4) 向 U，被跳棋在 (0,4)，正后方出界
  const edge = mk({ mode: '2p', starter: 0 }, null, { 0: [1, 4], 2: [0, 4] });
  ms = K.legalPawnMoves(edge, 0);
  assert.equal(hasMove(ms, 0, 4), false);
  assert.ok(hasMove(ms, 0, 3, 'jumpAside') && hasMove(ms, 0, 5, 'jumpAside'));
  assert.equal(ms.some(m => m.kind === 'jump'), false);
});

test('8. 斜跳侧墙：被跳棋子与侧格之间有墙则该侧不可落', () => {
  const base = [['H', 2, 4]];
  let st = mk({ mode: '2p', starter: 0 }, base.concat([['V', 3, 3]]), { 0: [4, 4], 2: [3, 4] });
  let ms = K.legalPawnMoves(st, 0);
  assert.equal(hasMove(ms, 3, 3), false, 'V(3,3) 封住左侧格');
  assert.ok(hasMove(ms, 3, 5, 'jumpAside'), '右侧仍可斜跳');
  st = mk({ mode: '2p', starter: 0 }, base.concat([['V', 3, 4]]), { 0: [4, 4], 2: [3, 4] });
  ms = K.legalPawnMoves(st, 0);
  assert.ok(hasMove(ms, 3, 3, 'jumpAside'), '左侧仍可斜跳');
  assert.equal(hasMove(ms, 3, 5), false, 'V(3,4) 封住右侧格');
  st = mk({ mode: '2p', starter: 0 }, [['H', 2, 4], ['V', 3, 3], ['V', 3, 4]], { 0: [4, 4], 2: [3, 4] });
  ms = K.legalPawnMoves(st, 0);
  assert.equal(ms.some(m => m.kind === 'jumpAside' || m.kind === 'jump'), false, '两侧都被侧墙封住');
  // 身后的挡板不影响另一侧
  st = mk({ mode: '2p', starter: 0 }, [['H', 2, 4], ['V', 3, 3]], { 0: [4, 4], 2: [3, 4] });
  ms = K.legalPawnMoves(st, 0);
  assert.ok(hasMove(ms, 3, 5, 'jumpAside'));
  // 站在被跳棋子位置斜跳到侧格（落点为空且无侧墙）
  const r = K.movePawn(st, 0, [3, 5]);
  assert.equal(r.ok, true);
  assert.equal(r.events[0].kind, 'jumpAside');
});

test('9. 4 人局三子一线：正面落点被第三子占据 → 不可连跳两子，只能斜跳空侧', () => {
  const st = mk({ mode: '4p', starter: 0 }, null, { 0: [4, 4], 1: [3, 4], 2: [2, 4], 3: [8, 0] });
  let ms = K.legalPawnMoves(st, 0);
  assert.equal(hasMove(ms, 2, 4), false, '不能连跳两子');
  assert.equal(ms.some(m => m.kind === 'jump'), false);
  assert.ok(hasMove(ms, 3, 3, 'jumpAside') && hasMove(ms, 3, 5, 'jumpAside'));
  const st2 = clone(st); st2.pawns[3] = [3, 3];
  ms = K.legalPawnMoves(st2, 0);
  assert.equal(hasMove(ms, 3, 3), false, '侧格被第四子占据');
  assert.ok(hasMove(ms, 3, 5, 'jumpAside'));
  const r = K.movePawn(st2, 0, [3, 5]);
  assert.equal(r.ok, true);
  assert.equal(r.events[0].kind, 'jumpAside');
});

test('10. 相邻两子之间隔挡板不能跳；向后跳 / 向侧跳合法（A5）', () => {
  const blocked = mk({ mode: '2p', starter: 0 }, [['H', 3, 4]], { 0: [4, 4], 2: [3, 4] });
  let ms = K.legalPawnMoves(blocked, 0);
  assert.equal(ms.some(m => m.kind === 'jump' || m.kind === 'jumpAside'), false, '中间有墙时不能跳过');
  assert.ok(hasMove(ms, 4, 3, 'step') && hasMove(ms, 4, 5, 'step') && hasMove(ms, 5, 4, 'step'));

  // 向后跳：己方棋子在 (4,4)，对方在 (5,4)，向下正面跳
  const back = mk({ mode: '2p', starter: 0 }, null, { 0: [4, 4], 2: [5, 4] });
  ms = K.legalPawnMoves(back, 0);
  const j = findMove(ms, 6, 4);
  assert.ok(j && j.kind === 'jump' && j.over[0] === 5 && j.over[1] === 4);

  // 向侧跳：对方在右 (4,5)
  const side = mk({ mode: '2p', starter: 0 }, null, { 0: [4, 4], 2: [4, 5] });
  ms = K.legalPawnMoves(side, 0);
  const s = findMove(ms, 4, 6);
  assert.ok(s && s.kind === 'jump' && s.over[0] === 4 && s.over[1] === 5);
});

test('11. 空盘全部 128 槽位合法，各席 count === 128', () => {
  const st2 = K.createGame({ mode: '2p', starter: 0 });
  for (const seat of [0, 2]) {
    const r = K.legalWallSlots(st2, seat);
    assert.equal(r.count, 128);
    assert.ok(r.H.every(v => v === 1) && r.V.every(v => v === 1));
    assert.equal(r.H.length, 64); assert.equal(r.V.length, 64);
  }
  assert.equal(K.legalWallSlots(st2, 1).count, 0, '不在场座位无槽位');
  const st4 = K.createGame({ mode: '4p', starter: 0 });
  for (const seat of [0, 1, 2, 3]) assert.equal(K.legalWallSlots(st4, seat).count, 128);
});

test('12. 重叠：同向相邻槽位互斥；首尾相接 / 不同排合法', () => {
  const stH = mk({ mode: '2p', starter: 0 }, [['H', 4, 4]]);
  for (const c of [3, 4, 5]) {
    assert.equal(K.validateWall(stH, 0, 'H', 4, c).reason, 'OVERLAP', `H(4,${c})`);
  }
  assert.equal(K.validateWall(stH, 0, 'H', 4, 2).ok, true);
  assert.equal(K.validateWall(stH, 0, 'H', 3, 4).ok, true);
  assert.equal(K.validateWall(stH, 0, 'H', 5, 4).ok, true);
  const stV = mk({ mode: '2p', starter: 0 }, [['V', 3, 4]]);
  for (const r of [2, 3, 4]) {
    assert.equal(K.validateWall(stV, 0, 'V', r, 4).reason, 'OVERLAP', `V(${r},4)`);
  }
  assert.equal(K.validateWall(stV, 0, 'V', 1, 4).ok, true);
  assert.equal(K.validateWall(stV, 0, 'V', 5, 4).ok, true);
  assert.equal(K.validateWall(stV, 0, 'V', 3, 3).ok, true);
  // 首尾相接：H(4,4) 后 H(4,2) 合法
  const st2 = mk({ mode: '2p', starter: 0 }, [['H', 4, 4], ['H', 4, 2]]);
  assert.equal(K.validateWall(st2, 0, 'H', 4, 0).ok, true);
  // 通过真实 placeWall 验证同样结论
  let g = K.createGame({ mode: '2p', starter: 0 });
  const firstW = K.placeWall(g, 0, 'H', 4, 4);
  assert.equal(firstW.ok, true);
  g = firstW.state;
  assert.equal(K.placeWall(g, 0, 'H', 4, 4).reason, 'NOT_YOUR_TURN', '落墙后轮到对方');
  assert.equal(K.validateWall(g, 2, 'H', 4, 5).reason, 'OVERLAP');
  assert.equal(K.placeWall(g, 2, 'H', 4, 5).reason, 'OVERLAP');
  assert.equal(K.placeWall(g, 2, 'H', 4, 2).ok, true);
});

test('13. 交叉互斥，T 形相接与端点相接合法', () => {
  const stH = mk({ mode: '2p', starter: 0 }, [['H', 4, 4]]);
  assert.equal(K.validateWall(stH, 0, 'V', 4, 4).reason, 'CROSS');
  for (const [r, c] of [[3, 4], [5, 4], [4, 3], [4, 5]]) {
    assert.equal(K.validateWall(stH, 0, 'V', r, c).ok, true, `V(${r},${c}) 应合法`);
  }
  const stV = mk({ mode: '2p', starter: 0 }, [['V', 4, 4]]);
  assert.equal(K.validateWall(stV, 0, 'H', 4, 4).reason, 'CROSS');
  for (const [r, c] of [[3, 4], [5, 4], [4, 3], [4, 5]]) {
    assert.equal(K.validateWall(stV, 0, 'H', r, c).ok, true, `H(${r},${c}) 应合法`);
  }
  // 真实对局：0 号位 H(4,4) → 2 号位 V(4,4) 非法 → V(3,4) 合法
  let g = K.createGame({ mode: '2p', starter: 0 });
  g = K.placeWall(g, 0, 'H', 4, 4).state;
  assert.equal(K.placeWall(g, 2, 'V', 4, 4).reason, 'CROSS');
  const ok = K.placeWall(g, 2, 'V', 3, 4);
  assert.equal(ok.ok, true);
  assert.equal(ok.events[0].type, 'WALL_PLACED');
});

test('14. 越界与挡板用完的错误及优先级', () => {
  const st = mk({ mode: '2p', starter: 0 });
  for (const [o, r, c] of [['H', -1, 4], ['H', 4, 8], ['V', 8, 0], ['V', 0, -1], ['X', 2, 2], ['H', 1.5, 2], ['H', 2, 2.5]]) {
    assert.equal(K.validateWall(st, 0, o, r, c).reason, 'OUT_OF_BOUNDS', `${o}(${r},${c})`);
  }
  const out = clone(st); out.wallsLeft[0] = 0;
  assert.equal(K.validateWall(out, 0, 'H', -1, 5).reason, 'NO_WALLS', 'NO_WALLS 优先于越界');
  assert.equal(K.validateWall(out, 0, 'H', 4, 4).reason, 'NO_WALLS');
  assert.equal(K.validateWall(out, 0, 'H', 4, 4).blockedSeats, undefined);
});

test('15. 封死去路：封自己 / 封多人 / 一墙同时封死两席', () => {
  // 封死自己：pawn0 (1,0)，仅剩 U 出口
  let st = mk({ mode: '2p', starter: 0 }, [['H', 1, 0], ['V', 1, 0]], { 0: [1, 0], 2: [8, 8] });
  let v = K.validateWall(st, 0, 'H', 0, 0);
  assert.equal(v.ok, false);
  assert.equal(v.reason, 'BLOCKS_PATH');
  assert.deepEqual(v.blockedSeats, [0]);

  // 一墙同时封死两席：2×2 封闭区 (4,0),(4,1),(5,0),(5,1) 下方缺口 H(5,0)
  st = mk({ mode: '2p', starter: 0 }, [['H', 3, 0], ['V', 4, 1]], { 0: [4, 0], 2: [5, 0] });
  v = K.validateWall(st, 0, 'H', 5, 0);
  assert.equal(v.reason, 'BLOCKS_PATH');
  assert.deepEqual(v.blockedSeats, [0, 2], '按座位序列出全部被封死座位');
  const p = K.previewWall(st, 0, 'H', 5, 0);
  assert.equal(p.ok, false); assert.equal(p.reason, 'BLOCKS_PATH');
  assert.deepEqual(p.blockedSeats, [0, 2]);
  assert.ok(Array.isArray(p.deltas) && p.deltas.length === 2);

  // 真实 placeWall 拒绝封路
  let g = K.createGame({ mode: '2p', starter: 0 });
  g = setPawns(g, { 0: [1, 4], 2: [0, 4], 1: null, 3: null });
  g.pawns[2] = [8, 4];
  g = setPawns(g, { 0: [1, 4], 2: [8, 4] });
  // 人为布置：朱方在 (1,4) 只剩向上出口，两侧与后方封住
  g = putWall(g, 'H', 1, 4, null, false); // 下方
  g = putWall(g, 'V', 1, 3, null, false); // 左侧 V(1,3) 覆盖 rows1,2? 需覆盖 (1,4)-(1,3) 由 V(1,3)
  g = putWall(g, 'V', 1, 4, null, false); // 右侧
  const res = K.placeWall(g, 0, 'H', 0, 4);
  assert.equal(res.ok, false); assert.equal(res.reason, 'BLOCKS_PATH'); assert.deepEqual(res.blockedSeats, [0]);
});

test('16. 留一条通路仍合法；BFS 忽略棋子占位', () => {
  let st = mk({ mode: '2p', starter: 0 }, [['H', 1, 0], ['V', 1, 0]], { 0: [1, 0], 2: [8, 8] });
  // 仅剩 (1,0)→(0,0) 一条路；在别处放不碰该路的墙仍合法
  let v = K.validateWall(st, 0, 'H', 0, 1);
  assert.equal(v.ok, true);
  assert.equal(K.validateWall(st, 0, 'H', 0, 0).reason, 'BLOCKS_PATH');
  // 放一枚对方棋子堵在唯一通路上：BFS 忽略占位，仍视作有路
  st = mk({ mode: '2p', starter: 0 }, [['H', 1, 0], ['V', 1, 0]], { 0: [1, 0], 2: [0, 0] });
  assert.equal(K.hasPathToGoal(st, 0), true);
  assert.equal(K.validateWall(st, 0, 'H', 0, 1).ok, true);
  assert.equal(K.validateWall(st, 0, 'H', 0, 0).reason, 'BLOCKS_PATH');
  assert.equal(K.hasPathToGoal(st, 2), true);
});

test('17. 挡板消耗与耗尽后只能走子', () => {
  let g = K.createGame({ mode: '2p', starter: 0 });
  let plies = 0;
  while (plies < 20) {
    const seat = g.turn;
    const slots = K.legalWallSlots(g, seat);
    assert.ok(slots.count > 0, `第 ${plies} 手应还有可放槽位`);
    let picked = null;
    for (let i = 0; i < 64 && !picked; i++) {
      if (slots.H[i]) picked = ['H', (i / 8) | 0, i % 8];
      else if (slots.V[i]) picked = ['V', (i / 8) | 0, i % 8];
    }
    const before = g.wallsLeft[seat];
    const res = K.placeWall(g, seat, picked[0], picked[1], picked[2]);
    assert.equal(res.ok, true, `place ${picked} at ply ${plies}: ${res.reason}`);
    g = res.state;
    assert.equal(g.wallsLeft[seat], before - 1);
    assert.equal(g.moveNo, plies + 1);
    assert.equal(g.turn, seat === 0 ? 2 : 0);
    plies++;
  }
  assert.deepEqual(g.wallsLeft, [0, null, 0, null]);
  assert.equal(K.popcount64(g.wallsH) + K.popcount64(g.wallsV), 20);
  for (const seat of [0, 2]) {
    assert.equal(K.legalWallSlots(g, seat).count, 0);
    assert.equal(K.validateWall(g, seat, 'H', 0, 0).reason, 'NO_WALLS');
    assert.equal(K.legalPawnMoves(g, seat).length > 0, true, '挡板用完仍可走子');
  }
  assert.equal(K.placeWall(g, 0, 'H', 0, 0).reason, 'NO_WALLS');
  const m = K.movePawn(g, 0, K.legalPawnMoves(g, 0)[0].to);
  assert.equal(m.ok, true);
  assert.equal(m.state.moveNo, 21);
});

test('18. 回合顺序与非法调用', () => {
  let g = K.createGame({ mode: '2p', starter: 0 });
  assert.equal(K.nextSeat(g, 0), 2); assert.equal(K.nextSeat(g, 2), 0);
  let g4 = K.createGame({ mode: '4p', starter: 2 });
  assert.equal(g4.turn, 2);
  assert.equal(K.nextSeat(g4, 0), 1); assert.equal(K.nextSeat(g4, 1), 2);
  assert.equal(K.nextSeat(g4, 2), 3); assert.equal(K.nextSeat(g4, 3), 0);
  const seq = [];
  for (let i = 0; i < 4; i++) { seq.push(g4.turn); g4 = K.movePawn(g4, g4.turn, K.legalPawnMoves(g4, g4.turn)[0].to).state; }
  assert.deepEqual(seq, [2, 3, 0, 1]);

  assert.equal(K.movePawn(g, 2, [1, 4]).reason, 'NOT_YOUR_TURN');
  assert.equal(K.placeWall(g, 2, 'H', 4, 4).reason, 'NOT_YOUR_TURN');
  assert.equal(K.movePawn(g, 1, [7, 4]).reason, 'NOT_YOUR_TURN', '2 人局不在场座位');
  assert.equal(K.placeWall(g, 1, 'H', 4, 4).reason, 'NOT_YOUR_TURN');
  let done = clone(g); done.phase = 'over'; done.winner = 0; done.overReason = 'goal';
  assert.equal(K.movePawn(done, 0, [7, 4]).reason, 'GAME_OVER');
  assert.equal(K.placeWall(done, 0, 'H', 4, 4).reason, 'GAME_OVER');
});

test('19. 胜负：各席到达目标线任意一格即胜；跳入目标线同样获胜', () => {
  const cases = [
    { mode: '2p', starter: 0, seat: 0, from: [1, 2], to: [0, 2], opp: [8, 8] },
    { mode: '2p', starter: 2, seat: 2, from: [7, 7], to: [8, 7], opp: [0, 0] },
    { mode: '4p', starter: 1, seat: 1, from: [0, 7], to: [0, 8], opp: { 0: [8, 4], 2: [4, 4], 3: [4, 8] } },
    { mode: '4p', starter: 3, seat: 3, from: [8, 1], to: [8, 0], opp: { 0: [8, 4], 1: [4, 3], 2: [0, 4] } }
  ];
  for (const cs of cases) {
    const st = K.createGame({ mode: cs.mode, starter: cs.seat });
    if (st.pawns[cs.seat]) st.pawns[cs.seat] = cs.from.slice();
    if (Array.isArray(cs.opp)) st.pawns[cs.seat === 0 ? 2 : 0] = cs.opp.slice();
    else for (const k of Object.keys(cs.opp)) st.pawns[+k] = cs.opp[k].slice();
    const res = K.movePawn(st, cs.seat, cs.to);
    assert.equal(res.ok, true, `seat ${cs.seat}: ${res.reason}`);
    assert.equal(res.events[0].type, 'PAWN_MOVED');
    assert.equal(res.events[0].goal, true);
    assert.equal(res.events[1].type, 'GAME_OVER');
    assert.deepEqual(res.events[1], { type: 'GAME_OVER', winner: cs.seat, draw: false, reason: 'goal' });
    assert.equal(res.state.phase, 'over'); assert.equal(res.state.winner, cs.seat);
    assert.equal(res.state.draw, false); assert.equal(res.state.overReason, 'goal');
  }
  // 正面跳入目标线
  let st = mk({ mode: '2p', starter: 0 }, null, { 0: [2, 4], 2: [1, 4] });
  let res = K.movePawn(st, 0, [0, 4]);
  assert.equal(res.ok, true);
  assert.equal(res.events[0].kind, 'jump'); assert.equal(res.events[0].goal, true);
  assert.equal(res.state.winner, 0);
  // 斜跳入目标线
  st = mk({ mode: '2p', starter: 0 }, null, { 0: [1, 4], 2: [0, 4] });
  res = K.movePawn(st, 0, [0, 3]);
  assert.equal(res.ok, true);
  assert.equal(res.events[0].kind, 'jumpAside'); assert.equal(res.events[0].goal, true);
  assert.equal(res.state.winner, 0); assert.equal(res.state.overReason, 'goal');
});

test('20. 最短路：空盘各席 8 步；路径首尾一致；加墙单调不减；忽略棋子', () => {
  for (const mode of ['2p', '4p']) {
    const st = K.createGame({ mode, starter: 0 });
    const ds = K.distances(st);
    assert.equal(ds.length, mode === '2p' ? 2 : 4);
    for (const d of ds) {
      assert.equal(d.dist, 8);
      assert.equal(d.path.length, 9);
      assert.deepEqual(d.path[0], K.SEATS[d.seat].start);
      assert.equal(K.isGoalCell(d.seat, d.path[8][0], d.path[8][1]), true);
      for (let i = 0; i + 1 < d.path.length; i++) {
        assert.equal(Math.abs(d.path[i][0] - d.path[i + 1][0]) + Math.abs(d.path[i][1] - d.path[i + 1][1]), 1);
      }
    }
  }
  // 逐步加墙：所有席步数单调不减，路径每一步可通行
  let st = mk({ mode: '4p', starter: 0 });
  let prev = {}; K.distances(st).forEach(d => { prev[d.seat] = d.dist; });
  const walls = [['H', 4, 0], ['H', 4, 2], ['H', 4, 4], ['H', 4, 6], ['V', 3, 8], ['V', 5, 8], ['V', 2, 2], ['V', 6, 6], ['V', 3, 0]];
  for (const w of walls) {
    st = clone(st); putWall(st, w[0], w[1], w[2]);
    for (const d of K.distances(st)) {
      assert.ok(d.dist >= prev[d.seat], '加墙不会让最短路变短');
      prev[d.seat] = d.dist;
      for (let i = 0; i + 1 < d.path.length; i++) {
        const a = d.path[i], b = d.path[i + 1];
        const dir = b[0] - a[0] === -1 ? 'U' : b[0] - a[0] === 1 ? 'D' : b[1] - a[1] === -1 ? 'L' : 'R';
        assert.equal(K.edgeOpen(st, a[0], a[1], dir), true);
      }
    }
  }
  assert.ok(K.distances(st)[0].dist > 8, '中腹横墙应使朱方绕路');
  // 忽略棋子：把其它棋子摆在最短路上不改变步数
  const base = K.createGame({ mode: '2p', starter: 0 });
  const d0 = K.distances(base).find(d => d.seat === 0).dist;
  const blockedCell = K.distances(base).find(d => d.seat === 0).path[1];
  const withPawn = setPawns(clone(base), { 2: blockedCell });
  assert.equal(K.distances(withPawn).find(d => d.seat === 0).dist, d0);
});

test('21. 三次重复局面判和；和棋规则可关', () => {
  const cycle = [[0, [7, 4]], [2, [1, 4]], [0, [8, 4]], [2, [0, 4]]];
  let g = K.createGame({ mode: '2p', starter: 0, drawRule: true });
  g = playSeq(g, cycle); // 4 手回到初始局面（第 2 次）
  assert.equal(g.phase, 'playing');
  assert.equal(g.noWallPlies, 4);
  let key = K.stateKey(g);
  assert.equal(g.rep[key], 2);
  const first3 = cycle.slice(0, 3);
  g = playSeq(g, first3);
  assert.equal(g.phase, 'playing', '第 7 手后仍应继续');
  const res = K.movePawn(g, 2, [0, 4]);
  assert.equal(res.ok, true);
  assert.equal(res.state.phase, 'over');
  assert.equal(res.state.draw, true);
  assert.equal(res.state.winner, null);
  assert.equal(res.state.overReason, 'repetition');
  assert.deepEqual(res.events[res.events.length - 1], { type: 'GAME_OVER', winner: null, draw: true, reason: 'repetition' });
  // 中途放墙后 key 改变，重复计数重新起算
  let h = K.createGame({ mode: '2p', starter: 0, drawRule: true });
  h = playSeq(h, cycle);
  const w = K.placeWall(h, 0, 'H', 4, 0);
  assert.equal(w.ok, true);
  h = w.state;
  const newKey = K.stateKey(h);
  assert.equal(h.rep[newKey], 1, '放墙后的新局面对应新计数');
  // 和棋规则关闭：同一循环不会判和
  let n = K.createGame({ mode: '2p', starter: 0, drawRule: false });
  for (let i = 0; i < 24; i++) {
    const [seat, to] = cycle[i % 4];
    const rr = K.movePawn(n, seat, to);
    assert.equal(rr.ok, true);
    n = rr.state;
  }
  assert.equal(n.phase, 'playing');
  assert.equal(n.noWallPlies, 0);
  assert.deepEqual(n.rep, {});
});

test('22. 久战无墙：第 59 手放墙清零；第 60 手走子到达目标线时胜利优先', () => {
  // 构造 60 手互不重复的蛇形走位（两枚棋子各 30 步，路径互不交叉）
  const path0 = [[8, 0], [7, 0], [7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6], [7, 7], [7, 8],
    [6, 8], [6, 7], [6, 6], [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
    [5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6], [5, 7], [5, 8],
    [4, 8], [4, 7], [4, 6]];
  const path2 = [[0, 8], [1, 8], [1, 7], [1, 6], [1, 5], [1, 4], [1, 3], [1, 2], [1, 1], [1, 0],
    [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7], [2, 8],
    [3, 8], [3, 7], [3, 6], [3, 5], [3, 4], [3, 3], [3, 2], [3, 1], [3, 0],
    [4, 0], [4, 1], [4, 2]];
  let g = mk({ mode: '2p', starter: 0 }, null, { 0: path0[0], 2: path2[0] });
  g.rep = {}; g.rep[K.stateKey(g)] = 1;
  for (let i = 1; i <= 30; i++) {
    let r = K.movePawn(g, 0, path0[i]);
    assert.equal(r.ok, true, `朱方第 ${i} 步: ${r.reason}`);
    g = r.state;
    if (i === 30) break;
    r = K.movePawn(g, 2, path2[i]);
    assert.equal(r.ok, true, `靛方第 ${i} 步: ${r.reason}`);
    g = r.state;
    if (i === 29) { assert.equal(g.noWallPlies, 58); assert.equal(g.phase, 'playing'); }
  }
  // 第 60 手（靛方第 30 步）触发久战无墙
  assert.equal(g.noWallPlies, 59); assert.equal(g.phase, 'playing');
  let res = K.movePawn(g, 2, path2[30]);
  assert.equal(res.ok, true);
  assert.equal(res.state.noWallPlies, 60);
  assert.equal(res.state.phase, 'over');
  assert.equal(res.state.draw, true);
  assert.equal(res.state.overReason, 'noWall');
  assert.deepEqual(res.events[res.events.length - 1], { type: 'GAME_OVER', winner: null, draw: true, reason: 'noWall' });

  // 第 59 手放墙重置计数
  let h = clone(g); h.turn = 0; h.noWallPlies = 58; h.phase = 'playing'; h.draw = false; h.overReason = null; h.winner = null;
  let w = K.placeWall(h, 0, 'H', 0, 0);
  assert.equal(w.ok, true);
  assert.equal(w.state.noWallPlies, 0);

  // 第 60 手走子落入目标线：胜利优先于和棋
  let v = mk({ mode: '2p', starter: 0 }, null, { 0: [1, 4], 2: [8, 0] }, 0);
  v.noWallPlies = 59; v.rep = {}; v.rep[K.stateKey(v)] = 1;
  const win = K.movePawn(v, 0, [0, 4]);
  assert.equal(win.state.phase, 'over');
  assert.equal(win.state.winner, 0);
  assert.equal(win.state.draw, false);
  assert.equal(win.state.overReason, 'goal');

  // 关闭和棋规则时不累计 noWallPlies、不判久战
  let off = mk({ mode: '2p', starter: 0, drawRule: false }, null, { 0: [1, 4], 2: [8, 0] }, 0);
  off.noWallPlies = 59;
  const offRes = K.movePawn(off, 0, [2, 4]);
  assert.equal(offRes.ok, true);
  assert.equal(offRes.state.noWallPlies, 0);
  assert.equal(offRes.state.phase, 'playing');
});

test('23. 序列化往返、可继续对弈与坏档拒绝', () => {
  let g = K.createGame({ mode: '4p', starter: 1, drawRule: true });
  g = K.placeWall(g, 1, 'H', 4, 4).state;
  g = K.movePawn(g, 2, [1, 4]).state;
  g = K.placeWall(g, 3, 'V', 2, 2).state;
  g = K.movePawn(g, 0, [7, 4]).state;
  const s = K.serialize(g);
  const back = K.deserialize(s);
  assert.ok(back, '有效存档应可恢复');
  sameState(back, g);
  const next = K.movePawn(back, 1, [4, 1]);
  assert.equal(next.ok, true, '恢复后应可继续行棋');

  const bad = (mut, label) => {
    const o = JSON.parse(s); mut(o);
    assert.equal(K.deserialize(JSON.stringify(o)), null, label);
  };
  bad(o => { o.v = 2; }, '版本号不符');
  bad(o => { o.mode = '3p'; }, '未知模式');
  bad(o => { o.drawRule = 'yes'; }, 'drawRule 非布尔');
  bad(o => { o.wallsLeft[1] += 1; }, '挡板总数不守恒');
  bad(o => { o.wallsLeft[1] = null; }, '在场席位余量缺失');
  bad(o => { o.wallsLeft[0] = -1; }, '余量为负');
  bad(o => { o.wallsH = '1' + o.wallsH; }, '墙位超过 64 位');
  bad(o => { o.wallsH = 'zzzz'; }, '墙位非十六进制');
  bad(o => { o.wallsH = '0x12'; }, '墙位含非法前缀');
  bad(o => { o.turn = 4; }, 'turn 非法');
  bad(o => { o.starter = 9; }, 'starter 越界');
  bad(o => { o.pawns[0] = o.pawns[1].slice(); }, '棋子重叠');
  bad(o => { o.pawns[1] = [9, 0]; }, '棋子越界');
  bad(o => { o.pawns[0] = null; }, '在场棋子缺失');
  bad(o => { o.pawns.push([0, 0]); }, '棋子数组长度异常');
  bad(o => { o.wallsLeft[0] += 1; o.wallsLeft[2] -= 1; }, '守恒但单席超出上限');
  bad(o => { delete o.rep[K.stateKey(g)]; }, '重复计数缺少当前局面');
  bad(o => { o.phase = 'playing'; o.winner = 0; }, '进行中却有胜者');
  bad(o => { o.phase = 'over'; o.draw = true; o.winner = 2; o.overReason = 'repetition'; }, '和棋却有胜者');
  bad(o => { o.phase = 'over'; o.draw = false; o.winner = 1; o.overReason = 'noWall'; }, '胜负原因不匹配');
  bad(o => { o.rep[K.stateKey(g)] = 3; }, '进行中重复计数达到 3 却未终局');
  // 合法终局存档应可通过（并比较状态）
  const win = K.movePawn(K.createGame({ mode: '2p', starter: 0 }), 0, [7, 4]).state;
  win.pawns[0] = [1, 4]; win.pawns[2] = [8, 0]; win.turn = 0;
  const goalRes = K.movePawn(win, 0, [0, 4]);
  const backGoal = K.deserialize(K.serialize(goalRes.state));
  assert.ok(backGoal, '合法终局存档应可恢复');
  assert.equal(backGoal.phase, 'over'); assert.equal(backGoal.winner, 0);
});

test('23b. 序列化：重叠墙 / 交叉墙 / 无路盘面均拒绝', () => {
  let g = K.createGame({ mode: '4p', starter: 0, drawRule: true });
  g.wallsLeft[0] = 4; g.wallsLeft[1] = 4;
  g.wallsH = K.setBit(K.setBit(0n, K.bitIndex(5, 5)), K.bitIndex(5, 6));
  let o = JSON.parse(K.serialize(g));
  assert.equal(K.deserialize(JSON.stringify(o)), null, '相邻横墙重叠');
  g = K.createGame({ mode: '4p', starter: 0, drawRule: true });
  g.wallsLeft[0] = 4; g.wallsLeft[1] = 4;
  g.wallsH = K.setBit(0n, K.bitIndex(5, 5));
  g.wallsV = K.setBit(0n, K.bitIndex(5, 5));
  o = JSON.parse(K.serialize(g));
  assert.equal(K.deserialize(JSON.stringify(o)), null, '同一交点交叉');
  // 无路盘面：2 人局，朱方棋子 (0,1)，下方 H(0,0) 封住，左右 V(0,0)/V(0,1) 封住，上方即盘边
  g = K.createGame({ mode: '2p', starter: 0, drawRule: true });
  g.pawns[0] = [0, 1];
  g.wallsH = K.setBit(0n, K.bitIndex(0, 0));
  g.wallsV = K.setBit(K.setBit(0n, K.bitIndex(0, 0)), K.bitIndex(0, 1));
  g.wallsLeft[0] = 7;
  o = JSON.parse(K.serialize(g));
  assert.equal(K.deserialize(JSON.stringify(o)), null, '棋子被完全封死');
  // 缺字段 / 非 JSON
  assert.equal(K.deserialize('not json'), null);
  assert.equal(K.deserialize('null'), null);
  assert.equal(K.deserialize(JSON.stringify({ v: 1 })), null);
  // 合法盘面仍可通过
  g = K.createGame({ mode: '2p', starter: 0, drawRule: true });
  g.wallsH = K.setBit(0n, K.bitIndex(4, 4));
  g.wallsLeft[0] = 9;
  g.rep[K.stateKey(g)] = 1;
  o = JSON.parse(K.serialize(g));
  assert.ok(K.deserialize(JSON.stringify(o)), '单独一块墙的盘面应有效');
});

test('24. 随机合法自对弈：2 人 / 4 人各 40 局全部正常终局且不变量成立', () => {
  const t0 = Date.now();
  for (const mode of ['2p', '4p']) {
    const M = K.MODES[mode];
    let outcomes = { goal: 0, repetition: 0, noWall: 0 };
    for (let gi = 0; gi < 40; gi++) {
      const rand = rng(1000 + gi * 37 + (mode === '4p' ? 7 : 0));
      let g = K.createGame({ mode, starter: M.seats[(rand() * M.seats.length) | 0], drawRule: true });
      let guard = 0, last = null;
      while (g.phase === 'playing' && guard++ < 900) {
        const seat = g.turn;
        const moves = K.legalPawnMoves(g, seat);
        const slots = K.legalWallSlots(g, seat);
        const wallList = [];
        for (let i = 0; i < 64; i++) { if (slots.H[i]) wallList.push(['H', (i / 8) | 0, i % 8]); if (slots.V[i]) wallList.push(['V', (i / 8) | 0, i % 8]); }
        let res;
        const wantWall = wallList.length > 0 && rand() < 0.32;
        if (wantWall) {
          const w = wallList[(rand() * wallList.length) | 0];
          res = K.placeWall(g, seat, w[0], w[1], w[2]);
        } else {
          // 偏好向前走，避免纯随机原地打转；仍保留随机性
          let pick = moves[(rand() * moves.length) | 0];
          if (rand() < 0.5) {
            const fw = K.SEATS[seat].forward;
            const prefer = moves.filter(m => (m.to[0] - g.pawns[seat][0]) * fw[0] + (m.to[1] - g.pawns[seat][1]) * fw[1] > 0);
            if (prefer.length) pick = prefer[(rand() * prefer.length) | 0];
          }
          res = K.movePawn(g, seat, pick.to);
        }
        assert.equal(res.ok, true, `${mode} 局${gi} 手${guard}: ${res.reason}`);
        g = res.state;
        last = res;
        // 不变量
        assert.ok(g.wallsLeft[seat] >= 0 || g.phase === 'over');
        for (const s of M.seats) {
          assert.ok(K.hasPathToGoal(g, s), '所有在场玩家始终有路');
          assert.ok(g.pawns[s] && g.pawns[s][0] >= 0 && g.pawns[s][0] < 9 && g.pawns[s][1] >= 0 && g.pawns[s][1] < 9);
        }
        const used = K.popcount64(g.wallsH) + K.popcount64(g.wallsV);
        let sumLeft = 0; for (const s of M.seats) sumLeft += g.wallsLeft[s];
        assert.equal(used + sumLeft, M.walls * M.seats.length);
        // 墙位无重叠、无交叉
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
          if (K.wallAt(g, 'H', r, c)) {
            if (c < 7) assert.equal(K.wallAt(g, 'H', r, c + 1), false);
            assert.equal(K.wallAt(g, 'V', r, c), false);
          }
          if (K.wallAt(g, 'V', r, c) && r < 7) assert.equal(K.wallAt(g, 'V', r + 1, c), false);
        }
        if (guard % 12 === 0) {
          const back = K.deserialize(K.serialize(g));
          assert.ok(back, '对局中盘面应可序列化恢复');
          sameState(back, g);
        }
      }
      assert.equal(g.phase, 'over', `${mode} 局${gi} 应在 900 手内终局`);
      assert.ok(['goal', 'repetition', 'noWall'].includes(g.overReason));
      outcomes[g.overReason]++;
      const ev = last.events[last.events.length - 1];
      assert.equal(ev.type, 'GAME_OVER');
      assert.equal(ev.reason, g.overReason);
      if (g.overReason === 'goal') { assert.equal(g.winner, last.events[0].seat); assert.equal(g.draw, false); }
      else { assert.equal(g.winner, null); assert.equal(g.draw, true); }
    }
    assert.equal(outcomes.goal + outcomes.repetition + outcomes.noWall, 40);
    assert.ok(outcomes.goal > 0, `${mode} 随机对弈应出现到达终点的胜局`);
  }
  assert.ok(Date.now() - t0 < 15000, '随机自对弈耗时应在合理范围内');
});

test('25. previewWall 纯函数：不改状态；deltas 与真实放墙一致；封路也给出步数变化', () => {
  // 封路候选：假设放墙后的步数变化仍返回，且 state 不变
  const bs0 = mk({ mode: '2p', starter: 0 }, [['H', 3, 0], ['V', 4, 1]], { 0: [4, 0], 2: [5, 0] }, 0);
  const bsSnap = K.serialize(bs0);
  const bp = K.previewWall(bs0, 0, 'H', 5, 0);
  assert.equal(bp.ok, false); assert.equal(bp.reason, 'BLOCKS_PATH');
  assert.deepEqual(bp.blockedSeats, [0, 2]);
  assert.equal(K.serialize(bs0), bsSnap, '封路预演不得修改 state');
  assert.ok(Array.isArray(bp.deltas) && bp.deltas.length === 2);
  for (const d of bp.deltas) assert.equal(d.after, Infinity, '被封死的席位步数为无穷');
  const overlapP = K.previewWall(bs0, 0, 'H', 3, 1);
  assert.equal(overlapP.reason, 'OVERLAP'); assert.equal(overlapP.deltas, null);

  let g = K.createGame({ mode: '2p', starter: 0, drawRule: true });
  g = K.movePawn(g, 0, [7, 4]).state;
  g = K.placeWall(g, 2, 'H', 4, 3).state;
  g = K.movePawn(g, 0, [6, 4]).state;
  g = K.placeWall(g, 2, 'V', 3, 5).state;
  let checked = 0, blockedChecked = 0, invalidChecked = 0;
  for (let t = 0; t < 3; t++) {
    const seat = g.turn;
    const before = K.distances(g);
    const bmap = {}; before.forEach(d => { bmap[d.seat] = d.dist; });
    const slots = K.legalWallSlots(g, seat);
    assert.equal(slots.count, Array.from(slots.H).filter(Boolean).length + Array.from(slots.V).filter(Boolean).length);
    for (const o of ['H', 'V']) {
      for (let k = 0; k < 64; k++) {
        const r = (k / 8) | 0, c = k % 8;
        const expectOk = (o === 'H' ? slots.H[k] : slots.V[k]) === 1;
        const beforeStr = K.serialize(g);
        const p = K.previewWall(g, seat, o, r, c);
        assert.equal(K.serialize(g), beforeStr, 'previewWall 不得修改 state');
        if (expectOk) {
          assert.equal(p.ok, true, `${o}(${r},${c}) 槽位列表与 preview 应一致`);
          checked++;
          assert.equal(p.left, g.wallsLeft[seat]);
          assert.ok(p.deltas && p.deltas.length === before.length);
          const real = K.placeWall(g, seat, o, r, c);
          assert.equal(real.ok, true);
          const after = K.distances(real.state);
          for (const d of p.deltas) {
            const a = after.find(x => x.seat === d.seat).dist;
            assert.equal(d.before, bmap[d.seat]);
            assert.equal(d.after, a);
            assert.equal(d.delta, a - d.before);
          }
          const ev = real.events.find(e => e.type === 'WALL_PLACED');
          assert.ok(ev);
          assert.deepEqual(ev.slow.map(x => ({ seat: x.seat, before: x.before, after: x.after, delta: x.delta })),
            p.deltas.filter(x => x.delta > 0).map(x => ({ seat: x.seat, before: x.before, after: x.after, delta: x.delta })));
        } else {
          assert.equal(p.ok, false, `${o}(${r},${c}) 不在合法列表却预演合法`);
          assert.equal(p.left, g.wallsLeft[seat]);
          if (p.reason === 'BLOCKS_PATH') {
            blockedChecked++;
            assert.ok(Array.isArray(p.blockedSeats) && p.blockedSeats.length > 0);
            assert.ok(Array.isArray(p.deltas) && p.deltas.length === before.length);
            for (const d of p.deltas) {
              if (p.blockedSeats.includes(d.seat)) assert.equal(d.after, Infinity);
            }
          } else {
            invalidChecked++;
            assert.ok(['OVERLAP', 'CROSS'].includes(p.reason), '其余非法原因应为重叠或交叉');
            assert.equal(p.deltas, null);
          }
        }
      }
    }
    if (g.phase !== 'playing') break;
    const ms = K.legalPawnMoves(g, seat);
    g = K.movePawn(g, seat, ms[0].to).state;
    if (g.phase === 'over') break;
  }
  assert.ok(checked >= 60, '应核对大量合法预览');
  assert.ok(invalidChecked >= 20, '应核对重叠 / 交叉非法预览');
  assert.ok(blockedChecked >= 0);
});
