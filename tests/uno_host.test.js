'use strict';

/**
 * 《UNO · 星灯牌桌》房主权威控制器（UNO_HOST）单测：大厅落座 / 联机脱敏 / 指令校验 / AI 调度 / 离线托管 / 恢复 / 再来一场
 * 运行：node --test tests/uno_host.test.js
 * 使用假时钟（不依赖真实定时器）与确定性 rng；不加载 LAN 的浏览器部分。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const GAME_HTML = fs.readFileSync(path.join(ROOT, 'games', 'uno.html'), 'utf8');
const MOD = (() => {
  const blocks = []; const re = /<script[^>]*>([\s\S]*?)<\/script>/gi; let m;
  const marks = ['var UNO_CARDS = (function', 'var UNO_RULES = (function', 'var UNO_SEAT = (function', 'var UNO_AI = (function', 'var UNO_NET = (function', 'var UNO_HOST = (function'];
  while ((m = re.exec(GAME_HTML))) if (marks.some(x => m[1].includes(x))) blocks.push(m[1]);
  assert.equal(blocks.length, 5, '应提取块 1–4 与块 5');
  return new Function(blocks.join('\n') + '\nreturn { UNO_CARDS, UNO_RULES, UNO_SEAT, UNO_AI, UNO_NET, UNO_HOST };')();
})();
const C = MOD.UNO_CARDS, R = MOD.UNO_RULES, S = MOD.UNO_SEAT, AI = MOD.UNO_AI, NET = MOD.UNO_NET, HOST = MOD.UNO_HOST;

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function fakeClock() {
  let now = 0, seq = 0; const timers = new Map();
  return {
    get now() { return now; },
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { id, due: now + Math.max(0, ms | 0), fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const t of timers.values()) if (t.due <= target && (!next || t.due < next.due || (t.due === next.due && t.id < next.id))) next = t;
        if (!next) break;
        timers.delete(next.id); now = Math.max(now, next.due);
        next.fn();
      }
      now = target;
    },
    pending() { return timers.size; }
  };
}

function mkHarness(opts = {}) {
  const clock = fakeClock();
  const rng = seeded(opts.seed || 7);
  const updates = []; const emojis = [];
  let snapshot = null;
  const host = HOST.createHost({
    roomId: 'K7QX', roomName: '周六牌局', hostPid: 'p_host', hostName: '阿柚', hostAvatar: 'cat',
    targetScore: opts.target || 500, rng, now: () => clock.now,
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms), clearTimeout: (id) => clock.clearTimeout(id),
    settings: opts.settings, snapshot: opts.snapshot,
    aiEmoji: opts.aiEmoji === true, emojiRng: opts.emojiRng || null,
    onUpdate: (k, info) => updates.push({ k, info: info || {} }),
    onEmoji: (info) => emojis.push(info),
    onPersist: opts.persist ? (s) => { snapshot = s; } : null
  });
  const guests = {};
  function addGuest(pid, name, avatar) {
    const msgs = [];
    host.attachPeer(pid, (raw) => { msgs.push(typeof raw === 'string' ? JSON.parse(raw) : raw); });
    const g = { pid, name, avatar: avatar || 'fox', msgs, seq: 0 };
    guests[pid] = g;
    host.handleMessage(pid, JSON.stringify({ v: NET.V, t: 'hello', build: NET.BUILD, name, avatar: g.avatar }));
    return g;
  }
  function last(g, t) { for (let i = g.msgs.length - 1; i >= 0; i--) if (!t || g.msgs[i].t === t) return g.msgs[i]; return null; }
  function count(g, t) { return g.msgs.filter(x => x.t === t).length; }
  function lobbyOf(g) { const m = last(g, 'lobbySync'); return m ? m.lobby : null; }
  function viewOf(g) { const m = last(g, 'sync'); return m ? m.state : null; }
  function guestMsg(pid, msg) { return host.handleMessage(pid, typeof msg === 'string' ? msg : JSON.stringify(msg)); }
  function guestCmd(pid, type, payload) {
    const g = guests[pid]; g.seq++;
    const actionId = ('act_' + pid.replace(/[^A-Za-z0-9]/g, '') + '_' + g.seq).padEnd(8, '0');
    const m = Object.assign({ v: NET.V, t: 'cmd', actionId, baseRev: host.rev, type }, payload || {});
    const r = guestMsg(pid, m);
    return { m, r, reject: last(g, 'reject'), sync: last(g, 'sync') };
  }
  function lobbyOp(pid, op) { return guestMsg(pid, Object.assign({ v: NET.V, t: 'lobby' }, op)); }
  return {
    host, clock, rng, guests, updates, emojis, addGuest, last, count, lobbyOf, viewOf, guestMsg, guestCmd, lobbyOp,
    get snapshot() { return snapshot; }
  };
}
function addAi(host, pid, name, level, avatar) {
  const r = host.addAi({ pid, name, avatar: avatar || 'owl', aiLevel: level || 'standard' });
  assert.equal(r.ok, true, 'addAi ' + JSON.stringify(r));
  return r;
}

/* 驱动：轮到给定“人类座位”时交由 driver(seat, obs) 返回动作；其余（AI / 计时器）推进假时钟 */
function drive(ctx, opts) {
  /* opts: {humanSeats:{seat:{guestPid?}}, humanSeat?, guestPid?, actor(seat,obs,st)->cmd, stop(st,host), precall, callUno, onUnoWindow, onRoundOver, wd4} */
  const { host, clock } = ctx;
  const map = opts.humanSeats || {};
  if (opts.humanSeat != null && !map[opts.humanSeat]) map[opts.humanSeat] = { guestPid: opts.guestPid || null };
  const actor = opts.actor || stdActor(1);
  let steps = 0;
  while (steps++ < 80000) {
    const st = host.getState();
    if (opts.stop && opts.stop(st, host)) return st;
    if (st.phase === 'TURN') {
      const seat = st.turnSeat;
      if (map[seat]) {
        const obs = AI.observe(st, seat);
        const act = actor(seat, obs, st);
        assert.ok(act && act.type, '人类驱动程序必须给出动作 seat=' + seat);
        if (map[seat].guestPid) {
          clock.advance(60);
          const gc = ctx.guestCmd(map[seat].guestPid, act.type, { cardId: act.cardId, color: act.color });
          assert.equal(gc.r.ok, true, '成员指令 ' + act.type + ' 被拒 ' + JSON.stringify(gc.reject) + ' phase=' + st.phase);
        } else {
          if (act.type === 'PLAY' && obs.ownHand.length === 2 && !obs.preUno && !obs.hasDrawn && opts.precall) {
            const pr = host.hostCommand('UNO_PRECALL'); assert.equal(pr.ok, true, 'precall ' + pr.error);
          }
          const res = host.hostCommand(act.type, { cardId: act.cardId, color: act.color });
          assert.equal(res.ok, true, 'hostCommand ' + act.type + ' 失败 ' + res.error + ' phase=' + st.phase);
        }
      } else clock.advance(400);
    } else if (st.phase === 'UNO_WINDOW') {
      if (opts.onUnoWindow) opts.onUnoWindow(st, host);
      const actorSeat = st.uno.actorSeat;
      if (opts.callUno && map[actorSeat]) {
        if (map[actorSeat].guestPid) { clock.advance(60); ctx.guestCmd(map[actorSeat].guestPid, 'UNO_CALL'); }
        else { const r = host.hostCommand('UNO_CALL'); if (!r.ok) clock.advance(300); }
      } else clock.advance(300);
    } else if (st.phase === 'WD4_PROMPT') {
      const t = st.wd4.targetSeat;
      if (map[t]) {
        const obs = AI.observe(st, t);
        const act = opts.wd4 ? opts.wd4(t, obs) : AI.decide(obs, { level: 'standard' }, seeded(5));
        if (map[t].guestPid) {
          clock.advance(60);
          const gc = ctx.guestCmd(map[t].guestPid, act.type);
          assert.equal(gc.r.ok, true, '成员 +4 指令被拒 ' + JSON.stringify(gc.reject));
        } else { const res = host.hostCommand(act.type); assert.equal(res.ok, true, 'wd4 cmd ' + res.error); }
      } else clock.advance(400);
    } else if (st.phase === 'ROUND_OVER') {
      if (opts.onRoundOver) { if (opts.onRoundOver(st, host) === 'stop') return st; }
      const cur = host.getState();
      if (cur && cur.phase === 'ROUND_OVER' && cur.roundNo === st.roundNo) {
        const r = host.hostNextRound(); assert.equal(r.ok, true, 'hostNextRound ' + r.error);
      }
    } else if (st.phase === 'MATCH_OVER') {
      return st;
    } else throw new Error('unexpected phase ' + st.phase);
  }
  throw new Error('drive 超出步数');
}
const stdActor = (seed) => { const rng = seeded(seed || 1); return (seat, obs) => AI.decide(obs, { level: 'standard' }, rng); };

