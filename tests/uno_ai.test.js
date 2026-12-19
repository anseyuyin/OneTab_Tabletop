'use strict';

/**
 * 《UNO · 星灯牌桌》AI 单测：脱敏观察 / 不窥牌 / 三档概率 / 启发式 / +4 质疑 / 整场自对弈
 * 运行：node --test tests/uno_ai.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const GAME_HTML = fs.readFileSync(path.join(ROOT, 'games', 'uno.html'), 'utf8');
const MOD = (() => {
  const blocks = []; const re = /<script[^>]*>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(GAME_HTML))) {
    if (m[1].includes('var UNO_CARDS = (function') || m[1].includes('var UNO_RULES = (function') || m[1].includes('var UNO_AI = (function')) blocks.push(m[1]);
  }
  assert.equal(blocks.length, 3, '应能提取 UNO_CARDS / UNO_RULES / UNO_AI 三块');
  return new Function(blocks.join('\n') + '\nreturn { UNO_CARDS: UNO_CARDS, UNO_RULES: UNO_RULES, UNO_AI: UNO_AI };')();
})();
const C = MOD.UNO_CARDS, R = MOD.UNO_RULES, AI = MOD.UNO_AI;

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function rosterOf(n, levels) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ pid: 'p' + i, name: 'AI' + i, avatar: C.AVATARS[i % 10].id, kind: 'ai', aiLevel: levels ? levels[i] : 'standard' });
  }
  return out;
}
/* 用规则内核造一个真实状态（仅测试用；AI 自己只看 observe 的输出） */
function mkState(seed, n, levels) {
  const rng = seeded(seed);
  const m = R.createMatch({ matchId: 'm_test', roster: rosterOf(n, levels), targetScore: 500, rng });
  assert.equal(m.ok, true);
  return { st: m.state, rng };
}

const FORBIDDEN = ['hands', 'draw', 'wasLegal', 'handAtPlay', 'queued', 'rng', 'uno', 'wd4'];

test('1. observe 脱敏：只含白名单字段；他人手牌 / 牌堆 / wasLegal / handAtPlay / queued / rng 全部不在', () => {
  const { st } = mkState(11, 4);
  for (let seat = 0; seat < 4; seat++) {
    const obs = AI.observe(st, seat);
    assert.ok(obs);
    for (const k of FORBIDDEN) assert.equal(k in obs, false, 'obs 不应有字段 ' + k);
    assert.equal(obs.seat, seat);
    assert.deepEqual(obs.ownHand, st.hands[seat]);
    assert.equal(obs.ownHand.length, 7);
    assert.equal(obs.players.length, 4);
    for (const p of obs.players) {
      assert.deepEqual(Object.keys(p).sort(), ['aiLevel', 'cardCount', 'kind', 'score', 'seat']);
      assert.equal(p.cardCount, 7);
    }
    assert.equal(obs.drawCount, st.draw.length);
    assert.equal(obs.discardCount, st.discard.length);
    assert.deepEqual(obs.discard, st.discard);
    assert.equal(obs.top.id, st.discard[st.discard.length - 1]);
    const json = JSON.stringify(obs);
    assert.ok(!json.includes('"wasLegal"') && !json.includes('"handAtPlay"'));
    assert.ok(json.length < 12000);
  }
  // 不同座位拿到的手牌不同，自己的牌只出现在自己的观察里
  const o0 = AI.observe(st, 0), o1 = AI.observe(st, 1);
  assert.notDeepEqual(o0.ownHand, o1.ownHand);
  assert.equal(o0.legal.playableIds.includes(st.hands[1][0]) && st.hands[1][0] !== st.hands[0][0] && !st.hands[0].includes(st.hands[1][0]), false);
});

