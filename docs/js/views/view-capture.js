// スクショの読み取り → 確認フォーム → 判定（結果のお披露目）→ 保存。手入力と編集もこの画面で受ける。
// OCRは必ず「確認フォーム」を挟む。確度の低い項目は赤枠＋「要確認」で目立たせる。

import { el, toast, openBusy, openModal, choiceModal, formatTopPct, topPctEl, setTopPct, nameParts } from '../ui.js';
import { navigate } from '../app.js';
import { putIndividual, getIndividual, listIndividuals } from '../store.js';
import { getSettings } from '../settings.js';
import { individualScore, grade } from '../score/score.js';
import { getDistribution, rankByTopPct } from '../score/dist.js';
import { oneInText, scoreNotes } from './score-notes.js';
import {
  SPECIALTIES, SUBSKILLS, NATURES, MAIN_SKILLS, SUBSKILL_UNLOCK_LEVELS,
} from '../data/gamedata.js';
import { SPECIES } from '../data/species.js';
import {
  INGREDIENTS, SPECIES_INGREDIENTS, INGREDIENT_UNLOCK_LEVELS,
} from '../data/ingredients.js';
import { thumbnailCanvas } from '../ocr/image.js';
import { isWarm } from '../ocr/engine.js';
import { parseScreenshot, resolveIngredients } from '../ocr/layout.js';
import { shareResultCard, saveResultCard } from '../share-card.js';
import { normalize, bestMatch } from '../ocr/fuzzy.js';
import { findDuplicateCandidates } from '../dedupe.js';

const LOW_CONF = 0.8;                 // これ未満は「要確認」
const DEFAULT_UNLOCK = (Array.isArray(SUBSKILL_UNLOCK_LEVELS) && SUBSKILL_UNLOCK_LEVELS.length === 5)
  ? SUBSKILL_UNLOCK_LEVELS.slice()
  : [10, 25, 50, 75, 100];
const ING_UNLOCK = (Array.isArray(INGREDIENT_UNLOCK_LEVELS) && INGREDIENT_UNLOCK_LEVELS.length === 3)
  ? INGREDIENT_UNLOCK_LEVELS.slice()
  : [1, 30, 60];

const on = (node, type, fn) => { node.addEventListener(type, fn); return node; };

// style.css は別担当なので、この画面だけで必要なレイアウトはインラインで閉じておく
const GRID2 = 'display:grid;grid-template-columns:1fr 1fr;gap:10px';
const INLINE = 'display:flex;align-items:center;gap:6px';

function newId() {
  let r = '';
  for (let i = 0; i < 5; i++) r += Math.floor(Math.random() * 36).toString(36);
  return 'm_' + Date.now().toString(36) + '_' + r;
}

function blankModel() {
  return {
    specialty: null, species: null, speciesName: '',
    level: null, sp: null,
    helpMin: null, helpSecPart: null, carryLimit: null,
    mainSkill: null, mainSkillLevel: null,
    subskills: [null, null, null, null, null],
    unlockLevels: DEFAULT_UNLOCK.slice(),
    ingredients: [null, null, null],
    nature: null, nickname: '', note: '',
    conf: {},
  };
}

/** parseFields の結果をフォームの初期値に落とす */
function fromFields(f) {
  const m = blankModel();
  if (!f) return m;
  m.specialty = f.specialty.value;
  m.species = f.species.value;
  // 種族が特定できたら表示は正式名にそろえる（OCRの「オンバツト」のまま出すと保存時にIDを落とす）
  m.speciesName = nameOfSpecies(f.species.value) || f.species.rawName || '';
  m.level = f.level.value;
  m.sp = f.sp.value;
  if (f.helpIntervalSec.value != null) {
    m.helpMin = Math.floor(f.helpIntervalSec.value / 60);
    m.helpSecPart = f.helpIntervalSec.value % 60;
  }
  m.carryLimit = f.carryLimit.value;
  m.mainSkill = f.mainSkill.value;
  m.mainSkillLevel = f.mainSkillLevel.value;
  m.subskills = (f.subskills.value || []).slice(0, 5);
  while (m.subskills.length < 5) m.subskills.push(null);
  m.unlockLevels = (f.subskillUnlockLevels.value || DEFAULT_UNLOCK).slice(0, 5);
  while (m.unlockLevels.length < 5) m.unlockLevels.push(DEFAULT_UNLOCK[m.unlockLevels.length]);
  m.ingredients = pad3(f.ingredients ? f.ingredients.value : null);
  m.nature = f.nature.value;
  m.conf = {
    specialty: f.specialty.conf,
    species: f.species.conf,
    level: f.level.conf,
    sp: f.sp.conf,
    helpIntervalSec: f.helpIntervalSec.conf,
    carryLimit: f.carryLimit.conf,
    mainSkill: f.mainSkill.conf,
    mainSkillLevel: f.mainSkillLevel.conf,
    nature: f.nature.conf,
  };
  for (let i = 0; i < 5; i++) {
    m.conf['subskill' + (i + 1)] = (f.subskills.conf || [])[i] || 0;
    m.conf['unlock' + (i + 1)] = (f.subskillUnlockLevels.conf || [])[i] || 0;
  }
  for (let i = 0; i < 3; i++) {
    m.conf['ingredient' + (i + 1)] = (f.ingredients ? (f.ingredients.conf || []) : [])[i] || 0;
  }
  return m;
}

/** 食材3枠の配列を必ず3要素にそろえる */
function pad3(list) {
  const out = Array.isArray(list) ? list.slice(0, 3) : [];
  while (out.length < 3) out.push(null);
  return out.map((v) => (v && (v.ing || v.count != null) ? { ing: v.ing || null, count: v.count ?? null } : null));
}

/** 保存済みの個体をフォームの初期値に落とす（編集モード） */
function fromIndividual(ind) {
  const m = blankModel();
  m.specialty = ind.specialty || null;
  m.species = ind.species || null;
  m.speciesName = ind.speciesName || nameOfSpecies(ind.species) || '';
  m.level = ind.level ?? null;
  m.sp = ind.sp ?? null;
  if (ind.helpIntervalSec != null) {
    m.helpMin = Math.floor(ind.helpIntervalSec / 60);
    m.helpSecPart = ind.helpIntervalSec % 60;
  }
  m.carryLimit = ind.carryLimit ?? null;
  m.mainSkill = ind.mainSkill || null;
  m.mainSkillLevel = ind.mainSkillLevel ?? null;
  m.subskills = Array.isArray(ind.subskills) ? ind.subskills.slice(0, 5) : [];
  while (m.subskills.length < 5) m.subskills.push(null);
  m.unlockLevels = Array.isArray(ind.subskillUnlockLevels)
    ? ind.subskillUnlockLevels.slice(0, 5) : DEFAULT_UNLOCK.slice();
  while (m.unlockLevels.length < 5) m.unlockLevels.push(DEFAULT_UNLOCK[m.unlockLevels.length]);
  m.ingredients = pad3(ind.ingredients);
  m.nature = ind.nature || null;
  m.nickname = ind.nickname || '';
  m.note = ind.note || '';
  return m; // 保存済みの値は確定値として扱うので conf は空（＝要確認を出さない）
}