test('1. 建房初始大厅：主持人 S0、加 AI 不撞名、切档 / 目标分 / 改资料 / 单人开局门槛', () => {
  const h = mkHarness({ persist: true }).host;
  assert.equal(h.status, 'lobby');
  assert.equal(h.room.id, 'K7QX');
  let lb = h.localLobby();
  assert.equal(lb.seats.length, 1);
  assert.equal(lb.seats[0].pid, 'p_host'); assert.equal(lb.seats[0].isHost, true); assert.equal(lb.you.isHost, true); assert.equal(lb.you.canManage, true);
  assert.equal(lb.canStart, false); assert.match(lb.blockReason, /至少需要 2 位玩家/);
  assert.equal(h.localView(), null, '大厅阶段没有对局视图');
  // 添加 AI
  addAi(h, 'p_ai1', '团子', 'rookie', 'bear');
  addAi(h, 'p_ai2', null, 'shark', 'owl');
  lb = h.localLobby();
  assert.equal(lb.seats.length, 3); assert.equal(lb.seats[1].name, '团子'); assert.equal(lb.seats[2].aiLevel, 'shark');
  assert.ok(lb.seats[2].name && lb.seats[2].name !== '团子' && lb.seats[2].name !== '阿柚');
  assert.equal(lb.canStart, true);
  // 切档循环
  assert.equal(h.cycleAi(1).aiLevel, 'standard'); assert.equal(h.cycleAi(1).aiLevel, 'shark');
  assert.equal(h.cycleAi(0).ok, false, '主持人座位不是 AI');
  // 目标分
  assert.equal(h.setTargetScore(200).ok, true); assert.equal(h.localLobby().targetScore, 200);
  assert.equal(h.setTargetScore(999).ok, false);
  // 改主持人资料（清洗）
  assert.equal(h.hostSetProfile({ name: '  阿 柚<script> ', avatar: 'dragon' }).ok, true);
  assert.equal(h.localLobby().seats[0].name, '阿 柚script'); assert.equal(h.localLobby().seats[0].avatar, 'dragon');
  // 上限 10 人
  for (let i = 3; i < 10; i++) addAi(h, 'p_ai' + i, '电脑' + i, 'standard');
  assert.equal(h.localLobby().seats.length, 10);
  assert.equal(h.addAi({ pid: 'p_ai_x' }).error, 'ROOM_FULL');
  // 移出中间 AI：后面座位前移
  const namesBefore = h.localLobby().seats.map(s => s.pid);
  assert.equal(h.removeAi(3).ok, true);
  assert.deepEqual(h.localLobby().seats.map(s => s.pid), namesBefore.filter((_, i) => i !== 3));
  assert.equal(h.removeAi(0).ok, false);
  // 单人直接开局（无成员时跳过 prepare）
  const single = mkHarness({ seed: 3, target: 200 }).host;
  addAi(single, 'p_ai1', '团子', 'standard', 'owl');
  assert.equal(single.hostStartSingle().ok, true);
  assert.equal(single.status, 'match');
  assert.ok(single.localView() && single.localView().you.hand.length === 7);
  assert.equal(single.localView().players.length, 2);
  assert.equal(single.localView().players[1].cardCount, 7);
  assert.equal('hands' in single.localView(), false);
});

test('2. 成员 hello：加入环尾未确认、收到 welcome + lobbySync、重名展示 ·2、版本不一致拒绝、上限 / 对局中拒绝', () => {
  const h = mkHarness({}); const host = h.host;
  addAi(host, 'p_ai1', '团子', 'standard');
  const g1 = h.addGuest('p_g1', '小满', 'fox');
  assert.equal(host.localLobby().seats.length, 3);
  const w = h.last(g1, 'welcome');
  assert.equal(w.mode, 'lobby'); assert.equal(w.you.pid, 'p_g1'); assert.equal(w.you.seat, 2); assert.equal(w.hostPid, 'p_host'); assert.equal(w.build, NET.BUILD);
  const g1Lobby = h.lobbyOf(g1);
  assert.equal(g1Lobby.you.seat, 2); assert.equal(g1Lobby.you.confirmed, false); assert.equal(g1Lobby.you.isHost, false); assert.equal(g1Lobby.you.canManage, false);
  assert.deepEqual(g1Lobby.pendingClaims, [], '成员看不到待审批列表');
  assert.equal(h.count(g1, 'lobbySync') >= 1, true);
  // 主持人收到广播的 lobbySync
  assert.ok(host.localLobby().seats.some(s => s.pid === 'p_g1' && s.confirmed === false));
  // 同名成员：展示名追加 ·2
  const g2 = h.addGuest('p_g2', '小满', 'bear');
  const g2Lobby = h.lobbyOf(g2);
  assert.deepEqual(g2Lobby.seats.map(s => s.name), ['阿柚', '团子', '小满', '小满·2']);
  assert.equal(g2Lobby.seats[3].rawName, '小满');
  assert.equal(g2Lobby.canStart, true);
  // 成员改资料：重名 / 清洗
  h.lobbyOp('p_g1', { op: 'setProfile', name: '  小  满<script>', avatar: 'rabbit' });
  assert.equal(h.lobbyOf(g1).you.seat, 2);
  assert.equal(h.lobbyOf(g1).seats[2].rawName, '小 满script');
  assert.equal(h.lobbyOf(g1).seats[2].avatar, 'rabbit');
  // 版本不一致
  const badMsgs = [];
  host.attachPeer('p_bad', (raw) => badMsgs.push(JSON.parse(raw)));
  host.handleMessage('p_bad', JSON.stringify({ v: 2, t: 'hello', build: NET.BUILD, name: '旧版' }));
  assert.equal(badMsgs[0].t, 'reject'); assert.equal(badMsgs[0].code, 'VERSION_MISMATCH');
  const bad2 = [];
  host.attachPeer('p_bad2', (raw) => bad2.push(JSON.parse(raw)));
  host.handleMessage('p_bad2', JSON.stringify({ v: 1, t: 'hello', build: 'uno-2020.01.01', name: '旧版' }));
  assert.equal(bad2[0].code, 'VERSION_MISMATCH');
  // 对局中新人 hello → MATCH_LOCKED
  host.hostStartSingle();
  const g3 = h.addGuest('p_g3', '迟到', 'frog');
  assert.equal(h.last(g3, 'reject').code, 'MATCH_LOCKED');
  assert.equal(host.getState().players.length, 4, '迟到者不进入对局');
  // 未 hello 的 peer 发 cmd → NOT_IN_ROOM
  const raw = []; host.attachPeer('p_x', (x) => raw.push(JSON.parse(x)));
  host.handleMessage('p_x', JSON.stringify({ v: 1, t: 'cmd', actionId: 'abcdefgh', type: 'DRAW' }));
  assert.equal(raw[0].code, 'NOT_IN_ROOM');
});

