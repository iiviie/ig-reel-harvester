# IG Reel Harvester

A small Chrome extension that collects Instagram reel links while you scroll, so you can feed them to [yt-dlp](https://github.com/yt-dlp/yt-dlp). It doesn't scroll or click for you. You open a profile and scroll, and it records every reel that loads.

It also records metrics when Instagram sends them: plays, likes, comments, post date, caption, duration.

## Install

1. Clone or download this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this folder.

It also works in Edge, Brave and Arc, since they're all Chromium-based.

## Use

1. Open a profile's Reels tab, for example `https://www.instagram.com/<username>/reels/`.
2. Scroll to the bottom. A counter in the bottom-right corner shows how many reels it has collected.
3. Click the extension icon and choose one of these:
   - **Copy links** or **links.txt**: one URL per line, ready for yt-dlp.
   - **reels.csv** / **reels.json** / **Copy CSV**: links with metrics.
4. **Clear all collected** wipes everything it has stored.

Collected reels are saved in the extension's storage, so reloading the page or closing the tab doesn't lose them. When the tab is on a profile, the popup shows only that profile's reels by default. Untick the box to export everything.

### Feeding yt-dlp

```bash
yt-dlp -a natgeo_reels_2026-11-29.txt --cookies-from-browser chrome
```

## How it works

| Source | What it gives |
| --- | --- |
| Instagram's own API / GraphQL responses (read by `injected.js`, which wraps `fetch` and `XMLHttpRequest` in the page) | link, username, plays, likes, comments, date, caption, duration |
| JSON embedded in the page on first load | same as above, for the first batch of reels |
| Reel links on the page (`content.js`) | link, plus the view count shown on the tile (`views_text`) as a fallback |

All three are merged by the reel's shortcode. The extension makes no requests of its own; it only reads what Instagram already loads.

### Output fields

`url, code, username, taken_at, views, views_text, likes, comments, duration, caption, first_seen`

- `views` is Instagram's `play_count`. When that's missing it falls back to `ig_play_count`, `view_count` and the other view-count fields.
- `views_text` is the label on the grid tile, for example `12.3K`.
- `likes` is empty when the creator has hidden like counts.

## Tests

```bash
node --test test/
```

## Caveats

- Instagram changes its internals often. If the metrics stop showing up, links will usually still be collected from the page.
- You need to be logged in for Instagram to load more than a few reels.
- Use it on content you're allowed to download, and respect Instagram's terms and creators' rights.
