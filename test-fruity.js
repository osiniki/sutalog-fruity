// fruity のうち、画面がいらない部分だけを sutalog.js **本体から切り出して**動かす。
// コピーではなく本物を読むので、本体を直せばこのテストも一緒に変わる。
//   実行: node test-fruity.js
const assert = require('assert');
const fs = require('fs');

const src = fs.readFileSync(require('path').join(__dirname, 'sutalog.js'), 'utf8');
/** 「const 名前 = 」から、同じ字下がりの「};」までを切り出す */
const 切り出す = (名前) => {
  const i = src.indexOf(`  const ${名前} = `);
  assert.ok(i >= 0, `${名前} が見つからない`);
  const j = src.indexOf('\n  };', i);
  assert.ok(j > i, `${名前} の終わりが見つからない`);
  return src.slice(i, j + 5);
};

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { if (v.length > 50) throw new Error('いっぱい'); store.set(k, v); },
  removeItem: (k) => store.delete(k),
};
const console2 = { warn() {} };
const 作る = (名前) => new Function('localStorage', 'console',
  `${切り出す(名前)}\n  return ${名前};`)(localStorage, console2);

const 保存を読む = 作る('保存を読む');
const 保存を書く = 作る('保存を書く');
const 閉じるを積む = (() => {
  const f = new Function(`const 開いているもの = [];\n${切り出す('閉じるを積む')}\n  return { 開いているもの, 閉じるを積む };`);
  return f();
})();

// --- el() の3つ目はHTMLになる。変数を渡すなら esc() か、自分で組んだ '<…' の文字だけ ---
{
  const 生 = [...src.matchAll(/\bel\('[a-z]+', '[^']*', ([^'"`\s][^\n]*)/g)].map((m) => m[1]).filter((x) => !/^(esc|svg)\(/.test(x));
  assert.deepStrictEqual(生.filter((x) => !x.startsWith("[['day', '日']")), [], 'esc していない値を el() に渡している');
}

// --- 学校のアドレスだけを通す ---
{
  const 見る = 作る('学校のメールか');
  const doc = (v) => ({ querySelector: () => (v === null ? null : { value: v }) });
  for (const v of ['n1@gn.iwasaki.ac.jp', ' A.b@GN.iwasaki.ac.jp ']) assert.strictEqual(見る(doc(v)), true, v);
  for (const v of ['', 'a@gmail.com', 'a@iwasaki.ac.jp', 'a@gn.iwasaki.ac.jp.example.com', 'a@evil-gn.iwasaki.ac.jp', 'a@gnXiwasaki.ac.jp', '@gn.iwasaki.ac.jp', 'a@b@gn.iwasaki.ac.jp']) assert.strictEqual(見る(doc(v)), false, v);
  assert.strictEqual(見る(doc(null)), null, '欄が無ければ、分からない');
}

// --- 保存を読む ---
assert.strictEqual(保存を読む('なにもない'), null, '無い鍵は null');
store.set('こわれ', '{ばかな');
assert.strictEqual(保存を読む('こわれ'), null, '壊れた JSON は null');
assert.strictEqual(store.has('こわれ'), false, '壊れた保存は捨てる');
store.set('かず', '42');
assert.strictEqual(保存を読む('かず'), null, '物でないものは捨てる（形が違う）');
store.set('まとも', '{"a":1}');
assert.deepStrictEqual(保存を読む('まとも'), { a: 1 }, 'まともな中身は読める');

// --- 保存を書く ---
assert.strictEqual(保存を書く('み', { a: 1 }), true, '書けたら true');
assert.strictEqual(保存を書く('で', { 長い: 'x'.repeat(100) }), false, 'いっぱいなら false（転ばない）');

// --- 閉じるを積む：Esc は手前のものから。カードは奥 ---
{
  const { 開いているもの, 閉じるを積む: 積む } = 閉じるを積む;
  const 順 = [];
  const 外すカード = 積む(() => 順.push('カード'), true);   // 奥
  const 外すパネル = 積む(() => 順.push('パネル'));         // 手前
  開いているもの[開いているもの.length - 1]();
  assert.deepStrictEqual(順, ['パネル'], 'Esc は手前のパネルから閉じる');
  外すパネル();
  開いているもの[開いているもの.length - 1]();
  assert.deepStrictEqual(順, ['パネル', 'カード'], '次の Esc でカード');
  外すカード();
  assert.strictEqual(開いているもの.length, 0, '外したら積みは空');
}

// ★ v10.2 で、読み込んだ瞬間に落ちるコードを出してしまった（const の順番の誤り）。
//   node --check は構文しか見ないので素通りした。実際に走らせる。
require('child_process').execFileSync(process.execPath, ['読み込み検査.js'], { stdio: 'inherit' });
require('child_process').execFileSync(process.execPath, ['重なり検査.js'], { stdio: 'inherit' });
require('child_process').execFileSync(process.execPath, ['test-game.js'], { stdio: 'inherit' });

console.log('ぜんぶ通った');
