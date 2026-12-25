// 種族ごとの補正（subskillAdjustments）と mainSkill の登録漏れ・得点と分布の食い違いを調べる自己診断。
// 使い方: node tools/selfcheck-adjust.mjs （数秒で終わる）
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// Node には Worker(classic) が無いので、enum-worker.js をその場で動かす代役を置く
const workerSrc = fs.readFileSync(fileURLToPath(new URL('../docs/js/score/enum-worker.js', import.meta.url)), 'utf8');
globalThis.Worker = class {
  postMessage(data) {
    const self = { postMessage: (d) => this.onmessage({ data: d }) };
    self.self = self;
    vm.createContext(self);
    vm.runInContext(workerSrc, self);
    setTimeout(() => { try { self.onmessage({ data }); } catch (e) { this.onerror({ message: e.message }); } }, 0);
  }
  terminate() {}
};

const { SPECIES, EVOLUTION_NOTES } = await import('../docs/js/data/species.js');
const { MAIN_SKILLS, SUBSKILLS, NATURES } = await import('../docs/js/data/gamedata.js');
const { DEFAULT_SETTINGS: D } = await import('../docs/js/data/defaults.js');
const { individualScore, subskillAdjustment, subskillTable, ingredientCombos } = await import('../docs/js/score/score.js');
const { getDistribution, rankByTopPct } = await import('../docs/js/score/dist.js');

const has = (list, id) => list.some((x) => x.id === id);
for (const s of SPECIES) assert(has(MAIN_SKILLS, s.mainSkill), `${s.name}: mainSkill が無いか不明 (${s.mainSkill})`);
for (const id of Object.keys(EVOLUTION_NOTES)) assert(has(SPECIES, id), `EVOLUTION_NOTES の種族が不明: ${id}`);
for (const a of D.subskillAdjustments) {
  for (const id of a.species || []) assert(has(SPECIES, id), `${a.id}: 種族が不明 ${id}`);
  for (const id of a.mainSkills || []) assert(has(MAIN_SKILLS, id), `${a.id}: メインスキルが不明 ${id}`);
  for (const id of Object.keys(a.weights)) assert(has(SUBSKILLS, id), `${a.id}: サブスキルが不明 ${id}`);
  assert(SPECIES.some((s) => subskillAdjustment(s.specialty, s.id, D) === a), `${a.id}: 当てはまる種族が無い`);
}

// 種族が分からない・とくいタイプが合わないときは、元の表のまま
assert.equal(subskillTable('skill', null, D), D.subskillWeights.skill);
assert.equal(subskillTable('berry', 'uindi', D), D.subskillWeights.berry);

let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const randomInd = (sp) => {
  const ids = SUBSKILLS.map((s) => s.id);
  const subskills = Array.from({ length: 5 }, () => ids.splice(rnd(ids.length), 1)[0]);
  const combos = ingredientCombos(sp.id);
  return { id: String(seed), species: sp.id, specialty: sp.specialty, subskills, nature: NATURES[rnd(NATURES.length)].id, ingredients: combos[rnd(combos.length)] };
};

// せいかくが固定の種族は、せいかくを数えない。別のせいかくが入力されても得点は同じ
for (const s of SPECIES.filter((x) => x.fixedNature)) {
  const dist = await getDistribution(s.specialty, D, s.id);
  assert.equal(dist.total, 17 * 16 * 15 * 14 * 13 * ingredientCombos(s.id).length, `${s.name}: パターン数`);
  const ind = randomInd(s);
  assert.equal(individualScore({ ...ind, nature: 'ijippari' }, D), individualScore({ ...ind, nature: 'majime' }, D));
}
assert.deepEqual(SPECIES.filter((x) => x.fixedNature).map((x) => x.id), ['myu', 'dakurai']);

// 補正ごとに代表1種＋補正なし1種。乱数で作った個体の上位%が 0〜100 に均等にばらけること（得点と分布の表がずれると偏る）
const targets = [...D.subskillAdjustments.map((a) => SPECIES.find((s) => subskillAdjustment(s.specialty, s.id, D) === a)), SPECIES.find((s) => s.id === 'sanaito'), SPECIES.find((s) => s.id === 'myu')];
for (const sp of targets) {
  const dist = await getDistribution(sp.specialty, D, sp.id);
  const N = 6000;
  const bins = new Array(10).fill(0);
  for (let i = 0; i < N; i++) {
    const score = individualScore(randomInd(sp), D);
    assert(score >= dist.minScore - 1 && score <= dist.maxScore + 1, `${sp.name}: 得点が分布の外`);
    bins[Math.min(9, Math.floor(dist.topPct(score) / 10))]++;
  }
  const worst = Math.max(...bins.map((b) => Math.abs(b / N - 0.1)));
  assert(worst < 0.02, `${sp.name}: 上位%が偏っている ${bins}`);
  console.log(`OK ${sp.name}: total=${dist.total} 範囲=[${dist.minScore}, ${dist.maxScore}] ずれ最大 ${(worst * 100).toFixed(1)}pt`);
}

// 手持ち順位は上位%の順と一致する
const list = targets.filter((s) => s.specialty === 'skill').flatMap((s) => [randomInd(s), randomInd(s)]);
const pct = await Promise.all(list.map(async (x) => (await getDistribution(x.specialty, D, x.species)).topPct(individualScore(x, D))));
const ranks = await Promise.all(list.map((x) => rankByTopPct(list, x, D)));
list.forEach((_, i) => assert.equal(ranks[i].rank, pct.filter((p) => p < pct[i] - 1e-12).length + 1));

console.log('selfcheck-adjust: すべて通過');
