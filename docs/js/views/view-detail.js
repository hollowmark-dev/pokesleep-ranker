// 個体詳細画面。スコア内訳・手持ちの中の順位・同じ種族との比較を表示する。

import { el, toast, confirmModal, formatTopPct, gradeMoon, topPctEl, nameParts, nameEl } from '../ui.js';
import { navigate } from '../app.js';
import { getIndividual, listIndividuals, deleteIndividual } from '../store.js';
import { getSettings } from '../settings.js';
import {
  individualScore, scoreBreakdown, natureScore, grade, hasFixedNature,
  ingredientScore, ingredientPoints, ingredientCombos,
} from '../score/score.js';
import { getDistribution, rankByTopPct } from '../score/dist.js';
import { oneInText, scoreNotes } from './score-notes.js';
import { shareResultCard, saveResultCard } from '../share-card.js';
import { SPECIALTIES, SUBSKILLS, NATURES, STATS, MAIN_SKILLS, SUBSKILL_UNLOCK_LEVELS, byId } from '../data/gamedata.js';
import { INGREDIENT_UNLOCK_LEVELS } from '../data/ingredients.js';

const SUBSKILL_BY_ID = byId(SUBSKILLS);
const NATURE_BY_ID = byId(NATURES);
const STATS_BY_ID = byId(STATS);
const MAIN_SKILL_BY_ID = byId(MAIN_SKILLS);
const SPECIALTY_BY_ID = byId(SPECIALTIES);

export async function render(container, { id } = {}) {
  container.replaceChildren(el('div', { class: 'view-loading' }, '読み込み中…'));

  let ind;
  try {
    ind = id ? await getIndividual(id) : null;
  } catch (e) {
    ind = null;
  }
  if (!ind) {
    toast('個体が見つかりませんでした', 'error');
    navigate('#/');
    return;
  }

  let settings;
  let allIndividuals;
  try {
    [settings, allIndividuals] = await Promise.all([getSettings(), listIndividuals()]);
  } catch (e) {
    toast('データの読み込みに失敗しました', 'error');
    container.replaceChildren();
    return;
  }

  const score = individualScore(ind, settings);

  let dist = null;
  try {
    dist = await getDistribution(ind.specialty, settings, ind.species || null);
  } catch (e) {
    dist = null;
  }
  const topPct = dist ? dist.topPct(score) : null;
  const rankInAll = dist ? dist.rank(score) : null;
  const total = dist ? dist.total : null;
  const g = topPct != null ? grade(topPct, settings) : null;

  const breakdown = normalizeBreakdown(safeScoreBreakdown(ind, settings), ind, settings);
  const comboRank = ingredientComboRank(ind, settings);
  // 母集団に食材構成が含まれるのは「その種族の構成が分かっていて、かつ重みが0でない」ときだけ
  const withIngredients = !!(comboRank && comboRank.total > 1 && breakdownHasIngredientWeight(ind, settings));

  const localRanks = await accumulatedRanks(ind, allIndividuals, settings);

  // 一覧へ戻ったとき、この個体の月へ形が戻るように覚えておく
  document.documentElement.dataset.lastMon = ind.id;

  // detailsSection は出す項目が無いと null を返すので、null は除いて並べる
  container.replaceChildren(...[
    headerSection(ind),
    headlineSection(g, topPct, rankInAll, total, withIngredients, hasFixedNature(ind.species)),
    topActionsSection(ind, settings),
    accumulatedRankSection(ind, localRanks),
    breakdownSection(ind, breakdown, score, comboRank, settings, topPct),
    detailsSection(ind),
    compareSection(ind, allIndividuals, settings),
    endActionsSection(ind, settings, topPct),
  ].filter(Boolean));
}

/** そのとくいタイプで食材構成を評価するか（ingredientWeights > 0）。 */
function breakdownHasIngredientWeight(ind, settings) {
  const w = Number(((settings && settings.ingredientWeights) || {})[ind.specialty] || 0);
  return Number.isFinite(w) && w > 0;
}

