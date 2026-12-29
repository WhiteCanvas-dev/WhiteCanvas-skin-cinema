// ── シェルフ定義のデフォルト値 ─────────────────────────────────

// 列名はユーザーが変えられるデータとして保存されるので、作ったときの表示言語の名前で保存する
// （あとで表示言語を変えても、保存済みの列名はそのまま）
const DEFAULT_SHELVES = [
  { id: 'recently_added',  label: api.i18n.t('cinema.shelf.recentlyAdded'), sort: 'imported',   order: 'desc', limit: 60, mediaType: 'has_video' },
  { id: 'most_watched',    label: api.i18n.t('cinema.shelf.mostWatched'),   sort: 'view_count', order: 'desc', limit: 60, mediaType: 'has_video' },
]
const STORAGE_KEY         = 'shelves_v1'
const sourceList          = ref([])
const folderList         = ref([])
const groupActiveFilters = ref([])  // Array<string[]>: 各グループのアクティブフィルターキー
const groupFolderInput   = ref([])  // Array<string>: 各グループのフォルダ表示テキスト
const groupShowPicker    = ref([])  // Array<boolean>: 各グループのフィルターピッカー表示状態
const groupFolderFocus   = ref(-1) // フォーカス中のグループインデックス（-1=非表示）
const groupTagInput      = ref([])  // Array<string>: 各グループのタグ入力テキスト
const groupTagFocus      = ref(-1) // タグ入力フォーカス中のグループ（-1=非表示）
const tagSuggestions     = ref([])  // { name, media_count }[]
const _allTags           = ref([])  // 全タグキャッシュ（設定を開く時に一度だけ取得）
let _tagSuggestTimer     = null
const groupItemCounts    = ref([])  // Array<number | null>: null = 集計中
let _countTimer          = null

// Extension が宣言した検索フィルタートークン一覧（author:, site:, eval: 等）。
// ハードコードせず api.search.availableFilters() から動的に取得するため、
// 新しい Extension が追加されてもこのファイルの変更は不要。
const availableMetaFilters = ref([])
async function _loadAvailableMetaFilters() {
  availableMetaFilters.value = await api.search.availableFilters().catch(() => [])
}
// Extension のフィルターに入れられる値の候補（T346。トークン → [{ value, label }]）。
// 絞り込みは値が一致したものだけに当たるので、打たせずに選ばせる（以前は自由入力だけで、サイト名を正確に打たないと当たらなかった）。
// 候補が 20 件以上あるトークン（投稿者など。本体は保存してある値を 20 件までしか返さない）は、入力欄 + 候補にする
const META_VALUES_SELECT_MAX = 20
const metaFilterValues = ref({})
async function _loadMetaFilterValues(token) {
  if (!token || metaFilterValues.value[token]) return
  // 前の版の本体には無い口。無ければ自由入力のまま
  if (typeof api.search.filterValues !== 'function') return
  const list = await api.search.filterValues(token).catch(() => [])
  metaFilterValues.value = { ...metaFilterValues.value, [token]: Array.isArray(list) ? list : [] }
}
function _loadMetaFilterValuesFor(filterGroups) {
  // 開くたびに取り直す（Extension を入れた・ブックマークを足した、で候補が変わる）
  metaFilterValues.value = {}
  for (const g of (filterGroups || [])) for (const mf of (g.metaFilters || [])) _loadMetaFilterValues(mf.token)
}
// 行の出し方: 'select'（候補から選ぶ）/ 'datalist'（入力欄 + 候補）/ 'text'（候補なし）
function metaFilterMode(token) {
  const n = (metaFilterValues.value[token] || []).length
  return n === 0 ? 'text' : n < META_VALUES_SELECT_MAX ? 'select' : 'datalist'
}
// 選ぶ欄の項目。保存してある値が候補に無くても（Extension を外したなど）、消さずに出す
function metaFilterOptions(mf) {
  const list = metaFilterValues.value[mf.token] || []
  return mf.value && !list.some(o => o.value === mf.value) ? [{ value: mf.value, label: mf.value }, ...list] : list
}
function metaFilterLabel(token) {
  const m = (availableMetaFilters.value || []).find(x => x.token === token)
  return m ? api.i18n.t('cinema.filter.metaLabel', { label: m.label, ext: m.extensionName }) : token
}

// フィルターのグループ 1 つを api.media.search の絞り込みの形にする（列・ヒーロー・設定の件数で共用）。
// 列とヒーローは、これの配列を filterGroups で渡して 1 回で引く（T230）
function _groupFilter(g) {
  const f = {}
  if (g.mediaType === 'web_bookmark') { f.mediaType = 'web_bookmark'; f.hasDuration = true }
  else if (g.mediaType)              f.mediaType = g.mediaType
  if (g.tags?.length)      f.tags      = g.tags
  if (g.ratingMin != null) f.ratingMin = g.ratingMin
  if (g.ratingMax != null) f.ratingMax = g.ratingMax
  if (g.libraryId)         f.libraryId = g.libraryId
  if (g.folder)            f.folder    = g.folder
  if (g.text)              f.text      = g.text
  if (g.date)              f.date      = g.date
  if (g.metaFilters?.length) f.metaFilters = g.metaFilters
  return f
}

