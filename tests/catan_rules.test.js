'use strict';

/**
 * 《卡坦岛》规则内核测试
 * 运行：node --test tests/catan_rules.test.js
 *
 * 直接读取单文件游戏 games/catan.html 中的数据层与规则内核（不依赖 DOM / Three.js）。
 * 覆盖：拓扑与官方地图、蛇形起始放置、掷骰产出与银行不足、7 的弃牌/移强盗/偷牌、
 *       建造规则、发展卡、交易（银行/港口/玩家间）、最长道路/最大军队、胜利时机、存档校验。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const GAME_PATH = path.join(ROOT, 'games', 'catan.html');
const GAME_HTML = fs.readFileSync(GAME_PATH, 'utf8');

function scriptBlocks(html) {
  const out = [];
  const re = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) if (m[1].trim()) out.push(m[1]);
  return out;
}

function loadApi() {
  const blocks = scriptBlocks(GAME_HTML);
  const idx = blocks.findIndex(b => b.includes('function newGame(') && b.includes('var BEGINNER_TERRAINS'));
  assert.ok(idx >= 0, '规则内核脚本块应存在');
  const ctx = { console, Math, Date, JSON };
  vm.createContext(ctx);
  const bridge = [
    'newGame', 'setupOrderFor', 'setupSeat', 'setupLegalVertices', 'setupLegalEdges', 'setupPlaceSettlement', 'setupPlaceRoad',
    'beginTurn', 'claimVictory', 'endTurn', 'rollDice', 'produceFor', 'doDiscard', 'moveRobber', 'doSteal', 'robberVictims',
    'tradeRate', 'canTradeBank', 'tradeBank', 'offerProblem', 'makeOffer', 'counterOffer', 'acceptTrade', 'rejectTrade',
    'canBuild', 'legalTargets', 'buildRoad', 'buildSettlement', 'buildCity', 'buyDev', 'canPlayDev', 'playDev',
    'placeDevRoad', 'finishDevRoad', 'longestRoadLength', 'updateLongestRoad', 'updateLargestArmy', 'trueScore',
    'publicScore', 'checkVictory', 'validateState', 'stripForSave', 'countBuildings', 'handTotal', 'devTotal',
    'ownedPorts', 'seatHasPort', 'playableDevCount', 'HEXES', 'VERTICES', 'EDGES', 'PORT_SLOTS', 'BOUNDARY_ORDER',
    'BEGINNER_TERRAINS', 'BEGINNER_NUMBERS', 'BEGINNER_PORTS', 'SPIRAL_ORDER', 'RES', 'DEV_TYPES', 'DEV_DECK_DEF',
    'PIECE_LIMIT', 'BUILD_COST', 'TERRAIN', 'PIP_COUNT', 'WIN_REASON_TEXT', 'RES_INFO', 'PLAYER_COLORS', 'BANK_START'
  ];
  vm.runInContext(blocks[idx] + '\n;globalThis.__api = { ' + bridge.join(', ') + ' };', ctx);
  return ctx.__api;
}

const K = loadApi();

/* ---------------- 测试辅助 ---------------- */

function newBeginner(opts) {
  return K.newGame(Object.assign({ count: 4, seed: 424242, mapMode: 'beginner', firstSeat: 0 }, opts || {}));
}

function emptyHand() { return { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 }; }
function J(x) { return JSON.parse(JSON.stringify(x)); }

// 完成全部起始放置（按顺序取第一个合法点/边），返回 { seat, vertex } 记录
function runSetup(st) {
  const placed = [];
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 100) {
    const seat = K.setupSeat(st);
    if (st.setup.stage === 'settlement') {
      const vs = K.setupLegalVertices(st);
      const vid = vs[0];
      assert.equal(K.setupPlaceSettlement(st, vid).ok, true);
      placed.push({ seat, vertex: vid, round: st.setup.round });
    } else {
      const es = K.setupLegalEdges(st);
      assert.equal(K.setupPlaceRoad(st, es[0]).ok, true);
    }
  }
  assert.equal(st.phase, 'turn_start');
  return placed;
}

// 进入某位玩家的行动阶段（完成开局并 beginTurn；按需设置 dice/rolled）
function toAction(st, seat) {
  if (st.phase === 'setup') runSetup(st);
  st.current = seat;
  st.phase = 'turn_start';
  const r = K.beginTurn(st);
  assert.equal(r.ok, true);
  st.phase = 'action';
  st.rolled = true;
  st.turn = Math.max(st.turn, 1);
  return st;
}

// 在指定顶点直接放置建筑（用于构造场景）
function putBuilding(st, vid, seat, type) {
  const old = st.vertices[vid];
  if (old && old.owner === seat) {
    if (old.type === 'settlement' && type === 'city') {
      st.players[seat].pieces.city--;
      st.players[seat].pieces.settlement++;
    }
  } else {
    if (type === 'settlement') st.players[seat].pieces.settlement--;
    else { st.players[seat].pieces.city--; }
  }
  st.vertices[vid] = { owner: seat, type };
}
function putRoad(st, eid, seat) {
  if (st.edges[eid] == null) st.players[seat].pieces.road--;
  st.edges[eid] = seat;
}

// 找一个顶点，其共边相邻顶点集合
function adjacentVertices(vid) { return K.VERTICES[vid].adj.slice(); }

// 找一条从顶点 A 出发、向远离 A 方向延伸的连续边链（长度 n）；avoid 中的顶点不可经过
function chainFrom(startV, n, avoid) {
  const avoidSet = avoid instanceof Set ? avoid : new Set(avoid ? [avoid] : []);
  const usedV = new Set([startV]);
  const edges = [];
  let cur = startV;
  for (let i = 0; i < n; i++) {
    const e = K.VERTICES[cur].edges.find(id => {
      const ed = K.EDGES[id];
      const other = ed.a === cur ? ed.b : ed.a;
      return !usedV.has(other) && !avoidSet.has(other);
    });
    if (e == null) break;
    const ed = K.EDGES[e];
    const other = ed.a === cur ? ed.b : ed.a;
    edges.push(e);
    usedV.add(other);
    cur = other;
  }
  return { edges, vertices: Array.from(usedV) };
}

function resetBoard(st) {
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  st.bank = { wood: 19, brick: 19, wool: 19, grain: 19, ore: 19 };
  st.longestRoadOwner = null; st.largestArmyOwner = null;
}

function findChain(n, used, avoid) {
  used = used || new Set();
  const avoidSet = avoid instanceof Set ? avoid : new Set(avoid ? [avoid] : []);
  for (let s = 0; s < K.VERTICES.length; s++) {
    if (avoidSet.has(s)) continue;
    const c = chainFrom(s, n, avoidSet);
    if (c.edges.length === n && c.edges.every(e => !used.has(e))) return c;
  }
  throw new Error('no chain');
}

// 在 1..600 中找一个种子，使首掷结果满足 pred(d1,d2,sum)（起始放置不消耗随机数）
function findSeed(pred, opts) {
  for (let seed = 1; seed < 600; seed++) {
    const st = newBeginner(Object.assign({ seed }, opts || {}));
    runSetup(st);
    st.current = 0; st.phase = 'turn_start';
    K.beginTurn(st);
    const r = K.rollDice(st);
    if (r.ok && pred(r.d1, r.d2, r.sum)) return { seed, d1: r.d1, d2: r.d2, sum: r.sum };
  }
  throw new Error('no seed found');
}

/* ---------------- 1. 拓扑与官方地图 ---------------- */

