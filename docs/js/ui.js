/**
 * DOM まわりの小道具（$, el, toast, busy, modal）。
 * SPEC.md の ui.js API に厳密に従う。依存ゼロ。
 */

export function $(sel, root = document) {
  return root.querySelector(sel);
}

/**
 * 要素を作る。attrs.class / dataset / on* ハンドラ / その他属性に対応。
 * 子要素は可変引数（配列を渡した場合は展開する）。
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  attrs = attrs || {};
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  const flat = children.flat(Infinity);
  for (const c of flat) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

/* ── トースト ───────────────────────────────────────── */

export function toast(message, kind = 'info') {
  const root = $('#toast');
  if (!root) return;
  const node = el('div', { class: 'toast-item' + (kind === 'error' ? ' error' : ''), role: 'status' }, message);
  root.hidden = false;
  // 上の帯（アプリ名の行）に1件だけ出す。重ねて積むと下の見出しや入力欄にかぶるので、前の知らせは入れ替える
  root.replaceChildren(node);
  const life = 2500;
  setTimeout(() => {
    node.style.transition = 'opacity .25s';
    node.style.opacity = '0';
    setTimeout(() => {
      node.remove();
      if (!root.children.length) root.hidden = true;
    }, 250);
  }, life);
}

/* ── busy オーバーレイ（閉じられない処理中表示） ───────────── */

export function openBusy(title, message) {
  const msg = el('p', { text: message || '' });
  const bar = el('i', {});
  const bg = el(
    'div',
    { class: 'busy-overlay' },
    el(
      'div',
      { class: 'busy-box' },
      el('div', { class: 'spinner' }),
      el('h3', { text: title || '' }),
      msg,
      el('div', { class: 'busy-bar' }, bar)
    )
  );
  document.body.append(bg);
  return {
    update(text, pct) {
      if (text !== undefined && text !== null) msg.textContent = text;
      if (typeof pct === 'number') bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    },
    close() {
      bg.remove();
    },
  };
}

/* ── モーダル ───────────────────────────────────────── */

let sheetSeq = 0;

export function openModal(contentEl) {
  const box = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' }, contentEl);
  const bg = el('div', { class: 'modal-bg' }, box);
  // シートの題（最初の見出しか確認文）を、読み上げ用の名前にする
  const titleEl = box.querySelector('h2, h3, .confirm-message, .sheet-title');
  if (titleEl) {
    if (!titleEl.id) titleEl.id = 'sheet-title-' + (++sheetSeq);
    box.setAttribute('aria-labelledby', titleEl.id);
  }
  // 開く前にフォーカスがあった所。閉じたらそこへ戻す
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  // シートが開いている間、後ろのページは操作も読み上げもできないようにする（閉じたら戻す）
  const host = $('#modal-root') || document.body;
  // シートの置き場から body までさかのぼり、途中の兄弟（ヘッダー・本文・ドックなど）を止める
  const behind = [];
  for (let node = host; node && node !== document.body && node.parentElement; node = node.parentElement) {
    for (const sib of node.parentElement.children) {
      if (sib !== node && sib.id !== 'toast' && sib.tagName !== 'SCRIPT' && !sib.inert) behind.push(sib);
    }
  }
  behind.forEach((n) => { n.inert = true; });

  const close = () => {
    if (!bg.isConnected) return;
    bg.remove();
    behind.forEach((n) => { n.inert = false; });
    document.removeEventListener('keydown', onKey);
    if (opener && opener.isConnected && typeof opener.focus === 'function') {
      try { opener.focus({ preventScroll: true }); } catch (_) { /* 戻せなくても困らない */ }
    }
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  bg.addEventListener('mousedown', (e) => {
    if (e.target === bg) close();
  });
  document.addEventListener('keydown', onKey);

  const root = $('#modal-root') || document.body;
  root.append(bg);
  // 最初のボタン（無ければシート自体）へフォーカスを移す。キーボードと読み上げがシートの中から始まる
  const first = box.querySelector('button:not([disabled]), [href], input:not([type="hidden"]), select, textarea');
  try { (first || box).focus({ preventScroll: true }); } catch (_) { /* 古いブラウザは無視 */ }
  return { close };
}

export function confirmModal(message, { okLabel = 'OK', danger = false, detail = null } = {}) {
  // okLabel / danger / detail は任意。渡さなければ従来どおり「OK／キャンセル」だけの確認になる
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const okBtn = el('button', { class: 'btn ' + (danger ? 'btn-danger-solid' : 'btn-primary') }, okLabel);
    const cancelBtn = el('button', { class: 'btn' }, 'キャンセル');
    const content = el(
      'div',
      {},
      el('p', { class: 'confirm-message', text: message }),
      detail == null ? null : el('div', { class: 'confirm-detail' }, detail),
      el('div', { class: 'actions' }, cancelBtn, okBtn)
    );
    const modal = openModal(content);
    okBtn.addEventListener('click', () => {
      finish(true);
      modal.close();
    });
    cancelBtn.addEventListener('click', () => {
      finish(false);
      modal.close();
    });
    // Escキー・背景クリックで閉じた場合は「キャンセル」扱い。
    const box = content.closest ? content.closest('.modal') : null;
    const bg = box ? box.parentElement : null;
    if (bg) {
      const observer = new MutationObserver(() => {
        if (!document.body.contains(bg)) {
          finish(false);
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true });
    }
  });
}

