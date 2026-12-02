// ── 仮想スクロール（skin-cinema 固有） ──────────────────────────────
// templates/virtual-scroll.js のコア関数をそのまま使い、
// skin-cinema の検索結果グリッドとシェルフ全件表示グリッドに接続する。
//
// 対象グリッド:
//   .cinema-search-results > .cinema-search-results__grid  (searchQuery 有効時)
//   .cinema-search-results > .cinema-search-results__grid  (shelfViewId 有効時)
//
// 仮想化方式: 絶対配置 + グリッドコンテナに明示的な height を設定
// CSS の repeat(auto-fill, minmax(260px, 1fr)) を JS で再現する

// ── 定数 ─────────────────────────────────────────────────────────────
// _VS_MIN_COL は skinSettings.thumb_size から動的に決定する（S/M/L）
const _VS_SIZE_MAP  = { s: 240, m: 320, l: 400 }
const _VS_COL_GAP = 12
const _VS_ROW_GAP = 40
const _VS_LABEL_H = 24
const _VS_BUFFER  = 2

// ── リアクティブ状態 ─────────────────────────────────────────────────
const vs_cols     = ref(4)
const vs_colW     = ref(260)
const vs_rowH     = ref(180)
const vs_startIdx = ref(0)
const vs_endIdx   = ref(100)

let _vsState    = null
let _vsInitTimer = null

// ── 位置計算 ─────────────────────────────────────────────────────────

function vsTotalH(count) {
  if (!count) return 0
  const rows = Math.ceil(count / vs_cols.value)
  if (rows === 0) return 0
  return rows * vs_rowH.value + (rows - 1) * _VS_ROW_GAP
}

function vsItemLeft(globalIdx) {
  return (globalIdx % vs_cols.value) * (vs_colW.value + _VS_COL_GAP)
}

function vsItemTop(globalIdx) {
  return Math.floor(globalIdx / vs_cols.value) * (vs_rowH.value + _VS_ROW_GAP)
}

// ── computed: 検索結果グリッド用 ─────────────────────────────────────

// 高さは件数（searchTotal）から決める。中身は 200 件ずつ読み足すので、まだ読んでいない番号は空の枠を出す（T330。「すべて見る」と同じ）
const vs_searchTotalH = computed(() => vsTotalH(searchTotal.value))

const vs_searchDisplayItems = computed(() => {
  const out = []
  const end = Math.min(vs_endIdx.value, searchTotal.value)
  for (let i = vs_startIdx.value; i < end; i++) {
    out.push(searchItemAt(i) || { media_id: '__sr_placeholder_' + i, _placeholder: true })
  }
  return out
})

// 見えている辺りのページを読み足す
watch([vs_startIdx, vs_endIdx, searchTotal], ([start, end]) => {
  if (searchQuery.value) loadSearchRange(start, end)
})

// ── computed: シェルフ全件表示グリッド用 ────────────────────────────

// 高さは件数（shelfViewTotal）から決める。中身は 200 件ずつ読み足すので、まだ読んでいない番号は空の枠を出す（T269）
const vs_shelfViewTotalH = computed(() => vsTotalH(shelfViewTotal.value))

const vs_shelfViewDisplayItems = computed(() => {
  const out = []
  const end = Math.min(vs_endIdx.value, shelfViewTotal.value)
  for (let i = vs_startIdx.value; i < end; i++) {
    out.push(shelfViewItemAt(i) || { media_id: '__sv_placeholder_' + i, _placeholder: true })
  }
  return out
})

// 見えている辺りのページを読み足す
watch([vs_startIdx, vs_endIdx, shelfViewTotal], ([start, end]) => {
  if (shelfViewId.value) loadShelfViewRange(start, end)
})

// ── コア計算 ─────────────────────────────────────────────────────────

