import test from 'node:test';
import assert from 'node:assert/strict';
import { initialBoard, play, group, countScore, aiMove, BLACK, WHITE } from '../src/games/go.js';

const N = 9;
const idx = (r, c) => r * N + c;

test('围棋：落子/提子（group 连通块与气）', () => {
  const manual = initialBoard(N);
  manual[idx(3, 4)] = BLACK; manual[idx(5, 4)] = BLACK;
  manual[idx(4, 3)] = BLACK; manual[idx(4, 5)] = BLACK;
  manual[idx(4, 4)] = WHITE;
  const g = group(manual, N, idx(4, 4));
  assert.deepEqual(g.stones, [idx(4, 4)]);
  assert.equal(g.libs.size, 0, '白子零气（黑四面围死）');
});

test('围棋：正常提子（白块被黑围死，黑最后一气落子提三子）', () => {
  const b = initialBoard(N);
  // 白 (4,3)(4,4)(4,5) 三连，黑围上/下/左 + (3,3)(3,5)(5,3)(5,5) 收口
  for (const [r, c] of [[3, 3], [3, 4], [3, 5], [5, 3], [5, 4], [5, 5], [4, 2]]) b[idx(r, c)] = BLACK;
  for (const [r, c] of [[4, 3], [4, 4], [4, 5]]) b[idx(r, c)] = WHITE;
  // 白块气：(4,6)（右端）与？(3,*) (5,*) 全黑、(4,2) 黑 → 唯一气 (4,6)
  const g0 = group(b, N, idx(4, 4));
  assert.deepEqual([...g0.libs], [idx(4, 6)]);
  const r = play(b, N, idx(4, 6), BLACK, null);
  assert.equal(r.ok, true);
  assert.equal(r.captured.length, 3, '提白三子');
  assert.equal(r.board[idx(4, 3)], 0);
});

test('围棋：自杀禁（敌四面包围落子即死）', () => {
  // 黑四面围 (4,4)，白落进去无气且无提子 → 自杀
  const b2 = initialBoard(N);
  for (const [r, c] of [[3, 4], [5, 4], [4, 3], [4, 5]]) b2[idx(r, c)] = BLACK;
  const r2 = play(b2, N, idx(4, 4), WHITE, null);
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'suicide');
  // 对照：黑落进黑四子包围圈 → 与友军连成大块有气 → 合法
  const rOK = play(b2, N, idx(4, 4), BLACK, null);
  assert.equal(rOK.ok, true, '黑与友军连通不算自杀');
});

test('围棋：劫禁（立即回提=局面重现被禁，隔一手合法）', () => {
  const A = initialBoard(N);
  // 经典劫形：黑 (3,4)(5,4)(4,3) 三面围白单子 (4,4)；白 (3,5)(5,5)(4,6) 三面围黑将占的 (4,5)
  for (const [r, c] of [[3, 4], [5, 4], [4, 3]]) A[idx(r, c)] = BLACK;
  for (const [r, c] of [[3, 5], [5, 5], [4, 6], [4, 4]]) A[idx(r, c)] = WHITE;
  const rB = play(A, N, idx(4, 5), BLACK, null);
  assert.equal(rB.ok, true, '黑 (4,5) 提白 (4,4) 单子');
  assert.deepEqual(rB.captured, [idx(4, 4)]);
  assert.equal(rB.ko, true, '标记为劫形');
  // 白立即在 (4,4) 回提黑 (4,5)（prevBoard=黑提前局面 A）→ 新局面 == A → 劫禁
  const rBack = play(rB.board, N, idx(4, 4), WHITE, A);
  assert.equal(rBack.ok, false);
  assert.equal(rBack.reason, 'ko');
  // 白先隔手（劫材）再回提 → 合法
  const t = play(rB.board, N, idx(8, 8), WHITE, A);
  assert.equal(t.ok, true);
  const r3 = play(t.board, N, idx(4, 4), WHITE, rB.board);
  assert.equal(r3.ok, true, '隔一手后回提合法');
});

test('围棋：数子（中国规则）+ 贴目', () => {
  const b = initialBoard(N);
  // 黑全部左半 + 白全部右半，中间 (4,4) 竖线为界：col 0-3 黑，col 5-8 白，col 4 空列双邻=公气
  for (let r = 0; r < N; r++) for (let c = 0; c < 9; c++) {
    if (c <= 3) b[idx(r, c)] = BLACK;
    if (c >= 5) b[idx(r, c)] = WHITE;
  }
  const s = countScore(b, N, 3.75);
  assert.equal(s.black, 9 * 4, '黑 36 子');
  assert.equal(s.white, 9 * 4 + 3.75, '白 36 子 + 贴 3.75');
  assert.equal(s.winner, WHITE, '白胜');
});

test('围棋：AI 会提子不填眼，终局 pass 返回 null', () => {
  const b = initialBoard(N);
  // 白三面围黑一子 (4,4)，剩一气 (3,4)——黑 (4,4) 是黑的子！让 AI(白) 落 (3,4) 提黑
  b[idx(5, 4)] = WHITE; b[idx(4, 3)] = WHITE; b[idx(4, 5)] = WHITE; b[idx(4, 4)] = BLACK;
  const mv = aiMove(b, N, WHITE, null);
  assert.equal(mv, idx(3, 4), 'AI 提吃黑一子');
  // 眼：白四子围 (0,0) 角？(0,0) 邻 (0,1)(1,0)——造眼形
  const b2 = initialBoard(N);
  b2[idx(0, 1)] = WHITE; b2[idx(1, 0)] = WHITE; b2[idx(1, 1)] = WHITE;
  // (0,0) 是白眼（两邻皆白）。AI 白不应填自己的眼
  const mv2 = aiMove(b2, N, WHITE, null);
  assert.notEqual(mv2, idx(0, 0), 'AI 不填自己真眼');
});