test('2. 未见牌池守恒：108 − |自己手牌| − |弃牌| = drawCount + Σ其他 cardCount（多阶段 / 多局抽样）', () => {
  for (const seed of [3, 17, 29]) {
    const { st, rng } = mkState(seed, 5);
    let s = st, guard = 0;
    while (s.phase !== 'ROUND_OVER' && s.phase !== 'MATCH_OVER' && guard++ < 4000) {
      const seat = s.phase === 'WD4_PROMPT' ? s.wd4.targetSeat : (s.phase === 'UNO_WINDOW' ? s.uno.actorSeat : s.turnSeat);
      const obs = AI.observe(s, seat);
      const sumOthers = obs.players.reduce((a, p) => a + (p.seat === seat ? 0 : p.cardCount), 0);
      assert.equal(108 - obs.ownHand.length - obs.discard.length, obs.drawCount + sumOthers, seed + '/' + guard);
      const a = AI.decide(obs, { level: ['rookie', 'standard', 'shark'][guard % 3] }, rng);
      if (a && a.type === 'PLAY' && s.turn && s.hands[seat].length === 2 && AI.shouldPrecall(obs, 'shark', rng)) {
        R.dispatch(s, { type: 'UNO_PRECALL', seat }, rng);
      }
      const r = R.dispatch(s, Object.assign({ seat }, a || { type: 'END_TURN' }), rng);
      if (r.ok) s = r.state;
      else { const t = R.timeout(s, { kind: s.phase === 'WD4_PROMPT' ? 'WD4_AUTO_ACCEPT' : 'UNO_TIMEOUT' }, rng); if (t.ok) s = t.state; }
    }
  }
});

test('3. 不窥牌：同一公开信息、不同隐藏手牌/牌堆顺序 → observe 完全一致，同种子决策一致', () => {
  const base = mkState(41, 3).st;
  const clone = R.cloneState(base);
  // 交换两名对手的整副手牌 + 反转摸牌堆（AI 视角 seat 0 的公开信息不变）
  [clone.hands[1], clone.hands[2]] = [clone.hands[2], clone.hands[1]];
  clone.draw.reverse();
  clone.players[1].name = '改名不影响';
  const o1 = AI.observe(base, 0), o2 = AI.observe(clone, 0);
  assert.deepEqual(o1, o2);
  for (let i = 0; i < 30; i++) {
    const a = AI.decide(o1, { level: 'shark' }, seeded(100 + i));
    const b = AI.decide(o2, { level: 'shark' }, seeded(100 + i));
    assert.deepEqual(a, b);
  }
});

test('4. decide 永不访问禁止字段（Proxy 陷阱）+ 冻结 obs 可正常运行', () => {
  const { st } = mkState(53, 4);
  for (let seat = 0; seat < 4; seat++) {
    const raw = AI.observe(st, seat);
    const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.keys(o).forEach(k => deepFreeze(o[k])); } return o; };
    deepFreeze(raw);
    const touched = [];
    const trapped = new Proxy(raw, {
      get(t, k) { if (typeof k === 'string' && FORBIDDEN.includes(k)) { touched.push(k); throw new Error('touched hidden field ' + k); } return t[k]; },
      has(t, k) { if (typeof k === 'string' && FORBIDDEN.includes(k)) { touched.push(k); throw new Error('has hidden ' + k); } return k in t; }
    });
    for (const lv of ['rookie', 'standard', 'shark', 'master']) {
      const a = AI.decide(trapped, { level: lv }, seeded(7 + seat));
      assert.ok(a === null || typeof a.type === 'string');
    }
    assert.deepEqual(touched, []);
  }
});

test('5. pGuiltyFrom 超几何：数值、边界（C=0、m>U−C、m=0）', () => {
  assert.ok(Math.abs(AI.pGuiltyFrom(10, 3, 2) - 21 / 45) < 1e-12);
  assert.ok(Math.abs(AI.pGuiltyFrom(20, 4, 3) - 560 / 1140) < 1e-12);
  assert.equal(AI.pGuiltyFrom(10, 0, 3), 1);
  assert.equal(AI.pGuiltyFrom(10, 5, 6), 0);
  assert.equal(AI.pGuiltyFrom(10, 3, 0), 0);
  assert.equal(AI.pGuiltyFrom(0, 3, 2), 0);
  // 单调性：m 越小越可能是诈出
  let prev = -1;
  for (let m = 1; m <= 5; m++) { const p = AI.pGuiltyFrom(30, 6, m); assert.ok(p <= prev || prev < 0); prev = p; }
  assert.ok(AI.pGuiltyFrom(30, 6, 1) > AI.pGuiltyFrom(30, 6, 5));
});

