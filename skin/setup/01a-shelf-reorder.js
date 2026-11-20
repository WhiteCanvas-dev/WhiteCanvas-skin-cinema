// ── 列の並び替え（T240） ────────────────────────────────────────
// 列の見出しのつまみ（⠿）を上下にドラッグすると、列の順が変わる。順は shelfDefs の配列の順そのもので、
// 離したときに _saveDefs() で保存する（次に開いても同じ順）。いちばん上のヒーローは対象外。
// 押してすぐ動かさないと始めない（つまみを押しただけで列が揺れないように）。
// 差し込む位置は、ほかの列の上下の中点で決める（列の高さはカードの大きさで変わるので、行の数では数えない）。
// つまみにフォーカスがあるときは ↑ / ↓ キーでも 1 つずつ動かす（マウスを使わない操作のため）

const shelfDrag = ref(null)   // { id, startY, y, active, index }。index は差し込む位置（0〜列の数）
let _shelfScrollVel = 0
let _shelfScrollRaf = null

function onShelfGripPointerDown(def, e) {
  if (e.button !== 0 || shelfDrag.value || shelfDefs.value.length < 2) return
  e.preventDefault()
  shelfDrag.value = { id: def.id, startY: e.clientY, y: e.clientY, active: false, index: null }
  document.addEventListener('pointermove', _onShelfDragMove, true)
  document.addEventListener('pointerup', _onShelfDragUp, true)
  document.addEventListener('pointercancel', _onShelfDragCancel, true)
  document.addEventListener('keydown', _onShelfDragKey, true)
}

function _endShelfDragListeners() {
  document.removeEventListener('pointermove', _onShelfDragMove, true)
  document.removeEventListener('pointerup', _onShelfDragUp, true)
  document.removeEventListener('pointercancel', _onShelfDragCancel, true)
  document.removeEventListener('keydown', _onShelfDragKey, true)
  _shelfScrollVel = 0
}

function _onShelfDragMove(e) {
  const d = shelfDrag.value
  if (!d) return
  if (!d.active) {
    if (Math.abs(e.clientY - d.startY) < 6) return
    d.active = true
  }
  d.y = e.clientY
  d.index = _shelfDropIndex(e.clientY)
  _shelfAutoScroll(e.clientY)
  e.preventDefault()
}

function _onShelfDragUp() {
  const d = shelfDrag.value
  _endShelfDragListeners()
  shelfDrag.value = null
  if (!d || !d.active || d.index == null) return
  moveShelf(d.id, d.index)
}

function _onShelfDragCancel() {
  _endShelfDragListeners()
  shelfDrag.value = null
}

// Esc でドラッグを取り消す（順は変えない）。ほかの Esc の処理（モーダルを閉じるなど）には渡さない
function _onShelfDragKey(e) {
  if (e.key !== 'Escape') return
  e.preventDefault()
  e.stopImmediatePropagation()
  _onShelfDragCancel()
}

// clientY の位置に落としたときの差し込む位置。列の上半分なら前・下半分なら後ろ
function _shelfDropIndex(clientY) {
  const els = document.querySelectorAll('.cinema-shelf[data-shelf-id]')
  let index = els.length
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect()
    if (clientY < r.top + r.height / 2) { index = i; break }
  }
  return index
}

// 縦の一覧の上端・下端の近くでは、ゆっくりスクロールする（画面に入らない位置へも運べるように）
function _shelfAutoScroll(clientY) {
  const sc = document.querySelector('.cinema-shelf-list')
  if (!sc) return
  const r = sc.getBoundingClientRect()
  _shelfScrollVel = clientY < r.top + 60 ? -14 : clientY > r.bottom - 60 ? 14 : 0
  if (!_shelfScrollVel || _shelfScrollRaf) return
  const step = function () {
    const d = shelfDrag.value
    if (!_shelfScrollVel || !d) { _shelfScrollRaf = null; return }
    sc.scrollTop += _shelfScrollVel
    // スクロールで列が動くので、差し込む位置も取り直す
    d.index = _shelfDropIndex(d.y)
    _shelfScrollRaf = requestAnimationFrame(step)
  }
  _shelfScrollRaf = requestAnimationFrame(step)
}

// 差し込む位置 index（並べ替える前の並びで数える）へ id の列を動かして保存する。
// 自分の前後に落としたときは並びが変わらないので、保存もしない
async function moveShelf(id, index) {
  const list = shelfDefs.value
  const from = list.findIndex(function (d) { return d.id === id })
  if (from < 0) return
  const to = index > from ? index - 1 : index
  if (to === from || to < 0 || to >= list.length) return
  const next = list.slice()
  const moved = next.splice(from, 1)[0]
  next.splice(to, 0, moved)
  shelfDefs.value = next
  await _saveDefs()
}

// つまみにフォーカスがあるときの ↑ / ↓。動かしたあともつまみにフォーカスを残す（続けて押せるように）
function onShelfGripKeydown(def, e) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  e.preventDefault()
  const from = shelfDefs.value.findIndex(function (d) { return d.id === def.id })
  if (from < 0) return
  const index = e.key === 'ArrowUp' ? from - 1 : from + 2
  if (index < 0 || index > shelfDefs.value.length) return
  // setup には nextTick が渡されないので、描き直しを待つのは次のフレームで行う
  moveShelf(def.id, index).then(function () {
    requestAnimationFrame(function () {
      const grip = document.querySelector('.cinema-shelf[data-shelf-id="' + CSS.escape(def.id) + '"] .cinema-shelf__grip')
      if (grip) grip.focus()
    })
  })
}

// 差し込む線を出す列: index の列の上に線を引く（末尾なら最後の列の下）。自分の前後は並びが変わらないので出さない
function shelfDropMark(def) {
  const d = shelfDrag.value
  if (!d || !d.active || d.index == null) return null
  const list = shelfDefs.value
  const from = list.findIndex(function (x) { return x.id === d.id })
  if (d.index === from || d.index === from + 1) return null
  const i = list.findIndex(function (x) { return x.id === def.id })
  if (i === d.index) return 'before'
  if (d.index === list.length && i === list.length - 1) return 'after'
  return null
}
