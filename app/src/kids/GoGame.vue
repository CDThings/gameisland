<script setup>
// v2.42 亲子小游戏·围棋：9 路小盘（shared/games/go.js 同构引擎），人机对战（你执黑先走）/ 2 人同屏热座。
// 规则：中国规则数子（黑贴 3.75 子）；提子/自杀禁/劫禁（局面重现）；双方连续虚着 → 终局数子。
// AI=启发式（提子/救子/打吃/好点，禁填真眼）。纯本地零 API；冒烟钩子 kidGame=G, kidApi={ tap, undo, pass, aiMove, boardStr, scoreOf }。
import { computed, onBeforeUnmount, reactive } from 'vue';
import { initialBoard, play, countScore, aiMove as engineAiMove, BLACK, WHITE } from '@space/shared/games/go';
import { sfx } from '../ui/sfx.js';

const emit = defineEmits(['finish']);

const N = 9;
const B = 310, PAD = 20; // v2.43b 棋盘 viewBox 与五子棋完全同规格（310/20），切页不跳变
const CELL = (B - 2 * PAD) / (N - 1);
const idx = (x, y) => y * N + x;   // x=列 y=行
const STARS = [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]];

const MODES = [
  { id: 'ai', label: '人机对战', hint: '你执黑先走，电脑执白' },
  { id: 'p2', label: '2 人同屏', hint: '黑先白后，轮流落子' },
];
const nameOf = (mode, p) => {
  if (mode === 'ai') return p === BLACK ? '你（黑）' : '电脑（白）';
  return p === BLACK ? '玩家1（黑）' : '玩家2（白）';
};

const G = reactive({
  phase: 'idle',        // idle | playing | over
  mode: '',
  board: initialBoard(N),
  prevBoard: null,      // 上一手前局面（劫禁用）
  history: [],          // [{ i, color, captured }]
  passes: 0,
  turn: BLACK,
  busy: false,
  lastCap: [],          // 刚被提掉的子（淡出动画）
  msg: '',
});
let aiTimer = null, capTimer = null, alive = true;

function start(modeId) {
  G.mode = modeId;
  G.board = initialBoard(N);
  G.prevBoard = null;
  G.history = [];
  G.passes = 0;
  G.turn = BLACK;
  G.busy = false;
  G.lastCap = [];
  G.phase = 'playing';
  G.msg = '黑棋先走';
  sfx.tap();
  window.__cando = window.__cando || {};
  window.__cando.kidGame = G;
  window.__cando.kidApi = { tap, undo, pass, aiMove, boardStr: () => G.board.join(''), scoreOf: () => countScore(G.board, N) };
}

/** 落子（统一入口）。成功返回 true。 */
function place(i, color) {
  const r = play(G.board, N, i, color, G.prevBoard);
  if (!r.ok) {
    G.msg = r.reason === 'ko' ? '劫！要先在别处下一手再回提' : r.reason === 'suicide' ? '这里落子会没气，不能下' : '这里已经有棋子啦';
    sfx.miss();
    return false;
  }
  G.prevBoard = G.board;          // 上一手前局面 = 当前局面（推进）
  G.board = r.board;
  G.history.push({ i, color, captured: r.captured });
  G.passes = 0;
  if (r.captured.length) {
    G.lastCap = r.captured;
    clearTimeout(capTimer);
    capTimer = setTimeout(() => { if (alive) G.lastCap = []; }, 450);
    sfx.buzz(24);
  }
  sfx.tap();
  sfx.buzz(12);
  G.msg = r.captured.length ? `提走 ${r.captured.length} 颗！` : '';
  return true;
}

function tap(x, y) {
  if (G.phase !== 'playing' || G.busy) return;
  if (!place(idx(x, y), G.turn)) return;
  afterMove();
}

function onBoard(evt) {
  if (G.phase !== 'playing' || G.busy) return;
  const svg = evt.currentTarget;
  const rect = svg.getBoundingClientRect();
  const scale = B / rect.width;
  const x = Math.round(((evt.clientX - rect.left) * scale - PAD) / CELL);
  const y = Math.round(((evt.clientY - rect.top) * scale - PAD) / CELL);
  if (x < 0 || x >= N || y < 0 || y >= N) return;
  tap(x, y);
}

function afterMove() {
  const foe = G.turn === BLACK ? WHITE : BLACK;
  G.turn = foe;
  G.msg = (G.msg ? G.msg + ' ' : '') + `轮到 ${nameOf(G.mode, foe)}`;
  if (G.mode === 'ai' && foe === WHITE) {
    G.busy = true;
    G.msg = '电脑思考中…';
    aiTimer = setTimeout(() => { if (alive) aiMove(); }, 460 + Math.random() * 260);
  }
}