test('拓扑：19 地块 / 54 顶点 / 72 边 / 30 外边界 / 9 港口，边长一致', () => {
  assert.equal(K.HEXES.length, 19);
  assert.equal(K.VERTICES.length, 54);
  assert.equal(K.EDGES.length, 72);
  assert.equal(K.BOUNDARY_ORDER.length, 30);
  assert.equal(K.PORT_SLOTS.length, 9);
  for (const e of K.EDGES) {
    const A = K.VERTICES[e.a], B = K.VERTICES[e.b];
    assert.ok(Math.abs(Math.hypot(A.x - B.x, A.z - B.z) - 1) < 1e-9, '边长应为 1');
  }
  for (const v of K.VERTICES) assert.ok(v.hexes.length >= 1 && v.hexes.length <= 3);
  for (const h of K.HEXES) {
    assert.equal(h.verts.length, 6);
    assert.equal(h.edges.length, 6);
    assert.ok(Math.abs(h.z - 1.5 * h.r) < 1e-9);
  }
  // 行数 3-4-5-4-3
  const rows = {};
  for (const h of K.HEXES) rows[h.r] = (rows[h.r] || 0) + 1;
  assert.deepEqual(rows, { '-2': 3, '-1': 4, '0': 5, '1': 4, '2': 3 });
  // 中心地块为沙漠
  const desert = K.HEXES.find(h => h.q === 0 && h.r === 0);
  assert.ok(desert);
});

test('官方新手布局：地形与数字逐格一致，6/8 不相邻', () => {
  const st = newBeginner();
  const expectTerrains = ['mountains', 'pasture', 'forest', 'fields', 'hills', 'pasture', 'hills', 'fields', 'forest', 'desert',
    'forest', 'mountains', 'forest', 'mountains', 'fields', 'pasture', 'hills', 'fields', 'pasture'];
  const expectNumbers = [10, 2, 9, 12, 6, 4, 10, 9, 11, null, 3, 8, 8, 3, 4, 5, 5, 6, 11];
  assert.deepEqual(J(st.hexes.map(h => h.terrain)), expectTerrains);
  assert.deepEqual(J(st.hexes.map(h => h.number)), expectNumbers);
  assert.equal(st.hexes[st.robberHex].terrain, 'desert');
  // 数字片数量
  const cnt = {};
  st.hexes.forEach(h => { if (h.number) cnt[h.number] = (cnt[h.number] || 0) + 1; });
  assert.equal(cnt[2], 1); assert.equal(cnt[12], 1);
  for (const n of [3, 4, 5, 6, 8, 9, 10, 11]) assert.equal(cnt[n], 2);
  assert.equal(cnt[7], undefined);
  // 6 与 8 不相邻
  const reds = new Set();
  st.hexes.forEach((h, i) => { if (h.number === 6 || h.number === 8) reds.add(i); });
  for (const hid of reds) {
    const h = K.HEXES[hid];
    for (const other of reds) {
      if (other === hid) continue;
      const o = K.HEXES[other];
      const dq = h.q - o.q, dr = h.r - o.r;
      assert.ok(!((dq === 0 && Math.abs(dr) === 1) || (dr === 0 && Math.abs(dq) === 1) || (dq + dr === 0 && Math.abs(dq) === 1)), '6/8 不应相邻');
    }
  }
});

test('官方新手布局：9 个港口 4 通用 + 5 专用，专用港口贴合对应地形', () => {
  const st = newBeginner();
  assert.equal(st.ports.length, 9);
  const generic = st.ports.filter(p => p.type === '3:1');
  const specific = st.ports.filter(p => p.type === '2:1');
  assert.equal(generic.length, 4);
  assert.equal(specific.length, 5);
  assert.deepEqual(J(specific.map(p => p.res)).sort(), ['brick', 'grain', 'ore', 'wood', 'wool'].sort());
  // 每个港口占一条外边界边，且 9 个港口互不共用边
  const edges = new Set(st.ports.map(p => p.edge));
  assert.equal(edges.size, 9);
  for (const p of st.ports) assert.equal(K.EDGES[p.edge].hexes.length, 1, '港口必须在海岸边');
});

test('官方随机布局：地形/数字数量正确，沙漠无数字，种子可复现，螺旋顺序覆盖 19 格', () => {
  assert.equal(new Set(K.SPIRAL_ORDER).size, 19);
  const a = K.newGame({ count: 4, seed: 2024, mapMode: 'random' });
  const b = K.newGame({ count: 4, seed: 2024, mapMode: 'random' });
  assert.deepEqual(a.hexes, b.hexes);
  assert.deepEqual(a.ports, b.ports);
  const tc = {};
  a.hexes.forEach(h => tc[h.terrain] = (tc[h.terrain] || 0) + 1);
  assert.deepEqual(tc, { forest: 4, pasture: 4, fields: 4, hills: 3, mountains: 3, desert: 1 });
  const nc = {};
  a.hexes.forEach(h => { if (h.number) nc[h.number] = (nc[h.number] || 0) + 1; });
  assert.equal(nc[2], 1); assert.equal(nc[12], 1);
  for (const n of [3, 4, 5, 6, 8, 9, 10, 11]) assert.equal(nc[n], 2);
  assert.equal(a.hexes.filter(h => h.terrain === 'desert')[0].number, null);
  // 不同种子产生不同布局（极大概率）
  const c = K.newGame({ count: 4, seed: 99999, mapMode: 'random' });
  assert.notDeepEqual(a.hexes.map(h => h.terrain + ':' + h.number), c.hexes.map(h => h.terrain + ':' + h.number));
});

test('初始资源与棋子：3/4 人开局数量正确，系统掷骰决定先手', () => {
  for (const count of [3, 4]) {
    const st = K.newGame({ count, seed: 88 + count, mapMode: 'random', firstRoll: true });
    assert.equal(st.players.length, count);
    assert.ok(st.firstSeat >= 0 && st.firstSeat < count);
    assert.equal(st.setup.order[0], st.firstSeat);
    assert.deepEqual(J(st.setup.order), J(K.setupOrderFor(st.firstSeat, count)));
    assert.equal(st.bank.wood, 19); assert.equal(st.bank.ore, 19);
    assert.equal(st.devDeck.length, 25);
    const dc = {};
    st.devDeck.forEach(c => dc[c] = (dc[c] || 0) + 1);
    assert.deepEqual(J(dc), { knight: 14, vp: 5, road: 2, yop: 2, mono: 2 });
    for (const p of st.players) {
      assert.deepEqual(J(p.pieces), { road: 15, settlement: 5, city: 4 });
      assert.equal(K.handTotal(p), 0);
    }
    assert.equal(K.validateState(st), true);
  }
});

/* ---------------- 2. 起始放置 ---------------- */

test('蛇形起始顺序：4 人从座位 1 开始为 1,2,3,0,0,3,2,1；3 人为 1,2,0,0,2,1', () => {
  assert.deepEqual(J(K.setupOrderFor(1, 4)), [1, 2, 3, 0, 0, 3, 2, 1]);
  assert.deepEqual(J(K.setupOrderFor(0, 4)), [0, 1, 2, 3, 3, 2, 1, 0]);
  assert.deepEqual(J(K.setupOrderFor(1, 3)), [1, 2, 0, 0, 2, 1]);
});