function _vsRecalc() {
  if (!_vsState) return
  const { scrollEl, gridEl, getCount } = _vsState
  const gridW = gridEl.clientWidth
  if (!gridW) {
    // レイアウトが未確定の場合は次フレームで再計算
    requestAnimationFrame(_vsRecalc)
    return
  }

  const count  = getCount()
  const minCol = _VS_SIZE_MAP[skinSettings.thumb_size] ?? 260
  const cols   = Math.max(1, Math.floor((gridW + _VS_COL_GAP) / (minCol + _VS_COL_GAP)))
  const colW  = Math.max(1, (gridW - (cols - 1) * _VS_COL_GAP) / cols)
  const rowH  = Math.round(colW * 9 / 16 + _VS_LABEL_H)

  vs_cols.value = cols
  vs_colW.value = colW
  vs_rowH.value = rowH

  if (!count) {
    vs_startIdx.value = 0
    vs_endIdx.value   = 0
    return
  }

  const slotH     = rowH + _VS_ROW_GAP
  const scrollT   = scrollEl.scrollTop
  const viewH     = scrollEl.clientHeight
  const totalRows = Math.ceil(count / cols)

  const firstRow = Math.max(0, Math.floor(scrollT / slotH) - _VS_BUFFER)
  const visRows  = Math.ceil(viewH / slotH) + _VS_BUFFER * 2
  const lastRow  = Math.min(totalRows - 1, firstRow + visRows)

  vs_startIdx.value = firstRow * cols
  vs_endIdx.value   = Math.min(count, (lastRow + 1) * cols)
}

function _vsOnScroll() {
  if (!_vsState || _vsState.raf) return
  _vsState.raf = requestAnimationFrame(() => {
    if (_vsState) { _vsState.raf = null; _vsRecalc() }
  })
}

function vsMount(scrollEl, gridEl, getCountFn) {
  vsDestroy()
  _vsState = { scrollEl, gridEl, raf: null, getCount: getCountFn || (() => 0) }
  scrollEl.addEventListener('scroll', _vsOnScroll, { passive: true })
  const observer = new ResizeObserver(_vsRecalc)
  observer.observe(gridEl)
  _vsState.observer = observer
  _vsRecalc()
}

function vsDestroy() {
  if (!_vsState) return
  const { scrollEl, observer, raf } = _vsState
  scrollEl.removeEventListener('scroll', _vsOnScroll)
  observer.disconnect()
  if (raf) cancelAnimationFrame(raf)
  _vsState = null
}

function vsScrollToTop() {
  if (_vsState) _vsState.scrollEl.scrollTop = 0
  vs_startIdx.value = 0
  vs_endIdx.value   = 100
}

// ── 自動初期化 ───────────────────────────────────────────────────────
// searchQuery / shelfViewId が変化したら DOM が更新された後にグリッドを検索して vsMount する

function _vsScheduleInit() {
  if (_vsInitTimer) cancelAnimationFrame(_vsInitTimer)
  _vsInitTimer = requestAnimationFrame(() => {
    _vsInitTimer = null
    _vsDoInit()
  })
}

// 一覧の枠（.cinema-search-results__grid）は、外側の <media-provider> が読み込み中の間は画面から外れ、読み込みが終わると
// 新しい要素として作り直される。取り付けようとした時点で枠がまだ無い・取り付けたあとに差し替わる、のどちらでも
// スクロールに表示が追従しなくなる（先頭の 100 件のまま）ので、枠が現れた・差し替わったら取り付け直す（T330。
// 検索の入ったタブを開いたとき・起動し直したときに起きていた。検索欄に打った場合はたまたま間に合っていた）
let _vsRootObserver = null
function _vsWatchRoot(root) {
  if (_vsRootObserver) return
  _vsRootObserver = new MutationObserver(() => {
    const grid = root.querySelector('.cinema-search-results__grid')
    if (grid !== (_vsState ? _vsState.gridEl : null)) _vsScheduleInit()
  })
  _vsRootObserver.observe(root, { childList: true, subtree: true })
}

