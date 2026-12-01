<script setup>
// v2.42 亲子小游戏·中国象棋：9×10 标准盘（shared/games/chess.js 同构引擎），人机对战（你执红先走）/ 2 人同屏热座。
// 规则：全量合法走法（蹩马腿/塞象眼/炮隔子/士象不过河/兵过河横走/将帅禁照面），将军提示，将死/困毙判负。
// AI=negamax+alpha-beta 深度 2（引擎内）。纯本地零 API；冒烟钩子 window.__cando.kidGame = G, kidApi = { tap, undo, aiMove, fenLike, movesOf }。
import { computed, onBeforeUnmount, reactive } from 'vue';
import {
  initialBoard, legalMoves, applyMove, isInCheck, isLost, findKing,
  aiBestMove, COLS, ROWS,
} from '@space/shared/games/chess';
import { sfx } from '../ui/sfx.js';

const emit = defineEmits(['finish']);

const CW = 38, CH = 40, PAD = 24;
const BW = PAD * 2 + CW * (COLS - 1);   // 360
const BH = PAD * 2 + CH * (ROWS - 1);   // 392
const idx = (r, c) => r * COLS + c;
const rcOf = (i) => [(i / COLS) | 0, i % COLS];
const FACE = { K: '帥', A: '仕', B: '相', N: '馬', R: '車', C: '炮', P: '兵', k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' };

const MODES = [
  { id: 'ai', label: '人机对战', hint: '你执红先走，电脑执黑' },
  { id: 'p2', label: '2 人同屏', hint: '红先黑后，轮流走子' },
];
const nameOf = (mode, p) => {
  if (mode === 'ai') return p === 'r' ? '你（红）' : '电脑（黑）';
  return p === 'r' ? '玩家1（红）' : '玩家2（黑）';
};

const G = reactive({
  phase: 'idle',          // idle | playing | over
  mode: '',
  board: initialBoard(),
  history: [],            // [{ from, to, captured }]
  sel: -1,                // 当前选中格
  turn: 'r',
  busy: false,            // AI 思考中
  msg: '',
});
let aiTimer = null, alive = true;

function start(modeId) {
  G.mode = modeId;
  G.board = initialBoard();
  G.history = [];
  G.sel = -1;
  G.turn = 'r';
  G.busy = false;
  G.phase = 'playing';
  G.msg = '红方先行';
  sfx.tap();
  window.__cando = window.__cando || {};
  window.__cando.kidGame = G;
  window.__cando.kidApi = { tap, undo, aiMove, fenLike: () => G.board.join(''), movesOf, sel: () => G.sel };
}

function movesOf(i) { return G.board[i] && G.board[i] !== '.' ? legalMoves(G.board, G.turn).filter((m) => m.from === i) : []; }

/** v2.43b 修复「无法走棋」：此前只有棋子 g 绑了 tap，走空位/吃子到空格时无可点元素 → 平移类走法（车马炮兵）全废。
 *  与五子棋/围棋统一为 svg 整体坐标换算入口（棋子 g 不再单独绑事件，点棋子=点到其交叉点）。 */
function onBoard(evt) {
  if (G.phase !== 'playing' || G.busy) return;
  const svg = evt.currentTarget;
  const r = svg.getBoundingClientRect();
  const c = Math.round(((evt.clientX - r.left) * (BW / r.width) - PAD) / CW);
  const row = Math.round(((evt.clientY - r.top) * (BH / r.height) - PAD) / CH);
  if (c < 0 || c >= COLS || row < 0 || row >= ROWS) return;
  tap(idx(row, c));
}

/** 点格：选中己子 / 走子 / 换选 */
function tap(i) {
  if (G.phase !== 'playing' || G.busy) return;
  const p = G.board[i];
  if (G.sel >= 0 && G.sel !== i) {
    const ok = legalMoves(G.board, G.turn).some((m) => m.from === G.sel && m.to === i);
    if (ok) return doMove({ from: G.sel, to: i });
  }
  if (p && p !== '.' && p === p.toUpperCase() === (G.turn === 'r')) {
    G.sel = i; // 选中己方棋子（大写=红）
    sfx.tap();
  } else {
    G.sel = -1;
  }
}

function doMove(m) {
  // v2.43c 规则侧监控闸门：任何入口（人点/AI/冒烟）执行前必须与引擎合法走法集一致，非法一律拒绝
  if (!legalMoves(G.board, G.turn).some((x) => x.from === m.from && x.to === m.to)) return;
  const captured = G.board[m.to];
  G.board = applyMove(G.board, m);
  G.history.push({ ...m, captured, side: G.turn });
  G.sel = -1;
  sfx.tap();
  sfx.buzz(12);
  const foe = G.turn === 'r' ? 'b' : 'r';
  if (isLost(G.board, foe)) { G.msg = '绝杀！'; return endGame(G.turn); }
  G.turn = foe;
  G.msg = isInCheck(G.board, foe) ? `将军！轮到 ${nameOf(G.mode, foe)}` : `轮到 ${nameOf(G.mode, foe)}`;
  if (G.mode === 'ai' && G.turn === 'b') {
    G.busy = true;
    G.msg = '电脑思考中…';
    aiTimer = setTimeout(() => { if (alive) aiMove(); }, 420 + Math.random() * 260);
  }
}

function aiMove() {
  if (!alive || G.phase !== 'playing') { G.busy = false; return; }
  const m = aiBestMove(G.board, 'b', 2);
  G.busy = false;
  if (!m) return endGame('r'); // 黑无合法=红胜
  doMove(m);
}

function undo() {
  if (G.phase !== 'playing' || G.busy) return;
  const back = G.mode === 'ai' ? 2 : 1;
  if (G.history.length < back) return;
  for (let k = 0; k < back; k++) {
    const m = G.history.pop();
    G.board[m.from] = G.board[m.to];
    G.board[m.to] = m.captured || '.';
    G.turn = m.side; // v2.43c 修复 p2 悔棋回合不回退：执方恢复为被悔手的执方（此前同屏悔棋后对方连走）
  }
  G.sel = -1;
  G.msg = '已悔一步';
  sfx.flip();
}

function endGame(winner) {
  G.phase = 'over';
  clearTimeout(aiTimer);
  const humanWon = G.mode === 'p2' ? true : winner === 'r';
  emit('finish', {
    title: G.mode === 'ai' ? (winner === 'r' ? '你赢啦！' : '电脑赢啦') : `${nameOf(G.mode, winner)} 赢啦！`,
    win: humanWon,
    stars: humanWon ? 3 : 1,
    sub: winner === 'r' ? '将军抽车，杀得漂亮！' : '这局电脑棋高一着，再战一局！',
    value: G.history.length,
  });
}

// ── SVG 渲染 ──
const px = (c) => PAD + c * CW;
const py = (r) => PAD + r * CH;
const piecesView = computed(() => {
  const out = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const p = G.board[idx(r, c)];
    if (p && p !== '.') out.push({ i: idx(r, c), r, c, p, red: p === p.toUpperCase(), sel: G.sel === idx(r, c) });
  }
  return out;
});
const dotsView = computed(() => {
  if (G.sel < 0) return [];
  return legalMoves(G.board, G.turn).filter((m) => m.from === G.sel).map((m) => {
    const [r, c] = rcOf(m.to);
    return { r, c, cap: G.board[m.to] !== '.' };
  });
});
const checkNow = computed(() => G.phase === 'playing' && isInCheck(G.board, G.turn));

