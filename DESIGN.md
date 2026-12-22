---
name: fruity
description: 学校の授業管理サイトの上に後から被せる、丸くて静かな見張り
colors:
  accent: "#c2306f"
  accent-hover: "#b52a67"
  accent-soft: "#fbdce9"
  accent-deep: "#8e1d52"
  accent2: "#cc3a7a"
  link: "#c2306f"
  focus: "#a4205a"
  bg: "#f6f3f7"
  surface: "#ffffff"
  surface-2: "#faf7fb"
  surface-3: "#ece7ef"
  line: "#ddd5e2"
  edge: "#efe8f2"
  text: "#1d1a22"
  muted: "#5a5463"
  faint: "#8b8396"
  ok: "#3d5a0a"
  ok-bg: "#e3f1c8"
  warn-fg: "#825300"
  warn-bg: "#fdf0d6"
  over: "#b42318"
  logo-a: "#d9407f"
  logo-b: "#359222"
  dark-accent: "#247d14"
  dark-accent-hover: "#1f6e11"
  dark-accent-soft: "#1e3317"
  dark-accent-deep: "#b3f0a0"
  dark-accent2: "#2f9a1b"
  dark-link: "#b3f0a0"
  dark-focus: "#93e87e"
  dark-bg: "#121214"
  dark-surface: "#1b1b1f"
  dark-surface-2: "#222227"
  dark-surface-3: "#2c2c33"
  dark-line: "#34343c"
  dark-edge: "#2f2f37"
  dark-text: "#f3f0f5"
  dark-muted: "#bdb8c6"
  dark-faint: "#8a8398"
  dark-ok: "#cfe86a"
  dark-ok-bg: "#25331a"
  dark-warn-fg: "#ffd166"
  dark-warn-bg: "#3a2c14"
  dark-over: "#ff9f94"
  dark-logo-a: "#359222"
  dark-logo-b: "#cc3a7a"
typography:
  display:
    fontFamily: "M PLUS Rounded 1c, Segoe UI Variable Text, Segoe UI, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "38px"
    fontWeight: 700
    lineHeight: 1.2
  headline:
    fontFamily: "M PLUS Rounded 1c, Segoe UI Variable Text, Segoe UI, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.4
  title:
    fontFamily: "M PLUS Rounded 1c, Segoe UI Variable Text, Segoe UI, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "M PLUS Rounded 1c, Segoe UI Variable Text, Segoe UI, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "M PLUS Rounded 1c, Segoe UI Variable Text, Segoe UI, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.3
rounded:
  r1: "8px"
  r2: "12px"
  r3: "16px"
  pill: "999px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.r2}"
    padding: "12px"
    typography: "{typography.title}"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "#ffffff"
  icon-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.r2}"
    width: "44px"
    height: "44px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "10px 14px"
    height: "44px"
  nav-item-on:
    textColor: "#ffffff"
  badge:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    padding: "2px 7px"
    typography: "{typography.label}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.r3}"
    padding: "16px"
    width: "280px"
  input-search:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.text}"
    rounded: "{rounded.r2}"
    padding: "0 8px"
    height: "34px"
  input-search-focus:
    backgroundColor: "{colors.surface}"
  choice-row:
    backgroundColor: "transparent"
    textColor: "inherit"
    rounded: "{rounded.r2}"
    padding: "10px 14px"
    height: "48px"
---

# Design System: fruity

## Overview

**Creative North Star: "fruity"**

fruity は、学校の授業管理サイトの上に後から被せる一枚の層です。下にあるのは他人が作った画面で、こちらはそれを消すのではなく、**見やすく整え直す**。だから配色システムの仕事は「新しい世界を作る」ことではなく、「すでにある画面に秩序を与える」ことになります。名前の由来はユーザー自作のタスク管理アプリ fruity で、ライトの苺ピンクはその配色から直接持ってきています。

気分は**整っている・読める・速い**。装飾を足して楽しくするのではなく、散らばっていたものを数えて揃えることで気持ちよくします。実際この配色システムは「13種類あった文字サイズを5段に」「14種類あった角丸を3段に」というところから生まれました。ばらけた値を減らすことが、この系の主な仕事です。

配色は2つあり、**ライトは苺ピンク、ダークは葉ミドリ**です。ダークをピンクのままにせず緑に振り替えたのは意図的で、これは確定しています。2つの配色は同じ変数名を共有し、ダークは値だけを差し替えます。そのため、新しく何かを作るときは**必ず変数を通す**必要があります。値を直に書いた瞬間、もう一方の配色で壊れます。