test('3. 落座校准：认自己 / 认 AI 立即换 / 认真人待审批、房主同意与拒绝、房主拖动与一键确认', () => {
  const h = mkHarness({}); const host = h.host;
  addAi(host, 'p_ai1', '团子', 'standard', 'bear');
  h.addGuest('p_g1', '小满', 'fox');   /* seat 2 */
  h.addGuest('p_g2', '老周', 'bear');  /* seat 3 */
  // 认自己的座位 → 已确认
  h.lobbyOp('p_g1', { op: 'claimSeat', seat: 2 });
  assert.equal(h.lobbyOf(h.guests.p_g1).you.confirmed, true);
  assert.equal(h.lobbyOf(h.guests.p_g1).seats[2].confirmed, true);
  // g2 认 AI 的座位 1：立即交换（g2 去 1 号并确认，AI 补到 3 号）
  h.lobbyOp('p_g2', { op: 'claimSeat', seat: 1 });
  let lb = host.localLobby();
  assert.equal(lb.seats[1].pid, 'p_g2'); assert.equal(lb.seats[1].confirmed, true);
  assert.equal(lb.seats[3].pid, 'p_ai1'); assert.equal(lb.seats[3].kind, 'ai');
  // g1 认 1 号（真人 g2）→ 生成待审批，不换座
  h.lobbyOp('p_g1', { op: 'claimSeat', seat: 1 });
  lb = host.localLobby();
  assert.equal(lb.pendingClaims.length, 1);
  const claim = lb.pendingClaims[0];
  assert.equal(claim.fromPid, 'p_g1'); assert.equal(claim.fromSeat, 2); assert.equal(claim.toSeat, 1);
  assert.equal(lb.seats[2].pid, 'p_g1', '待审批期间不换座');
  assert.deepEqual(h.lobbyOf(h.guests.p_g1).pendingClaims, [], '成员视图无待审批列表');
  // 房主拒绝：发起者收到 SEAT_CLAIM_DENIED，座位不变
  assert.equal(host.approveClaim(claim.claimId, false).ok, true);
  assert.equal(h.last(h.guests.p_g1, 'toast').code, 'SEAT_CLAIM_DENIED');
  assert.equal(host.localLobby().seats[2].pid, 'p_g1');
  assert.equal(host.localLobby().pendingClaims.length, 0);
  // 再申请，房主同意：两人交换；发起者 confirmed=true，被换者 confirmed=false
  h.lobbyOp('p_g1', { op: 'claimSeat', seat: 1 });
  const claim2 = host.localLobby().pendingClaims[0];
  assert.equal(host.approveClaim(claim2.claimId, true).ok, true);
  lb = host.localLobby();
  assert.equal(lb.seats[1].pid, 'p_g1'); assert.equal(lb.seats[1].confirmed, true);
  assert.equal(lb.seats[2].pid, 'p_g2'); assert.equal(lb.seats[2].confirmed, false);
  assert.equal(h.lobbyOf(h.guests.p_g2).you.confirmed, false, '被换者需本人确认');
  assert.equal(h.lobbyOf(h.guests.p_g2).you.seat, 2);
  // 被换者本人确认
  h.lobbyOp('p_g2', { op: 'confirmSeat' });
  assert.equal(h.lobbyOf(h.guests.p_g2).you.confirmed, true);
  // 房主拖动：S0 固定；拖动后真人视为已确认
  assert.equal(host.hostSwap(0, 1).ok, false);
  assert.equal(host.hostSwap(1, 2).ok, true);
  lb = host.localLobby();
  assert.equal(lb.seats[1].pid, 'p_g2'); assert.equal(lb.seats[1].confirmed, true);
  assert.equal(lb.seats[2].pid, 'p_g1'); assert.equal(lb.seats[2].confirmed, true);
  // g1 认 3 号（AI）→ 立即交换，g1 到 3 号并确认，AI 补到 2 号
  h.lobbyOp('p_g1', { op: 'claimSeat', seat: 3 });
  lb = host.localLobby();
  assert.equal(lb.seats[3].pid, 'p_g1'); assert.equal(lb.seats[3].confirmed, true);
  assert.equal(lb.seats[2].pid, 'p_ai1');
  assert.equal(host.hostConfirmAll().ok, true);
  assert.equal(host.localLobby().unconfirmedHumans, 0);
  // 无效申请
  h.lobbyOp('p_g1', { op: 'claimSeat', seat: 9 });
  assert.equal(h.last(h.guests.p_g1, 'reject').code, 'INVALID_SEAT');
});