test('起始放置：距离规则、道路必须紧邻刚放的定居点、第一座不给资源、第二座按相邻地形给资源', () => {
  const st = newBeginner({ seed: 7 });
  // 玩家 0 第一座定居点
  const legal = K.setupLegalVertices(st);
  const v1 = legal[0];
  const r1 = K.setupPlaceSettlement(st, v1);
  assert.equal(r1.ok, true);
  // 相邻顶点不可放（距离规则）
  const adj = adjacentVertices(v1);
  const legal2 = K.setupLegalVertices(st);
  // 此时 stage 已变为 road，settlement 候选为空；先验证内核校验拒绝
  assert.deepEqual(J(legal2), []);
  // 道路只能选 v1 相邻的边
  const edges = K.setupLegalEdges(st);
  assert.equal(edges.length, 3);
  assert.equal(K.setupPlaceRoad(st, K.EDGES.find(e => !edges.includes(e.id)).id).ok, false);
  const pr = K.setupPlaceRoad(st, edges[0]);
  assert.equal(pr.ok, true);
  assert.equal(K.handTotal(st.players[0]), 0, '第一座定居点不产起始资源');
  // 玩家 1 的定居点不能放在 v1 的相邻顶点
  const legalP1 = K.setupLegalVertices(st);
  for (const a of adj) assert.ok(!legalP1.includes(a), '相邻顶点应被距离规则排除');
  assert.equal(K.setupPlaceSettlement(st, adj[0]).ok, false);
  // 完成剩余放置
  const placed = [{ seat: 0, vertex: v1 }];
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 100) {
    const seat = K.setupSeat(st);
    if (st.setup.stage === 'settlement') {
      const vs = K.setupLegalVertices(st);
      const vid = vs[vs.length - 1];
      assert.equal(K.setupPlaceSettlement(st, vid).ok, true);
      placed.push({ seat, vertex: vid, round: st.setup.round });
    } else {
      const es = K.setupLegalEdges(st);
      assert.equal(K.setupPlaceRoad(st, es[0]).ok, true);
    }
  }
  assert.equal(st.phase, 'turn_start');
  assert.equal(st.current, 0, '起始玩家第一轮先放、第二轮最后放，随后率先开始回合');
  // 每人恰好 2 定居点 2 道路；起始手牌只来自第二座定居点相邻地形
  for (let s = 0; s < 4; s++) {
    const b = K.countBuildings(st, s);
    assert.equal(b.settlement, 2); assert.equal(b.road, 2);
    const second = placed.filter(x => x.seat === s && x.round === 2)[0];
    const expect = emptyHand();
    for (const hid of K.VERTICES[second.vertex].hexes) {
      const res = K.TERRAIN[st.hexes[hid].terrain].res;
      if (res) expect[res]++;
    }
    assert.deepEqual(J(st.players[s].hand), expect, '起始资源应等于第二座定居点相邻地形各 1 张');
    assert.ok(K.handTotal(st.players[s]) <= 3);
  }
  // 银行与手牌守恒
  for (const r of K.RES) {
    let t = st.bank[r];
    st.players.forEach(p => t += p.hand[r]);
    assert.equal(t, 19);
  }
});

/* ---------------- 3. 掷骰产出 ---------------- */

test('资源产出：定居点 1 张、城市 2 张、同地块多建筑累计、强盗地块不产出、7 不产出', () => {
  const st = newBeginner();
  runSetup(st);
  // 清空盘面与手牌，构造受控场景
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  st.bank = { wood: 19, brick: 19, wool: 19, grain: 19, ore: 19 };
  // 找一块 6 的森林/牧场/麦田地块
  const hid = st.hexes.findIndex(h => h.number === 6 && h.terrain !== 'desert');
  assert.ok(hid >= 0);
  const h = st.hexes[hid];
  const res = K.TERRAIN[h.terrain].res;
  const vs = K.HEXES[hid].verts;
  // 玩家 0 在顶点 0 放城市，玩家 1 在顶点 1 放定居点（相邻但用于测试产出，不检查距离规则）
  putBuilding(st, vs[0], 0, 'city');
  putBuilding(st, vs[1], 1, 'settlement');
  putBuilding(st, vs[2], 0, 'settlement');
  const events = [];
  st.robberHex = 9; // 沙漠
  K.produceFor(st, 6, events);
  // 玩家 0 应得 2 + 1 = 3 张，玩家 1 得 1 张
  assert.equal(st.players[0].hand[res], 3, '城市 2 + 定居点 1 累计');
  assert.equal(st.players[1].hand[res], 1);
  assert.equal(st.bank[res], 19 - 4);
  const prod = events.find(e => e.t === 'PRODUCED');
  assert.ok(prod);
  assert.ok(prod.hexes.includes(hid));
  // 强盗压在该地块：不产出
  st.players[0].hand = emptyHand(); st.players[1].hand = emptyHand();
  st.bank[res] = 19;
  st.robberHex = hid;
  const ev2 = [];
  K.produceFor(st, 6, ev2);
  assert.equal(st.players[0].hand[res], 0);
  assert.equal(st.players[1].hand[res], 0);
  // 其他数字地块若恰好也是 6 会产出，这里只断言被压地块的玩家没有从该地块获得（可能从另一块 6 获得）
  // 直接验证：把另一块 6 也压住前先记录所有 6 地块都无产出
  st.hexes.forEach((hh, i) => { if (hh.number === 6) st.robberHex = i; });
  // 逐个压住不现实；改为把 robberHex 设在唯一 6 地块上：直接构造一个单 6 场景
  st.hexes.forEach(hh => { if (hh.number === 6) hh.number = 2; });
  st.hexes[hid].number = 6;
  st.robberHex = hid;
  const ev3 = [];
  K.produceFor(st, 6, ev3);
  assert.equal(st.players[0].hand[res], 0, '强盗所在地块不产出');
  assert.equal(st.players[1].hand[res], 0);
  const prod3 = ev3.find(e => e.t === 'PRODUCED');
  assert.equal(prod3.gains.length, 0);
  assert.deepEqual(J(prod3.hexes), []);
});

test('银行不足（B4）：多人应得且库存不足 → 该资源本轮全员不发；仅一人应得 → 拿走银行剩余', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  st.hexes.forEach(h => { if (h.number === 8) h.number = 2; });
  const hid = st.hexes.findIndex(h => h.terrain === 'fields');
  st.hexes[hid].number = 8;
  st.robberHex = (hid + 1) % 19;
  const vs = K.HEXES[hid].verts;
  // 两位玩家都应得小麦：银行仅 1 张 → 都不发
  putBuilding(st, vs[0], 0, 'settlement');
  putBuilding(st, vs[1], 1, 'settlement');
  st.bank.grain = 1;
  const ev1 = [];
  K.produceFor(st, 8, ev1);
  assert.equal(st.players[0].hand.grain, 0, '多人应得且不足 → 无人获得');
  assert.equal(st.players[1].hand.grain, 0);
  assert.equal(st.bank.grain, 1);
  assert.ok(ev1.find(e => e.t === 'BANK_SHORT' && e.res === 'grain' && e.mode === 'none'));
  // 仅一名玩家应得：应得 2 张（城市），银行剩 1 张 → 拿走 1 张
  st.vertices = st.vertices.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  putBuilding(st, vs[0], 0, 'city');
  st.bank.grain = 1;
  const ev2 = [];
  K.produceFor(st, 8, ev2);
  assert.equal(st.players[0].hand.grain, 1, '仅一人应得 → 拿走银行剩余全部');
  assert.equal(st.bank.grain, 0);
  const short2 = ev2.find(e => e.t === 'BANK_SHORT' && e.res === 'grain');
  assert.ok(short2 && short2.mode === 'partial' && short2.got === 1 && short2.want === 2);
  // 银行充足时正常发放
  st.players[0].hand = emptyHand();
  st.bank.grain = 5;
  const ev3 = [];
  K.produceFor(st, 8, ev3);
  assert.equal(st.players[0].hand.grain, 2);
  assert.equal(st.bank.grain, 3);
});

/* ---------------- 4. 掷出 7 ---------------- */