/* 构造 +4 质疑面板的观察 */
function wd4Obs(opts) {
  const own = opts.own || [1, 2, 3, 4, 5];
  const disc = opts.disc || [7, 8, 9, 10, 11];
  const N = opts.N || 2;
  const seat = opts.seat == null ? 1 : opts.seat;
  const offender = opts.offenderSeat == null ? 0 : opts.offenderSeat;
  const players = [];
  for (let i = 0; i < N; i++) {
    players.push({ seat: i, cardCount: i === seat ? own.length : (opts.offCardCount != null ? opts.offCardCount : 3), score: 0, kind: 'ai', aiLevel: i === offender ? (opts.offLevel || 'standard') : 'standard' });
  }
  return {
    seat, N, phase: 'WD4_PROMPT', dir: 1, color: 'B', top: { id: 104, color: 'W', kind: 'wild4', value: null },
    drawCount: 90, discardCount: disc.length, players, ownHand: own, hasDrawn: false, drawnCardId: null, preUno: false, mustPickInitialColor: false,
    discard: disc,
    pending: { kind: 'WD4', offenderSeat: offender, targetSeat: seat, color: 'B', prevColor: opts.prev || 'R', endsInMs: 5000 },
    legal: { phase: 'WD4_PROMPT', actorSeat: seat, targetSeat: seat, canAccept: true, canChallenge: true, playableIds: [] }
  };
}

test('6. +4 质疑门槛：新手 0.78 / 标准 0.56 / 高手 0.36；对不会诈出的新手 AI 不质疑', () => {
  // 让 p 落在不同区间：U=108−own−disc，C=27−own红−disc红，m=offCardCount
  const own = [1, 2, 3, 4, 5, 6, 7, 8]; // 全红数字（8 张红） → C 大幅下降
  const disc = [9, 10, 11]; // 红 9..11
  const U = 108 - own.length - disc.length; // 97
  const C = 27 - own.length - disc.length;  // 16
  const pAt = (m) => AI.pGuiltyFrom(U, C, m);
  assert.ok(pAt(1) > 0.78, 'm=1 时 p=' + pAt(1));
  assert.ok(pAt(2) > 0.56 && pAt(2) < 0.78, 'm=2 时 p=' + pAt(2));
  assert.ok(pAt(4) > 0.36 && pAt(4) < 0.56, 'm=4 时 p=' + pAt(4));
  assert.ok(pAt(6) < 0.36, 'm=6 时 p=' + pAt(6));
  const mk = (m) => wd4Obs({ own, disc, offCardCount: m, offLevel: 'standard' });
  // m=1: p>0.78 → 三档都质疑
  for (const lv of ['rookie', 'standard', 'shark']) assert.equal(AI.decideWd4(mk(1), lv, seeded(1)).type, 'WD4_CHALLENGE', lv + ' m=1');
  // m=2: 0.56<p<0.78 → 新手接受，标准 / 高手质疑
  assert.equal(AI.decideWd4(mk(2), 'rookie', seeded(1)).type, 'WD4_ACCEPT');
  assert.equal(AI.decideWd4(mk(2), 'standard', seeded(1)).type, 'WD4_CHALLENGE');
  assert.equal(AI.decideWd4(mk(2), 'shark', seeded(1)).type, 'WD4_CHALLENGE');
  // m=4: 0.36<p<0.56 → 仅高手质疑
  assert.equal(AI.decideWd4(mk(4), 'standard', seeded(1)).type, 'WD4_ACCEPT');
  assert.equal(AI.decideWd4(mk(4), 'shark', seeded(1)).type, 'WD4_CHALLENGE');
  // m=6: p<0.36 → 全部接受
  for (const lv of ['rookie', 'standard', 'shark']) assert.equal(AI.decideWd4(mk(6), lv, seeded(1)).type, 'WD4_ACCEPT');
  // 出牌者是不会诈出的新手 AI → 永远接受（p 视为 0）
  for (const lv of ['rookie', 'standard', 'shark']) assert.equal(AI.decideWd4(wd4Obs({ own, disc, offCardCount: 1, offLevel: 'rookie' }), lv, seeded(1)).type, 'WD4_ACCEPT');
  // 非目标席位 decide 返回 null
  const o = mk(1); o.players.push({ seat: 2, cardCount: 5, score: 0, kind: 'ai', aiLevel: 'shark' }); o.pending.targetSeat = 2; o.N = 3;
  assert.equal(AI.decide(o, { level: 'shark' }, seeded(1)), null);
  // 质疑门槛参数
  assert.deepEqual(['rookie', 'standard', 'shark'].map(AI.challengeThreshold), [0.78, 0.56, 0.36]);
});

