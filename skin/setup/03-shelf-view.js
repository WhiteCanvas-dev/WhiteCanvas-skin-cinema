// ── シェルフ全件表示（「すべて見る」） ──────────────────────────

const shelfViewId      = ref(null)
const shelfViewLabel   = ref('')
const shelfViewLoading = ref(false)
// 条件に合うものを全部出す（列の「すべて見るの上限」があればそこまで。T269。以前は 500 件で止まっていた）。
// 先に件数を数えて全体の高さを決め、見えている辺りを 200 件ずつ読み足す（何万件でも最初の表示は 1 ページぶん）
const _SV_PAGE         = 200
const shelfViewTotal   = ref(0)
const shelfViewCounting = ref(false)            // 件数を数えている間（見出しとステータスバーの件数を出さない）
const _svPages         = reactive(new Map())  // ページの番号 → その 200 件
const _svLoadingPages  = new Set()
let   _svParams        = null                 // 今の一覧の検索の条件（limit / offset 以外）
let   _svToken         = 0                    // 条件が変わったら、読み足している途中の古いページは捨てる
let   _svSeed          = 1                    // ランダムの種（ページに分けても並びが崩れないように）
// 一覧を新しく読んだら増やす（仮想スクロールが上に戻る合図。読み足しでは増やさない）
const shelfViewVersion = ref(0)
// 読み込んだ分を順に並べたもの（ビューアーに渡す並び・種類の候補に使う）
const shelfViewItems   = computed(() => {
  const out = []
  const pages = [..._svPages.keys()].sort((a, b) => a - b)
  for (const p of pages) out.push(..._svPages.get(p))
  return out
})
// 番号の所のアイテム。まだ読んでいなければ null
function shelfViewItemAt(idx) {
  const page = _svPages.get(Math.floor(idx / _SV_PAGE))
  return page ? (page[idx % _SV_PAGE] || null) : null
}
const shelfViewOrder   = ref('desc')
// 並び替え（T232）。開いたときは列の並び替え。ここで変えても列の設定は変えない（この画面の中だけ）
const shelfViewSort    = ref('imported')
const shelfViewFilter  = ref('')
let   _shelfViewDef    = null
let   _shelfViewFilterTimer = null

// 現在の一覧に実際に存在するメディアタイプ（type: 候補の絞り込みに使用）
const shelfViewAvailableTypes = computed(() => {
  const types = [...new Set(shelfViewItems.value.map(item => item.media_type))]
  return types.length > 0 ? types : undefined
})

/**
 * "tag:name type:video rating:>=3 フリーテキスト" → API パラメータに変換
 * extension_skin_search は tags を名前の配列として受け付ける
 */
function _parseShelfViewFilter(query) {
  const tags = []
  let mediaType = undefined
  let ratingMin = null
  let ratingMax = null
  let date = undefined
  let source = undefined
  let folder = undefined
  const textParts = []
  for (const token of query.trim().split(/\s+/)) {
    if (!token) continue
    const lower = token.toLowerCase()
    if (lower.startsWith('tag:')) {
      const name = token.slice(4)
      if (name) tags.push(name)
    } else if (lower.startsWith('type:')) {
      mediaType = token.slice(5)
    } else if (lower.startsWith('date:')) {
      const val = lower.slice(5)
      if (['today', 'week', 'month', 'year'].includes(val)) date = val
    } else if (lower.startsWith('rating:')) {
      const expr = token.slice(7)
      const m = expr.match(/^([<>]=?|=)(\d+)$/)
      if (m) {
        const op = m[1]; const n = parseInt(m[2], 10)
        if (op === '>=') ratingMin = n
        else if (op === '>') ratingMin = n + 1
        else if (op === '<=') ratingMax = n
        else if (op === '<') ratingMax = n - 1
        else if (op === '=') { ratingMin = n; ratingMax = n }
      }
    } else if (lower.startsWith('source:')) {
      const val = token.slice(7)
      if (val) source = val
    } else if (lower.startsWith('library:')) {
      // folder-tree の source サジェストは 'library:uuid' 形式で登録される
      const val = token.slice(8)
      if (val) source = val
    } else if (lower.startsWith('folder:')) {
      // Rust 側で {library_id}:{%20エンコード済みパス} をパースするためそのまま渡す
      const val = token.slice(7)
      if (val) folder = val
    } else {
      textParts.push(token)
    }
  }
  return { tags, mediaType, ratingMin, ratingMax, date, source, folder, text: textParts.join(' ') }
}

