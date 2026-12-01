<script setup>
// v2.42 亲子小游戏·双人投矛战争：左右两座堡垒轮流互射（热座对战 / 单机 vs 电脑）。
// 物理（W2 投矛口径）：x=x0+v·cosθ·t+½w·t²（风=横向加速度），y=y0-v·sinθ·t+½g·t²（g=100）。
// shared/games/javelinwar.js 同构引擎（确定性轨迹）；HP 各 3，先破对方堡垒者胜。
// 纯本地零 API；冒烟钩子 kidGame=G, kidApi={ fire, war: () => G.war, lastResult }。
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { createWar, throwJavelin, applyThrow, aiPick, FORT, W, H } from '@space/shared/games/javelinwar';
import { sfx } from '../ui/sfx.js';

const emit = defineEmits(['finish']);

const MODES = [
  { id: 'p2', label: '2 人对战', hint: '左右轮流调角度力度，互射' },
  { id: 'ai', label: '单人挑战', hint: '你守左堡，电脑守右堡' },
];
const nameOf = (side) => (side === 'L' ? '左堡（蓝）' : '右堡（红）');

const G = reactive({
  phase: 'idle',        // idle | aiming | flying | over
  mode: '',
  war: null,            // shared 引擎 state
  aim: null,            // 正在飞的 { angleDeg, power }
  traj: [],             // 当前轨迹
  trajIdx: 0,           // 动画播放进度
  result: null,         // 最后一掷 { hit, land }
  msg: '',
});
const angle = ref(45);
const power = ref(70);
let raf = null, aiTimer = null, landTimer = null, alive = true;

function start(modeId) {
  G.mode = modeId;
  G.war = createWar(Math.floor(Math.random() * 1e6) + 1);
  G.traj = [];
  G.trajIdx = 0;
  G.result = null;
  G.phase = 'aiming';
  angle.value = 45;
  power.value = 70;
  G.msg = `${nameOf(G.war.turn)} 先出手！`;
  sfx.tap();
  window.__cando = window.__cando || {};
  window.__cando.kidGame = G;
  window.__cando.kidApi = { fire, war: () => G.war, lastResult: () => G.result, aiTick: aiTurn };
}

function fire() {
  if (G.phase !== 'aiming') return;
  if (G.mode === 'ai' && G.war.turn === 'R') return; // 电脑回合禁止手点
  launch({ angleDeg: angle.value, power: power.value });
}

function launch(aim) {
  G.aim = aim;
  G.phase = 'flying';
  G.msg = '投矛飞行中…';
  sfx.deal();
  const r = throwJavelin(G.war, aim);
  G.traj = r.traj;
  G.trajIdx = 0;
  const step = () => {
    if (!alive || G.phase !== 'flying') return;
    G.trajIdx = Math.min(G.trajIdx + 2, G.traj.length - 1);
    if (G.trajIdx < G.traj.length - 1) { raf = requestAnimationFrame(step); }
    else land(r);
  };
  raf = requestAnimationFrame(step);
  // 结算兜底：rAF 在后台 WebView 会被节流到停帧（IAB/真机切后台），动画与结算解耦——
  // 固定时长后强制 land（land 有单次执行守卫，动画先完成时此处 no-op）
  clearTimeout(landTimer);
  landTimer = setTimeout(() => { if (alive && G.phase === 'flying') land(r); }, Math.min(1600, r.traj.length * 10 + 120));
}

function land(r) {
  if (G.phase !== 'flying') return; // 单次执行守卫
  clearTimeout(landTimer);
  cancelAnimationFrame(raf);
  const a = applyThrow(G.war, G.aim);
  G.war = a.state;
  G.result = r;
  if (r.hit) {
    sfx.buzz(40);
    sfx.score();
    G.msg = a.state.over ? '' : `命中 ${r.hit === 'L' ? '左' : '右'}堡！${nameOf(a.state.turn)} 回击`;
  } else {
    sfx.miss();
    G.msg = `落空（落点 ${r.x}）· 轮到 ${nameOf(a.state.turn)}`;
  }
  if (a.state.over) {
    G.phase = 'over';
    const w = a.state.winner;
    const humanWon = G.mode === 'p2' ? true : w === 'L';
    emit('finish', {
      title: G.mode === 'ai' ? (w === 'L' ? '你赢啦！' : '电脑赢啦') : `${w === 'L' ? '左堡' : '右堡'}攻破敌阵！`,
      win: humanWon,
      stars: humanWon ? 3 : 2,
      sub: a.state.hp.L <= 0 && a.state.hp.R <= 0 ? '同归于尽？最后出矛的一方险胜！' : `${w === 'L' ? '左' : '右'}堡率先攻破对方，好准头！`,
      value: Math.max(0, 6 - a.state.hp.L - a.state.hp.R),
    });
    return;
  }
  G.phase = 'aiming';
  if (G.mode === 'ai' && G.war.turn === 'R') {
    aiTimer = setTimeout(() => { if (alive) aiTurn(); }, 700 + Math.random() * 400);
  }
}