test('7. 会喊率 / 抓漏率 / 反应延迟：统计频率符合档位配置（±5%）', () => {
  const rng = seeded(2024);
  const N = 20000;
  const obs2 = { phase: 'TURN', ownHand: [1, 2], mustPickInitialColor: false, preUno: false, hasDrawn: false, drawnCardId: null, seat: 0, legal: {} };
  const windowObs = { phase: 'UNO_WINDOW', pending: { kind: 'UNO', actorSeat: 0, stage: 'catch', endsInMs: 1800 }, seat: 1 };
  const callObs = { phase: 'UNO_WINDOW', pending: { kind: 'UNO', actorSeat: 0, stage: 'call', endsInMs: 1800 }, seat: 1 };
  const rates = {};
  for (const lv of ['rookie', 'standard', 'shark']) {
    let pc = 0, ct = 0;
    for (let i = 0; i < N; i++) { if (AI.shouldPrecall(obs2, lv, rng)) pc++; if (AI.shouldCatch(windowObs, lv, rng)) ct++; }
    rates[lv] = { pc: pc / N, ct: ct / N };
  }
  assert.ok(Math.abs(rates.rookie.pc - 0.55) < 0.02, 'rookie 喊 ' + rates.rookie.pc);
  assert.ok(Math.abs(rates.standard.pc - 0.90) < 0.02);
  assert.equal(rates.shark.pc, 1, '高手必喊');
  assert.ok(Math.abs(rates.rookie.ct - 0.30) < 0.02, 'rookie 抓 ' + rates.rookie.ct);
  assert.ok(Math.abs(rates.standard.ct - 0.70) < 0.02);
  assert.ok(Math.abs(rates.shark.ct - 0.95) < 0.02);
  // 自己忘喊的窗口内不补喊；补喊进度未结束时其他 AI 也不会抢抓
  assert.equal(AI.decide({ phase: 'UNO_WINDOW', pending: { kind: 'UNO', actorSeat: 0, stage: 'call', endsInMs: 900 }, seat: 0, legal: {} }, { level: 'shark' }, rng), null);
  assert.equal(AI.shouldCatch(callObs, 'shark', () => 0), false, '补喊进度中 shouldCatch=false');
  assert.equal(AI.decide(callObs, { level: 'shark' }, () => 0), null, '补喊进度中不抢抓');
  assert.equal(AI.decide(windowObs, { level: 'shark' }, () => 0).type, 'CATCH_UNO', '抓漏阶段才抓');
  // 抓漏延迟区间
  const r2 = seeded(5);
  for (let i = 0; i < 500; i++) {
    const d = AI.catchDelay('rookie', r2); assert.ok(d >= 650 && d <= 1100, 'rookie catch ' + d);
  }
  for (let i = 0; i < 500; i++) { const d = AI.catchDelay('shark', r2); assert.ok(d >= 350 && d <= 700, 'shark catch ' + d); }
  // 思考延迟与节奏倍率
  for (let i = 0; i < 300; i++) assert.ok(AI.thinkDelay('standard', r2) >= 800 && AI.thinkDelay('standard', r2) <= 1300);
  for (let i = 0; i < 300; i++) { const d = AI.thinkDelay('rookie', r2, 0.6); assert.ok(d >= 360 && d <= 600, 'quick ' + d); }
  assert.ok(AI.thinkDelay('shark', () => 0, 0.1) >= 280, '有下限');
});

