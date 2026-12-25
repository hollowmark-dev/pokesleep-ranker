# ゲームデータの出典と確認メモ

`docs/js/data/` 配下のマスタデータを、いつ・どこで確認したかの記録。
ゲーム側のアップデートで値が変わったら、ここも一緒に更新する。

**確認日: 2026-09-11**（ゲーム側は Ver.3.8.0 / 2026-09-09 適用後の状態）

---

## 1. サブスキル（`SUBSKILLS`）— 17種

| 項目 | 結果 |
|---|---|
| 件数 | 17種（金7 / 青6 / 白4） |
| 出典 | ポケモンスリープ攻略・検証Wiki「サブスキル」 <https://wikiwiki.jp/poke_sleep/サブスキル><br>Game8「サブスキルのおすすめと色(レア度)の解説」 <https://game8.jp/pokemonsleep/542681> |

2サイトで完全一致。SPEC.md に列挙されている17個のidとも過不足なく対応した（id の増減なし）。

**レアリティの呼び方について。** ゲーム内の枠の色は **金 / 青 / 白** の3色で、「銀」という色は存在しない。
SPEC.md の型が `'gold' | 'silver' | 'white'` なので、**青 → `silver`** として格納している。
UI で色名を出す場合は「青」と表示するのが実機に忠実。

内訳:

- 金(gold): きのみの数S / おてつだいボーナス / げんき回復ボーナス / 睡眠EXPボーナス / リサーチEXPボーナス / ゆめのかけらボーナス / スキルレベルアップM
- 青(silver): おてつだいスピードM / 食材確率アップM / スキル確率アップM / スキルレベルアップS / 最大所持数アップL / 最大所持数アップM
- 白(white): おてつだいスピードS / 食材確率アップS / スキル確率アップS / 最大所持数アップS

---

## 2. サブスキルの解放レベル（`SUBSKILL_UNLOCK_LEVELS`）— **仕様変更あり**

| 項目 | 結果 |
|---|---|
| 現行値 | **10 / 25 / 50 / 70 / 80** |
| 旧値 | 10 / 25 / 50 / 75 / 100 |
| 変更時期 | **Ver.3.6.0（2026-06-25）** |
| 出典 | 公式「Update Contents (version 3.6.0)」 <https://www.pokemonsleep.net/en/news/343133383535303430313835333033303436/><br>（原文: "Unlocks at Lv. 75 → unlocks at Lv.70" / "Unlocks at Lv. 100 → unlocks at Lv.80"）<br>ポケモンスリープ攻略・検証Wiki / Game8 も現行値を 10・25・50・70・80 と記載 |

SPEC.md に既定値として書かれている `[10, 25, 50, 75, 100]` は**旧仕様**。
実装では現行値を `SUBSKILL_UNLOCK_LEVELS` に入れ、旧値は
`SUBSKILL_UNLOCK_LEVELS_LEGACY` として残した（古いスクショを読んだときの参考用）。
SPEC.md の方針どおり、**OCRで実際に読めた解放レベルがあればそちらを優先**すること。

ユーザーのスクショに「Lv.50 / 70 / 80」のロックタグが見えていたという報告とも一致する。

同じ Ver.3.6.0 でポケモンのレベル上限も 65 → 70 に引き上げられている。
公式は「Lv.80 以降に、サブスキルとは別のボーナスを追加することを検討中」としているので、
将来また変わる可能性がある。

---

## 3. せいかく（`NATURES`）— 25種

| 項目 | 結果 |
|---|---|
| 件数 | 25種（上昇/下降あり20種 + 補正なし5種） |
| 補正なし | がんばりや / すなお / てれや / きまぐれ / まじめ |
| 出典 | ポケモンスリープ攻略・検証Wiki「せいかく」 <https://wikiwiki.jp/poke_sleep/せいかく><br>ポケらく「性格の種類・補正効果とタイプ別おすすめ」 <https://pokemongo-raku.com/post122662> |

2サイトで25件すべて一致（上昇ステータス・下降ステータスとも）。
5ステータス（おてつだいスピード / 食材おてつだい確率 / メインスキル発生確率 / げんき回復量 / EXP獲得量）
から上昇1・下降1を選ぶ 5×4 = 20通りがすべて存在し、重複も欠落もないことをスクリプトで検証済み。

---

## 4. メインスキル（`MAIN_SKILLS`）— 36件

| 項目 | 結果 |
|---|---|
| 出典 | Game8「スキル一覧」 <https://game8.jp/pokemonsleep/542636><br>ポケモンスリープ攻略・検証Wiki「メインスキル」 <https://wikiwiki.jp/poke_sleep/メインスキル><br>ポケらく「ビルドアップ(料理アシストS)」 <https://pokemongo-raku.com/post143163><br>ポケらく「サイコブレイク(きのみゾーン)」 <https://pokemongo-raku.com/post160226> |

