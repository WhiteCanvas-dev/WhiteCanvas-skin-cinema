// ── 検索結果グリッド ────────────────────────────────────────────
// skinFilters    : tab.filters の computed ref（useSkin.ts から渡される）
// skinTextQuery  : tab.query の computed ref（同上）

const searchQuery   = ref('')
const searchLoading = ref(false)
// 条件に合うものを全部出す（T330。以前は 1 回 200 件で止まっていた）。「すべて見る」（03-shelf-view.js。T269）と同じ作り:
// 先に 1 ページを出し、件数は別に数えて全体の高さを決め、見えている辺りを 200 件ずつ読み足す
const _SR_PAGE        = 200
const searchTotal     = ref(0)
const searchCounting  = ref(false)            // 件数を数えている間（見出しとステータスバーの件数を出さない）
const _srPages        = reactive(new Map())   // ページの番号 → その 200 件
const _srLoadingPages = new Set()
let   _srParams       = null                  // 今の検索の条件（limit / offset 以外）
let   _srToken        = 0                     // 条件が変わったら、読み足している途中の古いページは捨てる
let   _srSeed         = Math.floor(Math.random() * 1e9)  // ランダムの種（ページに分けても並びが崩れないように）
// 検索を新しく走らせたら増やす（仮想スクロールが上に戻る合図。読み足しでは増やさない）
const searchVersion   = ref(0)
// 読み込んだ分を順に並べたもの（ビューアーに渡す並び・種類の候補に使う）
const searchResults   = computed(() => {
  const out = []
  const pages = [..._srPages.keys()].sort((a, b) => a - b)
  for (const p of pages) out.push(..._srPages.get(p))
  return out
})
// 番号の所のアイテム。まだ読んでいなければ null
function searchItemAt(idx) {
  const page = _srPages.get(Math.floor(idx / _SR_PAGE))
  return page ? (page[idx % _SR_PAGE] || null) : null
}
function _clearSearchResults() {
  _srToken++
  _srParams = null
  _srLoadingPages.clear()
  _srPages.clear()
  searchTotal.value = 0
  searchCounting.value = false
}
const searchOrder   = ref('desc')
// 並び替え（T232）。検索結果は取り込み日から。ランダムのときは降順 / 昇順を出さない
const searchSort    = ref('imported')
// 検索結果・「すべて見る」の見出しで選べる並び替え（列の設定の並び替えと同じ 6 つ。値は api.media.search の sort）
const VIEW_SORT_OPTIONS = [
  { value: 'imported',    labelKey: 'cinema.edit.sortImported' },
  { value: 'view_count',  labelKey: 'cinema.edit.sortViewCount' },
  { value: 'last_viewed', labelKey: 'cinema.edit.sortLastViewed' },
  { value: 'name',        labelKey: 'cinema.edit.sortName' },
  { value: 'rating',      labelKey: 'cinema.edit.sortRating' },
  { value: 'random',      labelKey: 'cinema.edit.sortRandom' },
]
let _searchTimer    = null

// スキン起動時に存在するタイプを確認（グローバル：検索前のトップページで使用）
const _globalAvailableTypes = ref(undefined)
;(async () => {
  // mediaTypeAnd を使うことで manifest の has_video ベースを維持したまま probe する
  const candidates = ['video', 'web_bookmark', 'virtual']
  const found = []
  for (const type of candidates) {
    const res = await _mediaSearch({ mediaTypeAnd: type, limit: 1 })
    if (res && res.length > 0) found.push(type)
  }
  _globalAvailableTypes.value = found.length > 0 ? found : undefined
})()

/**
 * tab.filters (pill 配列) + テキストクエリ → extension_skin_search 用パラメータに変換
 * タグは pill.label から名前を抽出（filterValue は UUID のため）
 * コア組み込み（tag:/folder:/library:/type:/date:/rating:）以外の pill は、
 * Extension が searchFilters で宣言した独自トークン（例: author:, site:, eval:）とみなし
 * metaFilters に集約する。新規 Extension が追加されてもここを変更する必要はない。
 */
