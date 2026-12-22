const g=require(__dirname+'/game.js');const A=require('assert');
const s=g.fresh();s.stage=5;s.atk=1e9;s.hp=1e9;const w=g.newWorld(s);const rng=Math.random;
while(w.wave<3){g.step(s,w,0.1,rng,null);}
w.hp=-1;w.ev.length=0;g.step(s,w,0.1,rng,null);A.strictEqual(w.phase,'fail');
for(let i=0;i<400&&w.phase==='fail';i++)g.step(s,w,0.1,rng,null);
A.strictEqual(w.phase,'play');A.strictEqual(w.wave,2);
let ev=[];for(let i=0;i<20;i++){g.step(s,w,0.1,rng,null);ev.push(...w.ev.splice(0));}
A.ok(ev.some(e=>e.k==='wave'&&e.n===3),'フェーズ3から');
const s2=g.fresh();s2.stage=5;s2.atk=1e9;s2.hp=1e12;const v=g.newWorld(s2);
while(!v.boss||!v.enemies.some(e=>e.boss)){g.step(s2,v,0.1,rng,null);}
A.ok(v.enemies.length>=3,'お供つき '+v.enemies.length);console.log('ok');
{ // ボスは10フェーズごと。クリアは最後のボスを倒したとき
  const s3 = g.fresh(); s3.atk = 1e9; s3.hp = 1e12; const x = g.newWorld(s3); const bs = []; let clear = 0, last = 0;
  for (let i = 0; i < 200000 && !clear; i++) { g.step(s3, x, 0.05, rng, null); for (const e of x.ev.splice(0)) { if (e.k === 'wave' && e.boss) bs.push(e.n); if (e.k === 'clear') clear++; } }
  A.deepStrictEqual(bs, [10, 20, 30]); A.strictEqual(clear, 1); console.log('boss ok');
  A.strictEqual(s3.stage, 2); A.strictEqual(s3.wv, 0);                      // クリアした瞬間に次のステージ
}
{ const a = g.fresh(); a.atk = 1e9; a.hp = 1e12; const x = g.newWorld(a); while (x.wave < 13) { g.step(a, x, 0.1, rng, null); x.ev.length = 0; }
  A.strictEqual(g.newWorld(g.sanitize(JSON.parse(JSON.stringify(a)))).wave, 12); console.log('resume ok'); }
{ // 閉じて開き直しても、いたフェーズから。前のフェーズに戻れる
  const s4 = g.fresh(); s4.atk = 1e9; s4.hp = 1e12; const w4 = g.newWorld(s4);
  A.strictEqual(g.prevWave(s4, w4), false);
  while (w4.wave < 11) g.step(s4, w4, 0.05, rng, null);
  const s5 = g.sanitize(JSON.parse(JSON.stringify(s4))); const w5 = g.newWorld(s5);
  while (w5.wave === 10) g.step(s5, w5, 0.05, rng, null);
  A.strictEqual(w5.wave, 11);
  A.strictEqual(g.prevWave(s5, w5), true); w5.ev.length = 0; g.step(s5, w5, 0.05, rng, null);
  A.strictEqual(w5.wave, 10); A.strictEqual(w5.boss, true);                 // 10はボス
  A.strictEqual(g.sanitize({ wv: 999 }).wv, g.T.stage.waves - 1); A.strictEqual(g.sanitize({ wv: 'x' }).wv, 0);
  // 先のステージほど固いが、弾数には上限がある。ミッションの秒数も一緒に延びる
  A.strictEqual(g.toughAt(1), 1); A.strictEqual(g.toughAt(10000), g.toughAt(99999)); A.ok(g.toughAt(5000) > g.toughAt(500));
  A.strictEqual(g.bossSecAt(1), 30); A.strictEqual(g.missionText('bossfast', 10000), 'ボスを80秒以内に倒す');
  { // 攻撃がどれだけ強くても、最低の発数はいる。一団ぶん残っている間は、次のフェーズを待つ
    const s6 = g.fresh(); s6.stage = 9000; s6.atk = 1e300; s6.hp = 1e300; const w6 = g.newWorld(s6);
    w6.wave = 1; w6.waveT = 0; w6.intro = 0;
    const n = g.waveSize(9000);
    for (let i = 0; i < n; i += 1) w6.enemies.push({ id: 100 + i, kind: 0, shape: 0, color: 0, x: 300 + i, size: 1, hp: 10, max: 10, atk: 0, def: 0, spd: 0, money: 1, cool: 0, ph: 0 });
    let hits = 0;
    while (w6.enemies.length === n && w6.wave === 1) { g.step(s6, w6, 0.05, rng, null); hits += w6.ev.filter((e) => e.k === 'shot').length; w6.ev.length = 0; }
    A.strictEqual(w6.wave, 1); A.ok(Math.abs(hits - g.toughAt(9000)) <= 1, `弾数 ${hits}`);
  }
  // 細工したバックアップコードの文字が、画面（HTML）まで届かない
  const 悪 = g.fresh(); 悪.day = { d: '2026-12-22', g: [{ id: '<svg onload=alert()>', n: 1 }, { id: 'kills', n: 100 }], c: {}, ok: ['<b>'] };
  A.deepStrictEqual(g.sanitize(悪).day.g, [{ id: 'kills', n: 100 }]); A.strictEqual(g.dailyText({ id: '<b>', n: 1 }), '');
  console.log('phase ok');
}