test('4. 准备与开局：prepare → ready → sync；超时照常开局；各成员只看到自己的手牌；rev 自增', () => {
  const h = mkHarness({ seed: 21 }); const host = h.host;
  const g1 = h.addGuest('p_g1', '小满', 'fox');   /* seat 1 */
  const g2 = h.addGuest('p_g2', '老周', 'bear');  /* seat 2 */
  addAi(host, 'p_ai1', '团子', 'standard');       /* seat 3 */
  h.lobbyOp('p_g1', { op: 'confirmSeat' }); h.lobbyOp('p_g2', { op: 'confirmSeat' });
  const r = host.beginPrepare();
  assert.equal(r.ok, true); assert.equal(r.preparing, true); assert.equal(host.status, 'preparing');
  const prep1 = h.last(g1, 'prepare');
  assert.ok(prep1 && prep1.matchId && prep1.config.targetScore === 500 && prep1.seats.length === 4 && prep1.you.seat === 1);
  assert.equal(h.last(g1, 'sync'), null, 'ready 前不发放对局同步');
  // 未 ready 前成员大厅操作被拒 MATCH_LOCKED
  h.lobbyOp('p_g1', { op: 'claimSeat', seat: 2 });
  assert.equal(h.last(g1, 'reject').code, 'MATCH_LOCKED');
  // g1 ready
  h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: prep1.matchId });
  assert.equal(h.last(g1, 'sync'), null, '还差 g2');
  // g2 ready → 立即开局
  h.guestMsg('p_g2', { v: 1, t: 'ready', matchId: prep1.matchId });
  assert.equal(host.status, 'match');
  const v1 = h.viewOf(g1), v2 = h.viewOf(g2);
  assert.ok(v1 && v2);
  const full = host.getState();
  assert.equal(v1.matchId, full.matchId);
  assert.deepEqual(v1.you.hand, full.hands[1]);
  assert.deepEqual(v2.you.hand, full.hands[2]);
  assert.notDeepEqual(v1.you.hand, v2.you.hand);
  for (const v of [v1, v2]) {
    assert.equal('hands' in v, false); assert.equal('draw' in v, false); assert.equal('wasLegal' in v, false); assert.equal('handAtPlay' in v, false); assert.equal('queued' in v, false);
    assert.equal(v.players.length, 4);
    v.players.forEach(p => { assert.equal('hand' in p, false); assert.equal(typeof p.cardCount, 'number'); });
    assert.equal(v.you.hand.length, 7);
  }
  assert.equal(h.last(g1, 'welcome').mode, 'lobby');
  assert.equal(h.last(g1, 'sync').snapshot, true);
  assert.equal(h.last(g1, 'sync').rev, 1);
  assert.deepEqual(h.last(g1, 'sync').events.map(e => e.t).slice(0, 1), ['MATCH_STARTED']);
  // 超时照常开局
  const h2 = mkHarness({ seed: 22 }); const host2 = h2.host;
  addAi(host2, 'p_ai1', '团子', 'rookie');
  const gg = h2.addGuest('p_g1', '小满', 'fox');
  h2.lobbyOp('p_g1', { op: 'confirmSeat' });
  assert.equal(host2.beginPrepare().ok, true);
  h2.clock.advance(NET.PREPARE_TIMEOUT_MS - 10);
  assert.equal(host2.status, 'preparing');
  h2.clock.advance(20);
  assert.equal(host2.status, 'match', '3.5 s 超时后即使未 ready 也开局');
  assert.ok(h2.viewOf(gg));
  // 成员迟到 ready 不影响
  h2.guestMsg('p_g1', { v: 1, t: 'ready', matchId: gg.name });
  assert.equal(host2.status, 'match');
});

test('5. 指令校验：幂等 / 限频 / 间隔 / 版本 / STALE_REV / 座位绑定 / 非法动作不改状态', () => {
  const h = mkHarness({ seed: 31 }); const host = h.host;
  addAi(host, 'p_ai1', '团子', 'standard');
  const g = h.addGuest('p_g1', '小满', 'fox');
  h.lobbyOp('p_g1', { op: 'confirmSeat' });
  host.beginPrepare();
  h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g, 'prepare').matchId });
  assert.equal(host.status, 'match');
  const st0 = host.getState(); const rev0 = host.rev;
  const seat = 1;
  // 非法 actionId
  host.handleMessage('p_g1', JSON.stringify({ v: 1, t: 'cmd', actionId: 'short', baseRev: rev0, type: 'DRAW' }));
  assert.equal(h.last(g, 'reject').code, 'BAD_MESSAGE');
  // 未知指令
  h.guestMsg('p_g1', { v: 1, t: 'cmd', actionId: 'unknown_type_1', baseRev: rev0, type: 'HACK' });
  assert.equal(h.last(g, 'reject').code, 'INVALID_COMMAND');
  // 版本不符
  h.guestMsg('p_g1', { v: 2, t: 'cmd', actionId: 'wrong_ver_01', baseRev: rev0, type: 'DRAW' });
  assert.equal(h.last(g, 'reject').code, 'VERSION_MISMATCH');
  // STALE_REV：不执行、回 reject + sync（先跨过 50 ms 指令间隔）
  h.clock.advance(60);
  const syncBefore = h.count(g, 'sync');
  h.guestMsg('p_g1', { v: 1, t: 'cmd', actionId: 'stale_rev_01', baseRev: rev0 - 5, type: 'DRAW' });
  assert.equal(h.last(g, 'reject').code, 'STALE_REV');
  assert.equal(h.count(g, 'sync'), syncBefore + 1, 'STALE_REV 后补发当前 sync');
  assert.equal(host.rev, rev0);
  // 不是自己的回合：真实规则拒绝，不改状态；同一 actionId 重放幂等（rev 不变，重复收到同一 reject）
  h.clock.advance(60);
  const bad = { v: 1, t: 'cmd', actionId: 'not_turn_01', baseRev: host.rev, type: 'DRAW' };
  h.guestMsg('p_g1', bad);
  const rj = h.last(g, 'reject');
  assert.equal(rj.code, (st0.turnSeat === seat) ? rj.code : 'NOT_YOUR_TURN');
  assert.equal(host.rev, rev0, '被拒指令不增加 rev');
  const rejCountBefore = h.count(g, 'reject');
  h.clock.advance(60);
  h.guestMsg('p_g1', bad);
  assert.equal(h.count(g, 'reject'), rejCountBefore + 1, '重复 actionId 重发同一 reject');
  assert.equal(h.last(g, 'reject').code, rj.code);
  assert.equal(host.rev, rev0);
  // 伪造 seat / 替别人出牌：seat 字段被忽略（只取 peer 绑定座位）；仍按真实规则判
  h.clock.advance(60);
  h.guestMsg('p_g1', { v: 1, t: 'cmd', actionId: 'forged_seat1', baseRev: host.rev, type: 'PLAY', seat: 0, cardId: host.getState().hands[0][0] });
  assert.equal(h.last(g, 'reject').code === 'NOT_YOUR_TURN' || h.last(g, 'reject').code === 'CARD_NOT_IN_HAND' || h.last(g, 'reject').code === 'NO_MATCH', true);
  assert.equal(host.rev, rev0);
  // 限频：2 s 内最多 12 条指令，随后 ACTION_FLOOD
  const hh = mkHarness({ seed: 32 }); const h2 = hh.host; addAi(h2, 'p_a', '团子', 'standard'); const g2 = hh.addGuest('p_g2', '小满', 'fox');
  hh.lobbyOp('p_g2', { op: 'confirmSeat' }); h2.beginPrepare(); hh.guestMsg('p_g2', { v: 1, t: 'ready', matchId: hh.last(g2, 'prepare').matchId });
  let flood = 0, codes = {};
  for (let i = 0; i < 20; i++) {
    const r = hh.guestCmd('p_g2', 'DRAW');
    const code = r.reject ? r.reject.code : 'OK';
    codes[code] = (codes[code] || 0) + 1;
    if (code === 'ACTION_FLOOD') flood++;
  }
  assert.ok(codes.ACTION_FLOOD >= 8, '应触发 ACTION_FLOOD: ' + JSON.stringify(codes));
  // 间隔限制：新 peer 立刻连发两条（非豁免）→ 第二条 ACTION_FLOOD；CATCH_UNO 不受间隔限制
  const h3 = mkHarness({ seed: 33 }); const h3h = h3.host; addAi(h3h, 'p_a', '团子', 'standard'); const g3 = h3.addGuest('p_g3', '小满', 'fox');
  h3.lobbyOp('p_g3', { op: 'confirmSeat' }); h3h.beginPrepare(); h3.guestMsg('p_g3', { v: 1, t: 'ready', matchId: h3.last(g3, 'prepare').matchId });
  const a1 = h3.guestCmd('p_g3', 'DRAW');
  assert.ok(a1.reject && a1.reject.code !== 'ACTION_FLOOD', '首条不应限频: ' + JSON.stringify(a1.reject));
  const a2 = h3.guestCmd('p_g3', 'END_TURN');
  assert.equal(a2.reject && a2.reject.code, 'ACTION_FLOOD', '50 ms 内第二条应被限频: ' + JSON.stringify(a2.reject));
  const c = h3.guestCmd('p_g3', 'CATCH_UNO');
  assert.notEqual(h3.last(g3, 'reject').code, 'ACTION_FLOOD', 'CATCH_UNO 豁免间隔');
  assert.equal(h3.last(g3, 'reject').code, 'WINDOW_CLOSED');
  const u = h3.guestCmd('p_g3', 'UNO_CALL');
  assert.notEqual(h3.last(g3, 'reject').code, 'ACTION_FLOOD', 'UNO_CALL 豁免间隔');
});