アンチリファレンスは学校の授業管理サイト本体の既定の見た目です。とくに**つやのある立体のPNGアイコン**。グラデーションと落ち影で立体に見せる絵で、51個すべてを線の絵に置き換えました。

**Key Characteristics:**
- 文字は5段、角丸は3段。新しく書くときもこの中から選ぶ
- 同じ変数名で2配色。ライト＝苺ピンク、ダーク＝葉ミドリ
- 地に使う色と文字に使う色を別に持つ
- ふだんは平ら。浮いているものと、触ったものだけ影が付く
- 下にある学校の授業管理サイトの中身そのものには触らない

## Colors

苺と葉の2色が軸で、どちらも fruity のロゴの中に実際にある色です。地は無彩色に近い紫みがかった白（ライト）か、ほぼ無彩色の黒（ダーク）で、色は**役割のあるところにだけ**置きます。

### Primary
- **苺ピンク** / **葉ミドリ**（`accent` / `dark-accent`）: 帯・ボタン・バッジの**地**になる色。白い文字を乗せるので、白に対して 4.5 を切らない範囲でいちばん明るい値を選んであります（ピンク 5.32、緑 5.23）。これより明るくすると白文字が読めなくなります。
- **苺ピンク（濃）** / **葉ミドリ（淡）**（`accent-deep` / `dark-accent-deep`）: 数字や強調の**文字**になる色。地に対して 11.3 / 14.2。
- **`accent-soft`**: 検索欄の地、進捗の空の部分、知らせの札の地。主役色をいちばん薄くしたもの。
- **`accent2`**: 帯のグラデーションのもう一方の端。単独では使いません。

### Secondary
- **`link`**: 本文のリンクと、文字として使う主役色。**ライトでは `accent` と同じ値ですが、ダークでは別物です**（`#b3f0a0`）。ダークの地は暗いので、濃い緑のままだと 3.3 にしかならず読めません。
- **`focus`**: キーボードで辿っているときの輪郭。`accent` より少し強い色。

### Tertiary
- **`ok` / `ok-bg`**: 終わったこと、達成したこと。教材一覧のチェックと行の棒、正解率の棒。ダークでは主役色も緑なので、**色あい 85° → 72°** と黄色に寄せて「選択中（濃い緑の塗り）」と見分けられるようにしてあります。
- **`warn-fg` / `warn-bg`**: 気をつけるもの。期限が近い、未提出が多い。
- **`over`**: 超えてしまったもの。期限切れ。
- **`logo-a` / `logo-b`**: ロゴの文字のグラデーション。ライトは「ピンク→緑」、ダークは「緑→ピンク」と向きが逆になります。

### Neutral
- **`bg`**: 画面全体の地。
- **`surface`**: カード・パネル・表の面。
- **`surface-2`**: 行のホバー、見出しの帯、小さく沈めた面。
- **`surface-3`**: さらに一段沈めた面。
- **`line`**: 枠線。**`edge`**: それより淡い仕切り。**`grid` / `grid2`**: 表の罫。
- **`text`** / **`muted`** / **`faint`**: 本文・添え字・ごく薄い字。

### 役割の色
出欠（`att-ok` / `att-no` / `att-pub` / `att-late`）と、科目8色（`c0`〜`c7`）・曜日7色が別にあります。科目と曜日の色に意味はなく、見分けるためだけのものです。出欠の4色は**意味を持つ**ので、監査で 3:1 を満たすところまで濃くしてあります（元は 2.26〜3.91）。

### Named Rules

**地と文字を分ける規則。** 主役色は `accent`（地に使う）と `link`（文字に使う）の2本を持ちます。ライトでは同じ値なので混ぜても気づきませんが、ダークでは `accent` を文字にした瞬間に 3.3 まで落ちます。**この間違いは3回起きました**（クラス一覧、ページ送り、全体監査）。文字に色を付けるときは `link` か `accent-deep` を使います。

**白い地の規則。** 学校の授業管理サイトが作る中身（教材本文、提出課題）は、ダークでも白いままです。そこに乗せるものに `--sv-surface` や `--sv-text` を使うと、暗い箱と明るい文字が白地に乗って消えます。白い地の上では `rgb(var(--sv-glow) / 透かし)` だけを使います。主役色の中身を薄く重ねるだけなので、どちらの配色でも読めます。

**4段の透かしの規則。** その透かしは4段だけです。`--sv-wash` 0.08（地にほのかに敷く）、`--sv-wash-on` 0.14（選んであるものの地）、`--sv-wash-edge` 0.45（控えめな枠。ラジオや字など、ほかにも手がかりがあるとき）、`--sv-wash-line` 0.75（枠が唯一の手がかりのとき）。**0.75 は数えて出した数**で、白地で 3:1 に届く最小はライト 0.66 / ダーク 0.71、両方通るところを取ってあります（3.53 / 3.26）。目分量で決めると枠が 1.65 まで落ちます。実際そうなっていました。`box-shadow` の光やにじみ（0.20〜0.55）はこの段に入れません。別の家族です。

