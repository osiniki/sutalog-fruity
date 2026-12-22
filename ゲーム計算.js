// ミニゲームのバランス計算（ゲームの外で動く）。
//   node ゲーム計算.js [目標ステージ] [時間の上限（時間）]
// 毎コマ「お金が足りればガチャ」を繰り返す遊び方で、各ステージに着くまでの
// 遊んだ時間を数える。仕様の目標は「10000ステージ ≒ 500時間」。
const g = require('./game.js');

// 同じ数が出るように、乱数は種つきにする
const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const simulate = (target, maxHours = 2000, dt = 0.2) => {
  const rng = mulberry(12345);
  const s = g.fresh(); const w = g.newWorld(s);
  const marks = {}; const every = target >= 1000 ? 500 : target >= 100 ? 50 : 10;
  const t0 = Date.now();
  while (s.best < target && s.playSec < maxHours * 3600) {
    while (g.pull(s, rng, w)) { /* 買えるだけ回す */ }
    g.step(s, w, dt, rng, null);
    w.ev.length = 0;
    if (s.best && s.best % every === 0 && !(s.best in marks)) marks[s.best] = s.playSec / 3600;
  }
  return { s, marks, secs: (Date.now() - t0) / 1000 };
};

if (require.main === module) {
  const target = Number(process.argv[2]) || 300;
  const hours = Number(process.argv[3]) || 2000;
  const { s, marks, secs } = simulate(target, hours);
  console.log(`計算にかかった時間 ${secs.toFixed(1)}秒`);
  console.log('ステージ → 遊んだ時間（時間）');
  let prev = 0; let prevStage = 0;
  for (const [st, h] of Object.entries(marks)) {
    console.log(`  ${st}: ${h.toFixed(2)}h  （この間 1ステージ平均 ${(((h - prev) * 3600) / (st - prevStage)).toFixed(0)}秒）`);
    prev = h; prevStage = Number(st);
  }
  console.log(`最高 Stage ${s.best}、ガチャ ${s.pulls}回、HP ${g.fmt(s.hp)} 攻撃 ${g.fmt(s.atk)} 防御 ${g.fmt(s.def)}、合計 ${(s.playSec / 3600).toFixed(2)}時間`);
}
module.exports = { simulate };