function _vsDoInit() {
  _vsInitTimer = null
  // api.currentTabId でこのスキンインスタンスが属するタブを特定する
  // document.querySelector('[data-skin-active]') は複数タブ時に誤ったタブを返すため使用しない
  const root = document.querySelector(`[data-tab-id="${api.currentTabId}"]`)
  if (!root) return
  _vsWatchRoot(root)
  const scrollEl = root.querySelector('.cinema-search-results')
  if (!scrollEl) { vsDestroy(); return }
  const gridEl = scrollEl.querySelector('.cinema-search-results__grid')
  if (!gridEl) { vsDestroy(); return }

  // どちらのグリッドが表示中かを判定し、総アイテム数を返す関数を渡す
  const getCount = () => {
    if (searchQuery.value) return searchTotal.value
    if (shelfViewId.value) return shelfViewTotal.value
    return 0
  }

  // 同じ要素に対して既に vsMount 済みなら再計算のみ
  if (_vsState && _vsState.scrollEl === scrollEl && _vsState.gridEl === gridEl) {
    _vsState.getCount = getCount
    _vsRecalc()
    return
  }

  vsMount(scrollEl, gridEl, getCount)
}

// サイズ → ホバー拡大倍率マップ（カードが小さいほど拡大率を上げる）。T232 で全体に下げた（以前は s 1.4・m 1.25・l 1.3 で、
// 拡大しすぎて周りのカードを大きく隠していた。l が m より大きかったのもそろえた）
const _VS_HOVER_SCALE_MAP = { s: 1.2, m: 1.15, l: 1.1 }
// サイズ → ホバーパネル基準フォントサイズ（px）
const _VS_PANEL_FS_MAP   = { s: 10, m: 12, l: 14 }
// サイズ → アクションボタン拡大係数
const _VS_BTN_SCALE_MAP  = { s: 1.0, m: 1.15, l: 1.3 }

// サムネイルサイズ設定が変わったとき:
//   1. シェルフカード幅を CSS カスタムプロパティで即時反映
//   2. ホバー拡大倍率を CSS カスタムプロパティで即時反映
//   3. 仮想スクロールグリッドをトップに戻して再計算
// watchEffect を使うことで skinSettings.thumb_size の依存が確実に追跡される
watchEffect(() => {
  const size     = skinSettings.thumb_size
  const cardW    = _VS_SIZE_MAP[size] ?? 260
  // マウスオーバーズームが OFF の場合は倍率 1（拡大なし）にする
  const scale    = skinSettings.hover_zoom_enabled === false ? 1 : (_VS_HOVER_SCALE_MAP[size] ?? 1.15)
  const panelFs  = _VS_PANEL_FS_MAP[size] ?? 9
  const btnScale = _VS_BTN_SCALE_MAP[size] ?? 1.0
  const root     = document.querySelector(`[data-tab-id="${api.currentTabId}"]`)
  if (root) {
    root.style.setProperty('--cinema-shelf-card-w',     cardW + 'px')
    root.style.setProperty('--cinema-shelf-hover-scale', String(scale))
    root.style.setProperty('--cinema-shelf-panel-fs',   panelFs + 'px')
    root.style.setProperty('--cinema-shelf-btn-scale',  String(btnScale))
  }

  if (_vsState) {
    vsScrollToTop()
    _vsRecalc()
  }
})

// ビューが切り替わったとき（searchQuery / shelfViewId の変化）
// flush:'post' にすることで Vue の DOM 更新完了後にコールバックが実行される
watch([searchQuery, () => shelfViewId.value], _vsScheduleInit, { flush: 'post' })

// 検索を新しく走らせたとき: スクロール位置リセット + 再初期化（読み足しでは上に戻さない。T330）
watch(searchVersion, () => {
  vsScrollToTop()
  _vsScheduleInit()
}, { flush: 'post' })

// シェルフ全件表示の一覧を読み直したとき（読み足しでは上に戻さない。T269）
watch(shelfViewVersion, () => {
  vsScrollToTop()
  _vsScheduleInit()
}, { flush: 'post' })