/**
 * 選択肢モーダル。choices: [{ label, value, primary?, detail? }] を縦に全幅で並べる。
 * detail（文字列・要素・その配列）はボタン内のラベルの上に出す補足。
 * 選んだ value で resolve。Esc・背景タップ・cancelLabel のボタンは null。
 */
export function choiceModal({ title = '', body = null, choices = [], cancelLabel = null } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let modal = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      if (modal) modal.close();
    };
    const buttons = choices.map((c) => {
      const detail = c.detail == null ? null : el('span', { class: 'choice-detail' }, c.detail);
      const btn = el('button', { class: 'btn choice-btn' + (c.primary ? ' btn-primary' : ''), type: 'button' },
        detail, el('span', { class: 'choice-label' }, c.label));
      btn.addEventListener('click', () => finish(c.value));
      return btn;
    });
    let cancelBtn = null;
    if (cancelLabel) {
      cancelBtn = el('button', { class: 'btn choice-btn', type: 'button' }, cancelLabel);
      cancelBtn.addEventListener('click', () => finish(null));
    }
    let bodyEl = null;
    if (body != null) bodyEl = body instanceof Node ? body : el('p', { class: 'small muted', text: String(body) });
    const content = el(
      'div',
      {},
      title ? el('h3', { text: title }) : null,
      bodyEl,
      el('div', { class: 'choice-list' }, buttons, cancelBtn)
    );
    modal = openModal(content);
    // Escキー・背景タップで閉じた場合は null。背景は #modal-root の子なので、実際の親を見張る
    const box = content.parentElement;
    const bg = box ? box.parentElement : null;
    const host = bg ? bg.parentNode : null;
    if (host) {
      const observer = new MutationObserver(() => {
        if (!bg.isConnected) {
          observer.disconnect();
          finish(null);
        }
      });
      observer.observe(host, { childList: true });
    }
  });
}

/* ── 表示の部品（ランクの月・「上位 X%」） ─────────────── */

/**
 * ランクを月の満ち欠けで見せるバッジ。size は 'sm' | 'md' | 'xl'。
 * ランクが無いとき（分布が出せない個体）は「—」の月にする。
 */
export function gradeMoon(g, size = 'md') {
  // 文字は影の上にも乗るので、月の絵（疑似要素）より前に出すために <b> で包む
  return el(
    'span',
    { class: `moon moon-${size} ` + (g ? `grade-${g}` : 'moon-none'), role: 'img', 'aria-label': g ? `ランク${g}` : 'ランクなし' },
    el('b', {}, g || '—')
  );
}

/**
 * 「ガーディ（ヒスイのすがた）」のような長い名前を、本体と末尾のかっこ書きに分ける。
 * 戻り値 { main, sub }。かっこ書きが無ければ sub は ''。
 */
export function nameParts(name) {
  const text = String(name == null ? '' : name);
  const m = /^(.+?)([（(][^（()）]+[）)])$/.exec(text);
  return m ? { main: m[1], sub: m[2] } : { main: text, sub: '' };
}

/** 名前を「本体＋小さな副題（かっこ書き）」の要素にする。cls は本体側のクラス。 */
export function nameEl(name, cls) {
  const { main, sub } = nameParts(name);
  return el('div', { class: cls }, main, sub ? el('small', { class: 'name-sub' }, sub) : null);
}

/**
 * 「上位 X%」を、ラベル・数字・単位に分けた要素で返す（数字だけ大きく見せるため）。
 * variant は 'hero'（結果・詳細の主役）か 'side'（一覧のカード）。
 */
export function topPctEl(pct, variant = 'hero') {
  const node = el(
    'div',
    { class: `pct pct-${variant}` },
    el('span', { class: 'pct-label' }, '上位'),
    el('span', { class: 'pct-value' }, el('span', { class: 'pct-num' }), el('span', { class: 'pct-unit' }, '%'))
  );
  setTopPct(node, formatTopPct(pct));
  return node;
}

/** topPctEl の数字を差し替える。text は '12.3%' か '—'。 */
export function setTopPct(node, text) {
  const t = String(text == null ? '—' : text);
  const has = t.endsWith('%');
  node.querySelector('.pct-num').textContent = has ? t.slice(0, -1) : t;
  node.classList.toggle('pct-empty', !has);
  node.classList.toggle('pct-long', t.length > 6);
}

// 上位%の表示: 1%未満は小数を増やして 0.0% に潰れないようにする
export function formatTopPct(pct) {
  if (pct == null || !Number.isFinite(pct)) return '—';
  if (pct >= 1) return pct.toFixed(1) + '%';
  if (pct >= 0.01) return pct.toFixed(2) + '%';
  return pct.toPrecision(2) + '%';
}