## Typography

**Display / Body Font:** M PLUS Rounded 1c（Google Fonts から読み込み、`Segoe UI Variable Text` → `Segoe UI` → `Yu Gothic UI` → `Meiryo` → `system-ui` に落ちる）

**Character:** 丸ゴシック一本。学校の画面の固さを和らげるために選んであります。装飾書体や明朝は使いません。

**この書体は 400 / 500 / 700 しかありません。** 600 と 800 を書いても、ブラウザが近いほうへ寄せるか合成するだけです。

### Hierarchy
- **Display**（700, 38px）: 画面のタイトル。パネルの大見出し。
- **Headline**（700, 20px）: 小見出し、ブランド名。
- **Title**（700, 15px）: 項目名、少し大きい本文、ボタンの字。
- **Body**（400〜500, 13px）: 本文。いちばんよく使う段。
- **Label**（700, 11px）: バッジ、添え字、注記。

### Named Rules

**5段の規則。** 10 / 10.5 / 11 / 12 / 12.5 / 13 / 14 / 15 / 16 / 18 / 20 / 22 / 38px の13種類が散らばっていたものを、近いものごとに5段へ寄せました。新しく書くときも `--sv-t1`〜`--sv-t5` から選びます。px を直に書かないこと。

**3つの太さの規則。** 400・500・700 だけを使います。600 と 800 は書いても出ません。

## Layout

サイドバーは左に固定幅 **208px**（畳むと **72px**）。本文はそのぶん右にずれます。パネルはサイドバーの右端から **380px**、カードは右下に **280px** で固定。

**畳む幅は 1150px、サイドバーを隠す幅は 900px。** この2つだけが寸法の分かれ目で、ほかに指定した断ち切りはありません。

当たり判定は **44px** を下限にします。マウスでの見た目は小さくても構いませんが、`@media (pointer: coarse)` のときは 44px まで広げます（指で押す場合）。

**余白には宣言された段がありません。** 実際に使われているのは 4 / 6 / 8 / 10 / 12 / 14 / 16 / 18px で、ゆるく偶数に寄ってはいるものの、文字や角丸のように変数で縛られてはいません。足すときは近い値に合わせてください。

## Elevation & Depth

ふだんは**平ら**です。表・行・欄・入れ物は 1px の線（`line` / `edge`）だけで区切ります。

影が付くのは2つの場合だけです。ひとつは**本当に浮いているもの** — カード、パネル、帯、配色ボタン、検索の候補。もうひとつは**触ったとき** — ホバーで少し持ち上がり、影が差します。押すと `scale(.97)` まで縮んで影が消えます。

### Shadow Vocabulary
- **ふつうの影**（`box-shadow: 0 8px 24px rgba(60, 30, 60, .12)`、ダークは `rgba(0, 0, 0, .35)`）: 浮いている入れ物すべて。変数は `--sv-shadow`。
- **主役色の光**（`box-shadow: 0 6px 18px rgb(var(--sv-glow) / .36〜.45)`）: 主役色で塗られたものがホバーされたとき、または帯が動いたとき。影ではなく**その色のにじみ**として見えます。
- **縁取り**（`box-shadow: 0 0 0 2px var(--sv-surface)`）: 絵に重なる小さな印（達成のチェックなど）が、下の絵に埋もれないよう地の色で縁を付けるもの。

### Named Rules

**平らが既定の規則。** 面は止まっているあいだ平らです。影は状態への返事としてだけ現れます。装飾として置かないこと。

## Shapes

角丸は**3段**です。`r1` 8px（小さな押せるもの、入れ子の中）、`r2` 12px（ボタン・欄・行）、`r3` 16px（カード・パネル・帯などの入れ物）。14種類ばらけていたものをここへ寄せました。

例外が2つだけあります。**999px の丸薬**（バッジ、進捗の棒）と、**2〜4px の細いもの**（棒グラフの芯、点）。この2つは別ものとして扱い、3段には数えません。

線の絵（アイコン）は 16×16 の升目に、`stroke-width: 1.6`、両端と角は丸。塗りは使いません。

## Components

手ざわりは**落ち着いていて、確か**。騒がしく動かず、押したことは必ず分かる。

