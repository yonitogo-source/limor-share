'use strict';
const ADDR = 'limor.addr', CATS = 'limor.cats', PENDING = 'limor.pending';
const DEFAULT_CATS = ['מסעדות ובתי קפה', 'עגלות קפה', 'מקומות לבקר וטיולים', 'מתכונים', 'קניות', 'הופעות וכרטיסים', 'אחר'];
const $ = id => document.getElementById(id);
let saving = false, sendText = '';

/** מקבל רק כתובת פריסה של Apps Script שיש בה מפתח. */
function parseAddress(raw) {
  try {
    const u = new URL(String(raw).trim());
    const k = u.searchParams.get('k');
    if (u.origin !== 'https://script.google.com' || !/^\/(a\/)?macros\/.+\/exec$/.test(u.pathname) || !k) return null;
    return { exec: u.origin + u.pathname, k: k.trim() };
  } catch (e) { return null; }
}

/** באנדרואיד הקישור מגיע בדרך כלל בתוך text, ולפעמים בתוך title. */
function parseShared(p) {
  let link = (p.get('url') || '').trim(), text = (p.get('text') || '').trim(), title = (p.get('title') || '').trim();
  const take = s => {
    const m = s.match(/https?:\/\/\S+/);
    if (!m) return s;
    if (!link) link = m[0];
    return m[0] === link ? s.replace(m[0], '').trim() : s;
  };
  text = take(text); title = take(title);
  if (!link && !text && !title) return null;
  const name = (title || text.split('\n')[0]).trim().slice(0, 120);
  return { link, name, notes: text === name ? '' : text };
}

function categories() {
  try {
    const c = JSON.parse(localStorage.getItem(CATS));
    if (Array.isArray(c) && c.length) return c;
  } catch (e) {}
  return DEFAULT_CATS;
}

function show(id) {
  ['setup', 'share', 'archive'].forEach(s => { $(s).hidden = s !== id; });
}

function openSetup() {
  $('addr').value = ''; $('setupErr').textContent = '';
  $('setupCancel').hidden = !localStorage.getItem(ADDR);
  show('setup');
}

function openArchive() {
  const a = parseAddress(localStorage.getItem(ADDR));
  if (!a) return openSetup();
  const f = document.createElement('iframe');
  f.title = 'הארכיון של לימור';
  f.referrerPolicy = 'no-referrer';
  f.allow = 'web-share; clipboard-write';
  f.src = a.exec + '?k=' + encodeURIComponent(a.k);
  $('archive').replaceChildren(f);
  show('archive');
}

function openShare(item) {
  $('preview').textContent = [item.name, item.link].filter(Boolean).join('\n') || item.notes;
  $('shareMsg').textContent = '';
  $('openArchive').hidden = true;
  $('shareCancel').hidden = false;
  $('cats').replaceChildren(...categories().map(c => {
    const b = document.createElement('button');
    b.textContent = c;
    b.onclick = () => save(item, c, b);
    return b;
  }));
  show('share');
}

function lockCats(on) { $('cats').querySelectorAll('button').forEach(b => { b.disabled = on; }); }

async function save(item, category, btn) {
  if (saving) return;
  const a = parseAddress(localStorage.getItem(ADDR));
  if (!a) return openSetup();
  if (!navigator.onLine) { $('shareMsg').textContent = 'אין חיבור לאינטרנט. כשיחזור, לוחצים שוב על הקטגוריה.'; return; }
  saving = true; lockCats(true); btn.classList.add('on');
  $('shareCancel').hidden = true;
  $('shareMsg').textContent = 'שומר…';
  let msg, ok = false;
  try {
    // text/plain: בקשה פשוטה, כי Apps Script לא עונה לבקשת OPTIONS
    const r = await fetch(a.exec, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit',
      body: JSON.stringify({ k: a.k, url: item.link, name: item.name, notes: item.notes, category })
    });
    const res = await r.json();
    ok = res.ok === true;
    msg = ok ? 'נשמר ✔' : 'לא נשמר: ' + (res.error || 'שגיאה');
  } catch (e) {
    msg = 'לא ברור אם זה נשמר.\nכדאי לפתוח את הארכיון ולבדוק לפני שמנסים שוב.';
  }
  saving = false;
  $('shareMsg').textContent = msg;
  $('openArchive').hidden = false;
  if (ok) sessionStorage.removeItem(PENDING);
  else { lockCats(false); btn.classList.remove('on'); $('shareCancel').hidden = false; }
}

$('setupSave').onclick = () => {
  const v = $('addr').value.trim();
  if (!parseAddress(v)) { $('setupErr').textContent = 'זו לא הכתובת המלאה. היא מתחילה ב-https://script.google.com ויש בה ‎?k=‎ ואחריו המפתח.'; return; }
  localStorage.setItem(ADDR, v);
  $('addr').value = '';
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  start();
};
$('setupCancel').onclick = () => start();
$('settings').onclick = openSetup;
$('shareCancel').onclick = $('openArchive').onclick = () => { sessionStorage.removeItem(PENDING); openArchive(); };

/* הודעות מהארכיון שבתוך המסגרת: רשימת הקטגוריות, ובקשה לשלוח המלצה */
async function send(text) {
  try { await navigator.share({ text }); $('sendBox').hidden = true; }
  catch (e) {
    if (e.name === 'AbortError') { $('sendBox').hidden = true; return; }
    if (!navigator.share) { location.href = 'https://wa.me/?text=' + encodeURIComponent(text); return; }
    sendText = text; $('sendBox').hidden = false;
  }
}
$('sendNow').onclick = () => send(sendText);
$('sendClose').onclick = () => { $('sendBox').hidden = true; };

function trusted(origin) {
  return origin === 'https://script.google.com' || /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.googleusercontent\.com$/.test(origin);
}
window.addEventListener('message', e => {
  const d = e.data;
  if (!trusted(e.origin) || !d || typeof d !== 'object') return;
  if (d.type === 'limor-hello') {
    if (Array.isArray(d.cats) && d.cats.length) {
      localStorage.setItem(CATS, JSON.stringify(d.cats.map(String).slice(0, 40)));
    }
    e.source.postMessage({ type: 'limor-wrapper' }, e.origin);
  }
  if (d.type === 'limor-share' && typeof d.text === 'string') send(d.text.slice(0, 4000));
});

function start() {
  if (!localStorage.getItem(ADDR)) return openSetup();
  let item = null;
  try { item = JSON.parse(sessionStorage.getItem(PENDING)); } catch (e) {}
  item ? openShare(item) : openArchive();
}

const incoming = parseShared(new URLSearchParams(location.search));
if (incoming) sessionStorage.setItem(PENDING, JSON.stringify(incoming));
if (location.search) history.replaceState(null, '', location.pathname);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
start();
