// 個体の判定結果を1枚のPNGカード（1080×1350）に描き、共有／保存する。
// 絵柄は結果のパネルと同じ「夜空に月」。全面を夜のグラデーションにして、月・上位%・内訳を載せる。
// Canvas 2D だけで描画する（依存ゼロ・Webフォントなし）。何も保存しない ―― 表示中の設定でその場で計算する。
// iOS Safari では <a download> が信頼できないため io.js と同じく navigator.share を優先する。

import { toast, formatTopPct, nameParts } from './ui.js';
import { individualScore, grade, hasFixedNature } from './score/score.js';
import { getDistribution } from './score/dist.js';
import { SPECIALTIES, SUBSKILLS, NATURES, STATS, SUBSKILL_UNLOCK_LEVELS, byId } from './data/gamedata.js';
import { INGREDIENTS } from './data/ingredients.js';
import { DEFAULT_SETTINGS } from './data/defaults.js';

const SUBSKILL_BY_ID = byId(SUBSKILLS);
const NATURE_BY_ID = byId(NATURES);
const STAT_BY_ID = byId(STATS);
const SPECIALTY_BY_ID = byId(SPECIALTIES);
const INGREDIENT_BY_ID = byId(INGREDIENTS);

/* ── 寸法 ─────────────────────────────────────────── */

const W = 1080;
const H = 1350;
/** 本文の左右 */
const CX = 78;
const CR = W - 78;
const CW = CR - CX;
const MID = W / 2;

const SITE_URL = 'hollowmark-dev.github.io/pokesleep-ranker';
const APP_NAME = 'ポケスリ個体評価';

/* ── 色 ───────────────────────────────────────────── */

// style.css の夜のパネル（.night）と同じ色。docs/DESIGN.md 参照
const CREAM = '#f5f1e3';
const SOFT = '#c3c7e3';
const GOLD = '#f6c644';
const INK = '#1b1f3b';
const UP = '#7fd9a4';
const DOWN = '#ff9f9f';

// ランクは月の満ち欠けで見せる（style.css の .grade-X と同じ色。lit は光っている割合、halo は後ろのにじみの濃さ）
const MOON_SHADE = '#151a42';
const GRADE_STYLE = {
  S: { hi: '#fff3bd', mid: '#f6c644', lo: '#dfa52c', lit: 1, glow: '246,198,68', halo: 0.5 },
  A: { hi: '#ffe3d0', mid: '#f7a678', lo: '#e38a58', lit: 0.7, glow: '247,166,120', halo: 0.34 },
  B: { hi: '#e6e3ff', mid: '#b3adf5', lo: '#968fe4', lit: 0.5, glow: '179,173,245', halo: 0.3 },
  C: { hi: '#e2edf8', mid: '#a9c0d8', lo: '#8da7c3', lit: 0.3, glow: '169,192,216', halo: 0.2 },
  D: { hi: '#e8e8ee', mid: '#c2c4d0', lo: '#a8aaba', lit: 0.08, glow: '194,196,208', halo: 0.14 },
};

// サブスキルの色（金・青・白）。夜の地の上で読める明るさにしてある
const RARITY_INK = {
  gold: { dot: '#f6c644', text: '#fbe29a', ring: false },
  silver: { dot: '#8fb7f0', text: '#bcd6fb', ring: false },
  white: { dot: '#d9dbea', text: '#eceaf4', ring: true },
};

/* ── フォント ─────────────────────────────────────── */

// style.css の --font / --font-num と同じ並び（端末に入っている書体だけを使う）
const FAMILY = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", "Meiryo", system-ui, sans-serif';
const NUM_FAMILY = 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Segoe UI", "Noto Sans JP", system-ui, sans-serif';
const font = (size, weight = '400') => `${weight} ${size}px ${FAMILY}`;
/** 数字が主役の所（上位%・ランクの字）に使う */
const numFont = (size, weight = '900') => `${weight} ${size}px ${NUM_FAMILY}`;

/** サブスキル×せいかくだけの母集団の大きさ（食材構成を含むとこれより大きくなる）。 */
const BASE_TOTAL = (() => {
  let perm = 1;
  for (let i = 0; i < 5; i++) perm *= SUBSKILLS.length - i;
  return perm * NATURES.length;
})();

