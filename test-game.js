// ミニゲームの検査（計算の部分。画面は使わない）
const assert = require('assert');
const g = require('./game.js');
const { simulate } = require('./ゲーム計算.js');

// 数字の表記
for (const [n, s] of [[0, '0'], [999, '999'], [1000, '1K'], [1500, '1.5K'], [12345, '12.3K'], [123456, '123K'],
  [1e6, '1M'], [2.5e9, '2.5B'], [1e12, '1T'], [1e15, '1e15'], [1.23e20, '1.23e20']]) {
  assert.strictEqual(g.fmt(n), s, `fmt(${n})`);
}
assert.strictEqual(g.fmt(Infinity), '∞');

// ダメージ式（攻撃×100÷(100+防御)、最低1）
assert.strictEqual(g.damage(10, 0), 10);
assert.strictEqual(g.damage(100, 100), 50);
assert.strictEqual(g.damage(1, 1e9), 1);

// ガチャの値段は増える一方
assert.strictEqual(g.gachaCost(0), 100);
for (let i = 0; i < 200; i += 1) assert.ok(g.gachaCost(i + 1) >= g.gachaCost(i));

// 検索の合図: ひらがな・カタカナ・ローマ字・英語
for (const q of ['ゲーム', 'げーむ', 'geemu', 'gemu', 'game', 'GAME', 'ｇａｍｅ', 'ゲー', 'gam']) assert.ok(g.isGameWord(q), q);
for (const q of ['', 'げ', 'ゲ', 'g', 'こんにちは', 'java', '出席']) assert.ok(!g.isGameWord(q), q);

// 壊れた保存は初期値に戻る
assert.deepStrictEqual(g.sanitize(null), g.fresh());
assert.deepStrictEqual(g.sanitize({ money: 'a', hp: -5, atk: NaN }).hp, g.T.start.hp);
assert.strictEqual(g.sanitize({ money: 50, best: 7.9 }).best, 7);

// ガチャ: お金が足りなければ回らない。足りれば必ず3つのどれかが上がる
const seq = (xs) => { let i = 0; return () => xs[i++ % xs.length]; };
{
  const s = g.fresh();
  assert.strictEqual(g.pull(s, Math.random), null);
  s.money = 1000;
  const w = g.newWorld(s);
  const before = { hp: s.hp, atk: s.atk, def: s.def };
  const r = g.pull(s, seq([0.99, 0.0]), w);      // SR（確率の末尾）、HP
  assert.strictEqual(r.rarity, 'SR'); assert.strictEqual(r.stat, 'hp');
  assert.strictEqual(s.hp - before.hp, r.gain); assert.ok(r.gain >= g.T.gacha.floor.hp[2]);
  assert.strictEqual(w.hp, s.hp);                // 上がったぶんは戦場でも回復する
  assert.strictEqual(s.money, 1000 - 100); assert.strictEqual(s.pulls, 1);
  const r2 = g.pull(s, seq([0.0, 0.74]), w);     // N、防御（初期値0でも下限ぶん上がる）
  assert.strictEqual(r2.stat, 'def'); assert.ok(s.def >= g.T.gacha.floor.def[0]);
}

// 戦い: 強ければクリアして次へ。弱ければやられて、同じステージをやり直す
{
  const rng = seq([0.1, 0.4, 0.7]);
  const s = g.fresh(); s.atk = 1e6; s.hp = 1e6;
  const w = g.newWorld(s);
  for (let i = 0; i < 20000 && s.best < 1; i += 1) { g.step(s, w, 0.05, rng, null); w.ev.length = 0; }
  assert.strictEqual(s.best, 1); assert.ok(s.money > 0 && s.kills >= g.T.stage.waves);
  for (let i = 0; i < 100 && s.stage < 2; i += 1) { g.step(s, w, 0.05, rng, null); w.ev.length = 0; }
  assert.strictEqual(s.stage, 2);
}
{
  const s = g.fresh(); s.hp = 1; s.atk = 1;
  const w = g.newWorld(s); let failed = false;
  for (let i = 0; i < 20000 && !failed; i += 1) { g.step(s, w, 0.05, Math.random, null); failed = w.ev.some((e) => e.k === 'fail'); w.ev.length = 0; }
  assert.ok(failed, '弱いとやられる');
  for (let i = 0; i < 100; i += 1) { g.step(s, w, 0.05, Math.random, null); w.ev.length = 0; }
  assert.strictEqual(s.stage, 1); assert.strictEqual(w.phase, 'play');   // 同じステージの最初から
}

