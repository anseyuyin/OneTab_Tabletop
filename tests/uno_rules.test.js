'use strict';

/**
 * 《UNO · 星灯牌桌》规则内核单测（30 组）
 * 运行：node --test tests/uno_rules.test.js
 *
 * 从单文件游戏 games/uno.html 中提取 UNO_CARDS + UNO_RULES 两个脚本块（纯函数，无 DOM / Three.js）。
 * 规则口径以 docs/uno/conceptual design.md §2.8（R1–R22）为准。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const GAME_HTML = fs.readFileSync(path.join(ROOT, 'games', 'uno.html'), 'utf8');
const BLOCKS = (() => {
  const out = []; const re = /<script[^>]*>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(GAME_HTML))) if (m[1].trim()) out.push(m[1]);
  return out;
})();
const MOD = (() => {
  const code = BLOCKS.filter(b => b.includes('var UNO_CARDS = (function') || b.includes('var UNO_RULES = (function')).join('\n');
  assert.ok(code.includes('var UNO_RULES = (function'), '规则内核脚本块应存在');
  return new Function(code + '\nreturn { UNO_CARDS: UNO_CARDS, UNO_RULES: UNO_RULES };')();
})();
const C = MOD.UNO_CARDS, R = MOD.UNO_RULES;

/* ---------------- 测试辅助 ---------------- */

// 常用牌 id（红 0–24、黄 25–49、绿 50–74、蓝 75–99、万能 100–103、+4 104–107）
const R0 = 0, R1 = 1, R2 = 2, R3 = 3, R4 = 4, R5 = 5, R6 = 6, R7 = 7, R8 = 8, R9 = 9;
const R_SKIP = 19, R_SKIP2 = 20, R_REV = 21, R_REV2 = 22, R_D2 = 23, R_D2_2 = 24;
const Y0 = 25, Y1 = 26, Y2 = 27, Y3 = 28, Y4 = 29, Y5 = 30, Y6 = 31, Y7 = 32, Y8 = 33, Y9 = 34;
const Y_SKIP = 44, Y_REV = 46, Y_D2 = 48;
const G0 = 50, G1 = 51, G2 = 52, G3 = 53, G4 = 54, G5 = 55, G6 = 56, G8 = 58, G9 = 59, G_SKIP = 69, G_REV = 71, G_D2 = 73;
const B0 = 75, B1 = 76, B2 = 77, B3 = 78, B4 = 79, B5 = 80, B6 = 81, B7 = 82, B8 = 83, B9 = 84, B_SKIP = 94, B_REV = 96, B_D2 = 98;
const W = 100, W2 = 101, W3 = 102, W4 = 103, W4A = 104, W4B = 105, W4C = 106, W4D = 107;

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function ts(res) { return res.events.map(e => e.t); }
function evs(res, t) { return res.events.filter(e => e.t === t); }
function has(res, t) { return res.events.some(e => e.t === t); }
function zeros(n) { return Array.from({ length: n }, () => 0); }
function range(a, b) { const out = []; for (let i = a; i < b; i++) out.push(i); return out; }
function excl(...ex) { const s = new Set([].concat(...ex)); const out = []; for (let i = 0; i < 108; i++) if (!s.has(i)) out.push(i); return out; }

function roster(N, kinds) {
  const out = [];
  for (let i = 0; i < N; i++) {
    const kind = kinds && kinds[i] === 'ai' ? 'ai' : 'human';
    out.push({ pid: 'p' + i, name: 'P' + i, avatar: 'cat', kind, aiLevel: kind === 'ai' ? 'standard' : null });
  }
  return out;
}
function base(N, opts) {
  opts = opts || {};
  const res = R.createMatch({
    matchId: 'm_test', roster: roster(N), targetScore: opts.targetScore || 500,
    rng: seeded(opts.seed || 1), dealerSeat: opts.dealerSeat === undefined ? 0 : opts.dealerSeat
  });
  assert.equal(res.ok, true, 'createMatch should succeed');
  return res.state;
}

// 重新分配 108 张牌：hands / discard 指定；next 为接下来摸牌顺序（next[0] 最先摸到）；其余未用牌进摸牌堆底部
function rig(st, spec) {
  const N = st.players.length;
  assert.equal(spec.hands.length, N, 'hands length');
  const used = new Set();
  const take = (id) => { assert.ok(Number.isInteger(id) && id >= 0 && id < 108, 'bad id ' + id); assert.ok(!used.has(id), 'dup id ' + id); used.add(id); };
  const hands = spec.hands.map(h => { h.forEach(take); return h.slice(); });
  const discard = (spec.discard || []).slice(); discard.forEach(take);
  const next = (spec.next || []).slice(); next.forEach(take);
  const draw = [];
  for (let i = 0; i < 108; i++) if (!used.has(i)) draw.push(i);
  for (let i = next.length - 1; i >= 0; i--) draw.push(next[i]);
  st.hands = hands; st.discard = discard; st.draw = draw;
  const topDef = C.def(discard[discard.length - 1]);
  st.color = spec.color !== undefined ? spec.color : (topDef.color === 'W' ? 'R' : topDef.color);
  st.turnSeat = spec.turnSeat !== undefined ? spec.turnSeat : 0;
  if (spec.dir !== undefined) st.dir = spec.dir;
  if (spec.dealerSeat !== undefined) st.dealerSeat = spec.dealerSeat;
  if (spec.roundNo !== undefined) st.roundNo = spec.roundNo;
  if (spec.targetScore !== undefined) st.targetScore = spec.targetScore;
  st.phase = spec.phase || 'TURN';
  st.turn = Object.assign({ hasDrawn: false, drawnCardId: null, preUno: false, mustPickInitialColor: false }, spec.turn || {});
  st.uno = spec.uno || null; st.queued = spec.queued || null; st.wd4 = spec.wd4 || null; st.round = spec.round || null;
  st.matchWinnerSeat = spec.matchWinnerSeat !== undefined ? spec.matchWinnerSeat : null;
  if (spec.scores) spec.scores.forEach((s, i) => { st.players[i].score = s; });
  return st;
}
function rigged(N, spec, opts) { return rig(base(N, opts), spec); }
function cmd(st, seat, type, extra) { return Object.assign({ seat, type }, extra || {}); }
function play(st, seat, cardId, color) {
  const c = cmd(st, seat, 'PLAY', { cardId });
  if (color !== undefined) c.color = color;
  return R.dispatch(st, c, seeded(7));
}
function must(res, ok) { if (ok) assert.equal(res.ok, true, 'expected ok, got ' + res.error); else assert.equal(res.ok, false, 'expected failure'); return res; }
function unchanged(st, res) { assert.equal(res.ok, false); assert.deepEqual(res.state, st); }
function valid(st) { const v = R.validateState(st); assert.equal(v.ok, true, 'validateState: ' + v.errors.join('; ')); return v; }

// 起始牌状态（由 applyInitialCard 落地，可控首牌、庄家与初始手牌）
function initState(N, cardId, dealerSeat, hands, opts) {
  const st = base(N, opts);
  rig(st, { hands: hands || Array.from({ length: N }, () => []), discard: [cardId], dealerSeat, turnSeat: dealerSeat });
  // 清空 turn 标记（rig 可能因 top 是万能牌设了 color）
  st.color = null; st.dir = 1; st.turnSeat = dealerSeat; st.turn = { hasDrawn: false, drawnCardId: null, preUno: false, mustPickInitialColor: false };
  const ev = [];
  R._dbg.applyInitialCard(st, cardId, seeded(3), ev);
  return { st, ev };
}

// 自动一步（随机合法策略：覆盖全部指令、质询、超时与下一小局）
function tryPlay(st, seat, id, rng) {
  const card = C.def(id), c = { type: 'PLAY', seat, cardId: id };
  if (card.kind === 'wild' || card.kind === 'wild4') c.color = C.COLORS[Math.floor(rng() * 4)];
  return R.dispatch(st, c, rng);
}
function autoStep(st, rng) {
  const N = st.players.length;
  if (st.phase === 'MATCH_OVER') return null;
  if (st.phase === 'ROUND_OVER') return R.dispatch(st, { type: 'NEXT_ROUND' }, rng);
  if (st.phase === 'UNO_WINDOW') {
    const actor = st.uno.actorSeat, x = rng();
    if (!st.uno.catchOpen) {
      if (x < 0.35) return R.dispatch(st, { type: 'UNO_CALL', seat: actor }, rng);
      return R.timeout(st, { kind: 'UNO_TIMEOUT' }, rng);   /* 补喊窗口结束 → 进入抓漏阶段 */
    }
    if (x < 0.7) {
      const others = []; for (let s = 0; s < N; s++) if (s !== actor) others.push(s);
      return R.dispatch(st, { type: 'CATCH_UNO', seat: others[Math.floor(rng() * others.length)] }, rng);
    }
    return R.timeout(st, { kind: 'UNO_TIMEOUT' }, rng);
  }
  if (st.phase === 'WD4_PROMPT') {
    const t = st.wd4.targetSeat;
    return R.dispatch(st, { type: rng() < 0.5 ? 'WD4_ACCEPT' : 'WD4_CHALLENGE', seat: t }, rng);
  }
  const seat = st.turnSeat;
  if (st.turn.mustPickInitialColor) return R.dispatch(st, { type: 'CHOOSE_INITIAL_COLOR', seat, color: C.COLORS[Math.floor(rng() * 4)] }, rng);
  if (st.turn.hasDrawn) {
    const id = st.turn.drawnCardId;
    if (R.playable(st, seat, id).ok && rng() < 0.9) return tryPlay(st, seat, id, rng);
    return R.dispatch(st, { type: 'END_TURN', seat }, rng);
  }
  const playable = st.hands[seat].filter(id => R.playable(st, seat, id).ok);
  if (playable.length === 0) return R.dispatch(st, { type: 'DRAW', seat }, rng);
  if (st.hands[seat].length === 2 && rng() < 0.5) {
    const r0 = R.dispatch(st, { type: 'UNO_PRECALL', seat }, rng);
    if (!r0.ok) return r0;
    return r0;
  }
  if (rng() < 0.15) return R.dispatch(st, { type: 'DRAW', seat }, rng);
  return tryPlay(st, seat, playable[Math.floor(rng() * playable.length)], rng);
}

/* ============================================================
 * 1–8：牌库、定庄、发牌与起始牌
 * ============================================================ */

test('1. 牌库常量：108 张 / 每色 25 / 万能 4 / +4 4 / 分值表', () => {
  assert.equal(C.CARDS.length, 108);
  assert.equal(new Set(C.CARDS.map(c => c.id)).size, 108);
  assert.deepEqual(C.COLORS, ['R', 'Y', 'G', 'B']);
  assert.equal(new Set(C.COLORS.map(c => C.COLOR_INFO[c].glyph)).size, 4, '四色形状互不相同');

  C.COLORS.forEach((col, ci) => {
    const cards = C.CARDS.filter(c => c.color === col);
    assert.equal(cards.length, 25, col + ' 每色 25 张');
    const base = ci * 25;
    // 槽位分配：0 → 0；1–9 → 1–9；10–18 → 1–9；19–20 跳过；21–22 反转；23–24 +2
    assert.deepEqual(C.def(base), { id: base, color: col, kind: 'number', value: 0 });
    for (let v = 1; v <= 9; v++) {
      assert.equal(C.def(base + v).kind, 'number'); assert.equal(C.def(base + v).value, v);
      assert.equal(C.def(base + 9 + v).value, v); assert.equal(C.def(base + 9 + v).color, col);
    }
    assert.deepEqual([C.def(base + 19).kind, C.def(base + 20).kind], ['skip', 'skip']);
    assert.deepEqual([C.def(base + 21).kind, C.def(base + 22).kind], ['reverse', 'reverse']);
    assert.deepEqual([C.def(base + 23).kind, C.def(base + 24).kind], ['draw2', 'draw2']);
    assert.equal(cards.filter(c => c.kind === 'number' && c.value === 0).length, 1, col + ' 只有 1 张 0');
    assert.equal(cards.filter(c => c.kind === 'number' && c.value > 0).length, 18);
  });
  for (let i = 100; i < 104; i++) { assert.equal(C.def(i).kind, 'wild'); assert.equal(C.def(i).color, 'W'); assert.equal(C.def(i).value, null); }
  for (let i = 104; i < 108; i++) { assert.equal(C.def(i).kind, 'wild4'); assert.equal(C.def(i).color, 'W'); }
  assert.equal(C.def(-1), null); assert.equal(C.def(108), null); assert.equal(C.def('7'), null);

  // 分值：数字=面值（0 为 0 分），功能=20，万能 / +4 = 50
  assert.equal(C.pointOf(R0), 0);
  assert.equal(C.pointOf(R7), 7);
  assert.equal(C.pointOf(B9), 9);
  assert.equal(C.pointOf(R_SKIP), 20); assert.equal(C.pointOf(R_REV), 20); assert.equal(C.pointOf(R_D2), 20);
  assert.equal(C.pointOf(G_REV), 20); assert.equal(C.pointOf(B_D2), 20);
  assert.equal(C.pointOf(W), 50); assert.equal(C.pointOf(W4D), 50);
  assert.equal(C.pointOf(C.def(7)), 7);
  assert.equal(C.label(R7), '红 7'); assert.equal(C.label(W4A), '万能 +4');
});