// フォルダの候補。api.source.folderList() は直下にファイルを持つフォルダだけを返すので、サブフォルダしか持たない
// 中間のフォルダ（D:\movie\Test など）が無く、列の設定で選べなかった。祖先をたどって足りない分を補う（T230。folder-tree と同じ）。
// storagePath は末尾が relPath と一致するので、その手前をソースの接頭辞として使う。補ったフォルダの count は 0（直下のファイル数）
function _withAncestorFolders(list) {
  const out = []
  const seen = new Set()
  const key = (libraryId, relPath) => libraryId + '\u0000' + relPath.toLowerCase()
  for (const f of list) seen.add(key(f.libraryId, f.relPath))
  for (const f of list) {
    out.push(f)
    const prefix = f.storagePath.slice(0, f.storagePath.length - f.relPath.length)
    let rel = f.relPath
    for (;;) {
      const idx = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'))
      if (idx <= 0) break
      rel = rel.slice(0, idx)
      const k = key(f.libraryId, rel)
      if (seen.has(k)) break
      seen.add(k)
      const nameIdx = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'))
      out.push({
        libraryId: f.libraryId, sourceName: f.sourceName,
        name: nameIdx >= 0 ? rel.slice(nameIdx + 1) : rel,
        relPath: rel, storagePath: prefix + rel,
        depth: rel.split(/[\/\\]/).length - 1, count: 0,
      })
    }
  }
  // ソースごとにパスの順（親が子の前）。候補の並びが入力のたびに揺れないように
  return out.sort((a, b) => (a.sourceName === b.sourceName
    ? a.relPath.localeCompare(b.relPath)
    : String(a.sourceName).localeCompare(String(b.sourceName))))
}
// 列に保存するフォルダの値。"<ソースの ID>:<パス>"（空白は %20）にすると、コアがフォルダの境目で引く（folder-tree の folder: と同じ）。
// 以前はパスだけを保存していて、頭が一致するもの（LIKE 'パス%'）で引くので、movie\Test を選ぶと movie\Test2 も入った。
// 保存済みのパスだけの値も、コアはそのまま受け付ける
function _folderValue(f) {
  return f.libraryId + ':' + f.storagePath.replace(/ /g, '%20')
}
function _loadFolderList() {
  return api.source.folderList().then(list => { folderList.value = _withAncestorFolders(list || []) }).catch(console.error)
}

// ── L サイズのサムネイル（ヒーロー・詳細） ──────────────────────
// ?size=l は、L が無いと本体が窓のスレッドでその場で作る（動画は ffmpeg）。作り終わるまで窓全体が止まり、
// ヒーローの自動切替で次々に読むと固まって見えた（T269）。先に api.thumb.ensureLarge で裏で作り、
// できたものだけ ?size=l で読む。作れなかったもの・作っている途中のものは通常の大きさ（S）を出す
const _largeReady = reactive(new Map())  // media_id → true（作れた）/ false（作れなかった）
const _largePending = new Map()          // media_id → 作っている Promise
function _ensureLarge(mediaId) {
  if (!mediaId) return Promise.resolve(false)
  if (_largeReady.has(mediaId)) return Promise.resolve(_largeReady.get(mediaId))
  if (_largePending.has(mediaId)) return _largePending.get(mediaId)
  const p = api.thumb.ensureLarge(mediaId)
    .then(ok => !!ok)
    .catch(() => false)
    .then(ok => { _largeReady.set(mediaId, ok); _largePending.delete(mediaId); return ok })
  _largePending.set(mediaId, p)
  return p
}
// 作り直したら作り直したものを読む（S と L は一緒に作り直されるので、L の「できた」も消す）
api.events.onThumbGenerated(function(mediaId) {
  _largeReady.delete(mediaId)
}).catch(function() {})
// 大きく見せる所の画像の URL。L ができていれば L、まだ・作れなければ S
function largeThumbUrl(mediaId) {
  if (!mediaId) return ''
  const v = thumbVersion(mediaId)
  return _largeReady.get(mediaId) === true
    ? 'http://thumb.localhost/media/' + mediaId + '?size=l&v=' + v
    : 'http://thumb.localhost/media/' + mediaId + '?v=' + v
}
// L を待つのはこの時間まで。過ぎたら S のまま切り替え、L ができたら差し替わる（動画の L は数秒〜30 秒かかることがある）
const _LARGE_WAIT_MS = 1500
function _ensureLargeWithin(mediaId) {
  return Promise.race([_ensureLarge(mediaId), new Promise(r => setTimeout(r, _LARGE_WAIT_MS))])
}

// ── ヒーローセクション ──────────────────────────────────────────

const HERO_STORAGE_KEY = 'hero_config_v1'
const heroConfig = reactive({
  filterGroups: [],
  autoRotate: false,
  rotateIntervalSec: 8,
  // 出ている動画を無音でプレビューする（T292。既定はオン）。自動切替がオンなら切り替えまでの秒数ぶん、オフなら 5 秒をくり返す
  playPreview: true,
  // 自動切替がオフのとき、5 秒のプレビューをくり返すか（T294。既定はくり返す）。くり返さないなら 1 回流して絵に戻る
  previewLoop: true,
  maxItems: 200,
  // 表示順:
  //   'sequential' = 追加日順。取り込み日の itemOrderDir（'desc' 新しい順 / 'asc' 古い順）の先頭からアイテム数ぶんを順に出す
  //   'random'     = ランダム。進むたびにフィルターに合うもの全体から 1 つを無作為に選ぶ（直前と同じものは選ばない。
  //                  アイテム数は使わない。T269。以前はアイテム数ぶんを先に選んで順に出していた）
  // 以前の 'shuffled' は読み込み時に 'random' に読み替える（_normalizeHeroConfig）
  order: 'sequential',
  itemOrderDir: 'desc',
})

// 追加日順: 候補の束。ランダム: これまでに出したものの履歴（戻るで前に出したものへ戻れるように）
const heroItems   = ref([])
const heroLoading = ref(false)
// ヒーローの条件に合うものが 0 件だった（T346）。枠ごと消すと設定のボタンも消えて、条件を直せなくなるので、
// 「合うものがありません」と設定のボタンを出す。読み込む前は出さない（起動の直後に一瞬出るのを避ける）
const heroEmpty = ref(false)
const heroPos     = ref(0)
let _heroTimer = null
let _heroSwitchToken = 0          // 切り替えの途中で次の切り替えが来たら、前のものは捨てる
let _heroRandomNext = null        // ランダムで次に出すもの（先に選んで L を作っておく）
const _HERO_HISTORY_MAX = 50

const heroCurrentItem = computed(function() {
  const n = heroItems.value.length
  if (n === 0) return null
  return heroItems.value[((heroPos.value % n) + n) % n]
})

