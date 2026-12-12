/**
 * ハッシュルータ・Service Worker登録・管理者バナー表示。
 * SPEC.md のルート定義に従う: #/ 一覧, #/new 判定, #/mon/:id 詳細, #/settings 設定。
 */

import { $, el, toast } from './ui.js';
import { registerServiceWorker, applyUpdate } from './update.js';
import { hasOverride, onSettingsChange } from './settings.js';
import { setErrorHandler as setStoreErrorHandler } from './store.js';
import { checkWhatsNew } from './whatsnew.js';

const ROUTES = [
  { pattern: /^#\/$/, view: './views/view-list.js', params: () => ({}) },
  { pattern: /^#\/new$/, view: './views/view-capture.js', params: () => ({}) },
  { pattern: /^#\/mon\/([^/]+)$/, view: './views/view-detail.js', params: (m) => ({ id: decodeURIComponent(m[1]) }) },
  { pattern: /^#\/edit\/([^/]+)$/, view: './views/view-capture.js', params: (m) => ({ id: decodeURIComponent(m[1]) }) },
  { pattern: /^#\/settings$/, view: './views/view-settings.js', params: () => ({}) },
];

// 下のドックに並べる行き先。icon は 24px の線画（色は文字色に従う）
const SVG_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const NAV_LINKS = [
  {
    hash: '#/', label: '一覧', also: /^#\/(mon|edit)\//,
    icon: SVG_OPEN + '<path d="M9 7h11M9 12h11M9 17h11"/><path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01" stroke-width="2.6"/></svg>',
  },
  {
    hash: '#/new', label: '判定',
    icon: SVG_OPEN + '<path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z"/><path d="M17 3.5v4M15 5.5h4"/></svg>',
  },
  {
    hash: '#/settings', label: '設定',
    icon: SVG_OPEN + '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/></svg>',
  },
];

const viewEl = $('#view');
const bannerEl = $('#banner');

setStoreErrorHandler((msg) => toast(msg, 'error'));

/** 指定ハッシュへ移動する。 */
export function navigate(hash) {
  if (!hash.startsWith('#')) hash = '#' + hash;
  if (location.hash === hash) {
    render();
  } else {
    location.hash = hash;
  }
}

function normalizeHash() {
  const h = location.hash || '#/';
  return h === '#' ? '#/' : h;
}

function matchRoute(hash) {
  for (const route of ROUTES) {
    const m = hash.match(route.pattern);
    if (m) return { route, params: route.params(m) };
  }
  return null;
}

/** 上のブランド行と、下のドック（画面の切り替え）を返す。 */
function renderChrome() {
  const hash = normalizeHash();
  const brand = el(
    'header',
    { class: 'brandbar' },
    el('a', { class: 'brand', href: '#/' },
      el('img', { src: 'icons/icon.svg', alt: '', width: '28', height: '28' }),
      'ポケスリ個体評価')
  );
  const dock = el(
    'nav',
    { class: 'dock', 'aria-label': '画面の切り替え' },
    ...NAV_LINKS.map((l) => {
      const active = hash === l.hash || (l.also ? l.also.test(hash) : false);
      return el(
        'a',
        { href: l.hash, class: active ? 'active' : '', 'aria-current': hash === l.hash ? 'page' : null },
        el('span', { class: 'dock-icon', html: l.icon }),
        el('span', {}, l.label)
      );
    })
  );
  return [brand, dock];
}

let lastHash = null;

/**
 * 画面を描き直す。対応しているブラウザでは View Transitions で前の画面からなめらかに切り替える
 * （動きを減らす設定のとき・非対応のときはそのまま描く）。
 */
function render() {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 起動直後の最初の描画は、切り替える「前の画面」が無いのでそのまま描く（読み込み中の表示を隠さない）
  if (lastHash === null || reduce || typeof document.startViewTransition !== 'function') return renderNow();
  try {
    const vt = document.startViewTransition(() => renderNow());
    // 切り替えの演出が中断されても（連続で移動したときなど）エラーにしない
    vt.finished.catch(() => {});
    vt.ready.catch(() => {});
    return vt.updateCallbackDone.catch(() => {});
  } catch (_) {
    return renderNow();
  }
}

async function renderNow() {
  const hash = normalizeHash();
  const matched = matchRoute(hash);
  // 別の画面へ移ったときは上から見せる（同じ画面の描き直しでは位置を保つ）
  if (lastHash !== null && lastHash !== hash) window.scrollTo(0, 0);
  lastHash = hash;

  viewEl.innerHTML = '';
  viewEl.append(...renderChrome());

  const container = el('div', { class: 'route-container' });
  viewEl.append(container);

  if (!matched) {
    container.append(el('p', { class: 'empty-state' }, 'ページが見つかりません'));
    return;
  }

  try {
    const mod = await import(matched.route.view);
    if (!mod || typeof mod.render !== 'function') {
      throw new Error('render() が見つかりません: ' + matched.route.view);
    }
    await mod.render(container, matched.params);
  } catch (e) {
    console.error('[app] view load/render failed', matched.route.view, e);
    toast('画面の読み込みに失敗しました: ' + (e && e.message ? e.message : e), 'error');
    container.append(el('p', { class: 'empty-state' }, '表示できませんでした'));
  }
}

async function renderBanner() {
  const override = await hasOverride().catch(() => false);
  bannerEl.innerHTML = '';
  if (override) {
    bannerEl.append(el('div', { class: 'banner' }, '管理者調整中（未公開の重みで表示）'));
  }
}

function setupServiceWorker() {
  registerServiceWorker({
    onUpdateReady: () => {
      toast('新しいバージョンがあります。タップで更新します。', 'info');
      const banner = el(
        'div',
        { class: 'banner', style: 'cursor:pointer', onclick: () => applyUpdate() },
        '更新があります（タップして反映）'
      );
      bannerEl.prepend(banner);
    },
  }).catch((e) => console.error('[app] service worker registration failed', e));
}

window.addEventListener('hashchange', render);
onSettingsChange(() => { renderBanner(); });

// 最初の画面を出してから「アップデートしました」を確認する
render().finally(() => { checkWhatsNew().catch(() => {}); });
renderBanner();
setupServiceWorker();
