/**
 * 围棋引擎（亲子版，纯函数零依赖）⚓kids 围棋。
 *
 * 盘面：N×N（9/13 路）一维数组，0=空 1=黑 2=白。黑先。
 * 规则：中国规则数子（黑贴 3.75 子）；落子提无气敌块；自杀禁；劫禁=「本手后局面与两手前局面相同」（简单劫判定，覆盖打劫回提循环）。
 * 双方连续 pass → 终局数子。AI（白）：提子/救子/打吃/好点启发式，禁填真眼。
 */

export const BLACK = 1, WHITE = 2;

export function initialBoard(n) {
  return new Array(n * n).fill(0);
}
export const rcOf = (i, n) => [(i / n) | 0, i % n];
const neighbors = (i, n) => {
  const [r, c] = rcOf(i, n);
  const out = [];
  if (r > 0) out.push(i - n);
  if (r < n - 1) out.push(i + n);
  if (c > 0) out.push(i - 1);
  if (c < n - 1) out.push(i + 1);
  return out;
};

/** 同色连通块 + 气集合 */
export function group(b, n, i) {
  const color = b[i];
  const stones = [i];
  const seen = new Set([i]);
  const libs = new Set();
  for (let k = 0; k < stones.length; k++) {
    for (const j of neighbors(stones[k], n)) {
      if (b[j] === 0) libs.add(j);
      else if (b[j] === color && !seen.has(j)) { seen.add(j); stones.push(j); }
    }
  }
  return { stones, libs };
}

/**
 * 落子。prevBoard=上一手之前局面（用于劫禁：本手后局面不得与 prevBoard 相同）。
 * 返回 { ok:true, board, captured:[i...], ko } 或 { ok:false, reason }
 */
export function play(b, n, i, color, prevBoard) {
  if (b[i] !== 0) return { ok: false, reason: 'occupied' };
  const nb = b.slice();
  nb[i] = color;
  const foe = color === BLACK ? WHITE : BLACK;
  const captured = [];
  for (const j of neighbors(i, n)) {
    if (nb[j] === foe) {
      const g = group(nb, n, j);
      if (g.libs.size === 0) {
        for (const s of g.stones) { nb[s] = 0; if (!captured.includes(s)) captured.push(s); }
      }
    }
  }
  const own = group(nb, n, i);
  if (own.libs.size === 0) return { ok: false, reason: 'suicide' }; // 自杀禁（未提子且无气）
  if (prevBoard && sameBoard(nb, prevBoard)) return { ok: false, reason: 'ko' };   // 劫禁（局面重现）
  return { ok: true, board: nb, captured, ko: captured.length === 1 && own.stones.length === 1 && own.libs.size === 1 };
}

function sameBoard(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 数子（中国规则）：子 + 围空；komi=黑贴目（子数，标准 3.75）。空域只邻一色归该色，双邻=公气。 */
export function countScore(b, n, komi = 3.75) {
  const visited = new Array(n * n).fill(false);
  let black = 0, white = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === BLACK) black++;
    else if (b[i] === WHITE) white++;
    else if (!visited[i]) {
      const region = [i];
      visited[i] = true;
      let touchB = false, touchW = false;
      for (let k = 0; k < region.length; k++) {
        for (const j of neighbors(region[k], n)) {
          if (b[j] === 0) { if (!visited[j]) { visited[j] = true; region.push(j); } }
          else if (b[j] === BLACK) touchB = true;
          else touchW = true;
        }
      }
      if (touchB && !touchW) black += region.length;
      else if (touchW && !touchB) white += region.length;
      // 双邻（公气）不计分
    }
  }
  const wTotal = white + komi;
  return { black, white: wTotal, winner: black > wTotal ? BLACK : WHITE, diff: Math.abs(black - wTotal) };
}

/** 真眼（四邻全己子）——AI 禁填 */
function isEye(b, n, i, color) {
  for (const j of neighbors(i, n)) if (b[j] !== color) return false;
  return true;
}

/** AI（默认白）：提子 > 救被打吃己子 > 打吃敌子 > 位置分（角/星/三线偏好，一线罚分）+ 随机。
 *  盘面过半且无正分点 → pass（返回 null）。 */
export function aiMove(b, n, color = WHITE, prevBoard, rand = Math.random) {
  const foe = color === BLACK ? WHITE : BLACK;
  const lineBias = (i) => {
    const [r, c] = rcOf(i, n);
    const dr = Math.min(r, n - 1 - r), dc = Math.min(c, n - 1 - c);
    const edge = Math.min(dr, dc);
    if (edge === 0) return -20;                 // 一线
    if (edge === 1) return 6;                   // 二线
    if (edge === 2) return 12;                  // 三线（好）
    return 4;                                   // 中腹
  };
  let best = null, bestScore = 0.5; // 低于 0.5 的点不值得下（宁 pass）
  for (let i = 0; i < b.length; i++) {
    if (b[i] !== 0) continue;
    if (isEye(b, n, i, color)) continue;
    const r = play(b, n, i, color, prevBoard);
    if (!r.ok) continue;
    let s = lineBias(i) + rand() * 4;
    if (r.captured.length) s += 30 + r.captured.length * 10;          // ① 提子
    // ② 救被打吃的己块（落子后该块气从 1 → 多）
    for (const j of neighbors(i, n)) {
      if (b[j] === color) {
        const before = group(b, n, j);
        if (before.libs.size === 1) {
          const after = group(r.board, n, j);
          if (after.libs.size >= 2) s += 25;
        }
      }
      // ③ 打吃敌块（使其 1 气）
      if (b[j] === foe) {
        const g = group(r.board, n, j);
        if (g.libs.size === 1) s += 20;
      }
    }
    if (s > bestScore) { bestScore = s; best = i; }
  }
  return best; // null = pass
}