function _heroGroups() {
  return (heroConfig.filterGroups || []).map(_groupFilter)
}

// ランダムで 1 つ選ぶ。exceptId（今出しているもの）と同じものは選ばない。2 件引けばどちらかは違う
async function _pickRandomHero(exceptId) {
  const groups = _heroGroups()
  const params = { sort: 'random', limit: 2 }
  if (groups.length > 0) params.filterGroups = groups
  const res = await _mediaSearch(params).catch(() => [])
  return (res || []).find(x => x.media_id !== exceptId) || null
}

function _prefetchHeroNext() {
  if (heroConfig.order === 'random') {
    const cur = heroCurrentItem.value
    _pickRandomHero(cur && cur.media_id).then(item => {
      _heroRandomNext = item
      if (item) _ensureLarge(item.media_id)
    })
  } else {
    const n = heroItems.value.length
    if (n > 1) _ensureLarge(heroItems.value[(heroPos.value + 1) % n].media_id)
  }
}

// 次に出すものの位置を決め（resolve）、その L を待ってから切り替える。待っている間に次の切り替えが来たら捨てる
async function _switchHero(resolve) {
  const token = ++_heroSwitchToken
  _stopHeroTimer()
  const pos = await resolve()
  if (token !== _heroSwitchToken) return
  if (pos == null) { _startHeroTimer(); return }
  const item = heroItems.value[pos]
  if (item) await _ensureLargeWithin(item.media_id)
  if (token !== _heroSwitchToken) return
  heroPos.value = pos
  _startHeroTimer()
  _prefetchHeroNext()
}

function nextHero() {
  _switchHero(async function() {
    const n = heroItems.value.length
    if (heroConfig.order !== 'random') return n > 1 ? (heroPos.value + 1) % n : null
    // ランダム: 戻ったあとなら履歴を進む。いちばん新しい所なら新しく選ぶ
    if (heroPos.value < n - 1) return heroPos.value + 1
    const cur = heroCurrentItem.value
    let item = _heroRandomNext
    _heroRandomNext = null
    if (!item || (cur && item.media_id === cur.media_id)) item = await _pickRandomHero(cur && cur.media_id)
    if (!item) return null
    const list = [...heroItems.value, item]
    const drop = Math.max(0, list.length - _HERO_HISTORY_MAX)
    heroItems.value = list.slice(drop)
    return heroItems.value.length - 1
  })
}
function prevHero() {
  _switchHero(async function() {
    const n = heroItems.value.length
    if (n <= 1) return null
    // ランダムは履歴を戻る（いちばん古い所より前へは戻らない）。追加日順は候補を輪のように回る
    if (heroConfig.order === 'random') return heroPos.value > 0 ? heroPos.value - 1 : null
    return (heroPos.value - 1 + n) % n
  })
}

// ヒーローのプレビュー（T292）。流すか・何秒流すか。詳細を開いている間は流さない（詳細の下で動き続けないように）
const heroPreviewOn = computed(() => heroConfig.playPreview && !showDetail.value)
// 自動切替がオンなら切り替えまでの秒数 + 1 秒（その間に次へ移る）、オフなら 5 秒（ユーザーと決めた）。
// + 1 秒: 切り替えまでの時間はヒーローが切り替わり終えてから測るが、プレビューは動画が出るまで遅れて始まるので、
// 同じ長さだと切り替わる前に頭へ戻って見えた（T294）
const heroPreviewSeconds = computed(() => heroConfig.autoRotate
  ? Math.min(120, Math.max(2, heroConfig.rotateIntervalSec || 8)) + 1
  : 5)
// くり返すか。自動切替がオンなら次へ移るのでくり返してよい（流し終える前に切り替わる）。オフなら設定に従う（T294）
const heroPreviewLoop = computed(() => heroConfig.autoRotate || heroConfig.previewLoop)

function _stopHeroTimer() {
  if (_heroTimer) { clearTimeout(_heroTimer); _heroTimer = null }
}
// 自動切替は、切り替え終わってから次の時間を測る（setInterval だと、L を待っている間に次が積み重なる）
function _startHeroTimer() {
  _stopHeroTimer()
  if (!heroConfig.autoRotate) return
  const sec = Math.min(120, Math.max(2, heroConfig.rotateIntervalSec || 8))
  _heroTimer = setTimeout(function() {
    _heroTimer = null
    // 詳細を開いている間は切り替えない（閉じたら測り直す。下の showDetail の watch）
    if (showDetail.value) return
    nextHero()
  }, sec * 1000)
}

async function _loadHeroConfig() {
  const raw = await api.storage.get(HERO_STORAGE_KEY).catch(() => null)
  if (raw) {
    try { Object.assign(heroConfig, JSON.parse(raw)) } catch (e) { /* 無視 */ }
  }
  _normalizeHeroConfig(heroConfig)
}
// 表示順と並び順を今の値に揃える（以前の 'shuffled' / 'random' はどちらも 'random' に）
function _normalizeHeroConfig(c) {
  // 以前の版で保存した設定には無いので、無ければオン（ユーザーと決めた既定）
  c.playPreview = c.playPreview !== false
  c.previewLoop = c.previewLoop !== false
  c.order = (c.order === 'random' || c.order === 'shuffled') ? 'random' : 'sequential'
  c.itemOrderDir = c.itemOrderDir === 'asc' ? 'asc' : 'desc'
}
async function _saveHeroConfig() {
  await api.storage.set(HERO_STORAGE_KEY, JSON.stringify(heroConfig))
}

