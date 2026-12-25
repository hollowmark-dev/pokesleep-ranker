// 設定画面。評価ルール（重み）の閲覧、データの書き出し/読み込み、
// 管理者モードでの重み編集と defaults.js 用JSONの書き出し、更新履歴の表示を担当する。

import {
  getSettings, saveOverride, clearOverride, hasOverride,
  isAdmin, unlockAdmin, lockAdmin, onSettingsChange,
} from '../settings.js';
import { el, toast, confirmModal, openModal, gradeMoon } from '../ui.js';
import { exportAll, importFile } from '../io.js';
import { SUBSKILLS, STATS, SPECIALTIES, MAIN_SKILLS } from '../data/gamedata.js';
import { SPECIES } from '../data/species.js';
import { adjustmentChanges } from './score-notes.js';
import { INGREDIENTS } from '../data/ingredients.js';
import { CHANGELOG } from '../data/changelog.js';
import { changelogEntryEl } from '../whatsnew.js';

const RARITY_GROUPS = [
  { id: 'gold', label: '金', chip: 'chip-gold' },
  { id: 'silver', label: '青', chip: 'chip-silver' },
  { id: 'white', label: '白', chip: 'chip-white' },
];

const OCR_ASSETS = [
  { label: 'OCRエンジン', url: new URL('../../vendor/core/tesseract-core-simd-lstm.wasm.js', import.meta.url) },
  { label: '日本語データ', url: new URL('../../vendor/lang/jpn.traineddata.gz', import.meta.url) },
];

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : '0';
}