test('掷出 7：手牌 > 7（≥8）者弃一半向下取整（含掷骰者），发展卡不计入手牌数，弃牌在移强盗之前', () => {
  const found = findSeed((d1, d2, sum) => sum === 7);
  const st = newBeginner({ seed: found.seed });
  runSetup(st);
  st.players.forEach(p => { p.hand = emptyHand(); });
  // 玩家 0（掷骰者）8 张 → 弃 4；玩家 1 7 张 → 不弃；玩家 2 9 张 → 弃 4；玩家 3 10 张 → 弃 5
  st.players[0].hand = { wood: 8, brick: 0, wool: 0, grain: 0, ore: 0 };
  st.players[1].hand = { wood: 7, brick: 0, wool: 0, grain: 0, ore: 0 };
  st.players[2].hand = { wood: 0, brick: 9, wool: 0, grain: 0, ore: 0 };
  st.players[3].hand = { wood: 0, brick: 0, wool: 10, grain: 0, ore: 0 };
  st.players[0].dev.knight = 2; // 发展卡不计入手牌
  st.players[0].fresh.knight = 2;
  st.devDeck.splice(st.devDeck.indexOf('knight'), 1);
  st.devDeck.splice(st.devDeck.indexOf('knight'), 1);
  st.bank = { wood: 4, brick: 10, wool: 9, grain: 19, ore: 19 };
  st.current = 0; st.phase = 'roll'; st.rolled = false;
  const r = K.rollDice(st);
  assert.equal(r.ok, true);
  assert.equal(r.sum, 7);
  assert.equal(st.phase, 'discard');
  assert.deepEqual(J(st.discardQueue), [0, 2, 3], '从掷骰者起顺时针，仅手牌 ≥8 的玩家');
  assert.equal(st.discardNeed[0], 4);
  assert.equal(st.discardNeed[2], 4);
  assert.equal(st.discardNeed[3], 5);
  assert.equal(st.discardNeed[1], undefined);
  // 数量不对拒绝
  assert.equal(K.doDiscard(st, 0, { wood: 3 }).ok, false);
  assert.equal(K.doDiscard(st, 0, { wood: 5 }).ok, false);
  assert.equal(K.doDiscard(st, 0, { wood: 4 }).ok, true);
  assert.equal(K.handTotal(st.players[0]), 4);
  assert.equal(st.phase, 'discard');
  assert.equal(st.current, 2, '队列中下一位');
  assert.equal(K.doDiscard(st, 2, { brick: 4 }).ok, true);
  assert.equal(st.current, 3);
  assert.equal(K.doDiscard(st, 3, { wool: 5 }).ok, true);
  // 队列结束 → 交回掷骰者移动强盗（弃牌必须先完成）
  assert.equal(st.phase, 'robber');
  assert.equal(st.current, 0);
  assert.equal(K.endTurn(st).ok, false, '未移强盗不能结束回合');
  assert.equal(st.players[1].hand.wood, 7, '7 张不弃牌');
  assert.equal(K.validateState(st), true);
});

test('掷出 7 无人弃牌时直接进入移强盗；强盗不能原地，只能偷 1 名相邻对手 1 张牌', () => {
  const found = findSeed((d1, d2, sum) => sum === 7);
  const st = newBeginner({ seed: found.seed });
  runSetup(st);
  st.players.forEach(p => { p.hand = emptyHand(); });
  st.current = 0; st.phase = 'roll';
  const r = K.rollDice(st);
  assert.equal(r.sum, 7);
  assert.equal(st.phase, 'robber', '无人手牌 ≥8 → 直接移强盗');
  const old = st.robberHex;
  assert.equal(K.moveRobber(st, old).ok, false, '不能原地');
  // 构造新地块相邻的对手建筑与手牌
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.pieces = { road: 15, settlement: 5, city: 4 }; });
  const target = (old + 1) % 19;
  // 目标地块与旧地块不同
  const vs = K.HEXES[target].verts;
  putBuilding(st, vs[0], 1, 'settlement');
  putBuilding(st, vs[1], 2, 'settlement');
  putBuilding(st, vs[2], 0, 'settlement'); // 自己不算偷窃对象
  st.players[1].hand = { wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 };
  st.players[2].hand = { wood: 0, brick: 0, wool: 0, grain: 1, ore: 0 };
  const mv = K.moveRobber(st, target);
  assert.equal(mv.ok, true);
  assert.equal(st.phase, 'steal');
  assert.deepEqual(J(st.stealVictims), [1, 2]);
  assert.equal(K.doSteal(st, 0).ok, false, '不能偷自己');
  assert.equal(K.doSteal(st, 3).ok, false, '不相邻的玩家不能偷');
  const before0 = K.handTotal(st.players[0]), before1 = K.handTotal(st.players[1]);
  const sr = K.doSteal(st, 1);
  assert.equal(sr.ok, true);
  assert.equal(sr.res, 'wood');
  assert.equal(st.players[1].hand.wood, 1);
  assert.equal(st.players[0].hand.wood, 1);
  assert.equal(K.handTotal(st.players[0]), before0 + 1);
  assert.equal(K.handTotal(st.players[1]), before1 - 1);
  assert.equal(st.phase, 'action', '7 处理完回到行动阶段');
  assert.equal(st.stealVictims.length, 0);
  // 只偷 1 张：玩家 2 的牌不受影响
  assert.equal(st.players[2].hand.grain, 1);
});

test('强盗新位置无相邻对手或对手无牌时自动跳过偷牌', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  const target = (st.robberHex + 1) % 19;
  putBuilding(st, K.HEXES[target].verts[0], 1, 'settlement'); // 对手无手牌
  st.current = 0; st.phase = 'robber'; st.afterRobber = 'action'; st.rolled = true; st.roller = 0;
  const mv = K.moveRobber(st, target);
  assert.equal(mv.ok, true);
  assert.equal(st.phase, 'action');
  assert.equal(mv.victims.length, 0);
});

/* ---------------- 5. 建造 ---------------- */

test('建造：费用扣除与银行回收、定居点距离规则与道路连接、道路不能穿过对手建筑', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  st.bank = { wood: 19, brick: 19, wool: 19, grain: 19, ore: 19 };
  toAction(st, 0);
  const p = st.players[0];
  p.hand = { wood: 4, brick: 4, wool: 3, grain: 3, ore: 3 };
  st.bank = { wood: 15, brick: 15, wool: 16, grain: 16, ore: 16 };
  const c = chainFrom(0, 3);
  const [e1, e2, e3] = c.edges;
  const v0 = 0, v1 = K.EDGES[e1].a === v0 ? K.EDGES[e1].b : K.EDGES[e1].a;
  const v2 = K.EDGES[e2].a === v1 ? K.EDGES[e2].b : K.EDGES[e2].a;
  // 没有道路连接时不能建定居点
  assert.equal(K.canBuild(st, 0, 'settlement', v0).reason, 'noRoad');
  // 先建道路：没有连接时不可建
  assert.equal(K.canBuild(st, 0, 'road', e1).reason, 'noConnect');
  // 给玩家 0 在 v0 一个定居点后，e1 可建
  putBuilding(st, v0, 0, 'settlement');
  p.pieces.settlement = 4; // 手动调整库存以保持守恒
  assert.equal(K.canBuild(st, 0, 'road', e1).ok, true);
  const br = K.buildRoad(st, e1);
  assert.equal(br.ok, true);
  assert.equal(st.edges[e1], 0);
  assert.equal(p.hand.wood, 3); assert.equal(p.hand.brick, 3);
  assert.equal(st.bank.wood, 16); assert.equal(st.bank.brick, 16);
  assert.equal(p.pieces.road, 14);
  // 顺着道路继续建 e2、e3
  assert.equal(K.buildRoad(st, e2).ok, true);
  assert.equal(K.buildRoad(st, e3).ok, true);
  // 距离规则：v1 紧邻 v0 的定居点 → 不能建
  assert.equal(K.canBuild(st, 0, 'settlement', v1).reason, 'adjacent');
  // v2 与 v0 不相邻，且与己方道路（e1/e2）相连 → 可建定居点
  assert.equal(K.canBuild(st, 0, 'settlement', v2).ok, true);
  const bs = K.buildSettlement(st, v2);
  assert.equal(bs.ok, true);
  assert.equal(st.vertices[v2].type, 'settlement');
  assert.equal(p.hand.wood, 0); assert.equal(p.hand.brick, 0);
  assert.equal(p.hand.wool, 2); assert.equal(p.hand.grain, 2);
  // 资源不足时给出 missing
  p.hand = { wood: 1, brick: 0, wool: 1, grain: 1, ore: 1 };
  const cb = K.canBuild(st, 0, 'settlement', 5);
  assert.equal(cb.ok, false);
  assert.ok(cb.reason === 'cost' || cb.reason === 'noRoad' || cb.reason === 'adjacent');
  // 道路不能穿过对手建筑：在 e 的另一端放对手定居点
  const st2 = newBeginner();
  runSetup(st2);
  st2.vertices = st2.vertices.map(() => null);
  st2.edges = st2.edges.map(() => null);
  st2.players.forEach(q => { q.hand = emptyHand(); q.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st2, 0);
  const A = 0, B = K.EDGES[0].a === A ? K.EDGES[0].b : K.EDGES[0].a;
  putBuilding(st2, A, 0, 'settlement');
  putBuilding(st2, B, 1, 'settlement');
  st2.players[0].pieces.settlement = 4; st2.players[1].pieces.settlement = 4;
  st2.players[0].hand = { wood: 5, brick: 5, wool: 0, grain: 0, ore: 0 };
  assert.equal(K.canBuild(st2, 0, 'road', 0).reason, 'blocked', '不能穿过/连接到对手建筑');
  assert.equal(K.buildRoad(st2, 0).ok, false);
});