function aiTurn() {
  if (!alive || G.phase !== 'aiming' || G.war.turn !== 'R') return;
  launch(aiPick(G.war, 'R'));
}

const hpL = computed(() => (G.war ? G.war.hp.L : 0));
const hpR = computed(() => (G.war ? G.war.hp.R : 0));
const myTurnLabel = computed(() => {
  if (!G.war || G.phase !== 'aiming') return '';
  return G.mode === 'ai' ? (G.war.turn === 'L' ? '轮到你出手' : '电脑瞄准中…') : `轮到 ${nameOf(G.war.turn)}`;
});
const windArrow = computed(() => {
  if (!G.war) return { text: '', tone: '' };
  const w = G.war.wind;
  if (w === 0) return { text: '无风', tone: '' };
  return { text: `风 ${Math.abs(w)} ${w > 0 ? '→' : '←'}`, tone: w > 0 ? 'right' : 'left' };
});
/** 轨迹播放视图（点列 → polyline 已播放段 + 当前矛头） */
const flightView = computed(() => {
  if (!G.traj.length || G.trajIdx === 0) return null;
  const shown = G.traj.slice(0, G.trajIdx + 1);
  const head = shown[shown.length - 1];
  return { pts: shown.map((p) => `${p.x},${p.y}`).join(' '), head };
});

// ── v2.43e 拖拽瞄准 + 实时轨迹预览（弹弓式手势：按下→拖出方向与距离→松手保留参数，发射钮确认） ──
const drag = ref(null);   // 拖拽中 { sx, sy }（svg 用户坐标）
const canAim = computed(() => G.phase === 'aiming' && G.war && !(G.mode === 'ai' && G.war.turn === 'R'));

/** 客户坐标 → svg 用户坐标（viewBox 800×300，preserveAspectRatio xMidYMid） */
function toSvg(evt) {
  const r = evt.currentTarget.getBoundingClientRect();
  const s = Math.min(r.width / W, r.height / H);
  const ox = r.x + (r.width - W * s) / 2;
  const oy = r.y + (r.height - H * s) / 2;
  return { x: (evt.clientX - ox) / s, y: (evt.clientY - oy) / s };
}
function onFieldDown(evt) {
  if (!canAim.value) return;
  const p = toSvg(evt);
  drag.value = { sx: p.x, sy: p.y };
  try { evt.currentTarget.setPointerCapture(evt.pointerId); } catch { /* 老内核忽略 */ }
}
function onFieldMove(evt) {
  if (!drag.value || !canAim.value) return;
  const p = toSvg(evt);
  let dx = p.x - drag.value.sx, dy = p.y - drag.value.sy;
  if (G.war.turn === 'R') dx = -dx;          // 右堡朝左打，镜像
  if (dx <= 0) return;                        // 反向拖=保持当前参数
  angle.value = Math.round(Math.max(5, Math.min(89, Math.atan2(-dy, dx) * 180 / Math.PI)));
  power.value = Math.round(Math.max(30, Math.min(100, 30 + (Math.hypot(dx, dy) / 240) * 70)));
}
function onFieldUp() { drag.value = null; }

/** 瞄准轨迹预览：实时按当前角度/力度/风试算（不发矛、不改 state） */
const previewView = computed(() => {
  if (!canAim.value) return null;
  const r = throwJavelin(G.war, { angleDeg: angle.value, power: power.value });
  return { pts: r.traj.map((p) => `${p.x},${p.y}`).join(' '), land: r.traj[r.traj.length - 1], side: G.war.turn };
});

onBeforeUnmount(() => { alive = false; cancelAnimationFrame(raf); clearTimeout(aiTimer); clearTimeout(landTimer); });
</script>