function fmtSigned(v) {
  const n = num(v);
  return n > 0 ? '+' + n : String(n);
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function localDateStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 今日の日付 + 連番。同じ日付なら末尾を1つ進める。 */
function bumpWeightsVersion(current) {
  const today = localDateStr();
  const m = /^(\d{4}-\d{2}-\d{2})(?:\.(\d+))?$/.exec(String(current || ''));
  if (m && m[1] === today) return `${today}.${num(m[2], 1) + 1}`;
  return `${today}.1`;
}

/** とくいタイプごとの列に印を付ける（表示する列は .spec-scope の data-show で切り替える）。 */
function forSpec(sp, node) {
  node.dataset.spec = sp.id;
  return node;
}

export async function render(container, params) {
  let settings;
  let admin = false;
  let overridden = false;

  try {
    settings = await getSettings();
    admin = await isAdmin();
    overridden = await hasOverride();
  } catch (e) {
    container.textContent = '';
    container.append(el('p', { class: 'error' }, '設定の読み込みに失敗しました。'));
    toast('設定の読み込みに失敗しました: ' + (e && e.message ? e.message : e), 'error');
    return;
  }

  // 管理者モードの編集セル。保存時にまとめて検証する。
  let editors = [];
  // 重みの表で今見せているとくいタイプ。列は全部描いておき CSS で1列だけ見せる
  // （管理者が別のタイプに切り替えても、入力途中の値が消えないようにするため）
  let shownSpec = SPECIALTIES[0].id;

  let unsubscribe;
  unsubscribe = onSettingsChange(async () => {
    if (!container.isConnected) {
      if (typeof unsubscribe === 'function') unsubscribe();
      return;
    }
    try {
      settings = await getSettings();
      overridden = await hasOverride();
      draw();
    } catch (_) { /* 表示は据え置き */ }
  });

  // ---- セル ------------------------------------------------------------

  function numInput(label, value, apply, kind = 'int') {
    const input = el('input', {
      type: 'number',
      step: kind === 'pct' ? '0.1' : '1',
      inputmode: kind === 'pct' ? 'decimal' : 'numeric',
      value: fmt(value),
      class: 'wcell',
      'aria-label': label,
    });
    editors.push({ input, label, apply, kind });
    return input;
  }

  /** 値の1こま。ふだんは数字、管理者モードでは入力欄（保存のしくみは今までどおり editors に積む） */
  function val(label, value, apply, kind = 'int', suffix = '') {
    if (!admin) return el('span', { class: 'wg-val' }, fmt(value) + suffix);
    return numInput(label, value, apply, kind);
  }

  /** 名前と値を1行に並べたこま（2列の表の1ます） */
  function pair(name, ...values) {
    return el('div', { class: 'wg-cell' }, el('span', { class: 'wg-name' }, name), ...values);
  }

  /** 小さい見出しの下に値を置くこま（横1列に並べる帯の1ます） */
  function tile(head, ...values) {
    return el('div', { class: 'wg-tile' }, el('span', { class: 'wg-head' }, head), ...values);
  }

  /** 説明は1行だけ見せ、残りは「くわしく」の中へ */
  function explain(short, more) {
    return el('div', { class: 'explain' },
      el('p', { class: 'muted small' }, short),
      more ? el('details', { class: 'more' }, el('summary', {}, 'くわしく'), el('p', { class: 'muted small' }, more)) : null);
  }

  // ---- 各表 ------------------------------------------------------------

  /** とくいタイプを切り替えるレール。同じ画面のレールと表はすべて連動する。 */
  function specRail() {
    return el('div', { class: 'seg spec-rail', role: 'group', 'aria-label': '表示するとくいタイプ' },
      ...SPECIALTIES.map((sp) => el('button', {
        type: 'button',
        dataset: { specBtn: sp.id },
        class: sp.id === shownSpec ? 'chip-active' : '',
        'aria-pressed': String(sp.id === shownSpec),
        onclick: () => {
          shownSpec = sp.id;
          const scope = container.querySelector('.spec-scope');
          if (!scope) return;
          scope.dataset.show = sp.id;
          scope.querySelectorAll('[data-spec-btn]').forEach((b) => {
            const active = b.dataset.specBtn === sp.id;
            b.classList.toggle('chip-active', active);
            b.setAttribute('aria-pressed', String(active));
          });
          sortSubskillRows(scope, sp.id);
        },
      }, sp.name)));
  }

  /** サブスキルのこまに、とくいタイプごとの重みを控えておく（並べ替え用。表示順だけの話でデータは変えない） */
  function subCell(sub, rarity) {
    const cellEl = pair(
      el('span', { class: 'sk sk-' + (rarity || 'white') }, el('span', {}, sub.name)),
      ...SPECIALTIES.map((sp) => forSpec(sp, val(
        `${sp.name} / ${sub.name}`,
        ((settings.subskillWeights || {})[sp.id] || {})[sub.id],
        (n, target) => {
          if (!target.subskillWeights) target.subskillWeights = {};
          if (!target.subskillWeights[sp.id]) target.subskillWeights[sp.id] = {};
          target.subskillWeights[sp.id][sub.id] = n;
        }
      ))));
    cellEl.classList.add('sub-row');
    const w = {};
    for (const sp of SPECIALTIES) w[sp.id] = Number(((settings.subskillWeights || {})[sp.id] || {})[sub.id]) || 0;
    cellEl.dataset.weights = JSON.stringify(w);
    return cellEl;
  }

  /** 色のグループごとに、今見せているとくいタイプの重みが大きい順へこまを並べ替える。動かすだけなので入力途中の値は残る */
  function sortSubskillRows(scope, specId) {
    const grids = scope.classList.contains('sub-grid') ? [scope] : [...scope.querySelectorAll('.sub-grid')];
    for (const grid of grids) {
      const sorted = [...grid.children]
        .map((node, i) => ({ node, i, w: (JSON.parse(node.dataset.weights || '{}')[specId]) || 0 }))
        .sort((x, y) => (y.w - x.w) || (x.i - y.i))
        .map((x) => x.node);
      grid.append(...sorted);
    }
  }

  function subskillTable() {
    const blocks = [];
    for (const group of RARITY_GROUPS) {
      const list = SUBSKILLS.filter((s) => s.rarity === group.id);
      if (!list.length) continue;
      blocks.push(el('div', { class: 'wg-group' },
        el('span', { class: 'chip ' + group.chip }, group.label),
        el('div', { class: 'wgrid wgrid-flow sub-grid' }, ...list.map((sub) => subCell(sub, group.id)))));
    }
    // rarity 未設定のサブスキルも落とさない
    const rest = SUBSKILLS.filter((s) => !RARITY_GROUPS.some((g) => g.id === s.rarity));
    if (rest.length) {
      blocks.push(el('div', { class: 'wg-group' },
        el('div', { class: 'wgrid wgrid-flow sub-grid' }, ...rest.map((sub) => subCell(sub, null)))));
    }
    const table = el('div', { class: 'sub-table' }, ...blocks);
    sortSubskillRows(table, shownSpec);
    return table;
  }

  /** メインスキルなどによる補正の一覧（見るだけ。直すときは defaults.js の subskillAdjustments） */
  function adjustmentTable() {
    const list = Array.isArray(settings.subskillAdjustments) ? settings.subskillAdjustments : [];
    return el('div', { class: 'adj-list' }, ...list.map((adj) => {
      const names = [
        ...(adj.species || []).map((id) => (SPECIES.find((s) => s.id === id) || {}).name),
        ...(adj.mainSkills || []).map((id) => (MAIN_SKILLS.find((s) => s.id === id) || {}).name),
      ].filter(Boolean);
      return el('div', { class: 'adj-item' },
        el('span', { class: 'chip' }, (SPECIALTIES.find((s) => s.id === adj.specialty) || {}).name || ''),
        el('b', {}, names.join('、')),
        el('span', { class: 'muted small' }, adj.reason),
        el('span', { class: 'note-changes' }, ...adjustmentChanges(adj, settings).map((t) => el('span', { class: 'nw' }, t))));
    }));
  }

  function slotTable() {
    // 5枠を横1列に並べる（小さい見出しの下に数字）
    const slots = [0, 1, 2, 3, 4];
    return el('div', { class: 'wstrip' },
      ...slots.map((i) => tile(`枠${i + 1}`, val(
        `枠${i + 1}`,
        (settings.slotWeights || [])[i],
        (n, target) => {
          if (!Array.isArray(target.slotWeights)) target.slotWeights = [0, 0, 0, 0, 0];
          target.slotWeights[i] = n;
        }
      ))));
  }

  function natureTable() {
    // ステータス1つを1行に。右に ▲上がるとき ▼下がるとき の点を並べる
    return el('div', { class: 'wgrid wgrid-1 nat-grid' },
      ...STATS.map((stat) => pair(stat.name,
        ...SPECIALTIES.map((sp) => {
          const table = (settings.natureEffectWeights || {})[sp.id] || {};
          const up = (table.up || {})[stat.id];
          const down = (table.down || {})[stat.id];
          if (!admin) {
            return forSpec(sp, el('span', { class: 'nat wg-val' },
              el('span', { class: 'nat-up' }, '▲' + fmtSigned(up)),
              el('span', { class: 'nat-down' }, '▼' + fmtSigned(down))));
          }
          return forSpec(sp, el('span', { class: 'nat nat-pair' },
            el('span', { class: 'nat-up' }, '▲'), numInput(`${sp.name} / ${stat.name} 上昇`, up, (n, target) => {
              ensureNature(target, sp.id).up[stat.id] = n;
            }),
            el('span', { class: 'nat-down' }, '▼'), numInput(`${sp.name} / ${stat.name} 下降`, down, (n, target) => {
              ensureNature(target, sp.id).down[stat.id] = n;
            })));
        }))));
  }

  function ensureNature(target, specId) {
    if (!target.natureEffectWeights) target.natureEffectWeights = {};
    if (!target.natureEffectWeights[specId]) target.natureEffectWeights[specId] = {};
    const t = target.natureEffectWeights[specId];
    if (!t.up) t.up = {};
    if (!t.down) t.down = {};
    return t;
  }

  function ingredientValueTable() {
    const values = settings.ingredientValues || {};
    const list = [...INGREDIENTS].sort(
      (a, b) => num(values[b.id]) - num(values[a.id]) || String(a.id).localeCompare(String(b.id))
    );
    // 価値の高い順に、左の列の上から下、続けて右の列へ
    return el('div', { class: 'wgrid wgrid-flow' },
      ...list.map((ing) => pair(ing.name,
        val(`食材の価値 / ${ing.name}`, values[ing.id], (n, target) => {
          if (!target.ingredientValues) target.ingredientValues = {};
          target.ingredientValues[ing.id] = n;
        }))));
  }

  function ingredientWeightTable() {
    const w = settings.ingredientWeights || {};
    // とくいタイプ4つを横1列に（一度に見比べる表なので、レールでは切り替えない）
    return el('div', { class: 'wstrip' },
      ...SPECIALTIES.map((sp) => tile(sp.name, val(
        `食材構成の強さ / ${sp.name}`,
        w[sp.id],
        (n, target) => {
          if (!target.ingredientWeights) target.ingredientWeights = {};
          target.ingredientWeights[sp.id] = n;
        },
        'int', '%'
      ))));
  }

  function uniformityTable() {
    const b = settings.ingredientUniformityBonus || {};
    const keys = [
      ['same3', '3枠そろい'],
      ['same2', '2枠そろい'],
    ];
    return el('div', { class: 'wstrip' },
      ...keys.map(([k, label]) => tile(label,
        val(`揃いボーナス / ${label}`, b[k], (n, target) => {
          if (!target.ingredientUniformityBonus) target.ingredientUniformityBonus = {};
          target.ingredientUniformityBonus[k] = n;
        }, 'int', admin ? '' : '点'))));
  }

  function gradeTable() {
    const keys = ['S', 'A', 'B', 'C'];
    // 月を横に5つ並べ、下に「1%」…「それ以外」。「上位◯%以内」の言葉は帯の上に1回だけ
    return el('div', { class: 'wstrip grade-strip' },
      ...keys.map((k) => tile(gradeMoon(k, 'sm'),
        val(`ランク${k}`, (settings.gradeThresholds || {})[k], (n, target) => {
          if (!target.gradeThresholds) target.gradeThresholds = {};
          target.gradeThresholds[k] = n;
        }, 'pct', '%'))),
      tile(gradeMoon('D', 'sm'), el('span', { class: 'wg-val wg-rest' }, 'それ以外')));
  }

  // ---- 保存・検証 ------------------------------------------------------

  function collect() {
    const target = clone(settings);
    for (const ed of editors) {
      const raw = String(ed.input.value).trim();
      if (raw === '') throw new Error(`${ed.label} が空です`);
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`${ed.label} が数値ではありません`);
      if (ed.kind === 'pct') {
        if (n < 0 || n > 100) throw new Error(`${ed.label} は0〜100で指定してください`);
      } else if (!Number.isInteger(n)) {
        throw new Error(`${ed.label} は整数で指定してください`);
      }
      ed.apply(n, target);
    }
    const g = target.gradeThresholds || {};
    if (!(num(g.S) <= num(g.A) && num(g.A) <= num(g.B) && num(g.B) <= num(g.C))) {
      throw new Error('ランクのしきい値は S ≦ A ≦ B ≦ C の順にしてください');
    }
    return target;
  }

  // ---- セクション ------------------------------------------------------

  function headerSection() {
    const parts = [
      el('h2', {}, `評価ルール v${settings.weightsVersion || '—'}`),
      explain('順位は、全パターンが同じ確率で出るとみなして計算しています。',
        '全パターンは、サブスキル5枠の並び方・せいかく・（種族が分かっていれば）食材構成の組み合わせです。'
        + '重みは利用者全員で共通の公式値です（この端末の設定では変わりません）。'),
    ];
    if (overridden) {
      parts.push(el('p', { class: 'warn' }, '現在この端末の調整値（未公開）で表示しています。'));
    }
    return el('section', { class: 'card' }, ...parts);
  }

  // いちばん新しい1件だけ見せ、それより前は折りたたむ。お知らせの「すべて見る」から #changelog へ飛んでくる
  function changelogSection() {
    const list = Array.isArray(CHANGELOG) ? CHANGELOG : [];
    const recent = list.slice(0, 1);
    const older = list.slice(1);
    return el('section', { class: 'card changelog', id: 'changelog' },
      el('h3', {}, '更新履歴'),
      recent.length ? recent.map(changelogEntryEl) : el('p', { class: 'muted small' }, 'まだありません。'),
      older.length
        ? el('details', { class: 'changelog-older' },
          el('summary', { class: 'small' }, 'これより前の更新'),
          older.map(changelogEntryEl))
        : null
    );
  }

  /** 重みの表を1つずつ折りたたむ。閉じた状態が既定（管理者モードでは編集するので開いておく） */
  function fold(title, ...body) {
    const d = el('details', { class: 'fold' }, el('summary', {}, el('span', { class: 'fold-title' }, title)), ...body);
    if (admin) d.open = true;
    return d;
  }

  // ランクの目安は評価ルールのすぐ下に置く（月の形と「上位◯%以内」の対応が先に分かるように）
  function gradeSection() {
    return el('section', { class: 'card' + (admin ? ' is-admin' : '') },
      el('h3', {}, 'ランクのしきい値'),
      el('p', { class: 'muted small' }, '月の下の数字は「上位◯%以内」です。'),
      gradeTable());
  }

  function weightsSection() {
    return el('section', { class: 'card spec-scope' + (admin ? ' is-admin' : ''), dataset: { show: shownSpec } },
      el('h3', {}, '重みの表'),
      el('p', { class: 'muted small' }, '評価に使っている数字です。見たい表を開いてください。'),
      fold('サブスキルの重み',
        explain('とくいタイプごとの、サブスキル1つあたりの価値（0〜100）。'),
        specRail(),
        subskillTable()),
      fold('ポケモンごとの補正',
        explain('ポケモンによって要るサブスキルが違うので、上の表の一部を置き換えて採点します。',
          'メインスキルの名前は、そのスキルを持つスキルタイプのポケモンが対象です。ここに無いポケモンは、とくいタイプの表のまま採点します。'),
        adjustmentTable()),
      fold('枠の重み',
        explain('枠1〜3は同じ、Lv.70/80で開放される枠4・5は少しだけ低く評価します。'),
        slotTable()),
      fold('せいかく補正',
        explain('上がるステータス（▲）と下がるステータス（▼）の加点・減点。',
          'サブスキルと同じ0〜100の尺度で、枠1のサブスキル1つ分と同じ倍率で加算します（例: 68 ＝ 枠1に重み68のサブスキルが付いたのと同じ価値）。きのみタイプの食材確率▼が加点なのは、きのみを拾う確率が上がるためです。'),
        specRail(),
        natureTable()),
      fold('食材の価値',
        explain('食材1個あたりの汎用価値（0〜100）。',
          '特定のレシピ専用ではなく「どの料理編成に移しても使えるか」で付けています。'
          + '価値100の食材1個 ＝ 素点10点 ＝ 枠1に重み10のサブスキルが付いたのと同じ価値です。'),
        ingredientValueTable()),
      fold('食材構成の強さ',
        explain('とくいタイプごとに、食材構成の素点を何%効かせるか。',
          '食材タイプがいちばん高く、きのみ・スキルタイプは食材が本業ではないので低めにしています。'),
        ingredientWeightTable()),
      fold('揃いボーナス',
        explain('3枠すべて同じ食材／2枠が同じ食材のときの加点。',
          '食材の素点と同じ尺度です。汎用寄りの方針なので控えめにしています。'),
        uniformityTable())
    );
  }

  function dataSection() {
    const fileInput = el('input', {
      type: 'file',
      accept: 'application/json,.json',
      style: 'display:none',
      onchange: async (ev) => {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        try {
          const res = await importFile(file);
          const imported = res && res.imported != null ? res.imported : 0;
          const skipped = res && res.skipped != null ? res.skipped : 0;
          toast(`${imported}件を取り込みました（${skipped}件はスキップ）`);
        } catch (e) {
          toast('読み込みに失敗しました: ' + (e && e.message ? e.message : e), 'error');
        }
      },
    });

    return el('section', { class: 'card' },
      el('h3', {}, 'データ'),
      el('p', { class: 'muted small' }, '登録した個体と設定をJSONで持ち出し・復元できます。'),
      el('div', { class: 'row data-row' },
        el('button', {
          type: 'button', class: 'btn',
          onclick: async () => {
            try {
              await exportAll();
            } catch (e) {
              toast('書き出しに失敗しました: ' + (e && e.message ? e.message : e), 'error');
            }
          },
        }, 'JSONで書き出す'),
        el('button', {
          type: 'button', class: 'btn',
          onclick: () => fileInput.click(),
        }, 'JSONを読み込む')
      ),
      fileInput,
      el('h3', {}, 'オフライン準備'),
      el('p', { class: 'muted small' }, '電波の届く場所で先に読み込んでおくと、オフラインでも判定できます（約20MB）。'),
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn',
          onclick: async (ev) => {
            const btn = ev.currentTarget;
            btn.disabled = true;
            try {
              await Promise.all(OCR_ASSETS.map(async (a) => {
                const res = await fetch(a.url.href);
                if (!res.ok) throw new Error(`${a.label}: HTTP ${res.status}`);
                await res.blob();
              }));
              toast('オフライン用OCRデータを読み込みました');
            } catch (e) {
              toast('読み込みに失敗しました: ' + (e && e.message ? e.message : e), 'error');
            } finally {
              btn.disabled = false;
            }
          },
        }, 'オフライン用OCRデータを', el('wbr'), '先に読み込む')
      )
    );
  }

  function askPassphrase() {
    return new Promise((resolve) => {
      const input = el('input', {
        type: 'password',
        autocomplete: 'current-password',
        placeholder: '合言葉',
        class: 'pass',
      });
      let modal = null;
      const close = (value) => {
        if (modal) modal.close();
        resolve(value);
      };
      const form = el('form', {
        class: 'modal-form',
        onsubmit: (ev) => { ev.preventDefault(); close(input.value); },
      },
        el('h3', {}, '管理者としてログイン'),
        el('p', { class: 'muted' }, '作者用の合言葉を入力してください。'),
        input,
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'btn', onclick: () => close(null) }, 'キャンセル'),
          el('button', { type: 'submit', class: 'btn primary' }, '解錠')
        )
      );
      modal = openModal(form);
      setTimeout(() => { try { input.focus(); } catch (_) { /* noop */ } }, 0);
    });
  }

  function adminSection() {
    if (!admin) {
      return el('section', { class: 'card' },
        el('h3', {}, '管理者'),
        el('a', {
          href: '#', class: 'link small',
          onclick: async (ev) => {
            ev.preventDefault();
            const pass = await askPassphrase();
            if (pass == null || pass === '') return;
            try {
              const ok = await unlockAdmin(pass);
              if (!ok) { toast('合言葉が違います', 'error'); return; }
              admin = true;
              toast('管理者モードに切り替えました');
              draw();
            } catch (e) {
              toast('解錠に失敗しました: ' + (e && e.message ? e.message : e), 'error');
            }
          },
        }, '管理者としてログイン')
      );
    }

    const out = el('div', { class: 'json-out' });

    return el('section', { class: 'card admin' },
      el('h3', {}, '管理者'),
      el('p', { class: 'muted' },
        '流れ: 上の表を編集 →「端末内に保存（未公開）」で自分の端末だけに反映 → '
        + '「defaults.js用JSONを書き出す」→ リポジトリの docs/js/data/defaults.js に貼り替えて公開。'),
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn primary',
          onclick: async () => {
            let next;
            try {
              next = collect();
            } catch (e) {
              toast(e.message, 'error');
              return;
            }
            try {
              await saveOverride(next);
              settings = next;
              overridden = true;
              toast('この端末に保存しました（未公開）');
              draw();
            } catch (e) {
              toast('保存に失敗しました: ' + (e && e.message ? e.message : e), 'error');
            }
          },
        }, '端末内に保存（未公開）'),
        el('button', {
          type: 'button', class: 'btn',
          onclick: async () => {
            const ok = await confirmModal('端末内の調整値を捨てて、公式値に戻します。よろしいですか？');
            if (!ok) return;
            try {
              await clearOverride();
              settings = await getSettings();
              overridden = false;
              toast('公式値に戻しました');
              draw();
            } catch (e) {
              toast('戻せませんでした: ' + (e && e.message ? e.message : e), 'error');
            }
          },
        }, '公式値に戻す'),
        el('button', {
          type: 'button', class: 'btn',
          onclick: () => {
            let next;
            try {
              next = collect();
            } catch (e) {
              toast(e.message, 'error');
              return;
            }
            next.weightsVersion = bumpWeightsVersion(settings.weightsVersion);
            const text = JSON.stringify(next, null, 2);
            out.textContent = '';
            const area = el('textarea', { class: 'json', rows: '14', readonly: 'readonly', spellcheck: 'false' });
            area.value = text;
            out.append(
              el('p', { class: 'muted' }, `DEFAULT_SETTINGS にそのまま貼れます（v${next.weightsVersion}）。`),
              area,
              el('div', { class: 'row' },
                el('button', {
                  type: 'button', class: 'btn',
                  onclick: async () => {
                    try {
                      if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(text);
                      } else {
                        area.select();
                        document.execCommand('copy');
                      }
                      toast('コピーしました');
                    } catch (e) {
                      toast('コピーできませんでした。手動で選択してください', 'error');
                    }
                  },
                }, 'コピー')
              )
            );
          },
        }, 'defaults.js用JSONを書き出す'),
        el('button', {
          type: 'button', class: 'btn',
          onclick: () => {
            lockAdmin();
            admin = false;
            toast('管理者モードを終了しました');
            draw();
          },
        }, 'ログアウト')
      ),
      out
    );
  }

  // ---- 描画 ------------------------------------------------------------

  function draw() {
    editors = [];
    container.textContent = '';
    container.append(
      el('div', { class: 'view view-settings' },
        el('h1', { class: 'page-title' }, '設定'),
        headerSection(),
        gradeSection(),
        dataSection(),
        changelogSection(),
        weightsSection(),
        adminSection()
      )
    );
  }

  draw();
}
