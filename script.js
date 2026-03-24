/**
 * 仙台市ごみ分別ナビ - メインスクリプト
 * ============================================================
 * 【他自治体流用時に変更が必要な箇所】
 *   CONFIG.MUNICIPALITY_CODE  : 対象自治体コード（例: 石巻市 = '042021'）
 *   CONFIG.OFFICIAL_SITE_URL  : 対象自治体の公式案内ページURL
 *   CONFIG.OFFICIAL_SITE_LABEL: 公式リンクのラベル文字列
 *
 * 関数の役割分担:
 *   fetchItems()            データ読込（items.json）
 *   normalizeText()         テキスト正規化（表記ゆれ吸収）
 *   searchItems()           検索処理（フィルタリング）
 *   renderResults()         検索結果エリア全体の描画
 *   buildResultsHeader()    検索ヘッダーHTML生成
 *   renderCard()            個別カードHTML生成
 *   renderNoResults()       結果なし表示HTML生成
 *   renderIntroGuide()      初期ガイド表示
 *   handleSearch()          検索実行ハンドラ
 *   handleTagClick()        タグクリックハンドラ
 *   handleCategoryClick()   カテゴリクリックハンドラ
 *   clearResults()          検索クリア
 *   bindClearButton()       動的生成クリアボタンへのバインド
 *   escapeHtml()            XSS防止エスケープ
 *   initEventListeners()    イベントリスナー登録
 * ============================================================
 *
 * 【開発者向け注意】
 * このスクリプトは fetch('./items.json') でデータを読み込みます。
 * index.html をファイルシステムから直接開く（file:// プロトコル）と、
 * ブラウザのセキュリティ制限により fetch が失敗する場合があります。
 * 動作確認は以下のいずれかの HTTP 環境で行ってください:
 *   - VS Code の Live Server 拡張機能
 *   - GitHub Pages / Netlify / Render 等のホスティング
 *   - python3 -m http.server 8000  などのローカルサーバー
 * ============================================================
 */

'use strict';

/* ============================================================
   設定値
   ──────────────────────────────────────────────────────────
   【他自治体流用時はここだけ修正する】
   MUNICIPALITY_CODE : 総務省の全国地方公共団体コード（6桁）
   OFFICIAL_SITE_URL : 住民が迷いにくい公式の案内ページURL
   OFFICIAL_SITE_LABEL: リンクボタンに表示するテキスト
   ============================================================ */
const CONFIG = {
  DATA_URL:            './items.json',
  MUNICIPALITY_CODE:   '041009',   // 仙台市
  OFFICIAL_SITE_URL:   'https://www.city.sendai.jp/gomi-genryo/kurashi/machi/gomi/dashikata/index.html',
  OFFICIAL_SITE_LABEL: '仙台市ごみの出し方（公式）',
};

/* ============================================================
   状態管理
   ============================================================ */
let allItems        = [];
let currentQuery    = '';
let currentCategory = null;

/* ============================================================
   1. データ読込
   ============================================================ */

/**
 * items.json を fetch して allItems に格納する。
 * municipality_code でフィルタするため、将来的に複数自治体データを
 * 1ファイルに統合した場合でも動作する。
 */