function nameOfSpecies(id) {
  if (!id) return '';
  const s = (SPECIES || []).find((x) => x.id === id);
  return s ? s.name : '';
}

/** 入力された種族名から speciesId を引く（表記ゆれを吸収） */
function speciesIdByName(text) {
  const n = normalize(text);
  if (!n) return null;
  for (const s of (SPECIES || [])) {
    if (normalize(s.name) === n) return s.id;
    if (Array.isArray(s.aliases) && s.aliases.some((a) => normalize(a) === n)) return s.id;
  }
  // 完全一致しなくても、ほぼ同じなら拾う（小さい「ッ」の打ち間違いなど）
  const m = bestMatch(text, SPECIES, { threshold: 0.85 });
  return m ? m.item.id : null;
}

// ── 部品 ────────────────────────────────────────────────

function select(options, value, { empty = '—' } = {}) {
  const sel = document.createElement('select');
  if (empty != null) {
    const o = document.createElement('option');
    o.value = '';
    o.textContent = empty;
    sel.appendChild(o);
  }
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.id;
    o.textContent = opt.name;
    sel.appendChild(o);
  }
  sel.value = value == null ? '' : String(value);
  return sel;
}

function numberInput(value, { min, max, step = 1, placeholder = '' } = {}) {
  const i = document.createElement('input');
  i.type = 'number';
  i.inputMode = 'numeric';
  if (min != null) i.min = String(min);
  if (max != null) i.max = String(max);
  i.step = String(step);
  if (placeholder) i.placeholder = placeholder;
  i.value = value == null ? '' : String(value);
  return i;
}

function textInput(value, { placeholder = '', list = null, maxLength = 60 } = {}) {
  const i = document.createElement('input');
  i.type = 'text';
  i.maxLength = maxLength;
  if (placeholder) i.placeholder = placeholder;
  if (list) i.setAttribute('list', list);
  i.value = value == null ? '' : String(value);
  return i;
}

// ラベルと部品を結ぶ id の連番
let fieldSeq = 0;

/** ラベル＋コントロールを .field で包む。conf が低ければ「要確認」、十分高ければ「読み取り」を出す */
function field(labelText, control, conf) {
  const low = typeof conf === 'number' && conf > 0 && conf < LOW_CONF;
  const unread = typeof conf === 'number' && conf === 0;
  const label = el('label', {}, labelText);
  const wrap = el('div', { class: 'field' }, label);
  wrap.appendChild(control);
  // ラベルと部品を結び付ける（読み上げで欄の名前が分かるように）。部品が複数入る行は最初の部品に付ける
  const target = control.matches('input, select, textarea')
    ? control : control.querySelector('select, input:not([type="hidden"]), textarea');
  if (target) {
    if (!target.id) target.id = 'psr-f' + (++fieldSeq);
    label.htmlFor = target.id;
  }
  markLowConf(wrap, low || unread);
  return wrap;
}

/** 入力の誤りを欄に示す（赤い枠＋下に短い説明）。値が変わったら clearInvalid で消す */
function setInvalid(control, message) {
  const wrap = control.closest('.field');
  control.setAttribute('aria-invalid', 'true');
  if (!wrap) return;
  wrap.classList.add('is-invalid');
  if (message && !wrap.querySelector('.field-error')) {
    const msg = el('div', { class: 'field-error', role: 'alert', id: 'psr-e' + (++fieldSeq) }, message);
    wrap.appendChild(msg);
    control.setAttribute('aria-describedby', msg.id);
  }
}

function clearInvalid(control) {
  control.removeAttribute('aria-invalid');
  control.removeAttribute('aria-describedby');
  const wrap = control.closest('.field');
  if (!wrap) return;
  wrap.classList.remove('is-invalid');
  const msg = wrap.querySelector('.field-error');
  if (msg) msg.remove();
}

/** 枠ごとの行（サブスキル・食材）。ラベルを「枠N」と解放Lvの2段にして、部品の左に置く */
function slotField(slotText, lvText, control, conf) {
  const wrap = field(slotText, control, conf);
  wrap.classList.add('field-slot');
  const label = wrap.querySelector('label');
  // 「要確認」が付いていればその前に入れて、枠 → Lv → 要確認 の順にそろえる
  label.insertBefore(el('span', { class: 'slot-lv' }, lvText), label.querySelector('.conf-warn, .conf-read'));
  return wrap;
}

/** field() が作った枠の「要確認」表示を出し入れする（食材構成は種族によって後から変わる） */
function markLowConf(wrap, low) {
  if (!wrap) return;
  wrap.classList.toggle('low-conf', !!low);
  const label = wrap.querySelector('label');
  if (!label) return;
  const warn = label.querySelector('.conf-warn');
  if (low && !warn) {
    label.appendChild(el('span', { class: 'conf-warn' }, '要確認'));
  } else if (!low && warn) {
    warn.remove();
  }
}

/** 種族の枠N（0起点）の食材候補。表に無ければ null */
function ingCandidates(speciesId, slot) {
  const t = (speciesId && SPECIES_INGREDIENTS) ? SPECIES_INGREDIENTS[speciesId] : null;
  const pool = t ? t['slot' + (slot + 1)] : null;
  return (Array.isArray(pool) && pool.length) ? pool : null;
}

function ingName(id) {
  const x = (INGREDIENTS || []).find((y) => y.id === id);
  return x ? x.name : String(id || '');
}

