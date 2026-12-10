// ── 戻る / 進む（T361。本体の api.nav） ─────────────────────────────
// 「すべて見る」を 1 つのページとして履歴に積む（ホーム ⇄ すべて見る）。検索の結果・詳細のモーダルは積まない
// （検索は本体の検索欄・ピルが持ち、詳細はページの上に重なるものなので）。
// 値: { v: 1, shelf: <列の ID> } / ホームは null
// 戻る / 進むで描き直す間（_navApplying）は積まない（積むと「進む」が消える）
const _NAV_VERSION = 1
// この口が無い本体（T361 より前）でも動かす（戻る / 進むが効かないだけ）
const _navApi = api.nav && typeof api.nav.push === 'function' ? api.nav : null
let _navApplying = false

function _navPushShelf(def) {
  if (!_navApi || _navApplying || !def) return
  _navApi.push({ v: _NAV_VERSION, shelf: def.id }).catch(function () {})
}

// 見出しの「← 戻る」: 履歴があれば戻る（戻る / 進むと同じ動き）。無ければ（起動し直した直後など）ホームへ
function backFromShelfView() {
  if (!_navApi) { closeShelfView(); return }
  _navApi.back().then(function (moved) { if (!moved) closeShelfView() }).catch(function () { closeShelfView() })
}

if (_navApi) {
  _navApi.onChange(async function (state) {
    _navApplying = true
    try {
      const id = state && state.v === _NAV_VERSION ? state.shelf : null
      // 列が消されていたらホームを出す
      const def = id ? shelfDefs.value.find(function (d) { return d.id === id }) : null
      if (def) { if (shelfViewId.value !== def.id) await openShelfView(def) }
      else if (shelfViewId.value) closeShelfView()
    } finally {
      _navApplying = false
    }
  }).catch(function () {})
}