test('城市：只能升级己方定居点，定居点棋子回收，费用小麦 2 矿石 3，棋子用完禁用', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st, 0);
  const p = st.players[0];
  p.hand = { wood: 0, brick: 0, wool: 0, grain: 2, ore: 3 };
  putBuilding(st, 10, 1, 'settlement'); // 对手定居点
  st.players[1].pieces.settlement = 4;
  assert.equal(K.canBuild(st, 0, 'city', 10).reason, 'notOwn');
  putBuilding(st, 20, 0, 'settlement');
  p.pieces.settlement = 4;
  const r = K.buildCity(st, 20);
  assert.equal(r.ok, true);
  assert.equal(st.vertices[20].type, 'city');
  assert.equal(st.vertices[20].owner, 0);
  assert.equal(p.pieces.city, 3);
  assert.equal(p.pieces.settlement, 5, '定居点棋子收回库存');
  assert.equal(p.hand.grain, 0); assert.equal(p.hand.ore, 0);
  assert.equal(K.trueScore(st, 0), 2, '城市 2 分');
  // 城市不能再升级
  assert.equal(K.canBuild(st, 0, 'city', 20).reason, 'alreadyCity');
  // 棋子用完
  p.pieces.city = 0;
  putBuilding(st, 30, 0, 'settlement');
  p.pieces.settlement = 4;
  p.hand = { wood: 0, brick: 0, wool: 0, grain: 5, ore: 5 };
  assert.equal(K.canBuild(st, 0, 'city', 30).reason, 'piece');
});

/* ---------------- 6. 最长道路 ---------------- */

test('最长道路：≥5 条连续道路取得；对手建筑截断；自己建筑不截断；平手持有者保留；被严格超过才易手', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  st.longestRoadOwner = null;
  // 玩家 0 修 5 条直线道路
  const c = findChain(5);
  assert.equal(c.edges.length, 5);
  c.edges.forEach(e => putRoad(st, e, 0));
  assert.equal(K.longestRoadLength(st, 0), 5);
  const ev = [];
  K.updateLongestRoad(st, ev);
  assert.equal(st.longestRoadOwner, 0, '5 条连续道路取得最长道路');
  assert.equal(K.trueScore(st, 0), 2);
  // 自己建筑不截断
  putBuilding(st, c.vertices[2], 0, 'settlement');
  assert.equal(K.longestRoadLength(st, 0), 5);
  // 对手建筑截断：在中间顶点放对手定居点 → 分裂为 2 与 3
  putBuilding(st, c.vertices[2], 1, 'settlement');
  assert.equal(K.longestRoadLength(st, 0), 3, '对手建筑截断后最长段为 3');
  K.updateLongestRoad(st, []);
  assert.equal(st.longestRoadOwner, null, '不再满足 5 条 → 无人持有');
  // 恢复：移除对手建筑
  st.vertices[c.vertices[2]] = null;
  st.players[1].pieces.settlement++;
  K.updateLongestRoad(st, []);
  assert.equal(st.longestRoadOwner, 0);
  // 玩家 1 也修 5 条：平手时持有者保留（避开玩家 0 建筑所在顶点）
  const c2 = findChain(5, new Set(c.edges), new Set([c.vertices[2]]));
  assert.equal(c2.edges.length, 5);
  c2.edges.forEach(e => putRoad(st, e, 1));
  assert.equal(K.longestRoadLength(st, 1), 5);
  K.updateLongestRoad(st, []);
  assert.equal(st.longestRoadOwner, 0, '并列最长时持有者保留');
  // 玩家 1 修到 6 条 → 严格超过，易手
  const endV = c2.vertices[c2.vertices.length - 1];
  const extE = K.VERTICES[endV].edges.find(id => st.edges[id] == null);
  assert.ok(extE != null);
  putRoad(st, extE, 1);
  assert.equal(K.longestRoadLength(st, 1), 6);
  K.updateLongestRoad(st, []);
  assert.equal(st.longestRoadOwner, 1, '严格超过后易手');
  assert.equal(K.trueScore(st, 0), 0);
  assert.equal(K.trueScore(st, 1), 2);
  // 环形成环 6 条也算 6（官方 FAQ 22）：构造围绕一块地的 6 条边
  const st2 = newBeginner();
  runSetup(st2);
  st2.vertices = st2.vertices.map(() => null);
  st2.edges = st2.edges.map(() => null);
  st2.players.forEach(p => { p.pieces = { road: 15, settlement: 5, city: 4 }; });
  const ringEdges = K.HEXES[9].edges; // 中心地块的 6 条边
  ringEdges.forEach(e => putRoad(st2, e, 0));
  assert.equal(K.longestRoadLength(st2, 0), 6, '六条路绕一块地一圈 = 6 条');
});

/* ---------------- 7. 最大军队 ---------------- */

test('最大军队：只算已打出的骑士；首个 3 张取得；平手保留；严格多于才易手', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.dev = { knight: 0, vp: 0, road: 0, yop: 0, mono: 0 }; p.fresh = { knight: 0, vp: 0, road: 0, yop: 0, mono: 0 }; p.knightsPlayed = 0; p.played = { knight: 0, road: 0, yop: 0, mono: 0 }; });
  st.devDeck = [];
  for (let i = 0; i < 6; i++) st.devDeck.push('knight');
  // 玩家 0 手里有 3 张骑士但未打出：不算
  st.players[0].dev.knight = 3;
  st.players[0].knightsPlayed = 0;
  const ev = [];
  K.updateLargestArmy(st, ev);
  assert.equal(st.largestArmyOwner, null, '未打出的骑士不算');
  // 玩家 0 依次打出 3 张骑士（直接调用 playDev，逐回合重置 devPlayedThisTurn）
  toAction(st, 0);
  st.players[0].dev.knight = 3; st.players[0].fresh.knight = 0;
  st.phase = 'action';
  for (let i = 0; i < 3; i++) {
    st.devPlayedThisTurn = false;
    st.robberHex = 9; st.phase = 'action'; st.rolled = true; st.current = 0;
    const r = K.playDev(st, 'knight');
    assert.equal(r.ok, true);
    // 跳过强盗/偷牌阶段
    st.phase = 'action'; st.stealVictims = [];
  }
  assert.equal(st.players[0].knightsPlayed, 3);
  assert.equal(st.largestArmyOwner, 0, '首个 3 张骑士取得最大军队');
  // 玩家 1 打出 3 张：平手保留
  st.current = 1; st.players[1].dev.knight = 4; st.players[1].fresh.knight = 0;
  for (let i = 0; i < 3; i++) {
    st.devPlayedThisTurn = false; st.phase = 'action'; st.rolled = true; st.current = 1;
    assert.equal(K.playDev(st, 'knight').ok, true);
    st.phase = 'action'; st.stealVictims = [];
  }
  assert.equal(st.players[1].knightsPlayed, 3);
  assert.equal(st.largestArmyOwner, 0, '平手时持有者保留');
  // 玩家 1 第 4 张 → 易手
  st.devPlayedThisTurn = false; st.phase = 'action'; st.rolled = true; st.current = 1;
  assert.equal(K.playDev(st, 'knight').ok, true);
  assert.equal(st.largestArmyOwner, 1, '严格多于后易手');
  assert.equal(K.trueScore(st, 1), 2);
  assert.equal(K.trueScore(st, 0), 0);
});