/** ms を「M/D」に。読めなければ空文字 */
function shortDate(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

/** 重複候補の説明（「この記録を更新」ボタンの中に出す） */
function duplicateDetail(cand, m) {
  const ind = cand.ind;
  const name = ind.speciesName || nameOfSpecies(ind.species) || '—';
  // レベルの変化は両方分かっているときだけ「Lv.42 → Lv.50」。片方だけなら分かるほうだけ出す
  const both = ind.level != null && m.level != null && ind.level !== m.level;
  const known = ind.level != null ? ind.level : m.level;
  const lvText = both ? 'Lv.' + ind.level + ' → Lv.' + m.level : (known != null ? 'Lv.' + known : '');
  const lines = [el('strong', {}, name + (lvText ? '　' + lvText : ''))];
  const sub = [];
  if (ind.nickname) sub.push('「' + ind.nickname + '」');
  const date = shortDate(ind.updatedAt || ind.createdAt);
  if (date) sub.push(date + ' 保存');
  if (sub.length) lines.push(el('span', { class: 'small' }, sub.join('　')));
  if (cand.kind === 'near' && Array.isArray(cand.diffSlots) && cand.diffSlots.length) {
    lines.push(el('span', { class: 'small muted' },
      cand.diffSlots.map((i) => '枠' + (i + 1)).join('・') + 'のサブスキルが違います'));
  }
  return lines;
}

/** 前に登録した個体と同じかを尋ねる。候補 / 'new'（別の個体として保存）/ null（閉じた） */
function askDuplicate(cands, m) {
  return choiceModal({
    title: '前に登録した個体と同じかもしれません',
    choices: [
      ...cands.map((c, i) => ({
        label: 'この記録を更新', value: c, primary: i === 0, detail: duplicateDetail(c, m),
      })),
      { label: '別の個体として保存', value: 'new' },
    ],
    cancelLabel: 'キャンセル',
  });
}

function numToNull(input) {
  const v = input.value.trim();
  if (v === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

// ── 画面 ────────────────────────────────────────────────

export async function render(container, params = {}) {
  container.textContent = '';
  const root = el('div', {});
  container.appendChild(root);

  let editing = null;
  if (params && params.id) {
    try {
      editing = await getIndividual(params.id);
    } catch (_) {
      toast('読み込みに失敗しました', 'error');
    }
    if (!editing) {
      toast('個体が見つかりませんでした', 'error');
      navigate('#/');
      return;
    }
    renderForm(root, fromIndividual(editing), { editing });
    return;
  }

  renderChooser(root);
}

function renderChooser(root) {
  root.textContent = '';
  root.classList.remove('is-judged', 'is-form');
  root.appendChild(el('h1', { class: 'mt-0 page-title' }, '判定'));

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.hidden = true;

  const pick = on(el('button', { class: 'btn btn-primary', type: 'button' }, 'スクショを選ぶ'), 'click', () => {
    fileInput.click();
  });
  const manual = on(el('button', { class: 'btn', type: 'button' }, '手入力で登録'), 'click', () => {
    renderForm(root, blankModel(), { manual: true });
  });

  on(fileInput, 'change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = ''; // 同じファイルをもう一度選べるように必ず空へ
    if (file) await runOcr(root, file);
  });

  // どの画面を撮ればよいかの線画（ポケモンの詳細画面。読み取るサブスキルとせいかくの所だけ月色で示す）
  const hint = el('div', {
    class: 'chooser-art',
    'aria-hidden': 'true',
    // 画面の中は夜空。読み取る所（サブスキルの5枠とせいかく）が月色で灯り、その先に結果の月が出る
    html: '<svg viewBox="0 0 160 170" fill="none" stroke-linecap="round" stroke-linejoin="round">'
      + '<defs><linearGradient id="art-night" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#343a8c"/><stop offset="1" stop-color="#12163a"/></linearGradient></defs>'
      + '<rect class="art-body" x="34" y="6" width="92" height="158" rx="16"/>'
      + '<rect x="40" y="12" width="80" height="146" rx="11" fill="url(#art-night)"/>'
      + '<g fill="#f5f1e3" opacity=".8"><circle cx="52" cy="26" r="1"/><circle cx="108" cy="22" r="1.2"/><circle cx="96" cy="40" r=".9"/><circle cx="60" cy="52" r=".8"/><circle cx="112" cy="58" r=".8"/></g>'
      + '<circle cx="80" cy="40" r="13" fill="#f6c644"/><circle cx="80" cy="40" r="19" fill="#f6c644" opacity=".16"/>'
      + '<g stroke="#c3c7e3" stroke-width="2" opacity=".55"><path d="M56 70h48M64 79h32"/></g>'
      + '<g class="art-read" stroke-width="2"><rect x="50" y="92" width="28" height="11" rx="5.5"/><rect x="82" y="92" width="28" height="11" rx="5.5"/>'
      + '<rect x="50" y="108" width="28" height="11" rx="5.5"/><rect x="82" y="108" width="28" height="11" rx="5.5"/>'
      + '<rect x="50" y="124" width="28" height="11" rx="5.5"/><rect x="50" y="141" width="60" height="10" rx="5"/></g>'
      + '</svg>',
  });
  const steps = el('ol', { class: 'steps' },
    el('li', {}, '撮る'), el('li', {}, '確かめる'), el('li', {}, '判定'));

  const card = el('div', { class: 'card chooser' },
    hint,
    steps,
    el('p', { class: 'muted mt-0' },
      'ポケモンの詳細画面のスクショを選ぶと、とくいタイプ・サブスキル・せいかくを読み取ります。'),
    el('div', { class: 'btn-row' }, pick, manual),
    fileInput);
  root.appendChild(card);
}

async function runOcr(root, file) {
  const first = !isWarm();
  const busy = openBusy('読み取り中', first ? '初回はOCRデータ約6MBを読み込みます' : '画像を準備しています');
  let fields = null;
  let shownPct = 0;
  try {
    fields = await parseScreenshot(file, (p) => {
      const six = first && /読み込み中/.test(p.message || '') ? '（約6MB）' : '';
      // 何を数えているかが分かるよう「項目を読み取り中 7 / 16」と出し、バーも同じ分母（7/16）で進める
      const m = /^読み取り中\s*[（(]\s*(\d+)\s*\/\s*(\d+)\s*[）)]$/.exec(p.message || '');
      const text = m ? '項目を読み取り中 ' + m[1] + ' / ' + m[2] : (p.message || '処理中');
      const pct = m && Number(m[2]) > 0 ? (Number(m[1]) / Number(m[2])) * 100 : p.pct;
      // バーは後ろへ戻さない（準備の知らせが項目の途中に挟まっても縮まないように）
      if (typeof pct === 'number') shownPct = Math.max(shownPct, pct);
      busy.update(text + six, shownPct);
    });
  } catch (_) {
    busy.close();
    toast('画像を読み取れませんでした。手入力で登録してください', 'error');
    renderForm(root, blankModel(), { manual: true });
    return;
  }
  busy.close();
  if (!fields || !fields.specialty.value) {
    toast('読み取れなかった項目があります。確認してください', 'error');
  }
  renderForm(root, fromFields(fields), {
    canvas: fields && fields.debug ? fields.debug.canvas : null,
    colorCanvas: fields && fields.debug ? fields.debug.colorCanvas : null,
    anchors: fields && fields.debug ? fields.debug.anchors : null,
    // 元のスクショは確認フォームの間だけ見られるようにする（保存はしない。保存・選び直しで破棄）
    imageUrl: URL.createObjectURL(file),
    rawText: fields ? fields.rawText : '',
    fields,
  });
}

/** 確認フォームで持っていたスクショのURLを破棄する（保存後や選び直し時） */
function releaseImage(ctx) {
  if (ctx && ctx.imageUrl) {
    try { URL.revokeObjectURL(ctx.imageUrl); } catch (_) { /* 二重解放は無視 */ }
    ctx.imageUrl = null;
  }
}

/** 元スクショを拡大して見るモーダル */
function openScreenshotModal(ctx) {
  if (!ctx || !ctx.imageUrl) return;
  const img = el('img', { src: ctx.imageUrl, alt: '読み取ったスクショ', style: 'display:block;width:100%;height:auto' });
  const closeBtn = el('button', { class: 'btn', type: 'button' }, '閉じる');
  // 読み取った文字（OCRの生テキスト）は、確かめたい人だけが開けるようシートの下に畳んでおく
  let raw = null;
  if (ctx.rawText || ctx.canvas) {
    raw = document.createElement('details');
    raw.appendChild(el('summary', {}, '読み取った文字'));
    if (ctx.canvas) {
      try {
        const thumb = thumbnailCanvas(ctx.canvas, 160);
        thumb.style.border = '1px solid var(--line)';
        thumb.style.borderRadius = '8px';
        raw.appendChild(el('div', { class: 'small muted' }, '前処理後の画像'));
        raw.appendChild(thumb);
      } catch (_) { /* サムネイルは出せなくても構わない */ }
    }
    const a = ctx.fields && ctx.fields.debug ? ctx.fields.debug.anchors : null;
    if (a) {
      raw.appendChild(el('div', { class: 'small muted' },
        `アンカー H1=${a.H1 ?? '—'} H2=${a.H2 ?? '—'} CB=${a.CB ?? '—'} 倍率=${(a.scale || 1).toFixed(2)}`));
    }
    const pre = document.createElement('pre');
    pre.className = 'ocr-raw';
    pre.textContent = ctx.rawText || '(なし)';
    raw.appendChild(pre);
  }
  const box = el('div', {},
    el('h3', { class: 'mt-0 sheet-title' }, '読み取ったスクショ'),
    el('div', { class: 'small muted' }, '保存はされません'),
    img,
    raw,
    el('div', { class: 'actions' }, closeBtn));
  const modal = openModal(box);
  closeBtn.addEventListener('click', () => modal.close());
}

/** スクショから食材アイコンの行（Lv.30/60 タグ・アイコン・個数バッジ）を切り出した帯を返す */
function ingredientStrip(ctx) {
  const src = ctx && ctx.colorCanvas;
  const a = ctx && ctx.anchors;
  if (!src || !a || a.H1 == null) return null;
  const s = a.scale || 1;
  const x0 = Math.max(0, Math.round(430 * s));
  const y0 = Math.max(0, Math.round(a.H1 - 548 * s));
  const x1 = Math.min(src.width, Math.round(1080 * s));
  const y1 = Math.min(src.height, Math.round(a.H1 - 378 * s));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 50 || h < 20) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(src, x0, y0, w, h, 0, 0, w, h);
  c.className = 'ing-strip';
  c.title = 'スクショの食材欄';
  return c;
}

function renderForm(root, model, ctx) {
  root.textContent = '';
  root.classList.remove('is-judged');
  // フォームの間はドックを隠す（CSS）。下は「判定する」と「戻る」だけにする
  root.classList.add('is-form');
  const editing = ctx.editing || null;
  // スクショを読んでいない（手入力・読み取り失敗）ときは、読み取り前提の文言と「要確認」を出さない
  const manual = !!ctx.manual && !ctx.fields;
  const backIcon = () => el('span', { html: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>' });
  if (editing) {
    // 編集は詳細から来るので、詳細と同じ形の「戻る」を題の上に置く
    root.appendChild(el('a', { class: 'back-link', href: '#/mon/' + editing.id }, backIcon(), '戻る'));
  } else if (manual) {
    // 手入力も同じ形の「戻る」を題の上に置く（判定の最初の画面へ）
    root.appendChild(on(el('a', { class: 'back-link', href: '#/new' }, backIcon(), '戻る'), 'click', (e) => {
      e.preventDefault();
      releaseImage(ctx);
      renderChooser(root);
    }));
  }
  const heading = el('h1', { class: 'mt-0 page-title' },
    editing ? '個体を編集' : (manual ? '手入力で登録' : '読み取り結果を確認'));
  root.appendChild(heading);
  if (ctx.imageUrl) {
    // 読み取れた項目の数を1行で知らせ、右に「スクショを見る」を置く（欄ごとの印は「要確認」だけにする）
    // フォームに欄がある17項目のうち、十分な確度で読めた数
    const shown = ['specialty', 'species', 'level', 'sp', 'helpIntervalSec', 'carryLimit', 'mainSkill', 'mainSkillLevel', 'nature',
      'subskill1', 'subskill2', 'subskill3', 'subskill4', 'subskill5', 'ingredient1', 'ingredient2', 'ingredient3'];
    const readCount = shown.filter((k) => typeof (model.conf || {})[k] === 'number' && model.conf[k] >= LOW_CONF).length;
    const viewBtn = el('button', { class: 'btn btn-small nw', type: 'button' }, 'スクショを見る');
    viewBtn.addEventListener('click', () => openScreenshotModal(ctx));
    root.appendChild(el('div', { class: 'form-head read-summary' },
      el('span', {}, 'スクショから​' + readCount + '項目を​読み取りました'), viewBtn));
  }

  // ── 基本 ──
  const specialtySel = select(SPECIALTIES, model.specialty);
  const speciesInput = textInput(model.speciesName, { placeholder: 'ポケモン名' });
  speciesInput.autocomplete = 'off';
  // 種族名の候補。ひらがなで打っても出るよう、一覧の絞り込みと同じそろえ方（全角半角・かな・空白）で探す
  const suggestKey = (t) => String(t || '').normalize('NFKC')
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/\s+/g, '').toLowerCase();
  const speciesKeys = (SPECIES || []).map((s) => ({ name: s.name, key: suggestKey(s.name) }));
  const suggestBox = el('div', { class: 'suggest', role: 'group', 'aria-label': 'ポケモン名の候補' });
  suggestBox.hidden = true;
  function drawSuggest() {
    const q = suggestKey(speciesInput.value);
    suggestBox.textContent = '';
    if (q) {
      // 頭から合うものを先に、最大6件。打った名前そのものだけが残るときは出さない
      const head = speciesKeys.filter((s) => s.key.startsWith(q));
      const mid = speciesKeys.filter((s) => !s.key.startsWith(q) && s.key.includes(q));
      const hits = [...head, ...mid].slice(0, 6);
      if (!(hits.length === 1 && hits[0].name === speciesInput.value.trim())) {
        for (const s of hits) {
          const b = el('button', { class: 'suggest-item', type: 'button' }, s.name);
          on(b, 'click', () => {
            speciesInput.value = s.name;
            suggestBox.hidden = true;
            speciesInput.dispatchEvent(new Event('input', { bubbles: true }));
            speciesInput.dispatchEvent(new Event('change', { bubbles: true }));
            try { speciesInput.focus({ preventScroll: true }); } catch (_) { speciesInput.focus(); }
          });
          suggestBox.appendChild(b);
        }
      }
    }
    suggestBox.hidden = !suggestBox.childElementCount;
  }
  on(speciesInput, 'input', (e) => { if (e.isTrusted !== false) drawSuggest(); });
  on(speciesInput, 'keydown', (e) => { if (e.key === 'Escape') suggestBox.hidden = true; });
  const speciesWrap = el('div', { class: 'suggest-wrap' }, speciesInput, suggestBox);
  // 欄と候補の外へフォーカスが出たら畳む（候補のボタンへ移ったときは畳まない）
  on(speciesWrap, 'focusout', () => {
    setTimeout(() => { if (!speciesWrap.contains(document.activeElement)) suggestBox.hidden = true; }, 200);
  });
  // 候補を押したときに欄のフォーカスを外さない（押す前に候補が畳まれてしまわないように）
  on(suggestBox, 'mousedown', (e) => e.preventDefault());
  const levelInput = numberInput(model.level, { min: 1, max: 100, placeholder: 'Lv' });
  const spInput = numberInput(model.sp, { min: 0, max: 99999, placeholder: 'SP' });
  // おてつだい時間は 時・分・秒 の3欄（詳細の「1時間25分51秒」と同じ形）。保存する値は今までどおり秒の合計
  const helpHour = model.helpMin == null ? null : Math.floor(model.helpMin / 60);
  const helpHourInput = numberInput(helpHour ? helpHour : null, { min: 0, max: 99, placeholder: '0' });
  const helpMinInput = numberInput(model.helpMin == null ? null : model.helpMin % 60, { min: 0, max: 999, placeholder: '0' });
  const helpSecInput = numberInput(model.helpSecPart, { min: 0, max: 59, placeholder: '0' });
  for (const n of [helpHourInput, helpMinInput, helpSecInput]) n.classList.add('help-part');
  helpHourInput.setAttribute('aria-label', 'おてつだい時間（時間）');
  helpMinInput.setAttribute('aria-label', 'おてつだい時間（分）');
  helpSecInput.setAttribute('aria-label', 'おてつだい時間（秒）');
  const carryInput = numberInput(model.carryLimit, { min: 1, max: 300, placeholder: '個' });

  const basic = el('div', { class: 'card' },
    el('h3', { class: 'mt-0' }, '基本'),
    // ポケモンを先に置く（名前を入れると、下のとくいタイプが自動で合う）
    field('ポケモン', speciesWrap, model.conf.species),
    field('とくいタイプ（必須）', specialtySel, model.conf.specialty),
    el('div', { class: 'grid-2', style: GRID2 },
      field('レベル', levelInput, model.conf.level),
      field('SP', spInput, model.conf.sp)),
    field('おてつだい時間',
      el('div', { class: 'inline-2 help-time', style: INLINE },
        helpHourInput, el('span', { class: 'small muted' }, '時間'),
        helpMinInput, el('span', { class: 'small muted' }, '分'),
        helpSecInput, el('span', { class: 'small muted' }, '秒')),
      model.conf.helpIntervalSec),
    field('最大所持数', carryInput, model.conf.carryLimit));
  root.appendChild(basic);

  // ── メインスキル ──
  const mainSel = select(MAIN_SKILLS, model.mainSkill);
  const mainLvInput = numberInput(model.mainSkillLevel, { min: 1, max: 10, placeholder: 'Lv' });
  root.appendChild(el('div', { class: 'card' },
    el('h3', { class: 'mt-0' }, 'メインスキル'),
    field('メインスキル', mainSel, model.conf.mainSkill),
    field('スキルレベル', mainLvInput, model.conf.mainSkillLevel)));

  // ── サブスキル5枠 ──
  const subSels = [];
  const unlockInputs = [];
  const subCard = el('div', { class: 'card' }, el('h3', { class: 'mt-0' }, 'サブスキル'));
  for (let i = 0; i < 5; i++) {
    const sel = select(SUBSKILLS, model.subskills[i]);
    // 解放Lvはゲーム仕様で枠ごとに固定（10/25/50/70/80）なので編集させず表示だけにする
    const unlockLv = model.unlockLevels[i] ?? DEFAULT_UNLOCK[i];
    const unlock = numberInput(unlockLv, { min: 1, max: 100 });
    unlock.type = 'hidden';
    sel.style.flex = '1 1 auto';
    sel.style.minWidth = '0';
    subSels.push(sel);
    unlockInputs.push(unlock);
    subCard.appendChild(slotField(
      '枠' + (i + 1), 'Lv.' + unlockLv,
      el('div', { class: 'inline-2', style: INLINE }, sel, unlock),
      model.conf['subskill' + (i + 1)],
    ));
  }
  root.appendChild(subCard);

  // ── 食材構成3枠 ──
  // 食材アイコンは画像なのでOCRしない。個数バッジ（x1/x2/x4）だけ読み、
  // 種族の候補表と突き合わせて絞る。一意に決まらない枠はここで選んでもらう。
  const ingSels = [];
  const ingCountInputs = [];
  const ingCountWraps = [];
  const ingRows = [];
  const ingCard = el('div', { class: 'card' },
    el('h3', { class: 'mt-0' }, '食材構成'),
    manual ? null
      : el('p', { class: 'small muted mt-0' }, '個数はスクショから読み取ります。食材が絞れない枠は選んでください。'));
  const strip = ingredientStrip(ctx);
  if (strip) ingCard.appendChild(strip);
  for (let i = 0; i < 3; i++) {
    const sel = document.createElement('select');
    sel.style.flex = '1 1 auto';
    sel.style.minWidth = '0';
    const cnt = numberInput(null, { min: 1, max: 20, placeholder: '個' });
    cnt.classList.add('ing-count-input');
    cnt.setAttribute('aria-label', '枠' + (i + 1) + 'の個数');
    cnt.style.width = '5em';
    const times = el('span', { class: 'small muted' }, '×');
    ingSels.push(sel);
    ingCountInputs.push(cnt);
    ingCountWraps.push([times, cnt]);
    const row = slotField(
      '枠' + (i + 1), 'Lv.' + ING_UNLOCK[i],
      el('div', { class: 'inline-2', style: INLINE }, sel, times, cnt),
      model.conf['ingredient' + (i + 1)],
    );
    ingRows.push(row);
    ingCard.appendChild(row);
  }
  root.appendChild(ingCard);

  /** 枠 i の候補リストを今の種族で作り直す。表が無い種族は全食材から選ばせる */
  function fillIngOptions(i, speciesId) {
    const sel = ingSels[i];
    const pool = ingCandidates(speciesId, i);
    sel.textContent = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '—';
    sel.appendChild(blank);
    if (pool) {
      for (const c of pool) {
        const o = document.createElement('option');
        o.value = c.ing;
        o.textContent = ingName(c.ing) + ' ×' + c.count;
        o.dataset.count = String(c.count);
        sel.appendChild(o);
      }
    } else {
      for (const ing of (INGREDIENTS || [])) {
        const o = document.createElement('option');
        o.value = ing.id;
        o.textContent = ing.name;
        sel.appendChild(o);
      }
    }
  }

  /** 候補に無い食材（表の更新前に保存した個体など）を落とさないよう option を足す */
  function selectIng(i, ing) {
    const sel = ingSels[i];
    sel.value = ing || '';
    if (ing && sel.value !== ing) {
      const o = document.createElement('option');
      o.value = ing;
      o.textContent = ingName(ing);
      sel.appendChild(o);
      sel.value = ing;
    }
  }

  function markIngRow(i) {
    // 「要確認」はスクショを読んだときだけ。手入力・編集の空欄は、ただの未入力なので赤くしない
    if (!ctx.fields) return;
    markLowConf(ingRows[i], !(ingSels[i].value && ingCountInputs[i].value.trim()));
  }

  /** 候補表がある種族なら個数は候補から決まるので入力欄を隠し、選択中の候補の個数を反映する */
  function syncCountVisibility(i) {
    const opts = [...ingSels[i].options].filter((o) => o.value);
    const hasTable = opts.length > 0 && opts.every((o) => o.dataset && o.dataset.count);
    for (const node of ingCountWraps[i]) node.hidden = hasTable;
    if (hasTable) {
      const o = ingSels[i].selectedOptions && ingSels[i].selectedOptions[0];
      if (o && o.dataset && o.dataset.count) ingCountInputs[i].value = o.dataset.count;
    }
  }

  let ingSpeciesId = speciesIdByName(speciesInput.value.trim());
  for (let i = 0; i < 3; i++) {
    fillIngOptions(i, ingSpeciesId);
    const v = model.ingredients[i];
    selectIng(i, v ? v.ing : null);
    ingCountInputs[i].value = (v && v.count != null) ? String(v.count) : '';
    syncCountVisibility(i);
    markIngRow(i);
    on(ingSels[i], 'change', () => {
      const o = ingSels[i].selectedOptions && ingSels[i].selectedOptions[0];
      if (o && o.dataset && o.dataset.count) ingCountInputs[i].value = o.dataset.count;
      markIngRow(i);
    });
    on(ingCountInputs[i], 'input', () => markIngRow(i));
  }

  /** 種族が変わったら候補を作り直す。個数は残したまま食材を引き直す */
  function rebuildIngredients() {
    const id = speciesIdByName(speciesInput.value.trim());
    if (id === ingSpeciesId) return;
    ingSpeciesId = id;
    // とくいタイプは種族で決まるので、種族を直したら合わせる（読み違いを直したのにタイプが前のまま、を防ぐ）
    const sp = id ? SPECIES.find((s) => s.id === id) : null;
    if (sp && sp.specialty && specialtySel.value !== sp.specialty) {
      specialtySel.value = sp.specialty;
      specialtySel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const counts = ingCountInputs.map((c) => numToNull(c));
    const resolved = resolveIngredients(id, counts);
    for (let i = 0; i < 3; i++) {
      fillIngOptions(i, id);
      const r = resolved[i];
      selectIng(i, r ? r.ing : null);
      const c = (r && r.count != null) ? r.count : counts[i];
      ingCountInputs[i].value = c == null ? '' : String(c);
      syncCountVisibility(i);
      markIngRow(i);
    }
  }
  on(speciesInput, 'input', rebuildIngredients);
  on(speciesInput, 'change', rebuildIngredients);

  // ── せいかく・メモ ──
  const natureSel = select(NATURES, model.nature);
  const nickInput = textInput(model.nickname, { placeholder: '呼び名（任意）', maxLength: 30 });
  const noteArea = document.createElement('textarea');
  noteArea.rows = 2;
  noteArea.maxLength = 200;
  noteArea.placeholder = 'メモ（任意）';
  noteArea.value = model.note || '';
  root.appendChild(el('div', { class: 'card' },
    el('h3', { class: 'mt-0' }, 'せいかく・メモ'),
    field('せいかく', natureSel, model.conf.nature),
    field('呼び名', nickInput),
    field('メモ', noteArea)));

  // ── 判定結果（「判定する」を押すまで伏せておく）──
  const resultCard = el('div', { class: 'night hero result-card' });
  resultCard.hidden = true;
  root.appendChild(resultCard);

  // （読み取った文字は「スクショを見る」のシートの下に移した）

  // ── 操作 ──
  const judgeBtn = el('button', { class: 'btn btn-primary', type: 'button' }, editing ? '保存して判定' : '判定する');
  const retry = on(el('button', { class: 'btn', type: 'button' },
    editing ? 'やめる' : (manual ? '戻る' : '別のスクショを選ぶ')), 'click', () => {
    releaseImage(ctx);
    if (editing) navigate('#/mon/' + editing.id);
    else renderChooser(root);
  });
  // 判定のあとはフォームを畳んで結果だけを見せる。直したいときはこのボタンでフォームへ戻る
  const fixBtn = on(el('button', { class: 'btn', type: 'button' }, '入力を直す'), 'click', () => {
    hideResult();
    judgeBtn.scrollIntoView({ block: 'end' });
  });
  // 判定のあとの主な次の一手。スクショでも手入力でも同じ名前で、判定の最初の画面へ戻る
  // 編集のあとは、来た道（詳細）へ戻るのが主な次の一手
  const nextBtn = on(el('button', { class: 'btn btn-primary', type: 'button' }, editing ? '詳細へ戻る' : '続けて判定する'), 'click', () => {
    releaseImage(ctx);
    if (editing) navigate('#/mon/' + editing.id);
    else renderChooser(root);
  });
  // 「判定する」は長いフォームのどこにいても押せるよう、画面の下に貼り付ける
  root.appendChild(el('div', { class: 'judge-bar' }, judgeBtn));
  // 判定のあとは同じ場所に「入力を直す」「続けて判定する」を貼り付ける（ドックは出さないので隠れない）
  const resultBar = el('div', { class: 'judge-bar result-bar' }, fixBtn, nextBtn);
  resultBar.hidden = true;
  root.appendChild(resultBar);
  // 編集・手入力の戻り道は上の「‹ 戻る」だけにする（下に同じボタンを重ねない）
  if (editing || manual) retry.classList.add('is-gone');
  root.appendChild(el('div', { class: 'btn-row form-actions' }, retry));

  // 判定したら即アプリに保存する（保存し忘れ防止）。同じフォームで判定し直したときは同じ個体を上書きする
  let savedId = editing ? editing.id : null;
  let savedCreatedAt = editing && editing.createdAt ? editing.createdAt : null;
  let updatedExisting = false; // 重複確認で「この記録を更新」を選んだ
  function buildIndividual(m) {
    const now = Date.now();
    if (!savedId) savedId = newId();
    if (!savedCreatedAt) savedCreatedAt = now;
    return {
      id: savedId,
      schemaVersion: 1,
      species: m.species,
      speciesName: m.speciesName,
      specialty: m.specialty,
      level: m.level,
      sp: m.sp,
      helpIntervalSec: m.helpIntervalSec,
      carryLimit: m.carryLimit,
      mainSkill: m.mainSkill,
      mainSkillLevel: m.mainSkillLevel,
      subskills: m.subskills,
      subskillUnlockLevels: m.subskillUnlockLevels,
      ingredients: m.ingredients,
      nature: m.nature,
      nickname: m.nickname,
      note: m.note,
      ocr: buildOcrRecord(ctx, editing),
      createdAt: savedCreatedAt,
      updatedAt: now,
    };
  }

  // ── フォームの値を読み出す ──
  function readModel() {
    const hour = numToNull(helpHourInput);
    const min = numToNull(helpMinInput);
    const sec = numToNull(helpSecInput);
    const helpIntervalSec = (hour == null && min == null && sec == null)
      ? null : (hour || 0) * 3600 + (min || 0) * 60 + (sec || 0);
    const name = speciesInput.value.trim();
    return {
      specialty: specialtySel.value || null,
      species: speciesIdByName(name),
      speciesName: name,
      level: numToNull(levelInput),
      sp: numToNull(spInput),
      helpIntervalSec,
      carryLimit: numToNull(carryInput),
      mainSkill: mainSel.value || null,
      mainSkillLevel: numToNull(mainLvInput),
      subskills: subSels.map((s) => s.value || null),
      subskillUnlockLevels: unlockInputs.map((u, i) => numToNull(u) ?? DEFAULT_UNLOCK[i]),
      ingredients: ingSels.map((s, i) => {
        const ing = s.value || null;
        const count = numToNull(ingCountInputs[i]);
        return (ing == null && count == null) ? null : { ing, count };
      }),
      nature: natureSel.value || null,
      nickname: nickInput.value.trim(),
      note: noteArea.value.trim(),
    };
  }

  // ── 判定（結果はボタンを押すまで見せない。フォームを直したら伏せ直す）──
  // 判定の条件は今までどおり。足りない欄を赤い枠と説明で示し、そこへ画面とフォーカスを運ぶ
  function showInvalid(first, controls, message) {
    controls.forEach((c, i) => setInvalid(c, i === 0 ? message : null));
    // 説明は最初の欄の下に1つだけ出し、ほかの欄（せいかく）からも同じ説明を指す
    const described = controls[0].getAttribute('aria-describedby');
    if (described) controls.slice(1).forEach((c) => c.setAttribute('aria-describedby', described));
    const section = first.closest('.card') || first;
    section.scrollIntoView({ block: 'center' });
    try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); }
  }
  function validate(m) {
    if (!m.specialty) {
      // 欄のすぐ下に説明を出すので、トーストは重ねない
      showInvalid(specialtySel, [specialtySel], 'とくいタイプを選んでください');
      return false;
    }
    if (!m.subskills.some(Boolean) && !m.nature) {
      // ​ は折り返してよい位置（狭い画面で「入れてく／ださい」と割れないように）
      const msg = 'サブスキルか​せいかくを​1つ以上​入れてください';
      showInvalid(subSels[0], [subSels[0], natureSel], msg);
      return false;
    }
    return true;
  }
  on(specialtySel, 'change', () => clearInvalid(specialtySel));
  for (const node of [...subSels, natureSel]) {
    on(node, 'change', () => { clearInvalid(subSels[0]); clearInvalid(natureSel); });
  }
  function hideResult() {
    if (resultCard.hidden) return;
    root.classList.remove('is-judged');
    resultBar.hidden = true;
    retry.hidden = false;
    resultCard.hidden = true;
    resultCard.textContent = '';
    judgeBtn.hidden = false;
    judgeBtn.textContent = editing ? '保存して判定' : (savedId ? '判定し直す' : '判定する');
  }
  for (const node of [specialtySel, speciesInput, levelInput, spInput, helpHourInput, helpMinInput, helpSecInput,
    carryInput, mainSel, mainLvInput, natureSel, ...subSels, ...unlockInputs,
    ...ingSels, ...ingCountInputs]) {
    on(node, 'input', hideResult);
    on(node, 'change', hideResult);
  }
  on(judgeBtn, 'click', async () => {
    const m = readModel();
    if (!validate(m)) return;
    judgeBtn.disabled = true;
    // 新規登録の最初の判定だけ、前に登録した個体（レベルアップ後の撮り直し等）と同じかを確認する。
    // 蓄積内の順位から自分を除くため、保存済みリストを作るより前に決める
    if (!editing && savedId == null) {
      let cands = [];
      try {
        cands = findDuplicateCandidates(m, await listIndividuals()) || [];
      } catch (_) {
        cands = []; // 見つけられなくても判定は止めない（別の個体として保存）
      }
      if (cands.length) {
        let choice = null;
        try {
          choice = await askDuplicate(cands, m);
        } catch (_) {
          choice = null;
        }
        if (choice == null) {
          judgeBtn.disabled = false;
          return;
        }
        if (choice !== 'new' && choice.ind) {
          const old = choice.ind;
          savedId = old.id;
          savedCreatedAt = old.createdAt || null;
          updatedExisting = true;
          // 呼び名・メモが空なら前の記録のものを引き継ぐ（判定し直しで消えないようフォームにも戻す）
          if (!m.nickname && old.nickname) {
            m.nickname = old.nickname;
            nickInput.value = old.nickname;
          }
          if (!m.note && old.note) {
            m.note = old.note;
            noteArea.value = old.note;
          }
        }
      }
    }
    let result;
    try {
      const settings = await getSettings();
      const score = individualScore(m, settings);
      // 食材構成つきの分布（第3引数）に対応していない版でも動くようにする
      let dist;
      try {
        dist = await getDistribution(m.specialty, settings, m.species);
      } catch (_) {
        dist = await getDistribution(m.specialty, settings);
      }
      const topPct = dist.topPct(score);
      const saved = (await listIndividuals()).filter((x) => x.id !== savedId);
      const sameType = saved.filter((x) => x.specialty === m.specialty);
      const sameSpecies = m.species ? sameType.filter((x) => x.species === m.species) : [];
      result = {
        grade: grade(topPct, settings),
        topPct,
        rank: dist.rank(score),
        total: dist.total,
        typeRank: await rankByTopPct([...sameType, m], m, settings),
        speciesRank: sameSpecies.length ? await rankByTopPct([...sameSpecies, m], m, settings) : null,
        typeName: (SPECIALTIES.find((t) => t.id === m.specialty) || {}).name || '',
        speciesName: m.speciesName,
        notes: scoreNotes(m, settings),
      };
    } catch (_) {
      judgeBtn.disabled = false;
      toast('評価を計算できませんでした', 'error');
      return;
    }
    // 結果を見せる前に保存しておく（戻ってしまっても残る）
    let obj;
    let settingsForCard;
    try {
      obj = buildIndividual(m);
      await putIndividual(obj);
      settingsForCard = await getSettings();
    } catch (_) {
      judgeBtn.disabled = false;
      toast('保存に失敗しました', 'error');
      return;
    }
    judgeBtn.hidden = true;
    judgeBtn.disabled = false;
    // フォームを畳んで、結果のパネルを画面の上端から見せる
    root.classList.add('is-judged');
    resultBar.hidden = false;
    retry.hidden = true;
    // だれの結果かをパネルの頭に出す（呼び名があれば呼び名）。保存の知らせもパネルの中に小さく出す
    // 呼び名があるときは種族名も添える「呼び名（種族名）・Lv.N」。種族名のかっこ書きは小さい2行目へ
    const who = nameParts(m.speciesName || (m.nickname ? '' : (result.typeName ? result.typeName + 'タイプ' : '')));
    const whoMain = m.nickname ? m.nickname + (who.main ? '（' + who.main + '）' : '') : who.main;
    await revealResult(resultCard, result, {
      title: whoMain + (m.level != null ? '・Lv.' + m.level : ''),
      titleSub: who.sub,
      savedText: updatedExisting ? '前の記録を更新しました' : '保存しました',
      actions: resultActions(obj, settingsForCard),
    });
  });

  /** 結果カードの下に並べる操作: 画像で共有／画像を保存／詳細を見る */
  function resultActions(obj, settings) {
    const busyWrap = (btn, fn) => async () => {
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = '画像を作成中…';
      try { await fn(); } finally { btn.textContent = label; btn.disabled = false; }
    };
    const shareBtn = el('button', { class: 'btn btn-primary', type: 'button' }, '画像で共有');
    on(shareBtn, 'click', busyWrap(shareBtn, () => shareResultCard(obj, settings)));
    // 「画像を保存」は脇役。共有と詳細の下に小さい文字ボタンで置く
    const saveImgBtn = el('button', { class: 'btn-text', type: 'button' }, '画像を保存');
    on(saveImgBtn, 'click', busyWrap(saveImgBtn, () => saveResultCard(obj, settings)));
    const detailBtn = on(el('button', { class: 'btn', type: 'button' }, '詳細を見る'), 'click', () => {
      releaseImage(ctx);
      navigate('#/mon/' + obj.id);
    });
    // 編集のあとは下のバーに「詳細へ戻る」があるので、同じ行き先のボタンを重ねない
    return el('div', { class: 'result-actions' }, shareBtn, editing ? null : detailBtn, saveImgBtn);
  }

}

/**
 * 判定結果をルーレット風に見せる。reduced-motion のときは即表示。
 * あとから出る行も最初から場所を取っておく（.late）ので、月と数字は動かない
 */
async function revealResult(card, r, opts = {}) {
  const quick = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 月（ランク）は舞台の上で回し、決まった瞬間に舞台ごと色と満ち欠けを切り替える
  const letter = el('b', {}, '?');
  const badge = el('span', { class: 'moon moon-xl', role: 'img' }, letter);
  const stage = el('div', { class: 'moon-stage' + (quick ? '' : ' is-rolling') }, badge);
  const pctEl = topPctEl(null, 'hero');
  // 狭い画面で折れるときは「/」の所で折れるよう、前後を塊にする
  const rankEl = el('div', { class: 'hero-rank result-rank late' },
    el('span', { class: 'nw' }, r.rank.toLocaleString('ja-JP') + '位 /'),
    ' ',
    el('span', { class: 'nw' }, '全 ' + r.total.toLocaleString('ja-JP') + ' パターン'));
  const oneIn = oneInText(r.topPct);
  const oneInEl = oneIn ? el('div', { class: 'hero-onein late' }, oneIn) : null;
  const adjEl = r.notes && r.notes.length ? el('div', { class: 'adj-notes late' }, ...r.notes) : null;
  const savedEl = el('div', { class: 'result-saved late', role: 'status' }, opts.savedText || '');
  const noteEl = el('div', { class: 'hero-note late' }, '全組み合わせを均等とみなした順位');
  const localEl = el('div', { class: 'result-local late' });
  // 幅359px以下では短い言い方（「スキルタイプ内」）に切り替える（CSS）。数字が次の行へ落ちないように
  const localLabel = (long, short) => el('span', {},
    el('span', { class: 'lbl-long' }, long), el('span', { class: 'lbl-short' }, short));
  const lines = [];
  if (r.typeRank && r.typeRank.total > 1) {
    lines.push([localLabel('手持ちの​' + r.typeName + 'タイプの​中で', r.typeName + 'タイプ内'), el('span', { class: 'nw local-val' }, r.typeRank.rank + ' / ' + r.typeRank.total + ' 位')]);
  }
  if (r.speciesRank && r.speciesRank.total > 1) {
    lines.push([localLabel('手持ちの​' + (r.speciesName || '同じ種族') + 'の​中で', (r.speciesName || '同じ種族') + '内'), el('span', { class: 'nw local-val' }, r.speciesRank.rank + ' / ' + r.speciesRank.total + ' 位')]);
  }
  if (lines.length) {
    localEl.append(el('h4', {}, '手持ちの中の順位'), ...lines.map((t) => el('div', { class: 'local-row' }, t)));
  } else {
    localEl.append(el('div', { class: 'small muted' }, '手持ちが増えると、手持ちの中での順位も出ます'));
  }
  const actionsEl = opts.actions || null;
  if (actionsEl) actionsEl.classList.add('late');
  const titleEl = el('h3', { class: 'mt-0 hero-title result-who' },
    opts.title || '判定結果',
    opts.titleSub ? el('small', { class: 'name-sub' }, opts.titleSub) : null);
  card.textContent = '';
  card.append(...[titleEl, stage, pctEl, oneInEl, rankEl, savedEl, noteEl, actionsEl, localEl, adjEl].filter(Boolean));
  card.hidden = false;
  // パネルの上端を画面の上（余白16px。CSS の scroll-margin-top）に合わせる。月と数字がドックに隠れないように
  card.scrollIntoView({ behavior: 'auto', block: 'start' });
  // 「判定する」は畳まれて消えるので、フォーカスを結果のパネルへ移す（キーボード・読み上げが迷子にならないように）
  card.tabIndex = -1;
  try { card.focus({ preventScroll: true }); } catch (_) { /* 古いブラウザは無視 */ }

  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  if (!quick) {
    // 数えている間、月は「?」のまま（途中の数字と合わないランクの字を見せない）。決まった瞬間に字と満ち欠けを出す
    // 上位%は 100 から本当の値へ数える
    const t0 = performance.now();
    const dur = 1300;
    // requestAnimationFrame は非表示タブで止まるので、時間ベースの setInterval で回す
    await new Promise((done) => {
      const timer = setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        const v = 100 - (100 - r.topPct) * eased;
        setTopPct(pctEl, k < 1 ? v.toFixed(1) + '%' : formatTopPct(r.topPct));
        if (k >= 1) { clearInterval(timer); done(); }
      }, 40);
    });
  }
  stage.className = 'moon-stage grade-' + r.grade + (quick ? '' : ' is-revealed');
  badge.setAttribute('aria-label', 'ランク' + r.grade);
  letter.textContent = r.grade;
  setTopPct(pctEl, formatTopPct(r.topPct));
  // 場所は取ってあるので、順に浮かび上がらせるだけ（位置は動かない）
  if (oneInEl) oneInEl.classList.add('is-in');
  rankEl.classList.add('is-in');
  savedEl.classList.add('is-in');
  noteEl.classList.add('is-in');
  if (!quick) await sleep(250);
  if (actionsEl) actionsEl.classList.add('is-in');
  localEl.classList.add('is-in');
  if (adjEl) adjEl.classList.add('is-in');
}

/** ocr: { rawText, fieldConf } を作る。手入力・編集のみなら null のまま */
function buildOcrRecord(ctx, editing) {
  if (ctx.fields) {
    const f = ctx.fields;
    const fieldConf = {
      specialty: f.specialty.conf,
      species: f.species.conf,
      level: f.level.conf,
      sp: f.sp.conf,
      helpIntervalSec: f.helpIntervalSec.conf,
      carryLimit: f.carryLimit.conf,
      mainSkill: f.mainSkill.conf,
      mainSkillLevel: f.mainSkillLevel.conf,
      nature: f.nature.conf,
    };
    for (let i = 0; i < 5; i++) fieldConf['subskill' + (i + 1)] = (f.subskills.conf || [])[i] || 0;
    for (let i = 0; i < 3; i++) {
      fieldConf['ingredient' + (i + 1)] = (f.ingredients ? (f.ingredients.conf || []) : [])[i] || 0;
    }
    return { rawText: ctx.rawText || f.rawText || '', fieldConf };
  }
  return editing && editing.ocr ? editing.ocr : null;
}

export default render;
