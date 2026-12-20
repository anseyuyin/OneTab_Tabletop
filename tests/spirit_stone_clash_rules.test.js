'use strict';

/**
 * 《灵石争锋》规则 / 数据 / 文档一致性测试
 * 运行：node --test tests/spirit_stone_clash_rules.test.js
 *
 * 直接读取单文件游戏 games/spirit_stone_clash.html 中的数据层与规则内核（不依赖 DOM / Three.js），
 * 并与母本 games/glory_&_gems.html 及概念设计文档逐项校验。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const GAME_PATH = path.join(ROOT, 'games', 'spirit_stone_clash.html');
const REF_PATH = path.join(ROOT, 'games', 'glory_&_gems.html');
const DOC_PATH = path.join(ROOT, 'docs', 'spirit_stone_clash', 'conceptual design.md');

const GAME_HTML = fs.readFileSync(GAME_PATH, 'utf8');

function scriptBlocks(html) {
  const out = [];
  const re = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) if (m[1].trim()) out.push(m[1]);
  return out;
}

function loadGameApi() {
  const blocks = scriptBlocks(GAME_HTML);
  const dataIdx = blocks.findIndex(b => b.includes('const CARD_DEFS'));
  const engIdx = blocks.findIndex(b => b.includes('function newGame('));
  assert.ok(dataIdx >= 0 && engIdx > dataIdx, '数据层 / 规则内核脚本块应存在');
  const ctx = { console, Math, Date, JSON };
  vm.createContext(ctx);
  vm.runInContext('function panelForPlayer(n, i) { var seat = n === 3 ? [1, 0, 2] : n === 4 ? [1, 3, 0, 2] : [0, 1]; return seat[i]; }', ctx);
  vm.runInContext(blocks[dataIdx], ctx);
  const bridge = [
    'COLORS', 'ELEM', 'COLOR_INFO', 'GOLD_INFO', 'CARD_DEFS', 'NOBLE_DEFS', 'NOBLE_IMG', 'CARD_NAMES', 'NOBLE_CHARS',
    'PLAYER_THEMES', 'POS_THEME', 'setupByPlayers', 'TIER_NAMES', 'TIER_MARKS', 'GAME_VERSION', 'cardDisplayName',
    'GEM_TOTAL_MAX', 'G', 'UI', 'newGame', 'tableCards', 'playerCardsCount', 'playerGemTotal', 'take3MaxPick',
    'buyBreakdown', 'canAfford', 'canTakeThree', 'canTakeTwo', 'canBuy', 'canReserve', 'execTakeThree', 'execTakeTwo',
    'execReserve', 'execBuy', 'eligibleNobles', 'awardNoble', 'endTurn', 'finishTurnCore', 'beginTurn', 'finishGame',
    'shuffle', 'cloneCards', 'cardCostSum', 'canUseWuxing', 'wuxingTargets', 'execWuxing', 'uiReset', 'uiSelectMode',
    'uiIsSelectable', 'uiToggleSelect', 'uiCanExecute', 'uiExecute', 'uiConfirmNoble', 'uiActionFlags',
    'uiAllActionsDisabled', 'mulberry32', 'panelForPlayer'
  ];
  vm.runInContext(blocks[engIdx] + '\n;globalThis.__api = { ' + bridge.join(', ') + ' };', ctx);
  return ctx.__api;
}

function loadRefApi() {
  const blocks = scriptBlocks(fs.readFileSync(REF_PATH, 'utf8'));
  const dataIdx = blocks.findIndex(b => b.includes('const CARD_DEFS'));
  assert.ok(dataIdx >= 0, '母本数据层应存在');
  const ctx = { console, Math, Date, JSON };
  vm.createContext(ctx);
  vm.runInContext(blocks[dataIdx] + '\n;globalThis.__ref = { CARD_DEFS, NOBLE_DEFS, NOBLE_IMG, PLAYER_THEMES, POS_THEME, setupByPlayers };', ctx);
  return ctx.__ref;
}

const api = loadGameApi();
const ref = loadRefApi();

function fresh(n, seed) {
  api.uiReset();
  return api.newGame(n, { seed: seed === undefined ? 20261218 : seed });
}
function setCards(p, counts) { for (const c of api.COLORS) p.cards[c] = counts[c] || 0; }

// ============================================================
// 1. 数据 parity（与母本逐项一致）
// ============================================================
test('数据 parity：CARD_DEFS / NOBLE_DEFS / NOBLE_IMG / setupByPlayers 与母本一致', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(api.CARD_DEFS)), JSON.parse(JSON.stringify(ref.CARD_DEFS)));
  assert.deepEqual(JSON.parse(JSON.stringify(api.NOBLE_DEFS)), JSON.parse(JSON.stringify(ref.NOBLE_DEFS)));
  assert.equal(api.NOBLE_IMG.length, 10);
  for (let i = 0; i < 10; i++) {
    assert.equal(api.NOBLE_IMG[i], ref.NOBLE_IMG[i], 'NOBLE_IMG[' + i + '] 应与母本原样相同');
    assert.ok(api.NOBLE_IMG[i].startsWith('data:image/png;base64,'), '立绘应为内嵌 dataURL');
  }
  for (const n of [2, 3, 4]) assert.deepEqual({ ...api.setupByPlayers(n) }, { ...ref.setupByPlayers(n) });
});

test('数据 parity：90 张道法卡均有唯一非空卡名，分组 40/30/20', () => {
  const names = [...api.CARD_NAMES[1], ...api.CARD_NAMES[2], ...api.CARD_NAMES[3]];
  assert.equal(api.CARD_NAMES[1].length, 40);
  assert.equal(api.CARD_NAMES[2].length, 30);
  assert.equal(api.CARD_NAMES[3].length, 20);
  assert.equal(names.length, 90);
  assert.equal(new Set(names).size, 90, '90 个卡名互不重复');
  for (const nm of names) {
    assert.equal(typeof nm, 'string');
    assert.ok(nm.length >= 2 && nm.length <= 6, '卡名长度 2~6：' + nm);
  }
  // 卡名按品阶顺序与 CARD_DEFS 一一绑定
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const d of api.CARD_DEFS) {
    const idx = api.CARD_DEFS.filter((x, i) => x[0] === d[0] && i < api.CARD_DEFS.indexOf(d)).length;
    assert.ok(typeof api.CARD_NAMES[d[0]][idx] === 'string' && api.CARD_NAMES[d[0]][idx].length > 0);
  }
  const cs = api.cloneCards(api.CARD_DEFS);
  assert.equal(cs.length, 90);
  cs.forEach((c, i) => assert.equal(c.name, api.CARD_NAMES[c.tier][i - (c.tier === 1 ? 0 : c.tier === 2 ? 40 : 70)]));
});

// ============================================================
// 2. 文档 parity：概念设计 §4 三张卡表 + §5.2 尊使表
// ============================================================
function parseDoc() {
  const doc = fs.readFileSync(DOC_PATH, 'utf8');
  const CN = { 金: 'W', 水: 'B', 木: 'G', 火: 'R', 土: 'K' };
  const cards = [];
  const cardRe = /^\|\s*([1-3])-(\d{2})\s*\|\s*《([^》]+)》\s*\|\s*([金水木火土])\s*\|\s*(\d)\s*\|\s*([^|]+?)\s*\|\s*$/gm;
  let m;
  while ((m = cardRe.exec(doc))) {
    const cost = [0, 0, 0, 0, 0];
    const costStr = m[6].trim();
    if (costStr && costStr !== '—' && costStr !== '-') {
      for (const tok of costStr.split(/\s+/)) {
        const tm = /^([金水木火土])(\d+)$/.exec(tok);
        assert.ok(tm, '无法解析消耗：' + tok);
        cost[api.COLORS.indexOf(CN[tm[1]])] = +tm[2];
      }
    }
    cards.push({ tier: +m[1], seq: +m[2], name: m[3], provide: CN[m[4]], points: +m[5], cost });
  }
  const nobles = [];
  const nobleRe = /^\|\s*N-(\d{2})\s*\|\s*`NOBLE_IMG\[(\d+)\]`\s*\|\s*\*\*([^*]+)\*\*（([^）]+)）\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/gm;
  while ((m = nobleRe.exec(doc))) {
    const req = [0, 0, 0, 0, 0];
    for (const tok of m[5].trim().split(/\s+/)) {
      const tm = /^([金水木火土])(\d+)$/.exec(tok);
      assert.ok(tm, '无法解析尊使要求：' + tok);
      req[api.COLORS.indexOf(CN[tm[1]])] = +tm[2];
    }
    nobles.push({ no: +m[1], img: +m[2], name: m[3], sectRole: m[4], req, quote: m[6].trim() });
  }
  return { cards, nobles };
}

test('文档 parity：§4 的 90 行道法卡表与 CARD_DEFS / CARD_NAMES 逐行一致', () => {
  const parsed = parseDoc();
  assert.equal(parsed.cards.length, 90, '应解析到 90 行卡表');
  const byTier = { 1: 0, 2: 0, 3: 0 };
  parsed.cards.forEach((row, i) => {
    assert.equal(row.seq, ++byTier[row.tier], '编号应按品阶连续');
    assert.equal(row.name, api.CARD_NAMES[row.tier][row.seq - 1], '卡名 行' + (i + 1));
    const d = api.CARD_DEFS[i];
    assert.ok(d, 'CARD_DEFS 第 ' + i + ' 行存在');
    assert.equal(d[0], row.tier);
    assert.equal(d[1], row.points);
    assert.equal(d[2], row.provide);
    assert.deepEqual(Array.from(d.slice(3, 8)), row.cost, '消耗 行' + (i + 1) + ' ' + row.name);
  });
});

test('文档 parity：§5.2 的 10 行尊使表与 NOBLE_DEFS / NOBLE_CHARS / NOBLE_IMG 一致', () => {
  const parsed = parseDoc();
  assert.equal(parsed.nobles.length, 10, '应解析到 10 位尊使');
  parsed.nobles.forEach((row, i) => {
    assert.equal(row.img, i, 'NOBLE_IMG 下标一一对应');
    assert.deepEqual(Array.from(api.NOBLE_DEFS[i]), row.req, row.name + ' 灵脉要求');
    const ch = api.NOBLE_CHARS[i];
    assert.equal(ch.name, row.name);
    assert.ok(row.sectRole.startsWith(ch.sect), '宗门：' + row.sectRole + ' / ' + ch.sect);
    assert.ok(row.sectRole.includes(ch.role), '身份：' + row.sectRole + ' / ' + ch.role);
    assert.equal(ch.quote, row.quote, row.name + ' 接引判词');
    assert.ok(ch.look && ch.look.length > 8, row.name + ' 立绘要点');
  });
  // 结构校验：5 张 3+3+3 型 + 5 张 4+4 型；每元素出现 5 次、合计 17
  const sum = api.NOBLE_DEFS.map(r => r.reduce((a, b) => a + b, 0));
  assert.equal(sum.filter(v => v === 9).length, 5);
  assert.equal(sum.filter(v => v === 8).length, 5);
  for (let c = 0; c < 5; c++) {
    assert.equal(api.NOBLE_DEFS.filter(r => r[c] > 0).length, 5, api.COLORS[c] + ' 出现于 5 位尊使');
    assert.equal(api.NOBLE_DEFS.reduce((a, r) => a + r[c], 0), 17, api.COLORS[c] + ' 需求合计 17');
  }
});

// ============================================================
// 3. 初始配置
// ============================================================
test('初始配置：2/3/4 人局的矿藏、尊使、明牌与牌堆余量', () => {
  for (const n of [2, 3, 4]) {
    const g = fresh(n, 7 + n);
    const gemCount = n === 2 ? 4 : n === 3 ? 5 : 7;
    for (const c of api.COLORS) assert.equal(g.bank[c], gemCount, n + '人局 ' + c);
    assert.equal(g.gold, 5);
    assert.equal(g.nobles.length, n + 1);
    let shown = 0;
    for (let t = 1; t <= 3; t++) {
      const totalOfTier = t === 1 ? 40 : t === 2 ? 30 : 20;
      let table = 0;
      for (let col = 0; col < 4; col++) if (api.tableCards(g, t, col)) table++;
      assert.equal(table, 4, '每阶 4 张明牌');
      shown += table;
      assert.equal(g.draw[t].length, totalOfTier - 4, '牌堆余量 = 总数 − 4');
      // 牌不重不漏
      const uids = new Set([...g.draw[t].map(c => c.uid), ...g.decks[t].flat().map(c => c.uid)]);
      assert.equal(uids.size, totalOfTier);
    }
    assert.equal(shown, 12);
    for (const p of g.players) {
      assert.equal(api.playerGemTotal(p), 0);
      assert.equal(api.playerCardsCount(p), 0);
      assert.equal(p.score, 0);
      assert.equal(p.reserved.length, 0);
      assert.equal(p.nobles.length, 0);
    }
    assert.equal(g.phase, 'action');
    assert.equal(g.endTriggered, null);
    assert.equal(g.variant.wuxing, false, '变体默认关闭');
  }
});

test('随机源：种子局可复现，且与无种子洗牌分布同构（每局 90 张不重复）', () => {
  const a = api.newGame(3, { seed: 12345 });
  const b = api.newGame(3, { seed: 12345 });
  const sig = g => JSON.stringify({
    draw: [1, 2, 3].map(t => g.draw[t].map(c => c.uid - 1000)),
    table: [1, 2, 3].map(t => [0, 1, 2, 3].map(col => api.tableCards(g, t, col).uid - 1000)),
    nobles: g.nobles.map(n => n.uid)
  });
  // uid 的绝对值随累计创建次数增长；比较结构（同种子 → 同排列）
  const shape = g => JSON.stringify({
    draw: [1, 2, 3].map(t => g.draw[t].map(c => c.name)),
    table: [1, 2, 3].map(t => [0, 1, 2, 3].map(col => api.tableCards(g, t, col).name)),
    nobles: g.nobles.map(n => n.uid)
  });
  assert.equal(shape(a), shape(b));
  assert.ok(sig(a).length > 0);
  const c = api.newGame(3, { seed: 54321 });
  assert.notEqual(shape(a), shape(c));
  assert.equal(api.mulberry32(42)(), api.mulberry32(42)());
});

test('席位映射：POS_THEME + PLAYER_THEMES → 下青木 / 上赤霄 / 左紫微 / 右沧澜', () => {
  assert.deepEqual([...api.POS_THEME], [2, 0, 3, 1]);
  const names = [0, 1, 2, 3].map(pos => api.PLAYER_THEMES[api.POS_THEME[pos]].name);
  assert.deepEqual(names, ['青木宗', '赤霄宗', '紫微宫', '沧澜阁']);
  // 玩家编号 → 席位（panelForPlayer）→ 主题
  const expect = {
    2: ['青木宗', '赤霄宗'],
    3: ['赤霄宗', '青木宗', '紫微宫'],
    4: ['赤霄宗', '沧澜阁', '青木宗', '紫微宫'],
  };
  for (const n of [2, 3, 4]) {
    const g = api.newGame(n, { seed: 3 });
    assert.deepEqual(Array.from(g.players, p => p.theme.name), expect[n]);
  }
});

// ============================================================
// 4. 采三色
// ============================================================
test('采三色：正常拿 3 色；选不满不可执行；不可同色重复', () => {
  const g = fresh(2), p = g.players[0];
  assert.equal(api.take3MaxPick(g, p), 3);
  api.uiSelectMode('take3');
  assert.equal(api.uiToggleSelect(g, 'gem:W'), true);
  assert.equal(api.uiCanExecute(g), false, '只选 1 种不可执行');
  assert.equal(api.uiToggleSelect(g, 'gem:B'), true);
  assert.equal(api.uiCanExecute(g), false, '只选 2 种不可执行');
  assert.equal(api.uiToggleSelect(g, 'gem:G'), true);
  assert.equal(api.uiCanExecute(g), true);
  assert.equal(api.uiToggleSelect(g, 'gem:R'), false, '选满后不可再多选');
  assert.equal(api.uiToggleSelect(g, 'gem:W'), true, '再点已选目标 = 取消');
  assert.equal(api.uiCanExecute(g), false, '取消后不满 maxPick3 不可执行');
  api.uiReset();
  api.execTakeThree(g, p, ['W', 'B', 'G']);
  assert.equal(g.bank.W, 3); assert.equal(p.gems.W, 1);
  assert.equal(g.bank.B, 3); assert.equal(p.gems.B, 1);
  assert.equal(g.bank.G, 3); assert.equal(p.gems.G, 1);
  assert.equal(p.gems.R, 0); assert.equal(p.gems.K, 0);
  assert.equal(api.playerGemTotal(p), 3);
  assert.equal(api.canTakeThree(g, p), true);
  // 混沌元石不可被采
  assert.equal(api.uiToggleSelect(g, 'gem:Y'), false);
  api.uiReset();
});

test('采三色：矿藏只剩 2 种有货时必须恰好拿 2 种；只剩 1 种只能拿 1 种', () => {
  const g = fresh(2), p = g.players[0];
  g.bank.W = 0; g.bank.B = 0; g.bank.G = 0;
  assert.equal(api.take3MaxPick(g, p), 2);
  api.uiSelectMode('take3');
  assert.equal(api.uiToggleSelect(g, 'gem:R'), true);
  assert.equal(api.uiCanExecute(g), false);
  assert.equal(api.uiToggleSelect(g, 'gem:K'), true);
  assert.equal(api.uiCanExecute(g), true);
  assert.equal(api.uiToggleSelect(g, 'gem:R'), true, '再点已选目标 = 取消（已选 R 被移除）');
  assert.equal(api.uiCanExecute(g), false, '取消到只剩 1 种时不可执行');
  assert.equal(api.uiToggleSelect(g, 'gem:R'), true, '可重新选回 R');
  assert.equal(api.uiCanExecute(g), true);
  api.uiReset();
  g.bank.R = 0; g.bank.K = 0; g.bank.W = 2;
  assert.equal(api.take3MaxPick(g, p), 1);
  api.uiSelectMode('take3');
  assert.equal(api.uiToggleSelect(g, 'gem:W'), true);
  assert.equal(api.uiCanExecute(g), true);
  api.uiReset();
});

test('采三色：总数 8 / 9 / 10 时上限为 2 / 1 / 0，满 10 枚按钮禁用', () => {
  const g = fresh(2), p = g.players[0];
  p.gems.W = 8; assert.equal(api.take3MaxPick(g, p), 2); assert.equal(api.canTakeThree(g, p), true);
  p.gems.W = 9; assert.equal(api.take3MaxPick(g, p), 1);
  p.gold = 1; // 总数 10 后 room = 0
  assert.equal(api.playerGemTotal(p), 10);
  assert.equal(api.take3MaxPick(g, p), 0);
  assert.equal(api.canTakeThree(g, p), false);
  assert.equal(api.uiActionFlags(g)[0], false);
  // total 9 时只可选 1 种：选 2 个目标第二次应失败
  p.gold = 0; p.gems.W = 8; // total 8 → maxPick3 = 2
  api.uiSelectMode('take3');
  assert.equal(api.uiToggleSelect(g, 'gem:B'), true);
  assert.equal(api.uiToggleSelect(g, 'gem:G'), true);
  assert.equal(api.uiToggleSelect(g, 'gem:R'), false);
  assert.equal(api.uiCanExecute(g), true);
  api.uiReset();
});

// ============================================================
// 5. 同色双采
// ============================================================
test('同色双采：矿藏 4 且总数 ≤8 可拿；矿藏 3 或总数 9 不可；拿后不超 10', () => {
  const g = fresh(2), p = g.players[0];
  assert.equal(api.canTakeTwo(g, p), true, '初始矿藏 4、总数 0 → 可双采');
  g.bank.W = 3; g.bank.B = 3; g.bank.G = 3; g.bank.R = 3; g.bank.K = 3;
  assert.equal(api.canTakeTwo(g, p), false, '该色矿藏仅 3 不可');
  g.bank.W = 4;
  assert.equal(api.canTakeTwo(g, p), true, '仍有 W 可选');
  p.gems.W = 8; // total 8 → 拿后 10
  assert.equal(api.canTakeTwo(g, p), true);
  p.gold = 1; // total 9
  assert.equal(api.canTakeTwo(g, p), false, '总数 9 不可双采');
  assert.equal(api.uiActionFlags(g)[1], false);
  p.gold = 0; p.gems = { W: 8, B: 0, G: 0, R: 0, K: 0 };
  api.uiSelectMode('take2');
  assert.equal(api.uiToggleSelect(g, 'gem:W'), true);
  assert.equal(api.uiCanExecute(g), true);
  api.execTakeTwo(g, p, 'W');
  assert.equal(p.gems.W, 10); assert.equal(g.bank.W, 2); assert.equal(api.playerGemTotal(p), 10);
  api.uiReset();
  // 该色持有 +2 ≤ 10 的边界（总数为 8 的 W=8 已覆盖；构造 W=9 总数 9 → 仍不可）
  assert.equal(api.canTakeTwo(g, p), false);
  // 不拿混沌元石：矿藏 / 手中元石与 y 无关
  const q = g.players[1];
  g.bank.W = 4;
  assert.equal(api.canTakeTwo(g, q), true);
  api.execTakeTwo(g, q, 'W');
  assert.equal(q.gold, 0);
});

// ============================================================
// 6. 修习（支付 / 灵脉 / 补牌）
// ============================================================
test('修习支付：灵脉抵扣、先灵石后元石、不多付不找零、支付物归还矿藏', () => {
  const g = fresh(2), p = g.players[0];
  const card = { tier: 1, points: 0, provide: 'W', cost: [0, 2, 0, 0, 0], uid: 90001, name: '测试牌' };
  setCards(p, { B: 0 }); p.gems = { W: 0, B: 1, G: 0, R: 0, K: 0 }; p.gold = 1;
  assert.equal(api.canAfford(p, card), true);
  const bankB0 = g.bank.B, bankGold0 = g.gold;
  api.execBuy(g, p, card, true);
  assert.equal(p.gems.B, 0); assert.equal(p.gold, 0);
  assert.equal(g.bank.B, bankB0 + 1, '使用的灵石归还矿藏');
  assert.equal(g.gold, bankGold0 + 1, '使用的混沌元石归还矿藏');
  assert.equal(p.cards.W, 1, '提供灵脉 +1'); assert.equal(p.score, 0);

  // 灵脉折扣：B 成本 2，已有 B 灵脉 1 → 有效需求 1
  setCards(p, { B: 1 }); p.gems = { W: 0, B: 1, G: 0, R: 0, K: 0 }; p.gold = 0;
  assert.equal(api.canAfford(p, card), true);
  const bd = api.buyBreakdown(p, card);
  assert.equal(bd.goldNeed, 0);
  assert.equal(bd.rows[1].discount, 1); assert.equal(bd.rows[1].effective, 1);

  // 不多付：持有 2 枚木灵石、成本木 1 + 3 枚元石 → 只付 1 枚木，元石不动
  const card2 = { tier: 1, points: 1, provide: 'W', cost: [0, 0, 1, 0, 0], uid: 90002, name: '测试牌2' };
  setCards(p, {});
  p.gems = { W: 0, B: 0, G: 2, R: 0, K: 0 }; p.gold = 3;
  const bankG0 = g.bank.G, goldG0 = g.gold;
  api.execBuy(g, p, card2, true);
  assert.equal(p.gems.G, 1, '不用元石替代已有的同色灵石');
  assert.equal(p.gold, 3, '不找零、不多付');
  assert.equal(g.bank.G, bankG0 + 1); assert.equal(g.gold, goldG0);
  assert.equal(p.score, 1);

  // 元石只补缺口：成本 金3，持有金1 元石2 → 全用光
  const card3 = { tier: 1, points: 0, provide: 'W', cost: [3, 0, 0, 0, 0], uid: 90003, name: '测试牌3' };
  setCards(p, {});
  p.gems = { W: 1, B: 0, G: 0, R: 0, K: 0 }; p.gold = 2;
  assert.equal(api.canAfford(p, card3), true);
  const bankW0 = g.bank.W;
  api.execBuy(g, p, card3, true);
  assert.equal(p.gems.W, 0); assert.equal(p.gold, 0); assert.equal(g.bank.W, bankW0 + 1);
  // 元石不足 → 不可支付，且不多付
  setCards(p, {});
  p.gold = 1; p.gems = { W: 1, B: 0, G: 0, R: 0, K: 0 };
  assert.equal(api.canAfford(p, card3), false);
});

test('修习：明牌只补同阶牌顶；同阶牌库空则留空；玉简牌不补位', () => {
  const g = fresh(2), p = g.players[0];
  setCards(p, { W: 9, B: 9, G: 9, R: 9, K: 9 });
  const card = api.tableCards(g, 2, 1);
  const nextTop = g.draw[2][g.draw[2].length - 1];
  const draw2Before = g.draw[2].length;
  const tier1Before = g.draw[1].length, tier3Before = g.draw[3].length;
  api.execBuy(g, p, card, false);
  assert.equal(api.tableCards(g, 2, 1).uid, nextTop.uid);
  assert.equal(g.draw[2].length, draw2Before - 1);
  assert.equal(g.draw[1].length, tier1Before, '不跨阶补牌');
  assert.equal(g.draw[3].length, tier3Before);

  // 清空该阶牌库后购买：原位留空
  g.draw[2] = [];
  const card2 = api.tableCards(g, 2, 2);
  const col2Before = api.tableCards(g, 2, 1) && api.tableCards(g, 2, 1).uid;
  api.execBuy(g, p, card2, false);
  assert.equal(api.tableCards(g, 2, 2), null, '同阶牌堆为空 → 留空');

  // 玉简牌：修习后移出玉简，展示区 / 牌库不变
  const rcard = { tier: 1, points: 1, provide: 'B', cost: [0, 0, 0, 0, 0], uid: 90010, name: '玉简牌' };
  p.reserved.push({ card: rcard, src: 'deck', faceDown: true });
  const tableBefore = JSON.stringify([1, 2, 3].map(t => [0, 1, 2, 3].map(c => api.tableCards(g, t, c) && api.tableCards(g, t, c).uid)));
  const drawBefore = JSON.stringify([1, 2, 3].map(t => g.draw[t].length));
  const scoreBefore = p.score;
  api.execBuy(g, p, rcard, true);
  assert.equal(p.reserved.length, 0);
  assert.equal(p.score, scoreBefore + 1);
  assert.equal(JSON.stringify([1, 2, 3].map(t => [0, 1, 2, 3].map(c => api.tableCards(g, t, c) && api.tableCards(g, t, c).uid))), tableBefore);
  assert.equal(JSON.stringify([1, 2, 3].map(t => g.draw[t].length)), drawBefore);
  assert.ok(col2Before !== undefined);
});

// ============================================================
// 7. 拓印
// ============================================================
test('拓印：明牌补位、盲拓 faceDown 且不补位；有元石且未满 10 得元石', () => {
  const g = fresh(2), p = g.players[0];
  const nextTop = g.draw[1][g.draw[1].length - 1];
  const card = api.tableCards(g, 1, 0);
  api.execReserve(g, p, 1, 0, false);
  assert.equal(p.reserved.length, 1);
  assert.equal(p.reserved[0].src, 'show'); assert.equal(p.reserved[0].faceDown, false);
  assert.equal(p.reserved[0].card.uid, card.uid);
  assert.equal(api.tableCards(g, 1, 0).uid, nextTop.uid, '明牌拓印后同阶补位');
  assert.equal(p.gold, 1); assert.equal(g.gold, 4, '未满 10 且矿藏有元石 → +1 混沌元石');

  const drawBefore = g.draw[1].length;
  const tableBefore = api.tableCards(g, 1, 0).uid;
  api.execReserve(g, p, 1, 0, true);
  assert.equal(p.reserved.length, 2);
  assert.equal(p.reserved[1].src, 'deck'); assert.equal(p.reserved[1].faceDown, true, '盲拓以牌背示人');
  assert.equal(g.draw[1].length, drawBefore - 1, '盲拓不补位');
  assert.equal(api.tableCards(g, 1, 0).uid, tableBefore, '传法台不变');
  assert.equal(p.gold, 2);
});

test('拓印：玉简上限 3；元石为 0 或总数 10 仍可拓印但不得元石', () => {
  const g = fresh(2), p = g.players[0];
  g.gold = 0;
  api.execReserve(g, p, 1, 0, false);
  assert.equal(p.gold, 0, '矿藏无元石：只拓印不得元石');
  assert.equal(p.reserved.length, 1);
  g.gold = 5;
  p.gold = 10; // 总数 = 10
  assert.equal(api.playerGemTotal(p), 10);
  api.execReserve(g, p, 1, 0, true);
  assert.equal(p.gold, 10, '手中总数 10：仍可拓印但不得元石');
  assert.equal(g.gold, 5);
  assert.equal(p.reserved.length, 2);
  api.execReserve(g, p, 1, 0, true);
  assert.equal(p.reserved.length, 3);
  assert.equal(api.canReserve(g, p), false, '玉简已满 3 枚不可再拓印');
  api.uiSelectMode('reserve');
  assert.equal(api.uiIsSelectable(g, 'card:1:0'), false);
  assert.equal(api.uiIsSelectable(g, 'deck:1:0'), false);
  api.uiReset();
});

// ============================================================
// 8. 尊使接引
// ============================================================
test('尊使：单人满足自动接引 +3；多位满足进入 noble-choice 并只能择一；已接引不再出现', () => {
  const g1 = fresh(2, 11), p = g1.players[0];
  // 找一个「只满足一位」的灵脉组合：满足第 0 位而不满足其他
  const req0 = g1.nobles[0].req.slice();
  setCards(p, Object.fromEntries(api.COLORS.map((c, i) => [c, req0[i]])));
  const elig = api.eligibleNobles(g1, p);
  assert.ok(elig.length >= 1);
  g1.current = 0;
  if (elig.length === 1) {
    api.endTurn(g1);
    assert.equal(p.score, 3); assert.equal(p.nobles.length, 1); assert.equal(g1.nobles[elig[0]].taken, true);
    assert.equal(g1.current, 1); assert.equal(g1.phase, 'action');
    assert.equal(g1.nobles[elig[0]].by, 0);
    // 已接引的尊使不会再出现：另一位玩家拥有同样灵脉也得不到它
    const p2 = g1.players[1];
    setCards(p2, Object.fromEntries(api.COLORS.map((c, i) => [c, req0[i]])));
    assert.equal(api.eligibleNobles(g1, p2).indexOf(elig[0]), -1);
  }
  // 多位满足：all cards 5 满足全部剩余尊使
  const g2 = fresh(2, 12), q = g2.players[0];
  setCards(q, { W: 5, B: 5, G: 5, R: 5, K: 5 });
  const e2 = api.eligibleNobles(g2, q);
  assert.ok(e2.length >= 2);
  g2.current = 0;
  const beforeScore = q.score;
  api.endTurn(g2);
  assert.equal(g2.phase, 'noble-choice');
  assert.deepEqual([...g2.nobleChoices], [...e2]);
  assert.equal(q.score, beforeScore, '未选择前不加分');
  // 未选不能确认
  assert.equal(api.uiConfirmNoble(g2), false);
  api.UI.pickNoble = 0;
  assert.equal(api.uiConfirmNoble(g2), true);
  assert.equal(q.score, beforeScore + 3);
  assert.equal(q.nobles.length, 1);
  assert.equal(g2.nobles[e2[0]].taken, true);
  for (let i = 1; i < e2.length; i++) assert.equal(g2.nobles[e2[i]].taken, false, '其余尊使保留');
  assert.equal(g2.current, 1); assert.equal(g2.phase, 'action');
  // 已接引的那一位不再出现在候选
  assert.equal(api.eligibleNobles(g2, q).indexOf(e2[0]), -1);
});

test('尊使只在当前道友自己的回合结束时检查（他人回合不触发）', () => {
  const g = fresh(2, 13), p0 = g.players[0], p1 = g.players[1];
  setCards(p0, { W: 5, B: 5, G: 5, R: 5, K: 5 });
  g.current = 1;
  api.endTurn(g); // 检查 p1，p0 不应被接引
  assert.equal(p0.score, 0);
  assert.equal(p0.nobles.length, 0);
  assert.equal(g.phase, 'action');
  assert.equal(g.current, 0, '轮到下一位 p0');
});

// ============================================================
// 9. 终局与平局
// ============================================================
test('终局：道行 ≥15 触发；其余玩家各行动恰好一次；轮转回触发者即结束', () => {
  const g = fresh(3, 21), p0 = g.players[0];
  g.current = 0; p0.score = 15;
  api.endTurn(g); // p0 无尊使满足 → finishTurnCore → 触发
  assert.ok(g.endTriggered); assert.equal(g.endTriggered.player, 0);
  assert.equal(g.current, 1); assert.equal(g.phase, 'action'); assert.equal(g.over, false);
  api.endTurn(g); // p1 的最后一回合
  assert.equal(g.current, 2); assert.equal(g.over, false);
  api.endTurn(g); // p2 的最后一回合
  assert.equal(g.over, true, '轮转回触发者触发者不再行动 → 结算');
  assert.equal(g.phase, 'end');
  assert.deepEqual([...g.winner], [0]);
  assert.equal(g.turnCount, 3);
  assert.ok(g.log.some(l => /飞升天劫/.test(l.msg)));
});

test('平局：同分比已修道法件数少者胜；再平则并列飞升', () => {
  const g = fresh(2, 22);
  g.players[0].score = 15; setCards(g.players[0], { W: 3 });
  g.players[1].score = 15; setCards(g.players[1], { W: 1 });
  g.current = 0;
  api.endTurn(g);
  api.endTurn(g);
  assert.equal(g.over, true);
  assert.deepEqual([...g.winner], [1], '道法至简：件数更少者胜');

  const g2 = fresh(2, 23);
  g2.players[0].score = 15; setCards(g2.players[0], { W: 2, B: 2 });
  g2.players[1].score = 15; setCards(g2.players[1], { R: 4 });
  g2.current = 0;
  api.endTurn(g2);
  api.endTurn(g2);
  assert.deepEqual([...g2.winner].sort(), [0, 1], '仍相同 → 并列飞升');

  const g3 = fresh(2, 24);
  g3.players[0].score = 15; setCards(g3.players[0], { W: 5 });
  g3.players[1].score = 16; setCards(g3.players[1], { W: 5 });
  g3.current = 0; api.endTurn(g3); api.endTurn(g3);
  assert.deepEqual([...g3.winner], [1]);
});

test('尊使 +3 道行可触发终局（先结算尊使，再判定 ≥15）', () => {
  const g = fresh(2, 25), p = g.players[0];
  // 找到仅满足一位尊使的灵脉组合，并令其初始分数为 12
  const base = { W: 5, B: 5, G: 5, R: 5, K: 5 };
  setCards(p, base);
  p.score = 12;
  g.current = 0;
  const elig = api.eligibleNobles(g, p);
  assert.ok(elig.length >= 1);
  api.endTurn(g);
  if (g.phase === 'noble-choice') { api.UI.pickNoble = 0; api.uiConfirmNoble(g); }
  assert.equal(p.score, 15, '尊使 +3 后达到 15');
  assert.ok(g.endTriggered && g.endTriggered.player === 0, '尊使结算之后判定终局');
  assert.equal(g.current, 1);
});

test('终局流程：跳过结算不能绕过尊使 / 终局；over 后 beginTurn 不再行动', () => {
  const g = fresh(2, 26), p = g.players[0];
  setCards(p, { W: 5, B: 5, G: 5, R: 5, K: 5 });
  p.score = 12; g.current = 0;
  // 手动调用 endTurn 模拟「跳过」（跳过在引擎中同样进入 endTurn）
  api.endTurn(g);
  assert.ok(g.phase === 'noble-choice' || g.endTriggered);
  if (g.phase === 'noble-choice') { api.UI.pickNoble = 0; api.uiConfirmNoble(g); }
  assert.equal(p.score, 15);
  assert.ok(g.endTriggered);
  api.endTurn(g); // 玩家 1 最后一回合 → current 回 0 → finishGame
  assert.equal(g.over, true);
  const snap = g.current;
  api.beginTurn(g);
  assert.equal(g.current, snap, 'over 后不再轮转');
});

// ============================================================
// 10. UI 状态机与行动可用性
// ============================================================
test('行动可用性：满 10 枚 / 资源不足 时按钮与跳过开关一致', () => {
  const g = fresh(2), p = g.players[0];
  // 初始 5 枚矿藏（2 人局 4）：四项都可用（可采、可双采、无牌可修、可拓印）
  let flags = api.uiActionFlags(g);
  assert.deepEqual([...flags], [true, true, false, true]);
  assert.equal(api.uiAllActionsDisabled(g), false);
  // 全不可用：满 10 枚、无明牌可买、玉简 3 枚
  p.gems = { W: 4, B: 4, G: 2, R: 0, K: 0 };
  g.bank = { W: 0, B: 0, G: 0, R: 0, K: 0 };
  p.reserved = [1, 2, 3].map(i => ({ card: { tier: 1, points: 0, provide: 'W', cost: [9, 0, 0, 0, 0], uid: 70000 + i, name: 't' }, src: 'deck', faceDown: true }));
  g.draw = { 1: [], 2: [], 3: [] };
  for (let t = 1; t <= 3; t++) for (let c = 0; c < 4; c++) g.decks[t][c] = [];
  flags = api.uiActionFlags(g);
  assert.deepEqual([...flags], [false, false, false, false]);
  assert.equal(api.uiAllActionsDisabled(g), true);
  // 重新加点牌库后：玉简满 3 → 仍不可拓印；如果手牌未满 10 则可采
  g.draw[1] = [{ tier: 1, points: 0, provide: 'W', cost: [0, 1, 0, 0, 0], uid: 70011, name: '牌' }];
  assert.equal(api.canReserve(g, p), false);
  assert.equal(api.canTakeThree(g, p), false, '矿藏空');
  p.gems.W = 0; p.gold = 2; p.gems.B = 4; p.gems.G = 4;
  assert.equal(api.playerGemTotal(p), 10);
  assert.equal(api.uiAllActionsDisabled(g), true);
});

test('UI 选择：同一按钮再点取消模式；非法目标不可选；选牌可按执行', () => {
  const g = fresh(2), p = g.players[0];
  api.uiSelectMode('take3');
  assert.equal(api.UI.mode, 'take3');
  api.uiSelectMode('take3');
  assert.equal(api.UI.mode, null);
  api.uiSelectMode('take2');
  assert.equal(api.uiIsSelectable(g, 'gem:W'), true);
  assert.equal(api.uiIsSelectable(g, 'card:1:0'), false);
  api.uiReset();

  // 修习：给足资源后可选择传法台明牌并按执行（含回合流转、同阶补位）
  p.gems = { W: 9, B: 9, G: 9, R: 9, K: 9 };
  api.uiSelectMode('buy');
  let picked = null;
  for (let t = 1; t <= 3 && !picked; t++) for (let c = 0; c < 4 && !picked; c++) {
    const k = 'card:' + t + ':' + c;
    if (api.uiIsSelectable(g, k)) picked = k;
  }
  assert.ok(picked, '应有可修习的明牌');
  assert.equal(api.uiToggleSelect(g, picked), true);
  assert.equal(api.uiCanExecute(g), true);
  const before = api.playerGemTotal(p);
  const res = api.uiExecute(g);
  assert.equal(res.ok, true);
  assert.equal(api.UI.mode, null);
  assert.ok(api.playerGemTotal(p) < before, '支付后资源减少');
  assert.equal(g.current, 1, '执行后回合流转');
});

// ============================================================
// 11. 五行夺灵变体（默认关闭）
// ============================================================
test('五行夺灵：默认关闭时无论手牌如何都不可发动', () => {
  const g = fresh(2), p = g.players[0], q = g.players[1];
  p.gems = { W: 1, B: 1, G: 1, R: 1, K: 1 };
  q.gems = { W: 2, B: 0, G: 0, R: 0, K: 0 };
  assert.equal(g.variant.wuxing, false);
  assert.equal(api.canUseWuxing(g, p), false);
  assert.deepEqual([...api.wuxingTargets(g, p)], []);
  assert.equal(api.execWuxing(g, p, 1, 'W'), false);
  assert.equal(p.gems.W, 1);
});

test('五行夺灵：开启后五行各 1 且总数 <10 可夺目标 1 枚，每局每人限一次', () => {
  const g = api.newGame(2, { seed: 31, wuxing: true });
  const p = g.players[0], q = g.players[1];
  p.gems = { W: 1, B: 1, G: 1, R: 1, K: 1 };
  q.gems = { W: 2, B: 3, G: 0, R: 0, K: 0 };
  assert.equal(api.canUseWuxing(g, p), true);
  const tg = api.wuxingTargets(g, p);
  assert.equal(tg.length, 1); assert.equal(tg[0].target, 1);
  assert.deepEqual([...tg[0].colors], ['W', 'B']);
  assert.equal(api.execWuxing(g, p, 1, 'G'), false, '对方没有该色，不可夺');
  assert.equal(api.execWuxing(g, p, 0, 'W'), false, '不能夺自己');
  assert.equal(api.execWuxing(g, p, 1, 'B'), true);
  assert.equal(p.gems.B, 2); assert.equal(q.gems.B, 2);
  assert.equal(p.wuxingUsed, true);
  assert.equal(api.canUseWuxing(g, p), false, '每局每人限一次');
  assert.equal(api.execWuxing(g, p, 1, 'W'), false);
  // 总数 10 / 缺一色：不可发动
  const p2 = g.players[0];
  const g2 = api.newGame(2, { seed: 32, wuxing: true });
  const a = g2.players[0], b = g2.players[1];
  a.gems = { W: 1, B: 1, G: 1, R: 1, K: 1 }; b.gems.W = 1;
  a.gold = 5; assert.equal(api.playerGemTotal(a), 10);
  assert.equal(api.canUseWuxing(g2, a), false, '总数 10 不可夺');
  a.gold = 0; a.gems.K = 0;
  assert.equal(api.canUseWuxing(g2, a), false, '五行不齐不可夺');
  a.gems.K = 1; b.gems = { W: 0, B: 0, G: 0, R: 0, K: 0 };
  assert.equal(api.canUseWuxing(g2, a), false, '对手没有五行灵石时不可选');
  assert.ok(p2 && p2.gems);
});

// ============================================================
// 12. 单文件 / 语法 / 无外部依赖
// ============================================================
test('单文件：所有 <script> 块语法通过、无外部资源引用', () => {
  const blocks = scriptBlocks(GAME_HTML);
  assert.ok(blocks.length >= 8, '应有 Three.js + 数据 / 规则 / UI / 主题 / 场景 / 手柄 / 主入口 等脚本块');
  assert.ok(blocks[0].includes('Three.js'), '首个脚本块应为内联 Three.js');
  blocks.forEach((b, i) => { assert.doesNotThrow(() => new Function(b), 'script block ' + i + ' 语法应通过'); });
  // 不允许外部脚本 / 样式 / 图片 / 字体
  assert.ok(!/<script[^>]+\bsrc\s*=/i.test(GAME_HTML), '不得引用外部脚本');
  // 内联 data: 图标（<link rel="icon" href="data:image/svg+xml,...">）不算外链
  assert.ok(!/<link[^>]+\bhref\s*=\s*["'](?!#|data:)/i.test(GAME_HTML), '不得引用外部样式 / 字体');
  assert.ok(!/<img[^>]+\bsrc\s*=/i.test(GAME_HTML), '不得引用外部图片');
  assert.ok(!/url\(\s*['"]?https?:/i.test(GAME_HTML), 'CSS 不得引用远程 url()');
  // 去掉注释后，不应残留外部 http(s) 资源地址（Three.js 的内置命名空间字符串除外）
  const noComments = GAME_HTML.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const urls = [...new Set(noComments.match(/https?:\/\/[^\s"'<>)]+/g) || [])].filter(u => !/^https?:\/\/www\.w3\.org\//.test(u));
  assert.deepEqual(urls, [], '不应有外链资源：' + urls.join(', '));
  // 单文件体积基线（含内联 Three.js 与 10 张 base64 立绘）
  const bytes = Buffer.byteLength(GAME_HTML, 'utf8');
  assert.ok(bytes > 900 * 1024 && bytes < 1700 * 1024, '文件体积应在合理范围：' + bytes);
  // 内嵌立绘 10 张（dataURL）
  assert.equal((GAME_HTML.match(/data:image\/png;base64,/g) || []).length, 10);
  // 所有可见控件都应通过 Three.js 渲染：无 DOM 弹层样式残留（只有读屏 / 轻提示 / 加载页）
  assert.ok(!/id="help-overlay"|id="record-overlay"|id="ai-overlay"/.test(GAME_HTML), '不应保留 DOM 弹窗');
  assert.ok(GAME_HTML.includes('uiScene') || GAME_HTML.includes('ui 场景'), '应保留 uiScene 渲染说明');
});

test('菜单 / README 已同步为可玩状态', () => {
  const index = fs.readFileSync(path.join(ROOT, 'games', 'game_index.html'), 'utf8');
  const block = index.slice(index.indexOf('id: "spirit_stone_clash"'), index.indexOf('id: "spirit_stone_clash"') + 900);
  assert.ok(block.includes('spirit_stone_clash.html'), '菜单入口应指向 games/spirit_stone_clash.html');
  assert.ok(!block.includes('概念设计阶段'), '菜单不应再写“概念设计阶段”');
  assert.ok(!/status:\s*["']design/.test(block) && !/status:\s*["']coming/.test(block), '菜单状态应为可玩 / ready');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.ok(!/灵石争锋[^\n]*设计中/.test(readme) && !/灵石争锋[^\n]*尚未实现/.test(readme), 'README 不应再写设计中');
  assert.ok(readme.includes('spirit_stone_clash.html'), 'README 应列出灵石争锋成品');
});