async function fetchItems() {
  const area = document.getElementById('results-area');

  try {
    const res = await fetch(CONFIG.DATA_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    // 対象自治体のデータのみ絞り込む
    allItems = data.filter(item =>
      item.municipality_code === CONFIG.MUNICIPALITY_CODE
    );

    // 読み込み完了後、初期ガイドを表示
    if (area) area.innerHTML = renderIntroGuide();

  } catch (e) {
    console.error('データ読込エラー:', e);
    if (area) {
      area.innerHTML = `
        <div class="error-indicator" role="alert">
          <p class="error-indicator__title">データを読み込めませんでした</p>
          <p class="error-indicator__body">
            ページを再読み込みしてもこの表示が続く場合は、<br>
            <a href="${escapeHtml(CONFIG.OFFICIAL_SITE_URL)}"
               target="_blank" rel="noopener noreferrer">
              ${escapeHtml(CONFIG.OFFICIAL_SITE_LABEL)}
            </a>
            から直接ご確認ください。
          </p>
        </div>`;
    }
  }
}

/* ============================================================
   2. テキスト正規化
   ============================================================ */

/**
 * normalizeText - 検索テキストを正規化する。
 * 処理をここに集中させることで、将来の拡張（同義語辞書・略語展開等）を
 * この関数内だけで対応できる。
 *
 * 現在の対応:
 *   - 前後の空白を除去（trim）
 *   - 小文字化
 *   - 全角英数 → 半角
 *   - カタカナ → ひらがな
 *   - 全角スペース → 半角スペース
 *
 * @param {string} text
 * @returns {string}
 */
function normalizeText(text) {
  if (!text) return '';
  return text
    .trim()
    .toLowerCase()
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)
    )
    .replace(/[\u30A1-\u30F6]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    )
    .replace(/\u3000/g, ' ');
}

/* ============================================================
   3. 検索処理
   ============================================================ */

/**
 * searchItems - クエリとカテゴリでアイテムをフィルタリングする。
 *
 * @param {string}      query    - 検索キーワード（空のときは全件）
 * @param {string|null} category - カテゴリ絞り込み（null のとき絞り込みなし）
 * @returns {Array}
 */
function searchItems(query, category) {
  const nq = normalizeText(query);

  return allItems.filter(item => {
    if (category && item.category !== category) return false;
    if (!nq) return true;

    const inName    = normalizeText(item.item_name).includes(nq);
    const inAliases = item.aliases.some(a => normalizeText(a).includes(nq));
    return inName || inAliases;
  });
}

/* ============================================================
   4. 描画処理
   ============================================================ */

/**
 * renderResults - 検索結果エリア全体を描画する。
 */
function renderResults(items, query, showHeader = true) {
  const area = document.getElementById('results-area');
  if (!area) return;

  let html = '';

  if (showHeader && (query || currentCategory)) {
    html += buildResultsHeader(items.length, query);
  }

  if (items.length === 0) {
    html += renderNoResults(query);
  } else {
    items.forEach(item => { html += renderCard(item); });
  }

  area.innerHTML = html;
  bindClearButton();

  // フォーカスを結果エリアへ移動（スクリーンリーダー対応）
  area.setAttribute('tabindex', '-1');
  area.focus({ preventScroll: false });
}

/**
 * buildResultsHeader - 検索ヘッダーHTMLを生成する。
 */
function buildResultsHeader(count, query) {
  const label = query
    ? `「<strong>${escapeHtml(query)}</strong>」の検索結果`
    : currentCategory
      ? `「<strong>${escapeHtml(currentCategory)}</strong>」の一覧`
      : '';

  return `
    <div class="results-header" role="status" aria-live="polite">
      <span class="results-query-label">${label}</span>
      <span class="results-count">${count}件</span>
      <button class="clear-btn" id="clear-search-btn" type="button"
        aria-label="検索をクリアして最初の画面に戻る">クリア</button>
    </div>`;
}

/**
 * renderCard - 個別品目カードのHTMLを生成する。
 *
 * @param {Object} item - items.json の1レコード
 * @returns {string}    - HTML文字列
 */
