import test from 'node:test';
import assert from 'node:assert/strict';
import { createWar, throwJavelin, applyThrow, aiPick, launchOf, FORT, W, HP0 } from '../src/games/javelinwar.js';

test('投矛战争：开局状态（HP3/左先/风在 ±30）', () => {
  const s1 = createWar(42);
  const s2 = createWar(42);
  assert.deepEqual(s1, s2, '同 seed 确定性');
  assert.equal(s1.hp.L, HP0);
  assert.equal(s1.hp.R, HP0);
  assert.equal(s1.turn, 'L');
  assert.ok(s1.wind >= -30 && s1.wind <= 30);
  assert.notEqual(createWar(1).wind, createWar(2).wind, '不同 seed 不同风');
});

test('投矛战争：抛物线物理（45° 全力必越中路 / 小力短射）', () => {
  const s = createWar(42);
  const big = throwJavelin(s, { angleDeg: 45, power: 100 });
  assert.ok(big.x > 500, `全力 45° 应飞过中场（x=${big.x}）`);
  const small = throwJavelin(s, { angleDeg: 45, power: 30 });
  assert.ok(small.x < 400, `30 力短射不过半（x=${small.x}）`);
  assert.ok(big.traj.length > 10, '轨迹有采样点');
  assert.ok(big.traj.every((p) => p.y <= 300 + 0.01), '轨迹不出地');
});

test('投矛战争：直射命中对方堡垒扣血 + 终局', () => {
  // 静风（wind=0）45° 扫参找命中组合（45° 射程最远，power≈97+ 落点 721-780 进堡盒），确定性验证
  const s = { ...createWar(42), wind: 0 };
  let hitParams = null;
  for (let pw = 80; pw <= 100 && !hitParams; pw += 1) {
    const r = throwJavelin(s, { angleDeg: 45, power: pw });
    if (r.hit === 'R') hitParams = { angleDeg: 45, power: pw };
  }
  assert.ok(hitParams, '扫参应找到命中右堡的组合');
  const a = applyThrow(s, hitParams);
  assert.equal(a.state.hp.R, HP0 - 1, '右堡扣血');
  assert.equal(a.state.turn, 'R', '轮到对方');
  // 静风下同一参数必复现命中 → 连续扣到 0 出终局
  let cur = { ...a.state, wind: 0 };
  while (!cur.over) {
    cur = { ...applyThrow({ ...cur, turn: 'L' }, hitParams).state, wind: 0 };
  }
  assert.equal(cur.hp.R, 0);
  assert.equal(cur.winner, 'L', '左方胜');
});

test('投矛战争：打中自己堡也扣血（乱射彩蛋）+ 胜负判定', () => {
  // R 方竖直上抛（90°，vx=0）静风落回自家堡盒 → 自伤（createWar 默认 L 先手，这里拨到 R）
  const s = { ...createWar(7), wind: 0, turn: 'R' };
  const a = applyThrow(s, { angleDeg: 90, power: 60 });
  assert.equal(a.state.hp.R, HP0 - 1, '竖直上抛落回自家堡盒自扣');
  // 终局：连续扣到 0
  let cur = a.state;
  while (!cur.over) {
    cur = { ...applyThrow({ ...cur, turn: 'R', wind: 0 }, { angleDeg: 90, power: 60 }).state, wind: 0 };
  }
  assert.equal(cur.over, true);
  assert.equal(cur.winner, 'L', '右堡归零左方胜');
});

test('投矛战争：AI 逐步逼近（同一局面重复出手，落点收敛进堡盒±150）', () => {
  let s = createWar(99);
  s.turn = 'R'; // AI 执右
  const r = randLcg(42);
  let last = null;
  let converged = 0;
  for (let i = 0; i < 24; i++) {
    const aim = aiPick(s, 'R', r);
    const a = applyThrow(s, aim);
    last = a.result;
    if (a.result.hit === 'L') converged++;
    // 只推进 R 的回合（L 手动 pass 效果：直接改回 turn）——简化：连续 R 出手
    a.state.turn = 'R';
    a.state.round += 0;
    s = { ...a.state, turn: 'R' };
    if (s.over) break;
  }
  assert.ok(converged >= 1, `AI 24 手内至少命中 1 次（实际 ${converged}）`);
});

/** 线性同余（测试用确定性随机） */
function randLcg(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}
