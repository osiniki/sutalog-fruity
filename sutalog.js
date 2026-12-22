// スタログ 見張り
//
// 構成メモ.md のとおり、2つの速さに分けて作る。
//   カード（毎コマ）  … いまのコマ、出席確認、授業ページへのリンク
//   サイドバー（たまに）… ダイジェスト、出席率。スタログ本来のメニューもここに移す
//
// world: MAIN で動かすこと。出席を打つのに、ページ側の checkAttendEntry() を呼ぶため。

(() => {
  'use strict';
  if (window.__sutalogWatcher) return;
  window.__sutalogWatcher = true;

  // ---- 調整するところ ----
  const PERIODS = ['09:00', '10:00', '11:00', '12:40', '13:40', '14:40', '15:40'];  // 各時限の開始
  const LENGTH_MIN = 50;              // 1コマの長さ
  // ★ 教材・ダイジェストの画面を開いているあいだは、**ほかのタブも見張りを休む**。
  //   受講中のセッションに、こちらの通信が割り込むと
  //   「複数のタブ・ブラウザでの受講はできません [5104]」が出る恐れがある。
  //   localStorage は同じサイトのタブで共有されるので、受講中のタブが印を置き、
  //   見張りはそれを見て黙る。印は20秒ごとに更新し、60秒古ければ無いものとする
  //   （タブを強制終了しても、印が残りっぱなしにならない）
  const LESSON_KEY = 'sutalog-lesson-at';
  const 受講中か = () => Date.now() - (Number(localStorage.getItem(LESSON_KEY)) || 0) < 60000;
  const MIN_RATE = 75;                // 出席率がこれを下回ると超過
  // ダイジェストの呼び方は科目ごとに違う。実際に調べたら3通りあった:
  //   ものづくり入門      (D)01【解答欄】ダイジェスト   ※(H)は補講用
  //   プログラミング実習   第01回ダイジェスト / ダイジェスト
  //   ロジカルライティング 【確認問題】…           ※これは復習なので含めない
  const DIGEST = /ダイジェスト|^\(D\)/;
  const MAKEUP = /補講|^\(H\)/;        // 補講用ダイジェスト
  // 授業の回ではないもの。ここに入るダイジェストは「毎回のやつ」ではないので外す
  // （実データに「【復習用】ダイジェスト問題」「再試験対策」「単位認定試験対策」があった）
  const NOT_A_LESSON = /復習|再試験|試験対策/;
  // ダイジェストは60%以上で合格。足りないときは、補講用を100%にする決まり
  const PASS_DIGEST = 60;
  const PASS_MAKEUP = 100;

  const LABELS = ['出席', '欠席', '公欠', '遅刻', '早退'];
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };

  const periodTime = (day, period) => {
    const [h, m] = PERIODS[period - 1].split(':').map(Number);
    const start = new Date(day); start.setHours(h, m, 0, 0);
    return { start, end: new Date(start.getTime() + LENGTH_MIN * 60000) };
  };

  const post = (body) =>
    fetch('/lms/', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body,
    }).then((r) => {
      // ★ r.ok を見ないと、500 もログイン画面のHTMLも「本文が取れた」ことになる。
      //    中身を読むと0件になり、「やることなし」と区別がつかなくなる
      if (!r.ok) throw new Error(`POST ${r.status}`);
      return r.text();
    });

  // ================= 取りこぼしを数える =================
  // 通信が落ちても空の配列を返していたので、失敗が「やることなし」に見えていた。
  // 失敗の回数を数えて、画面で「読み込めなかった」と言えるようにする
  let 取りこぼし = 0;
  /** catch に渡す。数えたうえで、もどり値（空の配列など）を返す */
  const 落ちた = (もどり) => (e) => { 取りこぼし += 1; console.warn('[fruity] 取りこぼし', e); return もどり; };
  /** 集計ごとの取りこぼし数。画面はこれを見て「読み込めなかった」と出す */
  const 失敗数 = { rate: 0, digest: 0, todo: 0 };

  // ================= 保存の読み書き =================
  // localStorage は、別のタブや古い版、拡張機能の入れ直しで**壊れた中身**が残ることがある。
  // 素の JSON.parse だと、そこで例外が飛んで拡張機能ごと止まる（画面が真っさらになる）。
  // 壊れていたら捨てて、無かったことにする
  /** @returns 中身、または null */
  const 保存を読む = (key) => {
    let text = null;
    try { text = localStorage.getItem(key); } catch (e) { return null; }   // 保存が使えない設定もある
    if (!text) return null;
    try {
      const v = JSON.parse(text);
      return (v && typeof v === 'object') ? v : null;   // 数字や文字が入っていたら、形が違うので捨てる
    } catch (e) {
      console.warn('[fruity] 壊れた保存を捨てた:', key, e);
      try { localStorage.removeItem(key); } catch (e2) { /* 消せなくても、読まなければよい */ }
      return null;
    }
  };

  /** 保存する。いっぱい・使えない設定でも、転ばずに諦める */
  const 保存を書く = (key, 値) => {
    try { localStorage.setItem(key, typeof 値 === 'string' ? 値 : JSON.stringify(値)); return true; }
    catch (e) { console.warn('[fruity] 保存できなかった:', key, e); return false; }
  };

  // ================= 拡張機能の設定 =================
  // スタログの「設定」ページに出す欄で変える。このブラウザの localStorage にだけ保存する
  const SETTINGS_KEY = 'sutalog-settings';
  const 項目たち = { digest: 'ダイジェスト', todo: '未提出', rate: '出席率', news: 'お知らせ' };
  const 拡張設定 = (() => {
    const s = 保存を読む(SETTINGS_KEY) || {};
    const n = Math.round(Number(s.watch));
    return {
      calm: s.calm === true,                                   // 動きを止める
      gameBkOff: s.gameBkOff === true,                         // ゲームのバックアップのお知らせを出さない
      gameOff: s.gameOff === true,                             // ミニゲームの入口を出さない
      cardOff: s.cardOff === true,                             // 今日のコマのカードを出さない
      watch: n >= 1 && n <= 30 ? n : 3,                        // 見張りの間隔（分）
      paging: Number.isInteger(s.paging) && s.paging >= 0 && s.paging <= 50 ? s.paging : 6,   // 1ページの回の数（0=分けない）
      hide: Array.isArray(s.hide) ? s.hide.filter((k) => k in 項目たち) : [],   // 隠すサイドバー項目
    };
  })();
  const 拡張設定を保存 = () => 保存を書く(SETTINGS_KEY, 拡張設定);
  document.documentElement.classList.toggle('sv-calm', 拡張設定.calm);
  document.documentElement.classList.toggle('sv-no-card', 拡張設定.cardOff);
  const WATCH_MS = 拡張設定.watch * 60 * 1000;     // 出席確認を見に行く間隔
  const 項目を隠す = () => {
    for (const k of Object.keys(項目たち)) {
      side.querySelector(`[data-open="${k}"]`)?.classList.toggle('sv-hidden-item', 拡張設定.hide.includes(k));
    }
  };

  // ================= 時間割 =================
  // トップページは時間割を後から読み込むので、ページの中身は当てにせず同じAPIを自分で叩く。
  // こうすると授業のページにいてもカードを出せる。
  const mondayOf = (d) => {
    const m = new Date(d);
    m.setHours(0, 0, 0, 0);
    m.setDate(m.getDate() - ((m.getDay() + 6) % 7));   // 日曜(0)は週の最後
    return m;
  };

  const parseWeek = (html, monday) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const cells = [...doc.querySelectorAll('td.top-timetable-table-td')];
    const cols = 7;
    const out = [];
    for (let col = 0; col < cols; col++) {
      let carry = null;   // 「〃」は直前のコマの続き
      for (let row = 0; row * cols + col < cells.length; row++) {
        const sec = cells[row * cols + col]?.querySelector('section');
        if (!sec) { carry = null; continue; }
        const a = sec.querySelector('a[href*="/lms/class/"]');
        const id = a?.getAttribute('href').match(/\/lms\/class\/(\d+)/)?.[1];
        if (id) {
          carry = {
            classId: id,
            name: a.textContent.replace(/\s+/g, ' ').trim(),
            room: (sec.querySelector('.text-center')?.textContent || '').replace(/\s+|教室：/g, ''),
          };
        }
        if (!carry) continue;
        const day = new Date(monday);
        day.setDate(day.getDate() + col);
        out.push({ ...carry, period: row + 1, day, label: sec.textContent.match(/\[(出席|欠席|公欠|遅刻|早退)\]/)?.[1] || null });
      }
    }
    return out;
  };

  const fetchWeek = (monday) =>
    fetch(`/portal/lmsinc/getScheduleCalendar.php?startDate=${ymd(monday)}`, { credentials: 'same-origin' })
      .then((r) => { if (!r.ok) throw new Error(`時間割 ${r.status}`); return r.text(); })
      .then((html) => parseWeek(html, monday));

  const fetchToday = async () => {
    const today = ymd(new Date());
    return (await fetchWeek(mondayOf(new Date())).catch(落ちた([]))).filter((s) => ymd(s.day) === today);
  };

  // ================= 出席率 =================
  const RATE_KEY = 'sutalog-rate-v3';   // 数え方や中身を変えたら名前も変える（古い結果を使わないように）

  const schoolYearMondays = () => {
    const now = new Date();
    const year = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
    const out = [];
    for (const d = mondayOf(new Date(year, 3, 1)); d < new Date(year + 1, 3, 1); d.setDate(d.getDate() + 7)) out.push(new Date(d));
    return out;
  };

  // 年度ぶんの集計は52週ぶんの通信になる。回線が細いと重いので、
  //   ・トップページでだけ走らせる（授業中に開く授業のページでは走らせない）
  //   ・ページの読み込みが落ち着いてから始める
  //   ・同時に取りに行くのは3本まで
  const トップページか = () => location.pathname.replace(/\/+$/, '') === '/lms';
  const 落ち着くまで待つ = () => new Promise((ok) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(ok, { timeout: 5000 });
    else setTimeout(ok, 3000);
  });

  let ratesPromise = null;
  const attendanceRates = (強制) => {
    if (ratesPromise) return ratesPromise;
    const saved = 保存を読む(RATE_KEY);
    if (saved && saved.date === ymd(new Date())) return Promise.resolve(saved.stat);
    // 授業のページでは集計しない。前に集めた結果をそのまま使う（古くても出る）。
    // ここは覚えない。覚えると、あとでサイドバーから開いても古いまま返ってしまう
    if (!強制 && !トップページか()) return Promise.resolve(saved?.stat || {});
    return (ratesPromise = (async () => {
      await 落ち着くまで待つ();
      const 始め = 取りこぼし;

    const mondays = schoolYearMondays();
    const weeks = new Array(mondays.length);
    let next = 0;
    const worker = async () => {
      while (next < mondays.length) {
        const i = next; next += 1;
        weeks[i] = await fetchWeek(mondays[i]).catch(落ちた([]));
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));

    const stat = {};
    // 「月」の画面のために、日ごとの中身もついでに残しておく。
    // 1年ぶんの時間割はここでもう取ってあるので、残せば月表示に通信がいらない
    const days = {};
    for (const week of weeks) {
      for (const slot of week) {
        const rec = stat[slot.classId] || (stat[slot.classId] = { id: slot.classId, name: slot.name, total: 0, 出席: 0, 欠席: 0 });
        rec.total += 1;                                        // 年度の総コマ数（まだ先の回も含む）
        if (slot.label === '出席' || slot.label === '公欠') rec.出席 += 1;   // 公欠は休んだ扱いにしない
        else if (slot.label) rec.欠席 += 1;                     // 欠席・遅刻・早退

        const 日 = ymd(slot.day);
        (days[日] || (days[日] = [])).push([slot.period, slot.name, slot.label || '']);
      }
    }
    for (const 並び of Object.values(days)) 並び.sort((a, b) => a[0] - b[0]);
    for (const rec of Object.values(stat)) {
      // ★ 分母の決め方。学校の公式の数え方が分かったら、ここだけ直す。
      //    出欠が記録されたコマだけを分母にする（先の回を入れると年度の初めほど低く出る）
      const 記録あり = rec.出席 + rec.欠席;
      rec.rate = 記録あり ? Math.round((rec.出席 / 記録あり) * 1000) / 10 : null;
      rec.余裕 = Math.floor(rec.total * (1 - MIN_RATE / 100)) - rec.欠席;   // 75%を切るまで、あと何回
    }
    // 空っぽの結果は保存しない。保存すると「今日はもう集計済み」と見なされて、
    // その日いっぱい出席率が出なくなる（実際に一度そうなった）
    失敗数.rate = 取りこぼし - 始め;
    // 取りこぼした週があるなら、その結果は本物ではない。保存すると
    // 「今日はもう集計済み」と見なされて、一日じゅう欠けたまま出続ける
    if (Object.keys(stat).length && !失敗数.rate) {
      保存を書く(RATE_KEY, { date: ymd(new Date()), stat, days });
    } else {
      ratesPromise = null;                 // 次に呼ばれたら、もう一度やり直す
    }
      日ごと = days;
      return stat;
    })());
  };

  /** 「月」の画面が使う、日ごとの中身。集計のついでに貯まる */
  let 日ごと = 保存を読む(RATE_KEY)?.days || null;
  const 日ごとを取る = async () => {
    if (!日ごと) { await attendanceRates().catch(() => {}); }
    return 日ごと || {};
  };

  // ================= 出席確認 =================
  // glexa_modal_entry_form は is_accepted だけを返す。実データで確かめたところ、
  // まだ始まっていないコマも 1 を返したので、1 は「出席済み」ではなく「いま受付中ではない」。
  // 打ってあるかどうかは時間割のラベルで見る。
  const 受付中か = async (classId) => {
    const text = await post(`class_id=${classId}&is_ajax=1&action=glexa_modal_entry_form`).catch(() => '');
    try { return String(JSON.parse(text).data?.is_accepted) !== '1'; } catch { return false; }
  };

  // ================= 教材・ダイジェスト =================
  // 成績一覧の列（スタログの見出しから確かめた）
  //   0 ディレクトリ / 1 教材名 / 2 必須 / 3 得点 / 4 最後まで解答 / 5 完了 / 6 解答回数 …
  // ただし**点が付いている行は13列**になり、得点のあとに「/満点」「率」が割り込む。
  // 列番号を決め打ちにせず、13列かどうかで数え直すこと
  const 教材一覧 = async (classId) => {
    const doc = new DOMParser().parseFromString(
      await post(`class_id=${classId}&directory_id=&action=glexa_ajax_class_grade_list`).catch(落ちた('')), 'text/html');
    const out = [];
    for (const tr of doc.querySelectorAll('tbody tr')) {
      const cell = [...tr.cells];
      const n = cell.length;
      if (n < 4) continue;
      const 文字 = (i) => cell[i]?.textContent.replace(/\s+/g, ' ').trim() || '';
      const 印 = (i) => /point_check/.test(cell[i]?.innerHTML || '');   // チェックの絵が入っていれば「あり」
      const 得点 = 文字(3);
      out.push({
        dir: 文字(0),
        name: 文字(1),
        // ★ ここの <a> は /lms/plugin/quiz/result/〈数〉/ で、**結果の画面**しか指していない。
        //    「受講のところ」はこの表からは取れない。授業のページの左のディレクトリを
        //    開いて初めて出てくるので、行き先は持たず、あとで回の名前で開く
        必須: 印(2),
        得点,                                   // '--' なら点が付いていない
        率: n === 13 ? 文字(5) : '--',           // 率は13列のときだけある
        解答済: 印(n === 13 ? 6 : 4) || 得点 !== '--',   // 「最後まで解答」か、点が付いていれば手は付けた
      });
    }
    return out;
  };

  // ================= 成績一覧に載らない回を、点数から確かめ直す =================
  // ★ ここは実測で分かったこと。成績一覧（glexa_ajax_class_grade_list）は、
  //   **やり終えた補講の行を落とすことがある**。アルゴリズム基礎の第2回では、
  //   受講の画面に「(H)【ダイジェスト補講】第2回解答欄 100% 完了」と出ているのに、
  //   成績一覧には (D) の行しか無かった（補講4件のうち、載っていたのは未着手の4件だけ）。
  //   そのせいで「補講で満点を取ってある」と判断できず、やるべき扱いのまま出ていた。
  //   実際、6件のうち3件がこれだった。
  //
  //   点数そのものは、回（ディレクトリ）を指定すれば別の口から取れる:
  //     POST /portal/lmsinc/getGlexaDBUtil.php?type=quizscoresbydirectoryid  {"dId":"〈回のID〉"}
  //       → {rows:[{title, maxpoint, fullPoint}, …]}
  //   回のIDは、授業のディレクトリ（glexa_ajax_class_directory_list）の
  //   li[directory_id] から、回の名前で引く。
  //
  //   出す候補だけ確かめるので、通信は数件で済む。
  const ならして比べる = (t) => t.replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');

  /** 授業の回いちらん。{ならした回の名前: 回のID} */
  const 回のIDたち = async (classId) => {
    const html = await post(`class_id=${classId}&is_ajax=1&action=glexa_ajax_class_directory_list`).catch(落ちた(''));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const 表 = {};
    for (const li of doc.querySelectorAll('li[directory_id]')) {
      const 名 = li.querySelector('b.x-directory-name, a.a-open-contents')?.textContent;
      if (名) 表[ならして比べる(名)] = li.getAttribute('directory_id');
    }
    return 表;
  };

  /** その回の、ダイジェストと補講の率（0〜100、無ければ null） */
  const 回の点 = async (dId) => {
    const j = await fetch('/portal/lmsinc/getGlexaDBUtil.php?type=quizscoresbydirectoryid', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dId: String(dId) }),
    }).then((r) => { if (!r.ok) throw new Error(`点 ${r.status}`); return r.json(); }).catch(落ちた(null));
    const rows = j?.rows;
    if (!Array.isArray(rows)) return null;
    const 率 = (r) => {
      const 満 = Number(r?.fullPoint);
      if (!r || !Number.isFinite(満) || 満 <= 0) return null;
      return Math.round((Number(r.maxpoint) / 満) * 100);
    };
    return {
      本体: 率(rows.find((r) => DIGEST.test(r.title) && !MAKEUP.test(r.title))),
      補講: 率(rows.find((r) => MAKEUP.test(r.title))),
    };
  };

  /** 候補を点数で確かめ直して、もう済んでいるものを落とす */
  const 点で確かめる = async (list) => {
    const 木 = new Map();
    const 残る = [];
    for (const d of list) {
      try {
        if (!木.has(d.id)) 木.set(d.id, await 回のIDたち(d.id));
        const 表 = 木.get(d.id);
        const 段 = d.回.split('>').map((x) => ならして比べる(x.trim())).filter(Boolean);
        // 入れ子なら、いちばん内側の回を見る。無ければ外側で探す
        const 鍵 = Object.keys(表).find((k) => k.startsWith(段[段.length - 1]))
                || Object.keys(表).find((k) => k.startsWith(段[0]));
        if (!鍵) { 残る.push(d); continue; }        // 見つからなければ、落とさない（消しすぎない）
        const 点 = await 回の点(表[鍵]);
        if (!点) { 残る.push(d); continue; }        // 取れなければ、落とさない
        if (点.本体 !== null && 点.本体 >= PASS_DIGEST) continue;
        if (点.補講 !== null && 点.補講 >= PASS_MAKEUP) continue;
        // 率も、成績一覧より新しいこちらに合わせる
        if (点.本体 !== null) d.率 = 点.本体;
        d.要補講 = 点.本体 !== null && 点.本体 < PASS_DIGEST && 点.補講 !== null;
        残る.push(d);
      } catch (e) {
        残る.push(d);                               // 何かあっても、消すより出すほう
      }
    }
    return 残る;
  };

  // v6 … 補講を点数で確かめ直す前に作った保存は、確かめていないぶん多く出る。
  //      鍵を上げて捨てさせる（上げないと、直しても古い一覧が出たまま）
  const DIGEST_KEY = 'sutalog-digest-v6';   // 結果画面への行き先をやめたので v5
  let digestPromise = null;

  /** 1科目ぶん。回ごとに「本体のダイジェスト」と「補講用」をまとめて、やるべきものだけ返す */
  const 残っている回 = (rows, 科目, id) => {
    const 回ごと = {};
    for (const m of rows) {
      if (!DIGEST.test(m.name) && !MAKEUP.test(m.name)) continue;
      const g = 回ごと[m.dir] || (回ごと[m.dir] = { 回: m.dir, 本体: null, 補講: null });
      // 「(H)…補講用」は補講。それ以外のダイジェストが本体
      if (MAKEUP.test(m.name)) g.補講 = m; else g.本体 = m;
    }
    const 率 = (m) => {
      if (!m) return null;
      const n = parseFloat(m.率);
      return Number.isFinite(n) ? n : null;     // 「--」はまだ手を付けていない
    };
    const out = [];
    for (const g of Object.values(回ごと)) {
      if (!g.本体) continue;                     // 補講だけの回は、本体が無いので対象外
      if (NOT_A_LESSON.test(g.回)) continue;     // 復習用・再試験は毎回のダイジェストではない
      const d = 率(g.本体);
      if (d !== null && d >= PASS_DIGEST) continue;              // 合格。何もしなくていい
      const h = 率(g.補講);
      if (h !== null && h >= PASS_MAKEUP) continue;              // 補講で満点を取ってある
      // 手を付けていなければ本体へ、途中まで来ていれば補講へ（そちらを満点にする必要がある）
      const 行き先 = d === null ? g.本体 : (g.補講 || g.本体);
      out.push({
        科目, id, 回: g.回,
        name: 行き先.name,
        先: 行き先.先,
        率: d,                                  // null なら未着手
        状態: d === null ? '未着手' : `${d}% → 補講で100%が必要`,
        要補講: d !== null,
      });
    }
    return out;
  };

  /** 全科目ぶん。重いので30分覚えておく */
  const やるべきダイジェスト = (強制) => {
    if (digestPromise) return digestPromise;
    const saved = 保存を読む(DIGEST_KEY);
    if (saved && saved.date === ymd(new Date())) return Promise.resolve(saved.list);
    // 24科目ぶんの通信になるので、出席率と同じ扱い。
    // 授業のページでは集めない（サイドバーから開かれたときは 強制＝true で必ず集める）。
    // 出席率と同じで、集めなかったときは覚えない
    if (!強制 && !トップページか()) return Promise.resolve(saved?.list || []);
    return (digestPromise = (async () => {
      await 落ち着くまで待つ();
      const 始め = 取りこぼし;

    // 鍵が科目ID。rec.id に頼ると、古い保存を読んだときに空振りする
    const classes = Object.entries(await attendanceRates(強制)).map(([id, rec]) => ({ id, name: rec.name }));
    const list = [];
    let next = 0;
    const worker = async () => {
      while (next < classes.length) {
        const c = classes[next]; next += 1;
        list.push(...残っている回(await 教材一覧(c.id), c.name, c.id));
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    // 成績一覧が補講の行を落とすことがあるので、出す前に点数で確かめ直す
    const 確かめた = await 点で確かめる(list);
    list.length = 0;
    list.push(...確かめた);
    失敗数.digest = 取りこぼし - 始め;
    if (失敗数.digest) digestPromise = null;              // 欠けた結果は覚えない
    else 保存を書く(DIGEST_KEY, { date: ymd(new Date()), list });
      return list;
    })());
  };

  // ================= 未提出 =================
  // 「出し忘れている課題はないか」を週1回見るためのもの。
  //
  // ★ 分かったこと: 必須の印はほぼ全部に付いていて、ほとんど絞れない。
  //   未提出はとても多く出た。これは出し忘れではなく、**もともとやらない教材**
  //   （紙でやる演習、授業内で終わるもの）が混ざっているため。
  //   データからは「出し忘れ」と「もともとやらない」を見分けられない。
  //   なので絞り込みすぎず、**新しい順に並べて上から見る**形にした。
  //   今週の授業のぶんが上に来るので、そこだけ見れば出し忘れに気づける。
  const 未提出除外 = /補講|^\(H\)|復習|再試験|試験対策|練習モード|アンケート/;
  const 近い日数 = 14;

  /** 回の名前から日付を全部拾う。「12/14(月)」「12月15日」「T:2/3(火) B:12/10(木)」のように
      1つの回に複数書いてあることがある（クラスが分かれている科目） */
  const 回の日付 = (文字) => {
    const 今 = new Date();
    const 年度 = 今.getMonth() + 1 >= 4 ? 今.getFullYear() : 今.getFullYear() - 1;
    const 一覧 = [];
    for (const m of 文字.matchAll(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/g)) {
      const 月 = Number(m[1]), 日 = Number(m[2]);
      if (月 < 1 || 月 > 12 || 日 < 1 || 日 > 31) continue;
      // 4月〜3月が1年度。1〜3月は次の年になる
      一覧.push(new Date(月 >= 4 ? 年度 : 年度 + 1, 月 - 1, 日));
    }
    return 一覧;
  };

  /** どれか1つでも今日の前後2週間なら「近い」。
      「T:2/3 B:12/10」のように遠い日付と近い日付が並ぶことがあるので、全部見る */
  const 近いか = (文字) => 回の日付(文字)
    .some((d) => Math.abs(d - new Date()) / 86400000 <= 近い日数);
  // 保存の中身を変えたら名前も変える。今日ぶんの古い保存が残っていると、
  // 「近い」の欄が無いまま返ってきて、バッジも印も出なくなる（出席率で一度やった失敗）
  const TODO_KEY = 'sutalog-todo-v2';
  let todoPromise = null;

  const 未提出 = (強制) => {
    if (todoPromise) return todoPromise;
    const saved = 保存を読む(TODO_KEY);
    if (saved && saved.date === ymd(new Date())) return Promise.resolve(saved.list);
    if (!強制 && !トップページか()) return Promise.resolve(saved?.list || []);
    return (todoPromise = (async () => {
      await 落ち着くまで待つ();
      const 始め = 取りこぼし;
      const classes = Object.entries(await attendanceRates(強制)).map(([id, rec]) => ({ id, name: rec.name }));
      const list = [];
      let next = 0;
      const worker = async () => {
        while (next < classes.length) {
          const c = classes[next]; next += 1;
          const 教材 = await 教材一覧(c.id);
          // 成績一覧は古い回から並んでいる。新しいものを上に出したいので、後ろから見る
          教材.reverse().forEach((m, 順) => {
            if (!m.必須 || m.解答済) return;
            if (未提出除外.test(m.name) || 未提出除外.test(m.dir)) return;
            list.push({ 科目: c.name, id: c.id, 回: m.dir, name: m.name, 新しさ: 順, 近い: 近いか(m.dir) });
          });
        }
      };
      await Promise.all(Array.from({ length: 3 }, worker));
      // 日付が近いものを先頭に。そのあとは各科目の新しいものから順に混ぜる
      list.sort((a, b) => (b.近い - a.近い) || (a.新しさ - b.新しさ));
      失敗数.todo = 取りこぼし - 始め;
      if (失敗数.todo) todoPromise = null;                 // 欠けた結果は覚えない
      else 保存を書く(TODO_KEY, { date: ymd(new Date()), list });
      return list;
    })());
  };

  // ================= カード（毎コマ見るもの） =================
  const card = el('section', 'sv-card');
  card.hidden = true;
  const 残り分 = (end) => Math.max(0, Math.round((end - Date.now()) / 60000));

  // カードも×・Escで閉じられるようにする。ほかのものと同じ閉じ方にそろえた。
  // 閉じたのはこの読み込みのあいだだけ。次に開くと、また出る
  let カードを外す = null;
  const カードを閉じる = () => {
    カードを外す?.(); カードを外す = null;
    card.hidden = true;
  };
  /** カードを出し直したら、Escの積みも入れ直す（二重に積まない） */
  const カードを積み直す = () => {
    カードを外す?.();
    カードを外す = 閉じるを積む(カードを閉じる, true);   // いちばん奥。Esc は手前のものから
  };

  const findNow = (today) => {
    const now = Date.now();
    const slots = today.map((s) => ({ ...s, ...periodTime(s.day, s.period) })).sort((a, b) => a.start - b.start);
    const current = slots.find((s) => now >= s.start && now < s.end);
    if (current) return { slot: current, 進行中: true };
    const next = slots.find((s) => s.start > now);
    return next ? { slot: next, 進行中: false } : null;
  };

  let 状態 = { 受付中: false, 新着: [] };

  // ================= カードの裏 =================
  // ★ 表は「いまのコマ」だけを大きく出す。けれど「このあと何があるか」は
  //   そこからは分からず、時間割まで戻る必要があった。裏にそれを置く。
  let 裏か = false;
  // ★ svg() は 1606行の const。ここは読み込んだ瞬間に走るので、
  //   そのまま呼ぶと「Cannot access 'svg' before initialization」で全部止まる。
  //   描くときに呼ぶ
  const 返すの絵 = () => svg('<path d="M2.6 5.4h10.8M10.4 2.6 13.4 5.4 10.4 8.2"/><path d="M13.4 10.6H2.6M5.6 7.8 2.6 10.6 5.6 13.4"/>');

  /** 「カードに追加」を押したゲームを、裏の下に出す */
  const ゲーム欄 = () => {
    let on = false; try { on = localStorage.getItem('sutalog-game-card') === '1'; } catch (e) { /* 読めなければ出さない */ }
    if (!on || !window.fruityGame?.cardInfo) return '';
    const g = window.fruityGame.cardInfo();
    return `<div class="sv-game"><span><b>フルーツたいじ</b><span class="sv-quiet">${esc(g.rank)} ・ 最高 ステージ${g.best}</span></span>`
      + '<button type="button" class="sv-game-open">あそぶ</button></div>';
  };

  /** 今日の、まだ終わっていないコマ */
  const 裏の中身 = () => {
    const ゲームだけ = ゲーム欄();
    if (ゲームだけ) return '<header class="sv-head"><span class="sv-next">ミニゲーム</span></header>' + ゲームだけ;   // カードに追加したら、今日ののこりは出さない
    const now = Date.now();
    const のこり = 今日のコマ
      .map((s) => ({ ...s, ...periodTime(s.day, s.period) }))
      .filter((s) => s.end > now)
      .sort((a, b) => a.start - b.start);
    if (!のこり.length) {
      return '<header class="sv-head"><span class="sv-next">今日ののこり</span></header>'
        + '<p class="sv-quiet">今日はこれで終わりです。おつかれさま。</p>' + ゲーム欄();
    }
    const 行 = のこり.map((s) => `
      <li>
        <span class="sv-rest-when">${pad(s.start.getHours())}:${pad(s.start.getMinutes())}</span>
        <span><span class="sv-rest-name">${esc(s.name)}</span>
        <span class="sv-rest-room">${s.period}限${s.room ? ` ・ ${esc(s.room)}` : ''}</span></span>
      </li>`).join('');
    return `<header class="sv-head"><span class="sv-next">今日ののこり</span>`
      + `<span class="sv-rest">${のこり.length}コマ</span></header>`
      + `<ul class="sv-rest-list">${行}</ul>` + ゲーム欄();
  };

  /** 90度まで回したところで中身を入れ替えて、戻す。
      表と裏で丈が違うので、2枚を重ねて回す書き方はしない */
  let 返している = false;
  const 裏表を返す = () => {
    if (返している) return;
    返している = true;
    card.classList.add('sv-turning');
    setTimeout(() => {
      裏か = !裏か;
      renderCard(最後のfound, 最後のrates);
      card.classList.remove('sv-turning');
      返している = false;
      card.querySelector('.sv-card-turn')?.focus();
    }, 160);
  };

  let 最後のfound = null;
  let 最後のrates = null;
  window.addEventListener('fruity-card', () => { if (裏か && 最後のfound) renderCard(最後のfound, 最後のrates); });   // ゲームで追加・解除したら裏を描き直す

  const renderCard = (found, rates) => {
    最後のfound = found; 最後のrates = rates;
    if (!found) {
      // ★ ここには長いこと×が無く、今日が終わると閉じられないカードが残っていた。
      //   裏も「のこり0コマ」で同じことしか言わないので、返すボタンは出さない
      裏か = false;
      card.innerHTML = '<button type="button" class="sv-card-x" aria-label="閉じる">×</button>'
        + '<p class="sv-quiet">今日の授業は終わりです</p>';
      card.hidden = false;
      カードを積み直す();
      card.querySelector('.sv-card-x').addEventListener('click', カードを閉じる);
      return;
    }
    const { slot, 進行中 } = found;
    const rec = rates?.[slot.classId];

    const 見出し = 進行中
      ? `<span class="sv-live">いまのコマ</span><span class="sv-rest">のこり${残り分(slot.end)}分</span>`
      : `<span class="sv-next">つぎ ${slot.start.getHours()}:${pad(slot.start.getMinutes())}〜</span>`;

    let 出席欄;
    // ★ 順番が大事。先に「もう記録されているか」を見る。
    //   受付中を先に見ていたせいで、打ち終わったあとも「出席を打つ」が出ていた
    if (LABELS.includes(slot.label)) {
      出席欄 = `<p class="sv-done">${esc(slot.label)}で記録されています</p>`;
    } else if (状態.受付中) {
      出席欄 = '<button type="button" class="sv-attend">出席を打つ</button>';
    } else {
      const 率 = rec && rec.rate !== null
        ? `<span>出席率 ${rec.rate}%</span>` + (rec.余裕 < 0
            ? `<span class="sv-over">超過（${-rec.余裕}回ぶん）</span>`
            : `<span class="sv-quiet">あと${rec.余裕}回休める</span>`)
        : '<span class="sv-quiet">出席率を集計中…</span>';
      出席欄 = `<p class="sv-wait">出席確認はまだ流れていません</p><p class="sv-rate">${率}</p>`;
    }

    const 表 = `
      <header class="sv-head">${見出し}</header>
      <h2 class="sv-name">${esc(slot.name)}</h2>
      <p class="sv-where">${slot.period}限${slot.room ? ` ・ ${esc(slot.room)}` : ''}</p>
      ${出席欄}
      ${状態.新着.length ? `<p class="sv-new">新しい教材が${状態.新着.length}件：${esc(状態.新着[0].name)}</p>` : ''}
      <p class="sv-links"><a href="/lms/class/${slot.classId}">授業のページを開く</a></p>`;

    const 組む = (うら, 中身) => `
      <button type="button" class="sv-card-turn" aria-label="${うら ? '今のコマに戻す' : '今日ののこりを見る'}">${返すの絵()}</button>
      <button type="button" class="sv-card-x" aria-label="閉じる">×</button>
      ${中身}`;
    const 裏html = 裏の中身();
    card.hidden = false;
    // 表と裏で丈が違うと、裏返すたびに大きさが変わる。両方を測って、高いほうにそろえる
    card.style.minHeight = '';
    let 高さ = 0;
    for (const [うら, 中身] of [[false, 表], [true, 裏html]]) { card.innerHTML = 組む(うら, 中身); 高さ = Math.max(高さ, card.offsetHeight); }
    card.style.minHeight = 高さ + 'px';
    card.innerHTML = 組む(裏か, 裏か ? 裏html : 表);
    カードを積み直す();

    card.querySelector('.sv-card-x').addEventListener('click', カードを閉じる);
    card.querySelector('.sv-card-turn').addEventListener('click', 裏表を返す);
    card.querySelector('.sv-game-open')?.addEventListener('click', () => { try { window.fruityGame.open(); } catch (e) { console.warn('[fruity] ミニゲームが開けません', e); } });
    card.querySelector('.sv-attend')?.addEventListener('click', () => {
      if (typeof window.checkAttendEntry === 'function') window.checkAttendEntry(slot.classId);
      else location.href = `/lms/class/${slot.classId}`;
    });
  };

  // ================= お知らせ =================
  // ページの「お知らせ」は消して、新しくなったときだけ右上に出す。
  // 押すと全画面で読める。消したあとも、サイドバーの「お知らせ」からいつでも開ける。
  const NEWS_KEY = 'sutalog-news';
  const TOAST_MS = 8000;

  /** ページの「お知らせ」を読む。スタログの表をそのまま文字にする */
  const お知らせを読む = () => {
    return お知らせたちを読む()[0] || null;
  };

  // ★ ここは長いこと **1件目しか読んでいなかった**（querySelector('table tr')）。
  //   ページからお知らせの箱ごと隠しているので、2件目以降はどこからも読めなくなっていた。
  // 新しい版が出ていたら、お知らせの一つとして先頭に混ぜる。
  // ★ こうすると「お知らせが更新されたとき」の仕掛けにそのまま乗る。
  //   お知らせを見る() が先頭の 日付|題 を見ているので、右上の知らせも自動で流れる。
  //   見つけたかどうかは boot.js が <html data-sv-newver> で渡してくる
  const 版の知らせ = () => {
    const 版 = document.documentElement.dataset.svNewver;
    if (!版) return null;
    const d = new Date();
    return {
      日付: `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`,
      題: `バージョンが更新されました（v${版}）`,
      本文: 'GitHub の Releases から新しい ZIP を落とす'
          + ' → いま入れてあるフォルダに上書き（フォルダごと消すと設定が消えます）'
          + ' → chrome://extensions を開く'
          + ' → fruity の更新ボタン（↻）を押す',
    };
  };

  const お知らせたちを読む = () => {
    const 版 = 版の知らせ();
    const box = document.getElementById('div-news');
    if (!box) return 版 ? [版] : [];
    const out = 版 ? [版] : [];
    for (const row of box.querySelectorAll('table tr')) {
      const 日付 = row.querySelector('small')?.textContent.replace(/\s+/g, ' ').trim() || '';
      const 題 = row.querySelector('.brown')?.textContent.replace(/\s+/g, ' ').trim() || '';
      const 全文 = row.textContent.replace(/\s+/g, ' ').trim();
      const 本文 = 全文.replace(日付, '').replace(題, '').trim();
      if (日付 || 題 || 本文) out.push({ 日付, 題, 本文 });
    }
    return out;
  };

  let 全画面 = null;
  const 全画面で開く = (news) => {
    全画面?.remove();
    全画面 = el('div', 'sv-full', `
      <div class="sv-full-box">
        <button type="button" class="sv-close">×</button>
        <h2>${esc(news.題 || 'お知らせ')}</h2>
        <p class="sv-when">${esc(news.日付)}</p>
        <p>${esc(news.本文).replace(/。/g, '。<br>').replace(/ → /g, '<br>→ ')}</p>
      </div>`);
    let 外す = null;
    const 閉じる = () => { 外す?.(); 外す = null; 全画面?.remove(); 全画面 = null; };
    外す = 閉じるを積む(閉じる);              // Esc。前は自前で付けていた
    全画面.addEventListener('click', (e) => { if (e.target === 全画面) 閉じる(); });
    全画面.querySelector('.sv-close').addEventListener('click', 閉じる);
    document.body.appendChild(全画面);
  };

  const 知らせを出す = (news) => {
    const t = el('div', 'sv-toast', `
      <b>お知らせ</b>
      <h4>${esc(news.題 || 'お知らせ')}</h4>
      <p>${esc(news.本文)}</p>
      <small>${esc(news.日付)} ・ 押すと全部読めます</small>`);
    const 消す = () => {
      t.classList.add('sv-leaving');
      setTimeout(() => t.remove(), 300);
    };
    t.addEventListener('click', () => { 消す(); 全画面で開く(news); });
    document.body.appendChild(t);
    setTimeout(() => { if (t.isConnected) 消す(); }, TOAST_MS);   // 何秒かで勝手に消える
  };

  const お知らせを見る = () => {
    const news = お知らせを読む();
    if (!news) return null;
    // 中身が前と同じなら出さない。「更新されたとき」だけ知らせたいので
    const 印 = news.日付 + '|' + news.題;
    if (localStorage.getItem(NEWS_KEY) !== 印) {
      保存を書く(NEWS_KEY, 印);
      知らせを出す(news);
    }
    return news;
  };

  // ================= 右下のカードを動かす =================
  // 置き場所は覚えておく。授業のページでも同じところに出したいので
  // ★ v10.3 までカードは position:fixed が潰されて流し込みになっていた。
  //   そのころ保存された座標は意味を持たないので、名前を変えて一度だけ捨てる
  const POS_KEY = 'sutalog-card-pos-v2';

  const カードを動かせるようにする = () => {
    const 置く = (x, y) => {
      // 画面からはみ出さないところに収める（画面の大きさが変わっても見失わない）
      const w = card.offsetWidth || 280;
      const h = card.offsetHeight || 160;
      const left = Math.min(Math.max(8, x), Math.max(8, innerWidth - w - 8));
      const top = Math.min(Math.max(8, y), Math.max(8, innerHeight - h - 8));
      Object.assign(card.style, { left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto' });
      return { left, top };
    };

    const saved = 保存を読む(POS_KEY);
    if (saved) 置く(saved.left, saved.top);

    let 掴み = null;
    card.addEventListener('pointerdown', (e) => {
      // リンクやボタンを押したときは動かさない
      if (e.target.closest('a, button')) return;
      const r = card.getBoundingClientRect();
      // この時点ではまだ掴まない。4px 動いてから動かし始める。
      // すぐ掴むと、ただ押しただけでカードが飛ぶ
      掴み = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, 開始: false };
    });
    card.addEventListener('pointermove', (e) => {
      if (!掴み) return;
      if (!掴み.開始) {
        if (Math.abs(e.clientX - 掴み.x0) + Math.abs(e.clientY - 掴み.y0) < 4) return;
        掴み.開始 = true;
        card.setPointerCapture(e.pointerId);
      }
      置く(e.clientX - 掴み.dx, e.clientY - 掴み.dy);
      e.preventDefault();
    });
    const 離す = (e) => {
      if (!掴み) return;
      const 動いた = 掴み.開始;
      掴み = null;
      // つかんだ状態を必ず手放す。残すと、次にどこを押してもカードが付いてくる
      if (e && card.hasPointerCapture?.(e.pointerId)) card.releasePointerCapture(e.pointerId);
      if (!動いた) return;                      // ただ押しただけなら、位置は変えない
      const r = card.getBoundingClientRect();
      保存を書く(POS_KEY, { left: Math.round(r.left), top: Math.round(r.top) });
    };
    card.addEventListener('pointerup', 離す);
    card.addEventListener('pointercancel', 離す);
    // 画面の大きさが変わったとき、はみ出していたら戻す
    addEventListener('resize', () => {
      const r = card.getBoundingClientRect();
      if (card.style.left) 置く(r.left, r.top);
    });
  };

  // ================= サイドバー（たまに見るもの） =================
  // スタログ本来のメニューは自分で書かずに、ページから読んで作り直す。
  // こうしておけば、学校がメニューを増やしても自動で出るし、リンク先がずれることもない。
  const 本物のメニュー = () => {
    const out = [];
    for (const li of document.querySelectorAll('#header-menu ul > li')) {
      const a = li.querySelector('a[href]');
      if (!a) continue;
      let badge = li.querySelector('.badge, .label')?.textContent.trim() || '';
      // 先に文字から数字ぶんを取り除く（「メール 1」→「メール」）。
      // 消すのはそのあと。順番を逆にすると「メール 0」がそのまま残る
      let text = a.textContent.replace(/\s+/g, ' ').trim();
      if (badge && text.endsWith(badge)) text = text.slice(0, -badge.length).trim();
      if (badge === '0') badge = '';          // 0件のバッジは出さない
      if (text) out.push({ text, href: a.getAttribute('href'), badge });
    }
    // 月表示は入れない。こちらに「月」のタブがあるので二重になる
    return out.filter((i) => !/月表示/.test(i.text));
  };

  // ================= 閉じ方をそろえる =================
  // パネルは×だけ、お知らせは×とEsc、帯は×だけ…とバラバラだった。
  // 開いているものをここに積んで、Esc で**手前のものから**閉じる。
  // ×と「外をクリック」も、同じ閉じる関数を呼ぶ
  const 開いているもの = [];
  /** @returns 取り消す関数。閉じるときに必ず呼ぶ（積みっぱなしにしない） */
  const 閉じるを積む = (閉じる, 奥 = false) => {
    // 奥＝true は、いちばん下に積む。カードはずっと出ているので、
    // これをしないと Esc がパネルではなくカードを閉じてしまう
    if (奥) 開いているもの.unshift(閉じる); else 開いているもの.push(閉じる);
    return () => {
      const i = 開いているもの.lastIndexOf(閉じる);
      if (i >= 0) 開いているもの.splice(i, 1);
    };
  };
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !開いているもの.length) return;
    e.preventDefault();
    開いているもの[開いているもの.length - 1]();      // 閉じる側が自分で積みを外す
  });

  const side = el('aside', 'sv-side');
  let パネル = null;

  let パネルを外す = null;
  const openPanel = (title, bodyHtml) => {
    パネルを外す?.();
    const 入れ替え = !!パネル;                 // 開いたまま別の一覧に変えるときは、上下に滑らせる
    const 順 = ['ダイジェスト', '未提出', '出席率', 'お知らせ'];
    const 向き = パネル && 順.indexOf(title) < 順.indexOf(パネル.dataset.svTitle) ? -1 : 1;   // 上の項目へは上から、下へは下から
    パネル?.remove();
    パネル = el('div', `sv-panel${入れ替え ? ' sv-panel-swap' : ''}`, `<header><span class="sv-panel-ico" aria-hidden="true">${メニューの絵(title)}</span><h3>${esc(title)}</h3><button type="button" class="sv-close">×</button></header><div class="sv-panel-body">${bodyHtml}</div>`);
    const 閉じる = () => {
      パネルを外す?.(); パネルを外す = null;
      const 消える = パネル; パネル = null;
      if (消える) { 消える.classList.add('sv-panel-out'); setTimeout(() => 消える.remove(), 180); }
      開いている印(null);                 // ボタンの印も戻す
    };
    パネルを外す = 閉じるを積む(閉じる);     // Esc でも閉じる
    パネル.dataset.svTitle = title;
    パネル.style.setProperty('--sv-dir', 向き);
    パネル.querySelector('.sv-close').addEventListener('click', 閉じる);
    // 外をクリックしても閉じる。サイドバーの中は「開き直し」なので対象から外す
    const 外 = (e) => {
      if (!パネル) { document.removeEventListener('mousedown', 外); return; }
      if (パネル.contains(e.target) || side.contains(e.target)) return;
      document.removeEventListener('mousedown', 外);
      閉じる();
    };
    setTimeout(() => document.addEventListener('mousedown', 外), 0);   // 開いた瞬間のクリックで閉じない
    document.body.appendChild(パネル);
  };

  /** 取りこぼしがあったときの断り書き。空のときは「なし」と言い切らない */
  const 失敗の断り = (n, もの) => n
    ? `<p class="sv-fail">⚠ ${n}件が読み込めませんでした。${もの}は、読めたぶんだけです。<br>
        <b>「なし」＝本当に無い、とは限りません。</b>開き直すと取り直します。</p>`
    : '';

  // ================= 回を開く =================
  // ================= 授業ページ：回を番号で分ける／パネルを畳む =================
  // ★ ディレクトリは1授業で23回ぶん+復習が並び、目当ての回まで延々とスクロールしていた。
  //   6回ずつ番号で分け、開いたときは「今日の回」のあるページを出す。
  const 回の数 = 拡張設定.paging || Infinity;     // 1ページに出す回の数（設定。「全部」は分けない）
  let 回のページ = null;           // 分けたあとだけ入る { ul, lis, 開く }

  /** 「12/21」を日付にする。名前に年は無いので、**学年（4月始まり）**で決める。
      ★ はじめは「いまから半年以内になる年」にしていて、春学期（4/20〜6/18）の授業の日付が
        「来年の4〜6月」になり、終わった授業の第14回が「つぎの回」として色付きになっていた */
  const 日にする = (m, d) => {
    const 今 = new Date();
    const 学年 = 今.getMonth() >= 3 ? 今.getFullYear() : 今.getFullYear() - 1;
    return new Date(m >= 4 ? 学年 : 学年 + 1, m - 1, d);
  };

  /** 名前の中の日付をぜんぶ拾う。「第16回①12/21(月)_②01/07(木)」は2つ（クラスごとの実施日） */
  const 回の日付たち = (名) => [...名.matchAll(/(\d{1,2})\/(\d{1,2})/g)].map((x) => 日にする(+x[1], +x[2]));

  /** 今日の回の番号と種類。
      today … 名前に今日の日付がある／next … 今日以降でいちばん近い日付の回／
      last … 今日以降の回が無い（終わった授業）。日付のある最後の回 */
  const 今日の回を探す = (名たち) => {
    const 今 = new Date(); 今.setHours(0, 0, 0, 0);
    const 日 = 名たち.map(回の日付たち);
    let i = 日.findIndex((ds) => ds.some((d) => d.getTime() === 今.getTime()));
    if (i >= 0) return { i, 種類: 'today' };
    let 近い = Infinity;
    日.forEach((ds, k) => {
      const あと = ds.filter((d) => d >= 今).map(Number);
      if (あと.length && Math.min(...あと) < 近い) { 近い = Math.min(...あと); i = k; }
    });
    if (近い < Infinity) return { i, 種類: 'next' };
    return { i: Math.max(0, 日.reduce((a, ds, k) => (ds.length ? k : a), 0)), 種類: 'last' };
  };

  const 回を番号で分ける = () => {
    const ul = document.querySelector('#div-class-directories .class-directory > ul > li > ul');
    if (!ul || ul.dataset.svPaged) return;
    const lis = [...ul.children].filter((l) => l.matches('li[directory_id]'));
    if (lis.length <= 回の数) return;               // 少ないなら分けない
    ul.dataset.svPaged = '1';

    const 名 = (li) => (li.querySelector('.x-directory-name')?.textContent || '').trim();
    const 名たち = lis.map(名);
    const { i: 今日, 種類 } = 今日の回を探す(名たち);
    const 数 = Math.ceil(lis.length / 回の数);
    const 今日の頁 = Math.floor(今日 / 回の数);
    if (種類 !== 'last') lis[今日].classList.add('sv-today');   // 終わった授業には「今日」は無い

    const 回番 = (k) => 名たち[k].match(/^第(\d+)回/)?.[1];
    const 範囲 = (p) => {
      const a = p * 回の数, b = Math.min(lis.length, a + 回の数) - 1;
      return (回番(a) && 回番(b)) ? `第${回番(a)}〜${回番(b)}回` : `${a + 1}〜${b + 1}件目`;
    };
    const 目印 = 種類 === 'today' ? '今日の回を含む' : 種類 === 'next' ? 'つぎの回を含む' : '';

    const nav = el('nav', 'sv-pager');
    nav.setAttribute('aria-label', '回のページ');
    const 帯 = el('div', 'sv-pager-nums');
    const 注 = el('p', 'sv-pager-range');
    注.setAttribute('aria-live', 'polite');
    const ボタン = [];
    const 開く = (p) => {
      lis.forEach((li, k) => li.classList.toggle('sv-off', Math.floor(k / 回の数) !== p));
      ボタン.forEach((b, k) => (k === p ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
      注.textContent = 範囲(p) + (p === 今日の頁 && 目印 ? ` ・ ${目印}` : '');
    };
    for (let p = 0; p < 数; p++) {
      const 色 = p === 今日の頁 && 種類 !== 'last';
      const b = el('button', 'sv-pager-n' + (色 ? ' sv-now' : ''), String(p + 1));
      b.type = 'button';
      b.setAttribute('aria-label', `${範囲(p)}${色 ? `（${目印}）` : ''}`);
      b.title = b.getAttribute('aria-label');
      b.addEventListener('click', () => 開く(p));
      ボタン.push(b);
      帯.append(b);
    }
    nav.append(帯, 注);
    ul.before(nav);
    開く(今日の頁);
    回のページ = { ul, lis, 開く };
  };

  /** 見えていないページの回を押す必要があるとき（ダイジェストから飛んだとき）、そのページを出す */
  const 回のページへ = (a) => {
    if (!回のページ) return;
    let li = a.closest('li[directory_id]');
    while (li && li.parentElement !== 回のページ.ul) li = li.parentElement.closest('li[directory_id]');
    const k = 回のページ.lis.indexOf(li);
    if (k >= 0) 回のページ.開く(Math.floor(k / 回の数));
  };

  // ★ 開いたときは「授業内容」と「教材一覧」だけ。
  //   この2枚は、回を開くと #div-class-contents に**2枚のパネル**（「○○ - 授業内容」
  //   「○○ - 教材一覧」）として出る。お知らせ・シラバス・時間割は長いので畳んでおく。
  //   見出しを押せば開く
  const 畳める枠 = [
    ['#div-class-news .panel', false],
    ['#div-class-syllabuses .panel', false],
    ['#lessonLists', false],
    ['#div-class-contents .panel', true],
  ];
  const 枠を畳めるようにする = () => {
    for (const [sel, 開いて] of 畳める枠) {
      for (const p of document.querySelectorAll(sel)) {
        const h = p.querySelector(':scope > .panel-heading');
        if (!h || p.dataset.svFold || p.parentElement.closest('.panel')) continue;
        p.dataset.svFold = '1';
        p.classList.add('sv-foldable');
        h.prepend(el('span', 'sv-chev', svg('<path d="M6 3.5 10.5 8 6 12.5"/>')));
        h.setAttribute('role', 'button');
        h.tabIndex = 0;
        const 切る = (開く) => { p.classList.toggle('sv-folded', !開く); h.setAttribute('aria-expanded', String(開く)); };
        切る(開いて);
        h.addEventListener('click', (e) => {
          if (e.target.closest('a, button, input, select')) return;   // 見出しの中のリンクは本来の動き
          切る(p.classList.contains('sv-folded'));
        });
        h.addEventListener('keydown', (e) => {
          if (e.target !== h || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          切る(p.classList.contains('sv-folded'));
        });
      }
    }
  };

  const 授業ページを整える = () => {
    if (!/\/lms\/class\/\d+/.test(location.pathname)) return;     // 公開クラス一覧などは対象外
    回を番号で分ける();
    枠を畳めるようにする();
  };

  // ダイジェストから飛んだとき、授業のページで**その回のディレクトリを開く**。
  // ディレクトリのリンクは href="#" で、押さないと中身が出ない作りなので、
  // 回の名前を預けておいて、向こうで探して押す
  const DIR_KEY = 'sutalog-open-dir';

  /** 回の名前から、サイドバーに出す短い見出しを作る。
      実物は3通りあった:
        「4/22(水) 第2回 繰り返し処理」
        「第13回①12/09(水)_②12/10(木)」
        「5/18（月）FE科目A・J検対策 > FE科目A テクノロジ（…）」 */
  const 回の見出し = (回) => {
    const n = 回.match(/第\s*\d+\s*回/)?.[0].replace(/\s+/g, '');
    const 日 = 回.match(/\d{1,2}\/\d{1,2}/)?.[0];
    const 札 = [日, n].filter(Boolean).join(' ');
    return 札 || 回.split('>')[0].trim().slice(0, 14);
  };

  /** 授業のページで、預かった回のディレクトリを開く。
      ディレクトリは後から入ってくるので、現れるまで少し待つ */
  const 預かった回を開く = () => {
    let 注文 = null;
    try {
      const t = sessionStorage.getItem(DIR_KEY);
      sessionStorage.removeItem(DIR_KEY);        // 一度きり。読み込み直しで勝手に開かない
      if (t) 注文 = JSON.parse(t);
    } catch (e) { return; }
    if (!注文?.回 || !location.pathname.includes(`/class/${注文.id}`)) return;

    // 「A > B」は入れ子。外から順に開く
    const 段 = 注文.回.split('>').map((x) => x.trim()).filter(Boolean);
    const ならす = (t) => t.replace(/\s+/g, '').replace(/[（）]/g, (c) => (c === '（' ? '(' : ')'));
    let 次 = 0;
    const 終わり = Date.now() + 15000;           // 15秒であきらめる

    const 試す = () => {
      if (次 >= 段.length) return;
      const ほしい = ならす(段[次]);
      const a = [...document.querySelectorAll('a.a-open-contents')]
        .find((x) => ならす(x.textContent).startsWith(ほしい));
      if (a) {
        次 += 1;
        回のページへ(a);          // 見えていないページにあるなら、そのページを出してから押す
        a.click();
        a.classList.add('sv-found');             // 少しのあいだ光らせて、どれが開いたか分かるように
        setTimeout(() => a.classList.remove('sv-found'), 2600);
        if (次 >= 段.length) { 受講のところへ(); return; }
      }
      if (次 < 段.length && Date.now() < 終わり) setTimeout(試す, 500);
    };

    // ★ 開くだけでは足りない。「教材一覧」は右側の**ずっと下**（実測 y=1046px）に出るので、
    //    画面に入れてやらないと、押したのに何も起きていないように見える
    // ★ 押したあと、教材一覧は**さらに後から**入ってくる。900ms 待つだけでは間に合わず、
    //   まだ無い状態で .main にスクロールしてしまい、何も起きていないように見えた。
    //   出てくるまで見に行く
    const 受講のところへ = () => {
      const 期限 = Date.now() + 12000;
      const 探す = () => {
        const 箱 = [...document.querySelectorAll('.main .panel')]
          .find((p) => /- 教材一覧$/.test(p.querySelector('.panel-heading')?.textContent.replace(/\s+/g, ' ').trim() || ''));
        if (箱) { 箱.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
        if (Date.now() < 期限) setTimeout(探す, 400);
      };
      探す();
    };

    setTimeout(試す, 600);
  };

  const showDigests = async () => {
    openPanel('ダイジェスト', '<p class="sv-quiet">集めています…</p>');
    const list = await やるべきダイジェスト(true);
    const body = パネル?.querySelector('.sv-panel-body');
    if (!body) return;
    body.innerHTML = 失敗の断り(失敗数.digest, '下の一覧') + (list.length
      ? `<ul class="sv-list sv-digest">${list.map((d) => `
          <li class="${d.要補講 ? 'sv-over-row' : ''}">
            <a href="/lms/class/${esc(d.id)}" title="${esc(d.回)}" data-sv-dir="${esc(d.回)}">
              <span class="sv-dg-name">${esc(d.科目)}<small class="sv-dg-when">${esc(回の見出し(d.回))}</small></span>
              <span class="sv-dg-rate ${d.要補講 ? 'sv-over' : 'sv-quiet'}">${d.率 === null ? '未着手' : `${d.率}%`}</span>
            </a></li>`).join('')}</ul>`
      : 失敗数.digest
        ? ''                                    // 断り書きだけ。「ありません」とは言わない
        : '<p class="sv-quiet">やるべきダイジェストはありません</p>');
  };

  /** お知らせを**全部**出す。1件だけのときは、そのまま本文を開く */
  const showNews = () => {
    const みな = お知らせたちを読む();
    if (!みな.length) {
      全画面で開く({ 題: 'お知らせ', 日付: '', 本文: 'いまお知らせはありません。' });
      return;
    }
    if (みな.length === 1) { 全画面で開く(みな[0]); return; }
    openPanel('お知らせ', `
      <ul class="sv-list sv-news-list">
        ${みな.map((n, i) => `
          <li><button type="button" class="sv-news-one" data-i="${i}">
            <span class="sv-news-title">${esc(n.題 || '（題なし）')}</span>
            <span class="sv-news-when">${esc(n.日付)}</span>
            <span class="sv-news-lead">${esc(n.本文.slice(0, 60))}</span>
          </button></li>`).join('')}
      </ul>`);
    for (const b of document.querySelectorAll('.sv-news-one')) {
      b.addEventListener('click', () => 全画面で開く(みな[Number(b.dataset.i)]));
    }
  };

  const showTodo = async () => {
    openPanel('未提出', '<p class="sv-quiet">集めています…</p>');
    const list = await 未提出(true);
    const body = パネル?.querySelector('.sv-panel-body');
    if (!body) return;
    body.innerHTML = 失敗の断り(失敗数.todo, '下の一覧') + (list.length
      ? (() => {
          const 近い = list.filter((x) => x.近い);
          const 行 = (d) => `
            <li class="${d.近い ? 'sv-near' : ''}"><a href="/lms/class/${d.id}">
              <span class="sv-sub">${esc(d.科目)}</span>${esc(d.name)}
              <span class="sv-quiet">${esc(d.回)}</span>
            </a></li>`;
          return `
            <p class="sv-note">上の${近い.length}件は、この2週間の授業のものです。<b>出し忘れがあるならここ。</b><br>
              その下は古いもの（全${list.length}件）。ずっと残っているものは、もともと提出しない教材かもしれません。</p>
            <ul class="sv-list">${list.map(行).join('')}</ul>`;
        })()
      : 失敗数.todo ? '' : '<p class="sv-quiet">未提出のものはありません</p>');
  };

  const showRates = async () => {
    openPanel('出席率', '<p class="sv-quiet">集計しています…</p>');
    const stat = Object.entries(await attendanceRates(true))
      .map(([id, r]) => ({ ...r, id }))
      .filter((r) => r.rate !== null)
      .sort((a, b) => a.余裕 - b.余裕);
    const body = パネル?.querySelector('.sv-panel-body');
    if (!body) return;
    body.innerHTML = 失敗の断り(失敗数.rate, '下の出席率') + `<ul class="sv-list">${stat.map((r) => `
      <li class="${r.余裕 < 0 ? 'sv-over-row' : ''}">
        <a href="/lms/class/${r.id}">${esc(r.name)}
          <span class="sv-figure">${r.rate}%</span>
          <span class="sv-quiet">${r.余裕 < 0 ? `超過 ${-r.余裕}回` : `あと${r.余裕}回`}</span>
        </a></li>`).join('')}</ul>`;
  };

  // メニューの線アイコン。名前で選ぶ（スタログがメニューを増やしても、
  // 当てはまらなければアイコン無しで出るだけなので壊れない）
  const MENU_ICONS = [
    [/ポータル/, '<path d="M9.5 2.5h4v4M13.5 2.5 8 8"/><path d="M12.5 9.5v3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3"/>'],
    [/月表示|カレンダー/, '<rect x="2" y="2.8" width="12" height="11.4" rx="1.6"/><path d="M2 6.4h12M5.2 1.4v2.6M10.8 1.4v2.6"/>'],
    [/ログアウト/, '<path d="M6 14H3.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1H6"/><path d="M10.5 11 14 8l-3.5-3M14 8H6"/>'],
    [/公開クラス/, '<circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c1.8 2 1.8 10.4 0 12.4-1.8-2-1.8-10.4 0-12.4"/>'],
    [/問い合わせ|問合せ/, '<path d="M8 11.5v.01"/><path d="M6.2 6a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.7-.8 1.2"/><circle cx="8" cy="8" r="6.2"/>'],
    [/トップ|ホーム/, '<path d="M2.5 7 8 2.5 13.5 7v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M6.3 14V9.5h3.4V14"/>'],
    [/マイページ|プロフィール/, '<circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 14a5.2 5.2 0 0 1 10.4 0"/>'],
    [/メール/, '<rect x="1.8" y="3.4" width="12.4" height="9.2" rx="1.4"/><path d="m2.2 4.4 5.8 4.3 5.8-4.3"/>'],
    [/設定/, '<circle cx="8" cy="8" r="2.4"/><path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3"/>'],
    [/ダイジェスト/, '<path d="M8 1.8 9.7 5.6l4.1.4-3.1 2.8.9 4-3.6-2.1-3.6 2.1.9-4L2.2 6l4.1-.4z"/>'],
    [/出席率/, '<path d="M2 12.2 6 8l2.7 2.6L14 4.6"/><path d="M10.2 4.4H14v3.8"/>'],
    [/お知らせ/, '<path d="M8 2a4 4 0 0 1 4 4c0 3 1 4 1 4H3s1-1 1-4a4 4 0 0 1 4-4z"/><path d="M6.6 13a1.6 1.6 0 0 0 2.8 0"/>'],
    [/未提出/, '<path d="M4 1.8h5.6L12.8 5v9.2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1z"/><path d="M9.4 1.8V5h3.4M5.6 9.2h4.8M5.6 11.8h3"/>'],
    [/出席確認/, '<path d="M8 1.6a6.4 6.4 0 1 1 0 12.8A6.4 6.4 0 0 1 8 1.6z"/><path d="m5.3 8.2 2 2 3.4-4"/>'],
  ];
  const メニューの絵 = (text) => {
    const 当たり = MENU_ICONS.find(([re]) => re.test(text));
    return 当たり ? svg(当たり[1]) : '<span class="sv-ico"></span>';   // 無いときは場所だけ空ける
  };

  const NARROW_KEY = 'sutalog-side-narrow';
  const THEME_KEY = 'sutalog-theme';

  /** ライトかダークか。選んでいなければ、パソコンの設定に合わせる */
  const 配色を当てる = (dark) => {
    document.documentElement.dataset.svTheme = dark ? 'dark' : 'light';
    保存を書く(THEME_KEY, dark ? 'dark' : 'light');
    const b = document.querySelector('.sv-theme');
    if (b) b.title = dark ? 'ライト配色に切り替える' : 'ダーク配色に切り替える';
  };

  const 動きを減らす = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** 押したところから円が広がって、配色が入れ替わる。
      使えないブラウザや「動きを減らす」設定のときは、ぱっと切り替わるだけ（中身は同じ） */
  const 配色を円で切り替える = (dark, 中心) => {
    if (!document.startViewTransition || 動きを減らす()) { 配色を当てる(dark); return; }
    const t = document.startViewTransition(() => 配色を当てる(dark));
    t.ready.then(() => {
      const { x, y } = 中心;
      // 画面の四隅のうち、いちばん遠いところまで広げる
      const 半径 = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${半径}px at ${x}px ${y}px)`] },
        { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
  };

  /** 配色の切り替えボタン。画面の右上に固定で置く（どのページでも同じ場所） */
  const 配色ボタンを置く = () => {
    if (document.querySelector('.sv-theme')) return;
    const b = el('button', 'sv-theme', `
      <span class="sv-theme-sun">${svg('<circle cx="8" cy="8" r="3.2"/><path d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3.05 3.05l1.3 1.3M11.65 11.65l1.3 1.3M12.95 3.05l-1.3 1.3M4.35 11.65l-1.3 1.3"/>')}</span>
      <span class="sv-theme-moon">${svg('<path d="M13.5 9.4A5.8 5.8 0 0 1 6.6 2.5a5.8 5.8 0 1 0 6.9 6.9z"/>')}</span>`);
    b.type = 'button';
    b.setAttribute('aria-label', '配色を切り替える');
    b.addEventListener('click', () => {
      const r = b.getBoundingClientRect();
      配色を円で切り替える(document.documentElement.dataset.svTheme !== 'dark',
        { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    });
    document.body.appendChild(b);
  };
  const 最初の配色 = () => {
    const 保存 = localStorage.getItem(THEME_KEY);
    if (保存) return 保存 === 'dark';
    return matchMedia('(prefers-color-scheme: dark)').matches;
  };

  // ページを移るときの見え方。スタログは普通のページ遷移なので、
  // 読み込みを待つあいだ何も起きないと「固まった？」と感じる。
  // 押した瞬間に印と細い棒を出して、待っていることを見せる
  const 進む印を出す = () => {
    if (document.querySelector('.sv-loading')) return;
    const 棒 = el('div', 'sv-loading');
    document.body.appendChild(棒);
    requestAnimationFrame(() => { 棒.style.width = '80%'; });
  };

  /** 選択中を示すピンクの帯。項目ごとに塗るのではなく、1枚を動かすので滑って見える */
  const 帯 = el('span', 'sv-marker');

  /** 高さが変わっているあいだ、帯を毎コマ測り直して追いかけさせる。
      そうしないと、項目が伸び縮みしている途中で帯だけ取り残される */
  let 追いかけ終わり = 0;
  let 追いかけ中 = false;
  const 帯を追いかけさせる = (長さ = 320) => {
    追いかけ終わり = Date.now() + 長さ;          // 形が変わる動きより少し長く
    if (追いかけ中) return;
    追いかけ中 = true;
    const 次 = () => {
      帯を動かす(true);                         // ぴったり追うので、動きは付けない
      if (Date.now() < 追いかけ終わり) requestAnimationFrame(次);
      else 追いかけ中 = false;
    };
    requestAnimationFrame(次);
  };

  const 帯を動かす = (すぐ) => {
    const on = side.querySelector('.sv-item.sv-on');
    if (!on) { 帯.style.opacity = '0'; return; }
    // 初回と、幅が変わった直後は動かさずに置く（上から滑ってくるのは見苦しい）
    帯.classList.toggle('sv-no-move', !!すぐ || 帯.style.opacity !== '1');
    帯.style.height = `${on.offsetHeight}px`;
    帯.style.transform = `translateY(${on.offsetTop}px)`;
    帯.style.opacity = '1';
    if (すぐ || 帯.classList.contains('sv-no-move')) {
      void 帯.offsetWidth;                    // いったん置いてから、次から動くようにする
      帯.classList.remove('sv-no-move');
    }
  };

  /** いま開いているページに当たる項目を、ピンクで囲む */
  const 選択中を印す = () => {
    const 現在 = location.pathname.replace(/\/+$/, '') || '/';
    let 当たり = null;
    for (const a of side.querySelectorAll('a.sv-item')) {
      const href = (a.getAttribute('href') || '').replace(/\/+$/, '') || '/';
      // 「/lms」はトップそのものだけ。ほかは、その下のページも含める
      const 合う = href === '/lms' ? 現在 === '/lms' : (現在 === href || 現在.startsWith(href + '/'));
      if (合う && (!当たり || href.length > 当たり.href.length)) 当たり = { el: a, href };
    }
    for (const a of side.querySelectorAll('a.sv-item')) a.classList.toggle('sv-on', a === 当たり?.el);
    帯を動かす();
  };

  /** 開いているパネルのボタンを光らせる */
  const 開いている印 = (名) => {
    for (const b of side.querySelectorAll('button.sv-item')) {
      b.classList.toggle('sv-on', b.dataset.open === 名);
    }
    if (名) {
      for (const a of side.querySelectorAll('a.sv-item')) a.classList.remove('sv-on');
      帯を動かす();
    } else {
      選択中を印す();
    }
  };

  /** サイドバーの項目を、上から順にふわっと出す */
  const 順に出す = () => {
    if (動きを減らす()) return;
    const 並び = [...side.querySelectorAll('.sv-item, .sv-label, .sv-foot')];
    並び.forEach((e, i) => {
      e.style.setProperty('--sv-i', i);
      e.classList.remove('sv-in');
      void e.offsetWidth;            // いったん止めて、もう一度頭から動かす
      e.classList.add('sv-in');
    });
    // 動き終わったら外す（付けっぱなしだと、あとで触ったとき勝手に動く）
    setTimeout(() => 並び.forEach((e) => e.classList.remove('sv-in')), 900);
  };

  const 細くするかどうか = (細い, 動かす) => {
    const 前は細い = document.documentElement.classList.contains('sv-narrow');
    document.documentElement.classList.toggle('sv-narrow', 細い);
    保存を書く(NARROW_KEY, 細い ? '1' : '');
    const b = side.querySelector('.sv-toggle');
    if (b) b.title = 細い ? 'サイドバーを広げる' : 'サイドバーを畳む';
    // 畳んだときは文字が消えるので、代わりにマウスを乗せたら名前が出るようにする
    for (const i of side.querySelectorAll('.sv-item')) {
      const t = i.querySelector('.sv-item-text')?.textContent || '';
      if (細い) i.title = t; else i.removeAttribute('title');
    }
    // 畳んだ状態から広げたときだけ、中身を順に出す（畳むときは出さない）
    if (動かす && 前は細い && !細い) setTimeout(順に出す, 120);
    // 畳む・広げるは 0.55秒かけて形が変わる。**途中で1回だけ測ると外れた値で止まる**
    // （実際に 784px まで飛んで帯が見えなくなった）。終わるまで毎コマ測り直す
    帯を追いかけさせる(700);
  };

  // スタログのメニューは、HTMLに書いてある順のまま（ログアウトが真ん中に来る）。
  // 使う順に並べ替えて、3つのまとまりに分ける。
  //   見張り   … 毎日見るもの（こちらで作ったもの）。いちばん上
  //   スタログ … 本来のメニュー
  //   外       … ここから出ていくもの。いちばん下
  const メニューの順 = ['トップ', '月表示', 'マイページ', 'メール', '設定'];
  const 外に出るもの = /ポータル|ログアウト/;

  // ★ 公開クラス一覧は #div-top-left、お問い合わせは footer の中にあり、
  //   どちらもこちらで隠しているので入口ごと消えていた。ここで足し直す。
  //   リンクはページにあればそれを使い、無いページでは決まった行き先にする
  const 隠した入口 = () => {
    const 探す = (語) => [...document.querySelectorAll('#div-top-left a, footer a')]
      .find((a) => 語.test(a.textContent))?.getAttribute('href');
    return [
      { text: '公開クラス', href: 探す(/公開クラス/) || '/lms/class/publics/', badge: '' },
      { text: 'お問い合わせ', href: 探す(/問い合わせ|問合せ/) || '/lms/contact/', badge: '' },
    ];
  };

  // ★ メールの件数も、iポータルの赤い数（未読の数）も、**ページが落ち着いたあとから**
  //   入ってくる。サイドバーを組んだ時点ではまだ空なので、そのまま出ていなかった。
  //   入ってきたら合わせ直す
  /** 「この授業」の列を、本物のボタンが出てきてから足す */
  const この授業の列を足す = () => {
    if (!side.isConnected || side.querySelector('[data-class-btn]')) return true;
    const もの = 授業のボタン();
    if (!もの.length) return false;
    const 置き場 = [...side.querySelectorAll('.sv-label')].find((p) => p.textContent === '今日のチェック');
    if (!置き場) return true;                 // 置くところが無いなら、あきらめる
    const 札 = el('p', 'sv-label'); 札.textContent = 'この授業';
    const nav = el('div', 'sv-nav sv-mine');
    nav.innerHTML = もの.map((b) =>
      `<button type="button" class="sv-item" data-class-btn="${esc(b.鍵)}">${svg(b.絵)}<span class="sv-item-text">${esc(b.名)}</span></button>`).join('');
    for (const btn of nav.querySelectorAll('[data-class-btn]')) {
      const 本物 = もの.find((x) => x.鍵 === btn.dataset.classBtn)?.el;
      if (本物) btn.addEventListener('click', () => 本物.click());
    }
    置き場.before(札, nav);
    return true;
  };

  /** 授業ページの、後から入ってくるものをひととおり片づける */
  const 遅れて来るものを待つ = () => {
    const 期限 = Date.now() + 15000;
    const 見る = () => {
      他のクラスを隠す();
      アイコンを差し替える();
      教材一覧を整える();
      授業ページを整える();
      const 済み = この授業の列を足す();
      if (!(済み && document.querySelector('.main .panel[data-sv-hide]')) && Date.now() < 期限) setTimeout(見る, 500);
    };
    見る();
  };

  const メニューのバッジを合わせる = () => {
    const 行たち = [...side.querySelectorAll('.sv-nav:not(.sv-mine) .sv-item')];
    for (const i of 本物のメニュー()) {
      const 行 = 行たち.find((a) => a.querySelector('.sv-item-text')?.textContent === i.text);
      if (!行) continue;
      let b = 行.querySelector('.sv-badge');
      if (!i.badge) { b?.remove(); continue; }
      if (!b) { b = el('span', 'sv-badge'); 行.appendChild(b); }
      if (b.textContent !== i.badge) b.textContent = i.badge;
    }
  };

  const メニューを分ける = (items) => {
    const 外 = items.filter((i) => 外に出るもの.test(i.text));
    const 中 = items.filter((i) => !外に出るもの.test(i.text));
    // 知っているものは決めた順に。知らないもの（学校が増やしたもの）は後ろに回す。
    // 「知らないから捨てる」はしない
    中.sort((a, b) => {
      const x = メニューの順.indexOf(a.text), y = メニューの順.indexOf(b.text);
      return (x < 0 ? 99 : x) - (y < 0 ? 99 : y);
    });
    return { 中, 外 };
  };

  const 行を作る = (i) =>
    `<a class="sv-item" href="${esc(i.href)}">${メニューの絵(i.text)}<span class="sv-item-text">${esc(i.text)}</span>${i.badge ? `<span class="sv-badge">${esc(i.badge)}</span>` : ''}</a>`;

  // 授業のページの右上にある、スタログ本来のボタン。
  // 押したときの中身はスタログの関数そのままなので、動きは本来のものと同じ。
  // 見つからなければ何も出さない（学校が作りを変えても、元のボタンが残るだけ）
  /** 本文のいちばん上に、横長の帯で知らせる（浮かせない。ほかの画面と同じ面に並ぶ） */
  const 伝える = (中身, 秒 = 5) => {
    document.querySelector('.sv-band')?.remove();
    const 置き場 = document.querySelector('.table-no-border.padding-md')
      || document.querySelector('.main > .container') || document.querySelector('.main');
    if (!置き場) return null;
    const b = el('div', 'sv-band', `${中身}<button type="button" class="sv-band-x" aria-label="閉じる">×</button>`);
    let 外す = null;
    const 消す = () => {
      外す?.(); 外す = null;
      b.classList.add('sv-leaving');
      setTimeout(() => b.remove(), 300);
    };
    外す = 閉じるを積む(消す);                 // Esc でも閉じる
    b.querySelector('.sv-band-x').addEventListener('click', 消す);
    // 見出しの下、中身の上に差し込む
    const 見出し = 置き場.querySelector('.sv-title');
    if (見出し) 見出し.after(b); else 置き場.prepend(b);
    if (秒) setTimeout(() => { if (b.isConnected) 消す(); }, 秒 * 1000);
    return b;
  };

  /** 出席が打てたときのお祝い。チェックが描かれる */
  const 祝う = () => 伝える(`
    <svg class="sv-check" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      <circle cx="13" cy="13" r="11" fill="none" stroke="currentColor" stroke-width="2" class="sv-check-ring"/>
      <path d="m7.5 13.5 3.6 3.6 7.4-7.8" fill="none" stroke="currentColor" stroke-width="2.4"
            stroke-linecap="round" stroke-linejoin="round" class="sv-check-tick"/>
    </svg>
    <span><b>出席が記録されました</b></span>`, 6);

  /** 「出席確認」の行で、赤い丸のあった場所に手書き風のチェックを描き、数秒で消す */
  const 手書きチェック = () => {
    const 行 = side.querySelector('[data-attend]');
    if (!行) return;
    行.querySelector('.sv-scribble')?.remove();
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', 'sv-scribble');
    s.setAttribute('viewBox', '0 0 26 26');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<path pathLength="1" d="M3.5 14.2c1.6.9 3.2 2.8 4.6 5.1 3-6.2 8-11.4 14.2-15.4"/>';
    行.appendChild(s);
    setTimeout(() => s.classList.add('sv-scribble-out'), 2800);
    setTimeout(() => s.remove(), 3400);
  };

  /** 出席確認を押したあと、打てたかどうかを少しのあいだ見張る。
      打つ窓はスタログのものなので、こちらからは「結果」でしか分からない */
  const 出席を見張る = (classId) => {
    const 終わり = Date.now() + 90000;            // 90秒だけ
    const 見る = async () => {
      const 受付中 = await 受付中か(classId).catch(() => true);
      const 今日 = await fetchToday().catch(() => []);
      const コマ = 今日.find((x) => x.classId === classId && LABELS.includes(x.label));
      if (コマ || !受付中) {
        状態 = { ...状態, 受付中: false };
        件数を出す('.sv-badge-a', '');            // 「!」を消す
        出席ボタンを整える(!!コマ, false);
        document.querySelector('.sv-band-alert')?.remove();   // 知らせの帯も引っ込める
        if (コマ) { 今日のコマ = 今日; 手書きチェック(); 祝う(); renderCard(findNow(今日), 出席率); }
        return;
      }
      if (Date.now() < 終わり) setTimeout(見る, 3000);
    };
    setTimeout(見る, 2500);
  };

  /** 出席確認。授業の右上のボタンと同じことをする。
      ・授業のページなら、そのページのボタンをそのまま押す
      ・それ以外なら、いまのコマの授業に対して、同じ関数を呼ぶ
        （checkAttendEntry はトップでも使えることを実機で確認した） */
  /** サイドバーの「出席確認」の見た目。記録済みなら押させない */
  const 出席ボタンを整える = (記録済み, 受付中) => {
    const b = side.querySelector('[data-attend]');
    if (!b) return;
    const 字 = b.querySelector('.sv-item-text');
    b.classList.toggle('sv-attend-done', 記録済み);
    b.classList.toggle('sv-attend-now', !記録済み && 受付中);   // 受付中はゆっくり光る
    b.disabled = 記録済み;
    if (字) 字.textContent = 記録済み ? '出席済み' : '出席確認';
  };

  const 出席確認する = () => {
    const 本物 = document.getElementById('checkEntryBtn');
    if (本物) {
      本物.click();
      const id = location.pathname.match(/\/lms\/class\/(\d+)/)?.[1];
      if (id) 出席を見張る(id);
      return;
    }
    const found = findNow(今日のコマ);
    const id = found?.進行中 ? found.slot.classId : null;
    if (!id) {
      伝える(found ? `いまは授業の時間ではありません（つぎは${found.slot.period}限 ${esc(found.slot.name)}）`
                   : '今日の授業は終わりです');
      return;
    }
    if (typeof window.checkAttendEntry === 'function') {
      window.checkAttendEntry(id);
      出席を見張る(id);                           // 打てたら「!」を消して、チェックを出す
    } else {
      location.href = `/lms/class/${id}`;
    }
  };

  // 授業のページの右上にある、スタログ本来のボタン。
  // 出席確認は「今日のチェック」に常に置くので、ここには残り（遅延証明）だけ
  // ★ 授業ページの本来のヘッダー（.class-menu）はサイドバーと二重なので隠している。
  //   そこにしか無かった「成績」と「先生にメールを送る」まで一緒に消えていたので、
  //   ここで拾ってサイドバーに出す。押すのは**本物**なので、動きは本来のまま。
  const 授業のボタン = () => {
    const 文字で = (sel, 字) => [...document.querySelectorAll(sel)]
      .find((e) => e.textContent.replace(/\s+/g, '').trim() === 字);
    return [
      { 鍵: 'late', 名: '遅延証明', 絵: '<circle cx="8" cy="8" r="6.4"/><path d="M8 4.4V8l2.4 1.6"/>',
        el: document.getElementById('postLateFormBtn') },
      { 鍵: 'grade', 名: '成績', 絵: '<path d="M2.5 13V6.5M6.5 13V3.5M10.5 13V8.5M14 13H2"/>',
        el: 文字で('.class-menu a[href]', '成績') },
      { 鍵: 'tmail', 名: '先生にメール', 絵: '<rect x="1.5" y="3.5" width="13" height="9" rx="1.5"/><path d="m2 4.5 6 4 6-4"/>',
        el: document.querySelector('.a-modal-teacher-mail-form') },
    ].filter((b) => b.el);
  };

  // ================= 検索 =================
  // 集めてある結果（出席率・ダイジェスト・未提出）をそのまま使うので、通信は起きない。
  // 授業のページでは、左のディレクトリも混ぜる（本物のリンクをそのまま持つ）
  const 探せるもの = () => {
    const 読む = 保存を読む;
    const out = [];
    for (const [id, r] of Object.entries(読む(RATE_KEY)?.stat || {})) {
      if (r?.name) out.push({ 種: '科目', 字: r.name, 先: `/lms/class/${id}` });
    }
    for (const m of 読む(DIGEST_KEY)?.list || []) {
      out.push({ 種: 'ダイジェスト', 字: m.回, 副: m.科目, 先: `/lms/class/${m.id}` });
    }
    for (const m of 読む(TODO_KEY)?.list || []) {
      out.push({ 種: '未提出', 字: m.name, 副: `${m.科目}・${m.回}`, 先: `/lms/class/${m.id}` });
    }
    // いま開いている授業のディレクトリ。リンクは本物をそのまま押す（中身は後から読み込まれる）
    for (const a of document.querySelectorAll('.main a.a-open-contents')) {
      const 字 = a.textContent.replace(/\s+/g, ' ').trim();
      if (字) out.push({ 種: 'この授業', 字, el: a });
    }
    return out;
  };

  const 検索を仕込む = () => {
    const 入力 = side.querySelector('.sv-find-in');
    const 受け皿 = side.querySelector('.sv-find-out');
    if (!入力 || !受け皿) return;
    let 候補 = [];
    let 選び = -1;

    const 閉じる = () => { 受け皿.hidden = true; 受け皿.innerHTML = ''; 候補 = []; 選び = -1; };

    const 印す = () => {
      [...受け皿.children].forEach((li, i) => li.classList.toggle('sv-pick', i === 選び));
      受け皿.children[選び]?.scrollIntoView({ block: 'nearest' });
    };

    // 全角と半角、空白、かっこの違いで引っかからないようにする。
    // 「5/11」で「5／11（月）」に、「J検」で「Ｊ検」に当たるように
    const ならす = (s) => String(s)
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[／]/g, '/').replace(/[（）()\[\]【】]/g, ' ')
      .replace(/[・･,、]/g, ' ')
      .replace(/\s+/g, '')
      .toLowerCase();

    const 探す = () => {
      const 語 = ならす(入力.value.trim());
      if (!語) return 閉じる();
      // 前から当たるものを上に。そのあと途中に当たるもの
      const 全部 = 探せるもの();
      const 当たり = [];
      for (const x of 全部) {
        const 位置 = ならす(`${x.字} ${x.副 || ''}`).indexOf(語);
        if (位置 >= 0) 当たり.push({ ...x, 位置 });
      }
      当たり.sort((a, b) => a.位置 - b.位置);
      // 「ゲーム」「げーむ」「geemu」「game」で、ミニゲームの入口を先頭に出す
      try {
        if (!拡張設定.gameOff && window.fruityGame?.isGameWord(入力.value)) {
          当たり.unshift({ 種: 'ミニゲーム', 字: 'フルーツたいじ', 副: 'ミニゲームを始める', game: true });
        }
      } catch (e) { console.warn('[fruity] ミニゲームの入口', e); }
      候補 = 当たり.slice(0, 12);
      選び = 候補.length ? 0 : -1;
      受け皿.innerHTML = 候補.length
        ? 候補.map((x, i) => `
            <li class="sv-find-item${i === 0 ? ' sv-pick' : ''}" data-i="${i}">
              <span class="sv-find-kind sv-kind-${x.種 === '科目' ? 'c' : x.種 === 'この授業' ? 'd' : x.種 === '未提出' ? 't' : 'g'}">${esc(x.種)}</span>
              <span class="sv-find-text"><b>${esc(x.字)}</b>${x.副 ? `<small>${esc(x.副)}</small>` : ''}</span>
            </li>`).join('')
        : '<li class="sv-find-none">見つかりません</li>';
      受け皿.hidden = false;
      置き直す();
    };

    // サイドバーの外に出してあるので、位置はこちらで入れる
    const 置き直す = () => {
      if (受け皿.hidden) return;
      const r = 入力.closest('.sv-find').getBoundingClientRect();
      受け皿.style.top = `${Math.round(r.bottom + 6)}px`;
      受け皿.style.left = `${Math.round(r.left)}px`;
    };

    const 行く = (x) => {
      if (!x) return;
      閉じる();
      入力.blur();
      if (x.game) { try { window.fruityGame.open(); } catch (e) { console.warn('[fruity] ミニゲームが開けません', e); } return; }
      if (x.el) { x.el.click(); return; }        // ディレクトリは本物を押す
      進む印を出す();
      location.href = x.先;
    };

    入力.addEventListener('input', 探す);
    入力.addEventListener('focus', () => { if (入力.value.trim()) 探す(); });
    入力.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { 入力.value = ''; 閉じる(); 入力.blur(); return; }
      if (!候補.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); 選び = (選び + 1) % 候補.length; 印す(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); 選び = (選び - 1 + 候補.length) % 候補.length; 印す(); }
      else if (e.key === 'Enter') { e.preventDefault(); 行く(候補[選び]); }
    });
    受け皿.addEventListener('mousedown', (e) => {     // click だと blur が先に来て閉じてしまう
      const li = e.target.closest('.sv-find-item');
      if (li) { e.preventDefault(); 行く(候補[+li.dataset.i]); }
    });
    入力.addEventListener('blur', () => setTimeout(閉じる, 120));
    side.addEventListener('scroll', 置き直す);
    addEventListener('resize', 置き直す);

    // どこからでも「/」で検索へ。文字を打っている最中は邪魔しない
    addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      if (document.documentElement.classList.contains('sv-narrow')) 細くするかどうか(false, true);
      入力.focus();
    });
  };

  const buildSidebar = () => {
    const items = 本物のメニュー();
    if (!items.length) return false;              // メニューが見つからなければ、何もしない（本物がそのまま残る）
    const { 中, 外 } = メニューを分ける([...items, ...隠した入口()]);
    const 授業のもの = 授業のボタン();             // 本物の要素を持っているので、一度だけ作る

    side.innerHTML = `
      <div class="sv-brand">
        <a class="sv-home" href="/lms/" aria-label="トップページへ">
          <span class="sv-logo" aria-hidden="true"></span>
          <span class="sv-brand-text"><b>fruity</b><small>見張り</small></span>
        </a>
        <button type="button" class="sv-toggle" aria-label="サイドバーを畳む">
          ${svg('<path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h11"/>')}
        </button>
      </div>

      <div class="sv-find">
        ${svg('<circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5 14 14"/>')}
        <input type="search" class="sv-find-in" placeholder="科目・教材を探す" aria-label="科目や教材を探す"
               autocomplete="off" spellcheck="false">
      </div>
      <ul class="sv-find-out" hidden></ul>

      ${授業のもの.length ? `
        <p class="sv-label">この授業</p>
        <nav class="sv-nav sv-mine">
          ${授業のもの.map((b) => `<button type="button" class="sv-item" data-class-btn="${esc(b.鍵)}">${svg(b.絵)}<span class="sv-item-text">${esc(b.名)}</span></button>`).join('')}
        </nav>` : ''}

      <p class="sv-label">今日のチェック</p>
      <nav class="sv-nav sv-mine">
        <button type="button" class="sv-item" data-attend>${メニューの絵('出席確認')}<span class="sv-item-text">出席確認</span><span class="sv-badge sv-badge-a" hidden></span></button>
        <button type="button" class="sv-item" data-open="digest">${メニューの絵('ダイジェスト')}<span class="sv-item-text">ダイジェスト</span><span class="sv-badge sv-badge-d" hidden></span></button>
        <button type="button" class="sv-item" data-open="todo">${メニューの絵('未提出')}<span class="sv-item-text">未提出</span><span class="sv-badge sv-badge-t" hidden></span></button>
        <button type="button" class="sv-item" data-open="rate">${メニューの絵('出席率')}<span class="sv-item-text">出席率</span><span class="sv-badge sv-badge-r sv-badge-quiet" hidden></span></button>
        <button type="button" class="sv-item" data-open="news">${メニューの絵('お知らせ')}<span class="sv-item-text">お知らせ</span><span class="sv-badge sv-badge-n" hidden></span></button>
      </nav>

      <p class="sv-label">スタログ</p>
      <nav class="sv-nav">${中.map(行を作る).join('')}</nav>

      <nav class="sv-nav sv-leave">${外.map(行を作る).join('')}</nav>

      <div class="sv-foot">
        <span class="sv-ring">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <circle class="sv-ring-bg" cx="18" cy="18" r="15.5"></circle>
            <circle class="sv-ring-fg" cx="18" cy="18" r="15.5"></circle>
          </svg>
          <em class="sv-ring-num">0%</em>
        </span>
        <span class="sv-foot-text"><span class="sv-quiet">今日の授業</span><b class="sv-today">—</b></span>
      </div>`;

    side.querySelector('.sv-toggle').addEventListener('click', () => {
      細くするかどうか(!document.documentElement.classList.contains('sv-narrow'), true);
    });

    // 押してすぐ重い処理を始めると、帯の動きが途中で固まってパッと飛ぶ。
    // 1コマ（約16ms）置いてから中身を作ると、動き出しが詰まらない
    const 一息おいて = (f) => requestAnimationFrame(() => requestAnimationFrame(f));

    // ページを移る前に、押した項目を光らせて棒を出す
    side.addEventListener('click', (e) => {
      const a = e.target.closest('a.sv-item, a.sv-home');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
      if (a.classList.contains('sv-home')) { 進む印を出す(); return; }   // ロゴはどの項目でもないので、帯は動かさない
      for (const x of side.querySelectorAll('.sv-item')) x.classList.toggle('sv-on', x === a);
      帯を動かす();
      進む印を出す();
    });
    // ダイジェストを押したら、行き先（授業のページ）に回の名前を持っていく。
    // パネルは開くたびに作り直されるので、body で待ち受ける
    document.addEventListener('click', (e) => {
      const a = e.target.closest('.sv-digest a[data-sv-dir]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const id = a.getAttribute('href').match(/\/class\/(\d+)/)?.[1];
      try { sessionStorage.setItem(DIR_KEY, JSON.stringify({ id, 回: a.dataset.svDir })); }
      catch (err) { /* 預けられなくても、授業のページには行ける */ }
    });

    side.querySelector('[data-attend]').addEventListener('click', 出席確認する);
    side.querySelector('[data-open="digest"]').addEventListener('click', () => { 開いている印('digest'); 一息おいて(showDigests); });
    // 授業のボタンは、本物を押したことにする（こちらで真似をしない）
    for (const b of side.querySelectorAll('[data-class-btn]')) {
      const 本物 = 授業のもの.find((x) => x.鍵 === b.dataset.classBtn)?.el;
      if (本物) b.addEventListener('click', () => 本物.click());
    }
    side.querySelector('[data-open="todo"]').addEventListener('click', () => { 開いている印('todo'); 一息おいて(showTodo); });
    side.querySelector('[data-open="rate"]').addEventListener('click', () => { 開いている印('rate'); 一息おいて(showRates); });
    side.querySelector('[data-open="news"]').addEventListener('click', () => {
      開いている印('news');
      一息おいて(showNews);
    });

    検索を仕込む();

    side.appendChild(帯);
    // 項目の高さが変わるので、帯を追いかけさせる
    for (const ev of ['pointerover', 'pointerout']) {
      side.addEventListener(ev, (e) => { if (e.target.closest?.('.sv-nav')) 帯を追いかけさせる(); });
    }
    document.body.appendChild(side);
    document.documentElement.classList.add('sv-has-side');
    // 時間割があるページ（トップ）と、それ以外（メール・マイページなど）で当てる見た目を分ける。
    // 分けないと、ここで足す「ふつうの表」の指定が時間割より強くなって壊れる
    document.documentElement.classList.toggle('sv-plain', !document.getElementById('div-top-timetable2'));
    選択中を印す();
    細くするかどうか(!!localStorage.getItem(NARROW_KEY));
    配色ボタンを置く();
    配色を当てる(最初の配色());
    項目を隠す();
    if (!document.documentElement.classList.contains('sv-narrow')) 順に出す();
    document.querySelectorAll('nav.navbar.nav1, nav.navbar.nav2').forEach((n) => n.classList.add('sv-hidden'));
    return true;
  };

  // ================= TOPの時間割 =================
  // 見た目はCSSが作る。ここでやるのは、スタログのHTMLに「足りていないもの」を差し込むことだけ。
  //   1. 見出し（アイコン＋題）        … スタログには無い
  //   2. 時限の列                      … 数字が全セルに散らばっているので、左に1列まとめる
  //   3. 曜日の印と科目の色            … CSSから色を引くための目印
  //   4. 科目のアイコン                … 文字の横に置く飾り

  const svg = (d) =>
    `<svg class="sv-ico" width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

  // 科目の色（0〜7）と同じ番号で選ぶ。中身に意味はなく、見分けるための飾り
  const ICONS = [
    '<path d="M2.5 3h4a2 2 0 0 1 2 2v8a1.6 1.6 0 0 0-1.5-1h-4.5zM13.5 3h-4a2 2 0 0 0-2 2v8a1.6 1.6 0 0 1 1.5-1h4.5z"/>',
    '<rect x="2.5" y="3" width="11" height="7.5" rx="1"/><path d="M1 13h14"/>',
    '<path d="M6.5 1.5v4L3 12.5a1 1 0 0 0 .9 1.5h8.2a1 1 0 0 0 .9-1.5L9.5 5.5v-4"/><path d="M5.5 1.5h5"/>',
    '<path d="M11 1.8 14.2 5 6 13.2H2.8V10z"/>',
    '<path d="M3 13.5V7M8 13.5V2.5M13 13.5V9.5"/>',
    '<circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8a12 12 0 0 1 0 12.4 12 12 0 0 1 0-12.4"/>',
    '<path d="M8 1.8 14 5v6L8 14.2 2 11V5z"/><path d="M2 5l6 3 6-3M8 8v6.2"/>',
    '<rect x="3" y="1.6" width="10" height="12.8" rx="1.4"/><path d="M5.6 5.2h4.8M5.6 8h4.8M5.6 10.8h3"/>',
  ];

  const 曜日 = { 月: 'mon', 火: 'tue', 水: 'wed', 木: 'thu', 金: 'fri', 土: 'sat', 日: 'sun' };

  /** 1. 見出し。スタログには無いので足す */
  // いま開いている画面の名前。どのページでも左上に必ず出す
  const 画面の名前 = () => {
    const p = location.pathname.replace(/\/+$/, '') || '/';
    const 表 = [
      [/^\/lms$/, 'Home', '今日の授業と今週の予定', '<path d="M2.5 7 8 2.5 13.5 7v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M6.3 14V9.5h3.4V14"/>'],
      [/^\/lms\/mails/, 'Mail', '受け取った連絡', '<rect x="1.8" y="3.4" width="12.4" height="9.2" rx="1.4"/><path d="m2.2 4.4 5.8 4.3 5.8-4.3"/>'],
      [/^\/lms\/profile/, 'Settings', 'スタログの設定', '<circle cx="8" cy="8" r="2.4"/><path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3"/>'],
      [/sMyPage/, 'My Page', '履修と出欠の記録', '<circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 14a5.2 5.2 0 0 1 10.4 0"/>'],
      [/^\/lms\/schedule/, 'Month', 'ひと月の予定', '<rect x="2" y="2.8" width="12" height="11.4" rx="1.6"/><path d="M2 6.4h12"/>'],
      [/^\/lms\/class\/publics/, 'Public Classes', '公開されている授業', '<circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c1.8 2 1.8 10.4 0 12.4-1.8-2-1.8-10.4 0-12.4"/>'],
      [/^\/lms\/contact/, 'Contact', 'お問い合わせ', '<path d="M8 11.5v.01"/><path d="M6.2 6a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.7-.8 1.2"/><circle cx="8" cy="8" r="6.2"/>'],
      [/^\/lms\/class\/grade/, 'Grades', '教材と得点', '<path d="M3 13.5V7M8 13.5V2.5M13 13.5V9.5"/>'],
      [/^\/lms\/class/, null, '授業のページ', '<path d="M2.5 3h4a2 2 0 0 1 2 2v8a1.6 1.6 0 0 0-1.5-1h-4.5zM13.5 3h-4a2 2 0 0 0-2 2v8a1.6 1.6 0 0 1 1.5-1h4.5z"/>'],
    ];
    for (const [re, 名, 説明, 絵] of 表) {
      if (!re.test(p)) continue;
      // 題は英語で出す。授業のページだけは科目名そのもの（日本語）
      const 題 = 名 || (document.title.split('|')[0].trim() || 'Class');
      return { 題, 説明, 絵 };
    }
    // 表に無い画面（公開クラス・お問い合わせなど）は、学校のメニューで同じ画面を探し、
    // サイドバーと同じ絵を使う
    const 同じ項目 = 本物のメニュー().find((i) => {
      try { return new URL(i.href, location.href).pathname.replace(/\/+$/, '') === p; } catch { return false; }
    });
    const 絵の素 = 同じ項目 && MENU_ICONS.find(([re]) => re.test(同じ項目.text))?.[1];
    return { 題: document.title.split('|')[0].trim() || 'fruity', 説明: '', 絵: 絵の素 || '<circle cx="8" cy="8" r="6.4"/>' };
  };

  // ★★ お問い合わせフォーム（Google フォーム）の URL。空のあいだは欄を出さない ★★
  const お問い合わせ先 = 'https://docs.google.com/forms/d/e/1FAIpQLSe17ic3KmnC3aH01UbTFf-Voo3tGeZIV0CssPQgzb2R23ZTVg/viewform';

  /** スタログの「お問い合わせ」ページの下に、fruity を作った人への入口を出す。
      学校の窓口とまちがえないよう、欄を分けて、そう書いておく */
  const お問い合わせ欄を出す = () => {
    if (!お問い合わせ先 || !/^\/lms\/contact/.test(location.pathname) || document.querySelector('.sv-contact')) return;
    const 置き場 = document.querySelector('.main > .container') || document.querySelector('.main');
    if (!置き場) return;
    const 版 = document.documentElement.dataset.svVer || '不明';
    置き場.after(el('section', 'sv-settings sv-contact', `
      <h2>Fruity へのお問い合わせ</h2>
      <p class="sv-set-lead">拡張機能 fruity の不具合・要望は、こちらへ。学校の窓口ではありません。</p>
      <div class="sv-set-card">
        <div class="sv-set-row">
          <div class="sv-set-text"><b>フォームで送る</b><small>新しいタブで Google フォームが開きます。不具合のときは、版（v${esc(版)}）も書いてください</small></div>
          <div class="sv-set-ctl"><a class="sv-set-btn" href="${esc(お問い合わせ先)}" target="_blank" rel="noopener noreferrer">フォームを開く</a></div>
        </div>
      </div>`));
  };

  /** スタログの「設定」ページに、fruity の設定欄を出す。
      入り切りはスイッチ、選ぶものは選択肢か数字の入力 */
  const 設定欄を出す = () => {
    if (!/^\/lms\/profile/.test(location.pathname) || document.querySelector('.sv-settings')) return;
    const 見出し = document.querySelector('.sv-title');
    const 置き場 = 見出し?.parentElement || document.querySelector('.main > .container') || document.querySelector('.main');
    if (!置き場) return;
    const 版 = document.documentElement.dataset.svVer || '不明';
    const 新版 = document.documentElement.dataset.svNewver;
    const 行 = (題, 説明, 操作) => `
      <div class="sv-set-row"><div class="sv-set-text"><b>${題}</b><small>${説明}</small></div><div class="sv-set-ctl">${操作}</div></div>`;
    const スイッチ = (属性, 題, on) =>
      `<label class="sv-switch"><input type="checkbox" role="switch" ${属性} aria-label="${題}" ${on ? 'checked' : ''}><span aria-hidden="true"></span></label>`;
    const 選ぶ = (k, 候補, いま) =>
      `<select class="sv-set-select" data-k="${k}" aria-label="${k}">${候補.map(([v, l]) => `<option value="${v}" ${String(v) === String(いま) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const テーマ = localStorage.getItem(THEME_KEY) || 'auto';
    const リンゴ = '<path d="M8 5c-1.5-1-4-.8-4.8 1.4-.8 2.3.4 6 2.3 7.5.9.7 1.6.4 2.5.4s1.6.3 2.5-.4c1.9-1.5 3.1-5.2 2.3-7.5C12 4.2 9.5 4 8 5z"/><path d="M8 5c0-1.2.6-2.2 1.8-2.8"/>';
    const 切替の絵 = '<rect x="1.5" y="3" width="13" height="4" rx="2"/><rect x="1.5" y="9" width="13" height="4" rx="2"/><circle cx="4" cy="5" r=".9"/><circle cx="12" cy="11" r=".9"/>';
    const sec = el('section', 'sv-settings', `
      <h2><span class="sv-set-ico">${svg(リンゴ)}</span>fruity の設定</h2>
      <p class="sv-set-lead">ここで変えたことは、このパソコンのこのブラウザにだけ保存されます。</p>
      <div class="sv-set-card">
        ${行('配色', 'パソコンの設定に合わせることもできます', 選ぶ('theme', [['auto', 'パソコンに合わせる'], ['light', 'ライト'], ['dark', 'ダーク']], テーマ))}
        ${行('動きを止める', '絵の震え・パネルのスライド・チェックの描画などを止めます', スイッチ('data-k="calm"', '動きを止める', 拡張設定.calm))}
        ${行('見張りの間隔', '出席確認を見に行く間隔（1〜30分）。変えたら再読み込みで効きます',
            `<input class="sv-set-num" type="number" inputmode="numeric" min="1" max="30" step="1" data-k="watch" value="${拡張設定.watch}" aria-label="見張りの間隔（分）"><span class="sv-set-unit">分</span>`)}
        ${行('授業ページの回の数', '1ページに出す回の数（1〜50）。0か空欄で分けません。変えたら再読み込みで効きます',
            `<input class="sv-set-num" type="number" inputmode="numeric" min="0" max="50" step="1" data-k="paging" value="${拡張設定.paging}" aria-label="1ページの回の数"><span class="sv-set-unit">回</span>`)}
      </div>
      <div class="sv-set-card">
        <h3><span class="sv-set-ico">${svg(切替の絵)}</span>サイドバーに出す項目</h3>
        ${Object.entries(項目たち).map(([k, 名]) => 行(名, '', スイッチ(`data-hide="${k}"`, `${名}を出す`, !拡張設定.hide.includes(k)))).join('')}
      </div>
      <div class="sv-set-card">
        ${行('ミニゲームを使う', '検索欄に「ゲーム」と打つと出てくる、隠しミニゲームの入口です', スイッチ('data-k="game"', 'ミニゲームを使う', !拡張設定.gameOff))}
        ${行('ゲームのバックアップのお知らせ', '最後の書き出しから1か月たったら、ゲームを開いたときにお知らせします', スイッチ('data-k="gamebk"', 'ゲームのバックアップのお知らせ', !拡張設定.gameBkOff))}
        ${行('ゲームのデータ', 'お金・強化・ステージの記録をすべて消します（元には戻せません）', '<button type="button" class="sv-set-btn" data-reset-game>データを消す</button>')}
        ${行('今日のコマのカードを出す', '画面の右下に出る「いまのコマ」の吹き出しです。切ると出なくなります', スイッチ('data-k="card"', '今日のコマのカードを出す', !拡張設定.cardOff))}
        ${行('カードの位置', '動かしたカードを、はじめの位置（右下）に戻します', '<button type="button" class="sv-set-btn" data-reset-card>位置を戻す</button>')}
      </div>
      <div class="sv-set-card">
        <h3>バージョン</h3>
        <p class="sv-set-ver">いまの版: v${esc(版)}${新版 ? ` ／ 新しい版 v${esc(新版)} があります` : ''}</p>
        <p class="sv-set-how">更新のしかた: GitHub の Releases から新しい ZIP を落とす → いま入れてあるフォルダに上書き → chrome://extensions を開く → fruity の更新ボタン（↻）を押す</p>
        <p class="sv-set-note" role="status" hidden></p>
      </div>`);
    const 注 = sec.querySelector('.sv-set-note');
    const 言う = (t) => { 注.textContent = t; 注.hidden = !t; };
    sec.addEventListener('change', (e) => {
      const t = e.target, k = t.dataset.k, h = t.dataset.hide;
      言う('');
      if (h) {
        拡張設定.hide = t.checked ? 拡張設定.hide.filter((x) => x !== h) : [...new Set([...拡張設定.hide, h])];
        項目を隠す();
      } else if (k === 'calm') {
        拡張設定.calm = t.checked;
        document.documentElement.classList.toggle('sv-calm', t.checked);
      } else if (k === 'gamebk') {
        拡張設定.gameBkOff = !t.checked;
      } else if (k === 'game') {
        拡張設定.gameOff = !t.checked;
      } else if (k === 'card') {
        拡張設定.cardOff = !t.checked;
        document.documentElement.classList.toggle('sv-no-card', 拡張設定.cardOff);
      } else if (k === 'theme') {
        if (t.value === 'auto') {
          try { localStorage.removeItem(THEME_KEY); } catch (err) { /* 消せなければそのまま */ }
          document.documentElement.dataset.svTheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        } else 配色を当てる(t.value === 'dark');
        return;
      } else if (k === 'watch') {
        const n = Math.min(30, Math.max(1, Math.round(Number(t.value)) || 3));
        t.value = n; 拡張設定.watch = n;
        言う('再読み込みすると、この間隔になります。');
      } else if (k === 'paging') {
        const n = Math.min(50, Math.max(0, Math.round(Number(t.value)) || 0));
        t.value = n; 拡張設定.paging = n;
        言う(n ? `授業のページを開き直すと、${n}回ずつになります。` : '授業のページを開き直すと、分けずに全部出ます。');
      } else return;
      拡張設定を保存();
    });
    sec.querySelector('[data-reset-game]').addEventListener('click', () => {
      if (!confirm('ミニゲームの記録（お金・強化・ステージ）を、すべて消します。\n元には戻せません。よろしいですか？')) return;
      try { window.fruityGame?.reset(); } catch (err) { /* 消せなければそのまま */ }
      言う('ゲームのデータを消しました。');
    });
    sec.querySelector('[data-reset-card]').addEventListener('click', () => {
      try { localStorage.removeItem(POS_KEY); } catch (err) { /* 消せなければそのまま */ }
      言う('戻しました。次にトップを開くと、はじめの位置に出ます。');
    });
    if (見出し) 見出し.after(sec); else 置き場.prepend(sec);
  };

  /** 左上の見出し。トップ以外にも必ず置く（置き場所が無ければ自分で作る） */
  const 見出しを置く = () => {
    let box = document.querySelector('.table-no-border.padding-md');
    if (!box) {
      // 時間割のあるページ以外。本文のいちばん上に、自分で場所を作る
      const 親 = document.querySelector('.main > .container') || document.querySelector('.main');
      if (!親) return;
      box = 親.querySelector(':scope > .sv-head-box') || el('div', 'sv-head-box');
      if (!box.parentElement) 親.prepend(box);
    }
    if (box.querySelector('.sv-title')) return;
    const { 題, 説明, 絵 } = 画面の名前();
    box.prepend(el('div', 'sv-title', `
      <span class="sv-title-icon">${svg(絵)}</span>
      <span><h1>${esc(題)}</h1>${説明 ? `<p>${esc(説明)}</p>` : ''}</span>`));
    // カテゴリと年度は見出しの行の右へ。ボタンの列は数字の置き場にする
    const 選び = document.querySelector('.margin-bottom .float-right');
    if (選び) box.querySelector('.sv-title').appendChild(選び);
  };

  /** お手本の丸ゴシックを読み込む。読めなければ Windows 標準の書体のまま（CSSの指定順で落ちる） */
  const 書体を読む = () => {
    if (document.getElementById('sv-font')) return;
    const link = el('link');
    link.id = 'sv-font';
    link.rel = 'stylesheet';
    link.referrerPolicy = 'no-referrer';      // どのサイトを見ているかを Google に渡さない
    // display=swap … 読み込みを待たずに、まず標準の書体で表示する（白い画面を出さない）
    link.href = 'https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@400;500;700;800&display=swap';
    document.head.appendChild(link);
  };

  // ボタンの列の右に、ひと目でわかる数字を並べる。
  // ここはスタログの表の外なので、書き換えても見張りは起きない
  const 数字 = { コマ: null, 率: null, 課題: null, 知らせ: null };
  /** サイドバーの件数を付け替える */
  const 件数を出す = (cls, 文字) => {
    const b = side.querySelector(cls);
    if (!b) return;
    // ★ 数が変わっても読み上げに乗っていなかった。見た目は変わらない
    if (!b.hasAttribute('role')) { b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite'); }
    if (文字 == null || 文字 === '') { b.hidden = true; return; }
    const 変わった = b.textContent !== String(文字);
    if (変わった) b.textContent = 文字;
    // 前から出ていた数が変わったときだけ、小さく弾ませる（初めて出るときは出現の動きがある）
    if (変わった && !b.hidden) { b.classList.remove('sv-bump'); void b.offsetWidth; b.classList.add('sv-bump'); }
    b.hidden = false;
  };

  const 数字を出す = () => {
    const box = document.querySelector('.margin-bottom');
    if (!box) return;
    let 枠 = box.querySelector('.sv-stats');
    if (!枠) { 枠 = el('div', 'sv-stats'); box.appendChild(枠); }
    const html = [
      ['今週の授業', 数字.コマ == null ? '—' : `${数字.コマ}コマ`],
      ['出席率', 数字.率 == null ? '集計中' : `${数字.率}%`],
      ['ダイジェスト', 数字.課題 == null ? '集計中' : `${数字.課題}件`],
      ['お知らせ', 数字.知らせ == null ? '—' : `${数字.知らせ}件`],
    ].map(([k, v]) => `<span><i>${k}</i><b>${esc(v)}</b></span>`).join('');
    if (枠.innerHTML !== html) 枠.innerHTML = html;
  };

  /** 1b. ピンクのボタンにカレンダーのアイコンを足す（お手本に合わせる） */
  const ボタンを整える = () => {
    const b = document.querySelector('.margin-bottom .btn-info');
    if (!b || b.querySelector('.sv-ico')) return;
    b.insertAdjacentHTML('afterbegin',
      svg('<rect x="2" y="2.8" width="12" height="11.4" rx="1.6"/><path d="M2 6.4h12M5.2 1.4v2.6M10.8 1.4v2.6"/>'));
  };

  /** 2. 時限の列。数字は各セルの .div-unit-index に入っているので、そこから取る */
  const 時限の列を置く = () => {
    const 見出し = document.querySelector('table.top-timetable-table tr');
    if (見出し && !見出し.querySelector('.sv-corner')) 見出し.prepend(el('td', 'sv-corner'));

    for (const tr of document.querySelectorAll('#div-top-timetable2 tr')) {
      if (tr.querySelector('.sv-period')) continue;
      const n = tr.querySelector('.div-unit-index')?.textContent.replace(/\s+/g, '') || '';
      // 何限かだけでなく、何時からかも出す（PERIODS と LENGTH_MIN から作る）
      const 開始 = PERIODS[Number(n) - 1];
      let 時刻 = '';
      if (開始) {
        const [h, m] = 開始.split(':').map(Number);
        const 終 = new Date(0, 0, 0, h, m + LENGTH_MIN);
        時刻 = `<span>${開始}</span><span>${pad(終.getHours())}:${pad(終.getMinutes())}</span>`;
      }
      tr.prepend(el('td', 'sv-period', `<b>${esc(n)}限</b>${時刻}`));
    }
  };

  /** 3・4. 曜日の印、科目の色、アイコン */
  const 色を振る = () => {
    // 日付の見出し。位置（何列目か）で決めると週を動かすたび色が変わるので、曜日で決める
    for (const td of document.querySelectorAll('td.week-data')) {
      const d = td.textContent.match(/（(.)）/)?.[1];
      if (d && 曜日[d]) td.dataset.svDay = 曜日[d];
    }

    // 名前のハッシュだと、たまたま同じ色になる科目が出る（実際にものづくり入門と
    // ロジカルライティング1Tがぶつかった）。その週に出てくる科目を並べて順に配るので、
    // 画面の中では必ず別の色になる。並べ方を決めておけば、週が変わっても色は動かない。
    const コマ = [...document.querySelectorAll('#div-top-timetable2 section')]
      .map((sec) => [sec, (sec.querySelector('a')?.textContent || '').replace(/\s+/g, '')])
      .filter(([, 名前]) => 名前);
    const 並び = [...new Set(コマ.map(([, 名前]) => 名前))].sort();
    数字.コマ = コマ.length;
    数字を出す();

    // 出欠の印。CSSは文字が読めないので、出欠の文字をここで渡して色を決めてもらう。
    // 印は色の●だけにするので、何の色かは title（マウスを乗せると出る）で補う
    const 印をつける = (sec) => {
      const 印 = sec.querySelector('.text-left span');
      const 文字 = 印?.textContent.replace(/[\s[\]]/g, '');
      if (印 && LABELS.includes(文字)) {
        sec.dataset.svAtt = 文字;
        if (印.title !== 文字) 印.title = 文字;     // 同じなら触らない（見張りを起こさない）
        return 文字;
      }
      delete sec.dataset.svAtt;
      return null;
    };

    // 列ごとに上から見ていく。「〃」は前のコマの続きなので、上の科目の色を引き継ぐ。
    // そうすると、連続するコマが同じ色のひとつながりに見える
    const 行 = [...document.querySelectorAll('#div-top-timetable2 tr')]
      .map((tr) => [...tr.querySelectorAll('td.top-timetable-table-td')]);
    const 列数 = Math.max(0, ...行.map((r) => r.length));

    const その日 = {};                      // 列ごとの「記録のあるコマ数 / 出席したコマ数」

    for (let c = 0; c < 列数; c++) {
      let 引き継ぐ色 = null;
      for (let r = 0; r < 行.length; r++) {
        const sec = 行[r][c]?.querySelector('section');
        if (!sec) { 引き継ぐ色 = null; continue; }
        // その日の出席率のために、出欠のあるコマを数える（「〃」も1コマとして数える）
        const 出欠 = 印をつける(sec);
        if (出欠) {
          const d = その日[c] || (その日[c] = { 済: 0, 出: 0 });
          d.済 += 1;
          if (出欠 === '出席' || 出欠 === '公欠') d.出 += 1;
        }

        const 名前 = (sec.querySelector('a')?.textContent || '').replace(/\s+/g, '');

        if (!名前) {
          // 「〃」。上に科目があれば同じ色にして、続きの印をつける
          if (引き継ぐ色 === null) { delete sec.dataset.svColor; delete sec.dataset.svCont; continue; }
          if (sec.dataset.svColor !== String(引き継ぐ色)) sec.dataset.svColor = 引き継ぐ色;
          if (sec.dataset.svCont !== '1') sec.dataset.svCont = '1';
          continue;
        }

        const i = 並び.indexOf(名前) % 8;
        引き継ぐ色 = i;
        sec.dataset.svColor = i;
        delete sec.dataset.svCont;

        // 「教室： 508」→「508」。先生の名前と同じ行に並べるので、短くする。
        // textContent は同じ文字でも中身を作り直すので、見張りが自分を呼び戻して
        // 無限ループになる。**直すところがあるときだけ**書き換えること
        const 教室 = sec.querySelector('.text-center');
        const 教室の文字 = 教室?.textContent || '';
        if (/教室[:：]/.test(教室の文字)) 教室.textContent = 教室の文字.replace(/教室[:：]/, '').trim();

        if (sec.querySelector(':scope > .sv-ico')) continue;
        // アイコン｜中身 の2段にするため、元の中身をまとめて包む
        const body = el('div', 'sv-body');
        while (sec.firstChild) body.appendChild(sec.firstChild);
        sec.innerHTML = svg(ICONS[i]);   // 文字の横の飾りなので aria-hidden（svg() が付けている）
        sec.appendChild(body);
      }
    }

    // その日の出席率と予定を、いちばん下の枠（7限）に書く
    const 最終行 = 行[行.length - 1] || [];
    const 予定の行 = [...document.querySelectorAll('table.table-week-data-content td')];
    for (let c = 0; c < 列数; c++) 日の枠を書く(最終行[c], その日[c], 予定の行[c]);
  };

  /** 7限の枠に、その日の出席率と予定（もとは時間割の下の表にある）を書く。
      7限に授業がある日は書かない。そのときの予定は、下の表に出たままにする */
  const 日の枠を書く = (td, d, 予定) => {
    if (!td) return;
    const 空き = !td.querySelector('section');
    const 出席 = 空き && d && d.済
      ? `<div class="sv-dayrate${d.出 < d.済 ? ' sv-dayrate-low' : ''}"><span>その日の出席</span><b>${Math.round((d.出 / d.済) * 100)}%</b></div>` : '';
    const 中 = 空き && 予定 ? [...予定.querySelectorAll(':scope > div')].map((x) => x.outerHTML).join('') : '';
    予定?.classList.toggle('sv-moved', !!中);      // 7限へ写したぶんは、下の表では消す
    let 枠 = td.querySelector('.sv-dayfoot');
    if (!出席 && !中) { 枠?.remove(); return; }
    // .div-class-name は空でも枠いっぱいの高さがあるので、その中に入れる（横に並べると下へはみ出す）
    if (!枠) { 枠 = el('div', 'sv-dayfoot'); (td.querySelector('.div-class-name') || td).appendChild(枠); }
    const 新しい = 出席 + (中 && `<div class="sv-dayplan">${中}</div>`);
    if (枠.innerHTML !== 新しい) 枠.innerHTML = 新しい;   // 同じなら触らない
  };

  /** 時間割の下にある週の予定の表。7限へ写したあと、残りが無ければ畳む */
  const 空の表を畳む = () => {
    const t = document.querySelector('table.table-week-data-content');
    if (!t) return;
    const 残り = [...t.querySelectorAll('td:not(.sv-moved)')].some((td) => td.textContent.trim());
    t.style.display = 残り ? '' : 'none';   // 予定が入ったらまた出る
  };

  // 日付の見出しと中身は別々の表。週を動かすとどちらも入れ替わるので、
  // 両方を含む親を見張る（中身だけ見ていると、見出しの時限の列が消えて縦線がずれる）
  let 見張り = null;
  let 見張る場所 = null;

  const 時間割を整える = () => {
    // 自分の書き換えで自分が呼び戻されないように、作業中は見張りを止める。
    // これを忘れると、書き換え→見張り→書き換え…で固まる
    見張り?.disconnect();
    try {
      見出しを置く();
      ボタンを整える();
      時限の列を置く();
      色を振る();
      空の表を畳む();             // 予定を7限へ写したあとで
    } finally {
      if (見張る場所) 見張り?.observe(見張る場所, { childList: true, subtree: true });
    }
  };

  const 時間割を見張る = () => {
    見張る場所 = document.querySelector('.table-responsive.other-class');
    if (!見張る場所) return;                // 授業のページなどには無いので、何もしない
    見張り = new MutationObserver(時間割を整える);
    時間割を整える();                       // この中で見張りを始める
  };

  // ================= 日・週・月の切り替え =================
  // 週はスタログの表をそのまま使う。日と月はこちらで描く。
  // どちらも「いま持っているデータ」だけで作るので、通信は増えない。
  const VIEW_KEY = 'sutalog-view';
  const 曜日名 = ['日', '月', '火', '水', '木', '金', '土'];

  let 今日のコマ = [];      // start() が入れ直す
  let 出席率 = null;        // 同上
  let 見ている月 = null;    // 「月」の画面で今どの月を見ているか

  /** 日・月の画面を置く枠。スタログの表の下に並べる（表の中ではないので見張りは起きない） */
  const 画面の枠 = (cls) => {
    const 親 = document.querySelector('.table-no-border.padding-md');
    if (!親) return null;
    let box = 親.querySelector('.' + cls);
    if (!box) { box = el('div', cls); 親.appendChild(box); }
    return box;
  };

  const タブ印 = el('span', 'sv-tabmark');

  /** 日・週・月の下のピンク。サイドバーと同じで、1枚を動かす */
  const タブ印を動かす = (すぐ) => {
    const on = document.querySelector('.sv-tabs .sv-on');
    if (!on) return;
    タブ印.classList.toggle('sv-no-move', !!すぐ || タブ印.style.opacity !== '1');
    タブ印.style.width = `${on.offsetWidth}px`;
    タブ印.style.transform = `translateX(${on.offsetLeft}px)`;
    タブ印.style.opacity = '1';
    if (すぐ || タブ印.classList.contains('sv-no-move')) {
      void タブ印.offsetWidth;
      タブ印.classList.remove('sv-no-move');
    }
  };

  const 表示を変える = (v) => {
    保存を書く(VIEW_KEY, v);
    const 親 = document.querySelector('.table-no-border.padding-md');
    if (親) 親.dataset.svView = v;
    for (const b of document.querySelectorAll('.sv-tabs [data-view]')) {
      b.classList.toggle('sv-on', b.dataset.view === v);
    }
    タブ印を動かす();
    if (v === 'day') 日を描く();
    if (v === 'month') 月を描く();
  };

  /** タブの幅が動いているあいだ、帯を毎コマ測り直して追いかけさせる */
  let タブ追い終わり = 0;
  let タブ追い中 = false;
  const タブ印を追いかけさせる = () => {
    タブ追い終わり = Date.now() + 320;
    if (タブ追い中) return;
    タブ追い中 = true;
    const 次 = () => {
      タブ印を動かす(true);
      if (Date.now() < タブ追い終わり) requestAnimationFrame(次);
      else タブ追い中 = false;
    };
    requestAnimationFrame(次);
  };

  const 切り替えを置く = () => {
    const box = document.querySelector('.margin-bottom');
    if (!box || box.querySelector('.sv-tabs')) return;
    const tabs = el('div', 'sv-tabs', [['day', '日'], ['week', '週'], ['month', '月']]
      .map(([k, t]) => `<button type="button" data-view="${k}">${t}</button>`).join(''));
    tabs.appendChild(タブ印);
    for (const ev of ['pointerover', 'pointerout']) {
      tabs.addEventListener(ev, タブ印を追いかけさせる);
    }
    box.prepend(tabs);
    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (b) 表示を変える(b.dataset.view);
    });
    表示を変える(localStorage.getItem(VIEW_KEY) || 'day');   // 最初は「日」

    // 選ばれていない画面も、手が空いたときに先に描いておく。
    // そうすると切り替えたときに作り直さずに済み、ぱっと変わる
    const 先に描く = () => { 日を描く(); 月を描く(); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(先に描く, { timeout: 3000 });
    else setTimeout(先に描く, 1200);
  };

  // ---- 日 ----
  /** 右側の「出席の状況」。今の授業があればその科目、無ければ全体を出す */
  const 出席の状況 = (rec, 並び) => {
    if (rec && rec.rate !== null) {
      return `
        <h3>出席の状況</h3>
        <p class="sv-quiet">${esc(rec.name)}</p>
        <p class="sv-big">${rec.rate}<small>%</small></p>
        <span class="sv-bar"><i style="width:${Math.max(0, Math.min(100, rec.rate))}%"></i></span>
        <p class="sv-quiet">超過まで</p>
        <p class="sv-mid ${rec.余裕 < 0 ? 'sv-over' : ''}">${rec.余裕 < 0 ? `超過 ${-rec.余裕}回` : `あと ${rec.余裕} 回`}</p>`;
    }
    if (!出席率) return '<h3>出席の状況</h3><p class="sv-quiet">出席率を集計中…</p>';

    // 今の授業が無いとき（朝や放課後）は、全体と今日のぶんを出す
    const 計 = Object.values(出席率).reduce((a, x) => ({ 出: a.出 + x.出席, 済: a.済 + x.出席 + x.欠席 }), { 出: 0, 済: 0 });
    const 全体 = 計.済 ? Math.round((計.出 / 計.済) * 1000) / 10 : null;
    const 今日済 = 並び.filter((s) => s.label).length;
    const 今日出 = 並び.filter((s) => s.label === '出席' || s.label === '公欠').length;
    const 危ない = Object.values(出席率).filter((r) => r.余裕 <= 0 && r.rate !== null);
    return `
      <h3>出席の状況</h3>
      <p class="sv-quiet">全科目</p>
      <p class="sv-big">${全体 == null ? '—' : 全体}<small>%</small></p>
      <span class="sv-bar"><i style="width:${全体 || 0}%"></i></span>
      <p class="sv-quiet">今日</p>
      <p class="sv-mid">${今日済 ? `${今日出} / ${今日済} コマ` : 'まだ記録なし'}</p>
      ${危ない.length ? `<p class="sv-quiet sv-over">あとがない科目が${危ない.length}件</p>` : ''}`;
  };

  const 日を描く = () => {
    const box = 画面の枠('sv-day');
    if (!box) return;
    const now = Date.now();
    const 並び = 今日のコマ
      .map((s) => ({ ...s, ...periodTime(s.day, s.period) }))
      .sort((a, b) => a.start - b.start);

    if (!並び.length) {
      box.innerHTML = '<p class="sv-empty">今日は授業がありません</p>';
      return;
    }

    const 今 = 並び.find((s) => now >= s.start && now < s.end);
    const 次 = 並び.find((s) => s.start > now);
    const 主役 = 今 || 次;
    const rec = 主役 && 出席率?.[主役.classId];
    const 時 = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

    const 行 = 並び.map((s) => {
      const 状態 = now >= s.end ? ['終了', 'done'] : s === 今 ? ['いま', 'now'] : s === 次 ? ['次', 'next'] : ['あとで', 'later'];
      return `
        <li class="sv-step sv-step-${状態[1]}">
          <span class="sv-when">${時(s.start)}</span>
          <span class="sv-dot" ${s.label ? `data-sv-att="${esc(s.label)}"` : ''}></span>
          <span class="sv-step-body">
            <b>${s.period}限</b> ${esc(s.name)}
            <small>${esc(s.room || '')}${s.label ? ` ・ ${esc(s.label)}` : ''}</small>
          </span>
          <span class="sv-state">${状態[0]}</span>
        </li>`;
    }).join('');

    box.innerHTML = `
      <div class="sv-day-head">
        <div>
          <span class="sv-quiet">${今 ? 'いまの授業' : 次 ? 'つぎの授業' : '今日の授業'}</span>
          <h2>${主役 ? esc(主役.name) : '今日は終わりです'}</h2>
          ${主役 ? `<p class="sv-quiet">${主役.period}限 ・ ${時(主役.start)}–${時(主役.end)}${主役.room ? ` ・ ${esc(主役.room)}` : ''}</p>` : ''}
        </div>
        ${主役 ? `<a class="sv-go" href="/lms/class/${主役.classId}">授業を開く</a>` : ''}
      </div>
      <div class="sv-day-main">
        <ol class="sv-steps">${行}</ol>
        <aside class="sv-day-side">${出席の状況(rec, 並び)}</aside>
      </div>`;
  };

  // ---- 月 ----
  const 月を描く = async () => {
    const box = 画面の枠('sv-month');
    if (!box) return;
    if (!box.children.length) box.innerHTML = '<p class="sv-empty">集めています…</p>';

    const days = await 日ごとを取る();
    const 基準 = 見ている月 || (見ている月 = new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    const 月初 = new Date(基準.getFullYear(), 基準.getMonth(), 1);
    const 始まり = mondayOf(月初);
    const 今日 = ymd(new Date());

    // 最後の週が途中で切れないよう、月末を含む週の日曜まで描く
    const 月末 = new Date(基準.getFullYear(), 基準.getMonth() + 1, 0);
    const 終わり = new Date(mondayOf(月末));
    終わり.setDate(終わり.getDate() + 7);

    let 升 = '';
    for (const d = new Date(始まり); d < 終わり; d.setDate(d.getDate() + 1)) {
      const 鍵 = ymd(d);
      const コマ = days[鍵] || [];
      const 印 = コマ.map(([, 名前, 出欠]) => `<i class="sv-mdot" data-sv-att="${esc(出欠)}" title="${esc(名前)}${出欠 ? ' ' + esc(出欠) : ''}"></i>`).join('');
      升 += `<div class="sv-mday${d.getMonth() === 基準.getMonth() ? '' : ' sv-out'}${鍵 === 今日 ? ' sv-today-cell' : ''}">
        <b>${d.getDate()}</b><span class="sv-mdots">${印}</span></div>`;
    }

    box.innerHTML = `
      <div class="sv-month-head">
        <button type="button" data-step="-1" aria-label="前の月">‹</button>
        <b>${基準.getFullYear()}年 ${基準.getMonth() + 1}月</b>
        <button type="button" data-step="1" aria-label="次の月">›</button>
        <span class="sv-quiet">色の●は出欠。灰色は記録なし</span>
      </div>
      <div class="sv-mweek">${['月', '火', '水', '木', '金', '土', '日'].map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="sv-mgrid">${升}</div>`;

    box.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      見ている月 = new Date(基準.getFullYear(), 基準.getMonth() + Number(b.dataset.step), 1);
      月を描く();
    }));
  };

  // ================= マイページのタブ =================
  // 履修状況・課題提出状況… のタブを、本文から切り離した横のバーにする。
  // 選択中のピンクは、サイドバーや日週月と同じで帯を1枚動かす
  const マイページのタブを整える = () => {
    const nav = document.querySelector('.main .nav-tabs');
    if (!nav || nav.querySelector('.sv-tabmark')) return;
    nav.classList.add('sv-mytabs');
    const 印 = el('span', 'sv-tabmark');
    nav.appendChild(印);

    const 動かす = (すぐ) => {
      const on = nav.querySelector('li.active > a') || nav.querySelector('li.active');
      if (!on) { 印.style.opacity = '0'; return; }
      // ★ offsetLeft は使えない。li に position:relative が付いているので、
      //   a の offsetParent が li になり、**いつも 0** になる（帯が左端に貼り付いた）。
      //   画面上の実寸で測って、バーの左からの距離を出す
      const r = on.getBoundingClientRect();
      const nr = nav.getBoundingClientRect();
      印.classList.toggle('sv-no-move', !!すぐ || 印.style.opacity !== '1');
      印.style.width = `${r.width}px`;
      印.style.transform = `translateX(${r.left - nr.left + nav.scrollLeft}px)`;
      印.style.opacity = '1';
      if (印.classList.contains('sv-no-move')) { void 印.offsetWidth; 印.classList.remove('sv-no-move'); }
    };
    動かす(true);

    // タブの切り替えはスタログ側がやる。class が変わったら印を追わせる
    new MutationObserver(() => 動かす()).observe(nav, { attributes: true, subtree: true, attributeFilter: ['class'] });
    nav.addEventListener('click', () => setTimeout(() => 動かす(), 0));
    addEventListener('resize', () => 動かす(true));
    nav.addEventListener('scroll', () => 動かす(true));
  };

  // ================= マイページ「履修状況」 =================
  // 前の拡張機能（sutalog-todo）がやっていた読み替えを、fruity の配色で作り直す。
  // 表はスタログのものをそのまま使い、行の色分け・ゲージ・残り回数・並べ替えを足す。
  //
  // 列は10個（実際に数えた）:
  //   0 期間 / 1 科目名・担当教員 / 2 実施期間 / 3 授業数 / 4 出席 / 5 欠席 / 6 公欠
  //   7 テスト状況 / 8 課題状況 / 9 アンケート
  //
  // 落第の線は「欠席が総コマ数の4分の1を超えたら不合格」（学生生活の手引き p.30）。
  // こちらの MIN_RATE 75% と同じ意味。
  // ================= マイページ「出欠状況」 =================
  // 作り（実際に見た）:
  //   #div-mypage-tab > table.table-default      … 月のカレンダー。7列（日〜土）
  //     td.text-center                           … 1日ぶん
  //       div.text-center                        … 「12/1」
  //       table > tr(th 1〜6) + tr(td 出席/欠席)  … 時限ごとの出欠
  //
  // 素のままだと「出席」の2文字が縦に潰れて読めないうえ、右端（金・土）が画面から溢れる。
  // 文字は title に残したまま、見た目は**色の帯**にする。色は時間割の●と同じものを使う。
  // ★ 授業ページの左下にある「他のクラス」（50件のリンク）。
  //    サイドバーの検索と科目一覧で足りるので要らない。見出しの文字でしか選べないため、
  //    ここで印を付けて、CSS で隠す
  // ================= スタログのアイコンを、fruity の線の絵に差し替える =================
  // ★ 中身を見て決めたこと。/lms/common/images/icons/ の PNG は、つやのある立体の絵で、
  //   色も赤・青・緑・橙とばらばら（消す=赤、ファイル=青、追加=緑）。
  //   ・色相を回す  → 立体のつやは残るし、意味を持つ色（赤=消す）が壊れる
  //   ・形だけ抜く  → 中が白で塗ってあり、透明なのは外側だけ。ただの丸い塊になる（試した）
  //   ・彩度を下げる → くすむだけで、平らにはならない（試した）
  //   どれも駄目だったので、絵そのものを置き換える。
  //   **表にない名前はそのまま**にする。知らない絵を壊さないため
  const PNG_ICONS = {
    add:      '<path d="M8 3v10M3 8h10"/>',
    plus:     '<path d="M8 3v10M3 8h10"/>',
    check:    '<path d="m3 8.5 3.2 3.2L13 5"/>',
    delete:   '<circle cx="8" cy="8" r="5.6"/><path d="m4.4 11.6 7.2-7.2"/>',
    minus:    '<path d="M3 8h10"/>',
    edit:     '<path d="M11.2 2.6 13.4 4.8 5.6 12.6l-3 .8.8-3z"/>',
    mail:     '<rect x="1.8" y="3.6" width="12.4" height="8.8" rx="1.4"/><path d="m2.4 4.6 5.6 4 5.6-4"/>',
    search:   '<circle cx="7" cy="7" r="4.4"/><path d="m10.4 10.4 3.2 3.2"/>',
    file:     '<path d="M9 1.8H4.4a1.4 1.4 0 0 0-1.4 1.4v9.6a1.4 1.4 0 0 0 1.4 1.4h7.2a1.4 1.4 0 0 0 1.4-1.4V5.8z"/><path d="M9 1.8v4h4"/>',
    folder:   '<path d="M1.8 4.6a1.4 1.4 0 0 1 1.4-1.4h2.6l1.6 2h5.4a1.4 1.4 0 0 1 1.4 1.4v5.8a1.4 1.4 0 0 1-1.4 1.4H3.2a1.4 1.4 0 0 1-1.4-1.4z"/>',
    download: '<path d="M8 2.6v7.4M4.8 7l3.2 3 3.2-3"/><path d="M2.6 12.8h10.8"/>',
    upload:   '<path d="M8 10.4V3M4.8 6l3.2-3 3.2 3"/><path d="M2.6 12.8h10.8"/>',
    back:     '<path d="M13.4 8H2.6M6 4.4 2.6 8 6 11.6"/>',
    link:     '<path d="M6.6 9.4a2.6 2.6 0 0 0 3.8 0l2.2-2.2a2.7 2.7 0 0 0-3.8-3.8L7.6 4.6"/><path d="M9.4 6.6a2.6 2.6 0 0 0-3.8 0L3.4 8.8a2.7 2.7 0 0 0 3.8 3.8l1.2-1.2"/>',
    info:     '<circle cx="8" cy="8" r="5.8"/><path d="M8 7.4v3.4M8 5.2v.01"/>',
    star:     '<path d="m8 2.2 1.8 3.7 4 .6-2.9 2.8.7 4L8 11.4l-3.6 1.9.7-4L2.2 6.5l4-.6z"/>',
    user:     '<circle cx="8" cy="5.4" r="2.8"/><path d="M2.8 13.6a5.2 5.2 0 0 1 10.4 0"/>',
    home:     '<path d="m2.4 7 5.6-4.6L13.6 7"/><path d="M3.8 6.2v6.4a.8.8 0 0 0 .8.8h6.8a.8.8 0 0 0 .8-.8V6.2"/>',
    copy:     '<rect x="5.4" y="5.4" width="8" height="8" rx="1.3"/><path d="M10.6 5.4V3.9a1.3 1.3 0 0 0-1.3-1.3H3.9a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.5"/>',
    clock:    '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.6V8l2.4 1.6"/>',
    lock:     '<rect x="3.4" y="7" width="9.2" height="6.6" rx="1.4"/><path d="M5.6 7V5.2a2.4 2.4 0 0 1 4.8 0V7"/>',
    key:      '<circle cx="5.4" cy="10.6" r="2.8"/><path d="m7.4 8.6 5.4-5.4M10.6 5.4l1.6 1.6"/>',
    flag:     '<path d="M3.6 14V2.4M3.6 3.2h8.2l-1.6 2.8 1.6 2.8H3.6"/>',

    // --- 2巡目。実物を並べて、何の絵かを見てから描いた ---
    member:   '<circle cx="8" cy="5.4" r="2.8"/><path d="M2.8 13.6a5.2 5.2 0 0 1 10.4 0"/>',
    members:  '<circle cx="6" cy="5.6" r="2.4"/><path d="M1.6 13.4a4.5 4.5 0 0 1 8.8 0"/><path d="M11 3.6a2.4 2.4 0 0 1 0 4.4M12 9.6a4.4 4.4 0 0 1 2.4 3.8"/>',
    members_teacher: '<circle cx="6" cy="5.6" r="2.4"/><path d="M1.6 13.4a4.5 4.5 0 0 1 8.8 0"/><path d="M11 3.6a2.4 2.4 0 0 1 0 4.4M12 9.6a4.4 4.4 0 0 1 2.4 3.8"/>',
    members_staff:   '<circle cx="6" cy="5.6" r="2.4"/><path d="M1.6 13.4a4.5 4.5 0 0 1 8.8 0"/><path d="M11 3.6a2.4 2.4 0 0 1 0 4.4M12 9.6a4.4 4.4 0 0 1 2.4 3.8"/>',
    'img-checked':  '<circle cx="8" cy="8" r="5.8"/><path d="m5.4 8.2 1.8 1.8 3.4-3.6"/>',
    'img-shared':   '<path d="M11 5.6 8 2.6 5 5.6M8 2.6v8"/><path d="M3.4 9.6v2.6a1.2 1.2 0 0 0 1.2 1.2h6.8a1.2 1.2 0 0 0 1.2-1.2V9.6"/>',
    'img-reffered': '<path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.8"/><path d="M13.4 2.6v3.2h-3.2"/>',
    mail_read:'<path d="m1.8 7 6.2-4.4L14.2 7v5.2a1.2 1.2 0 0 1-1.2 1.2H3a1.2 1.2 0 0 1-1.2-1.2z"/><path d="m1.8 7 6.2 4.2L14.2 7"/>',
    forward:  '<path d="M2.6 8h10.8M10 4.4 13.4 8 10 11.6"/>',
    chat:     '<path d="M13.6 9.4a1.4 1.4 0 0 1-1.4 1.4H5.6L2.4 13.6V3.8a1.4 1.4 0 0 1 1.4-1.4h8.4a1.4 1.4 0 0 1 1.4 1.4z"/>',
    alert:    '<path d="M8 2.6 14 13H2z"/><path d="M8 6.6v3M8 11.4v.01"/>',
    help:     '<circle cx="8" cy="8" r="5.8"/><path d="M6.4 6.4a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.6-.7 1.1M8 11.4v.01"/>',
    refresh:  '<path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.8"/><path d="M13.4 2.6v3.2h-3.2"/>',
    csv:      '<path d="M9 1.8H4.4a1.4 1.4 0 0 0-1.4 1.4v9.6a1.4 1.4 0 0 0 1.4 1.4h7.2a1.4 1.4 0 0 0 1.4-1.4V5.8z"/><path d="M9 1.8v4h4M5.4 9h5.2M5.4 11.2h3.4"/>',
    ppt:      '<path d="M9 1.8H4.4a1.4 1.4 0 0 0-1.4 1.4v9.6a1.4 1.4 0 0 0 1.4 1.4h7.2a1.4 1.4 0 0 0 1.4-1.4V5.8z"/><path d="M9 1.8v4h4M5.6 11.4V8.2h1.8a1.3 1.3 0 0 1 0 2.6H5.6"/>',
    music:    '<path d="M5.8 11.4V3.6l7-1.4v7.6"/><circle cx="4.2" cy="11.6" r="1.8"/><circle cx="11.2" cy="9.8" r="1.8"/>',
    play:     '<circle cx="8" cy="8" r="5.8"/><path d="M6.6 5.6 10.6 8l-4 2.4z"/>',
    stop:     '<circle cx="8" cy="8" r="5.8"/><rect x="6" y="6" width="4" height="4" rx=".6"/>',
    up:       '<path d="M8 13.4V2.6M4.4 6 8 2.6 11.6 6"/>',
    down:     '<path d="M8 2.6v10.8M4.4 10 8 13.4 11.6 10"/>',
    remove:   '<circle cx="8" cy="8" r="5.8"/><path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4"/>',
    grade:    '<path d="M2.5 13V6.5M6.5 13V3.5M10.5 13V8.5M14 13H2"/>',
    clip:     '<path d="M12.6 7.4 7.8 12.2a3 3 0 0 1-4.2-4.2l5.2-5.2a2 2 0 0 1 2.8 2.8l-5.2 5.2a1 1 0 0 1-1.4-1.4l4.8-4.8"/>',
    tag:      '<path d="M7.4 2.2H2.6v4.8l6.6 6.6a1.2 1.2 0 0 0 1.7 0l3.1-3.1a1.2 1.2 0 0 0 0-1.7z"/><path d="M5.2 5.2v.01"/>',
    hide:     '<path d="M2.2 2.2l11.6 11.6"/><path d="M6.3 6.4a2.2 2.2 0 0 0 3.1 3.1"/><path d="M4.3 4.5A8.4 8.4 0 0 0 1.4 8s2.6 4.2 6.6 4.2a6.6 6.6 0 0 0 3-.7M11.3 11a8.5 8.5 0 0 0 3.3-3s-2.6-4.2-6.6-4.2a6.8 6.8 0 0 0-1.6.2"/>',
    show:     '<path d="M1.4 8S4 3.8 8 3.8 14.6 8 14.6 8 12 12.2 8 12.2 1.4 8 1.4 8"/><circle cx="8" cy="8" r="2.2"/>',
    web:      '<circle cx="8" cy="8" r="5.8"/><path d="M2.2 8h11.6M8 2.2c1.7 1.9 1.7 9.7 0 11.6-1.7-1.9-1.7-9.7 0-11.6"/>',
    share:    '<circle cx="12" cy="3.8" r="1.9"/><circle cx="4" cy="8" r="1.9"/><circle cx="12" cy="12.2" r="1.9"/><path d="m5.7 7.1 4.6-2.4M5.7 8.9l4.6 2.4"/>',
    copy2:    '<rect x="5.4" y="5.4" width="8" height="8" rx="1.3"/><path d="M10.6 5.4V3.9a1.3 1.3 0 0 0-1.3-1.3H3.9a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.5"/>',
    // new.png は「NEW」という**文字の絵**。線の絵にすると読めなくなるので、置き換えない
  };

  // どの名前も通る一つの決まり。知らないものは触らない
  const アイコンを差し替える = () => {
    for (const img of document.querySelectorAll('img[src*="/images/icons/"]')) {
      if (img.dataset.svIco) continue;
      const 名 = (img.getAttribute('src').match(/\/([\w-]+)\.(?:png|gif)/) || [])[1];
      const 絵 = PNG_ICONS[名];
      if (!絵) continue;
      img.dataset.svIco = '1';
      const 箱 = el('span', 'sv-png-ico');
      箱.innerHTML = svg(絵);
      // ★ もとは `img.alt || img.title || 名` と書いていた。スタログの絵は alt="" が多く、
      //   そのせいで**ファイル名がそのまま吹き出しに出ていた**（「mail_read」「members」）。
      //   名前が無いものは飾りなので、読み上げからも外す
      const 名札 = (img.alt || img.title || '').trim();
      if (名札) 箱.title = 名札;
      else 箱.setAttribute('aria-hidden', 'true');
      img.replaceWith(箱);
    }
  };

  // ================= 授業ページの「教材一覧」 =================
  // 実物を測って分かった形（table.table-class-content、4列）
  //   0 絵 / 1 教材名 / 2 完了条件 / 3 正解率
  //   ・教材の行は4列。ファイルの行は2列（2つめが colspan=3）。
  //     そのあとに tr.toggle-area（colspan=4、ふだんは隠れている）が続く
  //   ・終わった教材は、絵の箱に **img-checked** が付く（中の i.state に PNG のチェックが敷かれる）
  //   ・正解率は div.progress。中の span に **#3F941C が直書き**されている
  //   ・ファイルは「見る」リンクのあとに、**字が「.」だけ**のダウンロードリンクが続く
  //   ・「完了条件」の列は、3科目46回ぶん調べて**すべて空**だった。空なら畳む
  const 教材一覧を整える = () => {
    for (const 表 of document.querySelectorAll('table.table-class-content')) {
      if (表.dataset.svContents) continue;
      表.dataset.svContents = '1';
      const 行たち = [...表.querySelectorAll('tbody tr')];

      // 1. 字が「.」だけのリンク。幅が数pxしかなく、指でもマウスでも当てられない。
      //    中身はダウンロード。絵と読み上げ用の名前を足して、押せる大きさにする
      for (const a of 表.querySelectorAll('a[href^="/lms/file/"]')) {
        if (a.dataset.svDl || a.textContent.trim() !== '.') continue;
        a.dataset.svDl = '1';
        // 同じ枠にいる、もう一方のリンクの字がファイルの名前。
        // ★ 行き先では見分けられない。PDF は gxFileView.php だが、
        //   .doc は本体も「.」も同じ /lms/file/… だった（実物で確かめた）。
        //   先に印を付けてから、印の無いほうを拾う
        const 名 = a.closest('.display-block')?.querySelector('a:not([data-sv-dl])')
          ?.textContent.replace(/\s+/g, ' ').trim() || 'ファイル';
        a.classList.add('sv-dl');
        a.innerHTML = svg('<path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13h10"/>');
        a.setAttribute('aria-label', `${名} をダウンロード`);
        a.title = `${名} をダウンロード`;
      }

      // 2. 棒グラフは絵でしかない。すぐ右の small に同じ数字が字で出ているので、
      //    読み上げからは外す（同じことを二度言わせない）
      for (const 棒 of 表.querySelectorAll('.progress')) 棒.setAttribute('aria-hidden', 'true');

      // 3. 終わった教材の行に印を付ける。チェックの絵だけだと見落とす。
      //    ★ 印は CSS の背景とこのクラスだけなので、**読み上げには何も出ない**
      //      （もとのスタログも PNG の背景だった）。画面に出ない字を一つ入れておく
      for (const 行 of 行たち) {
        if (行.cells.length !== 4) continue;
        const 箱 = 行.querySelector('.plugin-icon-wrapper.img-checked');
        if (!箱) continue;
        行.classList.add('sv-done');
        if (!箱.querySelector('.sv-sr')) 箱.append(el('span', 'sv-sr', '完了'));
      }

      // 4. 中身が一つも無い「完了条件」の列は畳む。
      //    ファイルの行は2つめが colspan=3 なので、そちらも1つ減らす
      const 空 = 行たち.filter((r) => r.cells.length === 4)
        .every((r) => !r.cells[2].textContent.trim() && !r.cells[2].querySelector('img, svg, i'));
      if (空) {
        const 頭 = 表.querySelectorAll('thead th');
        if (頭[2]) 頭[2].hidden = true;
        for (const 行 of 行たち) {
          if (行.cells.length === 4) 行.cells[2].hidden = true;
          else if (行.cells.length === 2 && 行.cells[1].colSpan === 3) 行.cells[1].colSpan = 2;
        }
      }
    }
  };

  // ================= 教材の画面（クイズ）=================
  // 実物（/lms/plugin/quiz/view/〈数〉）を読んで分かった形
  //   body.quiz-do > … > form#form-answers > div.qtype-N > table.table-quiz > td.do_table
  //   ・qtype-1 … 問いの文だけ（答える部品が無い）
  //   ・qtype-2 … ラジオ、qtype-3 … チェック。どちらも <label> で包まれている
  //   ・qtype-4 … textarea.form-control（記述）
  //   ・穴埋めは .table-quiz input[type="text"]（max-width 13em が当たっている）
  //   ・ファイルの提出は Dropzone（.dropzone .dz-message）。実物をまだ見ていないので触らない
  // ★ 問いの文（.div-instructions）と解説は**触らない**。
  //   触るのは「答えるための部品」だけ。教材の地は白のままなので、
  //   地や文字の色をテーマの色で塗ると、ダークで読めなくなる（過去の失敗）
  const 教材の画面を整える = async () => {
    const 枠 = document.getElementById('form-answers');
    if (!枠 || 枠.dataset.svQuiz) return;
    枠.dataset.svQuiz = '1';

    // 1. 選択肢を一つの組にして、問いの文と結びつける。
    //    いまは <label> が並んでいるだけで、読み上げでは「何の問いか」が分からない
    for (const td of 枠.querySelectorAll('.do_table')) {
      const 問 = td.querySelector('.div-instructions');
      const 選 = td.querySelectorAll('input.x-answer');
      if (!問 || !選.length) continue;
      if (!問.id) 問.id = `sv-q${td.getAttribute('question_instance_id') || 選[0].name}`;
      const 組 = 選[0].closest('div');
      if (組 && !組.getAttribute('role')) {
        組.setAttribute('role', 選[0].type === 'radio' ? 'radiogroup' : 'group');
        組.setAttribute('aria-labelledby', 問.id);
      }
    }

    // 2. 出席確認が受付中なら知らせる。
    //    教材をやっている間はサイドバーが無いので、気づく道がどこにも無かった。
    //    行き先は「中断」のリンクから取る（授業ページへ戻る道をそのまま使う）
    const 戻る先 = document.querySelector('a.a-cancel[href*="/lms/class/"]')?.getAttribute('href') || '';
    const id = (戻る先.match(/\/lms\/class\/(\d+)/) || [])[1];
    if (!id || !(await 受付中か(id))) return;
    const 札 = el('div', 'sv-quiz-note');
    札.setAttribute('role', 'status');
    // ★ 中身を入れたまま挿すと、読み上げソフトは読まないことがある。
    //   role="status" は「すでにある場所の中身が変わったとき」に読む仕掛けなので、
    //   **空で先に挿してから**、次の描画で字を入れる。
    //   （この札は受付の問い合わせを待ってから出るので、読み込みのあとに現れる）
    document.getElementById('div-questions')?.prepend(札);
    if (!札.isConnected) return;
    requestAnimationFrame(() => {
      札.innerHTML = svg('<circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v3.6M8 11h.01"/>')
        + `<span>出席確認が受付中です。終わったら<a href="${esc(戻る先)}">授業のページ</a>で忘れずに出してください。</span>`;
    });
  };

  // ================= マイページ「課題提出状況」 =================
  // 作り（実際に見た）: #div-mypage-tab > table.table-default、4列
  //   0 種別 / 1 課題・テスト名 / 2 実施日 / 3 状況
  //
  // ★ 状況の td に style="background-color:#fcf" が**直書き**されている。
  //   こちらは .main table td を background: transparent !important で塗り直しているので、
  //   その色は**すでに消えていた**。つまり今は未提出かどうかの手がかりが字だけになっている。
  //   字をバッジに包んで、意味を色で返す。
  // ★ 色は**字で決める**。直書きの色（#fcf など）で判定すると、
  //   スタログが色を変えただけで壊れる。
  // ★ 「実施日」は 1件ぶん見たかぎり空だった。並べ替えは作らない（並べる種が無い）
  const 課題提出状況を整える = () => {
    const 根 = document.getElementById('div-mypage-tab');
    if (!根) return;
    for (const 表 of 根.querySelectorAll('table.table-default')) {
      if (表.querySelector('table')) continue;      // 出欠のカレンダーは別もの
      for (const 行 of 表.querySelectorAll('tbody tr')) {
        const td = 行.cells[3];
        if (!td || td.dataset.svState || td.children.length) continue;
        const 字 = td.textContent.replace(/\s+/g, ' ').trim();
        if (!字) continue;
        // ★ 実物で出ていた字は3種類だった: 「未提出」「未完了」「完了 (100/100点)」。
        //   はじめ /未提出|未受験/ と並べて書いたら **「未完了」を取りこぼした**。
        //   頭の一文字で見るほうが短いし、漏れない
        td.dataset.svState = /^未/.test(字) ? 'warn'
          : /^(完了|提出|受験|合格)|済$/.test(字) ? 'ok'
          : 'flat';
        // 「完了 (100/100点)」は、バッジを「完了」だけにして、点は横に小さく出す。
        // ぜんぶ丸に入れると、細い列で丸が横に伸びて読みにくい
        const 組 = 字.match(/^(\S+)\s*[（(](.+)[)）]$/);
        td.textContent = '';
        td.append(el('span', 'sv-state', esc(組 ? 組[1] : 字)));
        if (組) td.append(el('small', 'sv-state-sub', esc(組[2])));
      }
    }
  };

  const 他のクラスを隠す = () => {
    const 見出し = [...document.querySelectorAll('.main .panel-heading')]
      .find((h) => h.textContent.trim() === '他のクラス');
    見出し?.closest('.panel')?.setAttribute('data-sv-hide', '');
  };

  const 出欠状況を整える = () => {
    const 根 = document.querySelector('#div-mypage-tab');
    if (!根) return;
    const 外 = [...根.querySelectorAll('table')].find((t) => t.querySelector('table'));
    if (!外) return;

    const 数 = { 出席: 0, 欠席: 0, 公欠: 0, 遅刻: 0, 早退: 0 };
    let 触った = 0;
    for (const td of 根.querySelectorAll('table table td')) {
      const 字 = td.textContent.trim();
      if (!LABELS.includes(字)) continue;
      数[字] += 1;
      if (td.dataset.svAtt) continue;             // 二度いじらない
      td.dataset.svAtt = 字;
      // ★ スタログは title に**科目名**を入れている（「データ分析演習」など）。
      //   ここで title = 字 と書くと、その科目名を**消してしまう**。実際に消していた。
      //   こちらは文字を font-size:0 で隠すので、科目名まで消えると
      //   「何の授業を休んだか」がどこからも分からなくなる。両方を残す
      const 科目 = (td.getAttribute('title') || '').trim();
      td.title = 科目 ? `${科目}　${字}` : 字;
      td.setAttribute('aria-label', td.title);    // 色だけに頼らない
      触った += 1;
    }
    if (!触った && 外.dataset.svAttDone) return;
    外.dataset.svAttDone = '1';

    // 月のまとめ。この画面には「今月どれだけ休んだか」がどこにも出ていなかった
    const 合計 = Object.values(数).reduce((a, b) => a + b, 0);
    if (!合計) return;
    const 月 = 根.querySelector('.sv-att-sum') || el('div', 'sv-att-sum');
    const 休み = 数.欠席;
    月.innerHTML = `
      <span class="sv-att-total">この月 ${合計}コマ</span>
      ${['出席', '欠席', '公欠', '遅刻', '早退'].filter((k) => 数[k]).map((k) => `
        <span class="sv-att-one"><i data-sv-att="${k}"></i>${k} ${数[k]}</span>`).join('')}
      ${休み ? `<span class="sv-att-note">欠席 ${休み}コマ（${Math.round((休み / 合計) * 1000) / 10}%）</span>` : ''}`;
    if (!月.parentElement) 外.parentElement.insertBefore(月, 外);
  };

  const 履修状況を整える = () => {
    const 表 = [...document.querySelectorAll('.main table')]
      .find((x) => /授業数/.test(x.textContent) && x.querySelector('tbody tr'));
    if (!表 || 表.dataset.svDone) return;
    表.dataset.svDone = '1';   // 同じ表を二度いじらない（見張りから何度も呼ばれる）
    表.classList.add('sv-mycourses');

    const 数 = (td) => {
      const n = Number((td?.textContent || '').replace(/[^\d]/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    // 「04/20 ～ 05/19」の終わりの日。4〜3月が1年度
    const 終わりの日 = (文字) => {
      const m = [...文字.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})/g)];
      if (!m.length) return null;
      const [, 月, 日] = m[m.length - 1];
      const 今 = new Date();
      const 年度 = 今.getMonth() + 1 >= 4 ? 今.getFullYear() : 今.getFullYear() - 1;
      return new Date(+月 >= 4 ? 年度 : 年度 + 1, +月 - 1, +日, 23, 59);
    };

    const 行たち = [];
    for (const tr of 表.querySelectorAll('tbody tr')) {
      const td = [...tr.cells];
      if (td.length < 7) continue;
      const 授業数 = 数(td[3]), 出席 = 数(td[4]), 欠席 = 数(td[5]), 公欠 = 数(td[6]);
      if (!授業数) continue;
      // 100%から始めて、欠席1回につき 1/授業数 ぶん下がる（前の拡張機能と同じ数え方）
      const 率 = Math.round(((授業数 - 欠席) / 授業数) * 1000) / 10;
      const 残り = Math.floor(授業数 / 4) - 欠席;
      const 終 = 終わりの日(td[2]?.textContent || '');
      行たち.push({ tr, 名: (td[1]?.textContent || '').trim(), 授業数, 出席, 欠席, 公欠, 率, 残り,
        終わった: !!終 && 終 < new Date() });
    }
    if (!行たち.length) return;

    for (const r of 行たち) {
      const 状態 = r.残り < 0 ? 'over' : r.残り === 0 ? 'edge' : r.残り <= 2 ? 'warn' : r.終わった ? 'done' : 'ok';
      r.tr.dataset.svRow = 状態;
      // 科目名のセルに、ゲージと残り回数を足す
      const 名セル = r.tr.cells[1];
      if (名セル && !名セル.querySelector('.sv-gauge')) {
        名セル.insertAdjacentHTML('beforeend', `
          <span class="sv-gauge"><i style="width:${Math.max(0, Math.min(100, r.率))}%"></i></span>
          <span class="sv-course-info">
            <b>${r.率}%</b>
            <em>${r.残り < 0 ? `超過 ${-r.残り}回` : r.残り === 0 ? 'あと0回' : `あと${r.残り}回`}</em>
          </span>`);
      }
    }

    // まず「今期 / 終わった科目」で分け、そのそれぞれの中で危ない順。
    // 危なさだけで並べると、今期と終わりが交互になって見出しが何度も出てしまう
    行たち.sort((a, b) => (a.終わった - b.終わった) || (a.残り - b.残り));

    const 体 = 表.querySelector('tbody');
    const 列数 = 表.querySelectorAll('thead tr:first-child th, thead tr:first-child td').length || 8;
    let 前の組 = null;
    for (const r of 行たち) {
      const 組 = r.終わった ? '終わった科目' : '今期の科目';
      if (組 !== 前の組) {
        const 見出し = el('tr', 'sv-group');
        見出し.innerHTML = `<td colspan="${列数 + 2}">${組}</td>`;
        体.appendChild(見出し);
        前の組 = 組;
      }
      体.appendChild(r.tr);
    }

    // 中身が無い列は幅を0にして畳む。消すと表ごと縮むので、列自体は残す
    const 本体行 = 行たち.map((r) => r.tr);
    for (let i = 0; i < 10; i++) {
      const 空 = 本体行.every((tr) => !(tr.cells[i]?.textContent || '').trim());
      if (!空) continue;
      for (const tr of 本体行) tr.cells[i]?.classList.add('sv-col-empty');
      // 見出しは縦2つに分かれているので、両方から探して畳む
      for (const th of 表.querySelectorAll('thead th, thead td')) {
        if (th.cellIndex === i && th.rowSpan === 2) th.classList.add('sv-col-empty');
      }
    }
  };

  // ================= 動かす =================
  /** 読み込み中の幕を外す。boot.js が描かれる前にかけてくれている。
      いきなり消すとパッと切り替わるので、淡くしてから外す */
  const 幕を外す = () => {
    const h = document.documentElement;
    if (!h.classList.contains('sv-booting')) return;
    h.classList.add('sv-booted');
    setTimeout(() => h.classList.remove('sv-booting', 'sv-booted'), 240);
  };

  // ================= 学校の人だけで動く =================
  // スタログの「設定」に登録されているメール（画面からは直せない隠し欄）で見分ける。
  // アドレスは保存しない。残すのは「確かめた」という印だけで、ログイン画面が出たら消す
  // （共用のパソコンで、次に入った人へ引き継がないため）。
  // ★ これは目安。コードを書きかえれば外せるので、ほんとうに隠したいものの守りには使わない
  const SCHOOL_KEY = 'sutalog-school-ok';
  const 学校のメールか = (doc) => {
    const 欄 = doc.querySelector('input[type="hidden"][name="mail"]');
    return 欄 ? /^[^@\s]+@gn\.iwasaki\.ac\.jp$/i.test(欄.value.trim()) : null;   // null … 欄が無くて分からない
  };
  /** @returns true=学校の人 / false=ちがう / null=確かめられなかった */
  const 学校の人か = async () => {
    const 設定ページ = /^\/lms\/profile\/?$/.test(location.pathname);
    if (!設定ページ && 保存を読む(SCHOOL_KEY)?.ok === true) return true;
    let 結果 = 設定ページ ? 学校のメールか(document) : null;
    if (結果 === null) {
      try {
        const r = await fetch('/lms/profile/', { credentials: 'same-origin' });
        if (r.ok) 結果 = 学校のメールか(new DOMParser().parseFromString(await r.text(), 'text/html'));
      } catch (e) { console.warn('[fruity] アカウントを確かめられなかった', e); }
    }
    if (結果) 保存を書く(SCHOOL_KEY, { ok: true }); else 印を消す();
    return 結果;
  };
  const 印を消す = () => { try { localStorage.removeItem(SCHOOL_KEY); } catch (e) { /* 消せなければそのまま */ } };

  /** この画面で動いてよいか。だめなら、素のスタログのままにする */
  const 動いてよいか = async () => {
    if (!document.getElementById('header-menu')) {              // ログイン画面か、教材の画面。どちらも通信はしない
      const ログイン欄 = () => !!document.querySelector('input[type="password"]');
      if (!ログイン欄() && 保存を読む(SCHOOL_KEY)?.ok === true) return true;
      // ログイン画面なら、誰かはまだ分からないので見た目だけ当てる。欄は遅れて出ることがあるので少し待つ
      for (const 期限 = Date.now() + 8000; !ログイン欄(); await new Promise((r) => setTimeout(r, 200))) {
        幕を外す();
        if (Date.now() > 期限) return false;
      }
      印を消す();
      return true;
    }
    const 結果 = await 学校の人か();
    if (結果) return true;
    const 札 = el('div', 'sv-toast', `<b>fruity</b><p>${結果 === false
      ? 'fruity は @gn.iwasaki.ac.jp のアカウントでだけ動きます。'
      : 'アカウントを確かめられなかったので、止めています。再読み込みすると、もう一度確かめます。'}</p><small>押すと消えます</small>`);
    札.setAttribute('role', 'status');
    札.addEventListener('click', () => 札.remove());
    document.body.appendChild(札);
    return false;
  };

  const start = async () => {
    if (!(await 動いてよいか())) { 幕を外す(); return; }
    書体を読む();
    document.body.appendChild(card);
    カードを動かせるようにする();

    let 受講中の画面 = false;
    // サイドバーが作れたか。作れないのは、スタログのメニューが無いページ
    // （ダイジェストや教材の画面）。そこでも**色だけは当てる**ために印を付ける。
    // サイドバーは作らない（置き場所も戻る道も無いので、作ると邪魔になる）
    if (!buildSidebar()) {
      document.documentElement.classList.add('sv-tint');
      配色ボタンを置く();
      配色を当てる(最初の配色());
      // ★ サイドバーが作れないページは2種類ある。「教材・ダイジェストの画面」と
      //   「ログイン画面」。前者は**本文の色を触らない**と決めているので（ダークで
      //   文字が消えた失敗がある）、sv-tint のままにする。
      //   ログイン画面だけは中身が決まっているので、見分けて作り替える。
      //   目印はパスワード欄。フォームは後から入ってくることがあるので少し見張る
      // ★ ロゴは1枚の絵（logo01.png 793x670）で、文字だけ消すことはできない。
      //   中を測ったら、本が 0〜402・「スタログ」が 444〜600・「STUDY LOG」が 639〜669 だった。
      //   下の 620px から先を切り落とせば STUDY LOG だけ消える（CSS 側で object-fit）。
      //   そのうえで、スタログのロゴ × fruity のロゴ、という並びにする
      const ロゴを並べる = () => {
        const 箱 = document.querySelector('.login-main');
        const img = 箱?.querySelector('img');
        if (!img || 箱.dataset.svLogo) return;
        箱.dataset.svLogo = '1';
        // 絵の在りかはページ側のURL。切り出す位置と大きさは CSS が持っている
        const 絵 = `url("${img.src}")`;
        const 本 = el('span', 'sv-login-book');
        const 字 = el('span', 'sv-login-word');
        本.style.backgroundImage = 絵;
        字.style.backgroundImage = 絵;
        // 2本の柱にする。上が絵、下が名前。大きさは CSS の --sv-mark 一つで決まる
        const 左 = el('div', 'sv-login-one');
        左.append(本, 字);
        const 右 = el('div', 'sv-login-one');
        右.append(el('span', 'sv-login-fruity'), el('span', 'sv-login-name', 'fruity'));
        const 組 = el('div', 'sv-login-logo');
        組.setAttribute('role', 'img');
        組.setAttribute('aria-label', `${img.alt || '岩崎学園スタログ'} × fruity`);
        // ★ × は文字ではなく線の絵にする。
        //   文字の「×」は、字の大きさ（font-size）と**見えている大きさ**が一致しない。
        //   測ったらインクは 0.45em しかなく、ロゴと同じ大きさにするには font-size を
        //   2.2 倍にする必要があり、しかも書体が変わると狂う。絵なら指定どおりの大きさになる
        const バツ = el('span', 'sv-login-x');
        バツ.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor"'
          + ' stroke-width="1.2" stroke-linecap="round" aria-hidden="true">'
          + '<path d="m2.6 2.6 10.8 10.8M13.4 2.6 2.6 13.4"/></svg>';
        組.append(左, バツ, 右);
        img.replaceWith(組);
      };

      // ★ 監査で出たもの。スタログ側の作りの穴なので、こちらで埋める
      const ログイン画面を整える = () => {
        // 「ログインID」「パスワード」は <label> なのに for が無く、
        // 読み上げたとき入力欄に名前が付かなかった
        for (const [名, id] of [['ログインID', 'input-login'], ['パスワード', 'input-password']]) {
          const 欄 = document.getElementById(id);
          const 札 = [...document.querySelectorAll('.login label')]
            .find((l) => l.textContent.trim().startsWith(名));
          if (欄 && 札 && !札.getAttribute('for')) 札.setAttribute('for', id);
        }
        // 自動入力の手がかりが無く、パスワード管理ソフトが入れられなかった
        const 入 = document.getElementById('input-login');
        const 鍵 = document.getElementById('input-password');
        if (入 && !入.autocomplete) 入.autocomplete = 'username';
        if (鍵 && !鍵.autocomplete) 鍵.autocomplete = 'current-password';
        // 「岩崎学園スタログ」は div で、見出しが画面に一つも無かった
        const 頭 = document.querySelector('.panel-login .panel-heading, .login .panel-heading');
        if (頭 && !頭.getAttribute('role')) {
          頭.setAttribute('role', 'heading');
          頭.setAttribute('aria-level', '1');
        }
      };

      const ログインか = () => {
        if (!document.querySelector('input[type="password"]')) return false;
        印を消す();
        document.documentElement.classList.add('sv-login');
        ロゴを並べる();
        ログイン画面を整える();
        return true;
      };
      const 今ログイン = ログインか();
      受講中の画面 = !今ログイン;
      if (!今ログイン) {
        const 期限 = Date.now() + 8000;
        const 見る = () => { if (!ログインか() && Date.now() < 期限) setTimeout(見る, 400); };
        setTimeout(見る, 400);
      }
      if (今ログイン) { 幕を外す(); return; }   // ログイン前は見た目だけ。時間割などは取りに行かない
      教材の画面を整える();      // 教材（クイズ）の画面なら、答える部品だけ整える
    }
    if (受講中の画面) {
      // 見張りも、出席率などの取得も、ここでは一切しない（カードも出ない画面）
      const 印 = () => localStorage.setItem(LESSON_KEY, String(Date.now()));
      印();
      setInterval(印, 20000);
      addEventListener('pagehide', () => localStorage.removeItem(LESSON_KEY));
      return;
    }
    const 本家のメニュー = document.getElementById('header-menu');
    if (本家のメニュー && side.isConnected) {
      メニューのバッジを合わせる();
      new MutationObserver(() => メニューのバッジを合わせる())
        .observe(本家のメニュー, { childList: true, subtree: true, characterData: true });
    }
    時間割を見張る();
    数字.知らせ = お知らせたちを読む().length;
    お知らせを見る();
    数字を出す();
    件数を出す('.sv-badge-n', 数字.知らせ || '');

    見出しを置く();
    お問い合わせ欄を出す();
    設定欄を出す();             // 設定ページだけに出す。時間割が無いページ（メール・マイページ・設定）にも見出しは置く
    マイページのタブを整える();
    // 履修状況の表は、ページが落ち着いたあとから入ってくる（タブの中身が後読み）。
    // 一度見に行っただけでは間に合わないので、現れるまで見張る
    履修状況を整える();
    const 本文 = document.querySelector('.main');
    if (本文) {
      // ponytail: 20秒で切り上げる。あとから開くモーダルの中の絵までは追わない
      const 見張り = new MutationObserver(() => { 履修状況を整える(); アイコンを差し替える(); });
      見張り.observe(本文, { childList: true, subtree: true });
      setTimeout(() => 見張り.disconnect(), 20000);   // 20秒で見張りをやめる
    }
    // 「出欠状況」はタブを押したときに入ってくる。いつ押されるか分からないので、
    // 20秒で切り上げる上の見張りとは別に、タブの枠だけをずっと見ておく（軽い）
    // ★ 授業ページの中身（.class-menu も「他のクラス」も）は、**落ち着いたあとから**入る。
    //   一度見に行っただけだと、まだ何も無くて空振りする（実際そうなっていた）。
    //   出てくるまで見に行く
    遅れて来るものを待つ();
    預かった回を開く();         // ダイジェストから来ていれば、その回を開く
    const タブの中 = document.querySelector('#div-mypage-tab');
    if (タブの中) {
      const タブを整える = () => { 出欠状況を整える(); 課題提出状況を整える(); };
      タブを整える();
      new MutationObserver(タブを整える).observe(タブの中, { childList: true, subtree: true });
    }
    // 「教材一覧」は、左のディレクトリを押すたびに入れ替わる。いつ押されるか
    // 分からないので、受け皿（#div-class-contents）だけをずっと見ておく。
    // 入れ替わったときしか動かないので軽い
    const 教材の受け皿 = document.querySelector('#div-class-contents');
    if (教材の受け皿) {
      教材一覧を整える();
      // ★ subtree まで見る必要は無い。中身は ajax で**丸ごと**入れ替わるので
      //   childList だけで足りる。subtree にしていると、こちらが付けたクラスや
      //   hidden でも呼ばれて、自分の書き込みで入り直していた
      new MutationObserver(() => { 教材一覧を整える(); 枠を畳めるようにする(); })
        .observe(教材の受け皿, { childList: true });
    }
    幕を外す();                 // ここまで来れば、見た目は当たっている
    let today = await fetchToday();
    今日のコマ = today;
    let found = findNow(today);
    renderCard(found, null);
    切り替えを置く();          // 日・週・月。中で最初の画面も描く
    const 進み具合 = () => {
      const 今日の欄 = side.querySelector('.sv-today');
      if (今日の欄) 今日の欄.textContent = `${new Set(today.map((s) => s.classId)).size}科目`;
      const 輪 = side.querySelector('.sv-ring-fg');
      const 数 = side.querySelector('.sv-ring-num');
      if (!輪 || !today.length) return;
      const 終わった = today.filter((s) => Date.now() >= periodTime(s.day, s.period).end).length;
      const 割合 = Math.round((終わった / today.length) * 100);
      const 一周 = 2 * Math.PI * 15.5;                  // 円周（r=15.5）
      輪.style.strokeDasharray = `${(割合 / 100) * 一周} ${一周}`;
      if (数) 数.textContent = `${割合}%`;
    };
    進み具合();

    let rates = null;
    attendanceRates().then((r) => {
      rates = r;
      // 全体の出席率。科目ごとの率を平均するのではなく、コマ数で足し合わせる
      const 計 = Object.values(r).reduce((a, x) => ({ 出: a.出 + x.出席, 済: a.済 + x.出席 + x.欠席 }), { 出: 0, 済: 0 });
      数字.率 = 計.済 ? Math.round((計.出 / 計.済) * 1000) / 10 : null;
      数字を出す();
      // 取りこぼしていたら、数字ではなく「?」。欠けた率を本当の率として見せない
      件数を出す('.sv-badge-r', 失敗数.rate ? '?' : 数字.率 == null ? '' : `${数字.率}%`);
      renderCard(found, rates);
      出席率 = r;
      if (localStorage.getItem(VIEW_KEY) === 'day') 日を描く();   // 率が出たら描き直す
    }).catch(落ちた());

    // ダイジェストの数は、サイドバーのバッジに出す
    未提出().then((list) => {
      // 全部の数（258件など）を出しても何もできない。この2週間のぶんだけ数える
      件数を出す('.sv-badge-t', 失敗数.todo ? '?' : list.filter((x) => x.近い).length || '');
    }).catch(落ちた());

    やるべきダイジェスト().then((list) => {
      数字.課題 = list.length;
      数字を出す();
      const b = side.querySelector('.sv-badge-d');
      const 文字 = 失敗数.digest ? '?' : list.length ? String(list.length) : '';
      if (b && 文字) { b.textContent = 文字; b.hidden = false; }
    }).catch(落ちた());

    let 前回の教材 = null;
    const loop = async () => {
      if (受講中か()) return;                      // ほかのタブで受講中。割り込まない
      today = await fetchToday();                 // 出欠のラベルは授業中に増えるので取り直す
      今日のコマ = today;
      found = findNow(today);

      if (found?.進行中) {
        const id = found.slot.classId;
        const [受付中, 教材] = await Promise.all([受付中か(id), 教材一覧(id)]);
        const 未 = 教材.filter((m) => m.得点 === '--');
        const 前 = 前回の教材;
        前回の教材 = { id, 鍵: new Set(未.map((m) => m.dir + '/' + m.name)) };
        const 新着 = (前 && 前.id === id) ? 未.filter((m) => !前.鍵.has(m.dir + '/' + m.name)) : [];
        const 記録済み = LABELS.includes(found.slot.label);
        // 受付が始まった瞬間だけ、画面の中で強く知らせる。
        // 右下のカードは見落とすので、本文のいちばん上にも横長の帯を出す（30秒）
        if (受付中 && !状態.受付中 && !記録済み) {
          card.classList.add('sv-flash');
          const 帯 = 伝える(`<span class="sv-band-strong">出席確認が流れました</span>
            <span>${esc(found.slot.name)}</span>
            <button type="button" class="sv-band-go">出席を打つ</button>`, 30);
          帯?.classList.add('sv-band-alert');
          帯?.querySelector('.sv-band-go')?.addEventListener('click', 出席確認する);
        }
        状態 = { 受付中, 新着: 新着.length ? 新着 : 状態.新着 };
      } else {
        状態 = { 受付中: false, 新着: [] };
        前回の教材 = null;
      }
      renderCard(found, rates);
      進み具合();
      // 打ち終わっていれば「!」は出さない（見回りは3分おきなので、ここでも確かめる）
      const 記録済み = !!found?.進行中 && LABELS.includes(found.slot.label);
      件数を出す('.sv-badge-a', 状態.受付中 && !記録済み ? '!' : '');
      出席ボタンを整える(記録済み, 状態.受付中);
      if (localStorage.getItem(VIEW_KEY) === 'day') 日を描く();   // 「いま」が進むので描き直す
    };

    await loop();
    setInterval(loop, WATCH_MS);
  };

  start().catch((e) => {
    document.documentElement.classList.remove('sv-booting', 'sv-booted');   // 転んでも幕は外す
    console.warn('[スタログ見張り]', e);
  });

  // 動作確認用。コンソールで sutalogCheck() を実行すると中身が見られる
  window.sutalogCheck = async () => {
    const today = await fetchToday();
    const found = findNow(today);
    const out = { 今日のコマ: today, いま: found, メニュー: 本物のメニュー() };
    if (found) out.受付中 = await 受付中か(found.slot.classId);
    console.log(out);
    return out;
  };
})();
