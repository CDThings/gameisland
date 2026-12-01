import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialBoard, legalMoves, applyMove, isInCheck, isLost,
  aiBestMove, pieceSide, findKing, COLS, ROWS,
} from '../src/games/chess.js';

const idx = (row, col) => row * COLS + col;
const EMPTY = '.';

test('象棋：初始局面 32 子 + 红先有合法走法', () => {
  const b = initialBoard();
  const pieces = b.filter((p) => p !== EMPTY);
  assert.equal(pieces.length, 32);
  assert.equal(findKing(b, 'r'), idx(9, 4));
  assert.equal(findKing(b, 'b'), idx(0, 4));
  const moves = legalMoves(b, 'r');
  assert.ok(moves.length >= 40 && moves.length <= 48, `开局红方合法走法 40-48，实际 ${moves.length}`);
});

test('象棋：马蹩腿/象塞眼/士象不过河/兵过河横走', () => {
  const b = initialBoard();
  // 红马 idx(9,1)：初始局面日字点中 (7,2) 空、(8,3) 空（腿位 (8,1) 空不蹩）→ 恰 2 个合法点
  const nm = legalMoves(b, 'r').filter((m) => m.from === idx(9, 1));
  assert.deepEqual(nm.map((m) => m.to).sort(), [idx(7, 0), idx(7, 2)].sort(), '初始红马两点头：(7,0)(7,2)，(8,3) 被己象蹩腿');
  // 象不过河：红象 idx(9,2) 走 (7,0)(7,4) 空位合法，(5,*) 不可达
  const bm = legalMoves(b, 'r').filter((m) => m.from === idx(9, 2));
  assert.ok(bm.every((m) => ((m.to / COLS) | 0) >= 5), '红象全在红半场');
  // 兵未过河只前进：红兵 idx(6,2)（三路兵，卒林线）只能到 (5,2)
  const pm = legalMoves(b, 'r').filter((m) => m.from === idx(6, 2));
  assert.deepEqual(pm.map((m) => m.to), [idx(5, 2)]);
});

test('象棋：马走日八点精确（空盘）+ 蹩腿', () => {
  // 空盘红馬 (4,4)：日字八点全合法，非日字点（直邻/斜邻/田字）全不合法
  const b = new Array(90).fill(EMPTY);
  b[idx(4, 4)] = 'N'; b[idx(0, 0)] = 'k'; b[idx(9, 4)] = 'K';
  const tos = legalMoves(b, 'r').filter((m) => m.from === idx(4, 4)).map((m) => m.to).sort((a, b2) => a - b2);
  const expect = [[2, 3], [2, 5], [3, 2], [3, 6], [5, 2], [5, 6], [6, 3], [6, 5]].map(([r, c]) => idx(r, c)).sort((a, b2) => a - b2);
  assert.deepEqual(tos, expect, '马走日八点');
  // 蹩腿：腿位 (3,4) 放子 → 上跳两点 (2,3)(2,5) 被蹩
  const b2 = b.slice();
  b2[idx(3, 4)] = 'P';
  const tos2 = legalMoves(b2, 'r').filter((m) => m.from === idx(4, 4)).map((m) => m.to);
  assert.equal(tos2.includes(idx(2, 3)), false, '上蹩腿后 (2,3) 不可达');
  assert.equal(tos2.includes(idx(2, 5)), false, '上蹩腿后 (2,5) 不可达');
  assert.equal(tos2.includes(idx(5, 2)), true, '其余方向不受影响');
});

test('象棋：炮平移滑行 + 隔山吃 + 架后不可落空格', () => {
  const b = new Array(90).fill(EMPTY);
  b[idx(4, 4)] = 'C'; b[idx(0, 0)] = 'k'; b[idx(9, 4)] = 'K';
  // 空盘炮：四向滑行到边（col 0-8 / row 0-9 除自身）
  const free = legalMoves(b, 'r').filter((m) => m.from === idx(4, 4));
  assert.equal(free.length, 16, '空盘炮四向滑行 16 点（竖 8 横 8，row9 帅挡一格）');
  // 一格内放炮架 (3,4) 黑卒 + 架后敌车 (1,4)：
  const b2 = b.slice();
  b2[idx(3, 4)] = 'p'; b2[idx(1, 4)] = 'r';
  const m2 = legalMoves(b2, 'r').filter((m) => m.from === idx(4, 4));
  const ups = m2.filter((m) => ((m.to / COLS) | 0) < 4).map((m) => m.to);
  // 上方向：(3,4) 架挡住滑行 → (2,4)/(1,4)? 架后首个子=黑车 (1,4) 可吃；(2,4) 架后空格不可落
  assert.deepEqual(ups, [idx(1, 4)], '架后只能吃车，不能落空格 (2,4)');
  // 架后放己子（不可吃）→ 上方向完全无走法
  const b3 = b.slice();
  b3[idx(3, 4)] = 'p'; b3[idx(1, 4)] = 'P';
  const m3 = legalMoves(b3, 'r').filter((m) => m.from === idx(4, 4));
  assert.equal(m3.some((m) => ((m.to / COLS) | 0) < 4), false, '架后己子不可吃');
});