<template>
  <div class="jw">
    <!-- 开局：选模式 -->
    <div class="g-intro" v-if="G.phase === 'idle'">
      <p class="g-tip">调角度力度，把对方的<b>堡垒</b>投穿！<br/>注意风往哪边吹，先打破对方 3 血就赢。</p>
      <div class="g-modes">
        <button v-for="m in MODES" :key="m.id" class="g-mode" @click="start(m.id)">
          <b>{{ m.label }}</b><span>{{ m.hint }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- 顶条：风 + 回合 -->
      <div class="j-top">
        <span class="j-wind" :class="windArrow.tone">{{ windArrow.text }}</span>
        <span class="j-turn">{{ myTurnLabel || (G.phase === 'flying' ? '投矛飞行中…' : '终局') }}</span>
      </div>

      <!-- 战场（v2.43e 瞄准阶段支持拖拽调角度力度 + 实时轨迹预览线） -->
      <svg :viewBox="`0 0 ${W} ${H}`" class="j-field" :class="{ aiming: canAim }" preserveAspectRatio="xMidYMid meet"
        @pointerdown.prevent="onFieldDown" @pointermove.prevent="onFieldMove" @pointerup.prevent="onFieldUp" @pointercancel.prevent="onFieldUp">
        <!-- 天空/地面 -->
        <rect x="0" y="0" :width="W" :height="H" rx="10" fill="#F2E7CF" />
        <rect x="0" y="280" :width="W" height="20" fill="#D9C79E" />
        <!-- 中线 -->
        <line :x1="W / 2" :y1="30" :x2="W / 2" :y2="280" stroke="#C4B48D" stroke-dasharray="6 8" stroke-width="2" />
        <!-- 堡垒 -->
        <g>
          <rect :x="FORT.L.x0" :y="FORT.top" :width="FORT.L.x1 - FORT.L.x0" :height="280 - FORT.top" fill="#7BA3C4" stroke="#3E6E96" stroke-width="2" rx="4" />
          <rect :x="FORT.L.x0 + 8" :y="FORT.top - 14" width="16" height="14" fill="#7BA3C4" stroke="#3E6E96" stroke-width="2" rx="3" />
          <rect :x="FORT.R.x0" :y="FORT.top" :width="FORT.R.x1 - FORT.R.x0" :height="280 - FORT.top" fill="#C98878" stroke="#96432E" stroke-width="2" rx="4" />
          <rect :x="FORT.R.x1 - 24" :y="FORT.top - 14" width="16" height="14" fill="#C98878" stroke="#96432E" stroke-width="2" rx="3" />
        </g>
        <!-- 瞄准轨迹预览（实时：当前角度/力度/风，虚线+落点圈） -->
        <g v-if="previewView">
          <polyline :points="previewView.pts" fill="none" :stroke="previewView.side === 'L' ? '#3E6E96' : '#96432E'" stroke-width="2.4" stroke-dasharray="5 6" opacity="0.65" stroke-linecap="round" />
          <circle :cx="previewView.land.x" :cy="previewView.land.y" r="8" fill="none" :stroke="previewView.side === 'L' ? '#3E6E96' : '#96432E'" stroke-width="2.2" opacity="0.75" />
          <circle :cx="previewView.land.x" :cy="previewView.land.y" r="2.4" :fill="previewView.side === 'L' ? '#3E6E96' : '#96432E'" opacity="0.75" />
        </g>
        <!-- 飞行轨迹 -->
        <polyline v-if="flightView" :points="flightView.pts" fill="none" stroke="#82786B" stroke-width="2" stroke-dasharray="3 4" opacity="0.8" />
        <g v-if="flightView" :transform="`translate(${flightView.head.x},${flightView.head.y}) rotate(${G.war && G.war.turn === 'L' ? 0 : 160})`">
          <line x1="-9" y1="0" x2="9" y2="0" stroke="#5C470C" stroke-width="3.4" stroke-linecap="round" />
          <path d="M9 0 -3 -3.4 M9 0 -3 3.4" stroke="#5C470C" stroke-width="2.4" fill="none" stroke-linecap="round" />
        </g>
        <!-- 出手点小旗（拖拽瞄准中放大呼吸提示） -->
        <circle v-if="G.phase === 'aiming'" :cx="G.war && G.war.turn === 'L' ? 45 : 755" cy="246" :r="drag ? 7 : 5"
          :fill="G.war && G.war.turn === 'L' ? '#3E6E96' : '#96432E'" class="j-spawn" />
      </svg>

      <!-- 血条 -->
      <div class="j-hp">
        <div class="j-side">
          <b class="blue">左堡</b>
          <i v-for="i in 3" :key="'l' + i" class="j-heart" :class="{ off: i > hpL }"></i>
        </div>
        <div class="j-side">
          <b class="red">右堡</b>
          <i v-for="i in 3" :key="'r' + i" class="j-heart" :class="{ off: i > hpR }"></i>
        </div>
      </div>

      <!-- 出手台（aiming + 该人回合才可用；AI 回合禁用）。v2.43e：滑条与战场拖拽双向同步，拖拽为主、滑条微调 -->
      <div class="j-console" v-if="G.phase === 'aiming' && !(G.mode === 'ai' && G.war.turn === 'R')">
        <label class="j-knob">角度
          <input type="range" min="5" max="89" v-model.number="angle" />
          <b class="num">{{ angle }}°</b>
        </label>
        <label class="j-knob">力度
          <input type="range" min="30" max="100" v-model.number="power" />
          <b class="num">{{ power }}</b>
        </label>
        <button class="j-fire" @click="fire">发射！</button>
      </div>
      <div class="j-tip" v-if="G.phase === 'aiming' && !(G.mode === 'ai' && G.war.turn === 'R')">
        在战场上<b>按住拖动</b>瞄准（虚线=预计轨迹），松手后点发射
      </div>
      <div class="j-console j-console--wait" v-else-if="G.phase === 'aiming'">
        <span class="dim">电脑瞄准中…</span>
      </div>

      <div class="g-msg">{{ G.msg }}</div>
    </template>
  </div>
</template>

<style scoped>
.jw { width: 100%; max-width: 520px; display: flex; flex-direction: column; align-items: center; }
.g-intro { text-align: center; padding-top: 12px; }
.g-tip { font-size: 14px; line-height: 1.9; color: var(--hn-muted, #777168); margin: 0 0 14px; }
.g-tip b { color: var(--hn-coral, #E0784A); }
.g-modes { display: flex; flex-direction: column; width: 240px; }
.g-mode { margin-bottom: 10px; border: 0; cursor: pointer; text-align: left; background: var(--hn-paper, #FFFCF7); color: var(--hn-ink, #2F2C27); border-radius: 16px; padding: 13px 18px; box-shadow: var(--hn-shadow-card, 0 8px 22px rgba(86, 66, 43, 0.045)); display: flex; align-items: baseline; justify-content: space-between; transition: transform 0.12s ease; }
.g-mode:active { transform: scale(0.97); }
.g-mode b { font-size: 16px; font-weight: 800; }
.g-mode span { font-size: 12px; color: var(--hn-faint, #A69D91); }

.j-top { display: flex; align-items: center; margin-bottom: 6px; width: 100%; }
.j-wind { background: var(--hn-paper, #FFFCF7); border-radius: 999px; padding: 5px 12px; font-size: 13px; font-weight: 800; color: var(--hn-muted, #777168); box-shadow: var(--hn-shadow-card, 0 8px 22px rgba(86, 66, 43, 0.045)); }
.j-wind.right { color: #B65F3B; }
.j-wind.left { color: #3E6E96; }
.j-turn { margin-left: auto; font-size: 13px; font-weight: 800; color: var(--hn-ink, #2F2C27); background: var(--hn-green-soft, #E5F1E8); border-radius: 999px; padding: 6px 13px; }

.j-field { width: 100%; height: auto; display: block; border-radius: 12px; box-shadow: var(--hn-shadow-card, 0 8px 22px rgba(86, 66, 43, 0.045)); touch-action: none; }
.j-field.aiming { cursor: crosshair; }
.j-spawn { animation: j-spawn-pulse 1s ease-in-out infinite alternate; }
@keyframes j-spawn-pulse { from { opacity: 0.55; } to { opacity: 1; } }

.j-hp { display: flex; margin-top: 8px; width: 100%; }
.j-side { flex: 1; display: flex; align-items: center; justify-content: center; }
.j-side b { font-size: 12px; margin-right: 6px; }
.j-side b.blue { color: #3E6E96; }
.j-side b.red { color: #96432E; }
.j-heart { width: 16px; height: 16px; margin-left: 4px; background: #E0784A; clip-path: polygon(50% 100%, 0 40%, 12% 12%, 50% 26%, 88% 12%, 100% 40%); display: inline-block; }
.j-heart.off { background: #D8CDB8; }

.j-console { margin-top: 10px; width: 100%; display: flex; align-items: center; }
.j-knob { flex: 1; font-size: 12px; font-weight: 800; color: var(--hn-muted, #777168); margin-right: 10px; }
.j-knob input { width: 100%; accent-color: #E0784A; }
.j-knob .num { margin-left: 4px; color: var(--hn-ink, #2F2C27); }
.j-fire { flex-shrink: 0; border: 0; cursor: pointer; border-radius: 14px; padding: 14px 26px; font-size: 17px; font-weight: 900; font-family: inherit; background: var(--hn-coral, #E0784A); color: #fff; box-shadow: 0 3px 0 #B65F3B; }
.j-fire:active { transform: translateY(2px); box-shadow: 0 1px 0 #B65F3B; }
.j-console--wait { justify-content: center; }
.dim { font-size: 13px; color: var(--hn-faint, #A69D91); font-weight: 700; }
.j-tip { margin-top: 6px; font-size: 12px; font-weight: 700; color: var(--hn-muted, #777168); text-align: center; }
.j-tip b { color: var(--hn-coral, #E0784A); }
.g-msg { margin-top: 8px; font-size: 13px; font-weight: 700; color: var(--hn-muted, #777168); min-height: 1.2em; }
</style>