/**
 * この個体の食材構成が、その種族の全パターン中で何番目か。
 * 同点は同順位（自分より厳密に高い数 + 1）。種族未登録なら null。
 */
function ingredientComboRank(ind, settings) {
  let combos = null;
  try {
    combos = ind.species ? ingredientCombos(ind.species) : null;
  } catch (e) {
    combos = null;
  }
  if (!combos || combos.length === 0) return null;
  const mine = ingredientPoints(ind, settings);
  let higher = 0;
  for (const c of combos) {
    const p = ingredientPoints({ specialty: ind.specialty, ingredients: c }, settings);
    if (p > mine + 1e-9) higher++;
  }
  // 3枠すべての食材が決まっているときだけ順位を出す（欠けた枠を0点で比べると「6パターン中7番目」のようになる）
  const slots = ind.ingredients || [];
  const known = [0, 1, 2].every((i) => slots[i] && slots[i].ing);
  return { rank: Math.min(higher + 1, combos.length), total: combos.length, known };
}

function safeScoreBreakdown(ind, settings) {
  try {
    return scoreBreakdown(ind, settings);
  } catch (e) {
    return null;
  }
}

// scoreBreakdown の戻り値の形が「配列」「{slots|rows|breakdown, naturePoints}」いずれでも吸収する
function normalizeBreakdown(raw, ind, settings) {
  let slots = [];
  let naturePoints = null;
  let ingredients = [];
  let ingredientBonus = 0;
  let ingPoints = null;
  let ingRaw = null;
  if (Array.isArray(raw)) {
    slots = raw;
  } else if (raw && typeof raw === 'object') {
    slots = raw.slots || raw.rows || raw.breakdown || [];
    naturePoints = typeof raw.naturePoints === 'number' ? raw.naturePoints : null;
    ingredients = Array.isArray(raw.ingredients) ? raw.ingredients : [];
    ingredientBonus = typeof raw.ingredientBonus === 'number' ? raw.ingredientBonus : 0;
    ingPoints = typeof raw.ingredientPoints === 'number' ? raw.ingredientPoints : null;
    ingRaw = typeof raw.ingredientScore === 'number' ? raw.ingredientScore : null;
  }
  if (naturePoints == null) {
    naturePoints = natureScore(ind.specialty, ind.nature, settings);
  }
  if (ingPoints == null) ingPoints = ingredientPoints(ind, settings);
  if (ingRaw == null) ingRaw = ingredientScore(ind, settings);
  return { slots, naturePoints, ingredients, ingredientBonus, ingredientPoints: ingPoints, ingredientScore: ingRaw };
}

function formatPct(pct) {
  return formatTopPct(pct);
}

function formatInt(n) {
  return n != null ? n.toLocaleString('ja-JP') : '—';
}

function formatHelpInterval(sec) {
  if (sec == null) return '—';
  // 60分以上は「1時間25分51秒」（85分51秒とは書かない）
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return (h ? `${h}時間` : '') + `${m}分${s}秒`;
}

/** 「2026/12/11 23:27」の形（分まで）。 */
function formatDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function natureDesc(nature) {
  if (!nature) return '';
  if (nature.desc) return nature.desc;
  if (!nature.up && !nature.down) return '変化なし';
  const statName = (sid) => STATS_BY_ID[sid]?.name ?? sid;
  const parts = [];
  if (nature.up) parts.push(`${statName(nature.up)}↑`);
  if (nature.down) parts.push(`${statName(nature.down)}↓`);
  return parts.join('・');
}

/**
 * せいかくを「名前」と「効果（小さい2行目）」に分けて見せる。
 * 効果の ▲／↑ は上がる色、▼／↓ は下がる色にして、どちらが得でどちらが損かを一目で分かるようにする。
 */