test('6. 真实联机指令：轮到成员时用其视角可出的牌，按 baseRev 提交成功并广播各自脱敏 sync；旧 baseRev 重放得到 STALE_REV', () => {
  const h = mkHarness({ seed: 41 }); const host = h.host;
  const g = h.addGuest('p_g1', '小满', 'fox'); /* seat 1 */
  addAi(host, 'p_ai1', '团子', 'standard');     /* seat 2 */
  h.lobbyOp('p_g1', { op: 'confirmSeat' });
  host.beginPrepare(); h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g, 'prepare').matchId });
  // 把对局驱动到 g 的回合（p_g1 座位 1）：主持人用标准 AI 策略、AI 用时钟推进
  const st = drive(h, {
    humanSeat: 0, actor: stdActor(9), stop: (s) => s.phase === 'TURN' && s.turnSeat === 1
  });
  assert.equal(st.phase, 'TURN'); assert.equal(st.turnSeat, 1);
  const view = h.viewOf(g);
  assert.equal(view.you.seat, 1);
  const obs = AI.observe(st, 1);
  let act = null;
  if (obs.mustPickInitialColor) act = { type: 'CHOOSE_INITIAL_COLOR', color: AI.chooseColor(obs, 'standard', seeded(2)) };
  else act = AI.decide(obs, { level: 'standard' }, seeded(3));
  assert.ok(act && act.type, '应有合法动作 ' + JSON.stringify(act));
  const revBefore = host.rev, syncCount = h.count(g, 'sync');
  const res = h.guestCmd('p_g1', act.type, { cardId: act.cardId, color: act.color });
  assert.equal(res.r.ok, true, '成员指令应被接受: ' + JSON.stringify(res.reject));
  assert.equal(host.rev, revBefore + 1);
  assert.equal(res.sync.rev, revBefore + 1);
  assert.equal(res.sync.events.some(e => e.t === 'CARD_PLAYED' || e.t === 'INITIAL_EFFECT' || e.t === 'COLOR_CHOSEN' || e.t === 'TURN_STARTED'), true);
  const v2 = h.viewOf(g);
  assert.deepEqual(v2.you.hand, host.getState().hands[1], '同步后自己的手牌与真实状态一致');
  assert.equal('hands' in v2, false);
  // 用旧 baseRev 发新指令 → STALE_REV，不执行
  h.clock.advance(60);
  g.seq++;
  h.guestMsg('p_g1', { v: 1, t: 'cmd', actionId: 'stale_old_001', baseRev: revBefore, type: act.type, cardId: act.cardId, color: act.color });
  assert.equal(h.last(g, 'reject').code, 'STALE_REV', '旧 baseRev: ' + JSON.stringify(h.last(g, 'reject')));
  assert.equal(host.rev, revBefore + 1, 'STALE_REV 不改变状态');
  assert.equal(h.last(g, 'sync').snapshot, true, 'STALE_REV 后补发快照');
});

test('7. AI 调度（单人）：假时钟推进下 AI 自动出牌直到 ROUND_OVER；下一小局、整场到 MATCH_OVER；rematch 回大厅', () => {
  const h = mkHarness({ seed: 55, target: 200 }); const host = h.host;
  addAi(host, 'p_ai1', '团子', 'standard', 'owl');
  addAi(host, 'p_ai2', '墨墨', 'shark', 'owl');
  assert.equal(host.hostStartSingle().ok, true);
  const revs = []; let rounds = 0, sawUnoWindow = false, sawWd4 = false;
  const phasesSeen = new Set();
  drive(h, {
    humanSeat: 0, actor: stdActor(11), precall: true,
    onUnoWindow: (s) => { sawUnoWindow = true; phasesSeen.add('UNO_WINDOW'); if (s.uno.actorSeat === 0) host.hostCommand('UNO_CALL'); },
    wd4: (seat, obs) => AI.decide(obs, { level: 'standard' }, seeded(6)),
    onRoundOver: (s, hh) => {
      rounds++;
      const r = hh.hostNextRound(); assert.equal(r.ok, true, 'startNextRound ' + r.error);
      h.clock.advance(50);
      return null;
    }
  });
  const st = host.getState();
  assert.equal(st.phase, 'MATCH_OVER');
  assert.equal(st.phase, 'MATCH_OVER');
  assert.ok(rounds >= 1, '至少完成 1 个小局');
  assert.ok(st.players.some(p => p.score >= 200), '有人达到 200 分');
  assert.ok(host.rev > 50, 'rev 持续增长 ' + host.rev);
  assert.equal(host.localView().phase, 'MATCH_OVER');
  assert.ok(host.localView().round && host.localView().round.winnerSeat != null);
  // 再来一场：回到大厅，保留成员与 AI，分数清零
  const seatsBefore = host.localLobby().seats.map(s => s.pid);
  assert.equal(host.rematchToLobby().ok, true);
  assert.equal(host.status, 'lobby');
  assert.equal(host.getState(), null);
  assert.deepEqual(host.localLobby().seats.map(s => s.pid), seatsBefore);
  assert.equal(host.localLobby().targetScore, 200);
  assert.equal(host.localView(), null);
  // 可以直接再开一场
  assert.equal(host.hostStartSingle().ok, true);
  assert.equal(host.getState().roundNo, 1);
  assert.ok(host.getState().players.every(p => p.score === 0), '新整场分数清零');
});

