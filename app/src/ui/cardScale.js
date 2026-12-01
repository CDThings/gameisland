// ui/cardScale.js — 牌桌「大字模式」（适老化）全局开关。
// 机制：html[data-card-scale="large"] 时 --card-scale=1.3（默认 1，定义在 src/style.css），
//       各牌桌把自己的牌宽变量乘上 var(--card-scale) 即接入；文字档位各桌自行加少量覆盖规则。
// 接入两步（新桌照抄）：① 牌宽 = calc(原尺寸 * var(--card-scale))；② 按钮调 toggleCardScale()。
// 掼蛋（.gtable）已接入；牛牛（.nn）/德州（.hd）/麻将（.mj）后续各接一行即可。
// 存储走 env.js 适配层（DBX 沙箱无 localStorage，走 host.storage；浏览器回落 localStorage）。
import { ref, watch } from 'vue';
import { localGet, localSet } from '../env.js';

const KEY = 'games.cardScale.v1';

function read() {
  return localGet(KEY) === 'large' ? 'large' : 'normal';
}
function apply(v) {
  if (v === 'large') document.documentElement.dataset.cardScale = 'large';
  else delete document.documentElement.dataset.cardScale; // 标准档不落属性，:root 默认 --card-scale:1
}

export const cardScale = ref(read());
watch(cardScale, (v) => {
  localSet(KEY, v);
  apply(v);
});
apply(cardScale.value); // 首次 import 即生效（刷新后直接恢复上次选择）

export function toggleCardScale() {
  cardScale.value = cardScale.value === 'large' ? 'normal' : 'large';
}