/* ---------------- 8. 发展卡 ---------------- */

test('发展卡：当回合购买不能打出（VP 获胜例外）、每回合限 1 张、牌堆抽完不能买', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  toAction(st, 0);
  const p = st.players[0];
  p.hand = { wood: 0, brick: 0, wool: 5, grain: 5, ore: 5 };
  st.bank = { wood: 19, brick: 19, wool: 14, grain: 14, ore: 14 };
  // 构造牌堆顶为骑士
  st.devDeck = ['vp', 'yop', 'mono', 'road', 'knight']; // 末尾为牌堆顶
  const r = K.buyDev(st);
  assert.equal(r.ok, true);
  assert.equal(r.card, 'knight');
  assert.equal(p.dev.knight, 1);
  assert.equal(p.fresh.knight, 1);
  assert.equal(K.playableDevCount(st, 0, 'knight'), 0);
  const pr = K.playDev(st, 'knight');
  assert.equal(pr.ok, false);
  assert.equal(pr.reason, 'fresh', '当回合买的发展卡不能打出');
  assert.equal(p.hand.wool, 4); assert.equal(p.hand.grain, 4); assert.equal(p.hand.ore, 4);
  // 下一回合重置 fresh 后可打
  st.phase = 'action';
  assert.equal(K.endTurn(st).ok, true);
  st.current = 0; st.phase = 'turn_start';
  const bt = K.beginTurn(st);
  assert.equal(bt.ok, true);
  assert.equal(p.fresh.knight, 0);
  assert.equal(K.playableDevCount(st, 0, 'knight'), 1);
  assert.equal(K.canPlayDev(st, 0, 'knight').ok, true);
  // 每回合限 1 张：打出后不能再打第二张
  p.dev.yop = 1;
  st.phase = 'roll'; st.rolled = false;
  const pk = K.playDev(st, 'knight');
  assert.equal(pk.ok, true);
  assert.equal(st.phase, 'robber');
  assert.equal(st.afterRobber, 'roll', '掷骰前打骑士后仍要回到掷骰');
  // 跳过强盗
  st.phase = 'roll';
  const py = K.playDev(st, 'yop', { wood: 1, brick: 1 });
  assert.equal(py.ok, false);
  assert.equal(py.reason, 'used', '本回合已出过 1 张发展卡');
  // 牌堆空不能买
  st.devDeck = [];
  st.phase = 'action';
  assert.equal(K.canBuild(st, 0, 'dev', -1).reason, 'deck');
  // VP 卡购买当回合达到 10 分立即获胜
  const st2 = newBeginner();
  runSetup(st2);
  st2.vertices = st2.vertices.map(() => null);
  st2.edges = st2.edges.map(() => null);
  st2.players.forEach(q => { q.hand = emptyHand(); q.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st2, 0);
  const q0 = st2.players[0];
  // 放 4 座城市 = 8 分 + 1 张胜利点卡 = 9 分；再买一张 VP = 10 分
  q0.hand = { wood: 0, brick: 0, wool: 2, grain: 2, ore: 1 };
  st2.bank = { wood: 19, brick: 19, wool: 17, grain: 17, ore: 18 };
  for (const v of [0, 10, 20, 30]) putBuilding(st2, v, 0, 'city');
  q0.pieces.city = 0;
  q0.dev.vp = 1;
  st2.devDeck = ['knight', 'vp'];
  assert.equal(K.trueScore(st2, 0), 9);
  const buy = K.buyDev(st2);
  assert.equal(buy.ok, true);
  assert.equal(buy.card, 'vp');
  assert.equal(st2.phase, 'gameover', '买到的胜利点卡凑满 10 分可立即揭示获胜');
  assert.equal(st2.winner, 0);
  assert.equal(st2.winReason, 'vp');
  assert.equal(st2.players[0].revealedVp, 2);
  assert.ok(buy.events.find(e => e.t === 'GAME_OVER' && e.winner === 0));
});

test('道路建设：免费放 2 条道路、不扣资源；能放几条放几条；可提前完成', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st, 0);
  const p = st.players[0];
  p.dev.road = 1;
  const c = chainFrom(0, 2);
  putBuilding(st, 0, 0, 'settlement');
  p.pieces.settlement = 4;
  const r = K.playDev(st, 'road');
  assert.equal(r.ok, true);
  assert.equal(st.phase, 'dev_road');
  assert.equal(st.devRoadLeft, 2);
  assert.equal(p.played.road, 1);
  assert.equal(p.dev.road, 0);
  // 不可放在不连接的位置
  const far = K.EDGES.find(e => !K.VERTICES[0].edges.includes(e.id) && e.id !== c.edges[0]);
  assert.equal(K.placeDevRoad(st, far.id).ok, false);
  assert.equal(K.placeDevRoad(st, c.edges[0]).ok, true);
  assert.equal(st.edges[c.edges[0]], 0);
  assert.equal(st.devRoadLeft, 1);
  assert.equal(K.handTotal(p), 0, '免费道路不扣资源');
  // 第二条
  const c2 = chainFrom(K.EDGES[c.edges[0]].a === 0 ? K.EDGES[c.edges[0]].b : K.EDGES[c.edges[0]].a, 1);
  // 找一条与现有道路相连的空边
  const nextEdge = K.VERTICES[0].edges.find(e => st.edges[e] == null);
  assert.ok(nextEdge != null);
  assert.equal(K.placeDevRoad(st, nextEdge).ok, true);
  assert.equal(st.devRoadLeft, 0);
  assert.equal(st.phase, 'action', '2 条放完回到行动阶段');
  assert.equal(K.countBuildings(st, 0).road, 2);
  // 提前完成：剩 1 次也作废
  st.devPlayedThisTurn = false; st.phase = 'action'; st.rolled = true; st.current = 0;
  p.dev.road = 1;
  const r2 = K.playDev(st, 'road');
  assert.equal(r2.ok, true);
  assert.equal(st.phase, 'dev_road');
  const e3 = K.VERTICES[0].edges.find(e => st.edges[e] == null);
  assert.equal(K.placeDevRoad(st, e3).ok, true);
  assert.equal(st.devRoadLeft, 1);
  assert.equal(K.finishDevRoad(st).ok, true);
  assert.equal(st.phase, 'action');
  assert.equal(st.devRoadLeft, 0);
});

test('丰年与垄断：丰年受银行库存限制；垄断收走其他所有玩家该种资源全部', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st, 0);
  const p = st.players[0];
  p.dev.yop = 1; p.dev.mono = 1;
  st.bank = { wood: 1, brick: 0, wool: 10, grain: 10, ore: 10 };
  assert.equal(K.playDev(st, 'yop', { wood: 2 }).ok, false, '超过银行库存');
  assert.equal(K.playDev(st, 'yop', { brick: 1, wool: 1 }).ok, false, '银行没有砖块');
  assert.equal(p.dev.yop, 1, '失败不消耗卡牌');
  assert.equal(K.playDev(st, 'yop', { wood: 1, wool: 1 }).ok, true);
  assert.equal(p.hand.wood, 1); assert.equal(p.hand.wool, 1);
  assert.equal(st.bank.wood, 0); assert.equal(st.bank.wool, 9);
  assert.equal(p.played.yop, 1);
  // 垄断
  st.devPlayedThisTurn = false; st.phase = 'action'; st.rolled = true; st.current = 0;
  st.players[1].hand = { wood: 0, brick: 0, wool: 3, grain: 0, ore: 0 };
  st.players[2].hand = { wood: 0, brick: 0, wool: 0, grain: 2, ore: 0 };
  st.players[3].hand = { wood: 0, brick: 0, wool: 5, grain: 0, ore: 0 };
  const before = p.hand.wool;
  const r = K.playDev(st, 'mono', { res: 'wool' });
  assert.equal(r.ok, true);
  assert.equal(p.hand.wool, before + 8);
  assert.equal(st.players[1].hand.wool, 0);
  assert.equal(st.players[3].hand.wool, 0);
  assert.equal(st.players[2].hand.grain, 2, '只收指定资源');
  assert.equal(p.played.mono, 1);
  const res = r.events.find(e => e.t === 'DEV_RESOLVED' && e.card === 'mono');
  assert.deepEqual(J(res.gains.map(g => g.n)), [3, 0, 5]);
});

