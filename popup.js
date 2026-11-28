const X = globalThis.IGReelExtract;
const $ = (id) => document.getElementById(id);
const COLUMNS = ['url', 'code', 'username', 'taken_at', 'views', 'views_text', 'likes', 'comments', 'duration', 'caption', 'first_seen'];

let profile = null;
let allReels = [];

function selected() {
  const list = profile && $('onlyProfile').checked
    ? allReels.filter((r) => X.belongsTo(r, profile))
    : allReels;
  return [...list].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

function toTxt(list) { return list.map((r) => r.url).join('\n') + (list.length ? '\n' : ''); }

function toCsv(list) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [COLUMNS.join(','), ...list.map((r) => COLUMNS.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

function toJson(list) {
  return JSON.stringify(list.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, r[c] ?? null]))), null, 2);
}

function fileBase() {
  const d = new Date().toISOString().slice(0, 10);
  return profile && $('onlyProfile').checked ? `${profile}_reels_${d}` : `reels_${d}`;
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function status(msg) {
  $('status').textContent = msg;
  clearTimeout(status.t);
  status.t = setTimeout(() => { $('status').textContent = ''; }, 3000);
}

function render() {
  const list = selected();
  $('count').textContent = list.length;
  $('countLabel').textContent = list.length === 1 ? 'reel' : 'reels';
  const withViews = list.filter((r) => typeof r.views === 'number').length;
  $('metrics').textContent = list.length ? `${withViews} of ${list.length} have view/like/comment counts` : 'Open Instagram and scroll a profile’s Reels tab.';
}

async function load() {
  const { reels = {} } = await chrome.storage.local.get('reels');
  allReels = Object.values(reels);
  render();
}

async function init() {
  let tab = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab && tab.url ? new URL(tab.url) : null;
    if (url && url.hostname === 'www.instagram.com') profile = X.profileFromPath(url.pathname);
    else tab = null;
  } catch { tab = null; }

  // Ask the page to rescan right now. No answer means the extension isn't
  // running in this tab, which happens when the tab was open before install.
  if (tab) {
    chrome.tabs.sendMessage(tab.id, { type: 'igrh-scan' }).then(load).catch(() => {
      $('warn').textContent = 'The extension isn’t running in this tab yet. Reload the page (Cmd+R), then scroll again.';
      $('warn').hidden = false;
    });
  }
  if (profile) {
    $('profile').textContent = '@' + profile;
    $('filterRow').hidden = false;
  }
  $('onlyProfile').addEventListener('change', render);

  $('copy').onclick = async () => {
    const list = selected();
    await navigator.clipboard.writeText(toTxt(list));
    status(`Copied ${list.length} links`);
  };
  $('copyCsv').onclick = async () => {
    await navigator.clipboard.writeText(toCsv(selected()));
    status('Copied CSV');
  };
  $('txt').onclick = () => download(`${fileBase()}.txt`, toTxt(selected()), 'text/plain');
  $('csv').onclick = () => download(`${fileBase()}.csv`, toCsv(selected()), 'text/csv');
  $('json').onclick = () => download(`${fileBase()}.json`, toJson(selected()), 'application/json');

  let armed = false;
  $('clear').onclick = async () => {
    if (!armed) {
      armed = true;
      $('clear').textContent = 'Click again to confirm';
      setTimeout(() => { armed = false; $('clear').textContent = 'Clear all collected'; }, 3000);
      return;
    }
    await chrome.storage.local.remove(['reels', 'nextSeq']);
    armed = false;
    $('clear').textContent = 'Clear all collected';
    status('Cleared');
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'reels' in changes) load();
  });
  load();
}

init();