async function _fetchHeroPool() {
  const token = ++_heroSwitchToken
  _stopHeroTimer()
  _heroRandomNext = null
  heroLoading.value = true
  let items = []
  try {
    if (heroConfig.order === 'random') {
      const first = await _pickRandomHero(null)
      items = first ? [first] : []
    } else {
      const groups = _heroGroups()
      const limit = Math.min(200, Math.max(1, heroConfig.maxItems || 200))
      const params = { sort: 'imported', order: heroConfig.itemOrderDir === 'asc' ? 'asc' : 'desc', limit: limit }
      if (groups.length > 0) params.filterGroups = groups
      items = (await _mediaSearch(params)) || []
    }
    if (items[0]) await _ensureLargeWithin(items[0].media_id)
  } catch (e) {
    console.error('hero fetch error:', e)
    items = []
  }
  if (token !== _heroSwitchToken) return
  heroItems.value = items
  heroPos.value = 0
  heroLoading.value = false
  heroEmpty.value = items.length === 0
  _startHeroTimer()
  _prefetchHeroNext()
}

async function openHero(mediaId, items) {
  await api.media.open(mediaId, items).catch(console.error)
}

// ヒーロー画像のクリック/ダブルクリック: シェルフカードと同じ挙動。
// 「シングルクリックで詳細を開く」が有効な間は、click/dblclick の遅延判定を
// 挟まず（即座に反応させるため）ダブルクリック再生の方を無効化して共存させる。
function onHeroClick() {
  const item = heroCurrentItem.value
  if (!item) return
  if (!skinSettings.shelf_click_opens_detail) return
  loadHeroDetail(item.media_id, item.media_type, item.thumb_status, item)
  toggleDetail()
}
function onHeroDblClick() {
  if (skinSettings.shelf_click_opens_detail) return
  const item = heroCurrentItem.value
  if (!item) return
  openHero(item.media_id, heroItems.value)
}

// 詳細モーダル
const showDetail = ref(false)
// 詳細を開いている間はヒーローの自動切替を止め、閉じたら切り替えまでの時間を始めから測り直す（ユーザーから。T292）
watch(showDetail, function(open) {
  if (open) _stopHeroTimer()
  else _startHeroTimer()
})
const heroDetail = reactive({ mediaId: null, loading: false, importedAt: null, mtime: null, filename: null, mediaType: null, width: null, height: null, duration_ms: null, rating: null })

// rating がコア側（MetadataPanel 等）で編集された場合に詳細モーダルの表示へ即時反映する
api.events.onMediaRatingChanged(function(payload) {
  if (payload && payload.mediaId === heroDetail.mediaId) {
    heroDetail.rating = payload.rating
  }
}).catch(function() {})

// ── コンタクトシート（詳細パネル内 水平ストリップ） ─────────────

const csFrames      = ref([])
const csSelectedUrl = ref(null)
let   _csUnlisten   = null

// コマの位置（秒）。timeSec（1 秒より細かい。T271）があればそれ、古い Extension のコマは表示用の timestamp から
function _frameSec(frame) {
  if (typeof frame.timeSec === 'number') return frame.timeSec
  var parts = String(frame.timestamp || '').split(':').map(Number)
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return 0
}

function openCsFrame(frame) {
  if (!heroDetail.mediaId) return
  // 拡張子ごとに決めたアプリがあればそのアプリで、無ければ内蔵ビューアーで、コマの位置から開く（デフォルト表示の右パネルと同じ）
  api.media.open(heroDetail.mediaId, undefined, _frameSec(frame)).catch(console.error)
}

// 詳細の大きな画像のプレビュー（T292）。ヒーローと同じ設定に従い、無音で 5 秒をくり返す（ユーザーと決めた）。
// 開いた直後はサムネイルの位置から（null）、シートのコマを選んだらその位置から
const detailPreviewOn = computed(() => heroConfig.playPreview)
const detailPreviewStart = computed(() => {
  if (!csSelectedUrl.value) return null
  var frame = csFrames.value.find(function(f) { return f.url === csSelectedUrl.value })
  return frame ? _frameSec(frame) : null
})

// プレビューのダブルクリック: コンタクトシートのフレームを選択中ならその時間から、
// サムネイル表示中なら最初から再生する
function onPreviewDblClick() {
  if (!heroDetail.mediaId) return
  if (csSelectedUrl.value) {
    var frame = csFrames.value.find(function(f) { return f.url === csSelectedUrl.value })
    if (frame) {
      openCsFrame(frame)
      return
    }
  }
  openHero(heroDetail.mediaId)
}

function toggleDetail() {
  showDetail.value = !showDetail.value
}

// Esc で、手前に出しているもの（棚の設定 → 詳細）を閉じる。入力欄の中の Esc は、その欄の取り消しに使う
document.addEventListener('keydown', function(e) {
  if (e.key !== 'Escape' || e.defaultPrevented) return
  if (e.target instanceof Element && e.target.closest('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select')) return
  if (editingDraft.value) closeShelfSettings()
  else if (showDetail.value) toggleDetail()
  else return
  e.preventDefault()
})

// シェルフカードのシングルクリック: 設定 ON の場合のみ詳細モーダルを開く
function onShelfCardClick(item) {
  if (!skinSettings.shelf_click_opens_detail) return
  loadHeroDetail(item.media_id, item.media_type, item.thumb_status, item)
  toggleDetail()
}
function onShelfCardDblClick(mediaId, items) {
  if (skinSettings.shelf_click_opens_detail) return
  openHero(mediaId, items)
}

async function loadHeroDetail(mediaId, mediaType, thumbStatus, item) {
  heroDetail.mediaId    = mediaId
  heroDetail.loading    = true
  // プレビューは L で見せる。裏で作り、できるまでは S（largeThumbUrl）
  _ensureLarge(mediaId)

  // CS リセット & リスナー再登録
  csFrames.value      = []
  csSelectedUrl.value = null
  if (_csUnlisten) { _csUnlisten(); _csUnlisten = null }
  if (mediaId) {
    api.events.onContactSheetUpdate(function(payload) {
      if (payload && payload.mediaId === heroDetail.mediaId) {
        csFrames.value   = payload.frames || []
      }
    }).then(function(unlisten) {
      _csUnlisten = unlisten
      api.hooks.notifyMediaFocused(mediaId).catch(function() {})
    }).catch(function() {})
  }
  heroDetail.importedAt = null
  heroDetail.mtime      = null
  heroDetail.filename   = item?.filename ?? null
  heroDetail.mediaType  = item?.media_type ?? mediaType
  heroDetail.width      = item?.width ?? null
  heroDetail.height     = item?.height ?? null
  heroDetail.duration_ms = item?.duration_ms ?? null
  heroDetail.rating     = null

  // web_bookmark はローカルファイルがないためサムネが未生成の場合は source_url から再取得する
  if (mediaType === 'web_bookmark' && thumbStatus !== 'generated') {
    await api.thumb.regenerateSingle(mediaId).catch(console.error)
  }

  const meta = await api.media.getMetadata(mediaId).catch(() => null)
  heroDetail.importedAt = meta?.imported_at ?? null
  heroDetail.mtime      = meta?.mtime ?? null
  heroDetail.rating     = meta?.rating ?? null
  heroDetail.loading    = false
}

