/**
 * 双人投矛战争引擎（亲子版，纯函数零依赖）⚓kids 投矛战争。
 *
 * 场地：800×300（y 向下）。左右两座堡垒：L=[20,70] R=[730,780]，堡高 250→300（地面），HP 各 3。
 * 回合制热座：左右轮流出矛（角度 0-90° 朝对方、力度 30-100），风每回合由 seed+round 派生。
 * 物理（W2 投矛口径）：x = x0 + v·cosθ·t + ½w·t²（风=横向加速度，向右为正），
 *                     y = y0 - v·sinθ·t + ½g·t²（g=100）。
 * 命中：轨迹采样（dt=0.02s）落入对方堡垒盒 → 对方 HP-1；落入自家堡盒 → 自己扣（防乱射彩蛋）。
 * 胜负：一方 HP≤0。模式：双人同屏热座 / 单机 vs 电脑（aiPick 逐步逼近）。
 */

export const W = 800, H = 300, GROUND = 300;
export const FORT = { L: { x0: 20, x1: 70 }, R: { x0: 730, x1: 780 }, top: 250 };
export const HP0 = 3;
const G = 100;
const DT = 0.02;

/** mulberry32（亲子版内联，确定性风） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createWar(seed = 1) {
  const rng = mulberry32(seed);
  return {
    seed,
    hp: { L: HP0, R: HP0 },
    turn: 'L',           // 先手：左
    round: 1,
    wind: windOf(seed, 1),
    lastMiss: null,      // AI 逼近用 { side, dx }（上次落点距目标的符号差）
    over: false,
    winner: null,
  };
}

function windOf(seed, round) {
  const rng = mulberry32((seed * 7919 + round * 104729) >>> 0);
  return Math.round((rng() * 16 - 8)); // -8 ~ +8（横向加速度，向右为正；±8 在 4s 飞行里 ≈ ±64px 偏移，可感知需补偿）
}

/** 发射点（堡顶中点） */
export const launchOf = (side) => (side === 'L' ? { x: 45, y: FORT.top } : { x: 755, y: FORT.top });

/** 出矛（不改 state，返回新局面与结果）。aim={angleDeg(0-90 朝对方), power(30-100 游戏口径)}
 *  内部物理初速 = power × 2.6（power 100 → v=260px/s，45° 射程 ≈ 770px 恰好够到对面堡） */
export function throwJavelin(state, aim) {
  const side = state.turn;
  const foe = side === 'L' ? 'R' : 'L';
  const { x: x0, y: y0 } = launchOf(side);
  const v = Math.max(30, Math.min(100, aim.power)) * 2.6;
  const rad = (Math.max(0, Math.min(90, aim.angleDeg)) * Math.PI) / 180;
  const dir = side === 'L' ? 1 : -1;               // 水平方向分量
  const vx = v * Math.cos(rad) * dir;
  const vy = v * Math.sin(rad);
  const w = state.wind;
  const traj = [{ x: x0, y: y0 }];
  let x = x0, y = y0, t = 0, hit = null;
  while (t < 12) {
    t += DT;
    x = x0 + vx * t + 0.5 * w * t * t;
    y = y0 - vy * t + 0.5 * G * t * t;
    if (x < -20 || x > W + 20) break;
    traj.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
    // 命中堡垒盒（堡顶 y=250 到地面 300）
    for (const s2 of ['L', 'R']) {
      const f = FORT[s2];
      if (x >= f.x0 && x <= f.x1 && y >= FORT.top && y <= GROUND) hit = s2;
    }
    if (hit) break;
    if (y >= GROUND) { y = GROUND; traj[traj.length - 1] = { x: Math.round(x * 10) / 10, y }; break; }
  }
  const land = traj[traj.length - 1];
  return { traj, hit, land, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

/** 结算一手：应用命中 → 新 state（含回合推进/风重摇/终局）。 */
export function applyThrow(state, aim) {
  const r = throwJavelin(state, aim);
  const foe = state.turn === 'L' ? 'R' : 'L';
  const hp = { ...state.hp };
  if (r.hit) hp[r.hit] -= 1;
  const over = hp.L <= 0 || hp.R <= 0;
  // AI 逼近记录：AI 方出手后，落点相对目标的符号差
  const lastMiss = { ...state.lastMiss, [state.turn]: r.x > FORT[foe].x1 ? +1 : r.x < FORT[foe].x0 ? -1 : 0 };
  return {
    state: {
      ...state,
      hp,
      turn: foe,
      round: state.round + 1,
      wind: over ? state.wind : windOf(state.seed, state.round + 1),
      lastMiss,
      over,
      winner: over ? (hp.L <= 0 && hp.R <= 0 ? (state.turn) : (hp.L <= 0 ? 'R' : 'L')) : null,
    },
    result: r,
  };
}

/** 电脑 AI：数值解——对 30-100 力度逐档用引擎试算（含当前风），选落点最接近对方堡心的组合；
 *  加角度抖动与上次落点方向微调，多回合逐步逼近。确定性（同 state 同 rand 同输出）。 */
export function aiPick(state, side, rand = Math.random) {
  const foe = side === 'L' ? 'R' : 'L';
  const angleDeg = 40 + rand() * 12;                       // 40-52°
  const target = (FORT[foe].x0 + FORT[foe].x1) / 2;
  let best = 70, bestErr = Infinity;
  for (let pw = 30; pw <= 100; pw += 1) {
    const r = throwJavelin({ ...state, turn: side }, { angleDeg, power: pw });
    const err = Math.abs(r.x - target);
    if (err < bestErr) { bestErr = err; best = pw; }
  }
  const miss = state.lastMiss?.[side];
  const pw = best + (miss === -1 ? 3 : miss === 1 ? -3 : 0) + (rand() * 6 - 3);
  return { angleDeg, power: Math.max(30, Math.min(100, pw)) };
}