// バランス: ステージ300まで進めて、1ステージ平均が 1〜4分に収まるか
{
  const { s } = simulate(300, 100);
  assert.strictEqual(s.best, 300, '途中で進めなくなっていないか');
  const per = s.playSec / 300;
  assert.ok(per > 60 && per < 240, `1ステージ ${per.toFixed(0)}秒`);
}

// 階級
const R = (b, god) => g.rankOf(b, god).text;
assert.strictEqual(R(0), 'Beginner I'); assert.strictEqual(R(10), 'Regular I'); assert.strictEqual(R(39), 'Regular III');
assert.strictEqual(R(40), 'Bronze I'); assert.strictEqual(R(2499), 'Master VIII'); assert.strictEqual(R(2500), 'Legend I');
assert.strictEqual(R(7500), 'Append I'); assert.strictEqual(R(9999), 'Append X');
assert.strictEqual(R(10000, 'atk'), 'Fafnir I'); assert.strictEqual(R(10250, 'def'), 'Gaia II');
assert.strictEqual(R(12250, 'hp'), 'Jormungandr X'); assert.strictEqual(R(13249, 'hp'), 'Jormungandr X');
assert.strictEqual(R(13250, 'atk'), 'Fafnir X+1'); assert.strictEqual(R(15250, 'atk'), 'Fafnir X+3');
assert.strictEqual(g.rankOf(3000).frame, 'gold'); assert.strictEqual(g.rankOf(10000).frame, 'rainbow'); assert.strictEqual(g.rankOf(50).frame, '');
for (let b = 0; b < 16000; b += 7) { const k = g.rankOf(b, 'atk'); assert.ok(k.name && k.tier, `rank ${b}`); }
assert.strictEqual(g.godOf({ atk: 5000, def: 10, hp: 100 }), 'atk');
assert.strictEqual(g.godOf({ atk: 10, def: 10, hp: 100 }), 'atk');          // 同点は攻撃
assert.strictEqual(g.godOf({ atk: 10, def: 10, hp: 500 }), 'hp');

// 敵の解禁: ステージ1は普通の形・普通の色・最初の5種だけ
{
  const rng = () => Math.random();
  for (let i = 0; i < 300; i += 1) { const e = g.rollSpec(1, rng); assert.ok(e.shape === 0 && e.color === 0 && e.kind < 5); }
  const seen = { shape: new Set(), color: new Set() };
  for (let i = 0; i < 4000; i += 1) { const e = g.rollSpec(5000, rng); seen.shape.add(e.shape); seen.color.add(e.color); }
  assert.strictEqual(seen.shape.size, 7); assert.strictEqual(seen.color.size, 23);
  assert.ok(g.enemyAt(200, { kind: 0, shape: 0, color: 5 }, false).fly, '天使は飛ぶ');
  // 巨大は高HP・金は高額
  const base = g.enemyAt(60, { kind: 0, shape: 0, color: 0 }, false);
  assert.ok(g.enemyAt(60, { kind: 0, shape: 3, color: 0 }, false).hp > base.hp * 3);
  assert.ok(g.enemyAt(60, { kind: 0, shape: 0, color: 3 }, false).money > base.money * 4);
  assert.ok(g.enemyAt(60, { kind: 0, shape: 0, color: 2 }, false).spd > base.spd);
}

