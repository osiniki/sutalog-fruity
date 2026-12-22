// fruity ミニゲーム（1段階目: 骨格）
//
// 仕様は「ミニゲーム仕様.md」。ここに書いたことは仕様と合意したものだけ。
//   ・戦士（線の棒人間）が銃を自動で撃ち、フルーツの敵を倒してお金を稼ぐ
//   ・お金でガチャを回して HP・攻撃・防御を上げる
//   ・ステージ = 敵30体 + ボス。クリアで自動的に次へ。やられたら同じステージの最初から
//   ・通信はしない。保存はこのブラウザの localStorage だけ
//
// 作りは二つに分けてある。
//   計算（core）… 画面を使わない。Node でも動くので、検査と「バランス計算」に使う
//   画面（ui） … 全画面の枠・キャンバスの絵・ボタン。ブラウザでだけ動く
// ゲームが壊れても、sutalog.js 本体は止まらない（入口が try で呼ぶだけ）。
(() => {
  'use strict';

  // ================= 数字の表（調整はここだけ） =================
  const T = {
    start: { hp: 100, atk: 10, def: 0 },       // 戦士のはじめの値
    fireRate: 2,                                // 銃の連射（発/秒）。攻撃速度の強化で最大2倍
    range: 560,                                 // 銃が届く距離（画面の外の敵は撃たない）
    contact: 34,                                // 敵が戦士に触れる距離
    hitEvery: 1,                                // 敵が攻撃する間隔（秒）
    walk: 280,                                  // 戦士が動く速さ
    world: { w: 960, h: 540, ground: 440 },     // ゲーム画面（内部の座標）
    gacha: {
      base: 100,                                // 1回目の値段
      grow: 1.0065,                             // 回すたびに何倍になるか。1.0075 を超えると途中で進めなくなる（計算で確認済み）
      // [名前, 確率, 上がり幅（いまの値の割合）]
      rarity: [['N', 0.70, 0.02], ['R', 0.25, 0.05], ['SR', 0.05, 0.12]],
      // 値が低いうちの下限（N, R, SR の順）
      floor: { hp: [10, 25, 60], atk: [2, 5, 12], def: [1, 3, 7] },
      speed: [1, 3, 8],                         // 攻撃速度は「％」で上がる。0〜100％まで
      speedMax: 100,
      pity: 100,                                // SR が出ないまま、この回数まわすと、次は必ず SR
    },
    stage: {
      bossEvery: 10,                            // この回数のフェーズごとにボスが出る（最後のフェーズのボスを倒すとステージクリア）
      waves: 30,                                 // 1ステージは、この回数のフェーズ（敵の一団）＋ボス
      power: 1.5,                               // 敵の攻撃力の倍率（死ななすぎるときはここを上げる）
      bossWeights: { plain: 40, king: 25, shadow: 12.5, angel: 12.5, golem: 7.5, storm: 7.5 },   // ボスの出やすさ（出られるものだけで割合を出す）
      // 遊ぶ長さはここで決まる（10000ステージ≒4000時間）。ステージ10000で、倒すのに最低この発数がいる。
      // ★ 長くしたいとき grow を上げてはいけない。1.035 で途中から全く進めなくなる（計算で確認済み）
      tough: 160,
      guard: 1.5,                               // 敵の防御力の倍率
      speed: 2,                                 // 敵の足の速さの倍率
      skip: 0.2,                                  // 敵を倒しきったら、次のフェーズまでの残りをこの秒数に縮める
      intro: 1,                               // フェーズ名を見せてから、敵が出てくるまでの秒数
      waveGap: 20,                              // 次の一団が出てくるまでの秒数。一団ぶん以上残っているあいだは待つ
      sizes: [4, 5, 6, 7, 8, 9, 10],            // 難易度（EASY〜終焉）ごとの、一団の数
      sizeMax: 12,
      grow: 1.03,                               // ステージごとに敵の HP・攻撃が何倍になるか
      defGrow: 1.015,                           // 敵の防御（防御は式の中で2回効くので、ゆっくり）
      moneyGrow: 1.03,                          // ステージごとにお金が何倍になるか
      clearBonus: 200,                          // クリアのお金（ステージ1のとき）
      pause: 1.4,                               // クリア・やられたあとの間（秒）
    },
    base: { hp: 30, atk: 5, def: 3, spd: 110, money: 5 },     // ステージ1の普通の敵
    palStages: [10, 50, 100],                   // この番号のステージのボスを初めて倒すと、お供が1体仲間になる（最大3体）
    palPowers: [0.5, 0.65, 0.8],                // お供の攻撃 = 戦士の攻撃のこれだけ（Lv1〜3。Lv2は最高500、Lv3は最高2000ステージから）
    bossKinds: {                                // 100ステージごとの専用ボス
      king:   { hp: 1.5, atk: 1.2, def: 1.2, money: 3 },
      shadow: { hp: 1.2, atk: 1.5, def: 1,   money: 3, dodge: 0.25 },
      angel:  { hp: 2,   atk: 1.2, def: 1.3, money: 4, size: 1.3, fly: true, regen: 0.01 },
      golem:  { hp: 2,   atk: 1.3, def: 2.5, money: 5, size: 1.4 },
      storm:  { hp: 1.6, atk: 2,   def: 1.2, money: 5, dodge: 0.1 },
    },
    mission: { bossSec: 30, bonus: 0.5 },       // ステージごとのミッション。達成するとクリアのお金が+50%
    away: { maxHours: 8, rate: 0.5 },           // 閉じている間：最大8時間ぶん、いつもの収入の半分
    boss: { hp: 12, atk: 2, def: 1.5, spd: 0.6, money: 40, size: 2.2 },
    // フルーツごとの倍率（HP, 攻撃, 防御, 速さ, お金）
    // 元フルーツ。at = 出始めるステージ
    fruits: [
      { id: 'apple',      at: 1,   hp: 1.0, atk: 1.0, def: 1.0, spd: 1.0, money: 1.0 },
      { id: 'orange',     at: 1,   hp: 1.1, atk: 0.9, def: 1.0, spd: 1.1, money: 1.0 },
      { id: 'strawberry', at: 1,   hp: 0.8, atk: 1.0, def: 0.8, spd: 1.3, money: 1.1 },
      { id: 'banana',     at: 1,   hp: 1.0, atk: 1.1, def: 0.9, spd: 1.0, money: 1.0 },
      { id: 'grape',      at: 1,   hp: 1.4, atk: 0.9, def: 1.4, spd: 0.8, money: 1.2 },
      { id: 'cherry',     at: 12,  hp: 0.7, atk: 1.2, def: 0.7, spd: 1.3, money: 1.1 },
      { id: 'lemon',      at: 25,  hp: 0.9, atk: 1.3, def: 1.0, spd: 1.1, money: 1.1 },
      { id: 'peach',      at: 45,  hp: 1.2, atk: 1.0, def: 1.1, spd: 0.9, money: 1.2 },
      { id: 'watermelon', at: 70,  hp: 1.8, atk: 1.0, def: 1.3, spd: 0.7, money: 1.4 },
      { id: 'kiwi',       at: 100, hp: 1.1, atk: 1.2, def: 1.2, spd: 1.0, money: 1.3 },
    ],
    // 形。w = 出やすさ（普通の形を1とした重み）
    shapes: [
      { id: 'plain',   at: 1,  w: 1,    hp: 1,   atk: 1,   def: 1,   spd: 1,    money: 1,   size: 1 },
      { id: 'chimera', at: 10, w: 0.35, hp: 1.3, atk: 1.2, def: 1.2, spd: 0.95, money: 1.4, size: 1 },
      { id: 'wing',    at: 25, w: 0.3,  hp: 0.9, atk: 1.1, def: 0.8, spd: 1.15, money: 1.3, size: 1, fly: true },
      { id: 'giant',   at: 50, w: 0.15, hp: 4,   atk: 1.5, def: 1.3, spd: 0.6,  money: 3.5, size: 5.2, giant: true },     // 巨大は3段階（2倍・3倍・4倍）
      { id: 'stick',   at: 15, w: 0.3,  hp: 1.1, atk: 1.1, def: 1,   spd: 1.1,  money: 1.3, size: 1 },      // 顔がフルーツ・体は棒人間
      { id: 'giant2',  at: 300, w: 0.08, hp: 8,  atk: 1.8, def: 1.5, spd: 0.5,  money: 7,   size: 7.8, giant: true },
      { id: 'giant3',  at: 1000, w: 0.04, hp: 16, atk: 2.2, def: 1.7, spd: 0.45, money: 14,  size: 10.4, giant: true },
    ],
    // 色
    colors: [
      { id: 'plain',   at: 1,   w: 1,    hp: 1,   atk: 1,   def: 1,   spd: 1,   money: 1 },
      { id: 'black',   at: 20,  w: 0.2,  hp: 2.2, atk: 1.2, def: 1.2, spd: 0.7, money: 2.2 },
      { id: 'blue',    at: 35,  w: 0.2,  hp: 0.6, atk: 1,   def: 1,   spd: 1.5, money: 1.2, kb: true },
      { id: 'gold',    at: 60,  w: 0.04, hp: 4,   atk: 0.5, def: 3,   spd: 1,   money: 5,   flee: true },
      { id: 'rainbow', at: 100, w: 0.03, hp: 6,   atk: 2,   def: 1.5, spd: 1,   money: 8,   size: 1.3 },
      { id: 'angel',   at: 150, w: 0.03, hp: 3,   atk: 1.5, def: 1.5, spd: 1.1, money: 6,   fly: true },   // 天使：ネオンに光る、光の輪と大きな白い翼
      { id: 'devil',   at: 120, w: 0.08, hp: 0.6, atk: 2,   def: 0.8, spd: 1,   money: 1.5, trait: 'devil' },      // 攻撃が強く、HPは低め
      { id: 'ice',     at: 80,  w: 0.1,  hp: 1.3, atk: 1,   def: 1.2, spd: 1,   money: 1.4, trait: 'ice' },        // 撃たれるほど遅くなる
      { id: 'thunder', at: 90,  w: 0.1,  hp: 0.7, atk: 1.2, def: 1,   spd: 1.6, money: 1.5, trait: 'thunder' },    // 速い。ときどき瞬間移動
      { id: 'ghost',   at: 110, w: 0.08, hp: 1,   atk: 1,   def: 1,   spd: 0.9, money: 2,   trait: 'ghost', dodge: 0.25 },   // 弾が25%通り抜ける
      { id: 'bomb',    at: 100, w: 0.1,  hp: 0.8, atk: 1,   def: 0.8, spd: 1.1, money: 1.3, trait: 'bomb' },       // 触れると爆発（攻撃×3）
      { id: 'split',   at: 70,  w: 0.1,  hp: 1.2, atk: 1,   def: 1,   spd: 1,   money: 1.5, trait: 'split' },      // 倒すと小さな2体になる
      { id: 'mimic',   at: 500, w: 0.02, hp: 2.5, atk: 0.8, def: 1.5, spd: 0.5, money: 10,  trait: 'mimic' },      // 宝箱。お金が一番多い
      { id: 'healer',  at: 60,  w: 0.1,  hp: 1.2, atk: 0.3, def: 1,   spd: 0.9, money: 1.8, trait: 'healer' },     // まわりの敵を治す
      { id: 'shield',  at: 40,  w: 0.1,  hp: 1.5, atk: 1,   def: 1.8, spd: 0.9, money: 1.4, trait: 'shield' },     // 弾のダメージが半分
      { id: 'vamp',    at: 1200, w: 0.08, hp: 1,   atk: 1.3, def: 1,   spd: 1,   money: 1.6, trait: 'vamp' },       // 攻撃するたび自分が回復
      { id: 'poison',  at: 55,  w: 0.1,  hp: 1,   atk: 0.8, def: 1,   spd: 1,   money: 1.5, trait: 'poison' },     // 攻撃すると毒でじわじわ減る
      { id: 'magnet',  at: 2000, w: 0.06, hp: 1.5, atk: 0.6, def: 1.2, spd: 0.8, money: 3,   trait: 'magnet' },     // いる間はお金を吸われる
      { id: 'mirror',  at: 3000, w: 0.06, hp: 1.2, atk: 1,   def: 1.3, spd: 1,   money: 2.5, trait: 'mirror' },     // ときどき弾をはね返す
      { id: 'clock',   at: 800, w: 0.06, hp: 1,   atk: 1,   def: 1,   spd: 1,   money: 2,   trait: 'clock' },      // 近くの敵を一瞬速くする
      { id: 'parasite',at: 300, w: 0.06, hp: 0.8, atk: 1,   def: 1,   spd: 1.1, money: 1.8, trait: 'parasite' },   // 倒すと近くの敵に乗り移る
      { id: 'fireball',at: 65,  w: 0.08, hp: 0.9, atk: 1.2, def: 0.9, spd: 0.9, money: 1.6, trait: 'fireball' },   // 遠くから火の玉を投げる
      { id: 'stealth', at: 5000, w: 0.05, hp: 0.8, atk: 1.5, def: 1,   spd: 1.1, money: 3,   trait: 'stealth' },    // 近づくまで見えず、撃てない
    ],
  };

  // ================= 計算 =================
  /** 数字の表記。1K / 1M / 1B / 1T、1e15 以上は 1.23e15 */
  const fmt = (n) => {
    if (!Number.isFinite(n)) return '∞';
    n = Math.floor(Math.max(0, n));
    if (n < 1000) return String(n);
    if (n >= 1e15) {
      const e = Math.floor(Math.log10(n));
      return `${(n / 10 ** e).toFixed(2).replace(/\.?0+$/, '')}e${e}`;
    }
    const u = ['K', 'M', 'B', 'T'];
    let v = n; let i = -1;
    while (v >= 1000 && i < 3) { v /= 1000; i += 1; }
    const s = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
    return s.replace(/\.0+$|(\.\d*?)0+$/, '$1') + u[i];
  };

  /** ダメージ = 攻撃 × 100 ÷ (100 + 防御)。最低 1 */
  const damage = (atk, def) => Math.max(1, atk * 100 / (100 + def));

  /** 敵を倒すのに最低何発いるか。ステージ1は1発、先へ行くほど増える（10000で止まる） */
  const toughAt = (stage) => Math.floor(1 + T.stage.tough * (Math.min(10000, stage) - 1) / 10000);

  const gachaCost = (pulls) => Math.min(1e300, Math.floor(T.gacha.base * T.gacha.grow ** pulls));

  const STATS = ['hp', 'atk', 'def', 'spd'];

  /** 保存する中身（戦場は保存しない） */
  const fresh = () => ({
    v: 1, money: 0, pulls: 0,
    hp: T.start.hp, atk: T.start.atk, def: T.start.def, spd: 0,
    best: 0, stage: 1, kills: 0, playSec: 0, god: null,
    pals: [], mps: 0, last: 0, bk: 0,
    pity: 0, ten: 0, mis: 0, dex: [], day: null, palNames: ['', '', ''],
    wv: 0,                                       // 倒し終えたフェーズの数（閉じても、続きのフェーズから始める）
  });

  const sanitizeDay = (d) => (d && typeof d.d === 'string' && Array.isArray(d.g) && d.c && typeof d.c === 'object' && Array.isArray(d.ok)
    ? { d: d.d.slice(0, 10),
      g: d.g.filter((x) => x && Number.isFinite(x.n) && DAILY_POOL().some((p) => p.id === x.id)).slice(0, 3).map((x) => ({ id: x.id, n: Math.floor(x.n) })),   // 知っている課題だけ通す。id は画面に出るので、貼られたコードの文字をそのまま通すとHTMLを仕込まれる
      c: Object.fromEntries(Object.entries(d.c).filter(([k, v]) => k.length < 24 && Number.isFinite(v)).slice(0, 30)),
      ok: d.ok.filter((k) => typeof k === 'string').slice(0, 3) }
    : null);

  /** 壊れた保存を捨てて、足りないところを初期値で埋める */
  const sanitize = (o) => {
    const f = fresh();
    if (!o || typeof o !== 'object') return f;
    const num = (v, d, min = 0) => (Number.isFinite(v) && v >= min ? v : d);
    return {
      v: 1,
      money: num(o.money, f.money), pulls: Math.floor(num(o.pulls, f.pulls)),
      hp: num(o.hp, f.hp, 1), atk: num(o.atk, f.atk, 1), def: num(o.def, f.def), spd: Math.min(T.gacha.speedMax, num(o.spd, 0)),
      best: Math.floor(num(o.best, f.best)), stage: Math.floor(num(o.stage, f.stage, 1)),
      kills: Math.floor(num(o.kills, f.kills)), playSec: num(o.playSec, f.playSec),
      god: ['atk', 'def', 'hp'].includes(o.god) ? o.god : null,
      pals: Array.isArray(o.pals) ? o.pals.filter((k) => Number.isInteger(k) && k >= 0 && k < T.fruits.length).slice(0, 3) : [],
      mps: num(o.mps, 0), last: num(o.last, 0), bk: num(o.bk, 0),
      pity: Math.floor(num(o.pity, 0)), ten: Math.floor(num(o.ten, 0)), mis: Math.floor(num(o.mis, 0)),
      dex: Array.isArray(o.dex) ? o.dex.filter((k) => typeof k === 'string' && /^(f\d{1,2}|b\d|[sc]\d{1,2}k\d)$/.test(k)).slice(0, 400) : [],
      day: sanitizeDay(o.day),
      wv: Math.min(T.stage.waves - 1, Math.floor(num(o.wv, 0))),
      palNames: [0, 1, 2].map((i) => String(Array.isArray(o.palNames) ? o.palNames[i] ?? '' : '').slice(0, 8)),
    };
  };

  /** ガチャを1回。お金が足りなければ null。戦場があれば、HP が増えたぶん回復する */
  const pull = (s, rng, w) => {
    const cost = gachaCost(s.pulls);
    if (s.money < cost) return null;
    s.money -= cost;
    s.pulls += 1;
    let r = rng(); let ri = 0;
    for (; ri < T.gacha.rarity.length - 1; ri += 1) {
      r -= T.gacha.rarity[ri][1];
      if (r < 0) break;
    }
    if (s.pity >= T.gacha.pity - 1 && ri < 2) ri = 2;                 // 天井：SR が確定
    s.pity = ri >= 2 ? 0 : s.pity + 1;
    addCount(s, 'pulls');
    const open = STATS.filter((k) => k !== 'spd' || s.spd < T.gacha.speedMax);   // 速度が上限なら、ほかの3つから
    const stat = open[Math.min(open.length - 1, Math.floor(rng() * open.length))];
    const gain = stat === 'spd' ? Math.min(T.gacha.speed[ri], T.gacha.speedMax - s.spd)
      : Math.max(T.gacha.floor[stat][ri], Math.ceil(s[stat] * T.gacha.rarity[ri][2]));
    s[stat] = Math.min(1e300, s[stat] + gain);      // 数が大きすぎて壊れないように
    if (w && stat === 'hp') w.hp += gain;
    return { stat, rarity: T.gacha.rarity[ri][0], ri, gain, cost };
  };

  /** 10連など。n回ぶんのお金が足りなければ回さず null */
  const pullN = (s, rng, w, n) => {
    let need = 0;
    for (let i = 0; i < n; i += 1) need += gachaCost(s.pulls + i);
    if (s.money < need) return null;
    const out = [];
    for (let i = 0; i < n; i += 1) out.push(pull(s, rng, w));
    if (n >= 10) s.ten += 1;
    return out;
  };
  const costN = (s, n) => { let c = 0; for (let i = 0; i < n; i += 1) c += gachaCost(s.pulls + i); return c; };

  // ================= ステージの名前 =================
  // 1〜10000。EASY 1-1 → … → 終焉 のあと、裏・真・極…が付いてもう一周し、最後は「無:終焉 xx-xx」
  const TIERS = ['EASY', 'NORMAL', 'HARD', '悪夢', 'HELL', '壊滅', '終焉'];
  const PREFIXES = ['', '裏', '真', '極', '神', '虚', '無'];
  const PER_TIER = Math.ceil(10000 / (TIERS.length * PREFIXES.length));   // 1つの難易度に何ステージか
  const AREA = 10;                                                         // 「1-1」の右側は 1〜10
  const stageInfo = (n) => {
    n = Math.max(1, Math.floor(n));
    if (n > 10000) {
      const j = n - 10001;
      return { text: `超越∞ ${Math.floor(j / AREA) + 1}-${(j % AREA) + 1}`, tier: 6, cycle: PREFIXES.length };
    }
    const i = n - 1;
    const g = Math.floor(i / PER_TIER); const j = i - g * PER_TIER;
    const tier = g % TIERS.length; const cycle = Math.floor(g / TIERS.length);
    const name = PREFIXES[cycle] ? `${PREFIXES[cycle]}:${TIERS[tier]}` : TIERS[tier];
    return { text: `${name} ${Math.floor(j / AREA) + 1}-${(j % AREA) + 1}`, tier, cycle };
  };
  /** 一団の数。難易度が上がるほど、周回が進むほど増える */
  const waveSize = (stage) => {
    const { tier, cycle } = stageInfo(stage);
    return Math.min(T.stage.sizeMax, T.stage.sizes[tier] + Math.floor(cycle / 2));
  };

  const pick = (list, stage, rng) => {
    const ok = list.filter((x) => stage >= x.at);
    let r = rng() * ok.reduce((a, x) => a + x.w, 0);
    for (const x of ok) { r -= x.w; if (r < 0) return x; }
    return ok[0];
  };
  const unlockedFruit = (stage, rng) => {
    const ok = T.fruits.filter((f) => stage >= f.at);
    return T.fruits.indexOf(ok[Math.min(ok.length - 1, Math.floor(rng() * ok.length))]);
  };
  /** そのステージで出てくる敵の組み合わせ（元フルーツ・形・色）を1つ決める */
  const rollSpec = (stage, rng) => {
    const kind = unlockedFruit(stage, rng);
    const shape = T.shapes.indexOf(pick(T.shapes, stage, rng));
    const color = T.colors.indexOf(pick(T.colors, stage, rng));
    return { kind, kind2: shape === 1 ? unlockedFruit(stage, rng) : kind, shape, color };
  };

  /** 専用ボス：確率で出る。出られるのは、それぞれ 50・100・150・200・300 ステージから（王様→影→巨大天使→岩の巨人→雷神） */
  const BOSS_IDS = ['king', 'shadow', 'angel', 'golem', 'storm'];
  const BOSS_STAGES = [50, 100, 150, 200, 300];
  const bossKindAt = (stage, rng = Math.random) => {
    const W = T.stage.bossWeights;
    const ok = BOSS_IDS.filter((_, i) => stage >= BOSS_STAGES[i]);
    let r = rng() * (W.plain + ok.reduce((a, k) => a + W[k], 0));
    if ((r -= W.plain) < 0) return null;
    for (const k of ok) if ((r -= W[k]) < 0) return k;
    return ok[ok.length - 1] || null;
  };
  const palLevel = (best) => (best >= 2000 ? 3 : best >= 500 ? 2 : 1);
  /** 階級のごほうび（戦士の飾り） */
  const decoOf = (best) => (best >= 2500 ? 'cape' : best >= 250 ? 'crown' : best >= 100 ? 'helm' : best >= 10 ? 'band' : '');

  const WEATHERS = ['clear', 'rain', 'thunder', 'fog'];
  /** ステージごとの天気。雨は敵が10%遅くなる。雷と霧は見た目だけ */
  const weatherAt = (stage) => WEATHERS[(stage * 7 + (stage >> 3) * 3) % 4];
  const MISSIONS = { nodmg: 'ノーダメージでクリア', bossfast: 'ボスをすばやく倒す', still: '戦士が動かずにクリア' };
  /** 「ボスを○秒以内」の秒数。敵が固くなるぶん、先のステージでは延びる（固定の30秒だと終盤は絶対に無理） */
  const bossSecAt = (stage) => Math.max(T.mission.bossSec, Math.ceil(toughAt(stage) / 2));
  const missionText = (m, stage) => (m === 'bossfast' ? `ボスを${bossSecAt(stage)}秒以内に倒す` : MISSIONS[m]);
  const missionAt = (stage) => ['nodmg', 'bossfast', 'still'][stage % 3];
  /** 出会った敵の記録（図鑑） */
  const markDex = (s, e) => {
    const keys = [`f${e.kind}`, `f${e.kind2}`];
    for (const k of new Set([e.kind, e.kind2])) { if (e.shape) keys.push(`s${e.shape}k${k}`); if (e.color) keys.push(`c${e.color}k${k}`); }
    if (e.bossKind) keys.push(`b${BOSS_IDS.indexOf(e.bossKind)}`);
    for (const k of keys) if (!s.dex.includes(k)) s.dex.push(k);
  };

  /** ステージ stage の敵1体ぶんの数字。spec = {kind, kind2, shape, color} */
  const enemyAt = (stage, spec, boss, bkind) => {
    const f = T.fruits[spec.kind]; const f2 = T.fruits[spec.kind2 ?? spec.kind];
    const sh = T.shapes[spec.shape || 0]; const co = T.colors[spec.color || 0];
    const mix = (k) => (f[k] + f2[k]) / 2;
    const g = T.stage.grow ** (stage - 1);
    const mg = T.stage.moneyGrow ** (stage - 1);
    const b = boss ? T.boss : { hp: 1, atk: 1, def: 1, spd: 1 };
    const bk = boss && bkind ? T.bossKinds[bkind] : null;
    const x = (k) => (bk && bk[k]) || 1;
    return {
      trait: co.trait || null, dodge: co.dodge || (bk && bk.dodge) || 0, regen: (bk && bk.regen) || 0, bossKind: bk ? bkind : null, chill: 1,
      kind: spec.kind, kind2: spec.kind2 ?? spec.kind, shape: spec.shape || 0, color: spec.color || 0,
      giant: !!sh.giant, boss: !!boss, size: (boss ? T.boss.size : 1) * sh.size * (co.size || 1) * x('size'),
      fly: !!sh.fly || !!co.fly || !!(bk && bk.fly), kb: !!co.kb, flee: !!co.flee, fled: false,
      hp: T.base.hp * mix('hp') * g * sh.hp * co.hp * b.hp * x('hp'),
      atk: T.base.atk * mix('atk') * g * T.stage.power * sh.atk * co.atk * b.atk * x('atk'),
      def: T.base.def * T.stage.guard * mix('def') * T.stage.defGrow ** (stage - 1) * sh.def * co.def * b.def * x('def'),
      spd: T.base.spd * T.stage.speed * mix('spd') * sh.spd * co.spd * b.spd,
      money: (boss ? T.boss.money : T.base.money * mix('money') * sh.money * co.money) * mg * x('money'),
    };
  };

  /** 戦場。敵の並びは保存しない。開き直しても、やられても、いたフェーズの頭から（s.wv） */
  const newWorld = (s) => ({
    phase: 'play',            // play / clear / fail
    timer: 0, t: 0,
    wx: 180, hp: s.hp,
    spawned: 0, wave: s.wv || 0, waveT: 0.6, boss: false, intro: 0, pend: null,
    gun: 0, enemies: [], nextId: 1, ev: [],
    weather: weatherAt(s.stage), mission: missionAt(s.stage), dmg: false, moved: false, bossAt: 0,
    pz: 0, pd: 0, hold: 0,
  });

  /** 時間を dt 秒進める。起きたことは w.ev に積む（絵や音はそれを見て出す） */
  const step = (s, w, dt, rng, ctl) => {
    s.playSec += dt;
    w.t += dt;
    s._t = (s._t || 0) + dt;                       // 1分ごとに「1秒あたりの収入」を更新（閉じている間の報酬に使う）
    if (s._t >= 60) { const inst = (s._e || 0) / s._t; s.mps = s.mps ? s.mps * 0.7 + inst * 0.3 : inst; s._e = 0; s._t = 0; }
    if (w.phase !== 'play') {
      w.timer -= dt;
      if (w.timer <= 0) {
        Object.assign(w, newWorld(s), { ev: w.ev, nextId: w.nextId });
      }
      return;
    }
    const hp0 = w.hp;
    // 戦士の移動（キー: -1〜1、ドラッグ: 行き先 tx）
    const wx0 = w.wx;
    if (ctl) {
      if (ctl.dir) w.wx += ctl.dir * T.walk * dt;
      else if (Number.isFinite(ctl.tx)) {
        const d = ctl.tx - w.wx;
        w.wx += Math.sign(d) * Math.min(Math.abs(d), T.walk * dt);
      }
      w.wx = Math.min(700, Math.max(40, w.wx));
    }
    if (w.wx !== wx0) w.moved = true;
    if (w.pz > 0) { w.hp -= w.pd * dt; w.pz -= dt; if (w.pz <= 0) w.pd = 0; }   // 毒
    // 敵を出す。フェーズが変わるとまず名前を見せて、intro 秒たってから一団が出てくる
    const waves = T.stage.waves;
    w.waveT -= dt;
    if (w.wave > 0 && w.wave < waves && w.intro <= 0 && w.enemies.length === 0 && w.waveT > T.stage.skip) w.waveT = T.stage.skip;   // 敵を倒しきったら、次のフェーズを早めに呼ぶ
    if (w.intro > 0) {
      w.intro -= dt;
      if (w.intro <= 0) {
        if (w.pend === 'boss') {
          const e = { id: w.nextId++, cool: 0, ph: 0, ...enemyAt(s.stage, { kind: unlockedFruit(s.stage, rng), shape: 0, color: 0 }, true, bossKindAt(s.stage, rng)) };
          e.x = T.world.w + 80 + (e.size - 1) * 22; e.max = e.hp; markDex(s, e);
          e.final = w.wave >= waves; w.enemies.push(e); w.bossAt = w.t;
          const n = Math.max(2, Math.ceil(waveSize(s.stage) / 2));                    // ボスと一緒に、ふつうの敵も出る
          for (let i = 0; i < n; i += 1) {
            const f = { id: w.nextId++, cool: 0, ph: rng() * 6, ...enemyAt(s.stage, rollSpec(s.stage, rng), false) };
            f.x = T.world.w + 40 + i * 70 + (f.size - 1) * 22; f.max = f.hp; markDex(s, f); w.enemies.push(f);
          }
        } else {
          const cnt = waveSize(s.stage);
          for (let i = 0; i < cnt; i += 1) {
            const e = { id: w.nextId++, cool: 0, ph: rng() * 6, ...enemyAt(s.stage, rollSpec(s.stage, rng), false) };
            e.x = T.world.w + 40 + i * 70 + (e.size - 1) * 22; e.max = e.hp; markDex(s, e);
            w.enemies.push(e);
          }
          w.spawned += cnt;
        }
        w.pend = null;
      }
    } else if (w.wave < waves && w.waveT <= 0 && w.enemies.length < waveSize(s.stage)) {   // 一団ぶん以上残っていたら待つ（たまり続けて進めなくなるのを防ぐ）
      s.wv = w.wave;
      w.wave += 1; w.waveT = T.stage.waveGap; w.intro = T.stage.intro;
      w.boss = w.wave % T.stage.bossEvery === 0 || w.wave >= waves;
      w.pend = w.boss ? 'boss' : 'wave';
      w.ev.push({ k: 'wave', n: w.wave, boss: w.boss });
    }
    // 敵の動きと攻撃
    const slow = w.weather === 'rain' ? 0.9 : 1;
    const tough = toughAt(s.stage);                                           // 倒すのに弾数がいるぶん、回復もゆっくりにする（回復が勝って倒せなくなるのを防ぐ）
    for (const e of w.enemies) {
      const stop = w.wx + T.contact + (e.size - 1) * 22 + (e.id % 3) * 26 + (e.trait === 'fireball' ? 300 : 0);   // 重ならないように少しずらす
      e.hid = e.trait === 'stealth' && e.x > w.wx + 340;                      // ステルス：近づくまで見えず、撃てない
      if (e.haste > 0) e.haste -= dt;
      if (e.regen) e.hp = Math.min(e.max, e.hp + e.max * e.regen * dt / tough);
      if (e.trait === 'healer') {                                             // 回復役：3秒ごとに、まわりの敵を最大HPの8%治す
        e.ht = (e.ht ?? 3) - dt;
        if (e.ht <= 0) {
          e.ht = 3;
          for (const o of w.enemies) if (o !== e && o.hp < o.max && Math.abs(o.x - e.x) < 450) o.hp = Math.min(o.max, o.hp + o.max * 0.08 / tough);
          w.ev.push({ k: 'heal', x: e.x });
        }
      }
      if (e.trait === 'clock') {                                              // 時計：5秒ごとに、近くの敵を2秒だけ速くする
        e.ct = (e.ct ?? 3) - dt;
        if (e.ct <= 0) { e.ct = 5; for (const o of w.enemies) if (o !== e && Math.abs(o.x - e.x) < 420) o.haste = 2; w.ev.push({ k: 'haste', x: e.x }); }
      }
      if (e.trait === 'thunder') {                                            // 雷：ときどき瞬間移動
        e.bt = (e.bt ?? 2 + (e.id % 3)) - dt;
        if (e.bt <= 0 && e.x > stop + 220) { e.x -= 160; e.bt = 4; w.ev.push({ k: 'blink', x: e.x }); }
      }
      if (e.flee && !e.fled && e.x < w.wx + 320) e.fled = true;       // 金色は近づくと逃げる
      if (e.fled) { e.x += e.spd * 1.5 * dt; e.ph += dt * e.spd / 12; continue; }
      const v = e.spd * (e.chill ?? 1) * (e.haste > 0 ? 1.6 : 1) * slow;
      if (e.x > stop) {
        e.x = Math.max(stop, e.x - v * dt);
        e.ph += dt * v / 12;
      } else if (e.trait === 'bomb') {                                        // 爆弾：触れると爆発（お金なし）
        const d = damage(e.atk * 3, s.def);
        w.hp -= d; e.boom = true;
        w.ev.push({ k: 'boom', x: w.wx, d });
      } else {
        e.cool -= dt;
        if (e.cool <= 0) {
          const d = damage(e.atk, s.def);
          w.hp -= d;
          e.cool = e.trait === 'fireball' ? T.hitEvery * 2 : T.hitEvery;
          w.ev.push(e.trait === 'fireball' ? { k: 'fire', d, x: w.wx, from: e.x } : { k: 'hurt', d, x: w.wx });
          if (e.trait === 'poison') { w.pz = 4; w.pd = Math.max(w.pd, damage(e.atk * 0.3, s.def)); }
          if (e.trait === 'vamp') { e.hp = Math.min(e.max, e.hp + e.max * 0.1 / tough); w.ev.push({ k: 'drain', x: e.x }); }
        }
      }
    }
    // 1発ぶん。幽霊と影は通り抜ける。鏡ははね返す。盾はダメージ半分。氷は当たるほど遅くなる
    const hit = (t0, atk, pal, from) => {
      let d = Math.min(damage(atk, t0.def), t0.max / tough);       // 先のステージほど、1発で削れる量に上限がつく
      if (t0.dodge && rng() < t0.dodge) { d = 0; w.ev.push({ k: 'miss', x: t0.x }); }
      else if (t0.trait === 'mirror' && rng() < 0.2) {
        const back = damage(t0.atk * 0.5, s.def);
        w.hp -= back; w.ev.push({ k: 'reflect', x: t0.x, d: back });
        return;
      } else if (t0.trait === 'shield') d = Math.max(1, d * 0.5);
      t0.hp -= d;
      if (d && t0.kb && !t0.boss) t0.x += 16;                                  // 青はのけぞる
      if (d && t0.trait === 'ice') t0.chill = Math.max(0.35, (t0.chill ?? 1) * 0.93);
      w.ev.push({ k: 'shot', x: t0.x, id: t0.id, d, pal, from });
    };
    // 銃。いちばん近い敵を自動で撃つ（固定の連射）
    w.gun -= dt;
    let tgt = null;
    for (const e of w.enemies) {
      if (e.hid || e.x - (e.size - 1) * 22 - w.wx > T.range) continue;      // 大きい敵は、手前のへりで届くか決める
      if (!tgt || Math.abs(e.x - w.wx) < Math.abs(tgt.x - w.wx)) tgt = e;
    }
    if (w.gun <= 0 && tgt) {
      hit(tgt, s.atk, false);
      w.gun = 1 / (T.fireRate * (1 + (s.spd || 0) / 100));
    }
    // お供：戦士の攻撃の一部（Lv1 50% / Lv2 65% / Lv3 80%）で、それぞれ自動で撃つ
    if (s.pals.length) {
      if (!w.pg) w.pg = [];
      const power = T.palPowers[palLevel(s.best) - 1];
      s.pals.forEach((_, i) => {
        w.pg[i] = (w.pg[i] ?? 0) - dt;
        if (w.pg[i] > 0) return;
        const px = w.wx - 55 * (i + 1);
        let t2 = null;
        for (const e of w.enemies) {
          if (e.hid || e.x - (e.size - 1) * 22 - px > T.range) continue;
          if (!t2 || Math.abs(e.x - px) < Math.abs(t2.x - px)) t2 = e;
        }
        if (!t2) return;
        hit(t2, s.atk * power, true, px);
        w.pg[i] = 1 / (T.fireRate * (1 + (s.spd || 0) / 100));
      });
    }
    // 逃げ切った金色は消える（お金なし）
    w.enemies = w.enemies.filter((e) => !(e.fled && e.x > T.world.w + 70));
    if (w.hp < hp0) w.dmg = true;                                             // ミッション「ノーダメージ」用
    // 倒した敵
    let bossDown = false; let bossKind = 0; let gain = 0;
    const born = [];
    w.enemies = w.enemies.filter((e) => {
      if (e.boom) return false;                                               // 爆発した爆弾
      if (e.hp > 0) return true;
      if (e.trait === 'split') {                                              // 分裂：小さな2体になる
        for (const off of [-18, 18]) {
          born.push({ ...e, id: w.nextId++, x: e.x + off, size: 0.6, hp: e.max * 0.35, max: e.max * 0.35, atk: e.atk * 0.6, money: e.money * 0.3,
            trait: null, mini: true, shape: 0, color: 0, fly: false, kb: false, flee: false, dodge: 0, chill: 1, cool: 0, giant: false });
        }
        w.ev.push({ k: 'split', x: e.x });
      }
      if (e.trait === 'parasite') {                                           // 寄生：いちばん近い敵に乗り移る
        let host = null;
        for (const o of w.enemies) if (o !== e && o.hp > 0 && !o.boom && (!host || Math.abs(o.x - e.x) < Math.abs(host.x - e.x))) host = o;
        if (host) { host.atk *= 1.3; host.max *= 1.3; host.hp = Math.min(host.max, host.hp + e.max * 0.5); host.inf = (host.inf || 0) + 1; w.ev.push({ k: 'infect', x: host.x }); }
      }
      gain += e.money;
      s.kills += 1;
      addCount(s, 'kills');
      if (e.trait) addCount(s, `t:${e.trait}`);
      w.ev.push({ k: 'kill', x: e.x, boss: e.boss, money: e.money, kind: e.kind, color: e.color });
      if (e.boss && e.final !== false) { bossDown = true; bossKind = e.kind; }
      return false;
    });
    w.enemies.push(...born);
    if (gain) {
      if (w.enemies.some((e) => e.trait === 'magnet')) w.hold += gain;        // 磁石がいる間は、お金を吸い取られる
      else { gain += w.hold; w.hold = 0; s.money += gain; s._e = (s._e || 0) + gain; }
    }
    if (bossDown) {
      const bonus = T.stage.clearBonus * T.stage.moneyGrow ** (s.stage - 1);
      const ok = w.mission === 'nodmg' ? !w.dmg : w.mission === 'bossfast' ? w.t - w.bossAt <= bossSecAt(s.stage) : !w.moved;
      const extra = ok ? bonus * T.mission.bonus : 0;
      s.money += bonus + extra;
      if (ok) { s.mis += 1; addCount(s, 'mission'); }
      addCount(s, 'clears');
      if (s.stage > s.best && T.palStages.includes(s.stage) && s.pals.length < 3) {
        s.pals.push(bossKind);
        w.ev.push({ k: 'pal', kind: bossKind });
      }
      s.best = Math.max(s.best, s.stage);
      if (s.best >= 10000 && !s.god) s.god = godOf(s);
      w.phase = 'clear'; w.timer = T.stage.pause;
      w.ev.push({ k: 'clear', stage: s.stage, bonus, mission: w.mission, ok, extra });
      s.stage += 1; s.wv = 0;                                               // ここで進めておく（クリア直後に閉じても、やり直しにならない）
    } else if (w.hp <= 0) {
      w.phase = 'fail'; w.timer = T.stage.pause;
      w.enemies = [];
      w.ev.push({ k: 'fail' });
    }
  };

  /** ひとつ前のフェーズに戻る。戻れなければ false（フェーズ1・クリアややられた直後） */
  const prevWave = (s, w) => {
    if (w.phase !== 'play' || w.wave < 2) return false;
    s.wv = w.wave - 2;
    Object.assign(w, { wave: s.wv, waveT: 0, intro: 0, pend: null, boss: false, enemies: [], pz: 0, pd: 0 });
    return true;
  };

  // ================= 階級（クリアした最高ステージで決まる） =================
  // [名前, 始まるステージ, 段の数, ★の色]
  const RANKS = [['Beginner', 0, 3, '#9aa0a6'], ['Regular', 10, 3, '#43a047'], ['Bronze', 40, 4, '#b87333'],
    ['Silver', 100, 5, '#b8c0c8'], ['Gold', 250, 5, '#e8b21a'], ['Platinum', 500, 6, '#26a69a'],
    ['Diamond', 900, 7, '#4fc3f7'], ['Master', 1500, 8, '#8e44ad'], ['Legend', 2500, 10, '#e53935'],
    ['Anastasia', 5000, 10, '#ec6fa8'], ['Append', 7500, 10, '#111111']];
  const GOLD_FRAME = ['Legend', 'Anastasia', 'Append'];
  const GODS = { atk: ['Fafnir', '#d32f2f'], def: ['Gaia', '#2e9e4f'], hp: ['Jormungandr', '#14a3a3'] };
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  /** 10000 に着いた瞬間に決まる名前。初期値からの伸びが最大のもの（同点は 攻撃→防御→HP） */
  const godOf = (s) => {
    const r = { atk: s.atk / 10, def: s.def / 10, hp: s.hp / 100 };
    return ['atk', 'def', 'hp'].reduce((a, k) => (r[k] > r[a] ? k : a), 'atk');
  };
  const rankOf = (best, god) => {
    if (best >= 10000) {
      const [name, color] = GODS[god] || GODS.atk;
      const tier = best >= 13250 ? `X+${Math.floor((best - 12250) / 1000)}` : ROMAN[Math.min(9, Math.floor((best - 10000) / 250))];
      return { name, tier, color, frame: 'rainbow', text: `${name} ${tier}` };
    }
    let i = RANKS.length - 1;
    while (RANKS[i][1] > best) i -= 1;
    const [name, start, cnt, color] = RANKS[i];
    const next = i + 1 < RANKS.length ? RANKS[i + 1][1] : 10000;
    const tier = ROMAN[Math.min(cnt - 1, Math.floor((best - start) / ((next - start) / cnt)))];
    return { name, tier, color, frame: GOLD_FRAME.includes(name) ? 'gold' : '', text: `${name} ${tier}` };
  };

  // ================= 閉じている間の報酬・共有コード・バックアップ =================
  /** 前に閉じてから now までの報酬。1分未満・収入の記録なしは null */
  const offlineGain = (s, now) => {
    if (!s.last || !s.mps) return null;
    const away = (now - s.last) / 1000;
    if (!(away >= 60)) return null;
    const sec = Math.min(away, T.away.maxHours * 3600);
    return { sec, money: Math.floor(sec * s.mps * T.away.rate) };
  };

  // コードは「印 + 中身(base64) + - + 確かめ用の数」。1文字でも違えば読めない
  const sum32 = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); };
  const toCode = (mark, obj) => { const b = btoa(JSON.stringify(obj)).replace(/\+/g, '.').replace(/\//g, '_').replace(/=+$/, ''); return `${mark}-${b}-${sum32(b)}`; };
  const fromCode = (mark, code) => {
    try {
      const m = String(code).trim().match(new RegExp(`^${mark}-([A-Za-z0-9._]+)-([0-9a-f]{8})$`));
      if (!m || sum32(m[1]) !== m[2]) return null;
      let b = m[1].replace(/\./g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
      return JSON.parse(atob(b));
    } catch (e) { return null; }
  };
  /** 共有コード（記録だけ。名前や学籍は入れない） */
  const shareCode = (s) => toCode('FRUITY', { b: s.best, k: s.kills, hp: s.hp, atk: s.atk, def: s.def, sp: s.spd, t: Math.floor(s.playSec), g: s.god });
  const readShare = (code) => {
    const o = fromCode('FRUITY', code);
    if (!o || ![o.b, o.k, o.hp, o.atk, o.def, o.sp, o.t].every((v) => Number.isFinite(v) && v >= 0)) return null;
    return { best: o.b, kills: o.k, hp: o.hp, atk: o.atk, def: o.def, spd: o.sp, playSec: o.t, rank: rankOf(o.b, o.g) };
  };
  const backupCode = (s) => toCode('FRUITYBK', sanitize(s));
  const readBackup = (code) => { const o = fromCode('FRUITYBK', code); return o && typeof o === 'object' ? sanitize(o) : null; };

  // ================= 毎日の課題・実績 =================
  const TRAIT_NAME = { devil: '悪魔', ice: '氷', thunder: '雷', ghost: '幽霊', bomb: '爆弾', split: '分裂', mimic: 'ミミック', healer: '回復役', shield: '盾持ち', vamp: '吸血', poison: '毒', magnet: '磁石', mirror: '鏡', clock: '時計', parasite: '寄生', fireball: '火の玉', stealth: 'ステルス' };
  const DAILY_POOL = () => [
    { id: 'kills', text: (n) => `敵を${n}体倒す`, n: [100, 200, 400], at: 1 },
    { id: 'pulls', text: (n) => `ガチャを${n}回まわす`, n: [5, 10, 20], at: 1 },
    { id: 'clears', text: (n) => `ステージを${n}回クリアする`, n: [3, 5, 8], at: 1 },
    { id: 'mission', text: (n) => `ミッションを${n}回達成する`, n: [1, 2, 3], at: 1 },
    ...T.colors.filter((c) => c.trait).map((c) => ({ id: `t:${c.trait}`, text: (n) => `${TRAIT_NAME[c.trait]}を${n}体倒す`, n: [5, 10, 15], at: c.at })),
  ];
  const dayKey = (now) => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  /** 日付が変わっていたら、今日の課題を3つ決める（その日のうちは同じ。出会える敵だけから選ぶ） */
  const dailyEnsure = (s, now) => {
    const key = dayKey(now);
    if (s.day && s.day.d === key) return s.day;
    let h = parseInt(sum32(key), 16);
    const rnd = () => { h = (Math.imul(h, 1103515245) + 12345) >>> 0; return h / 4294967296; };
    const pool = DAILY_POOL().filter((p) => p.at <= Math.max(1, s.stage));
    const g = [];
    while (g.length < 3 && pool.length) { const p = pool.splice(Math.floor(rnd() * pool.length), 1)[0]; g.push({ id: p.id, n: p.n[Math.floor(rnd() * 3)] }); }
    s.day = { d: key, g, c: {}, ok: [] };
    return s.day;
  };
  const addCount = (s, key, n = 1) => { if (s.day) s.day.c[key] = (s.day.c[key] || 0) + n; };
  const dailyText = (g) => { const p = DAILY_POOL().find((x) => x.id === g.id); return p ? p.text(g.n) : ''; };
  const dailyReward = (s) => Math.floor(T.stage.clearBonus * T.stage.moneyGrow ** (Math.max(1, s.stage) - 1) * 3);
  /** 達成した課題があれば、お金を渡して [{text, reward}] を返す */
  const dailyCheck = (s) => {
    const out = [];
    if (!s.day) return out;
    for (const g of s.day.g) {
      if (s.day.ok.includes(g.id) || (s.day.c[g.id] || 0) < g.n) continue;
      s.day.ok.push(g.id);
      const reward = dailyReward(s);
      s.money += reward;
      out.push({ text: dailyText(g), reward });
    }
    return out;
  };
  const DEX_TOTAL = T.fruits.length * (1 + (T.shapes.length - 1) + (T.colors.length - 1)) + BOSS_IDS.length;   // フルーツ×（形・色）＋ボス
  /** 実績。持っている数字から毎回調べるので、保存はいらない。[id, 名前, 説明, 判定] */
  const ACH = [
    ['first', 'はじめの一歩', '敵を1体倒す', (s) => s.kills >= 1],
    ['k100', '百体たいじ', '敵を100体倒す', (s) => s.kills >= 100],
    ['k1000', '千体たいじ', '敵を1000体倒す', (s) => s.kills >= 1000],
    ['k10000', '万体たいじ', '敵を10000体倒す', (s) => s.kills >= 10000],
    ['st10', 'ひよっこ卒業', 'ステージ10をクリア', (s) => s.best >= 10],
    ['st100', '修行中', 'ステージ100をクリア', (s) => s.best >= 100],
    ['st500', 'ベテラン', 'ステージ500をクリア', (s) => s.best >= 500],
    ['st1000', '千の戦い', 'ステージ1000をクリア', (s) => s.best >= 1000],
    ['st5000', '伝説へ', 'ステージ5000をクリア', (s) => s.best >= 5000],
    ['st10000', '終焉をこえて', 'ステージ10000をクリア', (s) => s.best >= 10000],
    ['pal1', 'ひとりじゃない', 'お供が仲間になる', (s) => s.pals.length >= 1],
    ['pal3', 'にぎやかな旅', 'お供が3体になる', (s) => s.pals.length >= 3],
    ['ten', '大人買い', '10連をまわす', (s) => s.ten >= 1],
    ['p100', 'ガチャ好き', 'ガチャを100回まわす', (s) => s.pulls >= 100],
    ['p1000', 'ガチャ沼', 'ガチャを1000回まわす', (s) => s.pulls >= 1000],
    ['spd', 'はやうち名人', '攻撃速度を+100%にする', (s) => s.spd >= 100],
    ['mis1', 'ミッション達成', 'ミッションを1回達成する', (s) => s.mis >= 1],
    ['mis10', 'ミッションマスター', 'ミッションを10回達成する', (s) => s.mis >= 10],
    ['dex10', '図鑑あつめ', '図鑑を10種そろえる', (s) => s.dex.length >= 10],
    ['dexAll', '図鑑コンプリート', '図鑑を全部そろえる', (s) => s.dex.length >= DEX_TOTAL],
    ['t1', 'はじめの1時間', '1時間あそぶ', (s) => s.playSec >= 3600],
    ['t100', '100時間の旅', '100時間あそぶ', (s) => s.playSec >= 360000],
  ];

  // ================= 検索の合図 =================
  const kata = (str) => str.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const WORDS = ['ゲーム', 'geemu', 'gemu', 'game'];
  /** 検索欄の文字が、ゲームを指しているか（ひらがな・カタカナ・ローマ字・英語） */
  const isGameWord = (q) => {
    const n = kata(String(q).normalize('NFKC').toLowerCase().replace(/\s+/g, ''));
    return n.length >= 2 && WORDS.some((w) => w.startsWith(n) || n.startsWith(w));
  };

  const core = { bossSecAt, missionText, BOSS_IDS, BOSS_STAGES, WEATHERS, weatherAt, MISSIONS, missionAt, markDex, TRAIT_NAME, dayKey, dailyEnsure, dailyCheck, dailyText, dailyReward, addCount, ACH, DEX_TOTAL, bossKindAt, palLevel, decoOf, offlineGain, shareCode, readShare, backupCode, readBackup, rankOf, godOf, rollSpec, T, fmt, damage, gachaCost, fresh, sanitize, pull, pullN, costN, stageInfo, waveSize, enemyAt, newWorld, toughAt, prevWave, step, isGameWord, STATS };
  if (typeof module === 'object' && module.exports) module.exports = core;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // ================= 画面 =================
  const KEY = 'sutalog-game-v1';
  const { w: W, h: H, ground: G } = T.world;

  const N_FRUIT = ['りんご', 'みかん', 'いちご', 'バナナ', 'ぶどう', 'さくらんぼ', 'レモン', 'もも', 'すいか', 'キウイ'];
  const N_SHAPE = ['ふつう', 'キメラ', '羽つき', '巨大（2倍）', '棒人間の体', '巨大（3倍）', '巨大（4倍）'];
  const N_COLOR = [['ふつう', ''], ['真っ黒', 'HPが高くて遅い'], ['青', '速い。のけぞる'], ['金', 'めちゃくちゃ固い。近づくと逃げる'], ['虹', 'とても強い'], ['天使', '空を飛ぶ'],
    ['悪魔', '攻撃が強い'], ['氷', '当たるほど遅くなる'], ['雷', 'ときどき瞬間移動'], ['幽霊', '弾が通り抜ける'], ['爆弾', '触れると爆発'], ['分裂', '倒すと2体になる'],
    ['ミミック', 'お金がとても多い'], ['回復役', 'まわりを治す'], ['盾持ち', '弾が半分になる'], ['吸血', '攻撃で回復する'], ['毒', 'じわじわ減る'],
    ['磁石', 'お金を吸われる'], ['鏡', '弾をはね返す'], ['時計', '近くの敵が速くなる'], ['寄生', '近くの敵に乗り移る'], ['火の玉', '遠くから投げる'], ['ステルス', '近づくまで見えない']];
  const N_BOSS = ['王様', '影', '巨大天使', '岩の巨人', '雷神'];
  const WEATHER_TXT = { clear: '', rain: '雨：敵が少し遅い', thunder: '雷', fog: '霧：遠くが見えにくい' };

  const load = () => {
    try { return sanitize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return fresh(); }
  };
  const save = (s) => { s.last = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* 保存できなくても遊べる */ } };

  const CSS = `
.fg-overlay { position: fixed; inset: 0; z-index: 2147483600; display: grid; place-items: center;
  background: rgb(0 0 0 / .55); font: 14px/1.5 var(--sv-font, system-ui, sans-serif); color: var(--sv-text, #222); }
.fg-box { width: min(1060px, 96vw); max-height: 96vh; display: flex; flex-direction: column; gap: 8px; padding: 12px;
  border: 1px solid var(--sv-line, #ddd); border-radius: 18px; background: var(--sv-surface, #fff); box-shadow: 0 20px 60px rgb(0 0 0 / .35); }
.fg-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.fg-title { font-weight: 800; font-size: 16px; }
.fg-stage { padding: 2px 12px; border-radius: 999px; background: var(--sv-accent-soft, #fde); color: var(--sv-accent-deep, #a14); font-weight: 700; }
.fg-rank { display: inline-flex; gap: 5px; align-items: center; padding: 1px 11px; border: 2px solid transparent; border-radius: 999px; background: var(--sv-surface); font-weight: 800; }
.fg-star { font-style: normal; -webkit-text-stroke: .6px rgb(0 0 0 / .35); }
.fg-rank.fr-gold { border-color: #d4a017; }
.fg-rank.fr-rainbow { background: linear-gradient(var(--sv-surface), var(--sv-surface)) padding-box, linear-gradient(90deg, #f44, #fa0, #4c4, #29f, #a5f, #f44) border-box; background-size: 100% 100%, 200% 100%; animation: fg-rb 3s linear infinite; }
@keyframes fg-rb { to { background-position: 0 0, -200% 0; } }
html.sv-calm .fg-rank.fr-rainbow { animation: none; }
.fg-data { position: absolute; inset: 0; z-index: 2; padding: 16px 20px; overflow: auto; border-radius: 12px; background: var(--sv-surface, #fff); display: flex; flex-direction: column; gap: 6px; }
.fg-data[hidden] { display: none; }
.fg-data h3 { margin: 0; font-size: 16px; }
.fg-data label { margin-top: 8px; font-weight: 700; font-size: 13px; }
.fg-row { display: flex; gap: 8px; }
.fg-data input, .fg-data textarea { flex: 1; min-width: 0; padding: 6px 10px; border: 1px solid var(--sv-line, #ddd); border-radius: 10px; background: var(--sv-surface-2, #f6f6f6); color: inherit; font: 12px/1.4 ui-monospace, monospace; }
.fg-data .fg-btn { align-self: flex-start; }
.fg-no { font-weight: 600; opacity: .6; }
.fg-money { font-weight: 800; font-variant-numeric: tabular-nums; }
.fg-sp { flex: 1; }
.fg-btn { min-height: 36px; padding: 4px 14px; border: 1px solid var(--sv-line, #ddd); border-radius: 12px;
  background: var(--sv-surface-2, #f6f6f6); color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
.fg-btn:hover { background: var(--sv-accent-soft, #fde); }
.fg-btn:disabled { opacity: .45; cursor: not-allowed; }
.fg-btn:focus-visible { outline: 2px solid var(--sv-focus, #36f); outline-offset: 2px; }
.fg-gacha { background: var(--sv-accent, #c2306f); color: #fff; border-color: transparent; }
.fg-gacha:hover { background: var(--sv-accent-hover, #a8255d); }
.fg-gacha:disabled:hover { background: var(--sv-accent, #c2306f); }
.fg-view { position: relative; }
.fg-canvas { display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; background: var(--sv-surface-2, #f6f6f6); touch-action: none; cursor: ew-resize; }
.fg-stats { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; font-variant-numeric: tabular-nums; }
.fg-stats b { font-weight: 800; }
.fg-note { color: var(--sv-muted, #777); font-size: 12px; }
.fg-out { position: absolute; left: 50%; top: 42%; transform: translate(-50%, -50%); text-align: center; pointer-events: none; }
.fg-cap { display: none; width: 64px; height: 64px; margin: 0 auto 6px; border-radius: 50%;
  background: linear-gradient(180deg, var(--sv-accent, #c2306f) 50%, #fff 50%); border: 3px solid var(--sv-text, #222); }
.fg-out.fg-run .fg-cap { display: block; animation: fg-shake .55s ease-in-out; }
.fg-res { display: none; padding: 10px 22px; border-radius: 14px; background: var(--sv-surface, #fff); border: 2px solid var(--sv-text, #222);
  font-size: 22px; font-weight: 800; box-shadow: 0 8px 26px rgb(0 0 0 / .25); }
.fg-out.fg-show .fg-res { display: block; animation: fg-pop .3s cubic-bezier(.3, 1.6, .5, 1); }
.fg-out.fg-sr .fg-res { border-color: #e8b21a; box-shadow: 0 0 0 4px rgb(232 178 26 / .35), 0 8px 30px rgb(232 178 26 / .6); font-size: 28px; }
.fg-res small { display: block; font-size: 13px; font-weight: 700; color: var(--sv-muted, #777); }
@keyframes fg-shake { 0%, 100% { transform: rotate(0); } 20% { transform: rotate(-18deg); } 40% { transform: rotate(16deg); } 60% { transform: rotate(-12deg); } 80% { transform: rotate(8deg); } }
@keyframes fg-pop { from { transform: scale(.6); opacity: 0; } }
html.sv-calm .fg-out.fg-run .fg-cap, html.sv-calm .fg-out.fg-show .fg-res { animation: none; }
.fg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; }
.fg-cell { padding: 4px; border: 1px solid var(--sv-line, #ddd); border-radius: 12px; background: var(--sv-surface-2, #f6f6f6); text-align: center; font-size: 12px; }
.fg-cell canvas { width: 96px; height: 96px; }
.fg-data h4 { margin: 14px 0 6px; font-size: 14px; }
.fg-cell b { display: block; }
.fg-cell small { display: block; color: var(--sv-muted, #777); line-height: 1.3; }
.fg-ach { display: flex; gap: 10px; align-items: baseline; padding: 5px 0; border-bottom: 1px solid var(--sv-line, #ddd); opacity: .55; }
.fg-ach.on { opacity: 1; }
.fg-toasts { position: absolute; right: 16px; bottom: 16px; z-index: 5; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; pointer-events: none; }
.fg-toast { pointer-events: auto; display: flex; gap: 10px; align-items: flex-start; max-width: 320px; padding: 10px 10px 10px 14px; border-radius: 12px;
  background: var(--sv-surface, #fff); color: var(--sv-text, #222); border: 2px solid var(--sv-accent, #c2306f); box-shadow: 0 6px 20px rgb(0 0 0 / .25); }
.fg-toast b { display: block; color: var(--sv-accent, #c2306f); font-size: 12px; }
.fg-toast span { font-size: 14px; font-weight: 700; }
.fg-toast button { all: unset; cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 6px; color: var(--sv-muted, #777); }
.fg-toast button:hover, .fg-toast button:focus-visible { background: var(--sv-accent-soft, #fde8f1); outline: 2px solid var(--sv-accent, #c2306f); }
.fg-ach.on b { color: var(--sv-accent, #c2306f); }
.fg-ach span { color: var(--sv-muted, #777); font-size: 12px; }
`;

  // ---- フルーツの絵（線の絵に色を塗る）。原点は中心、r は大きさ ----
  const FRUIT_FILL = { apple: '#e5483f', orange: '#f59a23', strawberry: '#e83a5a', banana: '#f4d03f', grape: '#8e5bc6',
    cherry: '#c2185b', lemon: '#f7e53b', peach: '#ffab91', watermelon: '#43a047', kiwi: '#8d6e3f' };
  const outline = (c, ink) => { c.lineWidth = 1.8; c.strokeStyle = ink; c.lineJoin = 'round'; c.lineCap = 'round'; };
  const paint = (c, fill, ink) => { c.fillStyle = fill; c.fill(); outline(c, ink); c.stroke(); };
  const leaf = (c, x, y, ink) => {
    c.beginPath(); c.ellipse(x, y, 9, 4.5, -0.6, 0, Math.PI * 2); paint(c, '#4caf50', ink);
  };
  const BODY = {
    apple(c, r, ink) {
      c.beginPath();
      c.moveTo(0, -0.55 * r);
      c.bezierCurveTo(0.5 * r, -1.0 * r, 1.1 * r, -0.4 * r, 0.95 * r, 0.25 * r);
      c.bezierCurveTo(0.8 * r, 0.95 * r, 0.3 * r, 1.0 * r, 0, 0.85 * r);
      c.bezierCurveTo(-0.3 * r, 1.0 * r, -0.8 * r, 0.95 * r, -0.95 * r, 0.25 * r);
      c.bezierCurveTo(-1.1 * r, -0.4 * r, -0.5 * r, -1.0 * r, 0, -0.55 * r);
      c.closePath(); paint(c, FRUIT_FILL.apple, ink);
      c.beginPath(); c.moveTo(0, -0.55 * r); c.lineTo(0.12 * r, -1.0 * r); outline(c, ink); c.stroke();
      leaf(c, 0.4 * r, -0.95 * r, ink);
    },
    orange(c, r, ink) {
      c.beginPath(); c.arc(0, 0.05 * r, 0.95 * r, 0, Math.PI * 2); paint(c, FRUIT_FILL.orange, ink);
      c.beginPath(); c.arc(0, -0.85 * r, 0.1 * r, 0, Math.PI * 2); paint(c, '#a85c00', ink);
      leaf(c, 0.3 * r, -0.95 * r, ink);
    },
    strawberry(c, r, ink) {
      c.beginPath();
      c.moveTo(0, 0.95 * r);
      c.bezierCurveTo(-1.2 * r, 0.2 * r, -1.0 * r, -0.8 * r, 0, -0.6 * r);
      c.bezierCurveTo(1.0 * r, -0.8 * r, 1.2 * r, 0.2 * r, 0, 0.95 * r);
      c.closePath(); paint(c, FRUIT_FILL.strawberry, ink);
      c.fillStyle = '#fff3a0';
      for (const [x, y] of [[-0.5, 0], [0.5, 0], [0, 0.35], [-0.3, 0.6], [0.3, 0.6], [0, -0.2]]) {
        c.beginPath(); c.arc(x * r, y * r, 0.06 * r, 0, Math.PI * 2); c.fill();
      }
      c.beginPath(); c.moveTo(-0.55 * r, -0.65 * r); c.lineTo(0, -0.35 * r); c.lineTo(0.55 * r, -0.65 * r); c.lineTo(0.2 * r, -0.95 * r); c.lineTo(0, -0.7 * r); c.lineTo(-0.2 * r, -0.95 * r); c.closePath();
      paint(c, '#4caf50', ink);
    },
    banana(c, r, ink) {                       // 1房（3本）
      for (const [rot, k] of [[-0.42, 0.9], [0.4, 0.9], [0, 1]]) {
        c.save(); c.translate(-0.85 * r, -0.55 * r); c.rotate(rot); c.scale(k, k); c.translate(0.85 * r, 0.55 * r);
        c.beginPath();
        c.moveTo(-1.0 * r, -0.4 * r);
        c.quadraticCurveTo(0, 1.4 * r, 1.0 * r, -0.8 * r);
        c.quadraticCurveTo(0.1 * r, 0.5 * r, -1.0 * r, -0.4 * r);
        c.closePath(); paint(c, FRUIT_FILL.banana, ink);
        c.beginPath(); c.arc(1.0 * r, -0.8 * r, 0.07 * r, 0, Math.PI * 2); paint(c, '#6d4c1b', ink);
        c.restore();
      }
      c.beginPath(); c.arc(-0.9 * r, -0.5 * r, 0.16 * r, 0, Math.PI * 2); paint(c, '#6d4c1b', ink);
    },
    grape(c, r, ink) {
      c.beginPath(); c.moveTo(0, -0.7 * r); c.lineTo(0.1 * r, -1.0 * r); outline(c, ink); c.stroke();
      leaf(c, 0.35 * r, -0.95 * r, ink);
      for (const [x, y] of [[-0.5, -0.35], [0.5, -0.35], [0, -0.3], [-0.28, 0.2], [0.28, 0.2], [0, 0.7]]) {
        c.beginPath(); c.arc(x * r, y * r, 0.43 * r, 0, Math.PI * 2); paint(c, FRUIT_FILL.grape, ink);
      }
    },
  };

  const ball = (c, x, y, rx, ry, fill, ink) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); paint(c, fill, ink); };
  BODY.cherry = (c, r, ink) => {
    for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(sx * 0.5 * r, 0.1 * r); c.quadraticCurveTo(sx * 0.2 * r, -0.7 * r, 0.1 * r, -1.0 * r); outline(c, ink); c.stroke(); }
    ball(c, -0.5 * r, 0.4 * r, 0.5 * r, 0.5 * r, FRUIT_FILL.cherry, ink); ball(c, 0.5 * r, 0.4 * r, 0.5 * r, 0.5 * r, FRUIT_FILL.cherry, ink);
    leaf(c, 0.4 * r, -0.95 * r, ink);
  };
  BODY.lemon = (c, r, ink) => {
    c.beginPath(); c.moveTo(-1.1 * r, 0.05 * r); c.quadraticCurveTo(-0.7 * r, -0.85 * r, 0, -0.85 * r);
    c.quadraticCurveTo(0.7 * r, -0.85 * r, 1.1 * r, 0.05 * r); c.quadraticCurveTo(0.7 * r, 0.9 * r, 0, 0.9 * r);
    c.quadraticCurveTo(-0.7 * r, 0.9 * r, -1.1 * r, 0.05 * r); c.closePath(); paint(c, FRUIT_FILL.lemon, ink);
    leaf(c, 0.1 * r, -0.9 * r, ink);
  };
  BODY.peach = (c, r, ink) => {
    ball(c, 0, 0.1 * r, 0.95 * r, 0.9 * r, FRUIT_FILL.peach, ink);
    c.beginPath(); c.moveTo(0, -0.75 * r); c.quadraticCurveTo(0.3 * r, 0, 0, 0.95 * r); outline(c, ink); c.lineWidth = 1.4; c.stroke();
    leaf(c, 0.35 * r, -0.9 * r, ink);
  };
  BODY.watermelon = (c, r, ink) => {
    ball(c, 0, 0.05 * r, 1.0 * r, 0.9 * r, FRUIT_FILL.watermelon, ink);
    c.strokeStyle = '#1b5e20'; c.lineWidth = 3;
    for (const x of [-0.6, -0.2, 0.2, 0.6]) { c.beginPath(); c.moveTo(x * r, -0.8 * r); c.quadraticCurveTo(x * 1.3 * r, 0, x * r, 0.9 * r); c.stroke(); }
  };
  BODY.kiwi = (c, r, ink) => {
    ball(c, 0, 0, 0.95 * r, 0.9 * r, FRUIT_FILL.kiwi, ink);
    ball(c, 0, 0, 0.7 * r, 0.65 * r, '#9ccc3c', ink);
    c.fillStyle = '#222';
    for (let i = 0; i < 8; i += 1) { const a = i * Math.PI / 4; c.beginPath(); c.arc(Math.cos(a) * 0.38 * r, Math.sin(a) * 0.35 * r, 0.05 * r, 0, Math.PI * 2); c.fill(); }
  };

  // 色ちがいは、絵の上に色フィルタをかけて作る
  const legPose = (a, bend, L) => { const kx = Math.sin(a) * L; const ky = Math.cos(a) * L; const b = a - bend; return [kx, ky, kx + Math.sin(b) * L, ky + Math.cos(b) * L]; };
  const TINT = [() => 'none', () => 'brightness(.28) contrast(1.2)', () => 'grayscale(1) sepia(1) hue-rotate(180deg) saturate(4)',            // 真っ青
    () => 'grayscale(1) sepia(1) hue-rotate(17deg) saturate(6) brightness(1.5)',   // 金（黄色みの金）
    (t) => `hue-rotate(${(t * 180) % 360}deg) saturate(2)`,
    () => 'brightness(1.25) saturate(1.3)',
    () => 'hue-rotate(-15deg) saturate(1.6) brightness(.6)',                       // 6 悪魔
    () => 'grayscale(1) sepia(1) hue-rotate(150deg) saturate(2) brightness(1.55)',  // 7 氷
    () => 'grayscale(1) sepia(1) hue-rotate(15deg) saturate(6) brightness(1.4)',    // 8 雷
    () => 'grayscale(1) brightness(1.7)',                                          // 9 幽霊
    (t) => `brightness(${1 + 0.6 * Math.max(0, Math.sin(t * 8))}) saturate(${1 + Math.max(0, Math.sin(t * 8))})`,   // 10 爆弾
    () => 'none', () => 'none',                                                    // 11 分裂 12 ミミック
    () => 'saturate(1.1) brightness(1.1)',                                         // 13 回復役
    () => 'grayscale(.5) brightness(1.1)',                                         // 14 盾持ち
    () => 'hue-rotate(-20deg) saturate(1.7) brightness(.65)',                      // 15 吸血
    () => 'grayscale(1) sepia(1) hue-rotate(235deg) saturate(3) brightness(.9)',   // 16 毒（紫）
    () => 'none',                                                                  // 17 磁石
    () => 'grayscale(1) brightness(1.45) contrast(1.1)',                           // 18 鏡
    () => 'none', () => 'none',                                                    // 19 時計 20 寄生
    () => 'sepia(.4) saturate(1.5) brightness(1.15)',                              // 21 火の玉
    () => 'grayscale(.7) brightness(.85)'];                                        // 22 ステルス
  const bodyOf = (c, kind, r, ink) => BODY[T.fruits[kind].id](c, r, ink);

  const TAU = Math.PI * 2;
  const glow = (c, col, b) => { c.shadowColor = col; c.shadowBlur = b; };
  const flame = (c, x, y, h, w) => {                                                // 炎（しずく形。下も丸く、ぜんぶ見える）
    const drop = (hh, ww, col) => {
      c.beginPath(); c.moveTo(x, y - hh);
      c.bezierCurveTo(x + ww * 0.4, y - hh * 0.6, x + ww, y - hh * 0.35, x + ww, y - hh * 0.12);
      c.bezierCurveTo(x + ww, y + hh * 0.1, x + ww * 0.5, y + hh * 0.14, x, y + hh * 0.14);
      c.bezierCurveTo(x - ww * 0.5, y + hh * 0.14, x - ww, y + hh * 0.1, x - ww, y - hh * 0.12);
      c.bezierCurveTo(x - ww, y - hh * 0.35, x - ww * 0.4, y - hh * 0.6, x, y - hh);
      c.closePath(); c.fillStyle = col; c.fill();
    };
    drop(h, w * 1.1, '#ff6a00'); drop(h * 0.6, w * 0.6, '#ffe14d');
  };
  const spark = (c, x, y, sz, col) => { c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.moveTo(x - sz, y); c.lineTo(x + sz, y); c.moveTo(x, y - sz); c.lineTo(x, y + sz); c.stroke(); };
  // 宝箱のミミック（地面 = 原点）
  const drawChest = (c, t, ink) => {
    const w = 124; const x0 = -w / 2;
    c.fillStyle = '#2a0f10'; c.fillRect(x0 + 4, -52, w - 8, 14);
    for (const dx of [-0.2, 0.2]) { glow(c, '#ff0', 10); c.beginPath(); c.ellipse(dx * w, -52, 7, 5, 0, 0, TAU); c.fillStyle = '#ffe14d'; c.fill(); c.shadowBlur = 0; c.beginPath(); c.arc(dx * w, -52, 2.5, 0, TAU); c.fillStyle = '#c00'; c.fill(); }
    c.fillStyle = '#fff'; c.strokeStyle = ink; c.lineWidth = 1.5;
    for (let x = x0 + 10; x < x0 + w - 8; x += 16) { c.beginPath(); c.moveTo(x, -40); c.lineTo(x + 8, -54); c.lineTo(x + 16, -40); c.closePath(); c.fill(); c.stroke(); }
    c.fillStyle = '#8d5a2b'; c.lineWidth = 2.5; c.fillRect(x0, -42, w, 42); c.strokeRect(x0, -42, w, 42);
    c.fillStyle = '#f4c430'; c.fillRect(x0, -30, w, 7); c.fillRect(-8, -36, 16, 18); c.strokeRect(-8, -36, 16, 18);
    c.beginPath(); c.ellipse(26, -20 + Math.sin(t * 5) * 2, 10, 16, 0, 0, TAU); c.fillStyle = '#e8506a'; c.fill(); c.stroke();
    c.save(); c.translate(x0, -42); c.rotate(-0.75); c.fillStyle = '#8d5a2b'; c.fillRect(0, -28, w, 28); c.strokeRect(0, -28, w, 28); c.fillStyle = '#f4c430'; c.fillRect(0, -17, w, 6);
    c.fillStyle = '#fff'; c.strokeStyle = ink; for (let x = 10; x < w - 8; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 8, 13); c.lineTo(x + 16, 0); c.closePath(); c.fill(); c.stroke(); }
    c.restore();
  };

  const drawEnemy = (c, e, t, ink, calm) => {
    const r = 22 * e.size;
    const giant = !!e.giant; const stick = e.shape === 4;
    const base = e.hid ? 0.16 + (calm ? 0 : 0.08 * Math.sin(t * 5)) : 1;                // ステルスは近づくまでほぼ見えない
    const tr = e.trait; const bk = e.bossKind;
    const angel = e.color === 5 || bk === 'angel';
    const shadow = bk === 'shadow'; const golem = bk === 'golem'; const storm = bk === 'storm';
    const lg = stick ? [legPose(0.55 * Math.sin(t * 9 + e.id), Math.max(0, Math.cos(t * 9 + e.id)) * 0.9, 0.82 * r), legPose(0.55 * Math.sin(t * 9 + e.id + Math.PI), Math.max(0, Math.cos(t * 9 + e.id + Math.PI)) * 0.9, 0.82 * r)] : null;
    const heavy = giant || e.color === 3 || tr === 'shield' || tr === 'mimic';                  // 重いものは跳ねず、ズシンと歩く
    const sn = Math.abs(Math.sin(e.ph));
    const hop = e.fly ? Math.sin(t * 6 + e.id) * 6 : stick ? 0
      : heavy ? sn ** 6 * (tr === 'mimic' ? 0 : 3)
        : tr === 'bomb' ? Math.abs(Math.sin(e.ph * 2)) * 5
          : sn * 7 * (e.boss ? 0.5 : 1) * (tr === 'ice' ? Math.max(0.35, e.chill ?? 1) : 1);
    const jx = calm ? 0 : tr === 'thunder' ? Math.sin(t * 47 + e.id) * 2.5 : 0;              // 雷はビリビリ震える
    const wob = calm ? 0 : tr === 'mimic' ? Math.sin(t * 14 + e.id) * 0.05 : 0;              // ミミックは箱がガタガタ揺れる
    let cy = stick ? G - 2.25 * r - Math.max(lg[0][3], lg[1][3]) : (e.fly ? G - 90 - r * 0.95 : G - r * (giant ? 0.85 : 0.95)) - hop;
    if (tr === 'ghost') cy -= 18 + (calm ? 0 : Math.sin(t * 2 + e.id) * 5);
    const fit = giant ? Math.min(1, (G - 8) / (r * 2.15)) : 1;                       // 4倍の巨大は、頭が画面から出ないように少しだけ縮めて描く
    c.save();
    if (fit < 1) { c.translate(e.x, G); c.scale(fit, fit); c.translate(-e.x, -G); }
    c.translate(e.x + jx, cy);
    if (wob) { c.translate(0, 0.9 * r); c.rotate(wob); c.translate(0, -0.9 * r); }
    c.globalAlpha = base;
    // ---- 後ろに描くもの ----
    if (bk === 'king') {                                                            // 王様のマント
      c.beginPath(); c.moveTo(-0.6 * r, -0.3 * r); c.lineTo(-1.5 * r, 0.95 * r); c.lineTo(1.5 * r, 0.95 * r); c.lineTo(0.6 * r, -0.3 * r); c.closePath();
      c.fillStyle = '#b3122a'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = ink; c.stroke();
      c.fillStyle = '#fff'; for (let i = 0; i < 8; i += 1) { c.beginPath(); c.arc(-1.45 * r + i * 0.414 * r, 0.95 * r - 3, 4, 0, TAU); c.fill(); }
      c.beginPath(); c.moveTo(1.4 * r, 0.95 * r); c.lineTo(1.2 * r, -0.9 * r); c.strokeStyle = '#8a5a1a'; c.lineWidth = 4; c.stroke();
      c.beginPath(); c.arc(1.2 * r, -1.0 * r, 0.2 * r, 0, TAU); paint(c, '#f6c92b', ink);
    }
    if (golem) for (const sg of [-1, 1]) {                                          // 岩の肩（ごつごつ）
      c.beginPath(); c.moveTo(sg * 0.55 * r, -0.5 * r); c.lineTo(sg * 1.05 * r, -0.75 * r); c.lineTo(sg * 1.45 * r, -0.2 * r); c.lineTo(sg * 1.25 * r, 0.45 * r); c.lineTo(sg * 0.7 * r, 0.35 * r); c.closePath();
      c.fillStyle = '#8c8f94'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = ink; c.stroke();
    }
    if (storm) {                                                                    // 雷神：背中に雷の輪
      glow(c, '#ff0', 18); c.strokeStyle = '#ffe14d'; c.lineWidth = 3; c.lineJoin = 'miter';
      for (let i = 0; i < 6; i += 1) {
        const a = i / 6 * TAU + (calm ? 0 : t * 1.5); const q = (calm ? 0 : Math.sin(t * 20 + i) * 0.08);
        c.beginPath(); c.moveTo(Math.cos(a) * 1.15 * r, Math.sin(a) * 1.15 * r);
        c.lineTo(Math.cos(a + 0.15 + q) * 1.5 * r, Math.sin(a + 0.15 + q) * 1.5 * r); c.lineTo(Math.cos(a - 0.05) * 1.7 * r, Math.sin(a - 0.05) * 1.7 * r); c.stroke();
      }
      c.shadowBlur = 0;
    }
    if (shadow) for (let i = 3; i >= 1; i -= 1) { c.save(); c.translate(i * 0.4 * r, 0); c.globalAlpha = 0.16 * (4 - i); c.filter = 'brightness(0)'; bodyOf(c, e.kind, r, '#000'); c.restore(); }
    if (tr === 'devil') {
      c.beginPath(); c.moveTo(0.7 * r, 0.5 * r); c.quadraticCurveTo(1.7 * r, r + (calm ? 0 : Math.sin(t * 4) * 4), 1.5 * r, -0.1 * r); c.strokeStyle = '#7a0010'; c.lineWidth = 3; c.stroke();
      c.beginPath(); c.moveTo(1.5 * r, -0.3 * r); c.lineTo(1.75 * r, 0.05 * r); c.lineTo(1.28 * r, 0.05 * r); c.closePath(); c.fillStyle = '#7a0010'; c.fill();
      glow(c, '#f20', 16);
      for (const sg of [-1, 1]) {
        const fl = calm ? 0 : Math.sin(t * 6) * 0.15 * r;
        c.beginPath(); c.moveTo(sg * 0.7 * r, -0.1 * r); c.lineTo(sg * 1.9 * r, -1.2 * r + fl); c.lineTo(sg * 1.8 * r, -0.2 * r);
        c.quadraticCurveTo(sg * 1.55 * r, 0.15 * r, sg * 1.4 * r, -0.1 * r); c.quadraticCurveTo(sg * 1.15 * r, 0.3 * r, sg * 0.95 * r, 0.05 * r);
        c.quadraticCurveTo(sg * 0.8 * r, 0.2 * r, sg * 0.6 * r, 0.15 * r); c.closePath();
        c.fillStyle = '#3b0a3f'; c.fill(); c.strokeStyle = '#c0183a'; c.lineWidth = 2; c.stroke();
      }
      c.shadowBlur = 0;
    }
    if (stick) {                                                                    // 棒人間の体（左向き）
      c.save(); c.scale(-1, 1); c.strokeStyle = ink; c.lineWidth = Math.max(3, 0.16 * r); c.lineCap = 'round'; c.lineJoin = 'round';
      const hy = 2.25 * r;
      c.beginPath();
      for (const [kx, ky, fx, fy] of lg) { c.moveTo(0, hy); c.lineTo(kx, hy + ky); c.lineTo(fx, hy + fy); c.lineTo(fx + 0.3 * r, hy + fy); }
      c.moveTo(0, hy); c.lineTo(0, 0.9 * r);
      const sw = -0.7 * Math.sin(t * 9 + e.id);
      for (const q of [sw, -sw]) { c.moveTo(0, 1.15 * r); c.lineTo(Math.sin(q) * 0.55 * r, 1.15 * r + Math.cos(q) * 0.55 * r); c.lineTo(Math.sin(q * 1.5) * r, 1.15 * r + Math.cos(q * 1.5) * 0.95 * r); }
      c.stroke(); c.restore();
    }
    if (tr === 'ghost') {
      c.beginPath(); c.moveTo(-0.75 * r, 0.4 * r);
      for (let i = 0; i <= 5; i += 1) c.lineTo(-0.75 * r + i * 0.3 * r, 0.55 * r + (i % 2 ? 0.35 : 0) * r + (calm ? 0 : Math.sin(t * 4 + i) * 3));
      c.lineTo(0.75 * r, 0.4 * r); c.closePath(); c.globalAlpha = 0.5; c.fillStyle = 'rgb(235 245 255 / .8)'; c.fill(); c.globalAlpha = base;
    }
    if (tr === 'thunder') { c.strokeStyle = 'rgb(255 220 0 / .7)'; c.lineWidth = 2; for (let i = 0; i < 3; i += 1) { c.beginPath(); c.moveTo(r * (1.1 + i * 0.2), r * (0.5 - i * 0.45)); c.lineTo(r * (2.0 + i * 0.25), r * (0.5 - i * 0.45)); c.stroke(); } }
    // ---- 色と光 ----
    c.filter = shadow ? 'brightness(0)' : golem ? 'grayscale(1) contrast(1.15)' : TINT[e.color] ? TINT[e.color](calm ? 0 : t) : 'none';
    if (e.color === 1) glow(c, '#fff', 8);
    if (e.color === 3) glow(c, '#ffd400', 10);
    if (tr === 'thunder') glow(c, '#ff0', 18);
    if (tr === 'healer') glow(c, '#4f4', 14);
    if (tr === 'fireball') glow(c, '#f80', 14);
    if (tr === 'mirror') glow(c, '#fff', 12);
    if (shadow) glow(c, '#a0f', 20);
    if (storm) glow(c, '#ff0', 22);
    if (tr === 'ghost') { glow(c, '#aef', 16); c.globalAlpha = 0.62 * base; }
    const line = angel ? '#aef' : shadow ? '#a0f' : e.color === 3 ? '#5a4000' : ink;                             // 天使はネオンの縁
    if (angel) {
      glow(c, '#7ff', calm ? 14 : 14 + Math.sin(t * 4) * 6);
      for (const sg of [-1, 1]) {                                                    // 大きな白い翼
        c.save(); c.translate(sg * 0.5 * r, -0.2 * r); c.rotate(sg * (calm ? 0.1 : 0.1 + Math.sin(t * 3) * 0.1));
        c.beginPath(); c.moveTo(0, 0);
        c.bezierCurveTo(sg * 0.8 * r, -1.8 * r, sg * 2.8 * r, -1.8 * r, sg * 3.3 * r, -0.5 * r);
        c.quadraticCurveTo(sg * 3.0 * r, 0.1 * r, sg * 2.5 * r, 0);
        c.quadraticCurveTo(sg * 2.3 * r, 0.6 * r, sg * 1.7 * r, 0.35 * r);
        c.quadraticCurveTo(sg * 1.4 * r, 0.8 * r, sg * 0.9 * r, 0.5 * r);
        c.quadraticCurveTo(sg * 0.4 * r, 0.6 * r, 0, 0.2 * r); c.closePath();
        c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#bff'; c.stroke();
        c.restore();
      }
    } else if (e.fly && tr !== 'ghost') {
      for (const sg of [-1, 1]) {
        c.save(); c.translate(sg * 0.9 * r, -0.2 * r); c.rotate(sg * (calm ? 0.3 : Math.sin(t * 14) * 0.45));
        c.beginPath(); c.ellipse(sg * 0.5 * r, 0, 0.7 * r, 0.25 * r, 0, 0, TAU); paint(c, '#fff', ink); c.restore();
      }
    }
    // ---- 体 ----
    if (tr === 'mimic') {
      c.save(); c.translate(0, 0.95 * r); c.scale(r / 34, r / 34); c.filter = 'none'; drawChest(c, t, ink); c.restore();
    } else if (tr === 'split' && !e.mini) {
      const o = calm ? 1 : 1.5 + Math.sin(t * 6);
      for (const sg of [-1, 1]) { c.save(); c.beginPath(); c.rect(sg < 0 ? -2 * r : 0, -2 * r, 2 * r, 4 * r); c.clip(); c.translate(sg * o, 0); bodyOf(c, e.kind, r, line); c.restore(); }
      glow(c, '#fff', 8); c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -0.62 * r); c.lineTo(0.12 * r, -0.3 * r); c.lineTo(-0.1 * r, 0); c.lineTo(0.12 * r, 0.35 * r); c.lineTo(0, 0.95 * r); c.stroke();
    } else if (e.shape === 1) {
      c.save(); c.translate(-0.4 * r, 0); bodyOf(c, e.kind, r * 0.8, line); c.restore();
      c.save(); c.translate(0.4 * r, 0); bodyOf(c, e.kind2, r * 0.8, line); c.restore();
    } else bodyOf(c, e.kind, r, line);
    c.filter = 'none'; c.shadowBlur = 0; c.globalAlpha = base;
    // ---- 前に描くもの ----
    if (tr === 'devil') {
      for (const sg of [-1, 1]) { c.beginPath(); c.moveTo(sg * 0.2 * r, -0.7 * r); c.quadraticCurveTo(sg * 0.7 * r, -0.8 * r, sg * 0.6 * r, -1.35 * r); c.quadraticCurveTo(sg * 0.45 * r, -0.95 * r, sg * 0.5 * r, -0.62 * r); c.closePath(); c.fillStyle = '#1c0508'; c.fill(); c.strokeStyle = '#f33'; c.lineWidth = 1.5; c.stroke(); }
      for (let i = 0; i < 4; i += 1) flame(c, (i - 1.5) * 0.55 * r, 0.8 * r, r * (0.5 + (calm ? 0 : 0.15 * Math.sin(t * 10 + i))), r * 0.2);
    }
    if (tr === 'ice') {
      for (const a of [-2.7, -2.2, -1.75, -1.3, -0.85, -0.4]) {
        const bx = Math.cos(a) * 0.85 * r; const by = Math.sin(a) * 0.85 * r;
        c.beginPath(); c.moveTo(bx - Math.sin(a) * 0.17 * r, by + Math.cos(a) * 0.17 * r); c.lineTo(Math.cos(a) * 1.45 * r, Math.sin(a) * 1.45 * r); c.lineTo(bx + Math.sin(a) * 0.17 * r, by - Math.cos(a) * 0.17 * r); c.closePath();
        c.fillStyle = 'rgb(215 248 255 / .9)'; c.fill(); c.strokeStyle = '#5bc'; c.lineWidth = 1.5; c.stroke();
      }
      if (!calm) for (let i = 0; i < 3; i += 1) { const a = t * 1.2 + i * 2.1; spark(c, Math.cos(a) * 1.3 * r, Math.sin(a * 1.3) * 0.9 * r, 3 + Math.sin(t * 5 + i), '#9ef'); }
    }
    if (tr === 'thunder') {
      for (let i = 0; i < 3; i += 1) {
        if (!calm && Math.sin(t * 18 + i * 2.1) < -0.2) continue;
        const a = -2.6 + i * 1.1; let x = Math.cos(a) * 0.9 * r; let y = Math.sin(a) * 0.9 * r;
        c.beginPath(); c.moveTo(x, y);
        for (let k = 1; k <= 4; k += 1) { x += Math.cos(a) * 0.28 * r + (k % 2 ? 1 : -1) * 0.18 * r; y += Math.sin(a) * 0.28 * r; c.lineTo(x, y); }
        glow(c, '#ff0', 10); c.strokeStyle = '#fff7a0'; c.lineWidth = 3; c.stroke(); c.shadowBlur = 0;
      }
    }
    if (tr === 'bomb') {
      c.beginPath(); c.moveTo(0, -0.6 * r); c.quadraticCurveTo(0.5 * r, -r, 0.4 * r, -1.5 * r); c.strokeStyle = '#444'; c.lineWidth = 3.5; c.stroke();
      spark(c, 0.4 * r, -1.5 * r, 6 + (calm ? 0 : 2 * Math.sin(t * 30)), '#ffb300'); spark(c, 0.4 * r, -1.5 * r, 3, '#fff');
    }
    if (tr === 'healer') {
      const y = -r + (calm ? 0 : Math.sin(t * 3) * 3);
      c.beginPath(); c.arc(0.95 * r, y, 0.3 * r, 0, TAU); c.fillStyle = '#2eb84d'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#fff'; c.fillRect(0.9 * r, y - 0.17 * r, 0.1 * r, 0.34 * r); c.fillRect(0.78 * r, y - 0.05 * r, 0.34 * r, 0.1 * r);
    }
    if (angel) {                                                                    // 頭の上の光の輪
      c.beginPath(); c.ellipse(0, -1.45 * r + (calm ? 0 : Math.sin(t * 3) * 2), 0.6 * r, 0.17 * r, 0, 0, TAU);
      glow(c, '#ffe14d', 14); c.lineWidth = 4.5; c.strokeStyle = '#fffbd0'; c.stroke(); c.shadowBlur = 0;
    }
    if (e.inf) for (let i = 0; i < Math.min(3, e.inf); i += 1) { c.beginPath(); c.arc((i - 1) * 0.5 * r, (0.35 + 0.15 * (i % 2)) * r, 0.13 * r, 0, TAU); c.fillStyle = 'rgb(130 40 170 / .85)'; c.fill(); }   // 寄生された印
    if (e.color === 3) {                                                            // 金：ぴかぴかの金属。ボルトと光の筋でめちゃくちゃ固そう
      c.save(); c.lineCap = 'round';
      const sw = calm ? 0.2 : ((t * 0.5) % 1) * 2.6 - 1.3;
      c.strokeStyle = 'rgb(255 255 255 / .85)'; c.lineWidth = 0.13 * r;
      c.beginPath(); c.moveTo((sw - 0.35) * r, -0.7 * r); c.lineTo((sw - 0.75) * r, 0.5 * r); c.stroke();
      c.lineWidth = 0.06 * r; c.beginPath(); c.moveTo((sw - 0.1) * r, -0.7 * r); c.lineTo((sw - 0.5) * r, 0.5 * r); c.stroke();
      for (const [bx, by] of [[-0.62, -0.38], [0.62, -0.38], [-0.5, 0.55], [0.5, 0.55]]) {
        c.beginPath(); c.arc(bx * r, by * r, 0.09 * r, 0, TAU); c.fillStyle = '#8a6a00'; c.fill(); c.strokeStyle = '#fff3a0'; c.lineWidth = 1.2; c.stroke();
      }
      c.restore();
    }
    if (golem) {                                                                    // ひび割れ
      c.strokeStyle = ink; c.lineWidth = 2; c.lineJoin = 'miter';
      c.beginPath(); c.moveTo(-0.1 * r, -0.95 * r); c.lineTo(0.12 * r, -0.6 * r); c.lineTo(-0.08 * r, -0.4 * r); c.moveTo(0.3 * r, 0.55 * r); c.lineTo(0.12 * r, 0.8 * r); c.lineTo(0.35 * r, 0.95 * r); c.stroke();
    }
    if (tr === 'shield') {
      c.beginPath(); c.arc(-0.95 * r, 0.25 * r, 0.65 * r, 0, TAU); paint(c, '#b9c7d6', ink);
      c.beginPath(); c.arc(-0.95 * r, 0.25 * r, 0.38 * r, 0, TAU); paint(c, '#e8b21a', ink);
    }
    if (tr === 'vamp') for (const dx of [-0.26, 0.04]) { c.beginPath(); c.moveTo(dx * r, 0.42 * r); c.lineTo((dx + 0.1) * r, 0.42 * r); c.lineTo((dx + 0.05) * r, 0.7 * r); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1; c.strokeStyle = ink; c.stroke(); }
    if (tr === 'poison') for (let i = 0; i < 3; i += 1) {
      const k = calm ? 0.3 * (i + 1) : (t * 0.6 + i / 3) % 1;
      c.beginPath(); c.arc((i - 1) * 0.55 * r, -(0.8 + k * 0.9) * r, (0.14 + 0.06 * i) * r, 0, TAU); c.fillStyle = `rgb(160 80 220 / ${1 - k * 0.7})`; c.fill();
    }
    if (tr === 'magnet') {
      c.beginPath(); c.arc(0, -1.0 * r, 0.42 * r, 0, Math.PI); c.lineWidth = 0.26 * r; c.lineCap = 'butt'; c.strokeStyle = '#e53935'; c.stroke();
      for (const sg of [-1, 1]) { c.fillStyle = '#e8eef5'; c.fillRect(sg * 0.42 * r - 0.13 * r, -1.0 * r - 0.22 * r, 0.26 * r, 0.22 * r); }
      c.lineCap = 'round'; c.setLineDash([5, 6]); c.strokeStyle = 'rgb(110 120 255 / .55)'; c.lineWidth = 2;
      c.beginPath(); c.ellipse(0, 0, 1.45 * r + (calm ? 0 : Math.sin(t * 3) * 4), 1.2 * r, 0, 0, TAU); c.stroke(); c.setLineDash([]);
    }
    if (tr === 'mirror') {
      c.strokeStyle = 'rgb(255 255 255 / .85)'; c.lineWidth = 0.1 * r;
      c.beginPath(); c.moveTo(-0.55 * r, -0.55 * r); c.lineTo(0.05 * r, 0.25 * r); c.moveTo(-0.15 * r, -0.7 * r); c.lineTo(0.45 * r, 0.1 * r); c.stroke();
      if (!calm && Math.sin(t * 4) > 0.5) spark(c, 0.55 * r, -0.55 * r, 0.22 * r, '#fff');
    }
    if (tr === 'clock') {
      c.beginPath(); c.arc(0.95 * r, -0.85 * r, 0.4 * r, 0, TAU); paint(c, '#fff', ink);
      c.lineWidth = 2; c.strokeStyle = ink; c.beginPath(); c.moveTo(0.95 * r, -0.85 * r); c.lineTo(0.95 * r, -1.12 * r);
      const a = calm ? 1 : t * 4; c.moveTo(0.95 * r, -0.85 * r); c.lineTo(0.95 * r + Math.sin(a) * 0.28 * r, -0.85 * r - Math.cos(a) * 0.28 * r); c.stroke();
    }
    if (tr === 'parasite') {
      c.beginPath(); c.moveTo(-0.3 * r, -0.75 * r);
      for (let i = 1; i <= 6; i += 1) c.lineTo((-0.3 + i * 0.12) * r, (-0.75 - i * 0.12) * r + (calm ? 0 : Math.sin(t * 6 + i) * 0.1 * r));
      c.lineWidth = 0.2 * r; c.lineCap = 'round'; c.strokeStyle = '#7bc043'; c.stroke();
      c.beginPath(); c.arc(0.42 * r, -1.47 * r, 0.16 * r, 0, TAU); paint(c, '#9be15d', ink);
    }
    if (tr === 'fireball') {
      c.save(); c.translate(-0.95 * r, 0.35 * r); c.rotate(-Math.PI / 2);
      flame(c, 0, 0, r * (0.8 + (calm ? 0 : 0.2 * Math.sin(t * 12))), r * 0.26); c.restore();
    }
    // ---- 目（左＝戦士のほうを向く） ----
    if (tr !== 'mimic') {
      for (const dx of [-0.32, 0.12]) {
        if (tr === 'ghost') { c.beginPath(); c.ellipse(dx * r, 0.05 * r, 0.14 * r, 0.22 * r, 0, 0, TAU); c.fillStyle = '#111'; c.fill(); continue; }
        if (shadow) { glow(c, '#fff', 10); c.beginPath(); c.ellipse(dx * r, 0.05 * r, 0.14 * r, 0.1 * r, -0.3, 0, TAU); c.fillStyle = '#fff'; c.fill(); c.shadowBlur = 0; continue; }
        const white = tr === 'devil' ? '#ffe14d' : tr === 'vamp' ? '#ff6b6b' : e.color === 1 ? '#e53935' : tr === 'ice' ? '#e8ffff' : tr === 'thunder' ? '#ffffb0' : '#fff';
        if (e.color === 1) glow(c, '#f00', 6);
        c.beginPath(); c.arc(dx * r, 0.05 * r, 0.17 * r, 0, TAU); c.fillStyle = white; c.fill(); outline(c, ink); c.lineWidth = 1.4; c.stroke();
        c.shadowBlur = 0;
        c.beginPath(); c.arc((dx - 0.05) * r, 0.07 * r, 0.07 * r, 0, TAU); c.fillStyle = e.color === 1 ? '#300' : tr === 'devil' || tr === 'bomb' ? '#a00' : '#222'; c.fill();
        if (tr !== 'healer') { c.beginPath(); c.moveTo((dx - 0.2) * r, -0.25 * r); c.lineTo((dx + 0.18) * r, -0.12 * r); c.lineWidth = 2.5; c.strokeStyle = '#222'; c.stroke(); }
      }
      if (tr === 'ghost') { c.beginPath(); c.ellipse(-0.06 * r, 0.5 * r, 0.1 * r, 0.14 * r, 0, 0, TAU); c.fillStyle = '#111'; c.fill(); }
    }
    if (tr === 'stealth') {                                                         // 忍者の覆面
      c.beginPath(); c.rect(-0.75 * r, -0.2 * r, 1.4 * r, 0.5 * r); c.fillStyle = '#16161e'; c.fill();
      for (const dx of [-0.32, 0.12]) { c.beginPath(); c.ellipse(dx * r, 0.05 * r, 0.15 * r, 0.07 * r, 0, 0, TAU); c.fillStyle = '#fff'; c.fill(); }
    }
    if (e.boss) { // 王冠
      c.beginPath(); c.moveTo(-0.5 * r, -1.0 * r); c.lineTo(-0.5 * r, -1.5 * r); c.lineTo(-0.2 * r, -1.2 * r); c.lineTo(0, -1.6 * r);
      c.lineTo(0.2 * r, -1.2 * r); c.lineTo(0.5 * r, -1.5 * r); c.lineTo(0.5 * r, -1.0 * r); c.closePath(); paint(c, '#f6c92b', ink);
    }
    c.restore();
    if (e.hp < e.max && !e.hid) { // 体力の棒
      const bw = 40 * Math.max(1, Math.min(e.size, 3) * 0.8);
      const by = Math.max(64, G - (G - cy + r * 1.2) * fit - 12);
      c.fillStyle = 'rgb(0 0 0 / .25)'; c.fillRect(e.x - bw / 2, by, bw, 5);
      c.fillStyle = e.chill < 1 ? '#4fc3f7' : '#e53935'; c.fillRect(e.x - bw / 2, by, bw * Math.max(0, e.hp / e.max), 5);
    }
  };

  const drawWarrior = (c, x, t, moving, aim, flash, ink, hurt, deco) => {
    const calm = document.documentElement.classList.contains('sv-calm');
    const leg = (a, bend) => { // 腰を原点に、膝と足首の位置
      const kx = Math.sin(a) * 18; const ky = Math.cos(a) * 18; const b = a - bend;
      return [kx, ky, kx + Math.sin(b) * 18, ky + Math.cos(b) * 18];
    };
    let legs; let lean;
    if (moving) {
      const p = t * 11;
      legs = [leg(0.6 * Math.sin(p), Math.max(0, Math.cos(p)) * 0.9), leg(0.6 * Math.sin(p + Math.PI), Math.max(0, Math.cos(p + Math.PI)) * 0.9)];
      lean = 0.08;
    } else {
      legs = [leg(0.6, 0.3), leg(-0.48, 0)];
      lean = 0.15 + (calm ? 0 : Math.sin(t * 2) * 0.02);
    }
    const hx = x + (hurt ? Math.sin(t * 60) * 2 : 0);
    const hy = G - Math.max(legs[0][3], legs[1][3]);                      // 足が地面にちょうど着く高さ
    const sx = hx + Math.sin(lean) * 28; const sy = hy - Math.cos(lean) * 28;   // 肩
    c.save();
    if (deco === 'cape') {                                                  // マント（体のうしろ）
      c.beginPath(); c.moveTo(sx, sy + 2); c.quadraticCurveTo(sx - 34, sy + 12 + (calm ? 0 : Math.sin(t * 4) * 4), sx - 38 + (calm ? 0 : Math.sin(t * 3) * 5), G - 14); c.lineTo(sx - 8, sy + 24); c.closePath();
      c.fillStyle = '#b3122a'; c.fill(); c.lineWidth = 2; c.strokeStyle = ink; c.stroke();
    }
    c.strokeStyle = ink; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    for (const [kx, ky, fx, fy] of legs) { c.moveTo(hx, hy); c.lineTo(hx + kx, hy + ky); c.lineTo(hx + fx, hy + fy); c.lineTo(hx + fx + 7, hy + fy); }
    c.moveTo(hx, hy); c.lineTo(sx, sy);                                   // 胴
    c.stroke();
    c.beginPath(); c.arc(sx + Math.sin(lean) * 13, sy - Math.cos(lean) * 13, 11, 0, Math.PI * 2);
    c.fillStyle = 'rgb(255 255 255 / .85)'; c.fill(); c.stroke();          // 頭
    {
      const hx2 = sx + Math.sin(lean) * 13; const hy2 = sy - Math.cos(lean) * 13;   // 頭の中心。階級のごほうび
      c.save(); c.lineJoin = 'round';
      if (deco === 'band') {
        c.beginPath(); c.moveTo(hx2 - 11, hy2 - 3); c.lineTo(hx2 + 11, hy2 - 4); c.lineWidth = 4; c.strokeStyle = '#e33'; c.stroke();
        for (const k of [0, 1]) { const f = calm ? 0 : Math.sin(t * 8 + k); c.beginPath(); c.moveTo(hx2 - 11, hy2 - 3); c.quadraticCurveTo(hx2 - 25, hy2 - 5 + f * 5, hx2 - 33, hy2 + 4 * k + f * 6); c.lineWidth = 3; c.stroke(); }
      }
      if (deco === 'helm') {
        c.beginPath(); c.arc(hx2, hy2 - 1, 12.5, Math.PI, 0); c.closePath(); paint(c, '#aab4c0', ink);
        c.beginPath(); c.moveTo(hx2 - 14, hy2 - 1); c.lineTo(hx2 + 14, hy2 - 1); c.lineWidth = 3; c.strokeStyle = ink; c.stroke();
        c.beginPath(); c.moveTo(hx2, hy2 - 13); c.quadraticCurveTo(hx2 - 6, hy2 - 26 + (calm ? 0 : Math.sin(t * 6) * 2), hx2 - 16, hy2 - 18); c.lineWidth = 4; c.strokeStyle = '#e33'; c.stroke();
      }
      if (deco === 'crown') {
        c.beginPath(); c.moveTo(hx2 - 10, hy2 - 9); c.lineTo(hx2 - 10, hy2 - 21); c.lineTo(hx2 - 5, hy2 - 15); c.lineTo(hx2, hy2 - 23); c.lineTo(hx2 + 5, hy2 - 15); c.lineTo(hx2 + 10, hy2 - 21); c.lineTo(hx2 + 10, hy2 - 9); c.closePath(); paint(c, '#f6c92b', ink);
      }
      if (deco === 'cape') {
        c.beginPath(); c.ellipse(hx2, hy2 - 19 + (calm ? 0 : Math.sin(t * 3) * 1.5), 10, 3.5, 0, 0, TAU);
        glow(c, '#ffe14d', 12); c.lineWidth = 3; c.strokeStyle = '#fff3a0'; c.stroke(); c.shadowBlur = 0;
      }
      c.restore();
    }
    const ax = sx + Math.cos(aim) * 20; const ay = sy + Math.sin(aim) * 20;   // 銃を構えた腕
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(ax, ay); c.stroke();
    const gx = ax + Math.cos(aim) * 18; const gy = ay + Math.sin(aim) * 18;
    c.lineWidth = 7; c.beginPath(); c.moveTo(ax, ay); c.lineTo(gx, gy); c.stroke();
    c.lineWidth = 5;
    // もう一方の腕：立っているときは曲げた前足のももに手をつく。歩くときは振る
    c.beginPath(); c.moveTo(sx, sy);
    if (moving) { const sw = -0.6 * Math.sin(t * 11); c.lineTo(sx + Math.sin(sw) * 11, sy + Math.cos(sw) * 11); c.lineTo(sx + Math.sin(sw * 1.4) * 22, sy + Math.cos(sw * 1.4) * 20); }
    else { const kx = hx + legs[0][0]; const ky = hy + legs[0][1]; c.lineTo((sx + kx) / 2 - 6, (sy + ky) / 2 + 2); c.lineTo(kx - 2, ky - 4); }
    c.stroke();
    if (flash > 0) {
      c.lineWidth = 3; c.strokeStyle = '#ffb300';
      c.beginPath();
      for (let i2 = 0; i2 < 6; i2 += 1) {
        const a = aim + (i2 - 2.5) * 0.35;
        c.moveTo(gx + Math.cos(a) * 6, gy + Math.sin(a) * 6); c.lineTo(gx + Math.cos(a) * 15, gy + Math.sin(a) * 15);
      }
      c.stroke();
    }
    c.restore();
  };

  // ================= 開く =================
  let overlay = null;

  const open = () => {
    if (overlay) return;
    if (!document.getElementById('fg-style')) {
      const st = document.createElement('style'); st.id = 'fg-style'; st.textContent = CSS; document.head.appendChild(st);
    }
    const s = load();
    let w = newWorld(s);
    const rng = Math.random;
    let paused = false; let alive = true; let raf = 0; let dataOpen = false;
    const ctl = { dir: 0, tx: NaN };
    const keys = { l: false, r: false };
    let fireballs = []; let rings = []; let fx = []; let parts = []; let shots = []; let flash = 0; let hurtT = 0; let banner = null; let aim = 0;
    let colors = null; let colorsAt = 0;

    overlay = document.createElement('div');
    overlay.className = 'fg-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'ミニゲーム');
    overlay.innerHTML = `
      <div class="fg-box">
        <div class="fg-head">
          <span class="fg-title">フルーツたいじ</span>
          <span class="fg-stage" data-r="stage"></span>
          <span class="fg-rank" data-r="rank"><i class="fg-star">★</i><span></span></span>
          <span class="fg-money" data-r="money"></span>
          <span class="fg-sp"></span>
          <button type="button" class="fg-btn fg-gacha" data-r="gacha"></button>
          <button type="button" class="fg-btn fg-gacha" data-r="gacha10"></button>
          <button type="button" class="fg-btn" data-r="dex">図鑑</button>
          <button type="button" class="fg-btn" data-r="ach">実績</button>
          <button type="button" class="fg-btn" data-r="daily">課題</button>
          <button type="button" class="fg-btn" data-r="card" aria-pressed="false">カードに追加</button>
          <button type="button" class="fg-btn" data-r="data">データ</button>
          <button type="button" class="fg-btn" data-r="prev">前のフェーズ</button>
          <button type="button" class="fg-btn" data-r="pause">一時停止</button>
          <button type="button" class="fg-btn" data-r="close" aria-label="閉じる">×</button>
        </div>
        <div class="fg-view">
          <canvas class="fg-canvas" aria-label="ゲーム画面"></canvas>
          <div class="fg-data" data-r="panel" hidden>
            <h3>データ</h3>
            <label>お供の名前（8文字まで）</label>
            <div class="fg-row" data-r="palNames"></div>
            <label>共有コード（あなたの記録です。名前は入りません）</label>
            <div class="fg-row"><input readonly data-r="share"><button type="button" class="fg-btn" data-r="copyShare">コピー</button></div>
            <label>ほかの人のコードを見る</label>
            <div class="fg-row"><input data-r="peek" placeholder="FRUITY-…"><button type="button" class="fg-btn" data-r="peekGo">見る</button></div>
            <div class="fg-note" data-r="peekOut"></div>
            <label>バックアップ（このブラウザのデータ全部を、1つの文字列にします）</label>
            <div class="fg-row"><button type="button" class="fg-btn" data-r="bkOut">書き出す</button><button type="button" class="fg-btn" data-r="bkIn">読み込む</button></div>
            <textarea data-r="bkBox" rows="3" placeholder="書き出すとここに出ます。読み込むときは、ここに貼ってから「読み込む」"></textarea>
            <div class="fg-note" data-r="bkMsg"></div>
            <button type="button" class="fg-btn" data-r="dataClose">閉じる</button>
          </div>
          <div class="fg-data" data-r="info" hidden>
            <h3 data-r="infoT"></h3>
            <div data-r="infoB"></div>
            <button type="button" class="fg-btn" data-r="infoClose">閉じる</button>
          </div>
          <div class="fg-out" aria-live="polite"><div class="fg-cap"></div><div class="fg-res"></div></div>
        </div>
        <div class="fg-stats">
          <span>HP <b data-r="hp"></b></span><span>攻撃 <b data-r="atk"></b></span><span>防御 <b data-r="def"></b></span><span>攻撃速度 <b data-r="spd"></b></span><span>SR確定まで <b data-r="pity"></b></span>
          <span class="fg-sp"></span>
          <span class="fg-note">←→ / A D か、画面をドラッグで動く ・ 銃は自動で撃ちます ・ Esc で閉じる</span>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const $ = (n) => overlay.querySelector(`[data-r="${n}"]`);
    const canvas = overlay.querySelector('canvas');
    const c = canvas.getContext('2d');
    const out = overlay.querySelector('.fg-out');
    const res = overlay.querySelector('.fg-res');

    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const cw = canvas.clientWidth || W;
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(cw * dpr * H / W);
      c.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);

    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      const v = (n, d) => cs.getPropertyValue(n).trim() || d;
      colors = { ink: v('--sv-text', '#222'), bg: v('--sv-surface-2', '#f6f6f6'), line: v('--sv-line', '#ddd'), accent: v('--sv-accent', '#c2306f') };
    };

    const refresh = () => {
      const si = stageInfo(s.stage);
      $('stage').innerHTML = `${si.text} <small class="fg-no">#${s.stage}</small>`;
      const rk = rankOf(s.best, s.god);
      const chip = $('rank');
      if (chip.dataset.t !== rk.text) {
        chip.dataset.t = rk.text;
        chip.className = `fg-rank${rk.frame ? ` fr-${rk.frame}` : ''}`;
        chip.firstChild.style.color = rk.color;
        chip.lastChild.textContent = rk.text;
      }
      $('money').textContent = `${fmt(s.money)} G`;
      $('hp').textContent = fmt(s.hp); $('atk').textContent = fmt(s.atk); $('def').textContent = fmt(s.def);
      $('spd').textContent = `+${s.spd}%`;
      $('pity').textContent = `あと${Math.max(1, T.gacha.pity - s.pity)}回`;
      const cost = gachaCost(s.pulls);
      $('gacha').textContent = `ガチャ ${fmt(cost)} G`;
      $('gacha').disabled = s.money < cost;
      const c10 = costN(s, 10);
      $('gacha10').textContent = `10連 ${fmt(c10)} G`;
      $('gacha10').disabled = s.money < c10;
      $('prev').disabled = w.phase !== 'play' || w.wave < 2;
      $('pause').textContent = paused ? '再開' : '一時停止';
    };

    // ---- 毎日の課題と実績のチェック ----
    let ach0 = new Set(ACH.filter((a) => a[3](s)).map((a) => a[0]));
    let checkAt = 0;
    const toasts = document.createElement('div'); toasts.className = 'fg-toasts'; overlay.appendChild(toasts);
    const toast = (head, body) => {                                                 // 実績・課題クリア：右下に、×を押すまで出しておく
      const d = document.createElement('div'); d.className = 'fg-toast'; d.setAttribute('role', 'status');
      d.innerHTML = '<div><b></b><span></span></div><button type="button" aria-label="閉じる">×</button>';
      d.querySelector('b').textContent = head; d.querySelector('span').textContent = body; d.querySelector('button').addEventListener('click', () => d.remove());
      toasts.appendChild(d);
    };
    const checks = () => {
      dailyEnsure(s, Date.now());
      const ds = dailyCheck(s);
      const na = ACH.filter((a) => !ach0.has(a[0]) && a[3](s));
      for (const a of na) ach0.add(a[0]);
      for (const a of na) toast('★ 実績を達成！', `${a[1]}　${a[2]}`);
      for (const d of ds) toast('✔ 課題クリア！', `${d.text}　+${fmt(d.reward)} G`);
    };

    // ---- ガチャ ----
    let gachaTimer = 0;
    const NAMES = { hp: 'HP', atk: '攻撃', def: '防御', spd: '攻撃速度' };
    const show = (rs) => {
      clearTimeout(gachaTimer);
      const top = Math.max(...rs.map((r) => r.ri));
      const sum = {};
      for (const r of rs) sum[r.stat] = (sum[r.stat] || 0) + r.gain;
      const lines = Object.entries(sum).map(([k, v]) => `${NAMES[k]} +${fmt(v)}${k === 'spd' ? '%' : ''}`).join('　');
      const head = rs.length > 1 ? `10連 ${['N', 'R', 'SR'].map((n, i) => `${n}×${rs.filter((r) => r.ri === i).length}`).join(' ')}` : rs[0].rarity;
      out.className = 'fg-out fg-run';
      void out.offsetWidth;
      gachaTimer = setTimeout(() => {
        res.innerHTML = `${head}<small>${lines}</small><small>★ ${rankOf(s.best, s.god).text}</small>`;
        out.className = `fg-out fg-show${top === 2 ? ' fg-sr' : ''}`;
        gachaTimer = setTimeout(() => { out.className = 'fg-out'; }, rs.length > 1 ? 1800 : 1000);
      }, rs.length > 1 ? 750 : 550);
      refresh();
    };
    const doGacha = () => { const r = pull(s, rng, w); if (r) { show([r]); checks(); } };
    const doGacha10 = () => { const rs = pullN(s, rng, w, 10); if (rs) { show(rs); checks(); } };

    // ---- 毎コマ ----
    let last = performance.now(); let acc = 0; let saveT = 0;
    const frame = (now) => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!colors || now - colorsAt > 1000) { readColors(); colorsAt = now; }
      if (!paused && !dataOpen && !document.hidden) {
        ctl.dir = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
        acc += dt;
        let guard = 0;
        while (acc >= 0.02 && guard < 6) { step(s, w, 0.02, rng, ctl); acc -= 0.02; guard += 1; }
        saveT += dt;
        if (saveT > 5) { save(s); saveT = 0; }
      }
      // 起きたことを絵にする
      const calm = document.documentElement.classList.contains('sv-calm');
      for (const e of w.ev.splice(0)) {
        if (e.k === 'shot') {
          shots.push({ x: e.x, t: 0, from: e.from ?? w.wx + 40 }); if (!e.pal) flash = 0.07;
          fx.push({ x: e.x, y: G - 50 - Math.random() * 30, t: 0, txt: e.d ? fmt(e.d) : 'MISS', col: e.d ? colors.ink : '#999' });
        } else if (e.k === 'hurt') { hurtT = 0.25; fx.push({ x: e.x, y: G - 110, t: 0, txt: `-${fmt(e.d)}`, col: '#e53935' }); }
        else if (e.k === 'boom') { hurtT = 0.4; rings.push({ x: e.x, t: 0, col: '255 70 0', max: 130 }); fx.push({ x: e.x, y: G - 110, t: 0, txt: `-${fmt(e.d)}`, col: '#e53935' }); }
        else if (e.k === 'heal') rings.push({ x: e.x, t: 0, col: '60 200 80', max: 110 });
        else if (e.k === 'blink') rings.push({ x: e.x, t: 0, col: '255 220 0', max: 50 });
        else if (e.k === 'split') rings.push({ x: e.x, t: 0, col: '255 255 255', max: 50 });
        else if (e.k === 'haste') rings.push({ x: e.x, t: 0, col: '60 200 255', max: 120 });
        else if (e.k === 'infect') rings.push({ x: e.x, t: 0, col: '150 60 200', max: 60 });
        else if (e.k === 'drain') rings.push({ x: e.x, t: 0, col: '200 20 40', max: 50 });
        else if (e.k === 'reflect') { hurtT = 0.25; rings.push({ x: e.x, t: 0, col: '200 220 255', max: 60 }); fx.push({ x: w.wx, y: G - 110, t: 0, txt: `はね返し -${fmt(e.d)}`, col: '#e53935' }); }
        else if (e.k === 'fire') { hurtT = 0.25; fireballs.push({ from: e.from, to: e.x, t: 0 }); fx.push({ x: e.x, y: G - 110, t: 0, txt: `-${fmt(e.d)}`, col: '#e53935' }); }
        else if (e.k === 'kill') {
          fx.push({ x: e.x, y: G - 60, t: 0, txt: `+${fmt(e.money)}G`, col: '#c58f00' });
          if (!calm) for (let i = 0; i < (e.boss ? 18 : 8); i += 1) parts.push({ x: e.x, y: G - 30, vx: (Math.random() - 0.5) * 260, vy: -Math.random() * 260 - 60, t: 0, col: i % 2 ? '#f6c92b' : FRUIT_FILL[T.fruits[e.kind % T.fruits.length].id] });
        } else if (e.k === 'clear') banner = { txt: `${stageInfo(e.stage).text} クリア！ +${fmt(e.bonus)}G\n${e.ok ? `ミッション達成！ +${fmt(e.extra)}G` : `ミッション「${MISSIONS[e.mission]}」はできなかった`}`, t: 0, dur: 2.2 };
        else if (e.k === 'fail') banner = { txt: 'やられた…… もういちど', t: 0 };
        else if (e.k === 'pal') banner = { txt: 'お供のフルーツが仲間になった！', t: 0, long: true };
        else if (e.k === 'wave') banner = { txt: `フェーズ ${e.n} / ${T.stage.waves}${e.boss ? '　BOSS' : ''}`, t: 0, dur: T.stage.intro, big: true };
      }
      const tgt = w.enemies.length ? w.enemies.reduce((a, b) => (Math.abs(b.x - w.wx) < Math.abs(a.x - w.wx) ? b : a)) : null;
      if (tgt) aim = Math.max(-0.6, Math.min(0.2, Math.atan2(-6, tgt.x - w.wx)));
      flash = Math.max(0, flash - dt); hurtT = Math.max(0, hurtT - dt);
      if (!paused) {
        for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; }
        parts = parts.filter((p) => p.t < 0.7);
        for (const f of fx) { f.t += dt; }
        for (const g2 of rings) g2.t += dt;
        rings = rings.filter((g2) => g2.t < 0.6);
        fx = fx.filter((f) => f.t < 0.8);
        for (const sh of shots) sh.t += dt;
        for (const fb of fireballs) fb.t += dt;
        fireballs = fireballs.filter((fb) => fb.t < 0.4);
        shots = shots.filter((sh) => sh.t < 0.1);
        if (banner) { banner.t += dt; if (banner.t > (banner.dur ?? (banner.long ? 4 : 1.4))) banner = null; }
      }
      if (now - checkAt > 2000) { checkAt = now; checks(); }
      draw(now / 1000);
      refresh();
    };

    const STAR = Array.from({ length: 40 }, (_, i) => [(i * 137.5) % W, (i * 61.8) % (G - 80)]);
    const TIER_COL = ['123 216 143', '255 179 107', '111 168 255', '122 92 255', '255 90 60', '154 160 166', '40 40 90'];
    const drawBg = (t, calm) => {                                               // 難易度ごとの背景（うすく重ねる）
      const tier = stageInfo(s.stage).tier; const col = TIER_COL[tier];
      const gr = c.createLinearGradient(0, 0, 0, G); gr.addColorStop(0, `rgb(${col} / .28)`); gr.addColorStop(1, `rgb(${col} / .04)`);
      c.fillStyle = gr; c.fillRect(0, 0, W, G);
      c.fillStyle = `rgb(${col} / .3)`;
      if (tier === 0) { for (const x of [120, 420, 760]) { c.beginPath(); c.ellipse(x, G, 200, 70, 0, Math.PI, 0); c.fill(); } }
      else if (tier === 1) { c.beginPath(); c.arc(760, G - 50, 70, Math.PI, 0); c.fill(); }
      else if (tier === 2) { for (const [x, h] of [[100, 150], [330, 210], [600, 170], [850, 230]]) { c.beginPath(); c.moveTo(x - 140, G); c.lineTo(x, G - h); c.lineTo(x + 140, G); c.fill(); } }
      else if (tier === 3) { c.beginPath(); c.arc(800, 110, 44, 0, Math.PI * 2); c.fillStyle = 'rgb(240 240 255 / .45)'; c.fill(); }
      else if (tier === 4) { const lv = c.createLinearGradient(0, G - 90, 0, G); lv.addColorStop(0, 'rgb(255 90 0 / 0)'); lv.addColorStop(1, `rgb(255 90 0 / ${calm ? 0.35 : 0.3 + 0.1 * Math.sin(t * 2)})`); c.fillStyle = lv; c.fillRect(0, G - 90, W, 90); }
      else if (tier === 5) { for (const [x, h] of [[90, 130], [300, 90], [560, 150], [800, 110]]) { c.fillRect(x - 18, G - h, 36, h); c.fillRect(x - 28, G - h - 10, 56, 12); } }
      else { c.fillStyle = 'rgb(255 255 255 / .6)'; STAR.forEach(([x, y], i) => { c.globalAlpha = calm ? 0.6 : 0.35 + 0.35 * Math.abs(Math.sin(t + i)); c.fillRect(x, y, 2, 2); }); c.globalAlpha = 1; }
      if (!calm && (w.weather === 'rain' || w.weather === 'thunder')) {         // 雨と雷
        c.strokeStyle = 'rgb(120 160 220 / .55)'; c.lineWidth = 1.5; c.beginPath();
        for (let i = 0; i < 70; i += 1) { const x = (i * 83 + t * 120) % W; const y = (i * 47 + t * 520) % G; c.moveTo(x, y); c.lineTo(x - 5, y + 16); }
        c.stroke();
        if (w.weather === 'thunder' && Math.sin(t * 0.9) * Math.sin(t * 2.3) > 0.93) { c.fillStyle = 'rgb(255 255 255 / .35)'; c.fillRect(0, 0, W, H); }
      }
    };
    const drawPals = (t, calm) => {
      const lv = palLevel(s.best);
      s.pals.forEach((kind, i) => {
        const px = w.wx - 55 * (i + 1); const r = 15;
        const hop = calm ? 0 : Math.abs(Math.sin(t * 5 + i * 2)) * 5;
        c.save(); c.translate(px, G - r * 0.95 - hop);
        if (lv >= 3) {                                                    // マント
          c.beginPath(); c.moveTo(-0.5 * r, -0.2 * r); c.quadraticCurveTo(-1.8 * r, 0.3 * r + (calm ? 0 : Math.sin(t * 6 + i) * 3), -1.6 * r, r); c.lineTo(-0.2 * r, 0.9 * r); c.closePath();
          c.fillStyle = '#2a5fd0'; c.fill(); c.strokeStyle = colors.ink; c.lineWidth = 2; c.stroke();
          glow(c, '#fc0', 12);
        }
        BODY[T.fruits[kind].id](c, r, colors.ink); c.shadowBlur = 0;
        if (lv >= 2) {                                                    // スカーフ
          c.beginPath(); c.moveTo(-0.8 * r, 0.35 * r); c.quadraticCurveTo(0, 0.7 * r, 0.8 * r, 0.35 * r); c.lineWidth = 4; c.strokeStyle = '#e33'; c.stroke();
          c.beginPath(); c.moveTo(0.7 * r, 0.4 * r); c.quadraticCurveTo(1.3 * r, 0.2 * r + (calm ? 0 : Math.sin(t * 8 + i) * 3), 1.8 * r, 0.5 * r + (calm ? 0 : Math.sin(t * 8 + i) * 5)); c.lineWidth = 3; c.stroke();
        }
        for (const dx of [-0.28, 0.2]) { c.beginPath(); c.arc(dx * r, 0.05 * r, 0.14 * r, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.beginPath(); c.arc(dx * r, 0.05 * r, 0.07 * r, 0, Math.PI * 2); c.fillStyle = '#222'; c.fill(); }
        if (lv >= 3) {                                                    // かぶと
          c.beginPath(); c.arc(0, -0.5 * r, 0.78 * r, Math.PI, 0); c.closePath(); paint(c, '#aab4c0', colors.ink); c.fillStyle = '#aab4c0'; c.fillRect(-0.8 * r, -0.55 * r, 1.6 * r, 0.1 * r);
          c.beginPath(); c.moveTo(0, -1.25 * r); c.quadraticCurveTo(0.7 * r, -1.9 * r + (calm ? 0 : Math.sin(t * 5) * 3), r, -1.1 * r); c.lineWidth = 3; c.strokeStyle = '#e33'; c.stroke();
        }
        if (s.palNames[i]) { c.font = '700 12px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = colors.ink; c.fillText(s.palNames[i], 0, -r * 1.9); }
        c.restore();
      });
    };
    const draw = (t) => {
      const calm = document.documentElement.classList.contains('sv-calm');
      const { ink, bg, line } = colors;
      c.clearRect(0, 0, W, H);
      c.fillStyle = bg; c.fillRect(0, 0, W, H);
      c.globalAlpha = 0.5; c.fillStyle = line; c.fillRect(0, G, W, H - G); c.globalAlpha = 1;
      c.strokeStyle = ink; c.lineWidth = 3; c.beginPath(); c.moveTo(0, G); c.lineTo(W, G); c.stroke();
      drawBg(t, calm);
      for (const g2 of rings) { const k = g2.t / 0.6; c.strokeStyle = `rgb(${g2.col} / ${1 - k})`; c.lineWidth = 3; c.beginPath(); c.ellipse(g2.x, G - 3, g2.max * k + 10, (g2.max * k + 10) * 0.22, 0, 0, Math.PI * 2); c.stroke(); }
      for (const e of w.enemies) drawEnemy(c, e, t, ink, calm);
      if (w.weather === 'fog') {                                                // 霧：遠くの敵が見えにくい
        const gr = c.createLinearGradient(300, 0, W, 0); gr.addColorStop(0, 'rgb(255 255 255 / 0)'); gr.addColorStop(1, 'rgb(255 255 255 / .8)');
        c.globalAlpha = 0.85; c.fillStyle = gr; c.fillRect(300, 0, W - 300, G); c.globalAlpha = 1;
      }
      drawPals(t, calm);
      if (w.phase !== 'fail') drawWarrior(c, w.wx, t, !!ctl.dir || Number.isFinite(ctl.tx) && Math.abs(ctl.tx - w.wx) > 4, aim, flash, ink, hurtT > 0, decoOf(s.best));
      {                                                                         // 銃の弾は階級で見た目が変わる
        const rk = rankOf(s.best, s.god);
        const col = rk.frame === 'rainbow' ? `hsl(${Math.floor(t * 360) % 360} 90% 55%)` : rk.name === 'Beginner' ? '#ff9800' : rk.name === 'Append' ? '#ffe14d' : rk.color;
        const wd = 3 + Math.min(4, RANKS.findIndex((x) => x[0] === rk.name) * 0.5);
        for (const sh of shots) {
          if (rk.frame) { c.shadowColor = col; c.shadowBlur = 10; }
          c.strokeStyle = col; c.lineWidth = wd; c.beginPath(); c.moveTo(sh.from, G - 60); c.lineTo(sh.x, G - 40); c.stroke(); c.shadowBlur = 0;
        }
      }
      for (const fb of fireballs) { const k = fb.t / 0.4; c.beginPath(); c.arc(fb.from + (fb.to - fb.from) * k, G - 70 + 20 * k, 9, 0, Math.PI * 2); c.fillStyle = '#ff6a00'; c.shadowColor = '#f80'; c.shadowBlur = 12; c.fill(); c.shadowBlur = 0; }
      for (const p of parts) { c.globalAlpha = 1 - p.t / 0.7; c.fillStyle = p.col; c.beginPath(); c.arc(p.x, p.y, 4, 0, Math.PI * 2); c.fill(); }
      c.globalAlpha = 1;
      c.font = '800 18px system-ui, sans-serif'; c.textAlign = 'center';
      for (const f of fx) { c.globalAlpha = 1 - f.t / 0.8; c.fillStyle = f.col; c.fillText(f.txt, f.x, f.y - f.t * 40); }
      c.globalAlpha = 1;
      c.textAlign = 'left';
      c.fillStyle = ink; c.font = '700 20px system-ui, sans-serif'; c.textAlign = 'left';
      c.fillText(`フェーズ ${Math.max(1, w.wave)} / ${T.stage.waves}${w.boss ? '　BOSS' : ''}　のこり ${w.enemies.length}`, 16, 32);
      c.fillStyle = 'rgb(0 0 0 / .25)'; c.fillRect(16, 44, 220, 12);
      c.fillStyle = '#43a047'; c.fillRect(16, 44, 220 * Math.max(0, Math.min(1, w.hp / s.hp)), 12);
      c.fillStyle = ink; c.font = '600 14px system-ui, sans-serif'; c.fillText(`${fmt(Math.max(0, w.hp))} / ${fmt(s.hp)}`, 244, 55);
      c.textAlign = 'right'; c.font = '700 14px system-ui, sans-serif'; c.fillStyle = ink;
      c.fillText(`ミッション：${missionText(w.mission, s.stage)}`, W - 16, 28);
      if (WEATHER_TXT[w.weather]) c.fillText(WEATHER_TXT[w.weather], W - 16, 50);
      c.textAlign = 'left';
      if (w.pz > 0) { c.fillStyle = '#9c4dcc'; c.font = '800 16px system-ui, sans-serif'; c.fillText('毒', 330, 56); }
      if (w.hold > 0) { c.fillStyle = '#7b5bd6'; c.font = '700 14px system-ui, sans-serif'; c.fillText(`磁石にお金を吸われ中 ${fmt(w.hold)} G（倒すと返ってくる）`, 16, 78); }
      c.textAlign = 'center';
      if (banner) {
        const ls = banner.txt.split('\n'); const bg2 = banner.big ? 70 : 40;
        c.fillStyle = 'rgb(0 0 0 / .55)'; c.fillRect(0, H / 2 - bg2, W, bg2 + ls.length * bg2);
        c.fillStyle = '#fff'; c.font = `800 ${banner.big ? 56 : ls.length > 1 ? 28 : 34}px system-ui, sans-serif`;
        ls.forEach((l, i) => c.fillText(l, W / 2, H / 2 + (banner.big ? 16 : 8) + i * bg2));
      }
      if (paused) {
        c.fillStyle = 'rgb(0 0 0 / .5)'; c.fillRect(0, 0, W, H);
        c.fillStyle = '#fff'; c.font = '800 40px system-ui, sans-serif'; c.fillText('一時停止中', W / 2, H / 2 + 14);
      }
    };

    // ---- 操作 ----
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); return; }
      const down = e.type === 'keydown';
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { keys.l = down; ctl.tx = NaN; e.preventDefault(); }
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { keys.r = down; ctl.tx = NaN; e.preventDefault(); }
    };
    const toWorld = (ev) => { const r = canvas.getBoundingClientRect(); return (ev.clientX - r.left) * W / r.width; };
    let dragging = false;
    canvas.addEventListener('pointerdown', (ev) => { dragging = true; canvas.setPointerCapture(ev.pointerId); ctl.tx = toWorld(ev); });
    canvas.addEventListener('pointermove', (ev) => { if (dragging) ctl.tx = toWorld(ev); });
    const endDrag = () => { dragging = false; ctl.tx = NaN; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    const onHide = () => { save(s); };
    window.addEventListener('pagehide', onHide);
    $('gacha').addEventListener('click', doGacha);
    $('gacha10').addEventListener('click', doGacha10);
    $('prev').addEventListener('click', () => { if (prevWave(s, w)) { fireballs = []; shots = []; refresh(); } });
    $('pause').addEventListener('click', () => { paused = !paused; refresh(); });
    $('close').addEventListener('click', () => close());
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });

    const close = () => {
      if (!alive) return;
      alive = false;
      cancelAnimationFrame(raf);
      clearTimeout(gachaTimer);
      save(s);
      ro.disconnect();
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('pagehide', onHide);
      overlay.remove();
      overlay = null;
    };
    api.close = close;

    // ---- 図鑑・実績・課題 ----
    const info = $('info');
    const openInfo = (title, html) => { $('infoT').textContent = title; $('infoB').innerHTML = html; info.hidden = false; };
    $('infoClose').addEventListener('click', () => { info.hidden = true; });
    const dexEntries = () => [
      ...T.fruits.flatMap((f, k) => [
        { t: 'f', kind: k, i: k, key: `f${k}`, name: N_FRUIT[k], note: `ステージ${f.at}〜`, head: N_FRUIT[k] },
        ...T.shapes.map((sh, i) => (i ? { t: 's', kind: k, i, key: `s${i}k${k}`, name: N_SHAPE[i], note: `ステージ${Math.max(f.at, sh.at)}〜`, head: N_FRUIT[k] } : null)),
        ...T.colors.map((co, i) => (i ? { t: 'c', kind: k, i, key: `c${i}k${k}`, name: N_COLOR[i][0], note: N_COLOR[i][1], head: N_FRUIT[k] } : null)),
      ]).filter(Boolean),
      ...N_BOSS.map((n, i) => ({ t: 'b', kind: 0, i, key: `b${i}`, name: n, note: `ステージ${BOSS_STAGES[i]}〜（${T.stage.bossWeights[BOSS_IDS[i]]}）`, head: 'ボス' })),
    ];
    const thumb = (cv, ent, seen) => {
      const g = cv.getContext('2d'); g.clearRect(0, 0, 96, 96);
      if (ent.t === 'f') { g.save(); g.translate(48, 52); BODY[T.fruits[ent.i].id](g, 30, colors.ink); g.restore(); }
      else {
        const spec = { kind: ent.kind, shape: ent.t === 's' ? ent.i : 0, color: ent.t === 'c' ? ent.i : 0 };
        const e = enemyAt(1, spec, ent.t === 'b', ent.t === 'b' ? BOSS_IDS[ent.i] : null);
        e.x = 0; e.hid = false; e.hp = e.max = 1; e.id = 1; e.ph = 0;
        const r = 22 * e.size; const k = Math.min(1, 84 / (r * (e.shape === 4 ? 4.4 : 2.6)), 92 / (r * 4));
        g.save(); g.translate(48, 90 + (e.fly ? 80 * k : 0)); g.scale(k, k); g.translate(0, -G); drawEnemy(g, e, 0, colors.ink, true); g.restore();
      }
      if (!seen) {                                                              // 見つけていない敵は、光もぼかしもない真っ黒なシルエット
        const im = g.getImageData(0, 0, 96, 96); const d = im.data;
        for (let i = 0; i < d.length; i += 4) { const on = d[i + 3] > 110; d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = on ? 255 : 0; }
        g.putImageData(im, 0, 0);
      }
    };
    $('dex').addEventListener('click', () => {
      if (!colors) readColors();
      const es = dexEntries(); const got = es.filter((e) => s.dex.includes(e.key)).length;
      let html = ''; let cur = null;
      es.forEach((e, i) => {
        if (e.head !== cur) {
          if (cur) html += '</div>';
          cur = e.head;
          const n = es.filter((x) => x.head === cur && s.dex.includes(x.key)).length; const tot = es.filter((x) => x.head === cur).length;
          html += `<h4>${cur}　${n} / ${tot}</h4><div class="fg-grid">`;
        }
        const sn = s.dex.includes(e.key);
        html += `<div class="fg-cell"><canvas width="96" height="96" data-i="${i}"></canvas><b>${sn ? e.name : '？？？'}</b><small>${sn ? e.note : 'まだ出会っていない'}</small></div>`;
      });
      html += '</div>';
      openInfo(`図鑑　${got} / ${es.length}`, html);
      $('infoB').querySelectorAll('canvas').forEach((cv) => { const e = es[+cv.dataset.i]; thumb(cv, e, s.dex.includes(e.key)); });
    });
    $('ach').addEventListener('click', () => {
      const n = ACH.filter((a) => a[3](s)).length;
      openInfo(`実績　${n} / ${ACH.length}`, ACH.map((a) => `<div class="fg-ach${a[3](s) ? ' on' : ''}"><b>${a[3](s) ? '★' : '☆'} ${a[1]}</b><span>${a[2]}</span></div>`).join(''));
    });
    const CARD_KEY = 'sutalog-game-card';                                           // カードの裏にゲームを出すか
    const cardOn = () => { try { return localStorage.getItem(CARD_KEY) === '1'; } catch (e) { return false; } };
    const cardBtn = () => { const on = cardOn(); $('card').textContent = on ? 'カードから外す' : 'カードに追加'; $('card').setAttribute('aria-pressed', String(on)); };
    cardBtn();
    $('card').addEventListener('click', () => {
      try { if (cardOn()) localStorage.removeItem(CARD_KEY); else localStorage.setItem(CARD_KEY, '1'); } catch (e) { /* 保存できなければそのまま */ }
      cardBtn(); window.dispatchEvent(new Event('fruity-card'));
    });
    $('daily').addEventListener('click', () => {
      const d = dailyEnsure(s, Date.now());
      const rows = d.g.map((g) => `<div class="fg-ach${d.ok.includes(g.id) ? ' on' : ''}"><b>${d.ok.includes(g.id) ? '★' : '☆'} ${dailyText(g)}</b><span>${Math.min(g.n, d.c[g.id] || 0)} / ${g.n}</span></div>`).join('');
      openInfo('今日の課題', `${rows}<p class="fg-note">達成すると、そのときのステージ約3回ぶんのお金がもらえます（日付が変わると新しくなります）。<br>いまのステージのミッション：${missionText(w.mission, s.stage)}（達成でクリアのお金 +50%）　天気：${{ clear: 'はれ', rain: '雨（敵が少し遅い）', thunder: '雷', fog: '霧' }[w.weather]}</p>`);
    });

    // ---- データパネル ----
    const panel = $('panel');
    const copy = async (text, el) => {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { el.select(); try { return document.execCommand('copy'); } catch (e2) { return false; } }
    };
    $('data').addEventListener('click', () => {
      dataOpen = true; panel.hidden = false;
      $('palNames').innerHTML = '';
      s.pals.forEach((k, i) => {
        const inp = document.createElement('input'); inp.maxLength = 8; inp.placeholder = `${N_FRUIT[k]}のお供`; inp.value = s.palNames[i] || '';
        inp.addEventListener('input', () => { s.palNames[i] = inp.value.slice(0, 8); });
        $('palNames').appendChild(inp);
      });
      if (!s.pals.length) $('palNames').textContent = 'お供がいると、ここで名前をつけられます';
      $('share').value = shareCode(s); $('peekOut').textContent = ''; $('bkMsg').textContent = '';
    });
    $('dataClose').addEventListener('click', () => { dataOpen = false; panel.hidden = true; });
    $('copyShare').addEventListener('click', async () => { $('peekOut').textContent = (await copy($('share').value, $('share'))) ? 'コピーしました。' : '選択しました。Ctrl+C でコピーしてください。'; });
    $('peekGo').addEventListener('click', () => {
      const r = readShare($('peek').value);
      $('peekOut').textContent = r ? `★ ${r.rank.text} ／ 最高 ${stageInfo(r.best).text}（#${r.best}） ／ 倒した敵 ${fmt(r.kills)} ／ HP ${fmt(r.hp)} 攻撃 ${fmt(r.atk)} 防御 ${fmt(r.def)} 攻撃速度 +${r.spd}% ／ 遊んだ時間 ${(r.playSec / 3600).toFixed(1)}時間` : '読めません（コードが壊れているか、途中で切れています）';
    });
    $('bkOut').addEventListener('click', async () => {
      save(s); $('bkBox').value = backupCode(s); s.bk = Date.now(); save(s);
      $('bkMsg').textContent = (await copy($('bkBox').value, $('bkBox'))) ? '書き出して、コピーしました。メモなどに貼って、大事にとっておいてください。' : '書き出しました。選択した文字列をコピーしてください。';
    });
    $('bkIn').addEventListener('click', () => {
      const r = readBackup($('bkBox').value);
      if (!r) { $('bkMsg').textContent = '読めません（バックアップの文字列が壊れているか、途中で切れています）'; return; }
      if (!confirm(`いまのデータを、貼ったバックアップ（最高 ${stageInfo(r.best).text}）で置きかえます。\n元には戻せません。よろしいですか？`)) return;
      Object.assign(s, r, { last: Date.now() });
      w = newWorld(s); save(s); ach0 = new Set(ACH.filter((a) => a[3](s)).map((a) => a[0]));
      $('bkMsg').textContent = '読み込みました。'; $('share').value = shareCode(s); refresh();
    });

    // ---- 開いたとき：閉じている間の報酬と、バックアップのお知らせ ----
    {
      const now = Date.now();
      const away = offlineGain(s, now);
      let remind = true;
      try { remind = JSON.parse(localStorage.getItem('sutalog-settings'))?.gameBkOff !== true; } catch (e) { /* 設定がなければ出す */ }
      if (!s.bk) s.bk = now;
      const lines = [];
      if (away && away.money > 0) {
        s.money += away.money;
        const m = Math.floor(away.sec / 60);
        lines.push(`おかえりなさい！ ${m >= 60 ? `${Math.floor(m / 60)}時間` : ''}${m % 60}分ぶんで +${fmt(away.money)} G`);
      }
      if (remind && s.best > 0 && now - s.bk > 30 * 86400000) lines.push('バックアップから1か月たちました。「データ」から書き出せます');
      if (lines.length) banner = { txt: lines.join('\n'), t: 0, long: true };
      dailyEnsure(s, now);
      s.last = now;
    }
    refresh();
    $('close').focus();
    raf = requestAnimationFrame(frame);
  };

  const api = {
    open, isGameWord, close: () => {},
    /** カードの裏に出す一行（遊んだことがなければ null） */
    cardInfo: () => { const s = load(); return { rank: rankOf(s.best, s.god).text, best: s.best, stage: s.stage }; },
    /** 設定ページの「ゲームのデータを消す」 */
    reset: () => { try { localStorage.removeItem(KEY); } catch (e) { /* 消せなければそのまま */ } },
  };
  window.fruityGame = api;
})();