test('2. 定庄：同种子确定、座位合法、并列只在并列者间重抽（2–10 人）', () => {
  for (let N = 2; N <= 10; N++) {
    const seenSeat = new Set();
    for (let seed = 1; seed <= 30; seed++) {
      const a = R.createMatch({ matchId: 'm', roster: roster(N), rng: seeded(seed), targetScore: 500 });
      const b = R.createMatch({ matchId: 'm', roster: roster(N), rng: seeded(seed), targetScore: 500 });
      assert.equal(a.ok, true);
      assert.equal(a.state.dealerSeat, b.state.dealerSeat, '同种子定庄结果确定');
      assert.ok(a.state.dealerSeat >= 0 && a.state.dealerSeat < N);
      seenSeat.add(a.state.dealerSeat);
    }
    // 30 个种子下不应永远同一人坐庄
    if (N >= 3) assert.ok(seenSeat.size >= 2, 'N=' + N + ' 庄家应有变化');
  }
  // 显式指定庄家
  for (const d of [0, 1, 2, 3]) {
    const st = base(4, { dealerSeat: d });
    assert.equal(st.dealerSeat, d);
  }
  // chooseDealer 直接调用：只返回并列最高者之一
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seeded(seed * 13);
    const d = R._dbg.chooseDealer(6, rng);
    assert.ok(Number.isInteger(d) && d >= 0 && d < 6);
  }
});

test('3. 发牌：每人 7 张、从庄家左手边起、108 守恒、阶段 TURN', () => {
  for (let N = 2; N <= 10; N++) {
    const dealer = N % 2 === 0 ? 1 : 0;
    const res = R.createMatch({ matchId: 'm', roster: roster(N), rng: seeded(100 + N), targetScore: 500, dealerSeat: dealer });
    assert.equal(res.ok, true);
    const st = res.state;
    assert.equal(st.players.length, N);
    assert.equal(st.phase, 'TURN');
    assert.equal(st.dealerSeat, dealer);
    assert.equal(st.hands.length, N);
    for (let s = 0; s < N; s++) {
      assert.ok(st.hands[s].length >= 7 && st.hands[s].length <= 9, 'N=' + N + ' seat ' + s + ' 手牌 ≥7（起始 +2 最多 +2）');
    }
    assert.ok(st.discard.length >= 1);
    assert.equal(st.hands.reduce((a, h) => a + h.length, 0) + st.draw.length + st.discard.length, 108);
    valid(st);
    assert.equal(res.events[0].t, 'MATCH_STARTED');
    assert.equal(res.events[0].dealerSeat, dealer);
    assert.equal(res.events[0].seatCount, N);
    const dealt = evs(res, 'DEALT')[0];
    assert.equal(dealt.handSize, 7);
    assert.equal(dealt.firstSeat, (dealer + 1) % N);
    const init = evs(res, 'INITIAL_CARD')[0];
    assert.equal(init.cardId, st.discard[0]);
    assert.notEqual(C.def(init.cardId).kind, 'wild4', '起始牌不可能是 +4');
  }
});

test('4. 起始牌数字 / 跳过', () => {
  // 数字牌：dealer+1 先手，dir=+1，颜色=起始牌颜色
  {
    const { st, ev } = initState(4, R7, 1);
    assert.equal(st.color, 'R'); assert.equal(st.dir, 1); assert.equal(st.turnSeat, 2);
    assert.deepEqual(ev.map(e => e.t), ['INITIAL_CARD', 'INITIAL_EFFECT', 'TURN_STARTED']);
    assert.equal(ev[1].kind, 'none');
    assert.deepEqual(ev[2], { t: 'TURN_STARTED', seat: 2, dir: 1, color: 'R', extraTurn: false });
  }
  // 跳过：dealer+1 被跳，dealer+2 先手；N=2 时即庄家先手
  for (const [N, dealer, expect] of [[4, 0, 2], [3, 1, 0], [2, 0, 0], [2, 1, 1]]) {
    const { st, ev } = initState(N, R_SKIP, dealer);
    assert.equal(st.turnSeat, expect, 'N=' + N + ' dealer=' + dealer);
    assert.equal(st.color, 'R'); assert.equal(st.dir, 1);
    assert.deepEqual(ev.find(e => e.t === 'INITIAL_EFFECT'), { t: 'INITIAL_EFFECT', kind: 'skip', skippedSeat: (dealer + 1) % N });
    assert.equal(ev[ev.length - 1].t, 'TURN_STARTED');
    assert.equal(ev[ev.length - 1].seat, expect);
    assert.equal(has({ events: ev }, 'EXTRA_TURN'), false, '起始牌不发 EXTRA_TURN');
  }
});

test('5. 起始牌反转：3+ 方向翻转且庄家先手；2 人局庄家先手后轮到对手（R3）', () => {
  // N=4：dir=-1，庄家先手；庄家打出数字牌后轮到 dealer-1
  {
    const hands = [[R2, R1, R3, R4], [Y1, Y2, Y3, Y4], [G1, G2, G3, G4], [B1, B2, B3, B4]];
    const { st, ev } = initState(4, R_REV, 0, hands);
    assert.equal(st.dir, -1); assert.equal(st.turnSeat, 0); assert.equal(st.color, 'R');
    assert.equal(ev.some(e => e.t === 'DIRECTION_CHANGED' && e.dir === -1), true);
    assert.equal(ev.find(e => e.t === 'INITIAL_EFFECT').kind, 'reverse');
    const st2 = st;
    const res = must(play(st2, 0, R2), true);
    assert.equal(res.state.turnSeat, 3, '反转后庄家回合结束轮到原上家（dealer-1）');
    assert.equal(res.state.dir, -1);
  }
  // N=2：起始反转 → 庄家先手，庄家回合结束后轮到对手，不触发"再来一回合"
  {
    const hands = [[Y1, Y2, Y3, Y4], [R2, R1, R3, R4]];
    const { st } = initState(2, R_REV, 1, hands);
    assert.equal(st.dir, -1); assert.equal(st.turnSeat, 1);
    const res = must(play(st, 1, R2), true);
    assert.equal(res.state.turnSeat, 0, '庄家（seat 1）回合结束后轮到对手 seat 0');
    assert.equal(has(res, 'EXTRA_TURN'), false);
    assert.equal(evs(res, 'TURN_STARTED')[0].extraTurn, false);
  }
});

test('6. 起始牌 +2：dealer+1 摸 2 被跳，dealer+2 先手；N=2 即庄家先手（R4）', () => {
  for (const [N, dealer, first] of [[3, 0, 1], [4, 2, 3], [2, 0, 1], [2, 1, 0]]) {
    const { st, ev } = initState(N, R_D2, dealer);
    const target = (dealer + 1) % N;
    assert.equal(st.hands[target].length, 2, 'N=' + N + ' 目标摸 2 张入账');
    assert.equal(st.turnSeat, (dealer + 2) % N);
    assert.equal(st.phase, 'TURN', '起始 +2 不触发 UNO 窗口');
    assert.equal(st.uno, null);
    assert.equal(ev.find(e => e.t === 'INITIAL_EFFECT').kind, 'draw2');
    assert.equal(ev.find(e => e.t === 'INITIAL_EFFECT').targetSeat, target);
    const drawn = ev.find(e => e.t === 'CARD_DRAWN');
    assert.equal(drawn.seat, target); assert.equal(drawn.count, 2); assert.equal(drawn.reason, 'draw2');
    assert.equal(ev[ev.length - 1].t, 'TURN_STARTED');
    assert.equal(ev[ev.length - 1].seat, (dealer + 2) % N);
  }
  // N=2 且起始 +2：庄家先手
  const { st } = initState(2, R_D2, 0);
  assert.equal(st.turnSeat, 0);
  assert.equal(st.hands[1].length, 2);
});

test('7. 起始牌万能牌：先选色再行动，选色前 PLAY/DRAW 拒绝（R5）', () => {
  const hands = [[R2, R1, R3, R4], [R2, G1, Y1, B1], [G2, G3, G4, G5]];
  // 注意 R2 重复，改用手牌：p1 有 R_D2? 保持唯一
  const h = [[R1, R3, R4, R9], [R2, G1, Y1, B1], [G2, G3, G4, G5]];
  const { st, ev } = initState(3, W, 0, h);
  assert.equal(st.color, null);
  assert.equal(st.turn.mustPickInitialColor, true);
  assert.equal(st.turnSeat, 1);
  assert.deepEqual(ev.find(e => e.t === 'INITIAL_CARD'), { t: 'INITIAL_CARD', cardId: W, color: null, needsColor: true });
  assert.deepEqual(ev.find(e => e.t === 'INITIAL_EFFECT'), { t: 'INITIAL_EFFECT', kind: 'wild', firstSeat: 1 });

  assert.equal(must(R.dispatch(st, cmd(st, 1, 'PLAY', { cardId: R2, color: 'R' }), seeded(1)), false).error, 'MUST_CHOOSE_COLOR');
  assert.equal(must(R.dispatch(st, cmd(st, 1, 'DRAW'), seeded(1)), false).error, 'MUST_CHOOSE_COLOR');
  assert.equal(must(R.dispatch(st, cmd(st, 0, 'CHOOSE_INITIAL_COLOR', { color: 'R' }), seeded(1)), false).error, 'NOT_YOUR_TURN');
  assert.equal(must(R.dispatch(st, cmd(st, 1, 'CHOOSE_INITIAL_COLOR', { color: 'Z' }), seeded(1)), false).error, 'INVALID_COLOR');
  const ok = must(R.dispatch(st, cmd(st, 1, 'CHOOSE_INITIAL_COLOR', { color: 'R' }), seeded(1)), true);
  assert.equal(ok.state.color, 'R');
  assert.equal(ok.state.turn.mustPickInitialColor, false);
  assert.equal(ok.state.turnSeat, 1);
  assert.deepEqual(evs(ok, 'INITIAL_COLOR_CHOSEN')[0], { t: 'INITIAL_COLOR_CHOSEN', seat: 1, color: 'R' });
  assert.equal(must(R.dispatch(ok.state, cmd(ok.state, 1, 'CHOOSE_INITIAL_COLOR', { color: 'G' }), seeded(1)), false).error, 'COLOR_NOT_ALLOWED');
  // 选色后同一玩家仍可出牌（顶牌为万能，只能同当前色或万能）
  assert.equal(R.playable(ok.state, 1, G1).ok, false);
  assert.equal(R.playable(ok.state, 1, R2).ok, true);
  const pl = must(play(ok.state, 1, R2), true);
  assert.equal(pl.state.color, 'R');
  assert.equal(pl.state.turnSeat, 2);
  // 选色后摸牌路径
  const dr = must(R.dispatch(ok.state, cmd(ok.state, 1, 'DRAW'), seeded(2)), true);
  assert.equal(dr.state.hands[1].length, 5);
});