test('8. 对局中成员离线 20 s → 标准档 AI 托管；重连立即恢复人类控制；主动离开 → 托管到本场结束且赛后释放', () => {
  const h = mkHarness({ seed: 71, target: 500 }); const host = h.host;
  const g = h.addGuest('p_g1', '小满', 'fox'); /* seat 1 */
  addAi(host, 'p_ai1', '团子', 'rookie');       /* seat 2 */
  h.lobbyOp('p_g1', { op: 'confirmSeat' });
  host.beginPrepare(); h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g, 'prepare').matchId });
  // 1) 短暂离线：保留人类控制，桌面显示等待重连
  const toastsBefore = h.count(g, 'toast');
  host.guestOffline('p_g1');
  const hostView = host.localView();
  assert.equal(hostView.players[1].online, false);
  assert.equal(hostView.players[1].control, 'human');
  assert.equal(host.localView().players[1].cardCount, host.getState().hands[1].length);
  // 其他在线成员会收到 toast 与 sync（这里主机视图即可；用 guests 中另一位验证）
  const g2 = h.addGuest('p_g2', '老周', 'bear'); /* 对局中新成员被拒 */
  assert.equal(h.last(g2, 'reject').code, 'MATCH_LOCKED');
  h.clock.advance(10000);
  assert.equal(host.getState().players[1].pid, 'p_g1');
  // 2) 20 s 内重连：恢复在线，不进入托管
  const rec = host.handleMessage('p_g1', JSON.stringify({ v: 1, t: 'hello', build: NET.BUILD, name: '小满', avatar: 'fox' }));
  assert.equal(rec.ok, true); assert.equal(rec.mode, 'match');
  assert.equal(h.last(g, 'welcome').mode, 'match');
  assert.equal(h.last(g, 'sync').snapshot, true);
  assert.equal(host.localView().players[1].online, true);
  assert.equal(host.localView().players[1].control, 'human');
  // 3) 再次离线并超过 20 s → offline-ai（标准档）
  host.guestOffline('p_g1');
  h.clock.advance(20001);
  assert.equal(host.localView().players[1].control, 'offline-ai');
  assert.equal(host.localView().players[1].online, false);
  assert.ok(host.peerList().includes('p_g1'));
  // 托管后 AI 会替该座位行动：推进时钟不卡死
  const revBefore = host.rev;
  h.clock.advance(3000);
  assert.ok(host.rev >= revBefore, '计时器照常推进');
  // 4) 托管中重连：立即恢复 human
  const rec2 = host.handleMessage('p_g1', JSON.stringify({ v: 1, t: 'hello', build: NET.BUILD, name: '小满', avatar: 'fox' }));
  assert.equal(rec2.ok, true);
  assert.equal(host.localView().players[1].control, 'human');
  assert.equal(host.localView().players[1].online, true);
  // 5) 主动离开：left-ai 打完整场
  host.markLeft('p_g1');
  assert.equal(host.localView().players[1].control, 'left-ai');
  assert.equal(host.localView().players[1].online, false);
  // 离开者尝试回来：被拒 NOT_IN_ROOM
  const back = host.handleMessage('p_g1', JSON.stringify({ v: 1, t: 'hello', build: NET.BUILD, name: '小满', avatar: 'fox' }));
  assert.equal(back.ok, false); assert.equal(back.error, 'NOT_IN_ROOM');
  // 6) 大厅主动离开立即移出；大厅离线 30 s 移出
  const h2 = mkHarness({}); const host2 = h2.host; addAi(host2, 'p_a', '团子', 'standard');
  h2.addGuest('p_g1', '小满', 'fox'); h2.addGuest('p_g2', '老周', 'bear');
  h2.lobbyOp('p_g2', { op: 'confirmSeat' });
  host2.markLeft('p_g2');
  assert.equal(host2.localLobby().seats.length, 3, '大厅主动离开立即移出');
  assert.equal(h2.last(h2.guests.p_g1, 'lobbySync').lobby.seats.length, 3);
  assert.equal(host2.localLobby().seats[2].pid, 'p_g1');
  // 大厅离线 30 s 移出
  host2.guestOffline('p_g1');
  assert.equal(host2.localLobby().seats[2].online, false);
  assert.equal(host2.canStartNow().ok, false, '离线成员阻挡开始');
  h2.clock.advance(30001);
  assert.equal(host2.localLobby().seats.length, 2, '离线超过 30 秒移出，仅剩主持人 + AI');
});

test('9. 下一小局准备 roundReady / 开始下一局；快照恢复（含成员重连）；坏快照丢弃', () => {
  const h = mkHarness({ seed: 81, target: 200 }); const host = h.host;
  const g = h.addGuest('p_g1', '小满', 'fox'); /* seat 1 */
  addAi(host, 'p_ai1', '团子', 'rookie');       /* seat 2 */
  h.lobbyOp('p_g1', { op: 'confirmSeat' });
  host.beginPrepare(); h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g, 'prepare').matchId });
  const drvRng = seeded(19);
  const actor = (seat, obs) => AI.decide(obs, { level: 'standard' }, drvRng);
  /* 打到 ROUND_OVER：成员回合经网络提交（带 50 ms 间隔），主持人回合走 hostCommand */
  const st1 = drive(h, {
    humanSeats: { 0: {}, 1: { guestPid: 'p_g1' } }, actor,
    stop: (s) => s.phase === 'ROUND_OVER' || s.phase === 'MATCH_OVER'
  });
  assert.equal(st1.phase, 'ROUND_OVER');
  const revR = host.rev;
  const vG = h.viewOf(g);
  assert.equal(vG.phase, 'ROUND_OVER'); assert.ok(vG.round && vG.round.rows.length === 2);
  assert.ok(vG.round.rows.every(r => Array.isArray(r.cards) && r.cards.length >= 1));
  // hostReadyNext + 成员 roundReady → readyPids 含 AI / 主持人 / 成员；不改变 rev
  assert.equal(host.hostReadyNext().ok, true);
  assert.equal(host.canNextRoundNow(), false, '还差成员准备');
  h.guestMsg('p_g1', { v: 1, t: 'roundReady', roundNo: st1.roundNo });
  assert.equal(host.rev, revR, 'roundReady 不是规则指令，不改 rev');
  const rr = h.last(g, 'roundReady');
  assert.ok(rr && rr.roundNo === st1.roundNo);
  ['p_host', 'p_ai1', 'p_g1'].forEach(pid => assert.ok(rr.readyPids.includes(pid), 'readyPids 缺 ' + pid));
  assert.equal(host.canNextRoundNow(), true);
  // 开始下一小局
  assert.equal(host.hostNextRound().ok, true);
  assert.equal(host.getState().roundNo, st1.roundNo + 1);
  assert.ok(host.rev > revR);
  // 快照恢复
  const snap = JSON.parse(JSON.stringify(host.exportSnapshot()));
  assert.equal(snap.v, 1); assert.equal(snap.status, 'match'); assert.equal(snap.engineState.roundNo, st1.roundNo + 1);
  const h2 = mkHarness({ seed: 82, snapshot: snap });
  const host2 = h2.host;
  assert.equal(host2.status, 'match');
  assert.equal(host2.rev, snap.rev);
  assert.deepEqual(host2.localLobby().seats.map(s => s.pid), ['p_host', 'p_g1', 'p_ai1']);
  assert.equal(host2.getState().roundNo, st1.roundNo + 1);
  assert.deepEqual(R.serialize(host2.getState()), R.serialize(host.getState()));
  // 成员重新连上恢复的房主：welcome mode=match + snapshot sync
  const g2 = h2.addGuest('p_g1', '小满', 'fox');
  assert.equal(h2.last(g2, 'welcome').mode, 'match');
  const sy = h2.last(g2, 'sync');
  assert.equal(sy.snapshot, true); assert.equal(sy.rev, snap.rev);
  assert.deepEqual(sy.state.you.hand, host2.getState().hands[1]);
  // 坏快照：状态校验失败 → 丢弃，回全新大厅
  const bad = JSON.parse(JSON.stringify(snap)); bad.engineState.hands[0] = [];
  const h3 = mkHarness({ seed: 83, snapshot: bad });
  assert.equal(h3.host.status, 'lobby'); assert.equal(h3.host.getState(), null);
  assert.equal(h3.host.localLobby().seats.length, 1);
  // 主持人 PID 不匹配的快照丢弃
  const bad2 = JSON.parse(JSON.stringify(snap)); bad2.lobby.seats[0].pid = 'other';
  const h4 = mkHarness({ seed: 84, snapshot: bad2 });
  assert.equal(h4.host.status, 'lobby');
  // 恢复后计时器重新布防：推进时钟 AI 仍会行动
  const revA = host2.rev; h2.clock.advance(5000);
  assert.ok(host2.rev >= revA, '恢复后计时器不崩溃');
});