// ── シェルフ管理 ────────────────────────────────────────────────

const shelfDefs  = ref([])
const shelfItems = reactive({})
const shelfLoading = reactive({})

// 列の定義を保存から読めたか（読めずに既定の列を出しているときは false。05a-view-state.js が見る。T329）
let _defsLoadedOk = false
async function _loadDefs() {
  let failed = false
  const raw = await api.storage.get(STORAGE_KEY).catch(() => { failed = true; return null })
  shelfDefs.value = raw ? JSON.parse(raw) : [...DEFAULT_SHELVES]
  _defsLoadedOk = !failed
}

async function _saveDefs() {
  await api.storage.set(STORAGE_KEY, JSON.stringify(shelfDefs.value))
}

// opts.silent: ライブラリの変化で取り直すとき（T167）。「読み込み中」を出さず今の列を出したまま差し替え、
// 失敗しても今の列を消さない
async function _fetchShelf(def, opts) {
  const silent = !!(opts && opts.silent)
  if (!silent) shelfLoading[def.id] = true
  try {
    const baseFilter = { sort: def.sort, order: def.order, limit: def.limit || 60 }
    // filterGroups があればグループ検索、なければ旧フラットフィルターを1グループとして扱う
    const groups = def.filterGroups?.length
      ? def.filterGroups
      : (def.mediaType || def.folder || def.folders?.length || def.libraryId || def.tags?.length || def.text || def.date
          ? [{ mediaType: def.mediaType, folder: def.folder ?? def.folders?.[0],
               libraryId: def.libraryId, tags: def.tags, text: def.text, date: def.date,
               ratingMin: def.ratingMin, ratingMax: def.ratingMax }]
          : [])
    // グループは filterGroups で渡し、どれかに当てはまるものを 1 回の検索でまとめて並べて表示数で切る（T230。
    // 以前はグループごとに表示数ずつ引いてつないでいたので、2 グループなら最大 2 倍出て、並びもグループの順だった）
    const items = groups.length > 0
      ? await _mediaSearch({ ...baseFilter, filterGroups: groups.map(_groupFilter) })
      : await _mediaSearch(baseFilter)
    shelfItems[def.id] = items || []
  } catch (e) {
    console.error('shelf fetch error:', e)
    if (!silent) shelfItems[def.id] = []
  } finally {
    shelfLoading[def.id] = false
  }
}

// 「長さが無くても表示するサイト」を変えたら、列を読み直す（T346。打っている間は待つ）
let _videoSitesTimer = null
watch(function () { return skinSettings.video_sites }, function () {
  if (_videoSitesTimer) clearTimeout(_videoSitesTimer)
  _videoSitesTimer = setTimeout(function () { _videoSitesTimer = null; loadAllShelves() }, 800)
})

async function loadAllShelves() {
  await _loadDefs()
  for (const def of shelfDefs.value) {
    _fetchShelf(def)
  }
}

async function addShelf() {
  if (shelfDefs.value.length >= 50) return
  const id = 'shelf_' + Date.now()
  const def = { id, label: api.i18n.t('cinema.shelf.newShelf'), sort: 'imported', order: 'desc', limit: 60, mediaType: 'has_video' }
  shelfDefs.value = [...shelfDefs.value, def]
  await _saveDefs()
  await _fetchShelf(def)
}

async function removeShelf(id) {
  shelfDefs.value = shelfDefs.value.filter(d => d.id !== id)
  delete shelfItems[id]
  await _saveDefs()
}

async function refreshShelf(id) {
  const def = shelfDefs.value.find(d => d.id === id)
  if (def) await _fetchShelf(def)
}

// ── シェルフ設定モーダル ────────────────────────────────────────

const editingId    = ref(null)
const editingDraft = ref(null)
const editingIsHero = ref(false) // true の間は editingDraft がヒーロー設定を表す

const FILTER_DEFS = [
  { key: 'mediaType', label: api.i18n.t('cinema.filter.mediaType') },
  { key: 'tags',      label: api.i18n.t('cinema.filter.tags') },
  { key: 'rating',    label: api.i18n.t('cinema.filter.rating') },
  { key: 'source',    label: api.i18n.t('cinema.filter.source') },
  { key: 'folder',    label: api.i18n.t('cinema.filter.folder') },
  { key: 'date',      label: api.i18n.t('cinema.filter.date') },
  { key: 'text',      label: api.i18n.t('cinema.filter.text') },
]

const folderSuggestions = computed(() => {
  const gIdx = groupFolderFocus.value
  if (gIdx < 0) return []
  const q = (groupFolderInput.value[gIdx] ?? '').trim().toLowerCase()
  const all = folderList.value
  if (!q) return all.slice(0, 15)
  // 名前が当たるものを先に、その中では浅いフォルダを先に（15 件で切るので、「Test」と打ったときに Test そのものが
  // 配下のフォルダに押し出されないように。T230）
  const rank = f => (f.name.toLowerCase().includes(q) ? 0 : 1)
  return all
    .filter(f =>
      f.relPath.toLowerCase().includes(q) ||
      f.name.toLowerCase().includes(q) ||
      f.sourceName.toLowerCase().includes(q)
    )
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f) - rank(b.f) || a.f.depth - b.f.depth || a.i - b.i)
    .map(x => x.f)
    .slice(0, 15)
})

