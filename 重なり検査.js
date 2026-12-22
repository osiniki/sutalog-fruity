// 後ろの規則が、前の規則の position を潰していないか。
// ★ v10.2〜10.3 で二度やった:
//   3248行の `.sv-card { position: relative }` が 295行の `position: fixed` を潰し、
//   カードが本文の下に落ちた。`.sv-card > *` が `.sv-card-x` の absolute を潰し、
//   ×が左上に落ちた。どちらも「同じ重みで、後ろにある」ことに気づかなかった。
const fs = require('fs');
// ★ 注釈に { } が入っているので、先に落とす（これを忘れて選択子を取り違えた）
const css = fs.readFileSync('sutalog.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// 「この選択子は、最後にこの position であってほしい」
const 期待 = { '.sv-card': 'fixed', '.sv-card-x': 'absolute', '.sv-card-turn': 'absolute' };

const 見つけた = {};
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const 選択子たち = m[1].split(',').map((x) => x.trim());
  const pos = m[2].match(/(?:^|[;\s])position:\s*([a-z-]+)/);
  if (!pos) continue;
  for (const 名 of Object.keys(期待)) {
    // ちょうどその選択子そのもの（子や擬似を伴わないもの）だけを見る
    if (選択子たち.includes(名)) 見つけた[名] = pos[1];
  }
}

let だめ = 0;
for (const [名, ほしい] of Object.entries(期待)) {
  const 実際 = 見つけた[名];
  if (実際 !== ほしい) { console.error(`${名} の position が最後に ${実際} になっている（${ほしい} のはず）`); だめ++; }
}
if (だめ) process.exit(1);
console.log('重なり OK');