test('8. 诈出策略：新手从不诈出；标准仅在下家 ≤2 张时约 8%；高手按 EV', () => {
  // 构造 TURN 观察：手里有当前颜色红 + 万能 +4；下家 2 张或 5 张
  function turnObs(nextCount, handLen, color) {
    const own = [1, 2]; // 红 1、红 2（当前颜色红）
    while (own.length < handLen) own.push(30 + own.length); // 黄色数字
    own.push(104); // +4
    const players = [{ seat: 0, cardCount: own.length, score: 0, kind: 'ai', aiLevel: 'standard' }, { seat: 1, cardCount: nextCount, score: 0, kind: 'human', aiLevel: null }];
    return {
      seat: 0, N: 2, phase: 'TURN', dir: 1, color: color || 'R', top: { id: 7, color: 'R', kind: 'number', value: 7 },
      drawCount: 90, discardCount: 10, players, ownHand: own, hasDrawn: false, drawnCardId: null, preUno: false, mustPickInitialColor: false,
      discard: [1, 2, 7], pending: null,
      legal: { phase: 'TURN', actorSeat: 0, turnSeat: 0, canDraw: true, canEndTurn: false, mustPickColor: false, playableIds: [1, 2, 104], plays: [] }
    };
  }
  const rng = seeded(77);
  let bluffRookie = 0, bluffStd = 0, trial = 0;
  for (let i = 0; i < 4000; i++) {
    const o = turnObs(2, 5);
    const a = AI.decide(o, { level: 'rookie' }, rng); if (a && a.type === 'PLAY' && a.cardId === 104) bluffRookie++;
    const b = AI.decide(o, { level: 'standard' }, rng); if (b && b.type === 'PLAY' && b.cardId === 104) bluffStd++; trial++;
  }
  assert.equal(bluffRookie, 0, '新手不诈出');
  const rate = bluffStd / trial;
  assert.ok(rate > 0.03 && rate < 0.14, '标准诈出率≈8% 实际 ' + rate.toFixed(3));
  // 下家 5 张时标准不诈出
  let b5 = 0;
  for (let i = 0; i < 2000; i++) { const a = AI.decide(turnObs(5, 5), { level: 'standard' }, rng); if (a.cardId === 104) b5++; }
  assert.equal(b5, 0);
  // 高手：下家 2 张、手牌 5 张时 EV(诈出) 应超过普通出牌（红 1 / 红 2 分数低）→ 常选 +4
  let sharkBluff = 0;
  for (let i = 0; i < 500; i++) { const a = AI.decide(turnObs(2, 5), { level: 'shark' }, seeded(900 + i)); if (a.cardId === 104) sharkBluff++; }
  assert.ok(sharkBluff > 400, '高手应倾向诈出 ' + sharkBluff);
  // 下家 5 张时高手不诈出
  let shark5 = 0;
  for (let i = 0; i < 500; i++) { const a = AI.decide(turnObs(5, 5), { level: 'shark' }, seeded(900 + i)); if (a.cardId === 104) shark5++; }
  assert.equal(shark5, 0);
  // 手里没有当前颜色牌 → +4 不是诈出，可以正常打出
  const safe = turnObs(3, 3, 'B'); safe.ownHand = [30, 31, 104]; safe.legal.playableIds = [104];
  assert.equal(AI.decide(safe, { level: 'rookie' }, seeded(1)).cardId, 104);
});