function _buildSearchParams(textQuery, filters) {
  const tags = []
  let folder    = undefined
  let source    = undefined
  let mediaType = undefined
  let date      = undefined
  let ratingMin = null
  let ratingMax = null
  const metaFilters = []

  for (const pill of filters) {
    const val   = pill.value
    const lower = val.toLowerCase()
    if (lower.startsWith('tag:')) {
      // pill.label は 'tag: TagName' 形式 → タグ名を抽出（filterValue は UUID）
      const name = pill.label.replace(/^tag:\s*/i, '').trim()
      if (name) tags.push(name)
    } else if (lower.startsWith('folder:')) {
      folder = val.slice(7)          // lib_id:path 形式をそのまま Rust に渡す
    } else if (lower.startsWith('library:')) {
      source = val.slice(8)          // library_id UUID
    } else if (lower.startsWith('type:')) {
      mediaType = val.slice(5)
    } else if (lower.startsWith('date:')) {
      date = val.slice(5)
    } else if (lower.startsWith('rating:')) {
      const expr = val.slice(7)
      const m = expr.match(/^([<>]=?|=)(\d+)$/)
      if (m) {
        const op = m[1], n = parseInt(m[2], 10)
        if      (op === '>=') { ratingMin = n }
        else if (op === '>')  { ratingMin = n + 1 }
        else if (op === '<=') { ratingMax = n }
        else if (op === '<')  { ratingMax = n - 1 }
        else if (op === '=')  { ratingMin = n; ratingMax = n }
      }
    } else {
      const ci = val.indexOf(':')
      if (ci > 0) {
        metaFilters.push({ token: val.slice(0, ci), value: val.slice(ci + 1) })
      }
    }
  }

  return { tags, folder, source, mediaType, date, ratingMin, ratingMax, text: textQuery, metaFilters }
}

// 検索結果に実在するタイプのみ type: 候補として絞り込む（シェルフビューと同じ方式）
// 検索前 → グローバル probe 結果、検索後 → 現在の結果から導出
const searchAvailableTypes = computed(() => {
  if (searchResults.value.length > 0) {
    const types = new Set(searchResults.value.map(item => item.media_type))
    // is_virtual は SQLite の 0/1 整数
    if (searchResults.value.some(item => item.is_virtual)) types.add('virtual')
    return [...types]
  }
  return _globalAvailableTypes.value  // probe 完了まで undefined（全表示）、完了後は絞り込み
})

/** 検索ラベル（ナビゲーション表示用） */
function _buildSearchLabel(textQuery, filters) {
  const parts = []
  if (textQuery) parts.push(textQuery)
  for (const pill of filters) parts.push(pill.label)
  return parts.join(' · ')
}

// opts.silent: ライブラリの変化で取り直すとき（T167）。「読み込み中」を出さず、失敗しても今の結果を消さない。
// スクロールの位置も保つ（読んであるページをまとめて差し替える）
async function _doSearch(params, opts) {
  const silent = !!(opts && opts.silent)
  const token = ++_srToken
  if (!silent) searchLoading.value = true
  try {
    const req = {
      // mediaType は manifest.mediaFilter から自動適用（has_video）— ここでは不要
      sort: searchSort.value,
      order: searchOrder.value,
    }
    if (searchSort.value === 'random') req.seed = _srSeed
    if (params.text)                       req.text         = params.text
    if (params.tags && params.tags.length) req.tags         = params.tags
    if (params.folder)                     req.folder       = params.folder
    if (params.source)                     req.source       = params.source
    if (params.date)                       req.date         = params.date
    if (params.ratingMin != null)          req.ratingMin    = params.ratingMin
    if (params.ratingMax != null)          req.ratingMax    = params.ratingMax
    // type: フィルターは manifest の has_video ベースに AND で追加
    if (params.mediaType)                  req.mediaTypeAnd = params.mediaType
    if (params.metaFilters && params.metaFilters.length) req.metaFilters = params.metaFilters
    // 件数は数え始めるだけにして、先にページを出す。読み直すのは、読んであるページ（silent のとき）か先頭のページ
    const countP = _mediaSearchCount(req)
    countP.catch(() => {})
    const want = silent && _srPages.size > 0 ? [..._srPages.keys()] : [0]
    const pages = await Promise.all(want.map(p => _fetchSearchPage(req, p)))
    if (token !== _srToken) return
    _srParams = req
    _srLoadingPages.clear()
    _srPages.clear()
    want.forEach((p, i) => { if (pages[i].length) _srPages.set(p, pages[i]) })
    if (!silent) {
      // 件数が分かるまでは、読んだ分だけの高さで出す（件数は数え終わってから見出しに出す）
      searchCounting.value = true
      searchTotal.value = pages[0].length
      searchVersion.value++
      searchLoading.value = false
    }
    const count = await countP
    if (token !== _srToken) return
    searchTotal.value = count || 0
    searchCounting.value = false
  } catch (_) {
    if (token !== _srToken) return
    if (!silent) { _srPages.clear(); searchTotal.value = 0; searchVersion.value++ }
    searchCounting.value = false
  } finally {
    if (token === _srToken) searchLoading.value = false
  }
}