// 今の列と絞り込みの入力から、検索の条件を作る（limit / offset は付けない）
function _shelfViewParams(def) {
  const parsed = _parseShelfViewFilter(shelfViewFilter.value)

  // filterGroups があればグループ検索、なければ旧フラットフィルターを1グループに変換
  const groups = def.filterGroups?.length
    ? def.filterGroups
    : (def.mediaType || def.folder || def.folders?.length || def.libraryId || def.tags?.length || def.text || def.date
        ? [{ mediaType: def.mediaType, folder: def.folder ?? def.folders?.[0],
             libraryId: def.libraryId, tags: def.tags, text: def.text, date: def.date,
             ratingMin: def.ratingMin, ratingMax: def.ratingMax }]
        : [])

  const params = { sort: shelfViewSort.value, order: shelfViewOrder.value }
  if (shelfViewSort.value === 'random') params.seed = _svSeed
  if (groups.length > 0) {
    // グループは filterGroups で 1 回の検索にまとめる（T230）
    params.filterGroups = groups.map(g => {
      const f = {}
      // mediaType: グループ優先（絞り込みクエリは後述 mediaTypeAnd で AND）
      if (g.mediaType === 'web_bookmark') { f.mediaType = 'web_bookmark'; f.hasDuration = true }
      else if (g.mediaType)              f.mediaType = g.mediaType
      if (parsed.mediaType)              f.mediaTypeAnd = parsed.mediaType
      // folder/source: 絞り込みクエリが優先、なければグループ値
      const fld = parsed.folder !== undefined ? parsed.folder : g.folder
      if (fld) f.folder = fld
      const src = parsed.source !== undefined ? parsed.source : g.libraryId
      if (src) f.libraryId = src
      // tags: グループと絞り込みを AND マージ
      const mergedTags = [...(g.tags || []), ...(parsed.tags || [])]
      if (mergedTags.length) f.tags = mergedTags
      // rating: 絞り込みが優先
      const rMin = parsed.ratingMin != null ? parsed.ratingMin : (g.ratingMin ?? null)
      const rMax = parsed.ratingMax != null ? parsed.ratingMax : (g.ratingMax ?? null)
      if (rMin != null) f.ratingMin = rMin
      if (rMax != null) f.ratingMax = rMax
      // date/text
      if (parsed.date)  f.date = parsed.date
      else if (g.date)  f.date = g.date
      const textParts = [g.text, parsed.text].filter(Boolean)
      if (textParts.length) f.text = textParts.join(' ')
      if (g.metaFilters?.length) f.metaFilters = g.metaFilters
      return f
    })
  } else {
    // グループもフィルターもない場合は絞り込みクエリのみ適用
    if (parsed.source)         params.source    = parsed.source
    if (parsed.folder)         params.folder    = parsed.folder
    if (parsed.tags?.length)   params.tags      = parsed.tags
    if (parsed.mediaType)      params.mediaType = parsed.mediaType
    if (parsed.ratingMin != null) params.ratingMin = parsed.ratingMin
    if (parsed.ratingMax != null) params.ratingMax = parsed.ratingMax
    if (parsed.date)           params.date      = parsed.date
    if (parsed.text)           params.text      = parsed.text
  }
  return params
}

// 列の「すべて見るの上限」。空・0 以下は上限なし（条件に合うものすべて）
function _shelfViewCap(def) {
  const n = Number(def.viewAllLimit)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : Infinity
}

// opts.silent: ライブラリの変化で取り直すとき（T167）。「読み込み中」を出さず、失敗しても今の一覧を消さない。
// スクロールの位置も保つ（読んであるページをまとめて差し替える）
async function _doShelfViewFetch(opts) {
  const silent = !!(opts && opts.silent)
  const def = _shelfViewDef
  if (!def) return
  const token = ++_svToken
  if (!silent) shelfViewLoading.value = true
  try {
    const params = _shelfViewParams(def)
    const cap = _shelfViewCap(def)
    // 件数は数え始めるだけにして、先にページを出す（16 万件で件数に約 0.3 秒かかり、待ってから出すと開くまでが
    // 0.2 秒 → 0.6 秒に延びた）。読み直すのは、読んであるページ（silent のとき）か先頭のページ
    const countP = _mediaSearchCount(params)
    countP.catch(() => {})
    const want = silent && _svPages.size > 0 ? [..._svPages.keys()] : [0]
    const pages = await Promise.all(want.map(p => _fetchShelfViewPage(params, p, cap)))
    if (token !== _svToken) return
    _svParams = params
    _svLoadingPages.clear()
    _svPages.clear()
    want.forEach((p, i) => { if (pages[i].length) _svPages.set(p, pages[i]) })
    if (!silent) {
      // 件数が分かるまでは、読んだ分だけの高さで出す（件数は数え終わってから見出しに出す）
      shelfViewCounting.value = true
      shelfViewTotal.value = pages[0].length
      shelfViewVersion.value++
      shelfViewLoading.value = false
    }
    const count = await countP
    if (token !== _svToken) return
    shelfViewTotal.value = Math.min(count || 0, cap)
    shelfViewCounting.value = false
  } catch (_) {
    if (token !== _svToken) return
    if (!silent) { _svPages.clear(); shelfViewTotal.value = 0; shelfViewVersion.value++ }
    shelfViewCounting.value = false
  } finally {
    if (token === _svToken) shelfViewLoading.value = false
  }
}