test('9. 启发式：能走必走 / 下家剩 1 张优先控制牌 / 留万能 / 下回合可接牌 / 摸到的牌只能打它或结束', () => {
  // 能走必走：手牌 1 张红 1 → 打出清空
  const winObs = {
    seat: 0, N: 3, phase: 'TURN', dir: 1, color: 'R', top: { id: 7, color: 'R', kind: 'number', value: 7 },
    drawCount: 50, discardCount: 10, players: [{ seat: 0, cardCount: 1, score: 0, kind: 'ai', aiLevel: 'standard' }, { seat: 1, cardCount: 3, score: 0, kind: 'ai', aiLevel: 'standard' }, { seat: 2, cardCount: 3, score: 0, kind: 'ai', aiLevel: 'standard' }],
    ownHand: [1], hasDrawn: false, drawnCardId: null, preUno: true, mustPickInitialColor: false, discard: [7], pending: null,
    legal: { phase: 'TURN', actorSeat: 0, turnSeat: 0, canDraw: true, playableIds: [1], plays: [] }
  };
  for (const lv of ['rookie', 'standard', 'shark']) assert.deepEqual(AI.decide(winObs, { level: lv }, seeded(3)), { type: 'PLAY', cardId: 1 });
  // 下家 1 张：标准 / 高手选控制牌（红跳过）而非数字
  const ctrlObs = JSON.parse(JSON.stringify(winObs));
  ctrlObs.ownHand = [1, 2, 19, 100, 30]; ctrlObs.preUno = false;
  ctrlObs.players[0].cardCount = 5; ctrlObs.players[1].cardCount = 1;
  ctrlObs.legal.playableIds = [1, 2, 19, 100];
  const std = AI.decide(ctrlObs, { level: 'standard' }, seeded(1));
  assert.equal(std.cardId, 19, '下家剩 1 张时应优先跳过');
  // 场上有可出牌时不会主动摸牌（标准）
  assert.notEqual(std.type, 'DRAW');
  // 没有任何可出 → 摸牌
  const noPlay = JSON.parse(JSON.stringify(winObs));
  noPlay.ownHand = [30, 31, 32]; noPlay.legal.playableIds = []; noPlay.preUno = false;
  for (const lv of ['rookie', 'standard', 'shark']) assert.deepEqual(AI.decide(noPlay, { level: lv }, seeded(1)), { type: 'DRAW' });
  // 摸到可出的牌：只能打刚摸的牌或结束回合
  const drawn = JSON.parse(JSON.stringify(noPlay));
  drawn.hasDrawn = true; drawn.drawnCardId = 31; drawn.legal.canEndTurn = true; drawn.legal.canDraw = false; drawn.legal.playableIds = [31];
  drawn.ownHand = [30, 31, 32, 33];
  assert.deepEqual(AI.decide(drawn, { level: 'standard' }, seeded(1)), { type: 'PLAY', cardId: 31 });
  // 摸到的牌不可出 → END_TURN
  drawn.legal.playableIds = [];
  assert.deepEqual(AI.decide(drawn, { level: 'standard' }, seeded(1)), { type: 'END_TURN' });
  // 摸到的牌是 +4 且有当前颜色红 → 新手 / 标准默认不诈出（仅这一张可出时直接结束回合），高手可能按 EV 诈出
  const drawnW4 = JSON.parse(JSON.stringify(drawn));
  drawnW4.ownHand = [1, 2, 30, 104]; drawnW4.hasDrawn = true; drawnW4.drawnCardId = 104; drawnW4.legal.playableIds = [104];
  drawnW4.players[0].cardCount = 4; drawnW4.players[1].cardCount = 2;
  assert.equal(AI.decide(drawnW4, { level: 'rookie' }, seeded(0)).type, 'PLAY', '新手能出就出（摸到的 +4 直接打）');
  let stdEnd = 0;
  for (let i = 0; i < 40; i++) if (AI.decide(drawnW4, { level: 'standard' }, seeded(i)).type === 'END_TURN') stdEnd++;
  assert.ok(stdEnd >= 30, '标准摸到诈出 +4 时通常选择结束回合，实际 ' + stdEnd + '/40');
  let sharkBluffDrawn = 0;
  for (let i = 0; i < 40; i++) if (AI.decide(drawnW4, { level: 'shark' }, seeded(i)).type === 'PLAY') sharkBluffDrawn++;
  assert.ok(sharkBluffDrawn >= 30, '高手在下家 2 张时按 EV 诈出，实际 ' + sharkBluffDrawn + '/40');
  // 万能首牌选色：选数量最多的颜色
  const pickObs = JSON.parse(JSON.stringify(winObs));
  pickObs.mustPickInitialColor = true; pickObs.ownHand = [25, 26, 27, 50, 100, 101, 102]; pickObs.preUno = false;
  pickObs.legal.mustPickColor = true; pickObs.legal.playableIds = [];
  const col = AI.decide(pickObs, { level: 'standard' }, seeded(1));
  assert.equal(col.type, 'CHOOSE_INITIAL_COLOR'); assert.equal(col.color, 'Y');
});

test('10. 选色：手牌最多色；并列合法随机；排除打出的牌自身；空手牌也返回合法色', () => {
  const obs = { ownHand: [1, 2, 25, 50, 51, 52, 75, 104], color: 'R' };
  assert.equal(AI.chooseColor(obs, 'rookie', seeded(1)), 'G');
  // 排除即将打出的万能 / +4（不计入任何颜色）
  assert.equal(AI.chooseColor({ ownHand: [104, 104] }, 'standard', seeded(1), 104) !== undefined, true);
  const rng = seeded(9); const set = new Set();
  for (let i = 0; i < 400; i++) set.add(AI.chooseColor({ ownHand: [1, 25, 50, 75] }, 'rookie', rng));
  assert.deepEqual([...set].sort(), ['B', 'G', 'R', 'Y'], '四色并列都应可能被选到');
  const empty = AI.chooseColor({ ownHand: [] }, 'shark', seeded(2));
  assert.ok(['R', 'Y', 'G', 'B'].includes(empty));
});