### Buttons
- **Shape:** 角丸 12px（`r2`）。丸い四角で、丸薬型にはしません。
- **Primary:** 主役色の地に白い文字（`accent` / `#fff`）、`padding: 12px`、太さ 700、15px。
- **Hover / Focus:** 0.12秒（`--sv-fast`）で `accent-hover` へ。浮くものは `translateY(-2px)` と主役色のにじみが付きます。焦点の輪郭は 2px の `accent`、2px 離して出します。
- **Active:** `scale(.97)`。影は消えます。この数字はすべての押せるものに共通です。
- **Icon button:** 44×44、地は `surface`、絵は `muted`。ホバーで `accent-soft` の地に `accent` の絵。

### Cards / Containers
- **Corner Style:** 16px（`r3`）
- **Background:** `surface`
- **Shadow Strategy:** `--sv-shadow`（Elevation の「ふつうの影」）
- **Border:** 1px `line`
- **Internal Padding:** 16px。パネルの中身は 12px。

### Inputs / Fields
- **Style:** 高さ 34〜44px、角丸 12px、枠は 1px `line`。検索欄だけは地が `accent-soft` で、枠線の内側に主役色が薄く敷かれます。
- **Focus:** 枠ごと光る。欄そのものの `outline` は消し、**包んでいる枠**の色を `accent` にして地を `surface` に戻します（二重の輪郭にしないため）。それ以外の欄は 2px の `accent` の輪郭。
- **Error:** 2px の枠（`att-no`）。色だけに頼らず太さでも伝えます。
- **Disabled:** 地を `surface-2`、文字を `muted`、`cursor: not-allowed`。薄くするのではなく「いまは触れない」と見せます。

### Navigation
- 1項目 44px、角丸 12px、太さ 500 の 14px。
- 選ばれている項目の地は塗りません。**帯を1枚だけ置いて動かします**（下記）。
- ホバーでは地を変えず、文字だけ `link` にします。

### 選択の帯（Signature Component）
サイドバーで選ばれている項目を示すのは、項目ごとの背景ではなく**1枚の帯**です。`position: absolute` の 1枚を `transform` で動かすので、選び直すとパッと切り替わらずに**滑って**見えます。地は `accent` から `accent2` への横グラデーション、下に主役色のにじみ、上端に 1px の白いハイライト。

### 選択肢の行（教材画面）
教材のクイズでは、選択肢が `<label>` で包まれているので押すことはできました。足りなかったのは大きさです。1行1つ、高さ 48px（指なら 56px）の帯にして、選んであるものは枠を 2px にし、字も太くします。**色だけで選択を示しません。**

## Do's and Don'ts

### Do:
- **Do** 文字の大きさは `--sv-t1`〜`--sv-t5` の5段から、角丸は `--sv-r1`〜`--sv-r3` の3段から選ぶ。
- **Do** 文字に色を付けるときは `--sv-link` か `--sv-accent-deep` を使う。`--sv-accent` は地のための色。
- **Do** 学校の授業管理サイトが作る白い地の上では `rgb(var(--sv-glow) / 透かし)` だけを使い、その透かしは `--sv-wash` / `--sv-wash-on` / `--sv-wash-edge` / `--sv-wash-line` の4段から選ぶ。
- **Do** 動きの長さと曲線は `--sv-fast` / `--sv-base` / `--sv-exit` / `--sv-slow` / `--sv-ease` / `--sv-pop` から選ぶ。新しい秒数を書かない。
- **Do** 押せるものは 44px を下限にし、`@media (pointer: coarse)` では必ず 44px まで広げる。
- **Do** 意味を持つ色（出欠、達成、期限）は、形か太さか字でも同じことを伝える。
- **Do** `@media (prefers-reduced-motion: reduce)` を、動きを足すたびに同じ場所に書く。

### Don't:
- **Don't** つやのある立体の絵を使う。アイコンは 16×16 の升目に `stroke-width: 1.6` の線だけで描く。塗らない、影を付けない。
- **Don't** 色を直に書く。`#3F941C` のような値は、もう一方の配色で必ず壊れる。変数を通す。
- **Don't** 教材本文の色を一括で上書きする。学校の授業管理サイトが作る中身の地と文字には触らない。
- **Don't** `--sv-accent` を文字色にする。ダークで 3.3 まで落ちる。
- **Don't** `font-weight: 600` や `800` を書く。この書体は 400 / 500 / 700 しかなく、出ない。
- **Don't** 透かしの値をその場で決める。枠に使うなら `--sv-wash-line`（0.75）。これを下回ると、白地で 3:1 に届かない。
- **Don't** 角丸に新しい値を足す。例外は 999px の丸薬と 2〜4px の細いものだけ。
- **Don't** 装飾として影を置く。影は「浮いている」か「触られた」のどちらかの返事。
