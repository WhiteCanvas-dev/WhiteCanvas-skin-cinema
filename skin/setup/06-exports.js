// ── テンプレートへのエクスポート ────────────────────────────────

return {
  // 右クリックメニュー（T158）
  onItemContextMenu,
  // ヒーロー
  nextHero, prevHero, openHero,
  heroItems, heroLoading, heroEmpty, heroCurrentItem, openHeroSettings,
  // ヒーローのプレビュー（T292）
  heroPreviewOn, heroPreviewSeconds, heroPreviewLoop,
  // 詳細の大きな画像のプレビュー（T292）
  detailPreviewOn, detailPreviewStart,
  onHeroClick, onHeroDblClick,
  showDetail, toggleDetail, onShelfCardClick, onShelfCardDblClick,
  heroDetail, loadHeroDetail,
  // L サイズ（裏で作ってから出す。T269）
  largeThumbUrl,
  // コンタクトシート（横一列）
  csFrames, csSelectedUrl,
  openCsFrame, onPreviewDblClick,
  // シェルフ
  shelfDefs, shelfItems, shelfLoading,
  addShelf, removeShelf, refreshShelf,
  // 列の並び替え（T240）
  shelfDrag, onShelfGripPointerDown, onShelfGripKeydown, shelfDropMark,
  // シェルフ設定モーダル（ヒーロー設定モーダルと共用）
  editingId, editingDraft, editingIsHero,
  openShelfSettings, closeShelfSettings, saveShelfSettings,
  // フィルターグループ
  groupActiveFilters, groupFolderInput, groupShowPicker, groupFolderFocus,
  addFilterGroup, removeFilterGroup, addGroupFilter, removeGroupFilter,
  selectGroupFolder, getAvailableGroupFilters, metaFilterLabel, metaFilterMode, metaFilterOptions,
  // タグオートコンプリート
  groupTagInput, groupTagFocus, tagSuggestions,
  onGroupTagInput, onGroupTagFocus, selectGroupTag, removeGroupTag,
  // グループ件数
  groupItemCounts,
  // ソース・フォルダ一覧（フィルター用）
  sourceList, folderList, folderSuggestions,
  // スクロール
  shelfScrolled, shelfAtEnd, shelfOffsets,
  scrollShelfLeft, scrollShelfRight,
  startShelfDrag, doShelfDrag, endShelfDrag,
  // 検索
  searchQuery, searchRefine, onSearchRefineUpdate, searchResults, searchTotal, searchCounting, searchLoading, searchOrder, searchSort, searchAvailableTypes,
  toggleSearchOrder, setSearchSort, clearSearch, VIEW_SORT_OPTIONS,
  // シェルフ全件表示
  shelfViewId, shelfViewLabel, shelfViewItems, shelfViewTotal, shelfViewCounting, shelfViewLoading, shelfViewOrder, shelfViewSort,
  shelfViewFilter, shelfViewAvailableTypes, onShelfViewFilterUpdate, backFromShelfView,
  openShelfView, closeShelfView, toggleShelfViewOrder, setShelfViewSort,
  // 仮想スクロール (05-virtual-scroll.js)
  vs_cols, vs_colW, vs_rowH, vs_startIdx, vs_endIdx,
  vs_searchTotalH, vs_searchDisplayItems,
  vs_shelfViewTotalH, vs_shelfViewDisplayItems,
  vsItemLeft, vsItemTop, vsTotalH,
  // ユーティリティ
  formatDuration, formatDurationJa, formatDate, thumbVersion,
  onCardFocusIn, onCardFocusOut,
  onCardEnter, onCardLeave,
  navOverlapLeft, navOverlapRight,
}