- 依頼にあった **料理チャンスS** は収録済み（`cooking_chance_s`）。
- ヘラクロスの **ビルドアップ** は基底スキルが **料理アシストS** なので、基底側も1件として収録した。
- 2026年9月のミュウツーイベントで追加される **サイコブレイク(きのみゾーン)** も収録した。
- 固有名スキル（ほっぺすりすり、りゅうせいぐん等）には `base` に基底スキルのidを持たせ、
  `aliases` に「固有名(基底スキル名)」形式も入れてある（攻略サイト表記のOCR対策）。

**不確実な点:** 攻略サイトによって表記が「固有名」だけだったり「固有名(基底スキル)」だったりする。
実機の個体詳細画面がどちらで表示するか未確認のため、両方を alias に入れて逃げている。

---

## 5. ポケモン一覧（`SPECIES`）— 258件

| 項目 | 結果 |
|---|---|
| 件数 | 258件（きのみ72 / 食材89 / スキル95 / オール2）※2026-12-25 時点 |
| 主出典 | ポケモンスリープ個体値チェッカー「ポケモン一覧表」 <https://www.pokemonsleepdaifuku.com/ポケモン一覧表/> |
| 突き合わせ | Serebii "List of Pokémon in Pokémon Sleep" <https://www.serebii.net/pokemonsleep/pokemon.shtml><br>ポケらく「登場ポケモン一覧」 <https://pokemongo-raku.com/post72362><br>Game8「登場ポケモン一覧」 <https://game8.jp/pokemonsleep/541807> |

進化前後はそれぞれ別エントリ。アローラ／パルデアのすがた、ハロウィン・ホリデー・キャプテン衣装、
バケッチャ／パンプジンの4サイズもそれぞれ別エントリとして収録した。

### 保留・注意した点

- **ミュウツー（きのみ）** … 2026-09-14 開始のイベント「秘境リサーチ！ミュウツーをおいかけて」で入手可能になる。
  確認日時点では**まだ入手できない**が、とくい＝きのみが複数ソースで確定しているため収録した。
  出典: <https://pokemongo-raku.com/post160226> / <https://skypenguin.net/2026/08/04/post-161461/>
- **ミュウ（オール）** … 2026年3月実装済み。主出典の一覧表から漏れていたため、Serebii とポケらくで確認して補った。
  オール（`all`）は現時点で ミュウ と ダークライ の2体のみ。
- **ピカチュウのハロウィン衣装** … 年次でオレンジ／パープルの2種があるが、どちらも とくい＝きのみ のため
  `pikachu_halloween` 1件にまとめ、別表記を `aliases` に入れた。
- **収録を見送ったもの**
  - **コノヨザル**（オコリザルの進化）… Serebii の表の末尾に名前はあるが、和文の攻略サイトの
    実装済み一覧にはどこにも載っておらず、実装の確証が取れなかったため除外。
  - Serebii の表の末尾にある パラドックスポケモン、コライドン／ミライドン、ハバタクカミ 等 … 同上（未実装と判断）。
  - これらはゲーム側で実装が確認でき次第、追記すればよい。
- **SPEC.md との差異** … SPEC.md の書式サンプルでは ジジーロン が `specialty:'berry'` と書かれているが、
  実データは **食材（ingredient）**（Serebii: Drampa - Ingredients、個体値チェッカー: ジジーロン - 食材）。
  サンプルは書式を示すためのものと解釈し、実データを優先した。

---

## 6. 重み（`DEFAULT_SETTINGS`）

これはゲーム内データではなく**作者の評価ルール**なので出典はない。`weightsVersion: '2026-09-11.1'`。
`subskillWeights` は4タイプすべてに17id分を必ず持たせる（欠けるとその枠が無得点になる）。
変更したら `weightsVersion` を上げること。

`ADMIN_PASS_HASH` は管理者の合言葉の SHA-256（合言葉そのものはリポジトリに置かない）。
変更するときは `python tools/hash-pass.py <新しい合言葉>` で作り直す。

---

## 検証スクリプト

データ投入後、以下を機械的に確認済み:

- `node --check` が3ファイルとも通る
- id・表示名の重複なし
- `SPECIES.specialty` がすべて `SPECIALTIES` のidに含まれる
- `NATURES` の up/down がすべて `STATS` のid。上昇/下降の組み合わせ20通りが過不足なし、補正なしがちょうど5件
- `subskillWeights` の4タイプすべてに全17idが存在し、値が0..100の整数
- `natureEffectWeights` が4タイプ × up/down × 5ステータスすべて埋まっており、up が正・down が負の整数

## 2026-09-16 追記: ミュウツー