function _newGroup() {
  return {
    id:        'g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    mediaType: 'has_video',
    folder:    '',
    libraryId: '',
    tags:      [],
    ratingMin: null,
    ratingMax: null,
    date:      '',
    text:      '',
    metaFilters: [],  // Extension独自トークン（[{token, value}]）
  }
}

function _detectGroupActiveFilters(g) {
  const active = []
  if (g.mediaType && g.mediaType !== 'has_video') active.push('mediaType')
  if (g.tags?.length)                              active.push('tags')
  if (g.ratingMin != null || g.ratingMax != null)  active.push('rating')
  if (g.libraryId)                                 active.push('source')
  if (g.folder)                                    active.push('folder')
  if (g.date)                                      active.push('date')
  if (g.text)                                      active.push('text')
  for (const mf of (g.metaFilters ?? [])) active.push('meta:' + mf.token)
  return active
}

function getAvailableGroupFilters(gIdx) {
  const active = groupActiveFilters.value[gIdx] ?? []
  const fixed = FILTER_DEFS.filter(f => !active.includes(f.key))
  const dynamic = (availableMetaFilters.value || [])
    .filter(m => !active.includes('meta:' + m.token))
    .map(m => ({ key: 'meta:' + m.token, label: api.i18n.t('cinema.filter.metaLabel', { label: m.label, ext: m.extensionName }) }))
  return [...fixed, ...dynamic]
}

function _initGroupState(filterGroups) {
  groupActiveFilters.value = filterGroups.map(g => _detectGroupActiveFilters(g))
  groupFolderInput.value   = filterGroups.map(g => {
    if (!g.folder) return ''
    const match = folderList.value.find(f => f.storagePath === g.folder || _folderValue(f) === g.folder)
    return match ? match.sourceName + ' > ' + match.relPath.replace(/[\/\\]/g, ' > ') : g.folder
  })
  groupShowPicker.value = filterGroups.map(() => false)
  groupFolderFocus.value = -1
  groupTagInput.value   = filterGroups.map(() => '')
  groupTagFocus.value   = -1
  tagSuggestions.value  = []
}

function openShelfSettings(def) {
  editingId.value = def.id
  const draft = JSON.parse(JSON.stringify(def))

  // filterGroups がない場合は旧フラットフィルターからマイグレーション
  if (!draft.filterGroups) {
    const hasOld = draft.mediaType || draft.folder || draft.folders?.length ||
                   draft.libraryId || draft.tags?.length ||
                   draft.ratingMin != null || draft.ratingMax != null || draft.date || draft.text
    if (hasOld) {
      const g = _newGroup()
      if (draft.mediaType) g.mediaType = draft.mediaType
      const firstFolder = draft.folder ?? draft.folders?.[0] ?? ''
      if (firstFolder) g.folder = firstFolder
      if (draft.libraryId) g.libraryId = draft.libraryId
      if (draft.tags?.length) { g.tags = draft.tags }
      if (draft.ratingMin != null) g.ratingMin = draft.ratingMin
      if (draft.ratingMax != null) g.ratingMax = draft.ratingMax
      if (draft.date) g.date = draft.date
      if (draft.text) g.text = draft.text
      draft.filterGroups = [g]
      // folders[] の2つ目以降は別グループに
      for (let i = 1; i < (draft.folders?.length ?? 0); i++) {
        const g2 = _newGroup(); g2.folder = draft.folders[i]
        draft.filterGroups.push(g2)
      }
    } else {
      draft.filterGroups = []
    }
  }

  // 旧フラットフィールドを削除
  ;['mediaType','folder','folders','libraryId','tags','tagsInput','ratingMin','ratingMax','date','text'].forEach(k => delete draft[k])

  editingDraft.value = draft
  _initGroupState(draft.filterGroups)
  _countGroups()
  _loadAvailableMetaFilters()
  _loadMetaFilterValuesFor(draft.filterGroups)
}

// ヒーローの設定モーダルを開く（シェルフ設定モーダルの filterGroups 編集機能を共用する）
function openHeroSettings() {
  editingIsHero.value = true
  editingId.value = '__hero__'
  const draft = JSON.parse(JSON.stringify({
    filterGroups:      heroConfig.filterGroups || [],
    autoRotate:        heroConfig.autoRotate,
    rotateIntervalSec: heroConfig.rotateIntervalSec,
    playPreview:       heroConfig.playPreview,
    previewLoop:       heroConfig.previewLoop,
    maxItems:          heroConfig.maxItems,
    order:             heroConfig.order,
    itemOrderDir:      heroConfig.itemOrderDir,
  }))
  editingDraft.value = draft
  _initGroupState(draft.filterGroups)
  _countGroups()
  _loadAvailableMetaFilters()
  _loadMetaFilterValuesFor(draft.filterGroups)
}

async function _countGroups() {
  const draft = editingDraft.value
  if (!draft?.filterGroups?.length) { groupItemCounts.value = []; return }
  groupItemCounts.value = draft.filterGroups.map(() => null)
  const counts = await Promise.all(draft.filterGroups.map(async (g) => {
    const f = { limit: 9999, ..._groupFilter(g) }
    const items = await _mediaSearch(f).catch(() => [])
    return (items ?? []).length
  }))
  groupItemCounts.value = counts
}

function _scheduleCountGroups() {
  if (_countTimer) clearTimeout(_countTimer)
  _countTimer = setTimeout(_countGroups, 600)
}

function closeShelfSettings() {
  editingId.value          = null
  editingDraft.value       = null
  editingIsHero.value      = false
  groupActiveFilters.value = []
  groupFolderInput.value   = []
  groupShowPicker.value    = []
  groupFolderFocus.value   = -1
  groupTagInput.value      = []
  groupTagFocus.value      = -1
  tagSuggestions.value     = []
  groupItemCounts.value    = []
  if (_countTimer) { clearTimeout(_countTimer); _countTimer = null }
}