/* 整场自对弈：全部座位 AI，使用与 HostController 相同的调度规则 */
function selfPlay(seed, n, levels, target) {
  const { st: st0, rng } = mkState(seed, n, levels);
  let st = st0, steps = 0, counts = { plays: 0, draws: 0, catch: 0, challenge: 0, accept: 0, precall: 0, wd4: 0 };
  const levelsOf = levels || Array(n).fill('standard');
  while (st.phase !== 'MATCH_OVER' && steps++ < 30000) {
    if (st.phase === 'TURN') {
      const seat = st.turnSeat, lv = levelsOf[seat];
      const obs = AI.observe(st, seat);
      if (!obs) throw new Error('observe null');
      if (obs.mustPickInitialColor) {
        const a = AI.decide(obs, { level: lv }, rng);
        assert.equal(a.type, 'CHOOSE_INITIAL_COLOR');
        const r = R.dispatch(st, { type: 'CHOOSE_INITIAL_COLOR', seat, color: a.color }, rng);
        assert.equal(r.ok, true, 'choose color failed ' + r.error);
        st = r.state; continue;
      }
      const act = AI.decide(obs, { level: lv }, rng);
      assert.ok(act && act.type, 'TURN 必须给出动作');
      if (act.type === 'PLAY' && obs.ownHand.length === 2 && !obs.preUno && !obs.hasDrawn && AI.shouldPrecall(obs, lv, rng)) {
        const rp = R.dispatch(st, { type: 'UNO_PRECALL', seat }, rng);
        assert.equal(rp.ok, true, 'precall failed ' + rp.error);
        st = rp.state; counts.precall++;
      }
      const r = R.dispatch(st, Object.assign({ seat }, act), rng);
      assert.equal(r.ok, true, 'AI 动作被拒 ' + act.type + ' ' + r.error + ' phase=' + st.phase + ' lv=' + lv);
      if (act.type === 'PLAY') counts.plays++; else if (act.type === 'DRAW') counts.draws++;
      st = r.state;
    } else if (st.phase === 'UNO_WINDOW') {
      let caught = false;
      for (let s = 0; s < n; s++) {
        if (s === st.uno.actorSeat) continue;
        const obs = AI.observe(st, s);
        if (AI.shouldCatch(obs, levelsOf[s], rng)) {
          const r = R.dispatch(st, { type: 'CATCH_UNO', seat: s }, rng);
          assert.equal(r.ok, true, 'catch failed ' + r.error);
          st = r.state; caught = true; counts.catch++; break;
        }
      }
      if (!caught) st = R.timeout(st, { kind: 'UNO_TIMEOUT' }, rng).state;
    } else if (st.phase === 'WD4_PROMPT') {
      const t = st.wd4.targetSeat, obs = AI.observe(st, t);
      const act = AI.decide(obs, { level: levelsOf[t] }, rng);
      assert.ok(act && (act.type === 'WD4_ACCEPT' || act.type === 'WD4_CHALLENGE'));
      const r = R.dispatch(st, Object.assign({ seat: t }, act), rng);
      assert.equal(r.ok, true, 'wd4 failed ' + r.error);
      if (act.type === 'WD4_CHALLENGE') counts.challenge++; else counts.accept++;
      counts.wd4++; st = r.state;
    } else if (st.phase === 'ROUND_OVER') {
      const nr = R.startNextRound(st, rng);
      assert.equal(nr.ok, true, 'startNextRound failed ' + nr.error);
      st = nr.state;
    } else if (st.phase === 'MATCH_OVER') break;
    else throw new Error('unexpected phase ' + st.phase);
  }
  assert.equal(st.phase, 'MATCH_OVER', 'seed ' + seed + ' 应在步数内打完，当前 ' + st.phase);
  assert.equal(R.validateState(st).ok, true, JSON.stringify(R.validateState(st).errors));
  return { st, counts };
}

