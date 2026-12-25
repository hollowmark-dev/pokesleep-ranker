// 順位に添える説明文。判定結果のパネルと詳細画面で同じ文を使う。

import { el } from '../ui.js';
import { SUBSKILLS, MAIN_SKILLS, byId } from '../data/gamedata.js';
import { SPECIES, EVOLUTION_NOTES } from '../data/species.js';
import { subskillAdjustment } from '../score/score.js';

const SUBSKILL_BY_ID = byId(SUBSKILLS);
const MAIN_SKILL_BY_ID = byId(MAIN_SKILLS);
const SPECIES_BY_ID = byId(SPECIES);

/** 上位%を「約33匹に1匹」に言い換える。上位半分に入らないときは意味が薄いので null。 */
export function oneInText(topPct) {
  if (!(topPct > 0) || topPct > 50) return null;
  const n = 100 / topPct;
  if (n >= 1000) {
    // 大きい数は上2桁だけにして、万・億でまとめる
    const unit = 10 ** (Math.floor(Math.log10(n)) - 1);
    const r = Math.round(n / unit) * unit;
    if (r >= 1e8) return `約${+(r / 1e8).toFixed(1)}億匹に1匹`;
    if (r >= 1e4) return `約${(+(r / 1e4).toFixed(1)).toLocaleString('ja-JP')}万匹に1匹`;
    return `約${r.toLocaleString('ja-JP')}匹に1匹`;
  }
  return `約${Math.round(n)}匹に1匹`;
}

/** 補正した重みを「スキルレベルアップM 70→35」の並びにする。 */
export function adjustmentChanges(adj, settings) {
  const base = ((settings && settings.subskillWeights) || {})[adj.specialty] || {};
  return Object.entries(adj.weights || {}).map(([id, to]) =>
    `${(SUBSKILL_BY_ID[id] || {}).name || id} ${base[id] ?? 0}→${to}`);
}

/** この個体に添える注記（種族ごとの補正・進化先での変化）。無ければ空配列。 */
export function scoreNotes(ind, settings) {
  const out = [];
  const adj = subskillAdjustment(ind.specialty, ind.species, settings);
  if (adj) {
    // メインスキルで決まる補正のときだけスキル名を出す（種族を名指しした補正では関係がないため）
    const skill = adj.mainSkills ? MAIN_SKILL_BY_ID[(SPECIES_BY_ID[ind.species] || {}).mainSkill] : null;
    out.push(el('p', {},
      el('b', {}, 'このポケモン用の補正'),
      el('span', {}, `${skill ? `メインスキル「${skill.name}」: ` : ''}${adj.reason}、重みを変えています。`),
      el('span', { class: 'note-changes' }, ...adjustmentChanges(adj, settings).map((t) => el('span', { class: 'nw' }, t)))));
  }
  const evo = EVOLUTION_NOTES[ind.species];
  if (evo) out.push(el('p', {}, el('b', {}, '進化について'), el('span', {}, evo)));
  return out;
}
