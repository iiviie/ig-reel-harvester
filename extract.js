// Shared parsing helpers. Loaded twice: once in the page's own JS world (to read
// Instagram's API responses) and once in the extension's content-script world.
(function (root) {
  const CODE_RE = /^[A-Za-z0-9_-]{6,}$/;

  // Path segments that are Instagram pages, not usernames.
  const RESERVED = new Set([
    'reel', 'reels', 'p', 'tv', 'explore', 'stories', 'direct', 'accounts',
    'about', 'legal', 'developer', 'web', 'api', 'graphql', 'challenge', 'emails',
  ]);

  function num(...vals) {
    for (const v of vals) if (typeof v === 'number' && Number.isFinite(v)) return v;
    return null;
  }

  function reelUrl(code) {
    return `https://www.instagram.com/reel/${code}/`;
  }

  // Turn one Instagram media object (REST v1 or GraphQL shape) into a record.
  // Returns null for anything that isn't a video/reel.
  function mediaToRecord(m) {
    if (!m || typeof m !== 'object') return null;
    const code = typeof m.code === 'string' ? m.code
      : typeof m.shortcode === 'string' ? m.shortcode : null;
    if (!code || !CODE_RE.test(code)) return null;

    const isVideo = m.media_type === 2 || m.is_video === true || m.product_type === 'clips'
      || Array.isArray(m.video_versions) || typeof m.video_url === 'string';
    if (!isVideo) return null;

    const caption = (m.caption && typeof m.caption === 'object' ? m.caption.text : null)
      ?? m.edge_media_to_caption?.edges?.[0]?.node?.text ?? null;
    const ts = num(m.taken_at, m.taken_at_timestamp);
    const hidden = m.like_and_view_counts_disabled === true;

    return {
      code,
      url: reelUrl(code),
      username: m.user?.username ?? m.owner?.username ?? null,
      caption: typeof caption === 'string' ? caption : null,
      taken_at: ts ? new Date(ts * 1000).toISOString() : null,
      views: num(m.play_count, m.ig_play_count, m.view_count, m.video_play_count, m.video_view_count),
      likes: hidden ? null : num(m.like_count, m.edge_liked_by?.count, m.edge_media_preview_like?.count),
      comments: num(m.comment_count, m.edge_media_to_comment?.count),
      duration: num(m.video_duration),
      product_type: typeof m.product_type === 'string' ? m.product_type : null,
    };
  }

  // Walk any JSON value and collect every reel-like media object in it.
  function collect(value, out = new Map(), depth = 0, seen = new Set()) {
    if (!value || typeof value !== 'object' || depth > 60 || seen.has(value)) return out;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const v of value) collect(v, out, depth + 1, seen);
      return out;
    }
    const rec = mediaToRecord(value);
    if (rec) out.set(rec.code, mergeRecords(out.get(rec.code), rec));
    for (const k in value) {
      const v = value[k];
      if (v && typeof v === 'object') collect(v, out, depth + 1, seen);
    }
    return out;
  }

  // Parse a raw response body. Handles the `for (;;);` guard and
  // newline-delimited JSON (GraphQL streamed/deferred responses).
  function parseResponseText(text) {
    if (typeof text !== 'string' || text.length < 2) return [];
    const body = text.replace(/^\s*for\s*\(;;\);/, '');
    const out = new Map();
    try {
      collect(JSON.parse(body), out);
    } catch {
      for (const line of body.split('\n')) {
        const t = line.trim();
        if (!t.startsWith('{')) continue;
        try { collect(JSON.parse(t), out); } catch { /* not JSON */ }
      }
    }
    return [...out.values()];
  }

  // Newer non-null values win; first_seen / seq are kept from the older record.
  function mergeRecords(prev, next) {
    if (!prev) return { ...next };
    const merged = { ...prev };
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === undefined || v === '') continue;
      if (k === 'first_seen' || k === 'seq') continue;
      if (k === 'views_text' && prev.views_text) continue;
      merged[k] = v;
    }
    return merged;
  }

  // "/natgeo/reels/" -> "natgeo"; "/reel/abc/" -> null
  function profileFromPath(pathname) {
    const seg = (pathname || '').split('/').filter(Boolean)[0];
    if (!seg || RESERVED.has(seg.toLowerCase())) return null;
    return /^[A-Za-z0-9._]{1,30}$/.test(seg) ? seg.toLowerCase() : null;
  }

  function belongsTo(rec, user) {
    if (!user) return true;
    const u = (rec.username || '').toLowerCase();
    if (u) return u === user;
    return (rec.page_owner || '').toLowerCase() === user;
  }

  const api = { mediaToRecord, collect, parseResponseText, mergeRecords, profileFromPath, belongsTo, reelUrl };
  root.IGReelExtract = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