// ステージの名前
const N = (n) => g.stageInfo(n).text;
assert.strictEqual(N(1), 'EASY 1-1'); assert.strictEqual(N(10), 'EASY 1-10'); assert.strictEqual(N(11), 'EASY 2-1');
assert.strictEqual(N(g.stageInfo ? 206 : 0), 'NORMAL 1-1');
assert.ok(/^無:終焉 \d+-\d+$/.test(N(10000)), N(10000));
assert.strictEqual(N(10001), '超越∞ 1-1'); assert.strictEqual(N(10011), '超越∞ 2-1');
{ const seen = new Set(); for (let n = 1; n <= 10001; n += 1) { const t = N(n); assert.ok(!seen.has(t), `重複 ${t}`); seen.add(t); } }
assert.ok(N(1400).includes('終焉')); assert.ok(/^裏:EASY/.test(N(1436)), N(1436));
// 難易度が上がると一団が増える
assert.ok(g.waveSize(1) >= 4); assert.ok(g.waveSize(3000) > g.waveSize(1)); assert.ok(g.waveSize(9999) <= g.T.stage.sizeMax);

// 攻撃速度は 0〜100% で止まる。10連
{
  const s = g.fresh(); s.money = 1e9; s.spd = 99;
  for (let i = 0; i < 400; i += 1) g.pull(s, Math.random);
  assert.strictEqual(s.spd, 100);
  const s2 = g.fresh(); s2.money = 50;
  assert.strictEqual(g.pullN(s2, Math.random, null, 10), null); assert.strictEqual(s2.pulls, 0);
  s2.money = g.costN(s2, 10);
  const rs = g.pullN(s2, Math.random, null, 10);
  assert.strictEqual(rs.length, 10); assert.strictEqual(s2.pulls, 10); assert.ok(s2.money < 1e-6 + 1);
  assert.strictEqual(g.sanitize({ spd: 500 }).spd, 100);
}

// 共有コード・バックアップ
{
  const s = g.fresh(); s.best = 1234; s.kills = 99; s.hp = 5e12; s.atk = 321; s.spd = 40; s.playSec = 7200.7; s.pals = [1, 2]; s.money = 777; s.god = 'def';
  const code = g.shareCode(s);
  assert.ok(code.startsWith('FRUITY-'));
  const r = g.readShare(code);
  assert.strictEqual(r.best, 1234); assert.strictEqual(r.hp, 5e12); assert.strictEqual(r.spd, 40); assert.strictEqual(r.rank.text, g.rankOf(1234).text);
  assert.ok(!code.includes('777'), '所持金などは入れない');
  assert.strictEqual(g.readShare(code.slice(0, -1) + (code.slice(-1) === '0' ? '1' : '0')), null, '1文字違えば読めない');
  assert.strictEqual(g.readShare(code.slice(0, 20)), null); assert.strictEqual(g.readShare('hello'), null); assert.strictEqual(g.readShare(''), null);
  assert.strictEqual(g.readShare(g.backupCode(s)), null, 'バックアップを共有コードとしては読まない');
  const bk = g.backupCode(s);
  assert.deepStrictEqual(g.readBackup(bk), g.sanitize(s));
  assert.strictEqual(g.readBackup(bk + 'x'), null); assert.strictEqual(g.readBackup(code), null);
}

// 閉じている間の報酬: 8時間まで、収入の半分、1分未満は0
{
  const s = g.fresh(); s.mps = 10; s.last = 1000000;
  assert.strictEqual(g.offlineGain(s, 1000000 + 30000), null);
  assert.strictEqual(g.offlineGain(s, 1000000 + 3600e3).money, 3600 * 10 * 0.5);
  assert.strictEqual(g.offlineGain(s, 1000000 + 100 * 3600e3).sec, 8 * 3600);
  assert.strictEqual(g.offlineGain(g.fresh(), Date.now()), null);
}