function addFilterGroup() {
  const draft = editingDraft.value
  if (!draft) return
  const g = _newGroup()
  draft.filterGroups = [...draft.filterGroups, g]
  groupActiveFilters.value = [...groupActiveFilters.value, []]
  groupFolderInput.value   = [...groupFolderInput.value, '']
  groupShowPicker.value    = [...groupShowPicker.value, false]
  groupTagInput.value      = [...groupTagInput.value, '']
}

function removeFilterGroup(gIdx) {
  const draft = editingDraft.value
  if (!draft) return
  draft.filterGroups       = draft.filterGroups.filter((_, i) => i !== gIdx)
  groupActiveFilters.value = groupActiveFilters.value.filter((_, i) => i !== gIdx)
  groupFolderInput.value   = groupFolderInput.value.filter((_, i) => i !== gIdx)
  groupShowPicker.value    = groupShowPicker.value.filter((_, i) => i !== gIdx)
  groupTagInput.value      = groupTagInput.value.filter((_, i) => i !== gIdx)
  if (groupFolderFocus.value === gIdx) groupFolderFocus.value = -1
  if (groupTagFocus.value   === gIdx) groupTagFocus.value   = -1
}

function addGroupFilter(gIdx, key) {
  const arr = [...groupActiveFilters.value]
  if (!(arr[gIdx] ?? []).includes(key)) arr[gIdx] = [...(arr[gIdx] ?? []), key]
  groupActiveFilters.value = arr
  const sp = [...groupShowPicker.value]; sp[gIdx] = false
  groupShowPicker.value = sp

  if (key.startsWith('meta:')) {
    const token = key.slice(5)
    const draft = editingDraft.value
    const g = draft?.filterGroups[gIdx]
    if (g && !(g.metaFilters ?? []).some(mf => mf.token === token)) {
      g.metaFilters = [...(g.metaFilters ?? []), { token, value: '' }]
    }
    _loadMetaFilterValues(token)
  }
}

function removeGroupFilter(gIdx, key) {
  const arr = [...groupActiveFilters.value]
  arr[gIdx] = (arr[gIdx] ?? []).filter(k => k !== key)
  groupActiveFilters.value = arr
  const draft = editingDraft.value
  if (!draft) return
  const g = draft.filterGroups[gIdx]
  if (!g) return
  if (key.startsWith('meta:')) {
    const token = key.slice(5)
    g.metaFilters = (g.metaFilters ?? []).filter(mf => mf.token !== token)
    return
  }
  switch (key) {
    case 'mediaType': g.mediaType = 'has_video'; break
    case 'tags':      g.tags = []
                      const ti = [...groupTagInput.value]; ti[gIdx] = ''
                      groupTagInput.value = ti; break
    case 'rating':    g.ratingMin = null; g.ratingMax = null; break
    case 'source':    g.libraryId = ''; break
    case 'folder':    g.folder = ''
                      const fi = [...groupFolderInput.value]; fi[gIdx] = ''
                      groupFolderInput.value = fi; break
    case 'date':      g.date = ''; break
    case 'text':      g.text = ''; break
  }
}

function selectGroupFolder(f, gIdx) {
  const draft = editingDraft.value
  if (!draft) return
  draft.filterGroups[gIdx].folder = _folderValue(f)
  const fi = [...groupFolderInput.value]
  fi[gIdx] = f.sourceName + ' > ' + f.relPath.replace(/[\/\\]/g, ' > ')
  groupFolderInput.value = fi
  groupFolderFocus.value = -1
}

function _filterTagSuggestions(query) {
  const q = query.trim().toLowerCase()
  const all = _allTags.value
  const filtered = q
    ? all.filter(t => t.name.toLowerCase().includes(q))
    : all
  tagSuggestions.value = filtered
    .sort((a, b) => (b.media_count ?? 0) - (a.media_count ?? 0))
    .slice(0, 50)
}

function onGroupTagInput(gIdx, val) {
  const ti = [...groupTagInput.value]; ti[gIdx] = val
  groupTagInput.value = ti
  if (_tagSuggestTimer) clearTimeout(_tagSuggestTimer)
  _tagSuggestTimer = setTimeout(() => _filterTagSuggestions(val), 150)
}

async function onGroupTagFocus(gIdx) {
  groupTagFocus.value = gIdx
  // 初回フォーカス時に全タグを一括取得してキャッシュ
  if (!_allTags.value.length) {
    _allTags.value = await api.tags.list().catch(() => []) ?? []
  }
  _filterTagSuggestions(groupTagInput.value[gIdx] ?? '')
  // v-if で DOM が描画されるのを待ってからフォーカス
  setTimeout(() => {
    document.querySelector('.cinema-tag-inline-input')?.focus()
  }, 0)
}

function selectGroupTag(name, gIdx) {
  const draft = editingDraft.value
  if (!draft) return
  const g = draft.filterGroups[gIdx]
  if (!g || g.tags.includes(name)) return
  g.tags = [...g.tags, name]
  const ti = [...groupTagInput.value]; ti[gIdx] = ''
  groupTagInput.value = ti
  tagSuggestions.value = []
  groupTagFocus.value = -1
}

function removeGroupTag(name, gIdx) {
  const draft = editingDraft.value
  if (!draft) return
  const g = draft.filterGroups[gIdx]
  if (!g) return
  g.tags = g.tags.filter(t => t !== name)
}

