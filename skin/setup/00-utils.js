// ── ユーティリティ ─────────────────────────────────────────────

// 長さが取れていなくても動画として出すサイト（T346。設定「長さが無くても表示するサイト」。カンマ区切りで、URL に含む文字）。
// このスキンが出すのは「動画 + 長さの取れた Web ブックマーク」だが、配信サービスの作品ページなどは長さを返さないので、
// 長さの有無では見分けられない。本体の検索に videoSites で渡すと、その URL のブックマークも含めて返る。
// 検索は必ずこの 2 つを通す（api.media.search を直に呼ぶと、設定したサイトが抜ける）
function _videoSites() {
  return String(skinSettings.video_sites ?? '').split(/[,、\n]/).map(function (x) { return x.trim() }).filter(Boolean)
}
function _mediaSearch(params) {
  return api.media.search({ ...params, videoSites: _videoSites() })
}
function _mediaSearchCount(params) {
  return api.media.searchCount({ ...params, videoSites: _videoSites() })
}

// サムネイル（カスタムサムネ含む）のキャッシュバスト用バージョン管理。
// thumb-generated はカードのサムネ URL 生成ロジックとは独立に発火するため、
// media_id ごとの版番号を共有 state として持ち、各カード・ヒーロー・詳細モーダルの
// 画像 URL に共通で付与することでブラウザキャッシュの残留を防ぐ（コアの useThumbVersion と同等の仕組み）。
const _thumbVersions = reactive(new Map())
function thumbVersion(mediaId) {
  return _thumbVersions.get(mediaId) ?? 0
}
api.events.onThumbGenerated(function(mediaId) {
  _thumbVersions.set(mediaId, (_thumbVersions.get(mediaId) ?? 0) + 1)
}).catch(function() {})

function formatDate(iso) {
  if (!iso) return '—'
  // 表示言語に合わせた日付の書式にする（日本語のときは以前と同じ ja-JP）
  return new Date(iso).toLocaleString(api.i18n.locale === 'en' ? 'en-US' : 'ja-JP', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
}

function formatDuration(ms) {
  if (!ms) return ''
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

function formatDurationJa(ms) {
  if (!ms) return ''
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  if (h > 0) return api.i18n.t('cinema.duration.hms', { h: h, m: m % 60, s: s % 60 })
  if (m > 0) return api.i18n.t('cinema.duration.ms', { m: m, s: s % 60 })
  return api.i18n.t('cinema.duration.s', { s: s })
}

// タグ入力ロック: カード単位で付与・解除（グローバルリスナーなし）
function onCardFocusIn(e) {
  if (!e.target.classList.contains('tag-bar__input')) return
  const card = e.currentTarget
  card.classList.add('cinema-card--locked')
  const row = card.closest('.cinema-shelf__row, .cinema-search-results__grid')
  if (row) row.classList.add('cinema-shelf-row--active')
  document.querySelectorAll('.cinema-shelf__card:hover:not(.cinema-card--locked), .cinema-search-item:hover:not(.cinema-card--locked)')
    .forEach(el => el.classList.add('cinema-card--freeze-hover'))
}
function onCardFocusOut(e) {
  if (!e.target.classList.contains('tag-bar__input')) return
  const card = e.currentTarget
  setTimeout(() => {
    card.classList.remove('cinema-card--locked')
    const row = card.closest('.cinema-shelf__row, .cinema-search-results__grid')
    if (row) row.classList.remove('cinema-shelf-row--active')
    document.querySelectorAll('.cinema-card--freeze-hover')
      .forEach(el => el.classList.remove('cinema-card--freeze-hover'))
  }, 200)
}
