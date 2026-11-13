**English** | [日本語](README.ja.md)

# Cinema

A skin for video collections in the style of a streaming service. A large hero image sits at the top, and rows of videos scroll sideways below it. You decide what each row shows.

![A large hero image with rows of videos below it](docs/screenshot.webp)

## What it does

- Shows videos and web bookmarks that have a length
- Shows one item large in the hero area at the top, with play and details buttons
- Lines up videos in rows ("shelves") that you can add, remove, and set up yourself
- Opens a detail window with a preview, contact sheet, rating, tags, and file information
- Searches with the search bar at the top and shows the results in a grid

## Controls

| Input | What happens |
|---|---|
| Double-click a card or the hero | Play in the viewer |
| Hover over a card | Enlarge the card and show play, details, rating, and tags |
| Drag a row / ‹ › at the row edges | Scroll the row sideways |
| ‹ › in the hero | Show the previous or next item |
| "▶ 再生" / ⓘ in the hero | Play / open the details |
| Gear in the hero | Choose what the hero shows |
| "すべて見る ›" next to a row name | Show every item in that row as a grid |
| Reload / gear / remove icons on a row | Reload the row / set up the row / remove the row |
| "列を追加" at the bottom | Add a row (up to 50) |
| Search bar | Show search results ("← 戻る" goes back) |
| Right-click a card or the hero | Show the app's context menu |
| ☰ button | Show or hide the icon rail |

In the detail window, double-click the preview to play. Click a contact sheet frame to show it in the preview, and double-click it to play from that time. The menu on the preview has thumbnail options: fetch it again automatically, choose a scene, or choose an image. Click outside the window to close it.

## Settings

Change these under Settings → Skin → Cinema. The labels are shown in Japanese.

| Setting | What it controls | Default |
|---|---|---|
| Color theme (カラーテーマ) | `theater` / `amber` / `neon` | `theater` |
| Thumbnail size (サムネイルサイズ) | The size of cards in rows and grids (S / M / L) | M |
| Max items per row (シェルフ最大表示件数) | The upper limit you can set for a row's item count (1–1000) | 200 |
| Open details with a single click (サムネのシングルクリックで詳細を開く) | A single click opens the details. Double-click no longer plays | Off |
| Zoom on hover (マウスオーバーでズーム) | Enlarges a card when you hover over it | On |

Each row and the hero have their own settings, opened with their gear icon:

- Row: name, sort order (date added, play count, last played, file name, rating, random), ascending or descending, and number of items
- Hero: switch images automatically, seconds between switches, number of items, and the order to show them
- Both: filter groups. Each group can narrow by type, tag, rating, source, folder, import date, text, and filters added by Extensions. Items that match any group are shown

## Good to know

- The first rows are "Recently added" (最近追加) and "Most played" (再生回数が多い). You can change or remove them.
- With no filter groups, the hero shows recently added items.
- Rows and hero settings are saved by this skin.
- The status bar shows a count only while search results or "すべて見る" are open.
- The skin's screens and settings are in Japanese only for now.

## Source

The source is published as a reference for building skins. Start with `manifest.json`, `skin/layout.html`, and the files in `skin/setup/`.