test('8. 起始牌 +4 回炉：放回重洗重翻直到非 +4（R6）', () => {
  // 构造有序牌堆（末尾为顶）：设 L = 108 − 7N，发牌后剩余 L 张；
  // 顶部 = arr[L−1]；shuffle 用常数 rng=0（Fisher-Yates 退化为左旋 1 位），
  // 每次回炉后新顶 = arr[0]、arr[1]…
  function buildOrdered(N, flips) {   // flips = [第一张翻出的顶牌, 回炉后第二张, 第三张…]
    const L = 108 - 7 * N;
    const rest = excl(flips);
    const arr = new Array(108);
    const reserved = new Set();
    arr[L - 1] = flips[0]; reserved.add(L - 1);
    for (let k = 1; k < flips.length; k++) { arr[k - 1] = flips[k]; reserved.add(k - 1); }
    let ri = 0;
    for (let i = 0; i < 108; i++) if (!reserved.has(i)) arr[i] = rest[ri++];
    assert.equal(ri, rest.length, '牌堆 108 张无重复');
    return arr;
  }
  // 情况 A：+4(104) → +4(105) → 红 3（N=4）
  {
    const st = base(4);
    const arr = buildOrdered(4, [W4A, W4B, R3]);
    const ev = [];
    R._dbg.dealFromOrderedDeck(st, arr, () => 0, ev);
    const rerolls = evs({ events: ev }, 'INITIAL_REROLL');
    assert.deepEqual(rerolls.map(e => e.cardId), [W4A, W4B]);
    const init = evs({ events: ev }, 'INITIAL_CARD');
    assert.equal(init.length, 1);
    assert.equal(init[0].cardId, R3);
    assert.equal(init[0].color, 'R');
    assert.equal(st.discard.length, 1); assert.equal(st.discard[0], R3);
    assert.equal(st.color, 'R'); assert.equal(st.dir, 1); assert.equal(st.turnSeat, 1);
    for (const s of [0, 1, 2, 3]) assert.equal(st.hands[s].length, 7);
    assert.equal(st.draw.length, 108 - 28 - 1);
    assert.equal(ev[0].t, 'DEALT');
    assert.equal(ev[ev.length - 1].t, 'TURN_STARTED');
    valid(st);
  }
  // 情况 B：+4(107) → 万能牌(102) → 进入起始选色（N=3）
  {
    const st = base(3);
    const arr = buildOrdered(3, [W4D, 102]);
    const ev = [];
    R._dbg.dealFromOrderedDeck(st, arr, () => 0, ev);
    assert.deepEqual(evs({ events: ev }, 'INITIAL_REROLL').map(e => e.cardId), [W4D]);
    const init = evs({ events: ev }, 'INITIAL_CARD')[0];
    assert.equal(init.cardId, 102); assert.equal(init.needsColor, true); assert.equal(init.color, null);
    assert.equal(st.turn.mustPickInitialColor, true);
    assert.equal(st.color, null);
    assert.equal(st.turnSeat, 1);
    assert.equal(st.phase, 'TURN');
    valid(st);
  }
});

/* ============================================================
 * 9–16：可出判定、错误、牌效与摸牌
 * ============================================================ */