function _fetchSearchPage(req, p) {
  return _mediaSearch({ ...req, limit: _SR_PAGE, offset: p * _SR_PAGE }).then(items => items || [])
}

// 番号の範囲（仮想スクロールの見えている辺り）のページを読み足す。少し先のページも前もって読む
function loadSearchRange(start, end) {
  if (!searchQuery.value || !_srParams) return
  const total = searchTotal.value
  const last = Math.min(end + _SR_PAGE / 2, total) - 1
  if (last < start) return
  const token = _srToken
  const req = _srParams
  for (let p = Math.floor(start / _SR_PAGE); p <= Math.floor(last / _SR_PAGE); p++) {
    if (_srPages.has(p) || _srLoadingPages.has(p)) continue
    _srLoadingPages.add(p)
    _fetchSearchPage(req, p)
      .then(items => { if (token === _srToken) _srPages.set(p, items) })
      .catch(() => {})
      .finally(() => { if (token === _srToken) _srLoadingPages.delete(p) })
  }
}

function setSearchSort(value) {
  // ランダムを選び直したら別の並びにする
  if (value === 'random') _srSeed = Math.floor(Math.random() * 1e9)
  searchSort.value = value
  // watch が searchSort の変化を検知して自動再検索する
}

function toggleSearchOrder() {
  searchOrder.value = searchOrder.value === 'desc' ? 'asc' : 'desc'
  // watch が searchOrder の変化を検知して自動再検索するため個別呼び出し不要
}

function clearSearch() {
  // タブの検索テキスト + pill を両方クリアする（skinApi 経由。以前はコアの SearchBar の
  // 内部クラスを querySelector して click していたが、allowlist 外の手段だったため T103 で置き換え）
  api.search.clear()
  // watch が tab state の変化を検知して searchQuery / searchResults を自動クリアする
}

// tab.query と tab.filters の変化をリアクティブに監視
// skinFilters は addFilter が push でインプレース変更するため deep: true が必要
//
// 中身は関数にしてある: 開いた時点で検索欄・ピルが入っているとき（保存したビュー・起動し直し）は、変化が無いので
// watch が走らない。05a-view-state.js が、預けた並びを戻したあとに 1 回呼ぶ（T329。以前は最初の画面のままだった）
function _syncSearch() {
  const filters = skinFilters.value
  const text = skinTextQuery.value
  const hasContent = text || filters.length > 0
  // 検索そのもの（検索欄の文字・ピル）が変わったら、前の検索の絞り込みは捨てる（並び・向き・絞り込みの変化では残す）
  const baseKey = JSON.stringify([text, filters.map(function (f) { return f.value })])
  if (_searchBaseKey !== null && baseKey !== _searchBaseKey) searchRefine.value = ''
  _searchBaseKey = baseKey
  if (!hasContent) {
    searchQuery.value   = ''
    _clearSearchResults()
    if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null }
    return
  }

  searchQuery.value = _buildSearchLabel(text, filters)

  if (_searchTimer) clearTimeout(_searchTimer)
  const params = _refineSearchParams(_buildSearchParams(text, filters), searchRefine.value)
  _searchTimer = setTimeout(() => _doSearch(params), 300)
}

// 検索結果をさらに絞り込む（T364。「すべて見る」の右上と同じ入力欄・同じ書き方）。
// 検索欄の条件にかけ合わせる: タグ・文字は足す、種類・フォルダ・ソース・日付・評価は絞り込みのほうで置き換える
// （種類は 1 つしか渡せない。画像と動画のように重ならないので、両方を指定しても絞り込みのほうを使う）
const searchRefine = ref('')
let _searchBaseKey = null
let _searchRefineTimer = null

function _refineSearchParams(params, refine) {
  if (!refine || !refine.trim()) return params
  const r = _parseShelfViewFilter(refine)
  const out = Object.assign({}, params)
  if (r.tags.length) out.tags = (params.tags || []).concat(r.tags)
  if (r.text) out.text = [params.text, r.text].filter(Boolean).join(' ')
  if (r.mediaType) out.mediaType = r.mediaType
  if (r.folder !== undefined) out.folder = r.folder
  if (r.source !== undefined) out.source = r.source
  if (r.date) out.date = r.date
  if (r.ratingMin != null) out.ratingMin = r.ratingMin
  if (r.ratingMax != null) out.ratingMax = r.ratingMax
  return out
}

function onSearchRefineUpdate(val) {
  searchRefine.value = val
  if (_searchRefineTimer) clearTimeout(_searchRefineTimer)
  _searchRefineTimer = setTimeout(_syncSearch, 300)
}
watch([skinFilters, skinTextQuery, searchOrder, searchSort], _syncSearch, { deep: true })