async function saveShelfSettings() {
  if (editingIsHero.value) {
    const updated = JSON.parse(JSON.stringify(editingDraft.value))
    updated.filterGroups = (updated.filterGroups || []).map(g => {
      delete g.tagsInput
      return g
    })
    heroConfig.filterGroups      = updated.filterGroups
    heroConfig.autoRotate        = !!updated.autoRotate
    heroConfig.rotateIntervalSec = Math.min(120, Math.max(2, updated.rotateIntervalSec || 8))
    heroConfig.playPreview       = updated.playPreview !== false
    heroConfig.previewLoop       = updated.previewLoop !== false
    heroConfig.maxItems          = Math.min(200, Math.max(1, updated.maxItems || 200))
    heroConfig.order             = updated.order
    heroConfig.itemOrderDir      = updated.itemOrderDir
    _normalizeHeroConfig(heroConfig)
    await _saveHeroConfig()
    await _fetchHeroPool()
    closeShelfSettings()
    return
  }

  const idx = shelfDefs.value.findIndex(d => d.id === editingId.value)
  if (idx < 0) { closeShelfSettings(); return }
  const updated = JSON.parse(JSON.stringify(editingDraft.value))
  // 各グループを清書
  updated.filterGroups = updated.filterGroups.map(g => {
    delete g.tagsInput  // 旧形式の互換性維持のため削除
    return g
  })
  // すべて見るの上限: 空欄・0 以下は上限なし（null で保存）
  const viewAll = Number(updated.viewAllLimit)
  updated.viewAllLimit = updated.viewAllLimit !== '' && Number.isFinite(viewAll) && viewAll > 0 ? Math.floor(viewAll) : null
  const maxItems = Math.min(1000, Math.max(1, skinSettings.shelf_max_items ?? 200))
  updated.limit = Math.min(maxItems, Math.max(1, updated.limit || 60))
  shelfDefs.value = [...shelfDefs.value.slice(0, idx), updated, ...shelfDefs.value.slice(idx + 1)]
  await _saveDefs()
  await _fetchShelf(updated)
  closeShelfSettings()
}

// ── シェルフ水平スクロール ──────────────────────────────────────

const shelfScrolled = reactive({})
const shelfAtEnd    = reactive({})
const shelfOffsets  = reactive({})

function _getMaxOffset(id) {
  const cards = document.querySelector(`[data-skin-active] [data-shelf-id="${id}"] .cinema-shelf__cards`)
  const row   = document.querySelector(`[data-skin-active] [data-shelf-id="${id}"] .cinema-shelf__row`)
  if (!cards || !row) return 0
  return Math.max(0, cards.offsetWidth - (row.clientWidth - 48))
}

function _setOffset(id, newOffset) {
  const max     = _getMaxOffset(id)
  const clamped = Math.max(0, Math.min(newOffset, max))
  shelfOffsets[id]  = clamped
  shelfScrolled[id] = clamped > 0
  shelfAtEnd[id]    = clamped >= max - 1
}

function _animateOffset(id, target) {
  const start     = shelfOffsets[id] || 0
  const max       = _getMaxOffset(id)
  const end       = Math.max(0, Math.min(target, max))
  const duration  = 380
  const startTime = performance.now()
  function step(now) {
    const t      = Math.min((now - startTime) / duration, 1)
    const eased  = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t
    _setOffset(id, start + (end - start) * eased)
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function scrollShelfLeft(id)  { _animateOffset(id, (shelfOffsets[id] || 0) - 660) }
function scrollShelfRight(id) { _animateOffset(id, (shelfOffsets[id] || 0) + 660) }

// ドラッグスクロール（慣性付き）
let _drag = {}

function startShelfDrag(id, e) {
  if (!_drag[id]) _drag[id] = {}
  const s = _drag[id]
  if (s.rafId) { cancelAnimationFrame(s.rafId); s.rafId = null }
  s.dragging     = true
  s.captureSet   = false
  s.startX       = e.clientX
  s.startOffset  = shelfOffsets[id] || 0
  s.velHistory   = []
}
function doShelfDrag(id, e) {
  const s = _drag[id]
  if (!s || !s.dragging) return
  const deltaX = e.clientX - s.startX
  if (!s.captureSet && Math.abs(deltaX) > 5) {
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.classList.add('is-shelf-dragging')
    s.captureSet = true
  }
  if (!s.captureSet) return
  _setOffset(id, s.startOffset - deltaX)
  s.velHistory.push({ t: performance.now(), x: e.clientX })
  s.velHistory = s.velHistory.filter(p => performance.now() - p.t < 100)
}
function endShelfDrag(id, e) {
  const s = _drag[id]
  if (!s || !s.dragging) return
  s.dragging = false
  e.currentTarget.classList.remove('is-shelf-dragging')
  const now    = performance.now()
  const recent = (s.velHistory || []).filter(p => now - p.t < 80)
  if (recent.length < 2) return
  const dt = recent[recent.length - 1].t - recent[0].t
  if (dt === 0) return
  const pointerVps = (recent[recent.length - 1].x - recent[0].x) / dt
  if (Math.abs(pointerVps) < 0.05) return
  let velocity = -pointerVps * 16
  velocity = Math.max(-60, Math.min(60, velocity))
  const decay = 0.92
  function animate() {
    velocity *= decay
    if (Math.abs(velocity) < 0.5) { s.rafId = null; return }
    const before = shelfOffsets[id] || 0
    _setOffset(id, before + velocity)
    if ((shelfOffsets[id] || 0) === before) { s.rafId = null; return }
    s.rafId = requestAnimationFrame(animate)
  }
  s.rafId = requestAnimationFrame(animate)
}


// ── 初期化 ─────────────────────────────────────────────────────
// 列の定義を読み終えるのを待てるように取っておく（預けた「すべて見る」を戻すときに使う。T329）
const _shelvesLoaded = loadAllShelves()
_loadHeroConfig().then(_fetchHeroPool)
api.source.list().then(list => { sourceList.value = list }).catch(console.error)
_loadFolderList()
_loadAvailableMetaFilters()

// 設定モーダルが開いている間、フィルター変更で件数を自動更新（600ms デバウンス）
watch(editingDraft, (draft) => {
  if (!draft) return
  _scheduleCountGroups()
}, { deep: true })

// 右クリックでコアのメニュー（コア項目 + Extension 項目）を iframe の外側に出す（T158）。
// 座標は iframe 内の clientX / clientY のままでよい（コアが iframe の位置を足す）
function onItemContextMenu(item, e) {
  if (!item) return
  api.ui.showContextMenu({ mediaId: item.media_id, x: e.clientX, y: e.clientY }).catch(console.error)
}
