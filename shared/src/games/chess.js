/**
 * 象棋引擎（亲子版，纯函数零依赖）⚓kids 象棋。
 *
 * 盘面：9 列 × 10 行，一维数组 90（idx = row*9 + col）。row 0 = 黑方底线（上），row 9 = 红方底线（下）。
 * 棋子编码：红=大写 K帥 A仕 B相 N馬 R車 C炮 P兵，黑=小写 k將 a士 b象 n馬 r車 c炮 p卒，空='.'。
 * side：'r'（红，先行）/ 'b'（黑）。将帅照面按「被将军」处理（走法过滤天然禁照面）。
 * 规则口径：士象不过河、马蹩腿、象塞眼、炮隔子打、兵过河横走；无子可动（将死/困毙）判负（困毙=负，标准中国规则）。
 * AI：negamax + alpha-beta（默认深度 2）+ 子力价值表 + 兵过河加成 + 吃子优先排序。
 * 亲子简化：不判长将/长捉（kids 局几乎不会出现，出现由玩家自觉）。
 */

export const ROWS = 10;
export const COLS = 9;
export const EMPTY = '.';
const idx = (row, col) => row * COLS + col;
export const rcOf = (i) => [(i / COLS) | 0, i % COLS];
const inB = (row, col) => row >= 0 && row < ROWS && col >= 0 && col < COLS;

/** 初始局面（红在下先行）。row0 黑底线：r n b a k a b n r？——象棋黑方：車馬象士將士象馬車 */
export function initialBoard() {
  const b = new Array(ROWS * COLS).fill(EMPTY);
  const back = ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r'];
  for (let c = 0; c < 9; c++) {
    b[idx(0, c)] = back[c];            // 黑底线
    b[idx(2, c)] = (c === 1 || c === 7) ? 'c' : EMPTY;  // 黑炮（二/八路 → col 1,7）
    b[idx(3, c)] = c % 2 === 0 ? 'p' : EMPTY;  // 黑卒（1/3/5/7/9 路 → col 0,2,4,6,8）
    b[idx(9, c)] = back[c].toUpperCase();      // 红底线
    b[idx(7, c)] = (c === 1 || c === 7) ? 'C' : EMPTY;  // 红炮（二/八路，二线）
    b[idx(6, c)] = c % 2 === 0 ? 'P' : EMPTY;  // 红兵（卒林线，1/3/5/7/9 路）
  }
  return b;
}

export const pieceSide = (p) => (p === EMPTY ? null : p === p.toUpperCase() ? 'r' : 'b');
export const sideOf = (p) => (p === p.toUpperCase() ? 'r' : 'b');

/** 九宫：红 rows 7-9 cols 3-5；黑 rows 0-2 cols 3-5 */
const inPalace = (row, col, side) => col >= 3 && col <= 5 && (side === 'r' ? row >= 7 : row <= 2);
/** 本方半场（象/士不可越河）：红 rows 5-9，黑 rows 0-4 */
const ownHalf = (row, side) => (side === 'r' ? row >= 5 : row <= 4);

/** 单子伪走法（不含「送将/照面」过滤） */
function pieceMoves(b, i) {
  const p = b[i];
  if (!p || p === EMPTY) return [];
  const side = sideOf(p);
  const [row, col] = rcOf(i);
  const lower = p.toLowerCase();
  const out = [];
  const push = (r, c) => {
    if (!inB(r, c)) return false;
    const t = b[idx(r, c)];
    if (t !== EMPTY && sideOf(t) === side) return false;
    out.push({ from: i, to: idx(r, c) });
    return t === EMPTY; // 可继续滑行
  };
  if (lower === 'r') {
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let r = row + dr, c = col + dc;
      while (inB(r, c)) { if (!push(r, c)) break; r += dr; c += dc; }
    }
  } else if (lower === 'c') {
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let r = row + dr, c = col + dc, jumped = false;
      while (inB(r, c)) {
        const t = b[idx(r, c)];
        if (!jumped) {
          if (t === EMPTY) out.push({ from: i, to: idx(r, c) });
          else jumped = true;
        } else if (t !== EMPTY) {
          if (sideOf(t) !== side) out.push({ from: i, to: idx(r, c) });
          break;
        }
        r += dr; c += dc;
      }
    }
  } else if (lower === 'n') {
    // v2.43c 修正马步表：日字八点（±1,±2 / ±2,±1），腿=先直走一格处。旧表误写「直两格+斜一格」导致马全盘乱走。
    const LEG = [
      [-2, -1, -1, 0], [-2, 1, -1, 0],   // 上跳二，腿=上格
      [2, -1, 1, 0], [2, 1, 1, 0],       // 下跳二，腿=下格
      [-1, -2, 0, -1], [1, -2, 0, -1],   // 左跳二，腿=左格
      [-1, 2, 0, 1], [1, 2, 0, 1],       // 右跳二，腿=右格
    ];
    for (const [dr, dc, lr, lc] of LEG) {
      if (!inB(row + lr, col + lc) || b[idx(row + lr, col + lc)] !== EMPTY) continue; // 蹩马腿
      push(row + dr, col + dc);
    }
  } else if (lower === 'b') {
    for (const [dr, dc] of [[-2, -2], [-2, 2], [2, -2], [2, 2]]) {
      const r = row + dr, c = col + dc;
      if (!inB(r, c) || !ownHalf(r, side)) continue;          // 不过河
      if (b[idx(row + dr / 2, col + dc / 2)] !== EMPTY) continue; // 塞象眼
      push(r, c);
    }
  } else if (lower === 'a') {
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const r = row + dr, c = col + dc;
      if (!inPalace(r, c, side)) continue;
      push(r, c);
    }
  } else if (lower === 'k') {
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const r = row + dr, c = col + dc;
      if (!inPalace(r, c, side)) continue;
      push(r, c);
    }
  } else if (lower === 'p') {
    const fwd = side === 'r' ? -1 : 1; // 红兵向上（row 减小）
    push(row + fwd, col);
    const crossed = side === 'r' ? row <= 4 : row >= 5; // 已过河
    if (crossed) { push(row, col - 1); push(row, col + 1); }
  }
  return out;
}