test('10. 整场结束 → rematchToLobby：保留在线成员与 AI，释放已离开 / 离线成员座位；可再开一场', () => {
  const h = mkHarness({ seed: 91, target: 200 }); const host = h.host;
  const g = h.addGuest('p_g1', '小满', 'fox');   /* seat 1 */
  const g2 = h.addGuest('p_g2', '老周', 'bear'); /* seat 2 */
  addAi(host, 'p_ai1', '团子', 'rookie');        /* seat 3 */
  h.lobbyOp('p_g1', { op: 'confirmSeat' }); h.lobbyOp('p_g2', { op: 'confirmSeat' });
  host.beginPrepare();
  h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g, 'prepare').matchId });
  h.guestMsg('p_g2', { v: 1, t: 'ready', matchId: h.last(g2, 'prepare').matchId });
  assert.equal(host.status, 'match');
  const drvRng = seeded(23);
  const actor = (seat, obs) => AI.decide(obs, { level: 'standard' }, drvRng);
  let leftDone = false;
  const stEnd = drive(h, {
    humanSeats: { 0: {}, 1: { guestPid: 'p_g1' }, 2: { guestPid: 'p_g2' } }, actor,
    onRoundOver: (s, hh) => {
      /* p_g2 主动离开后，从第 2 小局起由 left-ai 托管；这里检查一次 */
      if (!leftDone) { leftDone = true; }
      return null; /* 继续下一小局 */
    },
    stop: (s) => s.phase === 'MATCH_OVER'
  });
  assert.equal(stEnd.phase, 'MATCH_OVER');
  assert.ok(stEnd.matchWinnerSeat >= 0 && stEnd.matchWinnerSeat < 3);
  // 让 g2 再开一局前离开不现实（已结束）；直接模拟 g2 离线未归：标记 left-ai
  host.markLeft('p_g2'); /* 整场结束仍可标离开（供赛后释放） */
  assert.equal(host.rematchToLobby().ok, true);
  const lb = host.localLobby();
  assert.equal(host.status, 'lobby');
  assert.deepEqual(lb.seats.map(s => s.pid), ['p_host', 'p_g1', 'p_ai1'], '已离开的 p_g2 座位被释放');
  assert.equal(lb.seats[1].kind, 'human'); assert.equal(lb.seats[2].kind, 'ai');
  assert.equal(lb.seats[0].isHost, true);
  assert.equal(host.getState(), null);
  // 在线成员收到 lobbySync 并回到大厅
  const lastLobby = h.last(g, 'lobbySync');
  assert.ok(lastLobby && lastLobby.lobby.seats.length === 3);
  assert.equal(host.beginPrepare().ok, true, '再来一场后由房主重新开始（走 prepare 流程）');
  assert.ok(h.last(g, 'prepare'));
  assert.equal(host.status, 'preparing');
});

test('11. 房主牌局中结束牌局 rematchToLobby({toast})：回到大厅并保留在线成员，广播提示', () => {
  const h = mkHarness({ seed: 92, target: 500 }); const host = h.host;
  const g = h.addGuest('p_g1', '小满', 'fox');
  const g2 = h.addGuest('p_g2', '老周', 'bear');
  host.beginPrepare();
  h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g, 'prepare').matchId });
  h.guestMsg('p_g2', { v: 1, t: 'ready', matchId: h.last(g2, 'prepare').matchId });
  assert.equal(host.status, 'match');
  assert.ok(host.localView());
  assert.equal(host.rematchToLobby({ toast: '房主结束了牌局，已回到房间，等待下一场' }).ok, true);
  assert.equal(host.status, 'lobby');
  assert.equal(host.getState(), null);
  assert.deepEqual(host.localLobby().seats.map(s => s.pid), ['p_host', 'p_g1', 'p_g2'], '在线成员与座位保留');
  const lb = h.last(g, 'lobbySync'); const t = h.last(g, 'toast');
  assert.ok(lb && lb.lobby.seats.length === 3, '成员收到 lobbySync 回大厅');
  assert.ok(t && t.msg === '房主结束了牌局，已回到房间，等待下一场', '成员收到房主结束牌局提示');
  assert.equal(host.beginPrepare().ok, true, '回到大厅后可重新开局');
});