function natureEl(nature) {
  if (!nature) return el('span', {}, '—');
  const desc = natureDesc(nature);
  const parts = String(desc || '').split(/[\s・]+/).filter(Boolean).map((token) => {
    const m = /^(.*?)([▲▼↑↓])$/.exec(token);
    if (!m) return el('span', { class: 'fx' }, token);
    const up = m[2] === '▲' || m[2] === '↑';
    return el('span', { class: 'fx' }, m[1], el('span', { class: up ? 'fx-up' : 'fx-down' }, up ? '▲' : '▼'));
  });
  return el(
    'span',
    { class: 'nature' },
    el('span', { class: 'nature-name' }, nature.name),
    parts.length ? el('small', { class: 'nature-fx' }, ...parts) : null
  );
}

function headerSection(ind) {
  const specialtyMeta = SPECIALTY_BY_ID[ind.specialty];
  const displayName = ind.nickname || ind.speciesName || ind.species || '（種族未設定）';
  const subLine = ind.nickname && ind.speciesName ? ind.speciesName : null;
  const { main, sub } = nameParts(displayName);

  const children = [];
  children.push(
    el('a', { class: 'back-link', href: '#/' },
      el('span', { html: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>' }),
      '一覧')
  );
  // 「（ヒスイのすがた）」のようなかっこ書きは、名前の下に小さく回す
  children.push(el('h1', { class: 'detail-name' }, main, sub ? el('small', { class: 'name-sub' }, sub) : null));
  if (subLine) children.push(el('div', { class: 'muted' }, subLine));

  // 分かっている項目だけチップにする（「Lv.—」「SP —」は出さない）
  const chipsRow = [];
  if (specialtyMeta) chipsRow.push(el('span', { class: 'chip' }, specialtyMeta.name));
  if (ind.level != null) chipsRow.push(el('span', { class: 'chip' }, `Lv.${ind.level}`));
  if (ind.sp != null) chipsRow.push(el('span', { class: 'chip' }, `SP ${formatInt(ind.sp)}`));
  // 登録日は題の下に小さく添える（これだけのためにカードを1枚使わない）
  if (ind.createdAt) chipsRow.push(el('span', { class: 'chip-date' }, formatDate(ind.createdAt) + ' 登録'));
  if (chipsRow.length) children.push(el('div', { class: 'chip-row' }, ...chipsRow));

  return el('div', { class: 'detail-header' }, ...children);
}

function headlineSection(g, topPct, rankInAll, total, withIngredients, fixedNature) {
  // 夜のパネルに、ランクの月と「上位 X%」を主役として置く
  const moon = gradeMoon(g, 'xl');
  moon.classList.add('vt-moon');
  return el(
    'div',
    { class: 'night hero headline-card' },
    moon,
    topPctEl(topPct, 'hero'),
    oneInText(topPct) ? el('div', { class: 'hero-onein' }, oneInText(topPct)) : null,
    el(
      'div',
      { class: 'hero-rank' },
      // 狭い画面で折れるときは「/」の所で折れるよう、前後を塊にする
      rankInAll != null && total != null
        ? [el('span', { class: 'nw' }, `${formatInt(rankInAll)}位 /`), ' ', el('span', { class: 'nw' }, `全 ${formatInt(total)} パターン`)]
        : '—'
    ),
    el(
      'div',
      { class: 'hero-note' },
      withIngredients
        ? `全組み合わせ（サブスキル×${fixedNature ? '' : 'せいかく×'}食材構成）を均等とみなした順位`
        : '全組み合わせを均等とみなした順位'
    )
  );
}

/** 手持ちの中の順位（同じとくいタイプ内・同じ種族内）。一覧の並びと同じく上位%で比べる。 */
async function accumulatedRanks(ind, allIndividuals, settings) {
  const safeRank = async (list) => {
    try {
      return await rankByTopPct(list, ind, settings);
    } catch (e) {
      return null;
    }
  };
  const [specialty, species] = await Promise.all([
    safeRank(allIndividuals.filter((i) => i.specialty === ind.specialty)),
    ind.species ? safeRank(allIndividuals.filter((i) => i.species === ind.species)) : null,
  ]);
  return { specialty, species };
}

function accumulatedRankSection(ind, ranks) {
  // 2つの順位を同じ形の行で並べる（順位の数字だけ大きく）
  const tile = (label, r, note) =>
    el(
      'div',
      { class: 'stat' },
      el('span', { class: 'stat-label' }, label),
      r
        ? el('span', { class: 'stat-value nw' }, el('b', {}, String(r.rank)), ` / ${r.total} 位`)
        : el('span', { class: note ? 'stat-label' : 'stat-value' }, note || '—')
    );

  const tiles = [];
  tiles.push(tile('同じとくいタイプ内', ranks.specialty));

  if (ind.species) {
    tiles.push(tile('同じ種族内', ranks.species));
  } else {
    tiles.push(tile('同じ種族内', null, '種族未設定のため比較できません'));
  }

  return el('div', { class: 'card' }, el('h2', {}, '手持ちの中の順位'), el('div', { class: 'stat-grid' }, ...tiles));
}

function subskillCell(subskillId) {
  const meta = subskillId ? SUBSKILL_BY_ID[subskillId] : null;
  if (!meta) return el('span', { class: 'chip chip-white' }, '—');
  const rarityClass = meta.rarity ? `chip-${meta.rarity}` : '';
  return el('span', { class: `chip ${rarityClass}`.trim() }, meta.name);
}

/** 得点は端数が出うる（食材の価値/100）ので、表示は整数に丸める。 */
function formatPoints(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  // 4桁からは区切りを入れる（合計や順位と同じ書き方にそろえる）
  return Math.round(v).toLocaleString('ja-JP');
}

/** 食材の枠を「あんみんトマト ×2」の形にする。未確定は「—」。 */
function ingredientCell(entry) {
  if (!entry || !entry.ing) return el('span', { class: 'chip chip-white' }, '—');
  const name = entry.ingName || entry.ing;
  return el('span', { class: 'chip' }, `${name} ×${entry.count != null ? entry.count : '?'}`);
}

/**
 * 内訳。サブスキル5枠・せいかく・食材構成（3枠＋揃いボーナス）を1つの表にまとめ、合計が一目で合うようにする。
 * 各行の下の細い棒は、その個体の中でいちばん大きい得点を100%とした長さ（どの枠が効いているかを見るため）。
 * 中身の無い行（サブスキル未入力・食材未確定）は出さない。
 */
function breakdownSection(ind, breakdown, totalScore, comboRank, settings, topPct) {
  const { slots, naturePoints, ingredients, ingredientBonus, ingredientPoints: ingPoints, ingredientScore: ingRaw } = breakdown;
  const subskillIds = ind.subskills && ind.subskills.length === 5 ? ind.subskills : [null, null, null, null, null];
  const unlockLevels =
    ind.subskillUnlockLevels && ind.subskillUnlockLevels.length === 5
      ? ind.subskillUnlockLevels
      : SUBSKILL_UNLOCK_LEVELS;

  const bySlot = new Map();
  (slots || []).forEach((s, idx) => {
    const slotNo = s && s.slot != null ? s.slot : idx + 1;
    bySlot.set(slotNo, s);
  });

  // まず行のデータを集め、いちばん大きい得点が分かってから棒の長さを決める
  const rows = []; // { wide, label, lv, main, points }
  for (let i = 0; i < 5; i++) {
    const slotNo = i + 1;
    const entry = bySlot.get(slotNo);
    const subskillId = entry && entry.subskillId !== undefined ? entry.subskillId : subskillIds[i];
    if (!subskillId) continue;
    const points = entry && typeof entry.points === 'number' ? entry.points : 0;
    rows.push({
      label: `枠${slotNo}`,
      lv: unlockLevels[i] != null ? `Lv.${unlockLevels[i]}` : null,
      main: subskillCell(subskillId),
      points,
    });
  }

  const natureMeta = ind.nature ? NATURE_BY_ID[ind.nature] : null;
  if (natureMeta) rows.push({ wide: true, label: 'せいかく', main: natureEl(natureMeta), points: naturePoints });

  // 食材構成（3枠＋揃いボーナス）。1枠も分かっていない個体では行を出さない
  const weighted = breakdownHasIngredientWeight(ind, settings);
  const hasIngredients = (ingredients || []).some((e) => e && e.ing);
  if (hasIngredients) {
    (ingredients || []).forEach((entry, i) => {
      if (!entry || !entry.ing) return;
      const unlock = INGREDIENT_UNLOCK_LEVELS[i];
      rows.push({
        label: `食材枠${entry.slot != null ? entry.slot : i + 1}`,
        lv: unlock != null ? `Lv.${unlock}` : null,
        main: ingredientCell(entry),
        points: entry.points,
      });
    });
    rows.push({ wide: true, label: '揃いボーナス', main: uniformityLabel(ingredients), points: ingredientBonus });
  }

  const maxAbs = rows.reduce((m, r) => Math.max(m, Math.abs(Number(r.points) || 0)), 0);
  const rowEl = (r) => {
    const v = Number(r.points) || 0;
    const text = formatPoints(v);
    const pct = maxAbs > 0 ? Math.round((Math.abs(v) / maxAbs) * 100) : 0;
    const head = r.wide
      ? el('span', { class: 'bd-main' }, el('span', { class: 'bd-slot' }, r.label), el('span', {}, r.main))
      : [el('span', { class: 'bd-slot' }, r.label, r.lv ? el('small', {}, r.lv) : null), el('span', { class: 'bd-main' }, r.main)];
    return el(
      'div',
      { class: 'bd-row' + (r.wide ? ' bd-wide' : ''), role: 'listitem' },
      head,
      el('span', { class: 'bd-pts' + (text === '0' ? ' is-zero' : '') }, text),
      el('span', { class: 'bd-bar' + (v < 0 ? ' is-minus' : ''), 'aria-hidden': 'true' }, el('i', { style: `width:${pct}%` }))
    );
  };

  const adjNotes = scoreNotes(ind, settings);

  // 食材構成についての補足（得点の内わけ・その種族の全パターン中の位置・反映していない理由）
  const notes = [];
  if (weighted || hasIngredients) {
    if (hasIngredients) notes.push(`食材構成の得点 ${formatPoints(ingPoints)}点（重みをかける前 ${formatPoints(ingRaw)}）`);
    if (comboRank) {
      notes.push(
        comboRank.known
          ? ['この種族の食材構成: ', el('span', { class: 'nw' }, `全 ${formatInt(comboRank.total)} パターン中`), ' ', el('span', { class: 'nw' }, `${formatInt(comboRank.rank)} 番目`)]
          : `食材構成の順位（全${comboRank.total ? formatInt(comboRank.total) : 'N'}パターン中の何番目か）は、3枠そろうと出ます`
      );
    } else if (ind.species) {
      notes.push('この種族の食材候補が未登録のため、パターン数は出せません。');
    } else {
      notes.push('種族未設定のため、パターン数は出せません。');
    }
  }
  if (!weighted) notes.push('このとくいタイプでは食材構成をスコアに反映していません（重み0）。');

  return el(
    'div',
    { class: 'card' },
    el('h2', {}, '内訳'),
    adjNotes.length ? el('div', { class: 'adj-notes' }, ...adjNotes) : null,
    rows.length ? el('div', { class: 'bd', role: 'list' }, ...rows.map(rowEl)) : null,
    notes.length ? el('div', { class: 'bd-notes' }, ...notes.map((n) => el('p', {}, n))) : null,
    el(
      'div',
      { class: 'breakdown-total' },
      el('span', { class: 'breakdown-total-label' }, '合計スコア',
        topPct != null ? el('small', {}, `上位 ${formatPct(topPct)}`) : null),
      el('b', {}, formatInt(Math.round(totalScore)))
    )
  );
}

/** 揃い状況の説明文（3枠そろい／2枠そろい／なし）。 */
function uniformityLabel(ingredients) {
  const ids = (ingredients || []).map((e) => e && e.ing).filter(Boolean);
  if (ids.length === 3 && ids[0] === ids[1] && ids[1] === ids[2]) return '3枠そろい';
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (ids[i] === ids[j]) return '2枠そろい';
    }
  }
  return 'なし';
}

