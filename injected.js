// Runs in Instagram's own page world. Wraps fetch and XHR so that every API /
// GraphQL response Instagram loads while you scroll is passed to content.js,
// which pulls the reels (with play/like/comment counts) out of it.
// Kept dependency-free on purpose: Chrome injects a file listed in two
// content_scripts entries only once, so this can't share extract.js.
(() => {
  if (window.__igReelHarvesterHooked) return;
  window.__igReelHarvesterHooked = true;

  const SOURCE = 'ig-reel-harvester';
  const INTERESTING = /\/(api\/v1|graphql|api\/graphql)\b/;
  const HAS_MEDIA = /"(code|shortcode)"\s*:/;

  function handle(text) {
    if (typeof text === 'string' && HAS_MEDIA.test(text)) {
      window.postMessage({ source: SOURCE, type: 'raw', text }, location.origin);
    }
  }

  function urlOf(input) {
    try {
      if (typeof input === 'string') return input;
      if (input instanceof URL) return input.href;
      if (input && typeof input.url === 'string') return input.url;
    } catch { /* ignore */ }
    return '';
  }

  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const p = origFetch.apply(this, args);
    try {
      if (INTERESTING.test(urlOf(args[0]))) {
        p.then((res) => res.clone().text()).then(handle).catch(() => {});
      }
    } catch { /* never break the page */ }
    return p;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__igrhUrl = String(url || '');
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (INTERESTING.test(this.__igrhUrl || '')) {
      this.addEventListener('load', () => {
        try {
          if (this.responseType === '' || this.responseType === 'text') handle(this.responseText);
          else if (this.responseType === 'json' && this.response) handle(JSON.stringify(this.response));
        } catch { /* ignore */ }
      });
    }
    return origSend.apply(this, args);
  };
})();
