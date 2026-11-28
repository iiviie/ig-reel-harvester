// Content-script world. Gathers reels from three places and saves them to
// chrome.storage.local:
//   1. API responses (posted by injected.js) -> links + metrics
//   2. JSON preloaded into the page's <script> tags on first load
//   3. Reel links visible in the DOM (fallback; also grabs the view count shown on the tile)
(() => {
  const SOURCE = 'ig-reel-harvester';
  const X = globalThis.IGReelExtract;
  const LINK_RE = /^\/(?:([A-Za-z0-9._]+)\/)?reels?\/([A-Za-z0-9_-]{6,})(?:\/|$|\?)/;
  const COUNT_RE = /^\d[\d.,]*\s?[KMB]?$/i;

  const pending = new Map();   // code -> record waiting to be saved
  const known = new Map();     // code -> what we already sent (to skip no-op updates)
  let flushTimer = null;
  let flushChain = Promise.resolve();
  let alive = true;

  function queue(rec) {
    if (!rec || !rec.code) return;
    const prev = known.get(rec.code);
    const merged = X.mergeRecords(prev, rec);
    if (prev && JSON.stringify(prev) === JSON.stringify(merged)) return;
    known.set(rec.code, merged);
    pending.set(rec.code, X.mergeRecords(pending.get(rec.code), rec));
    if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flushChain = flushChain.then(flush); }, 500);
  }

  async function flush() {
    if (!pending.size || !alive) return;
    const batch = [...pending.values()];
    pending.clear();
    try {
      const { reels = {}, nextSeq = 1 } = await chrome.storage.local.get(['reels', 'nextSeq']);
      let seq = nextSeq;
      const now = new Date().toISOString();
      for (const r of batch) {
        const prev = reels[r.code];
        reels[r.code] = X.mergeRecords(prev, r);
        if (!prev) Object.assign(reels[r.code], { seq: seq++, first_seen: now });
      }
      await chrome.storage.local.set({ reels, nextSeq: seq });
    } catch (e) {
      // "Extension context invalidated" after reloading the extension: stop quietly.
      alive = false;
    }
  }

  // 1. API responses from injected.js
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== SOURCE) return;
    if (ev.data.type === 'raw' && typeof ev.data.text === 'string') {
      safe('api', () => {
        const owner = X.profileFromPath(location.pathname);
        for (const r of X.parseResponseText(ev.data.text)) queue({ ...r, page_owner: owner });
      });
    }
  });

  // 2. Preloaded JSON in <script type="application/json">
  function scanScripts() {
    const owner = X.profileFromPath(location.pathname);
    document.querySelectorAll('script[type="application/json"]').forEach((s) => {
      if (s.__igrhDone) return;
      s.__igrhDone = true;
      const text = s.textContent || '';
      if (!/"(code|shortcode)"/.test(text)) return;
      for (const r of X.parseResponseText(text)) queue({ ...r, page_owner: owner });
    });
  }

  // 3. Reel links in the DOM
  function tileViews(a) {
    for (const el of a.querySelectorAll('span')) {
      const t = (el.textContent || '').trim();
      if (el.children.length === 0 && COUNT_RE.test(t)) return t;
    }
    return null;
  }

  function scanDom() {
    const owner = X.profileFromPath(location.pathname);
    document.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"]').forEach((a) => {
      // a.pathname works for both relative and absolute hrefs.
      if (a.hostname && a.hostname !== location.hostname && !/(^|\.)instagram\.com$/.test(a.hostname)) return;
      const m = (a.pathname || '').match(LINK_RE);
      if (!m) return;
      const code = m[2];
      queue({
        code,
        url: X.reelUrl(code),
        username: m[1] ? m[1].toLowerCase() : null,
        page_owner: owner,
        views_text: tileViews(a),
      });
    });
  }

  let scanScheduled = false;
  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(() => { scanScheduled = false; safe('scripts', scanScripts); safe('links', scanDom); }, 300);
  }

  // On-page counter so you can see it working while you scroll.
  let badgeText = null;
  async function updateBadge() {
    if (!badgeText || !alive) return;
    try {
      const { reels = {} } = await chrome.storage.local.get('reels');
      const user = X.profileFromPath(location.pathname);
      const all = Object.values(reels);
      const mine = user ? all.filter((r) => X.belongsTo(r, user)).length : all.length;
      badgeText.textContent = user ? `${mine} reels from @${user}` : `${all.length} reels collected`;
    } catch { alive = false; }
  }

  function mountBadge() {
    if (document.getElementById('igrh-badge-host')) return;
    const host = document.createElement('div');
    host.id = 'igrh-badge-host';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        .b { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
             font: 600 13px/1 system-ui, sans-serif; color: #fff; background: rgba(20,20,20,.88);
             padding: 9px 12px; border-radius: 999px; box-shadow: 0 2px 10px rgba(0,0,0,.3);
             pointer-events: none; }
      </style>
      <div class="b">\u{1F3AC} <span id="t">…</span></div>`;
    badgeText = shadow.getElementById('t');
    document.documentElement.appendChild(host);
    updateBadge();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.reels) return;
    if (!changes.reels.newValue) known.clear(); // cleared from the popup
    updateBadge();
  });

  // The popup pings this when it opens: rescan now, save immediately, and
  // confirm the script is running in this tab.
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'igrh-scan') return;
    safe('scan', () => { scanScripts(); scanDom(); });
    clearTimeout(flushTimer);
    flushTimer = null;
    flushChain = flushChain.then(flush);
    flushChain.then(() => sendResponse({ ok: true, seen: known.size }));
    return true;
  });

  function safe(label, fn) {
    try { fn(); } catch (e) { console.warn('[IG Reel Harvester]', label, e); }
  }

  let lastPath = location.pathname;
  function start() {
    // Each step is independent, so one failing doesn't stop the others.
    safe('badge', mountBadge);
    safe('scripts', scanScripts);
    safe('links', scanDom);
    safe('observer', () => {
      new MutationObserver(() => {
        if (location.pathname !== lastPath) { lastPath = location.pathname; updateBadge(); }
        scheduleScan();
      }).observe(document.documentElement, { childList: true, subtree: true });
    });
    window.addEventListener('scroll', scheduleScan, { passive: true, capture: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