function detailsSection(ind) {
  const mainSkillMeta = ind.mainSkill ? MAIN_SKILL_BY_ID[ind.mainSkill] : null;
  const created = formatDate(ind.createdAt);
  const updated = formatDate(ind.updatedAt);

  // 値の無い項目は出さない（「—」の行を並べない）。せいかくは内訳に出しているのでここには置かない
  const rows = [
    ['おてつだい時間', ind.helpIntervalSec != null ? formatHelpInterval(ind.helpIntervalSec) : null],
    ['最大所持数', ind.carryLimit != null ? `${formatInt(ind.carryLimit)}個` : null],
    [
      'メインスキル',
      mainSkillMeta ? `${mainSkillMeta.name}${ind.mainSkillLevel != null ? ` Lv.${ind.mainSkillLevel}` : ''}` : null,
    ],
    ['メモ', ind.note || null],
    ['更新日', ind.updatedAt && updated !== created ? updated : null],
  ].filter(([, value]) => value != null);

  if (!rows.length) return null;

  return el(
    'div',
    { class: 'card' },
    el('h2', {}, '詳細'),
    el(
      'div',
      { class: 'detail-rows' },
      ...rows.map(([label, value]) => el('div', { class: 'detail-row' }, el('span', { class: 'muted' }, label), el('span', {}, value)))
    )
  );
}