/** side 的将/帅位置；找不到返回 -1（被吃即输的兜底由 status 处理） */
export function findKing(b, side) {
  const k = side === 'r' ? 'K' : 'k';
  for (let i = 0; i < b.length; i++) if (b[i] === k) return i;
  return -1;
}

/** side 是否被将军（含将帅照面=互将）。实现：扫描所有敌子伪走法是否命中将位。 */
export function isInCheck(b, side) {
  const k = findKing(b, side);
  if (k < 0) return true; // 将没了=输
  const foe = side === 'r' ? 'b' : 'r';
  // 将帅照面：同列且中间全空
  const ek = findKing(b, foe);
  if (ek >= 0) {
    const [kr, kc] = rcOf(k);
    const [er, ec] = rcOf(ek);
    if (kc === ec) {
      let clear = true;
      const [lo, hi] = kr < er ? [kr, er] : [er, kr];
      for (let r = lo + 1; r < hi; r++) if (b[idx(r, kc)] !== EMPTY) { clear = false; break; }
      if (clear) return true;
    }
  }
  for (let i = 0; i < b.length; i++) {
    const p = b[i];
    if (p === EMPTY || sideOf(p) !== foe) continue;
    for (const m of pieceMoves(b, i)) {
      if (m.to === k) return true;
    }
  }
  return false;
}

/** 合法走法（过滤走后被将军/照面） */
export function legalMoves(b, side) {
  const out = [];
  for (const m of genMoves(b, side)) {
    const nb = applyMove(b, m);
    if (!isInCheck(nb, side)) out.push(m);
  }
  return out;
}

function genMoves(b, side) {
  const out = [];
  for (let i = 0; i < b.length; i++) {
    const p = b[i];
    if (p !== EMPTY && sideOf(p) === side) out.push(...pieceMoves(b, i));
  }
  return out;
}

export function applyMove(b, m) {
  const nb = b.slice();
  nb[m.to] = nb[m.from];
  nb[m.from] = EMPTY;
  return nb;
}

/** side 是否已败：无合法走法（将死或困毙皆判负）。 */
export function isLost(b, side) {
  if (findKing(b, side) < 0) return true;
  return legalMoves(b, side).length === 0;
}

/** 局面评估（红视角，正值红优）。亲子版：子力 + 兵过河加成。 */
const VAL = { k: 10000, r: 90, c: 45, n: 40, b: 20, a: 20, p: 10 };
function evalBoard(b) {
  let s = 0;
  for (let i = 0; i < b.length; i++) {
    const p = b[i];
    if (p === EMPTY) continue;
    const [row] = rcOf(i);
    const lower = p.toLowerCase();
    const sign = pieceSide(p) === 'r' ? 1 : -1;
    let v = VAL[lower] || 0;
    if (lower === 'p') {
      const crossed = pieceSide(p) === 'r' ? row <= 4 : row >= 5;
      if (crossed) v += 10; // 过河兵约等于一个弱马
    }
    s += sign * v;
  }
  return s;
}

/** AI：negamax + alpha-beta + 吃子优先排序。返回 { from, to } 或 null。 */
export function aiBestMove(b, side, depth = 2, rand = Math.random) {
  const moves = legalMoves(b, side);
  if (!moves.length) return null;
  const foe = side === 'r' ? 'b' : 'r';
  // 吃子优先排序（对方大子在前），提升剪枝效率
  moves.sort((x, y) => {
    const tx = b[x.to] !== EMPTY ? VAL[b[x.to].toLowerCase()] : 0;
    const ty = b[y.to] !== EMPTY ? VAL[b[y.to].toLowerCase()] : 0;
    return ty - tx;
  });
  let best = null, bestScore = -Infinity;
  let alpha = -Infinity;
  for (const m of moves) {
    const nb = applyMove(b, m);
    const sc = -negamax(nb, foe, depth - 1, -Infinity, -alpha) + (rand() * 2 - 1); // 微随机防同局同谱
    if (sc > bestScore) { bestScore = sc; best = m; }
    if (sc > alpha) alpha = sc;
  }
  return best;
}

function negamax(b, side, depth, alpha, beta) {
  if (isLost(b, side)) return -10000 - depth; // 越早被将死越差
  if (depth <= 0) {
    const s = evalBoard(b);
    return side === 'r' ? s : -s;
  }
  const foe = side === 'r' ? 'b' : 'r';
  const moves = legalMoves(b, side);
  if (!moves.length) return -10000 - depth;
  moves.sort((x, y) => {
    const tx = b[x.to] !== EMPTY ? VAL[b[x.to].toLowerCase()] : 0;
    const ty = b[y.to] !== EMPTY ? VAL[b[y.to].toLowerCase()] : 0;
    return ty - tx;
  });
  let best = -Infinity;
  for (const m of moves) {
    const nb = applyMove(b, m);
    const sc = -negamax(nb, foe, depth - 1, -beta, -alpha);
    if (sc > best) best = sc;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}
