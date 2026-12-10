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
| "▶ Play" / ⓘ in the hero | Play / open the details |
| Gear in the hero | Choose what the hero shows |
| "View all ›" next to a row name | Show every item in that row as a grid |
| Reload / gear / remove icons on a row | Reload the row / set up the row / remove the row |
| Drag ⠿ on a row header up or down | Change the order of the rows (the ↑ / ↓ keys also work, Esc cancels, and the order is saved) |
| "Add row" at the bottom | Add a row (up to 50) |
| Search bar | Show search results ("← Back" goes back) |
| Right-click a card or the hero | Show the app's context menu |
| Hover over a video card | Previews (plays a few seconds without sound) or cycles the contact sheet, following the app setting (General → Display → Hover preview) |
| ☰ button | Show or hide the icon rail |

Search results and "View all" show everything that matches (for "View all", you can lower this with the row's "View all" limit). Items are loaded as you scroll, so it opens quickly even with tens of thousands of items. The header row ("← Back") stays at the top while you scroll.

In the detail window, double-click the preview to play. The contact sheet shows all frames in one row. Click a frame to show it in the preview, and double-click it to play from that time. Thumbnail options (regenerate, pick while playing, choose an image) are in the context menu of the preview. Click outside the window to close it.

## Settings

Change these under Settings → Skin → Cinema.

| Setting | What it controls | Default |
|---|---|---|
| Color theme | `theater` / `amber` / `neon` | `theater` |
| Thumbnail size | The size of cards in rows and grids (S / M / L) | M |
| Max items per row | The upper limit you can set for the item count of a row on the home screen (1–1000). It does not apply to search results or "View all", which show everything that matches | 200 |
| Open details with a single click on a thumbnail | A single click opens the details. Double-click no longer plays | On |
| Zoom on hover | Enlarges a card when you hover over it | On |
| Sites to show even without a duration | This skin shows videos and web bookmarks whose duration is known. For sites that do not report a duration (such as title pages on streaming services), list parts of their URLs, separated by commas | `netflix.com, primevideo.com, amazon.co.jp/gp/video/, anime.nicovideo.jp, twitch.tv, tiktok.com` |

Each row and the hero have their own settings, opened with their gear icon:

- Row: Row name, Sort by (Date added, Play count, Last played, File name, Rating, Random), Descending / Ascending, Number of items, "View all" limit (blank shows everything)
- Hero: Preview videos (muted, on by default; plays the video shown from its thumbnail position, for the seconds between switches plus one when switching automatically, otherwise 5 seconds (looping by default; turn off "Loop the preview" to play once and go back to the picture); in the details, 5 seconds loop from the thumbnail position, or from the contact sheet frame you pick; videos that cannot be played in the list stay as pictures), Switch images automatically (paused while the details are open), Seconds between switches, Display order (Date added: the number of items by import date, newest or oldest first, shown in turn. Random: each switch picks one item at random from everything that matches the filters, never the same one twice in a row; ◀ goes back to the ones shown before). Large thumbnails are made in the background before the hero switches
- Both: filter groups. Each group can narrow by Type, Tags, Rating, Source, Folder, Import date, Text, and filters added by Extensions. Items that match any group are shown in the list's sort order, up to the item count. You can also pick a folder that only holds subfolders; everything under it is shown

## Good to know

- The first rows are "Recently added" and "Most played". You can change or remove them.
- With no filter groups, the hero shows recently added items.
- Rows and hero settings are saved by this skin.
- The status bar shows a count only while search results or "View all" are open.
- In search results and "View all", the header lets you change the sort (Date added, Play count, Last played, File name, Rating, Random) and descending / ascending. "View all" starts with the list's sort, and changing it there does not change the list. Random has no descending / ascending.
- Search results can be narrowed further with the filter box at the right of the header (same syntax as "View all": `tag:`, `type:`, `rating:` and so on). Changing the search text or filters clears it (0.9.7).
- The tab remembers the "View all" screen you are on (which row, sort, descending / ascending, filter text) and the sort and filter of search results. They come back when you restart the app or reopen the tab from Saved Views. A tab whose search box or filters are filled opens on the search results. The open detail, the scroll position and the current hero item are not remembered, and a random order is reshuffled (0.9.0. Needs a WhiteCanvas that has the tab view state API; on older ones the skin works but does not remember).

## Source

The source is published as a reference for building skins. Start with `manifest.json`, `skin/layout.html`, and the files in `skin/setup/`.