/* ---------------- 9. 交易 ---------------- */

test('银行交易 4:1；港口 3:1 与专用 2:1 需在港口端点有己方建筑；不能同种互换；银行无货不能换入', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st, 0);
  const p = st.players[0];
  p.hand = { wood: 9, brick: 0, wool: 0, grain: 0, ore: 0 };
  st.bank = { wood: 10, brick: 19, wool: 19, grain: 19, ore: 19 };
  assert.equal(K.tradeRate(st, 0, 'wood'), 4, '无港口 4:1');
  assert.equal(K.canTradeBank(st, 'wood', 'wood').reason, 'same');
  assert.equal(K.tradeBank(st, 'wood', 'brick').ok, true);
  assert.equal(p.hand.wood, 5); assert.equal(p.hand.brick, 1);
  assert.equal(st.bank.wood, 19 - 9 + 4);
  // 银行没有矿石时不能换入
  st.bank.ore = 0;
  assert.equal(K.canTradeBank(st, 'wood', 'ore').reason, 'bank');
  st.bank.ore = 19;
  // 通用 3:1 港口
  const port3 = st.ports.find(q => q.type === '3:1');
  const pe = K.EDGES[port3.edge];
  putBuilding(st, pe.a, 0, 'settlement');
  p.pieces.settlement = 4;
  assert.equal(K.tradeRate(st, 0, 'wood'), 3, '通用 3:1');
  assert.equal(K.tradeRate(st, 0, 'wool'), 3);
  // 专用 2:1 港口：需要该资源且在该港口端点有建筑
  const portWool = st.ports.find(q => q.type === '2:1' && q.res === 'wool');
  const we = K.EDGES[portWool.edge];
  putBuilding(st, we.b, 0, 'settlement');
  p.pieces.settlement = 3;
  assert.equal(K.tradeRate(st, 0, 'wool'), 2, '专用羊毛 2:1');
  assert.equal(K.tradeRate(st, 0, 'wood'), 3, '其他资源仍用通用 3:1');
  // 对手在港口端点有建筑不影响我的汇率；未占港口则无专用汇率
  assert.equal(K.tradeRate(st, 1, 'wool'), 4);
  p.hand.wool = 2; p.hand.grain = 0;
  st.bank.wool = 17; st.bank.grain = 19;
  assert.equal(K.tradeBank(st, 'wool', 'grain').ok, true);
  assert.equal(p.hand.wool, 0); assert.equal(p.hand.grain, 1);
  assert.equal(st.bank.wool, 19 - 2 + 2);
  // 拥有港口 = 端点有定居点或城市
  const pe2 = K.EDGES[port3.edge];
  st.vertices[pe2.a] = null; st.vertices[pe2.b] = null;
  p.pieces.settlement += 2;
  assert.equal(K.tradeRate(st, 0, 'wood'), 4, '失去港口端点建筑后回到 4:1');
});

test('玩家间交易：报价校验（不能赠送/同种/超额）、当前玩家必须参与、接受时原子校验与交换、还价方向翻转', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; });
  toAction(st, 0);
  const A = st.players[0], B = st.players[1], C = st.players[2];
  A.hand = { wood: 2, brick: 1, wool: 1, grain: 0, ore: 0 };
  B.hand = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 };
  C.hand = { wood: 0, brick: 0, wool: 0, grain: 2, ore: 0 };
  // 不能赠送
  assert.equal(K.makeOffer(st, 1, { wood: 0 }, { ore: 1 }).reason, 'empty');
  assert.equal(K.makeOffer(st, 1, { wood: 1 }, {}).reason, 'empty');
  // 不能同种互换
  assert.equal(K.makeOffer(st, 1, { wood: 1 }, { wood: 1 }).reason, 'same');
  // 超出自己持有
  assert.equal(K.makeOffer(st, 1, { wood: 3 }, { ore: 1 }).reason, 'short');
  // 对象必须是其他玩家
  assert.equal(K.makeOffer(st, 0, { wood: 1 }, { ore: 1 }).reason, 'target');
  // 合法报价
  const mo = K.makeOffer(st, 1, { wood: 2, wool: 1 }, { ore: 1 });
  assert.equal(mo.ok, true);
  assert.equal(st.trade.from, 0); assert.equal(st.trade.to, 1);
  // 还价：B 方向翻转（B 给出 1 矿石，向 A 要 1 木材）
  assert.equal(K.counterOffer(st, { ore: 2 }, { wood: 1 }).reason, 'short', '还价不能超出还价者持有');
  const co = K.counterOffer(st, { ore: 1 }, { wood: 1 });
  assert.equal(co.ok, true);
  assert.equal(st.trade.from, 1); assert.equal(st.trade.to, 0);
  assert.equal(st.trade.rounds, 1);
  // 接受：A 是当前玩家，设备留在 A；交换原子完成
  const acc = K.acceptTrade(st);
  assert.equal(acc.ok, true);
  assert.equal(A.hand.wood, 1); assert.equal(A.hand.ore, 1);
  assert.equal(B.hand.ore, 0); assert.equal(B.hand.wood, 1);
  assert.equal(st.trade, null);
  assert.equal(K.handTotal(A) + K.handTotal(B), 5, '交易守恒');
  // 对方手牌不足时接受失败并作废
  A.hand = { wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 };
  B.hand = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
  const mo2 = K.makeOffer(st, 1, { wood: 1 }, { ore: 1 });
  assert.equal(mo2.ok, true);
  const acc2 = K.acceptTrade(st);
  assert.equal(acc2.ok, false);
  assert.equal(acc2.reason, 'insufficient');
  assert.equal(st.trade, null);
  assert.equal(A.hand.wood, 2, '失败不改变手牌');
  // 非行动阶段不能发起交易
  st.phase = 'roll';
  assert.equal(K.makeOffer(st, 1, { wood: 1 }, { ore: 1 }).reason, 'phase');
});

/* ---------------- 10. 回合流程与胜利 ---------------- */

test('回合流程：turn_start → beginTurn → roll → action → endTurn 交接下一位', () => {
  const st = newBeginner({ firstSeat: 2 });
  runSetup(st);
  assert.equal(st.current, 2);
  assert.equal(st.phase, 'turn_start');
  assert.equal(K.rollDice(st).ok, false, '回合开始不能直接掷骰');
  const bt = K.beginTurn(st);
  assert.equal(bt.ok, true);
  assert.equal(st.turn, 1);
  assert.equal(st.phase, 'roll');
  const r = K.rollDice(st);
  assert.equal(r.ok, true);
  assert.equal(st.diceHistory.length, 1);
  assert.equal(st.diceHistory[0].turn, 1);
  if (r.sum === 7) {
    while (st.phase === 'discard') {
      const s = st.current, need = st.discardNeed[s];
      const cards = {}; let left = need;
      for (const res of K.RES) { const n = Math.min(left, st.players[s].hand[res]); if (n) { cards[res] = n; left -= n; } }
      assert.equal(K.doDiscard(st, s, cards).ok, true);
    }
    if (st.phase === 'robber') {
      const t = (st.robberHex + 1) % 19;
      K.moveRobber(st, t);
      if (st.phase === 'steal') K.doSteal(st, st.stealVictims[0]);
    }
  }
  assert.equal(st.phase, 'action');
  assert.equal(st.rolled, true);
  const et = K.endTurn(st);
  assert.equal(et.ok, true);
  assert.equal(st.current, 3);
  assert.equal(st.phase, 'turn_start');
  assert.equal(K.endTurn(st).ok, false, '交接阶段不能重复结束回合');
});

