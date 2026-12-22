// 更新のお知らせ（boot.js）の検査。本物の boot.js を、偽のブラウザで動かす
//   実行: node test-boot.js
const A = require('assert');
const src = require('fs').readFileSync(require('path').join(__dirname, 'boot.js'), 'utf8');
const 動かす = async (いま, 覚え, 返事) => {
  const store = new Map(覚え ? [['sutalog-newver', JSON.stringify(覚え)]] : []);
  const h = { dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {} } };
  let 回数 = 0;
  new Function('document', 'localStorage', 'chrome', 'fetch', 'matchMedia', 'setTimeout', src)(
    { documentElement: h },
    { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    { runtime: { getURL: (x) => x, getManifest: () => ({ version: いま }) } },
    async (url) => { 回数 += 1; A.ok(url.startsWith('https://raw.githubusercontent.com/osiniki/sutalog-fruity/')); if (返事 === null) throw new Error('通信できない'); return { ok: true, json: async () => ({ version: 返事 }) }; },
    () => ({ matches: false }), () => {});
  await new Promise((r) => setImmediate(r));
  return [h.dataset.svNewver, 回数];
};
(async () => {
  const 今 = Date.now();
  A.deepStrictEqual(await 動かす('13.9', null, '13.10'), ['13.10', 1], '13.10 は 13.9 より新しい');
  A.deepStrictEqual(await 動かす('13.7', null, '13.7'), [undefined, 1], '同じ版なら出さない');
  A.deepStrictEqual(await 動かす('13.8', { 版: '13.8', 見た日: 今 }, '13.8'), [undefined, 0], '更新したらすぐ消える。1日1回しか見に行かない');
  A.deepStrictEqual(await 動かす('13.7', { 版: '13.8', 見た日: 今 }, '13.8'), ['13.8', 0], '覚えていれば、通信なしで出る');
  A.deepStrictEqual(await 動かす('13.7', null, '99<b>'), [undefined, 1], '版の形でないものは出さない');
  A.deepStrictEqual(await 動かす('13.7', null, null), [undefined, 1], '通信できなくても転ばない');
  console.log('boot ok');
})().catch((e) => { console.error(e); process.exit(1); });