test('9. 可出判定矩阵：同色 / 同数字 / 同符号功能 / 万能', () => {
  // 顶牌红 7（色红）
  {
    const st = rigged(3, {
      hands: [[R2, Y7, Y1, R_SKIP, G_REV, B_SKIP, W, W4A], [Y2, Y5, G1, B1, R1, G2, B2], [Y3, Y4, G3, B3, R3, G4, B4]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.equal(R.playable(st, 0, R2).ok, true, '同色');
    assert.equal(R.playable(st, 0, R9).ok, false);
    assert.equal(R.playable(st, 0, Y7).ok, true, '异色同数字 7');
    assert.deepEqual(R.playable(st, 0, Y1), { ok: false, reason: 'NO_MATCH' });
    assert.equal(R.playable(st, 0, R_SKIP).ok, true, '同色功能牌');
    assert.equal(R.playable(st, 0, G_REV).ok, false, '异色异功能不可');
    assert.equal(R.playable(st, 0, G_REV).reason, 'NO_MATCH');
    assert.equal(R.playable(st, 0, W).ok, true, '万能任意时候可出');
    assert.equal(R.playable(st, 0, W4A).ok, true, '+4 恒可出');
    assert.deepEqual(R.playable(st, 0, 99), { ok: false, reason: 'CARD_NOT_IN_HAND' });
  }
  // 顶牌蓝反转（色蓝）：绿反转 / 红反转 / 黄反转 可按同符号打出；黄 +2 / 绿 +2 不行
  {
    const st = rigged(3, {
      hands: [[G_REV, R_REV, Y_REV, G_SKIP, Y_D2, G2, B1, R1], [G0, G3, B0, R4, Y4, B4, Y5], [B7, B8, G5, G6, Y6, R6, Y9]],
      discard: [B_REV], color: 'B', turnSeat: 0
    });
    assert.equal(R.playable(st, 0, G_REV).ok, true, '绿反转可打蓝反转（同符号）');
    assert.equal(R.playable(st, 0, R_REV).ok, true);
    assert.equal(R.playable(st, 0, Y_REV).ok, true);
    assert.deepEqual(R.playable(st, 0, G_SKIP), { ok: false, reason: 'NO_MATCH' });
    assert.deepEqual(R.playable(st, 0, Y_D2), { ok: false, reason: 'NO_MATCH' });
    // 打出绿反转后生效颜色变为绿色
    const res = must(play(st, 0, G_REV), true);
    assert.equal(res.state.color, 'G');
    assert.equal(res.state.discard[res.state.discard.length - 1], G_REV);
  }
  // 黄 +2 打红 +2（同符号，任意颜色），生效颜色变为黄色
  {
    const st = rigged(3, {
      hands: [[Y_D2, G1, G2, G3, G4, G5, G6], [Y1, Y2, Y3, Y4, Y5, Y6, Y7], [B1, B2, B3, B4, B5, B6, B7]],
      discard: [R_D2], color: 'R', turnSeat: 0
    });
    assert.equal(R.playable(st, 0, Y_D2).ok, true);
    const res = must(play(st, 0, Y_D2), true);
    assert.equal(res.state.color, 'Y');
    assert.equal(res.state.hands[1].length, 9, '目标摸 2');
  }
  // 顶牌为万能 / +4：只能同当前颜色或万能 / +4
  {
    const st = rigged(3, {
      hands: [[B2, G1, W, W4A, R2, G2, R3], [Y1, Y2, G3, B3, R1, G4, B4], [Y3, Y4, G5, B5, R4, G6, B6]],
      discard: [W4C], color: 'B', turnSeat: 0
    });
    assert.equal(R.playable(st, 0, B2).ok, true, '与当前颜色一致');
    assert.deepEqual(R.playable(st, 0, G1), { ok: false, reason: 'COLOR_MISMATCH' });
    assert.equal(R.playable(st, 0, W).ok, true);
    assert.equal(R.playable(st, 0, W4A).ok, true);
    const st2 = rigged(3, {
      hands: [[B2, G1, W, W4A, R2, G2, R3], [Y1, Y2, G3, B3, R1, G4, B4], [Y3, Y4, G5, B5, R4, G6, B6]],
      discard: [W4D], color: 'B', turnSeat: 0
    });
    assert.equal(R.playable(st2, 0, B2).ok, true);
    assert.deepEqual(R.playable(st2, 0, G1), { ok: false, reason: 'COLOR_MISMATCH' });
    // 顶牌为万能时没有可比的数字/符号：异色数字牌一律 COLOR_MISMATCH
    const st3 = rigged(3, {
      hands: [[R2, G2, W, W4A, R3, G3, R4], [Y1, Y2, G5, B3, R1, G4, B4], [Y3, Y4, G6, B5, R5, G0, B6]],
      discard: [W4B], color: 'R', turnSeat: 0
    });
    assert.equal(R.playable(st3, 0, R2).ok, true);
    assert.deepEqual(R.playable(st3, 0, G2), { ok: false, reason: 'COLOR_MISMATCH' });
  }
});

test('10. 万能 / +4 风险标记与 wasLegal：只看打出前是否持有当前颜色牌', () => {
  // +4 带风险：手里有当前颜色（R）
  {
    const st = rigged(3, {
      hands: [[Y7, G_REV, W, W4A, R_SKIP, Y1, Y2], [R1, R2, R3, G1, G2, G3, B1], [B2, B3, B4, B5, B6, B7, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.deepEqual(R.playable(st, 0, W4A), { ok: true, risk: 'BLUFF_RISK' });
    assert.equal(R.playable(st, 0, W).ok, true);
    assert.equal(R.playable(st, 0, W).risk, undefined, '普通万能没有诈出风险');
    const res = must(play(st, 0, W4A, 'G'), true);
    assert.equal(res.state.phase, 'WD4_PROMPT');
    assert.equal(res.state.wd4.wasLegal, false);
    assert.equal(res.state.wd4.prevColor, 'R');
    assert.equal(res.state.wd4.chosenColor, 'G');
    assert.deepEqual(res.state.wd4.handAtPlay, [Y7, G_REV, W, R_SKIP, Y1, Y2]);
  }
  // +4 安全：手里没有当前颜色牌（异色同数字、异色同功能、普通万能都不算）
  {
    const st = rigged(3, {
      hands: [[Y7, G_REV, W, W4A, Y_SKIP, Y1, Y2], [R1, R2, R3, G1, G2, G3, B1], [B2, B3, B4, B5, B6, B7, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.deepEqual(R.playable(st, 0, W4A), { ok: true, risk: 'SAFE' });
    const res = must(play(st, 0, W4A, 'Y'), true);
    assert.equal(res.state.wd4.wasLegal, true);
    assert.deepEqual(res.state.wd4.handAtPlay, [Y7, G_REV, W, Y_SKIP, Y1, Y2]);
  }
  // 手中有红功能牌 → 仍算"有当前颜色"（BLUFF_RISK）
  {
    const st = rigged(3, {
      hands: [[R_SKIP, Y7, G_REV, W4A, Y1, Y2, Y3], [R1, R2, R3, G1, G2, G3, B1], [B2, B3, B4, B5, B6, B7, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.deepEqual(R.playable(st, 0, W4A), { ok: true, risk: 'BLUFF_RISK' });
  }
  // wasLegal 只按"+4 打出后的手牌"判断：打掉的是唯一的红牌 → 安全
  {
    const st = rigged(3, {
      hands: [[W4A, Y7, G_REV, Y1, Y2, Y3, Y4], [R1, R2, R3, G1, G2, G3, B1], [B2, B3, B4, B5, B6, B7, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.deepEqual(R.playable(st, 0, W4A), { ok: true, risk: 'SAFE' });
    const res = must(play(st, 0, W4A, 'B'), true);
    assert.equal(res.state.wd4.wasLegal, true);
  }
});

test('11. 无效指令不改状态并返回正确的错误码', () => {
  const st = rigged(3, {
    hands: [[R2, Y1, G1, B1, R3, R4, R5], [Y7, Y8, Y9, G2, G3, G4, B2], [B3, B4, B5, B6, B7, B8, B9]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  const snap = JSON.parse(JSON.stringify(st));
  const cases = [
    [cmd(st, 1, 'PLAY', { cardId: Y7 }), 'NOT_YOUR_TURN', '非回合座位'],
    [cmd(st, 0, 'PLAY', { cardId: B9 }), 'CARD_NOT_IN_HAND', '手牌不存在'],
    [cmd(st, 0, 'PLAY', { cardId: 99 }), 'CARD_NOT_IN_HAND', '非法 id / 不在手牌'],
    [cmd(st, 0, 'PLAY', { cardId: Y1 }), 'NO_MATCH', '不可出'],
    [cmd(st, 0, 'PLAY', { cardId: R2, color: 'R' }), 'COLOR_NOT_ALLOWED', '普通牌带 color'],
    [cmd(st, 0, 'PLAY', { cardId: W4A, color: 'R' }), 'CARD_NOT_IN_HAND', '+4 不在手牌'],
    [cmd(st, 0, 'DRAW', { color: 'R' }), null, 'DRAW 忽略多余字段'],
    [cmd(st, 0, 'WD4_ACCEPT'), 'PHASE_CONFLICT', '阶段不符'],
    [cmd(st, 0, 'END_TURN'), 'NOT_DRAWN_YET', '未摸牌结束回合'],
    [cmd(st, 99, 'PLAY', { cardId: R2 }), 'NOT_YOUR_TURN', '座位越界'],
    [{ type: 'PLAY' }, 'NOT_YOUR_TURN', '缺 seat'],
    [cmd(st, 0, 'FLY'), 'INVALID_COMMAND', '未知指令'],
    [null, 'INVALID_COMMAND', '空指令']
  ];
  for (const [c, code, label] of cases) {
    if (label === 'DRAW 忽略多余字段') {
      const r = R.dispatch(st, c, seeded(5));
      assert.equal(r.ok, true);
      assert.deepEqual(JSON.parse(JSON.stringify(st)), snap, '失败 / 调用不得改动原状态');
      continue;
    }
    const r = R.dispatch(st, c, seeded(5));
    assert.equal(r.ok, false, label);
    assert.equal(r.error, code, label + ' 错误码');
    assert.deepEqual(JSON.parse(JSON.stringify(st)), snap, label + ' 原状态未变');
  }
  // 万能牌缺 color / 颜色非法
  const st2 = rigged(3, {
    hands: [[W, R2, R3, R4, R5, R6, R8], [Y1, Y2, Y3, Y4, Y5, Y6, Y8], [B1, B2, B3, B4, B5, B6, B8]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  assert.equal(R.dispatch(st2, cmd(st2, 0, 'PLAY', { cardId: W }), seeded(5)).error, 'INVALID_COLOR');
  assert.equal(R.dispatch(st2, cmd(st2, 0, 'PLAY', { cardId: W, color: 'X' }), seeded(5)).error, 'INVALID_COLOR');
  // 冒名顶替 OPP: 成功路径不影响原状态（纯函数）
  const ok = R.dispatch(st2, cmd(st2, 0, 'DRAW'), seeded(5));
  assert.equal(ok.ok, true);
  assert.equal(st2.hands[0].length, 7, 'dispatch 不就地修改入参');
});

test('12. 跳过 / 反转（3 人及以上）：跳过下家、反转改向并按新方向轮转', () => {
  const st = rigged(4, {
    hands: [[R_SKIP, R1, R2, R3, R4], [R_REV2, Y1, Y2, Y3, Y4], [R_REV, G1, G2, G3, G4], [B1, B2, B3, B4, B5]],
    discard: [R7], color: 'R', turnSeat: 0, dir: 1
  });
  // 跳过：跳过 seat 1，轮到 seat 2
  const r1 = must(play(st, 0, R_SKIP), true);
  assert.deepEqual(evs(r1, 'SKIPPED')[0], { t: 'SKIPPED', seat: 1, bySeat: 0, reason: 'skip' });
  assert.equal(evs(r1, 'TURN_STARTED')[0].seat, 2);
  assert.equal(r1.state.turnSeat, 2);
  assert.equal(has(r1, 'EXTRA_TURN'), false);
  // 反转：seat 2 打出红反转 → dir=-1，轮到原上家 seat 1
  const r2 = must(play(r1.state, 2, R_REV), true);
  assert.deepEqual(evs(r2, 'DIRECTION_CHANGED')[0], { t: 'DIRECTION_CHANGED', dir: -1 });
  assert.equal(r2.state.dir, -1);
  assert.equal(evs(r2, 'TURN_STARTED')[0].seat, 1);
  // 再反转回来：seat 1 打出红反转（第二张） → dir=+1，轮到 seat 2
  const r3 = must(play(r2.state, 1, R_REV2), true);
  assert.equal(r3.state.dir, 1);
  assert.equal(evs(r3, 'TURN_STARTED')[0].seat, 2);
  valid(r3.state);
  // 顶牌同符号跨颜色反转：见第 9 组
});

test('13. 2 人局跳过 / 反转 = 再来一回合；末牌直接结算（R17 / R15）', () => {
  const st = rigged(2, {
    hands: [[R_SKIP, R_REV, R_D2, R2, R0, R3, R4], [Y1, Y2, Y3, Y4, Y5, Y6, Y7]],
    discard: [R7], color: 'R', turnSeat: 0, dir: 1
  });
  // 跳过：自己立刻再来一个回合
  const r1 = must(play(st, 0, R_SKIP), true);
  assert.deepEqual(evs(r1, 'EXTRA_TURN')[0], { t: 'EXTRA_TURN', seat: 0 });
  assert.deepEqual(evs(r1, 'TURN_STARTED')[0], { t: 'TURN_STARTED', seat: 0, dir: 1, color: 'R', extraTurn: true });
  assert.equal(r1.state.dir, 1, '2 人局跳过不改变方向');
  // 反转：视同跳过，方向不产生实际变化
  const r2 = must(play(r1.state, 0, R_REV), true);
  assert.equal(r2.state.dir, 1, '2 人局反转不改 dir');
  assert.equal(has(r2, 'EXTRA_TURN'), true);
  assert.equal(r2.state.turnSeat, 0);
  assert.equal(evs(r2, 'TURN_STARTED')[0].extraTurn, true);
  // +2：对手摸 2，自己再行动
  const r3 = must(play(r2.state, 0, R_D2), true);
  assert.equal(r3.state.hands[1].length, 9);
  assert.equal(has(r3, 'EXTRA_TURN'), true);
  assert.equal(r3.state.turnSeat, 0);
  assert.equal(evs(r3, 'TURN_STARTED')[0].extraTurn, true);
  // 连锁：继续出数字牌后轮到对手（extraTurn=false），连锁终止
  const r4 = must(play(r3.state, 0, R2), true);
  assert.equal(r4.state.turnSeat, 1);
  assert.equal(evs(r4, 'TURN_STARTED')[0].extraTurn, false);
  valid(r4.state);

  // 末牌是跳过：直接结算，不产生额外回合 / EXTRA_TURN
  for (const [card, label] of [[R_SKIP, '跳过'], [R_REV, '反转'], [R_D2, '+2']]) {
    const s = rigged(2, {
      hands: [[card], [Y1, Y2, Y3, Y4, Y5, Y6, Y7]],
      discard: [R7], color: 'R', turnSeat: 0, dir: 1
    });
    const r = must(play(s, 0, card), true);
    assert.equal(r.state.phase, 'ROUND_OVER', label + ' 末牌直接结算');
    assert.equal(r.state.round.winnerSeat, 0);
    assert.equal(has(r, 'EXTRA_TURN'), false, label + ' 末牌不发 EXTRA_TURN');
    assert.equal(has(r, 'TURN_STARTED'), false, label + ' 末牌不发 TURN_STARTED');
    if (card === R_D2) {
      assert.equal(r.state.hands[1].length, 9, '末牌 +2 的罚抽先结算');
      assert.equal(r.state.round.lastPenalty, true);
      assert.equal(r.state.round.rows[0].cards.length, 9);
      assert.equal(r.state.round.points, evs(r, 'ROUND_OVER')[0].points);
    }
    valid(r.state);
  }
});

test('14. +2 与 2 人特例：3+ 目标摸 2 被跳，轮到下下家；不可叠牌', () => {
  const st = rigged(3, {
    hands: [[R_D2, R1, R2, R3, R4], [Y_D2, Y1, Y2, Y3, Y4], [G_D2, G1, G2, G3, G4]],
    discard: [R7], color: 'R', turnSeat: 0, dir: 1
  });
  const r = must(play(st, 0, R_D2), true);
  assert.equal(r.state.hands[1].length, 7, '目标摸 2');
  assert.deepEqual(evs(r, 'SKIPPED')[0], { t: 'SKIPPED', seat: 1, bySeat: 0, reason: 'draw2' });
  assert.equal(evs(r, 'TURN_STARTED')[0].seat, 2, '被跳过者的下家行动');
  assert.equal(r.state.turnSeat, 2);
  assert.equal(has(r, 'EXTRA_TURN'), false);
  // 被跳过者（即使手里有 +2）没有出牌机会
  const bad = R.dispatch(r.state, cmd(r.state, 1, 'PLAY', { cardId: Y_D2, color: 'Y' }), seeded(1));
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'NOT_YOUR_TURN');
  // 新顶牌是红 +2：下家（seat 2）可打同色 / 同符号的 +2（仅同符号匹配，不是叠牌：效果仅结算一次）
  const r2 = must(play(r.state, 2, G_D2), true);
  assert.equal(r2.state.color, 'G');
  assert.equal(r2.state.hands[0].length, 6, 'seat 0 摸 2（4 + 2）');
  assert.equal(r2.state.turnSeat, 1, 'N=3：seat 2 的 +2 跳过 seat 0，轮到 seat 1');
  valid(r2.state);
});

test('15. 摸牌与限制：摸到不可出自动过；摸后只能打刚摸的那张；可自愿摸牌', () => {
  // 无可出牌：摸到不可出的牌 → 自动过
  {
    const st = rigged(3, {
      hands: [[Y1, Y2, Y4, Y5], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0, next: [Y8]
    });
    assert.equal(R.playable(st, 0, Y1).ok, false);
    const r = must(R.dispatch(st, cmd(st, 0, 'DRAW'), seeded(1)), true);
    assert.equal(r.state.hands[0].length, 5);
    assert.equal(r.state.hands[0][4], Y8);
    assert.equal(r.state.turnSeat, 1, '摸到不可出自动结束回合');
    assert.equal(r.state.turn.hasDrawn, false);
    assert.equal(evs(r, 'CARD_DRAWN')[0].reason, 'draw');
    assert.equal(evs(r, 'TURN_STARTED')[0].seat, 1);
    valid(r.state);
  }
  // 摸到可出：停留在 TURN，但只能打刚摸的这张
  {
    const st = rigged(3, {
      hands: [[Y1, Y2, R3, Y4, Y5], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0, next: [R1]
    });
    // 注意：手里已有 R3（可出）但也可以自愿摸牌
    const r = must(R.dispatch(st, cmd(st, 0, 'DRAW'), seeded(1)), true);
    assert.equal(r.state.turnSeat, 0);
    assert.equal(r.state.turn.hasDrawn, true);
    assert.equal(r.state.turn.drawnCardId, R1);
    assert.equal(r.state.hands[0].length, 6);
    assert.equal(r.state.phase, 'TURN');
    assert.equal(evs(r, 'TURN_STARTED').length, 0, '留在原回合');
    // 打其他手牌被拒
    const bad = play(r.state, 0, R3);
    assert.equal(bad.ok, false);
    assert.equal(bad.error, 'MUST_PLAY_DRAWN_CARD');
    // 再摸被拒
    assert.equal(R.dispatch(r.state, cmd(r.state, 0, 'DRAW'), seeded(1)).error, 'ALREADY_DRAWN');
    // 可以打刚摸到的 R1
    const ok = must(play(r.state, 0, R1), true);
    assert.equal(ok.state.turnSeat, 1);
    assert.equal(ok.state.color, 'R');
    valid(ok.state);
    // 也可以结束回合（不出刚摸的牌）
    const end = must(R.dispatch(r.state, cmd(r.state, 0, 'END_TURN'), seeded(1)), true);
    assert.equal(end.state.turnSeat, 1);
    assert.equal(end.state.turn.hasDrawn, false);
    assert.equal(end.state.turn.drawnCardId, null);
    valid(end.state);
  }
  // 摸到万能 / +4：视为可出（留在 TURN，可诈出）
  for (const [drawId, color] of [[W, 'G'], [W4A, 'B']]) {
    const st = rigged(3, {
      hands: [[Y1, Y2, Y3, Y4, Y5], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0, next: [drawId]
    });
    const r = must(R.dispatch(st, cmd(st, 0, 'DRAW'), seeded(1)), true);
    assert.equal(r.state.turn.hasDrawn, true);
    assert.equal(r.state.turn.drawnCardId, drawId);
    const p = must(play(r.state, 0, drawId, color), true);
    assert.equal(p.state.color, color);
    if (drawId === W4A) assert.equal(p.state.phase, 'WD4_PROMPT');
    else assert.equal(p.state.phase, 'TURN');
  }
  // 未摸牌不能 END_TURN；摸牌前可用 UNO_PRECALL（手牌 2 验证见 18）
  {
    const st = rigged(3, {
      hands: [[Y1, Y2, Y3, Y4, Y5], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.equal(R.dispatch(st, cmd(st, 0, 'END_TURN'), seeded(1)).error, 'NOT_DRAWN_YET');
    assert.equal(R.dispatch(st, cmd(st, 1, 'END_TURN'), seeded(1)).error, 'NOT_YOUR_TURN');
  }
});

test('16. 牌堆耗尽：弃牌洗回（保留顶牌）、无牌可摸按能摸几张算（R11 / R20）', () => {
  // (a) 摸牌堆空、弃牌堆多张：保留顶牌，其余洗回
  {
    const h0 = [Y1, Y2, Y4, Y5], h1 = [G1, G2, G3, G4];
    const disc = excl(h0, h1, [R7]).filter(id => id !== R7);
    disc.push(R7); // 顶牌 = 红 7
    assert.equal(disc.length, 100);
    const st = rigged(2, { hands: [h0, h1], discard: disc, color: 'R', turnSeat: 0 });
    assert.equal(st.draw.length, 0);
    const r = must(R.dispatch(st, cmd(st, 0, 'DRAW'), seeded(9)), true);
    const resh = evs(r, 'DECK_RESHUFFLED')[0];
    assert.equal(resh.count, 99);
    assert.equal(r.state.discard.length, 1);
    assert.equal(r.state.discard[0], R7, '顶牌保留在弃牌堆');
    assert.equal(r.state.hands[0].length, 5);
    assert.equal(r.state.hands[0][4] !== undefined, true);
    assert.ok(r.state.hands[0][4] >= 0 && r.state.hands[0][4] < 108);
    assert.equal(r.state.draw.length, 98);
    assert.equal(r.state.hands[0].length + r.state.hands[1].length + r.state.draw.length + r.state.discard.length, 108);
    valid(r.state);
  }
  // (b) 弃牌堆只剩顶牌且摸牌堆空：可摸 0 张 → NO_CARD_DRAWN，照常结束回合
  {
    const pool = excl([R7]);
    const hand0 = pool.slice(0, 53), hand1 = pool.slice(53, 107);
    assert.equal(hand0.length, 53); assert.equal(hand1.length, 54);
    const st = rigged(2, { hands: [hand0, hand1], discard: [R7], color: 'R', turnSeat: 0 });
    assert.equal(st.draw.length, 0); assert.equal(st.discard.length, 1);
    const r = must(R.dispatch(st, cmd(st, 0, 'DRAW'), seeded(9)), true);
    const cd = evs(r, 'CARD_DRAWN')[0];
    assert.equal(cd.count, 0); assert.equal(cd.shortfall, 1);
    const nd = evs(r, 'NO_CARD_DRAWN')[0];
    assert.equal(nd.seat, 0); assert.equal(nd.owed, 1);
    assert.equal(r.state.hands[0].length, 53);
    assert.equal(r.state.turnSeat, 1);
    valid(r.state);
  }
  // (c) 罚抽（+2）时无牌可摸：能摸几张摸几张，不足作废，仍照常跳过
  {
    // N=3：p0 手牌 [R +2, R1]（2 张 → 打出后剩 1 张进 UNO 窗口）；p1 拿其余 105 张；p2 空手；弃牌堆只有顶牌
    const p1hand = excl([R_D2, R1, R9]);
    const st = rigged(3, { hands: [[R_D2, R1], p1hand, []], discard: [R9], color: 'R', turnSeat: 0 });
    assert.equal(st.draw.length, 0); assert.equal(st.discard.length, 1);
    const r1 = must(play(st, 0, R_D2), true);
    assert.equal(r1.state.phase, 'UNO_WINDOW');
    // 先等补喊窗口结束进入抓漏阶段，再等抓漏阶段结束无人抓 → 安全并结算 queued
    const open = must(R.timeout(r1.state, { kind: 'UNO_TIMEOUT' }, seeded(2)), true);
    assert.equal(open.state.uno.catchOpen, true);
    const r2 = must(R.timeout(open.state, { kind: 'UNO_TIMEOUT' }, seeded(2)), true);
    // 打出 +2 后弃牌堆 = [原顶牌 R9, R_D2]：洗回仅有的 1 张（原顶牌），摸到 1 张，不足的 1 张作废
    assert.equal(evs(r2, 'DECK_RESHUFFLED')[0].count, 1);
    const cd = evs(r2, 'CARD_DRAWN')[0];
    assert.equal(cd.seat, 1); assert.equal(cd.count, 1); assert.equal(cd.shortfall, 1);
    assert.equal(r2.state.hands[1].length, p1hand.length + 1);
    assert.equal(r2.state.discard.length, 1, '新顶牌仍是刚打出的 +2');
    assert.equal(r2.state.discard[0], R_D2);
    assert.deepEqual(evs(r2, 'SKIPPED')[0], { t: 'SKIPPED', seat: 1, bySeat: 0, reason: 'draw2' });
    assert.equal(r2.state.turnSeat, 2);
    valid(r2.state);
  }
});

/* ============================================================
 * 17–24：UNO 窗口、+4 质疑与结算
 * ============================================================ */

test('17. UNO 窗口：2→1 且未提前喊 → 1.8 s 窗口，期间仅补喊 / 抓漏 / 超时可用', () => {
  const st = rigged(3, {
    hands: [[R2, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  const r = must(play(st, 0, R2), true);
  const s = r.state;
  assert.equal(s.phase, 'UNO_WINDOW');
  assert.deepEqual(s.uno, { actorSeat: 0, called: false, caughtBy: null, catchOpen: false });
  assert.equal(s.turnSeat, 0);
  assert.equal(s.queued.kind, 'number');
  assert.equal(s.queued.cardId, R2);
  assert.deepEqual(evs(r, 'UNO_WINDOW_OPENED')[0], { t: 'UNO_WINDOW_OPENED', actorSeat: 0, endsInMs: 1800 });
  assert.equal(has(r, 'TURN_STARTED'), false, '牌效尚未结算（等到窗口关闭）');
  assert.equal(s.discard[s.discard.length - 1], R2, '牌已落到弃牌堆');
  valid(s);
  // 下家摸 / 出均被拒 PHASE_CONFLICT
  assert.equal(R.dispatch(s, cmd(s, 1, 'DRAW'), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.dispatch(s, cmd(s, 1, 'PLAY', { cardId: G1, color: 'G' }), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.dispatch(s, cmd(s, 2, 'PLAY', { cardId: B1, color: 'B' }), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.dispatch(s, cmd(s, 0, 'PLAY', { cardId: Y1 }), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.dispatch(s, cmd(s, 0, 'DRAW'), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.dispatch(s, cmd(s, 1, 'UNO_CALL'), seeded(1)).error, 'NOT_YOUR_TURN');
  assert.equal(R.dispatch(s, cmd(s, 0, 'CATCH_UNO'), seeded(1)).error, 'NOT_TARGET');
  assert.equal(R.dispatch(s, cmd(s, 1, 'CATCH_UNO'), seeded(1)).error, 'CATCH_NOT_YET', '本人补喊进度中不能抢抓漏');
  assert.equal(R.dispatch(s, cmd(s, 1, 'UNO_PRECALL'), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.dispatch(s, cmd(s, 1, 'WD4_ACCEPT'), seeded(1)).error, 'PHASE_CONFLICT');
  assert.equal(R.timeout(s, { kind: 'WD4_AUTO_ACCEPT' }, seeded(1)).error, 'PHASE_CONFLICT');
  // 窗口未关闭前原状态不变
  assert.equal(s.uno.actorSeat, 0);
  // 剩余牌数是 108：手牌 1 + 7 + 7 + 摸牌堆 + 弃牌堆
  assert.equal(1 + 7 + 7 + s.draw.length + s.discard.length, 108);
});

test('18. 提前喊：仅手牌恰 2 张时可喊；打出后免窗；手牌变化后作废', () => {
  // 3 张时不可提前喊
  {
    const st = rigged(3, {
      hands: [[R2, Y1, G3], [Y2, Y3, Y4, Y5, Y6, Y7, Y8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    assert.equal(R.dispatch(st, cmd(st, 0, 'UNO_PRECALL'), seeded(1)).error, 'UNO_NOT_ELIGIBLE');
    // 非回合座位
    assert.equal(R.dispatch(st, cmd(st, 1, 'UNO_PRECALL'), seeded(1)).error, 'NOT_YOUR_TURN');
  }
  // 2 张：提前喊 → 打出后直接结算、UNO_SAFE{precalled}、无窗口
  {
    const st = rigged(3, {
      hands: [[R2, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p1 = must(R.dispatch(st, cmd(st, 0, 'UNO_PRECALL'), seeded(1)), true);
    assert.equal(p1.state.turn.preUno, true);
    assert.deepEqual(evs(p1, 'UNO_PRECALLED')[0], { t: 'UNO_PRECALLED', seat: 0 });
    // 重复调用幂等
    const p2 = must(R.dispatch(p1.state, cmd(p1.state, 0, 'UNO_PRECALL'), seeded(1)), true);
    assert.equal(evs(p2, 'UNO_PRECALLED').length, 0, '重复提前喊不再发事件');
    assert.equal(p2.state.turn.preUno, true);
    // 打出倒数第二张
    const r = must(play(p2.state, 0, R2), true);
    assert.equal(r.state.phase, 'TURN', '免窗口');
    assert.equal(has(r, 'UNO_WINDOW_OPENED'), false);
    assert.equal(evs(r, 'UNO_SAFE')[0].seat, 0);
    assert.equal(evs(r, 'UNO_SAFE')[0].reason, 'precalled');
    assert.equal(r.state.turnSeat, 1);
    assert.equal(r.state.hands[0].length, 1);
    assert.equal(r.state.uno, null);
    valid(r.state);
  }
  // 提前喊后摸牌（手牌 2→3）→ 提前喊作废
  {
    const st = rigged(3, {
      hands: [[Y1, Y2], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0, next: [Y8]
    });
    const p = must(R.dispatch(st, cmd(st, 0, 'UNO_PRECALL'), seeded(1)), true);
    const d = must(R.dispatch(p.state, cmd(p.state, 0, 'DRAW'), seeded(1)), true);
    assert.equal(d.state.hands[0].length, 3);
    assert.equal(d.state.turn.preUno, false, '摸牌后手牌 ≠ 2，提前喊作废');
    // 摸到 Y8 不可出 → 自动过
    assert.equal(d.state.turnSeat, 1);
  }
  // 提前喊后摸牌（摸到可出并结束回合）→ preUno 清除
  {
    const st = rigged(3, {
      hands: [[Y1, Y2], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0, next: [R1]
    });
    const p = must(R.dispatch(st, cmd(st, 0, 'UNO_PRECALL'), seeded(1)), true);
    const d = must(R.dispatch(p.state, cmd(p.state, 0, 'DRAW'), seeded(1)), true);
    assert.equal(d.state.turn.hasDrawn, true);
    assert.equal(d.state.turn.preUno, false);
    assert.equal(d.state.turn.drawnCardId, R1);
    const end = must(R.dispatch(d.state, cmd(d.state, 0, 'END_TURN'), seeded(1)), true);
    assert.equal(end.state.turn.preUno, false);
    assert.equal(end.state.turnSeat, 1);
  }
});

test('19. 抓漏 / 自喊 / 超时：罚 2、无罚安全、错误抓漏不受罚、queued 牌效照常结算', () => {
  // 抓漏成功：出牌者 +2，随后结算 queued（跳过生效）
  {
    const hands = [[R_SKIP, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]];
    const st = rigged(3, { hands, discard: [R7], color: 'R', turnSeat: 0 });
    const w = must(play(st, 0, R_SKIP), true).state;
    assert.equal(w.phase, 'UNO_WINDOW');
    assert.equal(R.dispatch(w, cmd(w, 2, 'CATCH_UNO'), seeded(1)).error, 'CATCH_NOT_YET', '进度条未走完前不能抓漏');
    valid(w);
    const open = must(R.timeout(w, { kind: 'UNO_TIMEOUT' }, seeded(1)), true);
    assert.equal(open.state.phase, 'UNO_WINDOW');
    assert.equal(open.state.uno.catchOpen, true);
    assert.deepEqual(evs(open, 'UNO_CATCH_OPENED')[0], { t: 'UNO_CATCH_OPENED', actorSeat: 0, endsInMs: 1800 });
    assert.equal(has(open, 'UNO_SAFE'), false);
    valid(open.state);
    const r = must(R.dispatch(open.state, cmd(open.state, 2, 'CATCH_UNO'), seeded(1)), true);
    assert.deepEqual(evs(r, 'UNO_CAUGHT')[0], { t: 'UNO_CAUGHT', actorSeat: 0, bySeat: 2, draw: 2 });
    const cd = evs(r, 'CARD_DRAWN')[0];
    assert.equal(cd.seat, 0); assert.equal(cd.count, 2); assert.equal(cd.reason, 'uno-penalty');
    assert.equal(r.state.hands[0].length, 3, '剩 1 + 罚 2 = 3');
    assert.equal(r.state.phase, 'TURN');
    assert.equal(evs(r, 'SKIPPED')[0].seat, 1, 'queued 的跳过效果仍结算');
    assert.equal(r.state.turnSeat, 2);
    assert.equal(r.state.uno, null);
    valid(r.state);
  }
  // 本人补喊：安全，不罚
  {
    const st = rigged(3, {
      hands: [[R2, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const w = must(play(st, 0, R2), true).state;
    const r = must(R.dispatch(w, cmd(w, 0, 'UNO_CALL'), seeded(1)), true);
    assert.deepEqual(evs(r, 'UNO_CALLED')[0], { t: 'UNO_CALLED', seat: 0 });
    assert.equal(r.state.hands[0].length, 1);
    assert.equal(has(r, 'UNO_CAUGHT'), false);
    assert.equal(r.state.turnSeat, 1);
    assert.equal(r.state.phase, 'TURN');
    valid(r.state);
    // 窗口关闭后再抓漏 → WINDOW_CLOSED，无罚且不改状态
    const late = R.dispatch(r.state, cmd(r.state, 1, 'CATCH_UNO'), seeded(1));
    assert.equal(late.ok, false);
    assert.equal(late.error, 'WINDOW_CLOSED');
    assert.deepEqual(late.state, r.state);
  }
  // 超时：先进入抓漏阶段；抓漏阶段结束无人抓 → 安全，无罚
  {
    const st = rigged(3, {
      hands: [[R2, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const w = must(play(st, 0, R2), true).state;
    const open = must(R.timeout(w, { kind: 'UNO_TIMEOUT' }, seeded(1)), true);
    assert.equal(open.state.phase, 'UNO_WINDOW');
    assert.equal(open.state.uno.catchOpen, true);
    assert.equal(evs(open, 'UNO_SAFE').length, 0);
    assert.equal(R.dispatch(open.state, cmd(open.state, 0, 'UNO_CALL'), seeded(1)).error, 'UNO_TIMEOUT', '进度结束后本人不能再补喊');
    valid(open.state);
    const r = must(R.timeout(open.state, { kind: 'UNO_TIMEOUT' }, seeded(1)), true);
    assert.deepEqual(evs(r, 'UNO_SAFE')[0], { t: 'UNO_SAFE', seat: 0, reason: 'timeout' });
    assert.equal(r.state.hands[0].length, 1);
    assert.equal(has(r, 'CARD_DRAWN'), false);
    assert.equal(r.state.turnSeat, 1);
    valid(r.state);
    // 窗口关闭后 timeout 再调用 → PHASE_CONFLICT
    assert.equal(R.timeout(r.state, { kind: 'UNO_TIMEOUT' }, seeded(1)).error, 'PHASE_CONFLICT');
  }
});

test('20. UNO 窗口与 +4 的排序：先窗后质疑；窗内抓漏后仍进 WD4_PROMPT', () => {
  const st = rigged(3, {
    hands: [[W4A, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  // 打出 +4 后剩 1 张且未提前喊 → 先进 UNO_WINDOW（不生成 wd4）
  const r = must(play(st, 0, W4A, 'G'), true);
  assert.equal(r.state.phase, 'UNO_WINDOW');
  assert.equal(r.state.wd4, null, '窗口前不生成 wd4');
  assert.equal(has(r, 'WD4_PROMPTED'), false, '窗口前不发 WD4_PROMPTED');
  assert.equal(r.state.queued.kind, 'wild4');
  assert.equal(r.state.queued.wasLegal, true);
  assert.equal(r.state.color, 'G');
  valid(r.state);
  // 抓漏：须先等补喊进度结束；进入抓漏阶段后出牌者 +2（手牌 1→3），再结算 queued → 进入 WD4_PROMPT（目标 seat 1）
  assert.equal(R.dispatch(r.state, cmd(r.state, 2, 'CATCH_UNO'), seeded(1)).error, 'CATCH_NOT_YET');
  const opened = must(R.timeout(r.state, { kind: 'UNO_TIMEOUT' }, seeded(1)), true);
  assert.equal(opened.state.uno.catchOpen, true);
  assert.equal(opened.state.wd4, null, '抓漏阶段仍未结算 queued');
  const c = must(R.dispatch(opened.state, cmd(opened.state, 2, 'CATCH_UNO'), seeded(1)), true);
  assert.equal(c.state.hands[0].length, 3);
  assert.equal(c.state.phase, 'WD4_PROMPT');
  assert.equal(c.state.wd4.targetSeat, 1);
  assert.equal(c.state.wd4.offenderSeat, 0);
  assert.equal(c.state.wd4.wasLegal, true);
  assert.deepEqual(evs(c, 'WD4_PROMPTED')[0], { t: 'WD4_PROMPTED', offenderSeat: 0, targetSeat: 1, color: 'G', prevColor: 'R' });
  assert.equal(c.events[c.events.length - 1].t, 'WD4_PROMPTED');
  valid(c.state);
  // 接受：目标摸 4，轮到 seat 2
  const a = must(R.dispatch(c.state, cmd(c.state, 1, 'WD4_ACCEPT'), seeded(1)), true);
  assert.equal(a.state.hands[1].length, 11);
  assert.equal(a.state.turnSeat, 2);
  assert.equal(a.state.color, 'G');
  valid(a.state);
});

test('21. +4 接受：目标摸 4 并被跳过（2 人局出牌者再行动），仅目标可操作', () => {
  // N=3
  {
    const st = rigged(3, {
      hands: [[W4A, Y1, Y2], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p = must(play(st, 0, W4A, 'G'), true);
    assert.equal(p.state.phase, 'WD4_PROMPT');
    assert.equal(p.state.queued, null);
    assert.equal(p.state.wd4.wasLegal, true);
    assert.equal(p.state.turnSeat, 1);
    valid(p.state);
    // 非目标（含出牌者）不能操作
    assert.equal(R.dispatch(p.state, cmd(p.state, 0, 'WD4_ACCEPT'), seeded(1)).error, 'NOT_TARGET');
    assert.equal(R.dispatch(p.state, cmd(p.state, 2, 'WD4_ACCEPT'), seeded(1)).error, 'NOT_TARGET');
    assert.equal(R.dispatch(p.state, cmd(p.state, 0, 'WD4_CHALLENGE'), seeded(1)).error, 'NOT_TARGET');
    // 目标不能先摸 / 出
    assert.equal(R.dispatch(p.state, cmd(p.state, 1, 'DRAW'), seeded(1)).error, 'PHASE_CONFLICT');
    assert.equal(R.dispatch(p.state, cmd(p.state, 1, 'PLAY', { cardId: G1 }), seeded(1)).error, 'PHASE_CONFLICT');
    const a = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_ACCEPT'), seeded(1)), true);
    assert.equal(a.state.hands[1].length, 11);
    assert.deepEqual(evs(a, 'WD4_ACCEPTED')[0], { t: 'WD4_ACCEPTED', targetSeat: 1, count: 4, auto: false });
    assert.equal(evs(a, 'WD4_RESOLVED')[0].outcome, 'accepted');
    assert.equal(a.state.turnSeat, 2, '目标被跳过，轮到下家');
    assert.equal(a.state.color, 'G');
    assert.equal(evs(a, 'TURN_STARTED')[0].extraTurn, false);
    valid(a.state);
  }
  // N=2：接受后对手摸 4，出牌者立刻再行动
  {
    const st = rigged(2, {
      hands: [[W4A, Y1, Y2, Y3], [G1, G2, G3, G4, G5, G6, G8]],
      discard: [R7], color: 'R', turnSeat: 0, dir: 1
    });
    const p = must(play(st, 0, W4A, 'B'), true);
    const a = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_ACCEPT'), seeded(1)), true);
    assert.equal(a.state.hands[1].length, 11);
    assert.equal(a.state.turnSeat, 0);
    assert.equal(evs(a, 'TURN_STARTED')[0].extraTurn, true);
    assert.equal(a.state.color, 'B');
    valid(a.state);
  }
});

test('22. +4 质疑成立：出牌者诈出 → 出牌者摸 4、质疑者立刻行动（R8）', () => {
  // 手里有当前颜色牌（红家丁 R_SKIP）→ wasLegal=false，亮牌高亮 matchingIds
  const st = rigged(3, {
    hands: [[W4A, R_SKIP, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  const p = must(play(st, 0, W4A, 'B'), true);
  assert.equal(p.state.wd4.wasLegal, false);
  assert.equal(p.state.wd4.prevColor, 'R');
  assert.deepEqual(p.state.wd4.handAtPlay, [R_SKIP, Y1]);
  const c = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_CHALLENGE'), seeded(1)), true);
  assert.deepEqual(evs(c, 'WD4_CHALLENGED')[0], { t: 'WD4_CHALLENGED', bySeat: 1 });
  const rev = evs(c, 'WD4_REVEALED')[0];
  assert.equal(rev.offenderSeat, 0);
  assert.equal(rev.prevColor, 'R');
  assert.equal(rev.wasLegal, false);
  assert.deepEqual(rev.handAtPlay, [R_SKIP, Y1]);
  assert.deepEqual(rev.matchingIds, [R_SKIP]);
  assert.deepEqual(evs(c, 'WD4_RESOLVED')[0], { t: 'WD4_RESOLVED', outcome: 'guilty', drawerSeat: 0, drawCount: 4 });
  assert.equal(c.state.hands[0].length, 6, '出牌者 2 + 4 = 6');
  assert.equal(c.state.hands[1].length, 7, '质疑者不摸牌');
  assert.equal(c.state.turnSeat, 1, '质疑者不被跳过，立刻行动');
  assert.equal(evs(c, 'TURN_STARTED')[0].extraTurn, false);
  assert.equal(c.state.color, 'B', '颜色仍为出牌者指定的颜色');
  assert.equal(c.state.phase, 'TURN');
  valid(c.state);

  // 矩阵：异色同数字 / 异色同功能 / 普通万能都不算"有当前颜色"
  for (const extra of [[Y7], [G_REV], [W]]) {
    const s2 = rigged(3, {
      hands: [[W4A, ...extra, Y1, Y2], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p2 = must(play(s2, 0, W4A, 'G'), true);
    assert.equal(p2.state.wd4.wasLegal, true, JSON.stringify(extra) + ' 不构成当前颜色');
  }
  // 同色功能牌（红跳过）算 → 质疑成立
  {
    const s3 = rigged(3, {
      hands: [[W4A, R_SKIP, Y1, Y2], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p3 = must(play(s3, 0, W4A, 'G'), true);
    assert.equal(p3.state.wd4.wasLegal, false);
  }
});

test('23. +4 质疑失败：出牌者合法 → 质疑者摸 6 并被跳过；颜色不变', () => {
  // N=3
  {
    const st = rigged(3, {
      hands: [[W4A, Y1, Y2], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p = must(play(st, 0, W4A, 'G'), true);
    const c = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_CHALLENGE'), seeded(1)), true);
    const rev = evs(c, 'WD4_REVEALED')[0];
    assert.equal(rev.wasLegal, true);
    assert.deepEqual(rev.matchingIds, []);
    assert.deepEqual(evs(c, 'WD4_RESOLVED')[0], { t: 'WD4_RESOLVED', outcome: 'innocent', drawerSeat: 1, drawCount: 6, skippedSeat: 1 });
    assert.equal(c.state.hands[1].length, 13, '质疑者 7 + 6');
    assert.equal(c.state.hands[0].length, 2);
    assert.equal(c.state.turnSeat, 2, '质疑者被跳过，轮到其下家');
    assert.equal(c.state.color, 'G');
    assert.equal(evs(c, 'TURN_STARTED')[0].extraTurn, false);
    valid(c.state);
  }
  // N=2：质疑者摸 6 被跳过，出牌者再行动
  {
    const st = rigged(2, {
      hands: [[W4A, Y1, Y2, Y3], [G1, G2, G3, G4, G5, G6, G8]],
      discard: [R7], color: 'R', turnSeat: 0, dir: 1
    });
    const p = must(play(st, 0, W4A, 'G'), true);
    const c = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_CHALLENGE'), seeded(1)), true);
    assert.equal(c.state.hands[1].length, 13);
    assert.equal(c.state.turnSeat, 0);
    assert.equal(evs(c, 'TURN_STARTED')[0].extraTurn, true);
    valid(c.state);
  }
});

test('24. +4 末牌：目标仍须先接受 / 质疑；罚牌计入结算；之后 +4 指令全部拒绝（R14 / R15）', () => {
  // 末牌 +4 + 接受
  {
    const st = rigged(3, {
      hands: [[W4A], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p = must(play(st, 0, W4A, 'Y'), true);
    assert.equal(p.state.phase, 'WD4_PROMPT', '出完最后一张 +4 仍先进质疑阶段');
    assert.equal(p.state.hands[0].length, 0);
    assert.equal(p.state.wd4.handAtPlay.length, 0);
    const a = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_ACCEPT'), seeded(1)), true);
    assert.equal(a.state.phase, 'ROUND_OVER');
    assert.equal(a.state.round.winnerSeat, 0);
    assert.equal(a.state.round.lastPenalty, true);
    assert.equal(a.state.hands[1].length, 11, '目标 7 + 4 = 11');
    const row1 = a.state.round.rows.find(r => r.seat === 1);
    assert.equal(row1.cards.length, 11);
    assert.deepEqual(row1.cards, a.state.hands[1]);
    assert.equal(row1.points, a.state.hands[1].reduce((s, id) => s + C.pointOf(id), 0));
    assert.equal(a.state.round.rows.length, 2);
    assert.equal(a.state.round.points, a.state.round.rows.reduce((s, r) => s + r.points, 0));
    assert.equal(a.state.players[0].score, a.state.round.points);
    valid(a.state);
    // 已结算后再发 +4 指令 → PHASE_CONFLICT；NEXT_ROUND 可以进入下一小局
    assert.equal(R.dispatch(a.state, cmd(a.state, 1, 'WD4_ACCEPT'), seeded(1)).error, 'PHASE_CONFLICT');
    assert.equal(R.dispatch(a.state, cmd(a.state, 1, 'WD4_CHALLENGE'), seeded(1)).error, 'PHASE_CONFLICT');
    const nr = must(R.dispatch(a.state, { type: 'NEXT_ROUND' }, seeded(2)), true);
    assert.equal(nr.state.roundNo, 2);
    assert.equal(nr.state.dealerSeat, 0, '上一小局赢家坐庄');
    assert.equal(nr.state.hands.every(h => h.length >= 7), true);
  }
  // 末牌 +4 + 质疑失败：目标摸 6 后结算
  {
    const st = rigged(3, {
      hands: [[W4A], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p = must(play(st, 0, W4A, 'B'), true);
    const c = must(R.dispatch(p.state, cmd(p.state, 1, 'WD4_CHALLENGE'), seeded(1)), true);
    assert.equal(evs(c, 'WD4_RESOLVED')[0].outcome, 'innocent');
    assert.equal(c.state.phase, 'ROUND_OVER');
    assert.equal(c.state.round.winnerSeat, 0);
    assert.equal(c.state.round.lastPenalty, true);
    assert.equal(c.state.hands[1].length, 13, '目标 7 + 6');
    assert.equal(c.state.round.rows.find(r => r.seat === 1).cards.length, 13);
    valid(c.state);
  }
  // 单人局中不自动超时；timeout WD4_AUTO_ACCEPT 只有调用者（控制器）可触发
  {
    const st = rigged(2, {
      hands: [[W4A, Y1, Y2, Y3], [G1, G2, G3, G4, G5, G6, G8]],
      discard: [R7], color: 'R', turnSeat: 0
    });
    const p = must(play(st, 0, W4A, 'G'), true);
    const auto = must(R.timeout(p.state, { kind: 'WD4_AUTO_ACCEPT' }, seeded(1)), true);
    assert.equal(evs(auto, 'WD4_ACCEPTED')[0].auto, true);
    assert.equal(auto.state.hands[1].length, 11);
    assert.equal(auto.state.turnSeat, 0);
    assert.equal(auto.state.phase, 'TURN');
    valid(auto.state);
  }
});

/* ============================================================
 * 25–30：计分、全场、参数化、随机自对弈、序列化与脱敏
 * ============================================================ */

test('25. 计分与多轮：剩牌全表、只有赢家加分、到 500 整场结束、下一小局赢家坐庄', () => {
  // 2 人：p1 剩 [R0, R7, Y_SKIP, W] = 0 + 7 + 20 + 50 = 77；p0 打出最后一张 R2 获胜
  {
    const st = rigged(2, {
      hands: [[R2], [R0, R7, Y_SKIP, W]],
      discard: [R7 === R7 ? R9 : R9], color: 'R', turnSeat: 0, scores: [10, 20]
    });
    // 顶牌红 9，p0 的红 2 同色可出
    const r = must(play(st, 0, R2), true);
    assert.equal(r.state.phase, 'ROUND_OVER');
    assert.equal(r.state.round.winnerSeat, 0);
    assert.equal(r.state.round.points, 77);
    assert.equal(r.state.players[0].score, 87, '10 + 77');
    assert.equal(r.state.players[1].score, 20, '只有赢家加分');
    assert.equal(r.state.round.rows.length, 1);
    assert.equal(r.state.round.rows[0].seat, 1);
    assert.equal(r.state.round.rows[0].points, 77);
    assert.deepEqual(r.state.round.rows[0].cards, [R0, R7, Y_SKIP, W]);
    const ro = evs(r, 'ROUND_OVER')[0];
    assert.equal(ro.points, 77); assert.equal(ro.winnerSeat, 0);
    assert.equal(has(r, 'MATCH_OVER'), false);
    valid(r.state);
    // NEXT_ROUND：roundNo+1、赢家坐庄、分数保留、牌重新 108、dir 回到 +1、round=null
    const nr = must(R.dispatch(r.state, { type: 'NEXT_ROUND' }, seeded(11)), true);
    const s2 = nr.state;
    assert.equal(s2.roundNo, 2);
    assert.equal(s2.dealerSeat, 0);
    assert.deepEqual(s2.players.map(p => p.score), [87, 20]);
    assert.equal(s2.round, null);
    assert.equal(s2.dir, 1);
    for (const h of s2.hands) assert.ok(h.length >= 7, '新小局每人至少 7 张（起始 +2 可多 2 张）');
    assert.equal(s2.hands[0].length + s2.hands[1].length + s2.draw.length + s2.discard.length, 108);
    valid(s2);
    assert.equal(evs(nr, 'MATCH_STARTED')[0].roundNo, 2);
  }
  // 4 人：分表（数字 0 为 0 分、9 为 9 分、功能 20、万能 50）
  // 手牌：[B9,R0]=9；[G_D2,G0,W4A]=20+0+50=70；[Y1,R_REV]=1+20=21 → 总分 100
  {
    const st2 = rigged(4, {
      hands: [[R2], [B9, R0], [G_D2, G0, W4A], [Y1, R_REV]],
      discard: [R9], color: 'R', turnSeat: 0
    });
    const r = must(play(st2, 0, R2), true);
    assert.equal(r.state.round.points, 100);
    assert.deepEqual(r.state.round.rows.map(x => x.points), [9, 70, 21]);
    assert.equal(r.state.players[0].score, 100);
    assert.deepEqual(r.state.players.map(p => p.score), [100, 0, 0, 0]);
    valid(r.state);
  }
  // 到达 500：495 + 21 = 516 → 立即 MATCH_OVER，超过阈值也算
  {
    const st = rigged(2, {
      hands: [[R2], [Y1, R_REV]], discard: [R9], color: 'R', turnSeat: 0, scores: [495, 30]
    });
    const r = must(play(st, 0, R2), true);
    assert.equal(r.state.phase, 'MATCH_OVER');
    assert.equal(r.state.matchWinnerSeat, 0);
    assert.equal(r.state.players[0].score, 516);
    assert.equal(evs(r, 'MATCH_OVER')[0].winnerSeat, 0);
    assert.deepEqual(evs(r, 'MATCH_OVER')[0].scores, [516, 30]);
    valid(r.state);
    assert.equal(R.dispatch(r.state, { type: 'NEXT_ROUND' }, seeded(1)).error, 'MATCH_OVER');
    assert.equal(R.startNextRound(r.state, seeded(1)).error, 'MATCH_OVER');
  }
});

test('25b. 不积分模式（targetScore=0）：分数不累加，首个小局出完即 MATCH_OVER 并校验通过', () => {
  // 摆局直验：出完最后一张 → 分数仍为 0，直接整场结束
  {
    const st = rigged(2, { hands: [[R2], [Y1, R_REV]], discard: [R9], color: 'R', turnSeat: 0 });
    st.targetScore = 0;
    const r = must(play(st, 0, R2), true);
    assert.equal(r.state.phase, 'MATCH_OVER');
    assert.equal(r.state.matchWinnerSeat, 0);
    assert.equal(r.state.roundNo, 1);
    assert.deepEqual(r.state.players.map(p => p.score), [0, 0]);
    assert.equal(evs(r, 'ROUND_OVER').length, 1);
    assert.equal(evs(r, 'MATCH_OVER').length, 1);
    valid(r.state);
    assert.equal(R.dispatch(r.state, { type: 'NEXT_ROUND' }, seeded(1)).error, 'MATCH_OVER');
  }
  // 整局自动打：多个 seed × 人数，必在 1 个小局内终局，所有人 0 分
  for (const N of [2, 4, 6]) {
    for (let seed = 1; seed <= 3; seed++) {
      const rng = seeded(seed * 71 + N);
      let st = R.createMatch({ matchId: 'ns' + N + '_' + seed, roster: roster(N), rng: seeded(seed), targetScore: 0 }).state;
      assert.equal(st.targetScore, 0);
      let guard = 0;
      while (st.phase !== 'MATCH_OVER') {
        assert.ok(guard++ < 50000, 'N=' + N + ' 不积分模式有限步内终局');
        const r = autoStep(st, rng);
        assert.equal(r.ok, true, '不积分模式指令被拒: ' + r.error);
        st = r.state;
      }
      assert.equal(st.roundNo, 1, '不积分模式只打 1 个小局');
      assert.ok(st.matchWinnerSeat !== null && st.matchWinnerSeat >= 0 && st.matchWinnerSeat < N);
      assert.ok(st.players.every(p => p.score === 0), '不积分模式所有人分数保持 0');
      valid(st);
    }
  }
});

test('26. 2 人局全场：从发牌打到出完，回合归属正确并终局于 MATCH_OVER', () => {
  let matches = 0, rounds = 0, sawExtra = false, sawWindow = false;
  for (let seed = 1; seed <= 8; seed++) {
    const rng = seeded(seed * 97 + 3);
    let st = R.createMatch({ matchId: 'm2', roster: roster(2), rng: seeded(seed), targetScore: 500 }).state;
    let guard = 0;
    while (st.phase !== 'MATCH_OVER') {
      assert.ok(guard++ < 60000, '有限步内终局');
      const r = autoStep(st, rng);
      assert.ok(r, 'step exists');
      assert.equal(r.ok, true, '2 人局自动指令被拒: ' + r.error);
      const before = st;
      st = r.state;
      if (st.phase === 'TURN' || st.phase === 'UNO_WINDOW') assert.ok(st.turnSeat >= 0 && st.turnSeat < 2);
      if (has(r, 'EXTRA_TURN')) sawExtra = true;
      if (has(r, 'UNO_WINDOW_OPENED')) sawWindow = true;
      if (guard % 25 === 0) assert.equal(R.validateState(st).ok, true);
      if (before.phase === 'ROUND_OVER' && has(r, 'MATCH_STARTED')) rounds++;
    }
    assert.equal(R.validateState(st).ok, true);
    assert.ok(st.players.some(p => p.score >= 500));
    assert.equal(st.matchWinnerSeat !== null, true);
    matches++;
  }
  assert.ok(matches >= 8);
  assert.ok(rounds >= 8);
  assert.ok(sawWindow, '2 人局应出现 UNO 窗口');
});

test('27. 参数化人数 N=2..10：整场必以 MATCH_OVER 终局，108 守恒与索引回绕正确', () => {
  let totalRounds = 0, totalSteps = 0;
  for (let N = 2; N <= 10; N++) {
    for (let seed = 1; seed <= 6; seed++) {
      const rng = seeded(seed * 131 + N * 17);
      let st = R.createMatch({ matchId: 'm' + N, roster: roster(N), rng: seeded(seed * 7 + N), targetScore: 500, dealerSeat: seed % N }).state;
      let guard = 0, roundsHere = 1;   // 首个小局也计入
      while (st.phase !== 'MATCH_OVER') {
        assert.ok(guard++ < 80000, 'N=' + N + ' 有限步内终局');
        const r = autoStep(st, rng);
        assert.equal(r.ok, true, 'N=' + N + ' seed=' + seed + ' 指令被拒: ' + r.error + ' phase=' + st.phase);
        if (has(r, 'MATCH_STARTED')) roundsHere++;
        st = r.state;
        totalSteps++;
        if (guard % 20 === 0) valid(st);
        // 每一回合归属必须在 0..N-1，且 nextSeat 回绕正确（跳过 / 反转 / +2 不会越界）
        if (st.turnSeat !== undefined) assert.ok(st.turnSeat >= 0 && st.turnSeat < N);
      }
      valid(st);
      assert.equal(st.matchWinnerSeat !== null, true);
      assert.ok(st.players[st.matchWinnerSeat].score >= 500);
      totalRounds += roundsHere;
      assert.ok(roundsHere >= 1);
      // 10 人局跳过 / 反转 / 抽牌索引回绕：从最后一个座位出发 nextSeat 不越界
      for (const dir of [1, -1]) for (let steps = 1; steps <= 3; steps++) {
        const nx = R.nextSeat(N - 1, steps, dir, N);
        assert.ok(nx >= 0 && nx < N);
      }
    }
  }
  assert.ok(totalRounds >= 54, '总小局数 ' + totalRounds);
  assert.ok(totalSteps > 2000);
});

test('28. 随机合法自对弈（2–10 人）：每步 validateState 为真，覆盖全部特殊结算', () => {
  const cov = { reshuffle: 0, guilty: 0, innocent: 0, unoCaught: 0, unoSafe: 0, unoTimeout: 0, extraTurn: 0, precall: 0, noCard: 0 };
  for (let N = 2; N <= 10; N++) {
    for (let seed = 1; seed <= 4; seed++) {
      const rng = seeded(seed * 977 + N * 53);
      let st = R.createMatch({ matchId: 'ms', roster: roster(N, Array.from({ length: N }, (_, i) => i % 2 ? 'ai' : 'human')), rng: seeded(seed * 31 + N), targetScore: 500 }).state;
      let guard = 0;
      while (st.phase !== 'MATCH_OVER') {
        assert.ok(guard++ < 60000, 'N=' + N + ' seed=' + seed + ' 卡死');
        const r = autoStep(st, rng);
        assert.equal(r.ok, true, 'N=' + N + ' seed=' + seed + ' 指令被拒: ' + r.error);
        const t = ts(r);
        if (t.includes('DECK_RESHUFFLED')) cov.reshuffle++;
        if (has(r, 'WD4_RESOLVED')) { const o = evs(r, 'WD4_RESOLVED')[0].outcome; if (o === 'guilty') cov.guilty++; if (o === 'innocent') cov.innocent++; }
        if (t.includes('UNO_CAUGHT')) cov.unoCaught++;
        if (t.includes('UNO_SAFE')) { if (evs(r, 'UNO_SAFE')[0].reason === 'timeout') cov.unoTimeout++; else cov.unoSafe++; }
        if (t.includes('EXTRA_TURN')) cov.extraTurn++;
        if (t.includes('UNO_PRECALLED')) cov.precall++;
        if (t.includes('NO_CARD_DRAWN')) cov.noCard++;
        st = r.state;
        valid(st);
      }
      valid(st);
    }
  }
  assert.ok(cov.unoCaught > 0, '覆盖 UNO 抓漏');
  assert.ok(cov.unoTimeout > 0, '覆盖 UNO 超时安全');
  assert.ok(cov.guilty > 0, '覆盖 +4 质疑成立');
  assert.ok(cov.innocent > 0, '覆盖 +4 质疑失败');
  assert.ok(cov.extraTurn > 0, '覆盖 2 人局额外回合');
  assert.ok(cov.precall > 0, '覆盖提前喊');
  assert.ok(cov.reshuffle > 0, '覆盖洗回牌堆');
});

test('29. 序列化 / 校验：往返一致可继续；篡改状态被 deserialize / validateState 拒绝', () => {
  let st = R.createMatch({ matchId: 'mser', roster: roster(4), rng: seeded(21), targetScore: 500 }).state;
  const rng = seeded(22);
  for (let i = 0; i < 40; i++) { const r = autoStep(st, rng); assert.equal(r.ok, true); st = r.state; if (st.phase === 'MATCH_OVER') break; }
  const json = R.serialize(st);
  assert.equal(typeof json, 'string');
  const back = R.deserialize(json);
  assert.ok(back);
  assert.deepEqual(back, st);
  assert.equal(R.validateState(back).ok, true);
  // 往返后可继续
  const r1 = autoStep(st, seeded(99)), r2 = autoStep(back, seeded(99));
  assert.deepEqual(r2.state, r1.state);

  // 篡改集合
  function tamper(mut) { const s = JSON.parse(json); mut(s); return s; }
  const badStates = [
    ['少一张', tamper(s => { s.draw.pop(); })],
    ['多一张重复', tamper(s => { s.draw.push(s.discard[0]); })],
    ['非法 id', tamper(s => { s.draw[0] = 108; })],
    ['分数为负', tamper(s => { s.players[0].score = -1; })],
    ['座位不连续', tamper(s => { s.players[1].seat = 5; })],
    ['pid 重复', tamper(s => { s.players[1].pid = s.players[0].pid; })],
    ['turnSeat 越界', tamper(s => { s.turnSeat = 9; })],
    ['color=null 在 TURN', tamper(s => { s.phase = 'TURN'; s.uno = null; s.queued = null; s.wd4 = null; s.round = null; s.color = null; s.turn = { hasDrawn: false, drawnCardId: null, preUno: false, mustPickInitialColor: false }; })],
    ['wd4 缺失但阶段 WD4_PROMPT', tamper(s => { s.phase = 'WD4_PROMPT'; s.wd4 = null; s.uno = null; s.queued = null; s.round = null; })],
    ['uno 缺失但阶段 UNO_WINDOW', tamper(s => { s.phase = 'UNO_WINDOW'; s.uno = null; s.queued = null; s.wd4 = null; s.round = null; })],
    ['score 非整数', tamper(s => { s.players[0].score = 12.5; })],
    ['玩家过少', tamper(s => { s.players = s.players.slice(0, 1); s.hands = s.hands.slice(0, 1); })],
    ['非对象', 42],
    ['坏字符串', '{not json']
  ];
  for (const [label, s] of badStates) {
    if (typeof s === 'string' || typeof s === 'number') { assert.equal(R.deserialize(JSON.stringify(s)), null, label); continue; }
    assert.equal(R.deserialize(JSON.stringify(s)), null, label + ' 应被 deserialize 拒绝');
    assert.equal(R.validateState(s).ok, false, label + ' validateState 应失败');
  }
  // MATCH_OVER 但分数不足
  {
    const s = JSON.parse(json);
    s.phase = 'MATCH_OVER'; s.uno = null; s.queued = null; s.wd4 = null;
    s.matchWinnerSeat = s.players[0].seat;
    s.round = { winnerSeat: s.players[0].seat, points: 0, lastPenalty: false, rows: s.players.slice(1).map(p => ({ seat: p.seat, cards: [], points: 0 })) };
    for (let i = 0; i < s.players.length; i++) if (i) s.hands[i] = [];
    // 把胜利者手牌之外的全部牌塞回牌堆不现实，直接只检查 match winner 分数条件
    const v = R.validateState(s);
    assert.equal(v.ok, false);
  }
});

test('30. 脱敏（基础）：按座位脱敏，不下发他人手牌 / 牌堆 / wasLegal / handAtPlay', () => {
  const st = rigged(4, {
    hands: [[R2, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8], [Y7, Y2, Y3, Y4, Y5, Y6, Y8]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  const jwt = (o) => JSON.stringify(o);
  // TURN
  for (let seat = 0; seat < 4; seat++) {
    const v = R.redactFor(st, seat);
    assert.deepEqual(v.you.hand, st.hands[seat], '只含自己的手牌');
    assert.equal(v.pending, null);
    for (let s = 0; s < 4; s++) assert.equal(v.players[s].cardCount, st.hands[s].length);
    assert.deepEqual(Object.keys(v.top).sort(), ['color', 'id', 'kind', 'value']);
    assert.equal(v.top.id, R7);
    assert.equal(v.drawCount, st.draw.length);
    assert.equal(v.discardCount, st.discard.length);
    const j = jwt(v);
    assert.equal(/"wasLegal"|"handAtPlay"|"queued"|"hands"|"draw"\s*:/.test(j), false, '脱敏视图不得含隐藏字段');
  }
  // 同一 rev 下不同座位手牌各不相同
  assert.notDeepEqual(R.redactFor(st, 1).you.hand, R.redactFor(st, 2).you.hand);
  assert.deepEqual(R.redactFor(st, 1).you.hand, [G1, G2, G3, G4, G5, G6, G8]);
  // 非回合座位没有 hasDrawn / preUno 等他人回合字段外泄
  assert.equal(R.redactFor(st, 1).you.hasDrawn, false);

  // UNO 窗口：pending 仅 kind / actorSeat / stage / endsInMs；不下发 queued 的 wasLegal
  const w = must(play(st, 0, R2), true).state;
  const vw = R.redactFor(w, 1);
  assert.deepEqual(Object.keys(vw.pending).sort(), ['actorSeat', 'endsInMs', 'kind', 'stage']);
  assert.equal(vw.pending.kind, 'UNO');
  assert.equal(vw.pending.stage, 'call');
  assert.equal(vw.pending.actorSeat, 0);
  assert.ok(vw.pending.endsInMs > 0 && vw.pending.endsInMs <= 1800);
  assert.equal(/"wasLegal"|"handAtPlay"|"queued"/.test(jwt(vw)), false);
  assert.equal(vw.you.hand.length, 7);
  // 抓漏阶段：pending.stage = catch，剩余时间按抓漏窗口计时
  const wo = must(R.timeout(w, { kind: 'UNO_TIMEOUT' }, seeded(1)), true).state;
  const vwo = R.redactFor(wo, 1, { deadlines: { UNO_CATCH: Date.now() + 1200 }, now: Date.now });
  assert.equal(vwo.pending.stage, 'catch');
  assert.ok(vwo.pending.endsInMs > 0 && vwo.pending.endsInMs <= 1200);
  const ls = R.legalSummary(w), ls2 = R.legalSummary(wo);
  assert.equal(ls.canCallUno, true); assert.deepEqual(ls.canCatchUno, [], '补喊进度中不可抓漏');
  assert.equal(ls2.canCallUno, false); assert.deepEqual(ls2.canCatchUno, [1, 2, 3], '抓漏阶段其他座位可抓');

  // +4 质疑前：pending 不含 wasLegal / handAtPlay
  const s2 = rigged(3, {
    hands: [[W4A, R_SKIP, Y1], [G1, G2, G3, G4, G5, G6, G8], [B1, B2, B3, B4, B5, B6, B8]],
    discard: [R7], color: 'R', turnSeat: 0
  });
  const p = must(play(s2, 0, W4A, 'B'), true).state;
  for (let seat = 0; seat < 3; seat++) {
    const v = R.redactFor(p, seat);
    assert.equal(v.phase, 'WD4_PROMPT');
    assert.deepEqual(Object.keys(v.pending).sort(), ['color', 'endsInMs', 'kind', 'offenderSeat', 'prevColor', 'targetSeat']);
    assert.equal(v.pending.color, 'B');
    assert.equal(v.pending.prevColor, 'R');
    assert.equal(v.pending.offenderSeat, 0);
    assert.equal(v.pending.targetSeat, 1);
    const j = jwt(v);
    assert.equal(/"wasLegal"|"handAtPlay"/.test(j), false, '质疑前不得下发 wasLegal / handAtPlay');
  }
  // 质疑后：WD4_REVEALED 公开亮牌（事件与结算）
  const c = must(R.dispatch(p, cmd(p, 1, 'WD4_CHALLENGE'), seeded(1)), true);
  const rev = evs(c, 'WD4_REVEALED')[0];
  assert.equal(rev.wasLegal, false);
  assert.deepEqual(rev.handAtPlay, [R_SKIP, Y1]);
  assert.deepEqual(rev.matchingIds, [R_SKIP]);

  // 小局结束：round.rows 公开所有对手剩牌
  const s3 = rigged(2, { hands: [[R2], [Y1, R_REV]], discard: [R9], color: 'R', turnSeat: 0 });
  const fin = must(play(s3, 0, R2), true).state;
  const vf = R.redactFor(fin, 1);
  assert.equal(vf.phase, 'ROUND_OVER');
  assert.deepEqual(vf.round.rows[0].cards, [Y1, R_REV]);
  assert.equal(vf.you.hand.length, 2);
});