// お供: 決めたステージのボスを初めて倒すと増える（最大3）。攻撃は戦士の半分
{
  const s = g.fresh(); s.stage = 10; s.atk = 1e7; s.hp = 1e9; s.best = 9;
  const w = g.newWorld(s); const rng = () => 0.3;
  for (let i = 0; i < 40000 && s.pals.length === 0; i += 1) { g.step(s, w, 0.05, rng, null); w.ev.length = 0; }
  assert.strictEqual(s.pals.length, 1);
  const s2 = g.fresh(); s2.pals = [0, 1, 2]; s2.stage = 50; s2.best = 49; s2.atk = 1e9; s2.hp = 1e12;
  const w2 = g.newWorld(s2);
  for (let i = 0; i < 40000 && s2.best < 50; i += 1) { g.step(s2, w2, 0.05, rng, null); w2.ev.length = 0; }
  assert.strictEqual(s2.pals.length, 3, '最大3体');
  const s3 = g.fresh(); s3.pals = [0]; s3.atk = 100; const w3 = g.newWorld(s3);
  w3.enemies.push({ id: 99, x: 300, hp: 1e9, def: 0, atk: 0, spd: 0, cool: 0, size: 1, boss: false, max: 1e9 });
  w3.waveT = 1e9; w3.wave = 99;
  g.step(s3, w3, 0.02, rng, null);
  const hits = w3.ev.filter((e) => e.k === 'shot');
  assert.deepStrictEqual(hits.map((e) => e.d).sort((a, b) => a - b), [50, 100]);
}