test('胜利：只能在自己回合获胜；他人回合达到 10 分标记 claimReady，自己回合开始宣布胜利', () => {
  const st = newBeginner();
  runSetup(st);
  st.vertices = st.vertices.map(() => null);
  st.edges = st.edges.map(() => null);
  st.players.forEach(p => { p.hand = emptyHand(); p.pieces = { road: 15, settlement: 5, city: 4 }; p.dev.vp = 0; });
  // 玩家 1 有 4 座城市 + 1 张胜利点卡 = 9 分；玩家 0 行动
  for (const v of [0, 10, 20, 30]) putBuilding(st, v, 1, 'city');
  st.players[1].pieces.city = 0;
  st.players[1].dev.vp = 1;
  assert.equal(K.trueScore(st, 1), 9);
  assert.equal(K.publicScore(st, 1), 8, '未揭示的胜利点卡不计入公开分');
  toAction(st, 0);
  // 玩家 0 建造定居点（第 1 座 → 1 分），不影响玩家 1
  st.players[0].hand = { wood: 1, brick: 1, wool: 1, grain: 1, ore: 0 };
  // 给玩家 0 一条路以便建定居点
  putRoad(st, K.VERTICES[40].edges[0], 0);
  st.players[0].pieces.road = 14;
  const v40 = 40;
  // 确保 v40 不相邻任何建筑
  const vFree = K.VERTICES.findIndex((vv, i) => !st.vertices[i] && vv.adj.every(a => !st.vertices[a]) && K.VERTICES[i].edges.some(e => st.edges[e] === 0));
  assert.ok(vFree >= 0);
  const bs = K.buildSettlement(st, vFree);
  assert.equal(bs.ok, true);
  assert.equal(st.phase, 'action');
  // 玩家 0 结束回合 → 轮到玩家 1（已有 9 分）
  assert.equal(K.endTurn(st).ok, true);
  st.current = 1; st.phase = 'turn_start';
  // 让玩家 1 的第 4 张胜利点卡凑到 10 分：直接设置 dev.vp = 2 → 10 分，beginTurn 进入 claim
  st.players[1].dev.vp = 2;
  assert.equal(K.trueScore(st, 1), 10);
  const bt = K.beginTurn(st);
  assert.equal(bt.ok, true);
  assert.equal(st.phase, 'claim', '回合开始已满 10 分 → 直接宣布胜利，不必掷骰');
  assert.equal(K.rollDice(st).ok, false);
  const cv = K.claimVictory(st);
  assert.equal(cv.ok, true);
  assert.equal(st.phase, 'gameover');
  assert.equal(st.winner, 1);
  assert.equal(st.winReason, 'claim');
  assert.equal(st.players[1].revealedVp, 2, '胜利时揭示所有胜利点卡');
  assert.ok(cv.events.find(e => e.t === 'GAME_OVER' && e.winner === 1));
});

test('他人回合因最长道路转移达到 10 分：标记 claimReady，不立即结束游戏；轮到自己回合开始才宣布胜利', () => {
  const st = newBeginner();
  runSetup(st);
  resetBoard(st);
  st.players.forEach(p => { p.dev.vp = 0; });
  // 玩家 1：4 座城市（8 分）+ 1 张胜利点卡 = 9 分
  for (const v of [0, 10, 20, 30]) putBuilding(st, v, 1, 'city');
  st.players[1].pieces.city = 0;
  st.players[1].dev.vp = 1;
  assert.equal(K.trueScore(st, 1), 9);
  // 玩家 0 先修 5 条路并持有最长道路（+2 分）；玩家 1 也修 5 条（并列，持有者保留）
  const c0 = findChain(5);
  c0.edges.forEach(e => putRoad(st, e, 0));
  const ev0 = [];
  K.updateLongestRoad(st, ev0);
  assert.equal(st.longestRoadOwner, 0, '玩家 0 先达成 5 条并持有最长道路');
  const c1 = findChain(5, new Set(c0.edges));
  c1.edges.forEach(e => putRoad(st, e, 1));
  K.updateLongestRoad(st, []);
  assert.equal(st.longestRoadOwner, 0, '玩家 1 并列最长，持有者保留');
  assert.equal(K.trueScore(st, 0), 2);
  assert.equal(K.trueScore(st, 1), 9, '玩家 1 并列最长，尚未取得 +2');
  // 现在轮到玩家 0 的回合；模拟玩家 0 的路被对手建筑截断（少 1 条 → 剩 4 条）
  toAction(st, 0);
  const cut = c0.edges[0];
  st.edges[cut] = null; st.players[0].pieces.road++;
  assert.equal(K.longestRoadLength(st, 0), 4);
  assert.equal(K.longestRoadLength(st, 1), 5);
  const ev = [];
  K.updateLongestRoad(st, ev);
  assert.equal(st.longestRoadOwner, 1, '玩家 0 不再最长，玩家 1 唯一最长（≥5）→ 转移');
  assert.equal(K.trueScore(st, 1), 11, '9 + 最长道路 2 = 11 分');
  // 仍是玩家 0 的回合：玩家 1 达到 10 分只能标记 claimReady，不立即结束
  K.checkVictory(st, ev, 'longest_road');
  assert.notEqual(st.phase, 'gameover', '他人回合不能立即获胜');
  assert.equal(st.winner, null);
  assert.equal(st.claimReady[1], true);
  assert.ok(ev.find(e => e.t === 'CLAIM_READY' && e.seat === 1));
  // 轮到玩家 1：beginTurn 直接进入 claim，无需掷骰
  st.current = 1; st.phase = 'turn_start';
  const bt = K.beginTurn(st);
  assert.equal(bt.ok, true);
  assert.equal(st.phase, 'claim');
  assert.equal(K.rollDice(st).ok, false, 'claim 阶段不能掷骰');
  assert.equal(K.claimVictory(st).ok, true);
  assert.equal(st.phase, 'gameover');
  assert.equal(st.winner, 1);
  assert.equal(st.winReason, 'claim');
  assert.equal(st.players[1].revealedVp, 1);
});


test('存档校验：合法状态通过；银行/棋子/发展卡/地形被篡改时拒绝；stripForSave 清空未完成报价', () => {
  const st = newBeginner();
  runSetup(st);
  assert.equal(K.validateState(st), true);
  // 银行守恒
  const bad1 = JSON.parse(JSON.stringify(st));
  bad1.bank.wood += 1;
  assert.equal(K.validateState(bad1), false);
  // 棋子守恒
  const bad2 = JSON.parse(JSON.stringify(st));
  bad2.players[0].pieces.road += 1;
  assert.equal(K.validateState(bad2), false);
  // 发展卡守恒
  const bad3 = JSON.parse(JSON.stringify(st));
  bad3.devDeck.push('knight');
  assert.equal(K.validateState(bad3), false);
  // 地形数量
  const bad4 = JSON.parse(JSON.stringify(st));
  const fi = bad4.hexes.findIndex(h => h.terrain === 'forest');
  bad4.hexes[fi].terrain = 'desert';
  assert.equal(K.validateState(bad4), false);
  // 版本不符
  const bad5 = JSON.parse(JSON.stringify(st));
  bad5.v = 99;
  assert.equal(K.validateState(bad5), false);
  // 非法阶段
  const bad6 = JSON.parse(JSON.stringify(st));
  bad6.phase = 'weird';
  assert.equal(K.validateState(bad6), false);
  // stripForSave
  st.phase = 'action'; st.current = 0;
  st.trade = { from: 0, to: 1, give: { wood: 1 }, get: { ore: 1 }, rounds: 0 };
  const saved = K.stripForSave(st);
  assert.equal(saved.trade, null);
  assert.ok(st.trade != null, '不修改原状态');
  // 存档往返
  const round = JSON.parse(JSON.stringify(saved));
  assert.equal(K.validateState(round), true);
  // 非法 JSON 结构
  assert.equal(K.validateState(null), false);
  assert.equal(K.validateState({}), false);
});