/* ── 小道具 ───────────────────────────────────────── */

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 現在の ctx.font で maxWidth に収まるよう末尾を「…」に置き換える。 */
function ellipsize(ctx, text, maxWidth) {
  const s = String(text);
  if (ctx.measureText(s).width <= maxWidth) return s;
  const chars = Array.from(s);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('') + '…';
}

/** maxWidth に収まるまでフォントサイズを落とす。戻り値は決まったサイズ（ctx.font も設定済み）。 */
function fitFont(ctx, text, maxWidth, size, weight, min = 16) {
  let s = size;
  ctx.font = font(s, weight);
  while (s > min && ctx.measureText(text).width > maxWidth) {
    s -= 2;
    ctx.font = font(s, weight);
  }
  return s;
}

function formatInt(n) {
  return n != null && Number.isFinite(Number(n)) ? Number(n).toLocaleString('ja-JP') : '—';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDate(d) {
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
}

/** せいかくの上がる・下がるステータスを、色を分けて描けるよう部品にして返す。 */
function natureParts(nature) {
  if (!nature) return [];
  const name = (id) => (STAT_BY_ID[id] && STAT_BY_ID[id].name) || id;
  const parts = [];
  if (nature.up) parts.push({ text: `▲${name(nature.up)}`, color: UP });
  if (nature.down) parts.push({ text: `▼${name(nature.down)}`, color: DOWN });
  if (!parts.length) parts.push({ text: '変化なし', color: SOFT });
  return parts;
}

/** アプリアイコン。読めなければ null（アイコン無しで描く）。 */
function loadIcon() {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = new URL('../icons/icon-192.png', import.meta.url).href;
    } catch (e) {
      resolve(null);
    }
  });
}

/* ── 背景 ─────────────────────────────────────────── */

/** 星を置かない場所（文字と月のまわり）。ここに掛かる星は捨てる */
function starAllowed(x, y, moonY, moonR) {
  if (y > 900) return false; // 内訳の箱とフッターの上には置かない
  if (y < 250 && x > 150 && x < W - 150) return false; // 名前・とくいタイプの帯
  if (Math.hypot(x - MID, y - moonY) < moonR + 70) return false; // 月
  if (y > 540 && x > 110 && x < W - 110) return false; // 上位%・順位の帯
  return true;
}