/** 画像を作るボタン（作成中は文言を差し替えて二重押しを防ぐ）。 */
function imageButton(label, cls, fn) {
  const btn = el(
    'button',
    {
      class: cls,
      type: 'button',
      onclick: async () => {
        btn.disabled = true;
        const text = btn.textContent;
        btn.textContent = '画像を作成中…';
        try {
          await fn();
        } finally {
          btn.textContent = text;
          btn.disabled = false;
        }
      },
    },
    label
  );
  return btn;
}

/** よく使う操作（共有・編集）は、結果のすぐ下に置く。 */
function topActionsSection(ind, settings) {
  // 結果カード（PNG）を作って共有する。端末が共有APIを持たなければダウンロードになる。
  const shareBtn = imageButton('画像で共有', 'btn btn-primary', () => shareResultCard(ind, settings));
  const editBtn = el(
    'button',
    { class: 'btn', type: 'button', onclick: () => navigate('#/edit/' + ind.id) },
    '編集'
  );
  return el('div', { class: 'action-row action-row-top' }, shareBtn, editBtn);
}

/** 画像の保存と削除は、ページの最後に置く（削除は押し間違えにくい位置に）。 */
function endActionsSection(ind, settings, topPct) {
  const saveImgBtn = imageButton('画像を保存', 'btn', () => saveResultCard(ind, settings));
  const deleteBtn = el(
    'button',
    {
      class: 'btn btn-danger',
      type: 'button',
      onclick: async () => {
        // どの個体を消すのかが分かるよう、上位%とレベルを添える
        const info = [];
        if (topPct != null) info.push(`上位 ${formatPct(topPct)}`);
        if (ind.level != null) info.push(`Lv.${ind.level}`);
        // 同じ種族・同じレベルの記録が2つあっても見分けられるよう、登録した日時も添える
        const registered = ind.createdAt ? formatDate(ind.createdAt) + ' 登録' : null;
        const ok = await confirmModal(
          `「${ind.nickname || ind.speciesName || ind.species || 'この個体'}」を削除しますか？`,
          {
            okLabel: '削除する',
            danger: true,
            detail: [
              info.length ? el('div', { class: 'confirm-info' }, info.join('・')) : null,
              registered ? el('div', { class: 'small muted' }, registered) : null,
              el('div', { class: 'confirm-warn' }, '元に戻せません'),
            ],
          }
        );
        if (!ok) return;
        try {
          await deleteIndividual(ind.id);
          toast('削除しました');
          navigate('#/');
        } catch (e) {
          toast('削除に失敗しました', 'error');
        }
      },
    },
    '削除'
  );
  return el('div', { class: 'action-row action-row-end' }, saveImgBtn, deleteBtn);
}