function aiMove() {
  if (!alive || G.phase !== 'playing') { G.busy = false; return; }
  const mv = engineAiMove(G.board, N, WHITE, G.prevBoard);
  G.busy = false;
  if (mv == null) { // 电脑 pass
    G.passes += 1;
    if (G.passes >= 2) return endByScore();
    G.turn = BLACK;
    G.msg = '电脑虚着（pass），轮到你';
    return;
  }
  place(mv, WHITE);
  const foe = BLACK;
  G.turn = foe;
  G.msg = (G.msg ? G.msg + ' ' : '') + `轮到 ${nameOf(G.mode, foe)}`;
}

function pass() {
  if (G.phase !== 'playing' || G.busy) return;
  G.passes += 1;
  sfx.flip();
  if (G.passes >= 2) return endByScore();
  const foe = G.turn === BLACK ? WHITE : BLACK;
  G.turn = foe;
  G.msg = '虚着一手，双方都虚着就数子';
  if (G.mode === 'ai' && foe === WHITE) {
    G.busy = true;
    aiTimer = setTimeout(() => { if (alive) aiMove(); }, 500);
  }
}

function undo() {
  if (G.phase !== 'playing' || G.busy || !G.history.length) return;
  const back = G.mode === 'ai' ? Math.min(2, G.history.length) : 1;
  for (let k = 0; k < back; k++) {
    const m = G.history.pop();
    G.board[m.i] = 0;
    for (const c of m.captured) G.board[c] = m.color === BLACK ? WHITE : BLACK;
    G.turn = m.color; // v2.43c 修复 p2 悔棋回合不回退：执方恢复为被悔手的执方（此前同屏悔棋后对方连走）
  }
  G.prevBoard = null; // 悔棋后重置劫史（简化：允许下一步任何合法点）
  G.passes = 0;
  G.lastCap = [];
  G.msg = '已悔一手';
  sfx.flip();
}

function endByScore() {
  G.phase = 'over';
  clearTimeout(aiTimer);
  const s = countScore(G.board, N, 3.75);
  const blackWin = s.winner === BLACK;
  const humanWon = G.mode === 'p2' ? true : blackWin;
  emit('finish', {
    title: G.mode === 'ai' ? (blackWin ? '你赢啦！' : '电脑赢啦') : (blackWin ? '玩家1（黑）赢啦！' : '玩家2（白）赢啦！'),
    win: humanWon,
    stars: humanWon ? 3 : 2,
    sub: `数子结果：黑 ${s.black} · 白 ${s.white.toFixed(2)}（白贴 3.75）· ${s.winner === BLACK ? '黑' : '白'}胜 ${s.diff.toFixed(2)} 子`,
    value: s.black + s.white,
  });
}

// ── SVG 渲染 ──
const px = (v) => PAD + v * CELL;
const stonesView = computed(() => {
  const out = [];
  const last = G.history[G.history.length - 1] || null;
  const capSet = new Set(G.lastCap);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = G.board[idx(x, y)];
    if (v) out.push({ x, y, p: v, last: !!last && last.i === idx(x, y) });
    else if (capSet.has(idx(x, y))) out.push({ x, y, p: v, fading: true });
  }
  return out;
});

onBeforeUnmount(() => { alive = false; clearTimeout(aiTimer); clearTimeout(capTimer); });
</script>