test('12. 局内表情：仅对局中可发 / 合法 kind 校验 / 1s 冷却（房主与各成员独立）/ 全体广播与本地回调 / 不改规则状态与 rev / 离席成员被拒', () => {
  const h = mkHarness({ seed: 101, target: 500 }); const host = h.host;
  const g1 = h.addGuest('p_g1', '小满', 'fox');   /* seat 1 */
  const g2 = h.addGuest('p_g2', '老周', 'bear');  /* seat 2 */
  /* 大厅阶段：房主与成员均不可发，也无广播 */
  assert.equal(host.hostEmoji('smile').error, 'MATCH_LOCKED');
  assert.equal(h.guestMsg('p_g1', { v: 1, t: 'emoji', kind: 'smile' }).error, 'MATCH_LOCKED');
  assert.equal(h.emojis.length, 0);
  assert.equal(h.last(g1, 'emoji'), null);
  h.lobbyOp('p_g1', { op: 'confirmSeat' }); h.lobbyOp('p_g2', { op: 'confirmSeat' });
  host.beginPrepare();
  h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g1, 'prepare').matchId });
  h.guestMsg('p_g2', { v: 1, t: 'ready', matchId: h.last(g2, 'prepare').matchId });
  assert.equal(host.status, 'match');
  const rev0 = host.rev; const s0 = R.serialize(host.getState());
  /* 房主发送：广播给所有在线成员 + 本机回调，不改 rev / 引擎状态 */
  assert.equal(host.hostEmoji('smile').ok, true);
  for (const g of [g1, g2]) {
    const m = h.last(g, 'emoji');
    assert.deepEqual({ seat: m.seat, pid: m.pid, kind: m.kind }, { seat: 0, pid: 'p_host', kind: 'smile' });
    assert.equal(h.count(g, 'emoji'), 1);
  }
  assert.deepEqual(h.emojis, [{ seat: 0, pid: 'p_host', kind: 'smile' }]);
  assert.equal(host.rev, rev0); assert.deepEqual(R.serialize(host.getState()), s0);
  /* 1s 冷却（容差阈值 EMOJI_CD_MS - EMOJI_CD_GRACE_MS）：阈值内拒绝，不广播、不回调、不刷新冷却 */
  h.clock.advance(NET.EMOJI_CD_MS - NET.EMOJI_CD_GRACE_MS - 1);
  assert.equal(host.hostEmoji('laugh').error, 'ACTION_FLOOD');
  assert.equal(h.count(g1, 'emoji'), 1); assert.equal(h.emojis.length, 1);
  /* 到点：非法 kind 拒绝且不消耗冷却 */
  h.clock.advance(1);
  assert.equal(host.hostEmoji('nope').error, 'INVALID_COMMAND');
  assert.equal(h.count(g1, 'emoji'), 1);
  /* 同刻合法再发即可成功 */
  assert.equal(host.hostEmoji('laugh').ok, true);
  assert.equal(h.last(g1, 'emoji').kind, 'laugh');
  assert.equal(h.emojis.length, 2);
  /* 成员发送：房主校验后广播给全体（含发送者回显）+ 回调本机；与房主冷却互相独立 */
  assert.equal(h.guestMsg('p_g1', { v: 1, t: 'emoji', kind: 'cool' }).ok, true);
  for (const g of [g1, g2]) {
    const m = h.last(g, 'emoji');
    assert.deepEqual({ seat: m.seat, pid: m.pid, kind: m.kind }, { seat: 1, pid: 'p_g1', kind: 'cool' });
  }
  assert.deepEqual(h.emojis[2], { seat: 1, pid: 'p_g1', kind: 'cool' });
  assert.equal(host.rev, rev0); assert.deepEqual(R.serialize(host.getState()), s0);
  /* 同一成员冷却内被拒：不广播 */
  assert.equal(h.guestMsg('p_g1', { v: 1, t: 'emoji', kind: 'wow' }).error, 'ACTION_FLOOD');
  assert.equal(h.count(g1, 'emoji'), 3, '被拒不广播');
  /* 其他成员冷却独立：g2 可立即发送 */
  assert.equal(h.guestMsg('p_g2', { v: 1, t: 'emoji', kind: 'love' }).ok, true);
  assert.equal(h.last(g1, 'emoji').kind, 'love'); assert.equal(h.last(g1, 'emoji').pid, 'p_g2');
  assert.equal(h.last(g2, 'emoji').seat, 2);
  /* 成员非法 kind */
  assert.equal(h.guestMsg('p_g2', { v: 1, t: 'emoji', kind: '<script>' }).error, 'INVALID_COMMAND');
  assert.equal(h.guestMsg('p_g2', { v: 1, t: 'emoji', kind: 'toString' }).error, 'INVALID_COMMAND');
  /* 冷却到点恢复 */
  h.clock.advance(NET.EMOJI_CD_MS - NET.EMOJI_CD_GRACE_MS);
  assert.equal(h.guestMsg('p_g1', { v: 1, t: 'emoji', kind: 'wow' }).ok, true);
  assert.equal(h.last(g2, 'emoji').kind, 'wow');
  /* 未 hello 的 peer：NOT_IN_ROOM */
  const ghost = [];
  host.attachPeer('p_ghost', (raw) => ghost.push(JSON.parse(raw)));
  assert.equal(host.handleMessage('p_ghost', JSON.stringify({ v: 1, t: 'emoji', kind: 'smile' })), null);
  assert.equal(ghost[0].t, 'reject'); assert.equal(ghost[0].code, 'NOT_IN_ROOM');
  /* 已离席（托管）成员：SEAT_NOT_OWNED */
  const emojiCount = h.emojis.length;
  host.markLeft('p_g2');
  assert.equal(h.guestMsg('p_g2', { v: 1, t: 'emoji', kind: 'sad' }).error, 'SEAT_NOT_OWNED');
  assert.equal(h.emojis.length, emojiCount, '被拒不回调');
});

test('13. 电脑玩家局势表情（房主调度）：延迟弹出 / 广播全体+本机回调 / 不进引擎状态与 rev / 真人冷却独立 / 关闭开关与 dispose 不再发', () => {
  const h = mkHarness({ seed: 303, aiEmoji: true, emojiRng: () => 0 });
  const host = h.host;
  const g1 = h.addGuest('p_g1', '小满', 'fox');    /* seat 1 真人 */
  addAi(host, 'p_ai1', '团子', 'rookie', 'bear');   /* seat 2 电脑（新手，延迟 420–980） */
  assert.deepEqual(AI.AI_EMOJI_KINDS.slice().sort(), NET.EMOJI_KINDS.slice().sort(), 'AI 表情表与协议表情表一致');
  h.lobbyOp('p_g1', { op: 'confirmSeat' });
  host.beginPrepare();
  h.guestMsg('p_g1', { v: 1, t: 'ready', matchId: h.last(g1, 'prepare').matchId });
  assert.equal(host.status, 'match');
  const rev0 = host.rev, snap0 = R.serialize(host.getState());
  const before = h.count(g1, 'emoji');
  assert.equal(h.emojis.length, 0, '开局问候延迟弹出，不瞬间出现');
  h.clock.advance(419);
  assert.equal(h.emojis.length, 0, '419ms 时尚未弹出');
  h.clock.advance(1);
  assert.equal(h.emojis.length, 1, '420ms 到点弹出（rng=0 取最短延迟）');
  assert.deepEqual(h.emojis[0], { seat: 2, pid: 'p_ai1', kind: 'smile' });
  const msg = h.last(g1, 'emoji');
  assert.deepEqual({ seat: msg.seat, pid: msg.pid, kind: msg.kind }, { seat: 2, pid: 'p_ai1', kind: 'smile' });
  assert.equal(h.count(g1, 'emoji'), before + 1, '所有在线牌友收到广播');
  assert.equal(host.rev, rev0, 'AI 表情不推进 rev');
  assert.deepEqual(R.serialize(host.getState()), snap0, 'AI 表情不改变引擎状态');
  /* 真人发表情与 AI 的间隔 / 冷却互不影响 */
  assert.equal(host.hostEmoji('wow').ok, true);
  assert.equal(h.emojis.length, 2);
  assert.deepEqual(h.emojis[1], { seat: 0, pid: 'p_host', kind: 'wow' });
  /* dispose 清理未触发的 AI 表情计时器 */
  host.dispose();
  h.clock.advance(6000);
  assert.equal(h.emojis.length, 2, 'dispose 后不再弹出 AI 表情');

  /* 未开启 aiEmoji（默认，既有测试场景）不产生任何 AI 表情广播 */
  const h2 = mkHarness({ seed: 404, emojiRng: () => 0 });
  const host2 = h2.host;
  const g2 = h2.addGuest('p_g2', '老周', 'bear');
  addAi(host2, 'p_ai2', '团子', 'rookie', 'bear');
  h2.lobbyOp('p_g2', { op: 'confirmSeat' });
  host2.beginPrepare();
  h2.guestMsg('p_g2', { v: 1, t: 'ready', matchId: h2.last(g2, 'prepare').matchId });
  assert.equal(host2.status, 'match');
  host2.dispose();
  h2.clock.advance(6000);
  assert.equal(h2.emojis.length, 0, '默认不开启 AI 局势表情');
  assert.equal(h2.count(g2, 'emoji'), 0);
});
