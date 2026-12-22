// ページが描かれる前に動く、小さな係。
//
// なぜ要るか: sutalog.css は html に .sv-has-side が付くまで何も当たらない。
// そのクラスを付けるのは sutalog.js で、動くのは「ページが描かれたあと」。
// つまり、その間ずっと**素のスタログが見えてしまう**。
// ここで幕をかけておいて、支度ができたら外す。
//
// 失敗しても困らない作りにしてある:
//   ・この係が動かなければ、幕は出ない（素のまま出るだけ。真っ暗で固まらない）
//   ・本体が動かなくても、8秒で勝手に幕が外れる（CSS側にも同じ保険がある）
try {
  const h = document.documentElement;

  // 1. 配色を先に決める。あとから決めると、一瞬ライトが見えてから暗くなる
  let 配色 = null;
  try { 配色 = localStorage.getItem('sutalog-theme'); } catch (e) { /* 使えなければ後述 */ }
  if (!配色) 配色 = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  h.dataset.svTheme = 配色;

  // 2. ロゴの置き場所を教える。
  //    sutalog.css の中に url("rogo.png") と相対で書くと、**ページ側のURL**として
  //    扱われてしまう（world: MAIN のため）。こちらは既定の世界なので
  //    chrome.runtime が使える。ここで本当のURLを作って、CSS変数で渡す
  try {
    h.style.setProperty('--sv-logo-url', `url("${chrome.runtime.getURL('rogo.png')}")`);
  } catch (e) { /* 使えなければ、ロゴは出ないだけ */ }

  // 2.2. いま入れている版を渡す（設定欄に出す）
  try { h.dataset.svVer = chrome.runtime.getManifest().version; } catch (e) { /* 出ないだけ */ }

  // 2.5. 新しい版が出ていないか、1日に一度だけ見に行く。
  //      ★ ここ（既定の世界）でやる。sutalog.js は world: MAIN なので、
  //        ページ側の CSP に引っかかる恐れがある。こちらは縛られない。
  //      raw.githubusercontent.com は Access-Control-Allow-Origin: * を返すので、
  //      ただの GET なら manifest に許可を足さなくても通る。
  //      結果は <html data-sv-newver="9.0"> で本体に渡す（--sv-logo-url と同じ手）。
  //
  //   空にすると、見に行かなくなる
  const 更新を見る先 = 'https://raw.githubusercontent.com/osiniki/sutalog-fruity/main/manifest.json';

  try {
    const 鍵 = 'sutalog-newver';
    const 覚え = JSON.parse(localStorage.getItem(鍵) || 'null');
    const いま = chrome.runtime.getManifest().version;
    // 大きいほうが新しい。1.10 が 1.9 より新しくなるように、数で比べる
    const 新しいか = (あちら, こちら) => {
      const a = String(あちら).split('.').map(Number);
      const b = String(こちら).split('.').map(Number);
      for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
        const x = a[i] || 0;
        const y = b[i] || 0;
        if (x !== y) return x > y;
      }
      return false;
    };
    // 前に見つけていれば、まずそれを出す（毎回取りに行かなくても出る）。
    // いまの版と比べる。比べないと、更新したあとも1日「新しい版があります」と出続ける
    if (覚え?.版 && 新しいか(覚え.版, いま)) h.dataset.svNewver = 覚え.版;

    const 一日 = 24 * 60 * 60 * 1000;
    if (更新を見る先 && (!覚え || Date.now() - (覚え.見た日 || 0) > 一日)) {
      fetch(更新を見る先, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const 版 = j?.version;
          const 出す = /^\d+(\.\d+)*$/.test(版) && 新しいか(版, いま) ? 版 : null;
          localStorage.setItem(鍵, JSON.stringify({ 版: 出す, 見た日: Date.now() }));
          if (出す) h.dataset.svNewver = 出す;
          else delete h.dataset.svNewver;
        })
        .catch(() => { /* 取れなければ、何も出さないだけ */ });
    }
  } catch (e) { /* 何かあれば、知らせないだけ */ }

  // 3. 幕をかける
  h.classList.add('sv-booting');

  // 4. 保険。本体が動かなくても、置き去りにしない
  setTimeout(() => h.classList.remove('sv-booting'), 8000);
} catch (e) { /* 何かあれば、幕なしで普通に始める */ }