// 新しい敵の動き
{
  const mk = (over = {}) => ({ id: 50 + Math.floor(Math.random() * 1e6), x: 400, cool: 0, ph: 0, ...g.enemyAt(200, { kind: 0, shape: 0, color: 0 }, false), max: 1e9, hp: 1e9, ...over });
  const world = (s) => { const w = g.newWorld(s); w.wave = 99; w.waveT = 1e9; return w; };
  const T = g.T; const ci = (id) => T.colors.findIndex((c) => c.id === id);
  // 爆弾: 触れると爆発して戦士に攻撃×3。お金は入らない
  { const s = g.fresh(); s.hp = 1e9; const w = world(s); w.hp = 1e9;
    w.enemies.push(mk({ ...g.enemyAt(200, { kind: 0, shape: 0, color: ci('bomb') }, false), x: w.wx + 20, id: 7, max: 1e9, hp: 1e9 }));
    g.step(s, w, 0.02, Math.random, null);
    assert.ok(w.hp < 1e9, '爆発で減る'); assert.strictEqual(w.enemies.length, 0); assert.strictEqual(s.kills, 0); }
  // 分裂: 倒すと小さな2体
  { const s = g.fresh(); s.atk = 1e12; const w = world(s);
    const e = { ...g.enemyAt(200, { kind: 0, shape: 0, color: ci('split') }, false), id: 8, x: 300, cool: 0, ph: 0, hp: 1, max: 100 };
    w.enemies.push(e); g.step(s, w, 0.02, Math.random, null);
    assert.strictEqual(w.enemies.length, 2); assert.ok(w.enemies.every((m) => m.mini && m.size === 0.6 && !m.trait)); }
  // 回復役: 3秒でまわりの敵が治る
  { const s = g.fresh(); const w = world(s); s.atk = 1;
    const h = { ...g.enemyAt(200, { kind: 0, shape: 0, color: ci('healer') }, false), id: 9, x: 900, cool: 0, ph: 0, max: 1000, hp: 1000, spd: 0 };
    const o = mk({ id: 10, x: 800, hp: 500, max: 1000, spd: 0 });
    w.enemies.push(h, o);
    for (let i = 0; i < 200; i += 1) g.step(s, w, 0.02, Math.random, null);
    assert.ok(o.hp >= 540, `治る ${o.hp}`); }
  // 氷: 撃たれると遅くなる（下限35%）
  { const s = g.fresh(); s.atk = 1; s.hp = 1e15; const w = world(s);
    const e = { ...g.enemyAt(200, { kind: 0, shape: 0, color: ci('ice') }, false), id: 11, x: 400, cool: 0, ph: 0, max: 1e12, hp: 1e12 };
    w.enemies.push(e);
    for (let i = 0; i < 4000; i += 1) { g.step(s, w, 0.02, Math.random, null); w.ev.length = 0; }
    assert.ok(e.chill < 0.4 && e.chill >= 0.35, `chill ${e.chill}`); }
  // 幽霊: 弾を避けると0ダメージ
  { const s = g.fresh(); const w = world(s);
    const e = { ...g.enemyAt(200, { kind: 0, shape: 0, color: ci('ghost') }, false), id: 12, x: 400, cool: 0, ph: 0, max: 1e12, hp: 1e12 };
    w.enemies.push(e); const before = e.hp;
    g.step(s, w, 0.02, () => 0.0, null);                                   // 乱数0 → 必ず避ける
    assert.strictEqual(e.hp, before); assert.ok(w.ev.some((v) => v.k === 'miss')); }
  // 雷: 遠くにいる間に瞬間移動する
  { const s = g.fresh(); const w = world(s);
    const e = { ...g.enemyAt(200, { kind: 0, shape: 0, color: ci('thunder') }, false), id: 13, x: 950, cool: 0, ph: 0, max: 1e12, hp: 1e12, bt: 0.01 };
    w.enemies.push(e); g.step(s, w, 0.02, Math.random, null);
    assert.ok(w.ev.some((v) => v.k === 'blink')); }
  // 専用ボス・お供の進化・戦士の飾り
  { const at = (st, r) => g.bossKindAt(st, () => r);                              // 出られるものの重みで割る。先頭が「ふつうのボス」
    assert.strictEqual(at(49, 0.99), null); assert.strictEqual(at(50, 0.3), null); assert.strictEqual(at(50, 0.99), 'king');
    assert.strictEqual(at(300, 0.99), 'storm'); assert.strictEqual(at(300, 0.2), null);
    let n = 0; const rr = (() => { let a = 7; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
    for (let i = 0; i < 20000; i += 1) if (g.bossKindAt(300, rr)) n += 1;
    assert.ok(Math.abs(n / 20000 - 65 / 105) < 0.02, `専用ボスの割合 ${n / 20000}`); }
  assert.deepStrictEqual([0, 499, 500, 1999, 2000].map(g.palLevel), [1, 1, 2, 2, 3]);
  assert.deepStrictEqual([0, 10, 100, 250, 2500].map(g.decoOf), ['', 'band', 'helm', 'crown', 'cape']);
  assert.ok(g.enemyAt(300, { kind: 0, shape: 0, color: 0 }, true, 'angel').fly);
  assert.ok(g.enemyAt(300, { kind: 0, shape: 0, color: 0 }, true, 'shadow').dodge > 0);
}

// 追加の敵・フェーズ表示・ミッション・天井・課題・実績
{
  const T = g.T; const ci = (id) => T.colors.findIndex((c) => c.id === id);
  const mkw = () => { const s = g.fresh(); const w = g.newWorld(s); w.wave = 99; w.waveT = 1e9; return { s, w }; };
  const mk = (s, id, color, over = {}) => ({ ...g.enemyAt(200, { kind: 0, shape: 0, color: ci(color) }, false), id, x: 400, cool: 0, ph: 0, ...over });
  // 巨大は3段階（2倍・3倍・4倍）
  assert.deepStrictEqual(T.shapes.filter((x) => x.giant).map((x) => x.size), [5.2, 7.8, 10.4]);
  // フェーズ：まず名前を見せて（敵なし）、2.5秒あとに敵が出る
  { const s = g.fresh(); const w = g.newWorld(s); let t = 0; const evs = [];
    while (t < 0.7 && !w.enemies.length) { g.step(s, w, 0.02, Math.random, null); t += 0.02; evs.push(...w.ev.splice(0)); }
    assert.ok(evs.some((e) => e.k === 'wave' && e.n === 1)); assert.strictEqual(w.enemies.length, 0); assert.ok(w.intro > 0.5);
    for (let i = 0; i < 140; i += 1) g.step(s, w, 0.02, Math.random, null);
    assert.ok(w.enemies.length > 0, '2.5秒後に敵が出る'); assert.ok(s.dex.length >= 1, '図鑑に記録'); }
  // 盾はダメージ半分、鏡ははね返す、ステルスは近づくまで撃てない
  { const { s, w } = mkw(); s.atk = 1000; const a = mk(s, 1, 'plain', { max: 1e12, hp: 1e12 }); const b = mk(s, 2, 'shield', { max: 1e12, hp: 1e12 });
    w.enemies.push(a); g.step(s, w, 0.02, () => 0.5, null); const da = 1e12 - a.hp; w.enemies.length = 0;
    w.enemies.push(b); w.gun = 0; g.step(s, w, 0.02, () => 0.5, null); const db = 1e12 - b.hp;
    assert.ok(db < da * 0.6 && db > 0, `盾 ${da} ${db}`); }
  { const { s, w } = mkw(); const m = mk(s, 3, 'mirror', { max: 1e12, hp: 1e12 }); w.enemies.push(m); w.hp = 1e9; s.hp = 1e9;
    g.step(s, w, 0.02, () => 0.0, null); assert.strictEqual(m.hp, 1e12); assert.ok(w.hp < 1e9 && w.ev.some((e) => e.k === 'reflect')); }
  { const { s, w } = mkw(); const st = mk(s, 4, 'stealth', { x: 900, max: 1e12, hp: 1e12 }); w.enemies.push(st);
    g.step(s, w, 0.02, Math.random, null); assert.ok(st.hid); assert.strictEqual(st.hp, 1e12); }
  // 毒・吸血・火の玉
  { const { s, w } = mkw(); s.hp = w.hp = 1e9; w.enemies.push(mk(s, 5, 'poison', { x: w.wx + 20, cool: 0 }));
    g.step(s, w, 0.02, Math.random, null); const h1 = w.hp; for (let i = 0; i < 50; i += 1) g.step(s, w, 0.02, Math.random, null);
    assert.ok(w.pz > 0 && w.hp < h1, '毒でじわじわ減る'); }
  { const { s, w } = mkw(); s.hp = w.hp = 1e9; const v = mk(s, 6, 'vamp', { x: w.wx + 20, hp: 10, max: 100 }); s.atk = 0.1; w.enemies.push(v);
    g.step(s, w, 0.02, Math.random, null); assert.ok(v.hp > 10, '吸血で回復'); }
  { const { s, w } = mkw(); s.hp = w.hp = 1e9; const f = mk(s, 7, 'fireball', { x: w.wx + 340, max: 1e12, hp: 1e12 }); w.enemies.push(f);
    g.step(s, w, 0.02, Math.random, null); assert.ok(w.ev.some((e) => e.k === 'fire'), '遠くから攻撃'); }
  // 磁石：いる間はお金が入らず、倒すと返ってくる
  { const { s, w } = mkw(); s.atk = 1e12; const mg = mk(s, 8, 'magnet', { x: 900, max: 100, hp: 1e18 }); const pl = mk(s, 9, 'plain', { x: 300, hp: 1, max: 1 });
    w.enemies.push(mg, pl); g.step(s, w, 0.02, Math.random, null);
    assert.strictEqual(s.money, 0); assert.ok(w.hold > 0); mg.hp = 0; g.step(s, w, 0.02, Math.random, null); assert.ok(s.money > 0 && w.hold === 0); }
  // 時計・寄生
  { const { s, w } = mkw(); const c1 = mk(s, 10, 'clock', { x: 800, ct: 0.01, max: 1e12, hp: 1e12 }); const o = mk(s, 11, 'plain', { x: 850, max: 1e12, hp: 1e12 });
    w.enemies.push(c1, o); g.step(s, w, 0.02, Math.random, null); assert.ok(o.haste > 0); }
  { const { s, w } = mkw(); const pa = mk(s, 12, 'parasite', { x: 300, hp: 0, max: 100 }); const o = mk(s, 13, 'plain', { x: 600, hp: 50, max: 100 }); const a0 = o.atk;
    w.enemies.push(pa, o); g.step(s, w, 0.02, Math.random, null); assert.ok(o.atk > a0 && o.inf === 1); }
  // ミッション・天気・ステージ名の確認
  assert.deepStrictEqual([0, 1, 2, 3].map(g.missionAt), ['nodmg', 'bossfast', 'still', 'nodmg']);
  assert.strictEqual(new Set(Array.from({ length: 40 }, (_, i) => g.weatherAt(i + 1))).size, 4);
  { const s = g.fresh(); s.stage = 3; const w = g.newWorld(s); assert.strictEqual(w.mission, 'nodmg'); w.wave = 99; w.waveT = 1e9; w.boss = true;
    s.atk = 1e12; const b = { ...g.enemyAt(3, { kind: 0, shape: 0, color: 0 }, true), id: 5, x: 400, cool: 0, ph: 0, hp: 1, max: 1 }; w.enemies.push(b); w.bossAt = w.t; g.step(s, w, 0.02, Math.random, null);
    const ck = w.ev.find((e) => e.k === 'clear'); assert.ok(ck && ck.ok && ck.extra > 0 && s.mis === 1); }
  // 天井：99回SRなしなら、次は必ずSR
  { const s = g.fresh(); s.money = 1e300; s.pity = 99; const r = g.pull(s, () => 0.0, null); assert.strictEqual(r.ri, 2); assert.strictEqual(s.pity, 0);
    const r2 = g.pull(s, () => 0.0, null); assert.strictEqual(r2.ri, 0); assert.strictEqual(s.pity, 1);
    s.ten = 0; g.pullN(s, () => 0.0, null, 10); assert.strictEqual(s.ten, 1); }
  // 毎日の課題：その日は同じ3つ。数えて、達成したらお金。実績は数字から決まる
  { const s = g.fresh(); s.stage = 200; const now = new Date(2026, 11, 22, 10).getTime(); const d1 = g.dailyEnsure(s, now).g.map((x) => x.id).join();
    assert.strictEqual(g.dailyEnsure(s, now + 3600e3).g.map((x) => x.id).join(), d1); assert.strictEqual(s.day.g.length, 3);
    const gl = s.day.g[0]; g.addCount(s, gl.id, gl.n); const out = g.dailyCheck(s); assert.strictEqual(out.length, 1); assert.ok(s.money > 0); assert.strictEqual(g.dailyCheck(s).length, 0);
    g.dailyEnsure(s, now + 86400e3); assert.notStrictEqual(s.day.d, g.dayKey(now)); assert.deepStrictEqual(s.day.ok, []);
    const back = g.sanitize(JSON.parse(JSON.stringify(s))); assert.deepStrictEqual(back.day, s.day); }
  { const s = g.fresh(); assert.strictEqual(g.ACH.filter((a) => a[3](s)).length, 0); s.kills = 100; s.best = 10; assert.ok(g.ACH.filter((a) => a[3](s)).length >= 3);
    assert.strictEqual(g.DEX_TOTAL, 10 * 29 + 5); }
  // 保存の読み込み：名前は8文字まで、おかしな図鑑は捨てる
  { const s = g.sanitize({ palNames: ['あいうえおかきくけこ', 5], dex: ['f1', 'zz', 'c9', 'c9k2', 7] }); assert.strictEqual(s.palNames[0].length, 8); assert.deepStrictEqual(s.dex, ['f1', 'c9k2']); }
}

console.log('ゲーム OK');