function renderCard(item) {
  // requires_reservation (boolean) を人間向けテキストに変換
  const reservationText       = item.requires_reservation ? '必要' : '不要';
  const reservationBadgeClass = item.requires_reservation
    ? 'reservation-required'
    : 'reservation-not-required';

  // 申込方法の行（申込必要の場合のみ）
  const reservationMethodRow = item.requires_reservation && item.reservation_method
    ? `<div class="card-row">
        <span class="card-row-label">申込方法</span>
        <span class="card-row-value">${escapeHtml(item.reservation_method)}</span>
       </div>`
    : '';

  // 収集スケジュール補足（ある場合のみ）
  const scheduleRow = item.collection_schedule_note
    ? `<div class="card-row">
        <span class="card-row-label">収集スケジュール</span>
        <span class="card-row-value">${escapeHtml(item.collection_schedule_note)}</span>
       </div>`
    : '';

  // 注意事項（ある場合のみ）
  const notesBlock = item.notes
    ? `<div class="card-notes">
        <span aria-hidden="true">⚠️</span>
        <span class="card-notes-body">${escapeHtml(item.notes)}</span>
       </div>`
    : '';

  // 出典（source_title が設定されている場合のみ補足表示）
  const sourceNote = item.source_title
    ? `<span class="card-source">出典：${escapeHtml(item.source_title)}</span>`
    : '';

  return `
    <article class="result-card"
      aria-label="${escapeHtml(item.item_name)}の分別情報">

      <div class="card-head">
        <h2 class="card-item-name">${escapeHtml(item.item_name)}</h2>
        <span class="category-badge badge-${escapeHtml(item.category)}"
          aria-label="分別区分：${escapeHtml(item.category)}">
          ${escapeHtml(item.category)}
        </span>
      </div>

      <div class="card-details">
        <div class="card-row">
          <span class="card-row-label">出し方</span>
          <span class="card-row-value">${escapeHtml(item.disposal_method)}</span>
        </div>
        <div class="card-row">
          <span class="card-row-label">収集方法</span>
          <span class="card-row-value">${escapeHtml(item.collection_type)}</span>
        </div>
        ${scheduleRow}
        <div class="card-row">
          <span class="card-row-label">申込要否</span>
          <span class="card-row-value">
            <span class="reservation-badge ${reservationBadgeClass}">${reservationText}</span>
          </span>
        </div>
        ${reservationMethodRow}
        ${notesBlock}
      </div>

      <hr class="card-divider" aria-hidden="true">

      <div class="card-footer">
        <a href="${escapeHtml(item.official_url)}"
           target="_blank"
           rel="noopener noreferrer"
           class="official-link"
           aria-label="${escapeHtml(item.item_name)}の公式案内を別タブで開く">
          🔗 公式案内を見る
        </a>
        <div class="card-meta">
          ${sourceNote}
          <span class="last-checked">最終確認：${escapeHtml(item.last_checked)}</span>
        </div>
      </div>
    </article>`;
}

/**
 * renderNoResults - 検索結果なし時のHTMLを生成する。
 */
function renderNoResults(query) {
  const queryText = query
    ? `「${escapeHtml(query)}」`
    : currentCategory
      ? `「${escapeHtml(currentCategory)}」カテゴリ`
      : '';

  return `
    <div class="no-results" role="alert">
      <span class="no-results-icon" aria-hidden="true">🔍</span>
      <p class="no-results-text">
        ${queryText}に該当する品目が見つかりませんでした。<br>
        別のキーワードでお試しいただくか、<br>
        仙台市の公式サイトをご確認ください。
      </p>
      <a href="${escapeHtml(CONFIG.OFFICIAL_SITE_URL)}"
         target="_blank"
         rel="noopener noreferrer"
         class="no-results-official-link">
        🔗 ${escapeHtml(CONFIG.OFFICIAL_SITE_LABEL)}
      </a>
    </div>`;
}

/**
 * renderIntroGuide - ページ初期表示の使い方ガイドHTMLを生成する。
 * 初めて来た住民が「何をすればいいか」を一目で把握できるよう簡潔に記述する。
 */