test('11. 全 AI 整场自对弈：2–10 人 × 多种子打完到整场结算，每一步都合法；动作被真实执行', () => {
  const sizes = [2, 3, 4, 5, 6, 7, 8, 9, 10];
  const totals = { plays: 0, draws: 0, catch: 0, challenge: 0, accept: 0, precall: 0, wd4: 0 };
  for (const n of sizes) {
    const lv = [];
    for (let i = 0; i < n; i++) lv.push(['rookie', 'standard', 'shark'][(i + n) % 3]);
    for (let k = 0; k < 2; k++) {
      const res = selfPlay(1000 + n * 31 + k * 7, n, lv, 200);
      assert.equal(res.st.phase, 'MATCH_OVER');
      for (const key in totals) totals[key] += res.counts[key];
      assert.ok(res.st.players.some(p => p.score >= 200));
    }
  }
  assert.ok(totals.plays > 2000 && totals.draws > 50, '样本量足够');
  assert.ok(totals.catch > 0, '出现过抓漏');
  assert.ok(totals.wd4 > 0 && totals.accept > 0, '出现过 +4 面板与接受');
  assert.ok(totals.precall > 0, '出现过提前喊 UNO');
});

test('12. 相对强弱（软指标）：高手 vs 新手胜率显著；新手 vs 标准明显劣势；决策耗时 P95 < 8ms', () => {
  function duel(lvA, lvB, seedBase, games) {
    let winA = 0;
    for (let g = 0; g < games; g++) {
      const n = 4, levels = [lvA, lvB, lvB, lvA];
      const { st } = mkState(seedBase + g * 13, n, levels);
      // 直接跑完整场：统计整场赢家中 lvA 座位数占比（整场只有唯一赢家）
      let s = st, steps = 0, rng = seeded(seedBase + g * 13 + 1);
      while (s.phase !== 'MATCH_OVER' && steps++ < 20000) {
        if (s.phase === 'TURN') {
          const seat = s.turnSeat, lv = levels[seat]; const obs = AI.observe(s, seat);
          if (obs.mustPickInitialColor) { const a = AI.decide(obs, { level: lv }, rng); s = R.dispatch(s, { type: 'CHOOSE_INITIAL_COLOR', seat, color: a.color }, rng).state; continue; }
          const act = AI.decide(obs, { level: lv }, rng);
          if (act.type === 'PLAY' && obs.ownHand.length === 2 && !obs.preUno && !obs.hasDrawn && AI.shouldPrecall(obs, lv, rng)) { const rp = R.dispatch(s, { type: 'UNO_PRECALL', seat }, rng); if (rp.ok) s = rp.state; }
          s = R.dispatch(s, Object.assign({ seat }, act), rng).state;
        } else if (s.phase === 'UNO_WINDOW') {
          let caught = false;
          for (let q = 0; q < n; q++) if (q !== s.uno.actorSeat && AI.shouldCatch(AI.observe(s, q), levels[q], rng)) { s = R.dispatch(s, { type: 'CATCH_UNO', seat: q }, rng).state; caught = true; break; }
          if (!caught) s = R.timeout(s, { kind: 'UNO_TIMEOUT' }, rng).state;
        } else if (s.phase === 'WD4_PROMPT') {
          const t = s.wd4.targetSeat; const act = AI.decide(AI.observe(s, t), { level: levels[t] }, rng);
          s = R.dispatch(s, Object.assign({ seat: t }, act), rng).state;
        } else if (s.phase === 'ROUND_OVER') s = R.startNextRound(s, rng).state;
      }
      if (s.phase !== 'MATCH_OVER') throw new Error('duel not finished');
      if (levels[s.matchWinnerSeat] === lvA) winA++;
    }
    return winA / games;
  }
  const g = 14;
  const sharkVsRookie = duel('shark', 'rookie', 5000, g);
  assert.ok(sharkVsRookie >= 0.75, '高手对新手（2 高手 vs 2 新手）整场胜率应 ≥ 0.75，实际 ' + sharkVsRookie);
  const stdVsRookie = duel('standard', 'rookie', 6000, g);
  assert.ok(stdVsRookie >= 0.55, '标准对新手动 ≥ 0.55，实际 ' + stdVsRookie);
  const sharkVsStd = duel('shark', 'standard', 7000, g);
  assert.ok(sharkVsStd >= stdVsRookie - 0.35, '高手不弱于标准（信息性）std ' + stdVsRookie + ' shark ' + sharkVsStd);
  // 决策耗时
  const { st } = mkState(88, 6);
  const times = [];
  for (let i = 0; i < 300; i++) {
    const obs = AI.observe(st, 0);
    const t0 = process.hrtime.bigint();
    AI.decide(obs, { level: ['rookie', 'standard', 'shark'][i % 3] }, seeded(i + 1));
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  assert.ok(p95 < 8, 'P95 = ' + p95.toFixed(3) + 'ms');
});