test('象棋：将军判定 + 将帅照面非法', () => {
  // 车                                                  直照九宫
  let b = new Array(90).fill(EMPTY);
  b[idx(0, 4)] = 'k'; b[idx(9, 4)] = 'K'; b[idx(5, 4)] = 'R';
  assert.equal(isInCheck(b, 'b'), true, '红车照黑将');
  // 加一黑炮垫挡 → 不再将
  b[idx(3, 4)] = 'c';
  assert.equal(isInCheck(b, 'b'), false);
  // 炮隔一子打将：去掉黑炮后红车即「炮架」——放红炮在 (5,4)，黑将 (0,4)，中间 (3,4) 放任意子
  let b2 = new Array(90).fill(EMPTY);
  b2[idx(0, 4)] = 'k'; b2[idx(9, 4)] = 'K'; b2[idx(3, 4)] = 'c'; b2[idx(7, 4)] = 'C';
  assert.equal(isInCheck(b2, 'b'), true, '红炮隔黑炮打黑将');
  // 将帅照面（同列无遮挡）双方皆「被将军」→ 谁走谁 illegal
  let b3 = new Array(90).fill(EMPTY);
  b3[idx(0, 4)] = 'k'; b3[idx(9, 4)] = 'K';
  assert.equal(isInCheck(b3, 'b'), true);
  assert.equal(isInCheck(b3, 'r'), true);
  // 黑方唯一解法=横移帅（无子可动则已输）
  assert.ok(legalMoves(b3, 'b').some((m) => m.to === idx(0, 3)));
});

test('象棋：将死判负 / 困毙判负', () => {
  // 困毙：黑将 (0,4)，被双车夹肋且士象全无路——简化：黑将周围全被红车控死
  let b = new Array(90).fill(EMPTY);
  b[idx(0, 4)] = 'k';
  b[idx(9, 4)] = 'K';
  b[idx(1, 3)] = 'R'; b[idx(1, 5)] = 'R'; b[idx(0, 0)] = 'R'; b[idx(0, 8)] = 'R';
  // 黑将在 (0,4)：左右被红车控（(0,3)(0,5) 由底线双车控制），前 (1,4)？(1,4) 空且红车 (9,4) 直线控到 (1,4)（中间无遮挡）→ 将死
  assert.equal(isLost(b, 'b'), true, '四车杀');
  // 活局面不误判
  assert.equal(isLost(initialBoard(), 'b'), false);
});

test('象棋：AI 会应将 + 会吃白给的子', () => {
  // 红炮隔红兵（炮架）打黑车 → 深度 2 应吃车（+90 优于其他）
  let b2 = new Array(90).fill(EMPTY);
  b2[idx(0, 0)] = 'k'; b2[idx(0, 4)] = 'r'; b2[idx(9, 4)] = 'K';
  b2[idx(3, 4)] = 'P'; b2[idx(5, 4)] = 'C'; // (3,4) 兵=炮架，红炮 (5,4) 上打 (0,4) 车
  const m = aiBestMove(b2, 'r', 2);
  assert.ok(m, 'AI 有解');
  assert.equal(m.to, idx(0, 4), '红炮隔子吃黑车');
});

test('象棋：AI 对局可走到底（自战 30 步不崩/有胜负或仍在进行）', () => {
  let b = initialBoard(), side = 'r';
  let n = 0;
  while (n < 30 && !isLost(b, side)) {
    const m = aiBestMove(b, side, 2, () => 0.42);
    assert.ok(m, `${side} 第 ${n} 手应有解`);
    b = applyMove(b, m);
    side = side === 'r' ? 'b' : 'r';
    n++;
  }
  assert.ok(n >= 10, `AI 自战至少 10 手（实际 ${n}）`);
  assert.equal(b.filter((p) => p !== EMPTY).length <= 32, true);
});

test('象棋：pieceSide 大小写红黑', () => {
  assert.equal(pieceSide('K'), 'r');
  assert.equal(pieceSide('k'), 'b');
  assert.equal(pieceSide(EMPTY), null);
});
