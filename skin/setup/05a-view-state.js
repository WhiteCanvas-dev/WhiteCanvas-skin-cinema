// ── 画面の状態をタブに預ける・戻す（T329） ────────────────────────
// 「すべて見る」の画面（どの列か・並び・向き・絞り込みの文字）と、検索結果の並び・向きは、このスキンの変数にしか無い。
// 本体のタブに預けておくと、保存したビュー（Saved Views）で開き直したとき・アプリを起動し直したときに返してもらえる。
// 検索欄の文字とピルは本体のタブが覚えているので、ここでは預けない。
//
// 預ける値: { v: 1, shelfView: { id, sort, order, filter } | null, search: { sort, order, refine? } }（refine は T364 の検索結果の絞り込み）
//   v は版の番号。読めない値・知らない版は捨てて、最初の画面を出す（保存したビューは長く残るので、古い値が届く）
// 預けないもの: 詳細を開いた状態・スクロールの位置・ヒーローの今の 1 枚・ランダムの並びの種（開き直すと混ぜ直す）

const _VIEW_STATE_VERSION = 1
// この口が無い本体（T329 より前）でも、スキンそのものは動かす（預けないだけ）
const _tabApi = api.tab && typeof api.tab.getViewState === 'function' ? api.tab : null

function _isViewSort(v)  { return VIEW_SORT_OPTIONS.some(function (o) { return o.value === v }) }
function _isViewOrder(v) { return v === 'asc' || v === 'desc' }

// 今の画面を表す値。覚えるものが無ければ（最初の画面・検索結果の並びも既定のまま）null
function _currentViewState() {
  const shelfView = shelfViewId.value
    ? { id: shelfViewId.value, sort: shelfViewSort.value, order: shelfViewOrder.value, filter: shelfViewFilter.value }
    : null
  const searchIsDefault = searchSort.value === 'imported' && searchOrder.value === 'desc' && !searchRefine.value
  if (!shelfView && searchIsDefault) return null
  const search = { sort: searchSort.value, order: searchOrder.value }
  if (searchRefine.value) search.refine = searchRefine.value
  return { v: _VIEW_STATE_VERSION, shelfView: shelfView, search: search }
}

// 少し待ってまとめて預ける（絞り込みの欄は 1 文字ごとに変わる。預けるたびに本体はタブを保存する）
let _saveViewStateTimer = null
function _saveViewState() {
  if (!_tabApi) return
  if (_saveViewStateTimer) clearTimeout(_saveViewStateTimer)
  _saveViewStateTimer = setTimeout(function () {
    _saveViewStateTimer = null
    // 預けられなくても画面は動かす（大きすぎる値は本体が断る。絞り込みの文字が極端に長いときだけ）
    _tabApi.setViewState(_currentViewState()).catch(function (e) { console.warn('[skin-cinema] 画面の状態を預けられませんでした:', e) })
  }, 300)
}

;(async function () {
  let saved = null
  if (_tabApi) {
    try { saved = await _tabApi.getViewState() } catch (_) { saved = null }
  }
  if (!saved || typeof saved !== 'object' || saved.v !== _VIEW_STATE_VERSION) saved = null

  // 検索結果の並び・向きを先に戻してから、開いた時点の検索欄・ピルで検索する（検索を 2 回走らせない）
  const search = saved && saved.search && typeof saved.search === 'object' ? saved.search : null
  if (search && _isViewSort(search.sort))   searchSort.value  = search.sort
  if (search && _isViewOrder(search.order)) searchOrder.value = search.order
  if (search && typeof search.refine === 'string') searchRefine.value = search.refine
  _syncSearch()

  // 「すべて見る」。列の定義を読み終えてから探す。列がもう無ければ（消した・別の環境）最初の画面のまま
  const sv = saved && saved.shelfView && typeof saved.shelfView === 'object' ? saved.shelfView : null
  // 列の定義を読めなかったせいで戻せなかったときは、預けた値を残す（次に開いたときに戻せる。消すのは列が本当に無いときだけ）
  let keepSaved = false
  if (sv && typeof sv.id === 'string') {
    await _shelvesLoaded.catch(function () {})
    const def = shelfDefs.value.find(function (d) { return d.id === sv.id })
    if (!def && !_defsLoadedOk) keepSaved = true
    // 待っている間に利用者が別の「すべて見る」を開いていたら、そちらを残す
    if (def && !shelfViewId.value) {
      await openShelfView(def, {
        sort:   _isViewSort(sv.sort)   ? sv.sort  : null,
        order:  _isViewOrder(sv.order) ? sv.order : null,
        filter: typeof sv.filter === 'string' ? sv.filter : '',
      })
    }
  }

  // 戻し終えてから見張る（戻している途中の値を預け直さない）。戻せなかった値（列が無いなど）は、ここで今の画面に置き換える
  watch([shelfViewId, shelfViewSort, shelfViewOrder, shelfViewFilter, searchSort, searchOrder, searchRefine], _saveViewState)
  if (saved && !keepSaved && JSON.stringify(saved) !== JSON.stringify(_currentViewState())) _saveViewState()
})()