function drawBackground(ctx, moonY, moonR, st) {
  // 夜のパネルと同じ空（左上が少し明るい藍、右下へ向かって深くなる）
  const g = ctx.createLinearGradient(0, 0, W * 0.45, H);
  g.addColorStop(0, '#363c90');
  g.addColorStop(0.42, '#1f2460');
  g.addColorStop(1, '#11153a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 右上からの淡い光
  const haze = ctx.createRadialGradient(W * 0.9, -80, 0, W * 0.9, -80, 900);
  haze.addColorStop(0, 'rgba(92,98,190,.5)');
  haze.addColorStop(1, 'rgba(92,98,190,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, W, H);

  // 月のうしろのにじみ（ランクの色）
  const glow = ctx.createRadialGradient(MID, moonY, moonR * 0.6, MID, moonY, moonR * 3.1);
  glow.addColorStop(0, `rgba(${st.glow},${st.halo})`);
  glow.addColorStop(0.45, `rgba(${st.glow},${st.halo * 0.28})`);
  glow.addColorStop(1, `rgba(${st.glow},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, moonY + moonR * 3.2);

  // 星。毎回同じ絵になるよう固定シードの線形合同法で散らし、文字と月に掛かるものは捨てる
  let seed = 20261212;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.save();
  ctx.fillStyle = '#ffffff';
  let placed = 0;
  for (let i = 0; i < 600 && placed < 46; i++) {
    const x = 24 + rnd() * (W - 48);
    const y = 24 + rnd() * 880;
    const r = 1.4 + rnd() * 2.6;
    const a = 0.35 + rnd() * 0.55;
    if (!starAllowed(x, y, moonY, moonR)) continue;
    placed++;
    ctx.globalAlpha = a * (1 - (y / 900) * 0.45);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // 大きめの星には十字のきらめきを足す
    if (r > 3.3) {
      ctx.globalAlpha *= 0.55;
      ctx.fillRect(x - r * 3, y - 0.8, r * 6, 1.6);
      ctx.fillRect(x - 0.8, y - r * 3, 1.6, r * 6);
    }
  }
  ctx.restore();
}

/** ランクの月。中心 (mx, my)・半径 r。満ち欠けの形はアプリの月バッジと同じ */
function drawMoon(ctx, mx, my, r, g) {
  const st = GRADE_STYLE[g] || GRADE_STYLE.D;
  const size = r * 2;

  // 月の本体（左上から光が当たる）
  ctx.save();
  ctx.shadowColor = `rgba(${st.glow},${Math.min(0.9, st.halo + 0.3)})`;
  ctx.shadowBlur = st.lit >= 0.5 ? 70 : 36;
  const gr = ctx.createRadialGradient(mx - r * 0.32, my - r * 0.44, 0, mx, my, r * 1.15);
  gr.addColorStop(0, st.hi);
  gr.addColorStop(0.55, st.mid);
  gr.addColorStop(1, st.lo);
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(mx, my, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 欠けている側の影: 右の半円と、明暗の境目（だ円）で囲んだ形
  if (st.lit < 1) {
    const ew = Math.abs(2 * st.lit - 1) * r;
    ctx.fillStyle = MOON_SHADE;
    ctx.beginPath();
    ctx.arc(mx, my, r, -Math.PI / 2, Math.PI / 2);
    // 半月より満ちていれば境目は右へふくらみ、欠けていれば左へふくらむ
    ctx.ellipse(mx, my, Math.max(ew, 0.01), r, 0, Math.PI / 2, -Math.PI / 2, st.lit > 0.5);
    ctx.closePath();
    ctx.fill();
  }

  // 細い輪郭（新月に近い月でも、夜空の上で円が分かるように）
  ctx.strokeStyle = st.lit >= 0.5 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.34)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(mx, my, r - 1.5, 0, Math.PI * 2);
  ctx.stroke();

  // 文字は光と影の両方に掛かるので、反対色のふちを付ける
  const dark = st.lit >= 0.5;
  ctx.font = numFont(Math.round(size * 0.5));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.round(size * 0.05);
  ctx.strokeStyle = dark ? st.hi : MOON_SHADE;
  ctx.strokeText(g || '—', mx, my + size * 0.02);
  ctx.fillStyle = dark ? INK : CREAM;
  ctx.fillText(g || '—', mx, my + size * 0.02);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/* ── データ収集 ───────────────────────────────────── */

async function collect(ind, settings) {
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

  return {
    score,
    topPct,
    rankInAll,
    total,
    grade: topPct != null ? grade(topPct, settings) : null,
    // 母集団に食材構成が畳み込まれていれば、サブスキル×せいかくだけの数より必ず多い
    withIngredients: total != null && total > BASE_TOTAL,
  };
}

/* ── 本体 ─────────────────────────────────────────── */

/** 中央ぞろえで1行描く（幅に入らなければ字を小さくし、それでも入らなければ「…」で畳む） */
function centerText(ctx, text, y, size, weight, color, maxWidth = CW, min = 22) {
  fitFont(ctx, text, maxWidth, size, weight, min);
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(ellipsize(ctx, text, maxWidth), MID, y);
  ctx.textAlign = 'left';
}

/** 色のちがう部品を左から続けて描く。入りきらない部品は「…」で畳む。戻り値は描いた右端 */
function drawRun(ctx, x, y, maxRight, segments) {
  let tx = x;
  for (const s of segments) {
    ctx.font = s.font;
    const room = maxRight - tx;
    if (room <= 20) break;
    const text = ellipsize(ctx, s.text, room);
    ctx.fillStyle = s.color;
    ctx.fillText(text, tx, y);
    tx += ctx.measureText(text).width + (s.gap != null ? s.gap : 0);
  }
  return tx;
}

/**
 * 判定結果カードを描いた canvas を返す（1080×1350）。
 * @param {object} ind 個体
 * @param {object} settings getSettings() の戻り値
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderResultCard(ind, settings) {
  const data = await collect(ind, settings);
  const icon = await loadIcon();

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas を初期化できませんでした');

  const st = GRADE_STYLE[data.grade] || GRADE_STYLE.D;
  const moonY = 404;
  const moonR = 122;
  drawBackground(ctx, moonY, moonR, st);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  /* だれの結果か: 呼び名（あれば）＋種族名。かっこ書きのフォルム名は小さい行へ */
  const species = nameParts(ind.speciesName || ind.species || '');
  const mainName = ind.nickname || species.main || '（種族未設定）';
  const subName = ind.nickname ? (species.main + species.sub) : species.sub;
  centerText(ctx, mainName, 128, 64, '800', CREAM, CW - 40, 36);
  let metaY = 186;
  if (subName) {
    centerText(ctx, subName, 180, 32, '600', SOFT, CW - 40, 22);
    metaY = 230;
  }
  const specMeta = SPECIALTY_BY_ID[ind.specialty];
  const metaParts = [];
  if (specMeta) metaParts.push(specMeta.name + 'タイプ');
  if (ind.level != null) metaParts.push(`Lv.${ind.level}`);
  if (metaParts.length) centerText(ctx, metaParts.join(' ・ '), metaY, 30, '700', GOLD, CW - 40, 22);

  /* 主役: ランクの月 */
  drawMoon(ctx, MID, moonY, moonR, data.grade);

  /* 上位 X% */
  centerText(ctx, '上位', 612, 40, '700', SOFT);
  const pctText = data.topPct != null ? formatTopPct(data.topPct) : '—';
  const hasUnit = /%$/.test(pctText);
  const numText = hasUnit ? pctText.slice(0, -1) : pctText;
  let numSize = 212;
  let numW = 0;
  let unitW = 0;
  for (;;) {
    ctx.font = numFont(numSize);
    numW = ctx.measureText(numText).width;
    ctx.font = numFont(Math.round(numSize * 0.42));
    unitW = hasUnit ? ctx.measureText('%').width + numSize * 0.04 : 0;
    if (numW + unitW <= CW - 20 || numSize <= 90) break;
    numSize -= 4;
  }
  const numBase = 612 + 36 + Math.round(numSize * 0.76);
  const numX = MID - (numW + unitW) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(8,10,40,.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = CREAM;
  ctx.font = numFont(numSize);
  ctx.fillText(numText, numX, numBase);
  if (hasUnit) {
    ctx.font = numFont(Math.round(numSize * 0.42));
    ctx.fillText('%', numX + numW + numSize * 0.04, numBase);
  }
  ctx.restore();

  /* N位 / 全 M パターン */
  const rankText =
    data.rankInAll != null && data.total != null
      ? `${formatInt(data.rankInAll)}位 / 全 ${formatInt(data.total)} パターン`
      : '—';
  centerText(ctx, rankText, 858, 38, '700', CREAM, CW - 40, 26);
  // せいかくが固定の種族（ミュウ・ダークライ）は、せいかくを数えていない
  const note = ['サブスキル', hasFixedNature(ind.species) ? null : 'せいかく', data.withIngredients ? '食材構成' : null]
    .filter(Boolean).join('×') + 'の全パターン中';
  centerText(ctx, note, 900, 24, '500', SOFT, CW - 40, 18);

  /* 内訳の箱: サブスキル5つ（2列）・せいかく・食材（分かっている枠だけ） */
  const subs = Array.isArray(ind.subskills) ? ind.subskills : [];
  const unlocks =
    Array.isArray(ind.subskillUnlockLevels) && ind.subskillUnlockLevels.length === 5
      ? ind.subskillUnlockLevels
      : SUBSKILL_UNLOCK_LEVELS;
  const natureMeta = ind.nature ? NATURE_BY_ID[ind.nature] : null;
  const ingText = (Array.isArray(ind.ingredients) ? ind.ingredients : [])
    .filter((e) => e && e.ing)
    .map((e) => `${(INGREDIENT_BY_ID[e.ing] && INGREDIENT_BY_ID[e.ing].name) || e.ing}${e.count != null ? '×' + e.count : ''}`)
    .join('  ');
  const extraLines = (natureMeta ? 1 : 0) + (ingText ? 1 : 0);

  const boxX = 60;
  const boxW = W - boxX * 2;
  const rowH = 46;
  const boxH = 30 + rowH * 3 + (extraLines ? 22 + extraLines * 44 : 0) + 18;
  const boxTop = 920;
  // 箱は順位の行とフッターの間の中央に置く（行が少ないときに下が空きすぎないように）
  const boxY = Math.round(boxTop + Math.max(0, (1232 - 24 - boxTop - boxH) / 2));
  // せいかく・食材の行まであると箱が下に伸びるので、フッターは箱の下に必ず22px空けて置く（下端は1350に収まる）
  const footerTop = Math.min(1262, Math.max(1232, boxY + boxH + 22));
  ctx.fillStyle = 'rgba(255,255,255,.07)';
  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = 2;
  roundRect(ctx, boxX, boxY, boxW, boxH, 34);
  ctx.fill();
  ctx.stroke();

  const padX = 38;
  const colGap = 30;
  const colW = (boxW - padX * 2 - colGap) / 2;
  for (let i = 0; i < 5; i++) {
    const meta = subs[i] ? SUBSKILL_BY_ID[subs[i]] : null;
    const ink = meta && RARITY_INK[meta.rarity] ? RARITY_INK[meta.rarity] : RARITY_INK.white;
    const x = boxX + padX + (i % 2) * (colW + colGap);
    const y = boxY + 30 + Math.floor(i / 2) * rowH + 34;
    // 色の点（白は中空の輪）
    ctx.beginPath();
    ctx.arc(x + 9, y - 10, 8, 0, Math.PI * 2);
    if (ink.ring) {
      ctx.strokeStyle = ink.dot;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.fillStyle = ink.dot;
      ctx.fill();
    }
    // 開放レベルは小さく右端へ。名前は残りの幅に収める
    const lv = unlocks[i] != null ? `Lv.${unlocks[i]}` : '';
    ctx.font = font(20, '600');
    const lvW = lv ? ctx.measureText(lv).width : 0;
    ctx.fillStyle = SOFT;
    ctx.textAlign = 'right';
    if (lv) ctx.fillText(lv, x + colW, y);
    ctx.textAlign = 'left';
    const nameMax = colW - 30 - lvW - 12;
    const label = meta ? meta.name : '—';
    fitFont(ctx, label, nameMax, 28, '700', 22);
    ctx.fillStyle = meta ? ink.text : SOFT;
    ctx.fillText(ellipsize(ctx, label, nameMax), x + 30, y);
  }

  if (extraLines) {
    let ly = boxY + 30 + rowH * 3 + 8;
    ctx.strokeStyle = 'rgba(255,255,255,.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(boxX + padX, ly);
    ctx.lineTo(boxX + boxW - padX, ly);
    ctx.stroke();
    ly += 44;
    const left = boxX + padX;
    const right = boxX + boxW - padX;
    const labelFont = font(22, '700');
    const labelW = 112;
    if (natureMeta) {
      ctx.font = labelFont;
      ctx.fillStyle = SOFT;
      ctx.fillText('せいかく', left, ly);
      drawRun(ctx, left + labelW, ly, right, [
        { text: natureMeta.name, font: font(28, '800'), color: CREAM, gap: 22 },
        ...natureParts(natureMeta).map((p) => ({ text: p.text, font: font(24, '700'), color: p.color, gap: 16 })),
      ]);
      ly += 42;
    }
    if (ingText) {
      ctx.font = labelFont;
      ctx.fillStyle = SOFT;
      ctx.fillText('食材', left, ly);
      fitFont(ctx, ingText, right - left - labelW, 26, '700', 20);
      ctx.fillStyle = CREAM;
      ctx.fillText(ellipsize(ctx, ingText, right - left - labelW), left + labelW, ly);
    }
  }

  /* フッター: アイコン・アプリ名・評価ルールの版と日付・URL */
  const iy = footerTop + 6;
  const iconSize = 72;
  if (icon) {
    ctx.save();
    roundRect(ctx, CX, iy, iconSize, iconSize, 17);
    ctx.clip();
    ctx.drawImage(icon, CX, iy, iconSize, iconSize);
    ctx.restore();
  }
  const tx = CX + (icon ? iconSize + 20 : 0);
  ctx.font = font(31, '800');
  ctx.fillStyle = CREAM;
  ctx.fillText(APP_NAME, tx, iy + 32);
  const appNameRight = tx + ctx.measureText(APP_NAME).width;

  const version = (settings && settings.weightsVersion) || DEFAULT_SETTINGS.weightsVersion || '—';
  ctx.font = font(21, '500');
  ctx.fillStyle = SOFT;
  ctx.fillText(`評価ルール v${version} ・ ${formatDate(new Date())}`, tx, iy + 64);

  // URLは右下に小さく
  ctx.textAlign = 'right';
  ctx.font = font(19, '500');
  ctx.globalAlpha = 0.8;
  ctx.fillText(ellipsize(ctx, SITE_URL, CR - appNameRight - 24), CR, iy + 30);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';

  return canvas;
}

/* ── 保存・共有 ───────────────────────────────────── */

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((b) => resolve(b || null), 'image/png');
        return;
      }
      const url = canvas.toDataURL('image/png');
      const bin = atob(url.slice(url.indexOf(',') + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve(new Blob([bytes], { type: 'image/png' }));
    } catch (e) {
      resolve(null);
    }
  });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function canShareFile(file) {
  if (!navigator.canShare || !navigator.share) return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch (e) {
    return false;
  }
}

/** ファイル名に使えない文字を落とす。 */
function cardFilename(ind) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  const raw = ind.nickname || ind.speciesName || ind.species || 'pokemon';
  const safe = String(raw).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24) || 'pokemon';
  return `pokesleep-${safe}-${stamp}.png`;
}

/**
 * 判定結果カードを共有（無理ならダウンロード）する。
 * 共有のキャンセル（AbortError）はエラー扱いしない。
 * 戻り値: { method: 'share'|'cancelled'|'download'|'error' }
 */
export async function shareResultCard(ind, settings) {
  let canvas;
  try {
    canvas = await renderResultCard(ind, settings);
  } catch (e) {
    toast('画像の作成に失敗しました', 'error');
    return { method: 'error' };
  }

  const blob = await canvasToBlob(canvas);
  if (!blob) {
    toast('画像の作成に失敗しました', 'error');
    return { method: 'error' };
  }

  const filename = cardFilename(ind);
  const title = `${ind.nickname || ind.speciesName || ind.species || ''} の判定結果`.trim();

  let file = null;
  try {
    file = new File([blob], filename, { type: 'image/png' });
  } catch (e) {
    file = null; // File コンストラクタ非対応環境向けフォールバック
  }

  if (file && canShareFile(file)) {
    try {
      await navigator.share({ files: [file], title: title || APP_NAME });
      toast('共有しました');
      return { method: 'share' };
    } catch (e) {
      if (e && e.name === 'AbortError') {
        // ユーザーが共有をやめただけ。何も言わない
        return { method: 'cancelled' };
      }
      downloadBlob(blob, filename);
      toast('画像を保存しました');
      return { method: 'download' };
    }
  }

  try {
    downloadBlob(blob, filename);
  } catch (e) {
    toast('画像の保存に失敗しました', 'error');
    return { method: 'error' };
  }
  toast('画像を保存しました');
  return { method: 'download' };
}

/**
 * 判定結果カードを端末に保存する（常にダウンロード。共有シートは出さない）。
 * 戻り値: { method: 'download'|'error' }
 */
export async function saveResultCard(ind, settings) {
  let canvas;
  try {
    canvas = await renderResultCard(ind, settings);
  } catch (e) {
    toast('画像の作成に失敗しました', 'error');
    return { method: 'error' };
  }
  const blob = await canvasToBlob(canvas);
  if (!blob) {
    toast('画像の作成に失敗しました', 'error');
    return { method: 'error' };
  }
  try {
    downloadBlob(blob, cardFilename(ind));
  } catch (e) {
    toast('画像の保存に失敗しました', 'error');
    return { method: 'error' };
  }
  toast('画像を保存しました');
  return { method: 'download' };
}