- 2026-09-14 15:00 実装。**とくいはスキル**（初版の species.js では「きのみ」にしていたが誤り。Wiki・Game8 で一致）。
- 食材: 枠1 ワカクサ大豆×1／枠2 大豆×2・コーン×2／枠3 大豆×4・コーン×3・ポテト×3。
  Game8（https://game8.jp/pokemonsleep/803685 ）の食材欄と、個数の法則（枠1食材のエナジー × 2.25／3.6 ÷ その食材のエナジー）で導出。
  Wiki（https://wikiwiki.jp/poke_sleep/ミュウツー ）が載せる「大豆1／コーン2／ポテト3」はこの組み合わせに含まれる。
- メインスキル「サイコブレイク(きのみゾーン)」は登録済み。性格は固定（無補正）。

## 2026-10-06 追記: タマゲタケ・モロバレル

- 2026-10-05 15:00 実装（イベント「デカ盛り！料理ウィーク vol.3」と同時）。通常の野生出現で、せいかく固定ではない。
  Wiki「ポケモンの一覧」（249件）と species.js を突き合わせ、不足はこの2匹だけだった。
- **とくいは食材**、メインスキルは「エナジーチャージS」（既存）。Wiki・Game8・Serebii で一致。
- 食材: 枠1 あじわいキノコ×2／枠2 キノコ×5・とくせんエッグ×7／枠3 キノコ×7・エッグ×10・あんみんトマト×11。
  食材欄は3ソースで一致し、個数も法則（キノコ167×2 × 2.25／3.6 ÷ その食材のエナジー）と Wiki・Game8 の表示が一致。
  キノコ枠2は 4.5 なので四捨五入で 5（Python の round だと 4 になるので注意）。
- 出典: https://wikiwiki.jp/poke_sleep/タマゲタケ 、 https://wikiwiki.jp/poke_sleep/モロバレル 、
  https://game8.jp/pokemonsleep/818870 、 https://game8.jp/pokemonsleep/818882 、
  https://serebii.net/pokemonsleep/pokemon/foongus.shtml 、 https://serebii.net/pokemonsleep/pokemon/amoonguss.shtml

## 2026-11-13 追記: ムウマ・ムウマージ

- 2026-10-26 実装（イベント「ハロウィン2026：ダブルアメリサーチ」と同時、Ver.3.9.0）。通常の野生出現で、せいかく固定ではない。
  Wiki「ポケモンの一覧」（2026-11-12 更新）と species.js を突き合わせ、不足はこの2匹だけだった。
  イーブイ（ハロウィン2026）は既存の「イーブイ(ハロウィン)」行の見た目違いなので追加していない。
- **とくいはスキル**。メインスキルはムウマが「料理パワーアップS」（既存）、ムウマージが新規の「マジカルフレイム(料理アドバンスS)」。
- 食材: 枠1 ほっこりポテト×1／枠2 ポテト×2・めざましコーヒー×2／枠3 ポテト×4・コーヒー×3・あんみんトマト×4。
  食材欄は Wiki・Serebii・ぽけらくで一致し、個数も法則（ポテト124 × 2.25／3.6 ÷ その食材のエナジー）と Wiki の表示が一致。
- 新食材「ひとくちナッツ」は 2026-11-16 実装予定（同日に登録済み。下の追記を参照）。
- 出典: https://wikiwiki.jp/poke_sleep/ムウマ 、 https://wikiwiki.jp/poke_sleep/ムウマージ 、
  https://serebii.net/pokemonsleep/pokemon/mismagius.shtml 、 https://serebii.net/pokemonsleep/events/halloween2026.shtml 、
  https://pokemongo-raku.com/?p=164707

## 2026-11-16 追記: モンメン・エルフーン、ひとくちナッツ

- 2026-11-16 15:00 実装（イベント「なんでもペロリ！ごちそうウィーク vol.1」と同時）。通常の野生出現で、せいかく固定ではない。
  Wiki「ポケモンの一覧」（2026-11-12 更新）にはまだ載っていなかったので、ポケらく・Serebii・Game8 で確認した。
- **とくいは食材**、メインスキルは「げんきチャージS」（既存）。3ソースで一致。
- 新食材 **ひとくちナッツ**: 基礎エナジー 112（Serebii・ポケらくで一致）。拾うのは今のところモンメン・エルフーンだけ。
  既存種の食材候補に追加された形跡はない。対応レシピは3つ（タネばくだんナンカレー／くさむすびサラダラップ／おいしいシッポロールケーキ）。
- 食材: 枠1 ナッツ×2／枠2 ナッツ×5・つやつやアボカド×3／枠3 ナッツ×7・アボカド×5・あんみんトマト×7。
  個数は法則（ナッツ112×2 × 2.25／3.6 ÷ その食材のエナジー）で計算し、ポケらく・Game8 の表示と一致。