function compareSection(ind, allIndividuals, settings) {
  const others = ind.species ? allIndividuals.filter((i) => i.species === ind.species && i.id !== ind.id) : [];

  // 比べる相手がいなければカードごと出さない
  if (others.length === 0) return null;

  const distCache = {};
  // この個体も一緒に並べる（上位%の差が見えるように）
  const rows = [ind, ...others].map((other) => {
    const s = individualScore(other, settings);
    return { other, score: s, self: other.id === ind.id };
  });

  return renderCompareRows(ind, rows, settings, distCache);
}

/** 比較の行に添える「Lv.42・12/8」（どの記録かを見分けるため）。どちらも無ければ出さない */
function compareMeta(other) {
  const parts = [];
  if (other.level != null) parts.push('Lv.' + other.level);
  const ms = other.updatedAt || other.createdAt;
  if (Number.isFinite(ms)) {
    const d = new Date(ms);
    parts.push((d.getMonth() + 1) + '/' + d.getDate());
  }
  return parts.length ? el('div', { class: 'mon-meta' }, ...parts.map((p) => el('span', {}, p))) : null;
}

function renderCompareRows(ind, rows, settings, distCache) {
  // 分布取得は非同期のため、まずプレースホルダを返し完了後に差し替える
  const wrap = el('div', { class: 'card' }, el('h2', {}, '同じ種族を比較'), el('div', { class: 'muted' }, '計算中…'));

  (async () => {
    const specialties = [...new Set(rows.map((r) => r.other.specialty).filter(Boolean))];
    await Promise.all(
      specialties.map(async (spec) => {
        if (distCache[spec]) return;
        try {
          // 比較相手は同じ種族なので、食材構成も同じ母集団で見る
          distCache[spec] = await getDistribution(spec, settings, ind.species || null);
        } catch (e) {
          distCache[spec] = null;
        }
      })
    );

    const withPct = rows.map((r) => {
      const dist = r.other.specialty ? distCache[r.other.specialty] : null;
      const topPct = dist ? dist.topPct(r.score) : null;
      const g = topPct != null ? grade(topPct, settings) : null;
      return { ...r, topPct, grade: g };
    });
    withPct.sort((a, b) => (a.topPct ?? Infinity) - (b.topPct ?? Infinity));

    const list = el(
      'div',
      { class: 'list' },
      ...withPct.map((r) => {
        const name = r.other.nickname || r.other.speciesName || r.other.species || '（種族未設定）';
        const nameNode = nameEl(name, 'mon-name');
        if (r.self) nameNode.appendChild(el('span', { class: 'self-tag' }, 'この個体'));
        return el(
          'div',
          r.self
            ? { class: 'mon-card is-self' }
            : {
              class: 'mon-card',
              role: 'link',
              tabindex: '0',
              onclick: () => navigate('#/mon/' + r.other.id),
              onkeydown: (e) => {
                if (e.key === 'Enter') navigate('#/mon/' + r.other.id);
              },
            },
          el(
            'div',
            { class: 'mon-head' },
            gradeMoon(r.grade, 'sm'),
            el('div', { class: 'mon-body' }, nameNode, compareMeta(r.other), topPctEl(r.topPct, 'side'))
          )
        );
      })
    );

    wrap.replaceChildren(el('h2', {}, '同じ種族を比較'), list);
  })();

  return wrap;
}