function _fetchShelfViewPage(params, p, total) {
  const offset = p * _SV_PAGE
  const limit = Math.min(_SV_PAGE, total - offset)
  if (limit <= 0) return Promise.resolve([])
  return _mediaSearch({ ...params, limit, offset }).then(items => items || [])
}

// 番号の範囲（仮想スクロールの見えている辺り）のページを読み足す。少し先のページも前もって読む
// （奥のページは 16 万件で 0.6〜1 秒、ランダムの並びは 1 ページ約 3 秒かかるので、着いてから読むと空の枠が長く見える）
function loadShelfViewRange(start, end) {
  if (!shelfViewId.value || !_svParams) return
  const total = shelfViewTotal.value
  const last = Math.min(end + _SV_PAGE / 2, total) - 1
  if (last < start) return
  const token = _svToken
  const params = _svParams
  for (let p = Math.floor(start / _SV_PAGE); p <= Math.floor(last / _SV_PAGE); p++) {
    if (_svPages.has(p) || _svLoadingPages.has(p)) continue
    _svLoadingPages.add(p)
    _fetchShelfViewPage(params, p, total)
      .then(items => { if (token === _svToken) _svPages.set(p, items) })
      .catch(() => {})
      .finally(() => { if (token === _svToken) _svLoadingPages.delete(p) })
  }
}

// restore: 預けた画面を戻すとき（T329）の並び・向き・絞り込みの文字。ふだんは渡さない（列の設定から始める）
async function openShelfView(def, restore) {
  _shelfViewDef          = def
  shelfViewId.value      = def.id
  shelfViewLabel.value   = def.label
  shelfViewOrder.value   = (restore && restore.order) || def.order || 'desc'
  shelfViewSort.value    = (restore && restore.sort) || def.sort || 'imported'
  shelfViewFilter.value  = (restore && restore.filter) || ''
  _svSeed                = Math.floor(Math.random() * 1e9)
  _svPages.clear()
  shelfViewTotal.value   = 0
  // ページとして履歴に積む（T361。戻る / 進むで開き直すときは積まない。05b-nav.js）
  _navPushShelf(def)
  await _doShelfViewFetch()
}

function closeShelfView() {
  shelfViewId.value     = null
  shelfViewFilter.value = ''
  _svToken++
  _svParams = null
  _svPages.clear()
  shelfViewTotal.value  = 0
}

function setShelfViewSort(value) {
  shelfViewSort.value = value
  // ランダムを選び直したら別の並びにする
  if (value === 'random') _svSeed = Math.floor(Math.random() * 1e9)
  _doShelfViewFetch()
}

function toggleShelfViewOrder() {
  shelfViewOrder.value = shelfViewOrder.value === 'desc' ? 'asc' : 'desc'
  _doShelfViewFetch()
}

function onShelfViewFilterUpdate(val) {
  shelfViewFilter.value = val
  if (_shelfViewFilterTimer) clearTimeout(_shelfViewFilterTimer)
  _shelfViewFilterTimer = setTimeout(_doShelfViewFetch, 300)
}

// ── ライブラリの変化に追従（T167） ────────────────────────────────
// 監視で動画が増えた・消えた、取り込み・削除などで届く。シェルフ・「すべて見る」・検索結果は
// api.media.search で自前に取っているので、ここで取り直さないとタブを開き直すまで古いまま。
// 続けて届くので少し待ってまとめ、スクロール位置（横送り）・開いているパネルは保ったまま差し替える。
// ヒーローは自動で切り替わる候補の束なので取り直さない（取り直すと表示中の 1 枚が飛ぶ）
let _libraryChangedTimer = null
api.events.onLibraryChanged(function () {
  if (_libraryChangedTimer) clearTimeout(_libraryChangedTimer)
  _libraryChangedTimer = setTimeout(function () {
    _libraryChangedTimer = null
    for (const def of shelfDefs.value) _fetchShelf(def, { silent: true })
    // 新しいフォルダが増えたら、列の設定のフォルダの候補にも出す（T230）
    _loadFolderList()
    if (shelfViewId.value) _doShelfViewFetch({ silent: true })
    if (searchQuery.value) _doSearch(_buildSearchParams(skinTextQuery.value, skinFilters.value), { silent: true })
  }, 400)
}).catch(function () {})

// ── ステータスバーの件数（T168） ─────────────────────────────────
// ホームはシェルフを何本も並べるので「件数」に決まった意味が無く、出さない（<media-provider> の自動の件数は
// 動画の総数で、表示と合わない）。一覧が 1 つになる検索結果と「すべて見る」の間だけ、その件数を出す。
// 表示の優先順はテンプレートと同じ（検索結果 → すべて見る → シェルフ）。読み込み中は出さない
watch(function () {
  if (searchQuery.value) return searchLoading.value || searchCounting.value ? null : searchTotal.value
  if (shelfViewId.value) return shelfViewLoading.value || shelfViewCounting.value ? null : shelfViewTotal.value
  return null
}, function (n) {
  api.ui.setItemCount(n).catch(function () {})
}, { immediate: true })