onBeforeUnmount(() => { alive = false; clearTimeout(aiTimer); });
</script>

<template>
  <div class="chs">
    <!-- 开局：选模式 -->
    <div class="g-intro" v-if="G.phase === 'idle'">
      <p class="g-tip">红黑轮流走子，<b>将死对方的将/帅</b>就赢！<br/>马走日象走田，炮要隔山打。</p>
      <div class="g-modes">
        <button v-for="m in MODES" :key="m.id" class="g-mode" @click="start(m.id)">
          <b>{{ m.label }}</b><span>{{ m.hint }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- 局面条 -->
      <div class="g-top">
        <span class="g-turn" :class="{ b: G.turn === 'b' }">
          {{ G.phase === 'over' ? '终局' : G.busy ? '电脑思考中…' : '轮到 ' + nameOf(G.mode, G.turn) }}
        </span>
        <span class="g-count">{{ G.history.length }} 手</span>
        <span class="g-actions">
          <button class="g-btn" @click="undo()" :disabled="G.phase !== 'playing' || (G.mode === 'ai' && (G.busy || G.history.length < 2))">悔棋</button>
          <button class="g-btn" @click="start(G.mode)">重开</button>
        </span>
      </div>

      <!-- 棋盘（9 列 × 10 行，竖盘 + 楚河汉界） -->
      <svg class="c-board" :viewBox="`0 0 ${BW} ${BH}`" @pointerdown.prevent="onBoard">
        <rect x="0" y="0" :width="BW" :height="BH" rx="10" fill="var(--hn-paper, #FFFCF7)" />
        <!-- 横线 10 条 -->
        <g stroke="#B99F7E" stroke-width="1.2">
          <line v-for="r in ROWS" :key="'h' + r" :x1="px(0)" :x2="px(COLS - 1)" :y1="py(r - 1)" :y2="py(r - 1)" />
          <!-- 竖线：上下两段（河界断开） -->
          <template v-for="c in COLS" :key="'v' + c">
            <line :x1="px(c - 1)" :x2="px(c - 1)" :y1="py(0)" :y2="py(4)" />
            <line :x1="px(c - 1)" :x2="px(c - 1)" :y1="py(5)" :y2="py(9)" />
          </template>
          <!-- 九宫斜线 -->
          <line :x1="px(3)" :y1="py(0)" :x2="px(5)" :y2="py(2)" /><line :x1="px(5)" :y1="py(0)" :x2="px(3)" :y2="py(2)" />
          <line :x1="px(3)" :y1="py(7)" :x2="px(5)" :y2="py(9)" /><line :x1="px(5)" :y1="py(7)" :x2="px(3)" :y2="py(9)" />
        </g>
        <text :x="px(1.6)" :y="py(4.55)" class="c-river">楚 河</text>
        <text :x="px(5.6)" :y="py(4.55)" class="c-river">汉 界</text>
        <!-- 边框加粗 -->
        <rect :x="px(0) - 3" :y="py(0) - 3" :width="CW * (COLS - 1) + 6" :height="CH * (ROWS - 1) + 6" fill="none" stroke="#B99F7E" stroke-width="2" rx="4" />

        <!-- 走法提示点 -->
        <g v-for="d in dotsView" :key="'d' + d.r + '-' + d.c">
          <circle v-if="!d.cap" :cx="px(d.c)" :cy="py(d.r)" r="6" fill="#E8A24B" opacity="0.55" />
          <rect v-else :x="px(d.c) - CW * 0.44" :y="py(d.r) - CH * 0.4" :width="CW * 0.88" :height="CH * 0.8" rx="9" fill="none" stroke="#E0784A" stroke-width="2.4" opacity="0.8" />
        </g>

        <!-- 棋子 -->
        <g v-for="pc in piecesView" :key="pc.i" class="c-pc" :class="{ sel: pc.sel }">
          <circle :cx="px(pc.c)" :cy="py(pc.r)" r="16.5" :fill="pc.red ? '#F8E7DF' : '#EFE9DC'" :stroke="pc.red ? '#B65F3B' : '#3D3A33'" stroke-width="1.8" />
          <circle v-if="pc.sel" :cx="px(pc.c)" :cy="py(pc.r)" r="18.5" fill="none" stroke="#E8A24B" stroke-width="2.6" />
          <text :x="px(pc.c)" :y="py(pc.r) + 7.5" text-anchor="middle" class="c-face" :class="pc.red ? 'red' : 'blk'">{{ FACE[pc.p] }}</text>
        </g>
        <!-- 将军脉冲 -->
        <g v-if="checkNow">
          <circle :cx="px(rcOf(findKing(G.board, G.turn))[1])" :cy="py(rcOf(findKing(G.board, G.turn))[0])" r="21" fill="none" stroke="#A03A22" stroke-width="2.4" class="c-check" />
        </g>
      </svg>

      <div class="g-msg">{{ G.msg }}</div>
    </template>
  </div>
</template>

<style scoped>
.chs { width: 100%; max-width: 430px; display: flex; flex-direction: column; align-items: center; }
.g-intro { text-align: center; padding-top: 12px; }
.g-tip { font-size: 14px; line-height: 1.9; color: var(--hn-muted, #777168); margin: 0 0 14px; }
.g-tip b { color: var(--hn-coral, #E0784A); }
.g-modes { display: flex; flex-direction: column; width: 240px; }
.g-mode { margin-bottom: 10px; border: 0; cursor: pointer; text-align: left; background: var(--hn-paper, #FFFCF7); color: var(--hn-ink, #2F2C27); border-radius: 16px; padding: 13px 18px; box-shadow: var(--hn-shadow-card, 0 8px 22px rgba(86, 66, 43, 0.045)); display: flex; align-items: baseline; justify-content: space-between; transition: transform 0.12s ease; }
.g-mode:active { transform: scale(0.97); }
.g-mode b { font-size: 16px; font-weight: 800; }
.g-mode span { font-size: 12px; color: var(--hn-faint, #A69D91); }

.g-top { display: flex; align-items: center; margin-bottom: 8px; width: 100%; }
.g-turn { display: inline-flex; align-items: center; background: var(--hn-ink, #2F2C27); color: var(--hn-paper, #FFFCF7); border-radius: 999px; padding: 6px 13px; font-size: 13px; font-weight: 800; }
.g-turn.b { background: var(--hn-paper, #FFFCF7); color: var(--hn-ink, #2F2C27); box-shadow: 0 0 0 2px var(--hn-ink, #2F2C27); }
.g-count { font-size: 12px; color: var(--hn-muted, #777168); font-weight: 700; margin-left: 8px; }
.g-actions { margin-left: auto; display: flex; }
.g-btn { margin-left: 6px; border: 0; cursor: pointer; border-radius: 10px; padding: 6px 12px; font-size: 12px; font-weight: 800; font-family: inherit; background: var(--hn-sand, #E9E0D3); color: var(--hn-ink, #2F2C27); }
.g-btn:disabled { opacity: 0.45; cursor: default; }

.c-board { width: min(100%, 400px, calc(var(--vh, 100vh) - 150px)); height: auto; display: block; touch-action: manipulation; }
.c-river { font-size: 13px; fill: #B99F7E; letter-spacing: 4px; font-weight: 700; }
.c-pc { cursor: pointer; }
.c-pc.sel circle:first-child { filter: drop-shadow(0 2px 3px rgba(86, 66, 43, 0.35)); }
.c-face { font-size: 19px; font-weight: 900; font-family: 'KaiTi', 'STKaiti', serif; }
.c-face.red { fill: #B65F3B; }
.c-face.blk { fill: #3D3A33; }
.c-check { animation: chs-pulse 0.9s ease-in-out infinite alternate; }
@keyframes chs-pulse { from { opacity: 0.35; } to { opacity: 1; } }
.g-msg { margin-top: 8px; font-size: 13px; font-weight: 700; color: var(--hn-muted, #777168); min-height: 1.2em; }
</style>