function renderIntroGuide() {
  return `
    <div class="intro-guide" role="region" aria-label="使い方ガイド">
      <p class="intro-guide-title">💡 3つの方法で調べられます</p>
      <ul class="intro-guide-list">
        <li><strong>検索窓に品目名を入力</strong>して「検索」ボタンを押す</li>
        <li><strong>よく検索される品目</strong>のボタンをタップする</li>
        <li><strong>カテゴリボタン</strong>でまとめて確認する</li>
      </ul>
      <p class="intro-guide-note">
        ⚠ 表示内容は参考情報です。最新・正確な情報は
        <a href="${escapeHtml(CONFIG.OFFICIAL_SITE_URL)}"
           target="_blank" rel="noopener noreferrer">
          公式ページ
        </a>
        でご確認ください。
      </p>
    </div>`;
}

/* ============================================================
   5. ユーティリティ
   ============================================================ */

/**
 * escapeHtml - XSS防止のためHTMLをエスケープする。
 */
function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * clearResults - 検索状態をリセットして初期ガイドを再表示する。
 */
function clearResults() {
  currentQuery    = '';
  currentCategory = null;

  document.querySelectorAll('.category-btn').forEach(btn =>
    btn.classList.remove('active')
  );

  const input = document.getElementById('search-input');
  if (input) {
    input.value = '';
    input.focus();
  }

  const area = document.getElementById('results-area');
  if (area) area.innerHTML = renderIntroGuide();
}

/**
 * bindClearButton - 動的生成されたクリアボタンにイベントをバインドする。
 * renderResults / buildResultsHeader を呼んだ後に必ず呼ぶ。
 */
function bindClearButton() {
  const btn = document.getElementById('clear-search-btn');
  if (btn) btn.addEventListener('click', clearResults);
}

/* ============================================================
   6. イベントハンドラ
   ============================================================ */

function handleSearch() {
  const input = document.getElementById('search-input');
  if (!input) return;

  const query = input.value.trim();
  if (!query && !currentCategory) return;

  currentQuery    = query;
  currentCategory = null;

  document.querySelectorAll('.category-btn').forEach(btn =>
    btn.classList.remove('active')
  );

  renderResults(searchItems(query, null), query);
}

function handleTagClick(tagName) {
  const input = document.getElementById('search-input');
  if (input) input.value = tagName;

  currentQuery    = tagName;
  currentCategory = null;

  document.querySelectorAll('.category-btn').forEach(btn =>
    btn.classList.remove('active')
  );

  renderResults(searchItems(tagName, null), tagName);
}

function handleCategoryClick(categoryName, btnEl) {
  // 同じカテゴリを再クリック → クリア（トグル）
  if (currentCategory === categoryName) {
    clearResults();
    return;
  }

  const input = document.getElementById('search-input');
  if (input) input.value = '';

  currentCategory = categoryName;
  currentQuery    = '';

  document.querySelectorAll('.category-btn').forEach(btn =>
    btn.classList.remove('active')
  );
  if (btnEl) btnEl.classList.add('active');

  renderResults(searchItems('', categoryName), '', true);
}

/* ============================================================
   7. イベントリスナー登録
   ============================================================ */
function initEventListeners() {
  const searchBtn = document.getElementById('search-btn');
  if (searchBtn) searchBtn.addEventListener('click', handleSearch);

  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); handleSearch(); }
    });
  }

  // タグボタン
  // 【他自治体流用時】index.html の data-tag を変更すると自動で反映される
  document.querySelectorAll('.tag-btn').forEach(btn => {
    btn.addEventListener('click', () => handleTagClick(btn.dataset.tag));
  });

  // カテゴリボタン
  // 【他自治体流用時】index.html の data-category を変更すると自動で反映される
  document.querySelectorAll('.category-btn').forEach(btn => {
    btn.addEventListener('click', () =>
      handleCategoryClick(btn.dataset.category, btn)
    );
  });
}

/* ============================================================
   8. 初期化
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  const area = document.getElementById('results-area');
  if (area) {
    area.innerHTML = `
      <div class="loading-indicator" aria-live="polite" role="status">
        分別情報を読み込んでいます。少々お待ちください…
      </div>`;
  }

  await fetchItems();
  initEventListeners();
});