<template>
  <div class="ggo">
    <!-- 开局：选模式 -->
    <div class="g-intro" v-if="G.phase === 'idle'">
      <p class="g-tip">黑白轮流落子，<b>围出更多地盘</b>就赢！<br/>没有气的棋子会被提走哦。</p>

      <!-- v2.43b 围棋小课堂：三张迷你图解（气/提子/地盘），落子前一眼看懂 -->
      <div class="gg-school">
        <div class="gg-lesson">
          <svg viewBox="0 0 60 60" class="gg-mini">
            <g stroke="#A98F5D" stroke-width="1">
              <line x1="10" y1="10" x2="50" y2="10" /><line x1="10" y1="22" x2="50" y2="22" /><line x1="10" y1="34" x2="50" y2="34" /><line x1="10" y1="46" x2="50" y2="46" />
              <line x1="10" y1="10" x2="10" y2="46" /><line x1="22" y1="10" x2="22" y2="46" /><line x1="34" y1="10" x2="34" y2="46" /><line x1="46" y1="10" x2="46" y2="46" />
            </g>
            <circle cx="34" cy="34" r="7" fill="#2F2C27" />
            <circle cx="34" cy="22" r="2.6" fill="#4A90C4" /><circle cx="34" cy="46" r="2.6" fill="#4A90C4" />
            <circle cx="22" cy="34" r="2.6" fill="#4A90C4" /><circle cx="46" cy="34" r="2.6" fill="#4A90C4" />
          </svg>
          <p><b>① 气＝棋子的命</b><span>棋子紧挨的空点就是「气」，这颗黑棋有 4 口气（蓝点）</span></p>
        </div>
        <div class="gg-lesson">
          <svg viewBox="0 0 60 60" class="gg-mini">
            <g stroke="#A98F5D" stroke-width="1">
              <line x1="10" y1="10" x2="50" y2="10" /><line x1="10" y1="22" x2="50" y2="22" /><line x1="10" y1="34" x2="50" y2="34" /><line x1="10" y1="46" x2="50" y2="46" />
              <line x1="10" y1="10" x2="10" y2="46" /><line x1="22" y1="10" x2="22" y2="46" /><line x1="34" y1="10" x2="34" y2="46" /><line x1="46" y1="10" x2="46" y2="46" />
            </g>
            <circle cx="34" cy="22" r="7" fill="#2F2C27" /><circle cx="22" cy="34" r="7" fill="#2F2C27" />
            <circle cx="46" cy="34" r="7" fill="#2F2C27" /><circle cx="34" cy="46" r="7" fill="#2F2C27" />
            <circle cx="34" cy="34" r="7" fill="#FFFCF7" stroke="#2F2C27" stroke-width="1.4" />
            <path d="M30 30 38 38 M38 30 30 38" stroke="#E0784A" stroke-width="2.4" stroke-linecap="round" />
          </svg>
          <p><b>② 提子</b><span>把对方棋子的气全堵完，它就被提走了（红叉）</span></p>
        </div>
        <div class="gg-lesson">
          <svg viewBox="0 0 60 60" class="gg-mini">
            <g stroke="#A98F5D" stroke-width="1">
              <line x1="10" y1="10" x2="50" y2="10" /><line x1="10" y1="22" x2="50" y2="22" /><line x1="10" y1="34" x2="50" y2="34" /><line x1="10" y1="46" x2="50" y2="46" />
              <line x1="10" y1="10" x2="10" y2="46" /><line x1="22" y1="10" x2="22" y2="46" /><line x1="34" y1="10" x2="34" y2="46" /><line x1="46" y1="10" x2="46" y2="46" />
            </g>
            <circle cx="22" cy="22" r="6" fill="#2F2C27" /><circle cx="34" cy="22" r="6" fill="#2F2C27" />
            <circle cx="22" cy="34" r="6" fill="#2F2C27" /><circle cx="34" cy="34" r="6" fill="#2F2C27" />
            <rect x="24" y="24" width="20" height="20" fill="#3E9B6E" opacity="0.35" rx="3" />
            <text x="34" y="37" text-anchor="middle" font-size="9" fill="#23614A" font-weight="900">地</text>
          </svg>
          <p><b>③ 地盘</b><span>终局时被你围住的空点都算你的地（绿块），地大者赢</span></p>
        </div>
      </div>

      <div class="g-modes">
        <button v-for="m in MODES" :key="m.id" class="g-mode" @click="start(m.id)">
          <b>{{ m.label }}</b><span>{{ m.hint }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- 局面条 -->
      <div class="g-top">
        <span class="g-turn" :class="{ w: G.turn === WHITE }">
          {{ G.phase === 'over' ? '终局' : G.busy ? '电脑思考中…' : '轮到 ' + nameOf(G.mode, G.turn) }}
        </span>
        <span class="g-count">{{ G.history.length }} 手</span>
        <span class="g-actions">
          <button class="g-btn" @click="undo()" :disabled="G.phase !== 'playing' || (G.mode === 'ai' && (G.busy || !G.history.length))">悔棋</button>
          <button class="g-btn" @click="pass()" :disabled="G.phase !== 'playing' || G.busy">虚着</button>
          <button class="g-btn" @click="start(G.mode)">重开</button>
        </span>
      </div>

      <!-- 棋盘 -->
      <svg class="g-board" :viewBox="`0 0 ${B} ${B}`" @pointerdown.prevent="onBoard">
        <rect x="0" y="0" :width="B" :height="B" rx="10" fill="#E9D9AE" />
        <g stroke="#A98F5D" stroke-width="1">
          <line v-for="i in N" :key="'v' + i" :x1="px(i - 1)" :x2="px(i - 1)" :y1="px(0)" :y2="px(N - 1)" />
          <line v-for="i in N" :key="'h' + i" :x1="px(0)" :x2="px(N - 1)" :y1="px(i - 1)" :y2="px(i - 1)" />
        </g>
        <circle v-for="[sx, sy] in STARS" :key="'s' + sx + sy" :cx="px(sx)" :cy="px(sy)" r="3.2" fill="#A98F5D" />
        <!-- 棋子（提子淡出动画） -->
        <g v-for="c in stonesView" :key="c.x + ',' + c.y" :class="{ 'go-new': c.last, 'go-fade': c.fading }">
          <circle :cx="px(c.x)" :cy="px(c.y)" :r="CELL * 0.44"
            :fill="c.p === BLACK ? '#2F2C27' : '#FFFCF7'"
            :stroke="c.p === BLACK ? 'none' : '#2F2C27'" stroke-width="1.4" />
          <circle v-if="c.last" :cx="px(c.x)" :cy="px(c.y)" r="3.2" :fill="c.p === BLACK ? '#FFFCF7' : '#2F2C27'" />
        </g>
      </svg>

      <div class="g-msg">{{ G.msg }}</div>
    </template>
  </div>
</template>

<style scoped>
.ggo { width: 100%; max-width: 430px; display: flex; flex-direction: column; align-items: center; }
.g-intro { text-align: center; padding-top: 12px; }
.g-tip { font-size: 14px; line-height: 1.9; color: var(--hn-muted, #777168); margin: 0 0 14px; text-align: center; }
.g-tip b { color: var(--hn-coral, #E0784A); }
/* v2.43b 围棋小课堂：三张迷你图解（Chrome 83 无 flex gap，全部 margin 方案） */
.gg-school { width: 100%; max-width: 340px; margin-bottom: 16px; }
.gg-lesson { display: flex; align-items: center; margin-bottom: 10px; background: var(--hn-paper, #FFFCF7); border-radius: 14px; padding: 10px 12px; box-shadow: var(--hn-shadow-card, 0 8px 22px rgba(86, 66, 43, 0.045)); }
.gg-mini { width: 64px; height: 64px; flex-shrink: 0; margin-right: 12px; border-radius: 10px; background: #E9D9AE; }
.gg-lesson p { margin: 0; flex: 1; min-width: 0; display: flex; flex-direction: column; }
.gg-lesson b { font-size: 13px; font-weight: 800; color: var(--hn-ink, #2F2C27); }
.gg-lesson span { font-size: 11px; line-height: 1.6; color: var(--hn-muted, #777168); margin-top: 2px; }
.g-modes { display: flex; flex-direction: column; width: 240px; }
.g-mode { margin-bottom: 10px; border: 0; cursor: pointer; text-align: left; background: var(--hn-paper, #FFFCF7); color: var(--hn-ink, #2F2C27); border-radius: 16px; padding: 13px 18px; box-shadow: var(--hn-shadow-card, 0 8px 22px rgba(86, 66, 43, 0.045)); display: flex; align-items: baseline; justify-content: space-between; transition: transform 0.12s ease; }
.g-mode:active { transform: scale(0.97); }
.g-mode b { font-size: 16px; font-weight: 800; }
.g-mode span { font-size: 12px; color: var(--hn-faint, #A69D91); }

.g-top { display: flex; align-items: center; margin-bottom: 8px; width: 100%; }
.g-turn { display: inline-flex; align-items: center; background: var(--hn-ink, #2F2C27); color: var(--hn-paper, #FFFCF7); border-radius: 999px; padding: 6px 13px; font-size: 13px; font-weight: 800; }
.g-turn.w { background: var(--hn-paper, #FFFCF7); color: var(--hn-ink, #2F2C27); box-shadow: 0 0 0 2px var(--hn-ink, #2F2C27); }
.g-count { font-size: 12px; color: var(--hn-muted, #777168); font-weight: 700; margin-left: 8px; }
.g-actions { margin-left: auto; display: flex; }
.g-btn { margin-left: 6px; border: 0; cursor: pointer; border-radius: 10px; padding: 6px 12px; font-size: 12px; font-weight: 800; font-family: inherit; background: var(--hn-sand, #E9E0D3); color: var(--hn-ink, #2F2C27); }
.g-btn:disabled { opacity: 0.45; cursor: default; }

.g-board { width: min(100%, 430px, calc(var(--vh, 100vh) - 150px)); height: auto; display: block; touch-action: manipulation; }
.go-new { transform-box: fill-box; transform-origin: center; animation: go-pop 0.2s cubic-bezier(0.34, 1.56, 0.64, 1); }
@keyframes go-pop { from { transform: scale(0.4); opacity: 0.4; } to { transform: scale(1); opacity: 1; } }
.go-fade circle { animation: go-fade 0.4s ease forwards; }
@keyframes go-fade { from { opacity: 1; } to { opacity: 0; } }
.g-msg { margin-top: 8px; font-size: 13px; font-weight: 700; color: var(--hn-muted, #777168); min-height: 1.2em; text-align: center; max-width: 100%; }
</style>