- 汎用価値（ingredientValues）は nut: 40 とした（weightsVersion 2026-11-16.1）。理由は docs/WEIGHTS.md。
- 出典: https://pokemongo-raku.com/post165865 、 https://pokemongo-raku.com/post166323 、 https://pokemongo-raku.com/post166325 、
  https://www.serebii.net/pokemonsleep/pokemon/cottonee.shtml 、 https://www.serebii.net/pokemonsleep/pokemon/whimsicott.shtml 、
  https://www.serebii.net/pokemonsleep/ingredients.shtml 、 https://game8.jp/pokemonsleep/840161

## 2026-12-11 追記: ヒスイガーディ・ヒスイウインディ、ユキノオーの修正

- 2026-12-07 実装（イベント「連発！スキルウィーク vol.4」と同時）。通常の野生出現で、せいかく固定ではない。
  Wiki「ポケモンの一覧」（2026-12-07 更新、257行）と species.js を突き合わせ、不足はこの2匹だけだった。
- **とくいはスキル**。メインスキルは新規の「おてつだいカバーS」（MAIN_SKILLS に help_cover_s を追加）。
- 食材: 枠1 げきからハーブ×1／枠2 ハーブ×2・あじわいキノコ×2／枠3 ハーブ×4・キノコ×3・あったかジンジャー×4。
  Wiki・Game8・Serebii で一致し、個数も法則（ハーブ130 × 2.25／3.6 ÷ その食材のエナジー）と一致。
- **ユキノオーの食材を修正**: 以前の表はカボチャ／大豆／ポテトだったが、Wiki・Serebii ともユキカブリと同じ
  あんみんトマト／とくせんエッグ／あじわいキノコ。Wiki 一覧257行と ingredients.js の個数を機械で突き合わせ、ずれはこの1件だけだった
  （ミュウ・ダークライは表記が特殊で未照合）。
- 12/21 にユキハミ・モスノウ・ホリデーリオルが出る予定。性能は未公開なので登録していない。
- 出典: https://wikiwiki.jp/poke_sleep/ガーディ(ヒスイのすがた) 、 https://wikiwiki.jp/poke_sleep/ウインディ(ヒスイのすがた) 、
  https://game8.jp/pokemonsleep/845306 、 https://game8.jp/pokemonsleep/845372 、
  https://www.serebii.net/pokemonsleep/pokemon/hisuiangrowlithe.shtml 、
  https://wikiwiki.jp/poke_sleep/ユキノオー 、 https://www.serebii.net/pokemonsleep/pokemon/abomasnow.shtml

## 2026-12-25 追記: ユキハミ・モスノウ・ホリデーリオル

- 2026-12-21 実装（イベント「ホリデー2026」）。Wiki「ポケモンの一覧」（2026-12-21 更新、260行）と species.js を突き合わせ、不足はこの3匹だけ。
- 3匹とも **とくいはスキル**。メインスキルは ユキハミ・モスノウ＝げんきオールS、ホリデーリオル＝おてつだいカバーS（どちらも登録済み）。
- 食材（個数は法則の計算値とも一致）
  - ユキハミ・モスノウ: 枠1 めざましコーヒー×1／枠2 コーヒー×2・ひとくちナッツ×3／枠3 コーヒー×4・ナッツ×5・あまいミツ×5
  - ホリデーリオル: 枠1 ひとくちナッツ×1／枠2 ナッツ×2・ほっこりポテト×2／枠3 ナッツ×4・ポテト×3・とくせんエッグ×4（通常のリオルとは別）
- **ソースの食い違い**: ユキハミ・モスノウの枠1を Serebii だけが「リラックスカカオ」としている。
  Wiki・Game8・nitoyon/pokesleep-tool・SleepAPI の4つが「めざましコーヒー」で一致したのでコーヒーを採用した。
- ついでに全種族のとくい・食材・個数を nitoyon/pokesleep-tool の公開データ（pokemon.json）と機械で突き合わせた。
  照合できた種族にずれは無し。ミュウ・ダークライは先方の表記が特殊、バケッチャ系・ストリンダーは名前の対応が取れず未照合。
- 出典: https://wikiwiki.jp/poke_sleep/ユキハミ 、 https://wikiwiki.jp/poke_sleep/モスノウ 、 https://wikiwiki.jp/poke_sleep/リオル(ホリデー) 、
  https://game8.jp/pokemonsleep/853402 、 https://game8.jp/pokemonsleep/853412 、
  https://www.serebii.net/pokemonsleep/pokemon/snom.shtml 、 https://www.serebii.net/pokemonsleep/pokemon/riolu.shtml 、
  https://github.com/nitoyon/pokesleep-tool 、 https://github.com/SleepAPI/SleepAPI
