/* Nyam Nyam Expense Tracker - Nyam Nyam Inc - Haraka Upesi
   Private, offline, phone-only storage (IndexedDB, localStorage fallback). */
'use strict';
(function () {

/* ---------- constants ---------- */
const APP_VER = '3.1.1';
const PAL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
const OTHER_C = '#8a7568';
const METHODS = ['M-Pesa', 'Cash', 'Bank', 'Card', 'Other'];
const EMOJIS = ['🛒','🏠','🚌','💡','📱','🩺','🎓','🤝','⛪','👕','🎉','🏦','💳','📦','💼','🧾','🎁','➕','🍽️','⛽','🧴','🐔','🚰','📚','🔧','✈️','🧸','💍','🧾','🏷️'];
const DEFAULT_CATS = [
  ['food','🛒','Food & Groceries','expense',0],['rent','🏠','Rent & Housing','expense',3],
  ['transport','🚌','Transport','expense',1],['utilities','💡','Utilities','expense',2],
  ['airtime','📱','Airtime & Data','expense',6],['health','🩺','Health','expense',4],
  ['education','🎓','Education','expense',5],['family','🤝','Family Support','expense',0],
  ['giving','⛪','Church & Giving','expense',1],['clothing','👕','Clothing','expense',2],
  ['fun','🎉','Entertainment','expense',3],['savings','🏦','Savings & Investments','expense',4],
  ['debt','💳','Loans & Debt','expense',5],['household','🧹','Household Help','expense',2],['car','🚗','Car & Vehicle','expense',6],['credit','📒','Month-end Credit','expense',1],['other','📦','Other','expense',6],
  ['salary','💼','Salary','income',0],['business','🧾','Business Income','income',1],
  ['gift','🎁','Gifts','income',2],['otherinc','➕','Other Income','income',3]
];

/* ---------- state ---------- */
const S = {
  tx: [], cats: [], budgets: {}, bills: [], lines: [], proofs: [], collapsed: {}, seed: null, settings: { currency: 'KES' },
  month: '', tab: 'home', iview: 'month', q: '', ftype: 'all', fcat: '', draft: null, lastMethod: 'M-Pesa', persistMode: 'idb'
};
let db = null;

/* ---------- small helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad2 = n => String(n).padStart(2, '0');
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
const ym = s => s.slice(0, 7);
function shiftMonth(m, n) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
const MN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const monthLabel = m => { const [y, mo] = m.split('-').map(Number); return MN[mo - 1] + ' ' + y; };
const monthShort = m => { const [y, mo] = m.split('-').map(Number); return MN[mo - 1].slice(0, 3) + " '" + String(y).slice(2); };
const daysIn = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
function dateNice(s) { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()] + ' ' + d + ' ' + MN[m - 1].slice(0, 3); }
const nf = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 });
const fmt = n => nf.format(Math.round(n * 100) / 100);
const money = n => S.settings.currency + ' ' + fmt(n);
const signMoney = n => (n < 0 ? '−' : '') + money(Math.abs(n));
function compact(n) { const a = Math.abs(n); if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'; if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k'; return String(Math.round(n)); }
const catById = id => S.cats.find(c => c.id === id) || { id: '', name: 'Uncategorised', icon: '📦', type: 'expense', color: 6 };
const catColor = c => PAL[(c.color || 0) % PAL.length];
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }
function tint(hex, a) { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }

/* ---------- persistence ---------- */
function openDB() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('IndexedDB unavailable'));
    let r;
    try { r = indexedDB.open('nyamnyam-expenses', 3); } catch (e) { return rej(e); }
    r.onupgradeneeded = () => {
      const d = r.result, mk = (n, k) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: k }); };
      mk('tx', 'id'); mk('cats', 'id'); mk('budgets', 'catId'); mk('settings', 'key'); mk('bills', 'id'); mk('lines', 'id'); mk('proofs', 'id'); mk('pblobs', 'id');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
}
const idbAll = store => new Promise((res, rej) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
function idbRun(store, fn) { return new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); fn(t.objectStore(store)); t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); }
function lsSave() { try { localStorage.setItem('nyamnyam-expenses-v1', JSON.stringify({ tx: S.tx, cats: S.cats, budgets: S.budgets, bills: S.bills, lines: S.lines, proofs: S.proofs, settings: S.settings })); } catch (e) { /* memory only */ } }
function lsLoad() { try { const j = JSON.parse(localStorage.getItem('nyamnyam-expenses-v1') || 'null'); return j; } catch (e) { return null; } }
function pTx(arr) { if (db) return idbRun('tx', s => arr.forEach(v => s.put(v))).catch(() => {}); lsSave(); return Promise.resolve(); }
function pTxDel(id) { if (db) return idbRun('tx', s => s.delete(id)).catch(() => {}); lsSave(); return Promise.resolve(); }
function pCat(c) { if (db) return idbRun('cats', s => s.put(c)).catch(() => {}); lsSave(); return Promise.resolve(); }
function pCatDel(id) { if (db) return idbRun('cats', s => s.delete(id)).catch(() => {}); lsSave(); return Promise.resolve(); }
function pBudget(catId) { if (db) return idbRun('budgets', s => { if (S.budgets[catId] > 0) s.put({ catId, amount: S.budgets[catId] }); else s.delete(catId); }).catch(() => {}); lsSave(); return Promise.resolve(); }
function pBill(b) { if (db) return idbRun('bills', s => s.put(b)).catch(() => {}); lsSave(); return Promise.resolve(); }
function pBillDel(id) { if (db) return idbRun('bills', s => s.delete(id)).catch(() => {}); lsSave(); return Promise.resolve(); }
function pLine(arr) { if (db) return idbRun('lines', s => arr.forEach(v => s.put(v))).catch(() => {}); lsSave(); return Promise.resolve(); }
function pLineDel(id) { if (db) return idbRun('lines', s => s.delete(id)).catch(() => {}); lsSave(); return Promise.resolve(); }
function pSetting(k) { if (db) return idbRun('settings', s => s.put({ key: k, value: S.settings[k] })).catch(() => {}); lsSave(); return Promise.resolve(); }
function pProof(rec, blob) {
  if (!db) { lsSave(); return Promise.resolve(); }
  return new Promise((res, rej) => { const t = db.transaction(['proofs', 'pblobs'], 'readwrite'); t.objectStore('proofs').put(rec); if (blob) t.objectStore('pblobs').put({ id: rec.id, blob }); t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
}
function pProofDel(id) {
  if (!db) { lsSave(); return Promise.resolve(); }
  return new Promise(res => { const t = db.transaction(['proofs', 'pblobs'], 'readwrite'); t.objectStore('proofs').delete(id); t.objectStore('pblobs').delete(id); t.oncomplete = () => res(); t.onerror = () => res(); t.onabort = () => res(); });
}
function getBlob(id) {
  if (!db) return Promise.resolve(null);
  return new Promise(res => { try { const q = db.transaction('pblobs').objectStore('pblobs').get(id); q.onsuccess = () => res(q.result ? q.result.blob : null); q.onerror = () => res(null); } catch (e) { res(null); } });
}
function putBlob(id, blob) { return db ? idbRun('pblobs', s => s.put({ id, blob })).catch(() => {}) : Promise.resolve(); }
async function pReplaceAll() {
  if (!db) { lsSave(); return; }
  for (const st of ['tx', 'cats', 'budgets', 'settings', 'bills', 'lines', 'proofs', 'pblobs']) await idbRun(st, s => s.clear());
  await idbRun('tx', s => S.tx.forEach(v => s.put(v)));
  await idbRun('cats', s => S.cats.forEach(v => s.put(v)));
  await idbRun('budgets', s => Object.keys(S.budgets).forEach(k => s.put({ catId: k, amount: S.budgets[k] })));
  await idbRun('settings', s => Object.keys(S.settings).forEach(k => s.put({ key: k, value: S.settings[k] })));
  await idbRun('bills', s => S.bills.forEach(v => s.put(v)));
  await idbRun('lines', s => S.lines.forEach(v => s.put(v)));
  await idbRun('proofs', s => S.proofs.forEach(v => s.put(v)));
}
function defaultBills() { return [['House Rent', 'rent'], ['Electricity', 'utilities'], ['Internet', 'utilities'], ['Shopping', 'food'], ['Airtime', 'airtime'], ['Education Policy', 'education'], ['School Fees', 'education'], ['School Transport', 'education'], ['School Club', 'education'], ['Fuel', 'car'], ['Insurance', 'car'], ['Vehicle Repairs', 'car'], ['Savings', 'savings']].map((a, i) => ({ id: 'b_std' + i, name: a[0], catId: a[1], planned: 0, method: '', order: i })); }
function defaultCats() { return DEFAULT_CATS.map(a => ({ id: a[0], icon: a[1], name: a[2], type: a[3], color: a[4] })); }
async function loadAll() {
  try { db = await openDB(); } catch (e) { db = null; S.persistMode = 'ls'; }
  if (db) {
    S.tx = await idbAll('tx'); S.cats = await idbAll('cats');
    (await idbAll('budgets')).forEach(b => S.budgets[b.catId] = b.amount);
    (await idbAll('settings')).forEach(s => S.settings[s.key] = s.value);
    S.bills = await idbAll('bills'); S.lines = await idbAll('lines'); S.proofs = await idbAll('proofs');
    if (!S.cats.length) { S.cats = defaultCats(); await idbRun('cats', s => S.cats.forEach(c => s.put(c))); }
  } else {
    const j = lsLoad();
    if (j) { S.tx = j.tx || []; S.cats = j.cats || []; S.budgets = j.budgets || {}; S.bills = j.bills || []; S.lines = j.lines || []; S.proofs = j.proofs || []; S.settings = Object.assign(S.settings, j.settings || {}); }
    if (!S.cats.length) S.cats = defaultCats();
    if (!lsLoad()) S.persistMode = 'mem';
  }
  if (!S.settings.billsSeeded) { if (!S.bills.length) S.bills = defaultBills(); S.settings.billsSeeded = true; for (const b of S.bills) await pBill(b); await pSetting('billsSeeded'); }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
}

/* ---------- stats ---------- */
const monthTx = m => S.tx.filter(t => t.date.startsWith(m));
function stats(m) {
  const list = monthTx(m); const o = { inc: 0, exp: 0, byCat: {}, byDay: {}, n: list.length, list };
  list.forEach(t => {
    if (t.type === 'income') o.inc += t.amount;
    else { o.exp += t.amount; o.byCat[t.catId] = (o.byCat[t.catId] || 0) + t.amount; const d = +t.date.slice(8, 10); o.byDay[d] = (o.byDay[d] || 0) + t.amount; }
  });
  o.bal = o.inc - o.exp; return o;
}
function budgetInfo(st) {
  let total = 0, spent = 0;
  S.cats.filter(c => c.type === 'expense').forEach(c => { const b = S.budgets[c.id] || 0; if (b > 0) { total += b; spent += st.byCat[c.id] || 0; } });
  return { total, spent };
}
function pctState(p) { return p > 100 ? 'over' : p >= 80 ? 'near' : 'ok'; }

/* ---------- sheets & dialogs ---------- */
function openSheet(html) { $('#sheetHost').innerHTML = '<div class="overlay" data-action="overlay"><div class="panel" role="dialog" aria-modal="true">' + html + '</div></div>'; document.body.style.overflow = 'hidden'; }
function closeSheet() { $('#sheetHost').innerHTML = ''; document.body.style.overflow = ''; }
function ask(message, okLabel, danger) {
  return new Promise(res => {
    const d = $('#dlg'); d.classList.remove('hidden');
    d.innerHTML = '<div class="box"><p>' + esc(message) + '</p><div class="actions two"><button class="btn ghost" id="dNo">Cancel</button><button class="btn ' + (danger ? 'danger' : '') + '" id="dYes">' + esc(okLabel || 'OK') + '</button></div></div>';
    const done = v => { d.classList.add('hidden'); d.innerHTML = ''; res(v); };
    $('#dNo').onclick = () => done(false); $('#dYes').onclick = () => done(true);
  });
}

/* ---------- views ---------- */
function txRow(t, showDate) {
  const c = catById(t.catId), col = catColor(c), inc = t.type === 'income';
  const sub = [showDate ? dateNice(t.date) : '', t.note, t.method].filter(Boolean).join(' · ');
  return '<button class="tx" data-action="edit-tx" data-id="' + t.id + '"><span class="ic" style="background:' + tint(col, .2) + '">' + esc(c.icon) + '</span><span class="mid"><div class="t1">' + esc(c.name) + '</div><div class="t2">' + esc(sub) + '</div></span><span class="amt num ' + (inc ? 'in' : 'out') + '">' + (inc ? '+' : '−') + fmt(t.amount) + '</span></button>';
}

function donutChart(byCat, total) {
  let items = Object.keys(byCat).map(id => ({ id, v: byCat[id], c: catById(id) })).sort((a, b) => b.v - a.v);
  const top = items.slice(0, 6), rest = items.slice(6);
  const used = new Set(), segs = [];
  top.forEach(it => {
    let ci = (it.c.color || 0) % PAL.length;
    if (used.has(ci)) { for (let k = 0; k < PAL.length; k++) if (!used.has(k)) { ci = k; break; } }
    used.add(ci); segs.push({ name: it.c.name, icon: it.c.icon, v: it.v, color: PAL[ci] });
  });
  if (rest.length) segs.push({ name: 'Other (' + rest.length + ')', icon: '', v: rest.reduce((a, b) => a + b.v, 0), color: OTHER_C });
  let off = 0;
  const circles = segs.map(s => {
    const p = s.v / total * 100, len = Math.max(p - (segs.length > 1 ? 1.2 : 0), .2);
    const el = '<circle class="seg" data-action="seg" data-name="' + esc(s.name) + '" data-val="' + esc(money(s.v)) + '" data-pct="' + p.toFixed(0) + '%" cx="21" cy="21" r="15.9155" fill="none" stroke="' + s.color + '" stroke-width="5.5" stroke-dasharray="' + len.toFixed(2) + ' ' + (100 - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 21 21)"><title>' + esc(s.name) + ': ' + esc(money(s.v)) + '</title></circle>';
    off += p; return el;
  }).join('');
  const legend = segs.map(s => '<div class="li"><span class="sw" style="background:' + s.color + '"></span><span class="ln">' + (s.icon ? esc(s.icon) + ' ' : '') + esc(s.name) + '</span><span class="lv num">' + (s.v / total * 100).toFixed(0) + '%</span></div>').join('');
  return '<div class="donutwrap"><div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="Spending by category">' + circles + '</svg><div class="dcenter" id="dcenter"><small>Spent</small><b class="num">' + esc(money(total)) + '</b></div></div><div class="legend">' + legend + '</div></div>';
}

function viewHome() {
  const st = stats(S.month), bi = budgetInfo(st);
  let h = '';
  if (!S.tx.length) {
    h += '<section class="card welcome"><img src="icons/logo-lockup.png" alt="Nyam Nyam Inc"><p>Welcome. Add your first expense, or bring in your 2025 records from Excel.</p><div class="btnrow"><button class="btn" data-action="add">Add expense</button><button class="btn ghost" data-action="import">Import Excel / CSV</button></div></section>';
  }
  if (S.persistMode !== 'idb') h += '<div class="warnbox">This browser is not keeping data between visits. Use Install / Add to Home Screen, and back up often from More.</div>';
  h += '<section class="card hero"><div class="hero-label">Balance · ' + monthLabel(S.month) + '</div><div class="hero-num num ' + (st.bal < 0 ? 'neg' : '') + '">' + signMoney(st.bal) + '</div><div class="split"><div><span class="dot in"></span>Income<b class="num">' + money(st.inc) + '</b></div><div><span class="dot out"></span>Spent<b class="num">' + money(st.exp) + '</b></div></div>';
  if (bi.total > 0) {
    const p = bi.spent / bi.total * 100, state = pctState(p);
    h += '<div class="bud-sum"><div class="row"><span>Budget used' + (state !== 'ok' ? '<span class="tag ' + state + '">' + (state === 'over' ? 'Over by ' + money(bi.spent - bi.total) : 'Near limit') + '</span>' : '') + '</span><span class="num">' + money(bi.spent) + ' / ' + money(bi.total) + '</span></div><div class="bar"><i class="' + state + '" style="width:' + Math.min(p, 100).toFixed(1) + '%"></i></div></div>';
  }
  h += '</section>';
  const ml = monthLines(S.month);
  if (ml.length) {
    const pl = sumBy(ml, l => l.planned), pdv = sumBy(ml, l => l.paid), np = ml.filter(l => ['paid', 'over'].includes(lineStatus(l))).length;
    h += '<button class="card" style="display:block;width:100%;text-align:left" data-action="tab" data-tab="bills"><h3>Bills this month</h3><div class="bar"><i style="width:' + (pl > 0 ? Math.min(pdv / pl * 100, 100) : 0).toFixed(1) + '%"></i></div><div class="bfoot"><span>' + np + ' of ' + ml.length + ' paid</span><span class="num">' + money(pdv) + ' of ' + money(pl) + '</span></div></button>';
  }
  if (st.exp > 0) h += '<section class="card"><h3>Where it went</h3>' + donutChart(st.byCat, st.exp) + '</section>';
  const over = S.cats.filter(c => c.type === 'expense' && S.budgets[c.id] > 0 && (st.byCat[c.id] || 0) > S.budgets[c.id]);
  if (over.length) h += '<section class="card"><h3>Over budget</h3>' + over.map(c => '<div class="li" style="display:flex;justify-content:space-between;padding:4px 0">' + esc(c.icon + ' ' + c.name) + '<span class="tag over num">Over by ' + esc(money(st.byCat[c.id] - S.budgets[c.id])) + '</span></div>').join('') + '</section>';
  const recent = st.list.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, 5);
  h += '<section class="card"><h3>Recent</h3>' + (recent.length ? '<div class="list">' + recent.map(t => txRow(t, true)).join('') + '</div>' : '<div class="empty">Nothing recorded in ' + monthLabel(S.month) + ' yet.</div>') + '</section>';
  return h;
}

function filteredTx() {
  const q = S.q.trim().toLowerCase();
  return monthTx(S.month).filter(t => (S.ftype === 'all' || t.type === S.ftype) && (!S.fcat || t.catId === S.fcat) && (!q || (t.note || '').toLowerCase().includes(q) || catById(t.catId).name.toLowerCase().includes(q) || String(t.amount).includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
}
function historyList() {
  const list = filteredTx();
  if (!list.length) return '<div class="empty">No transactions match.</div>';
  const groups = {}; list.forEach(t => (groups[t.date] = groups[t.date] || []).push(t));
  return Object.keys(groups).sort().reverse().map(d => {
    const net = groups[d].reduce((a, t) => a + (t.type === 'income' ? t.amount : -t.amount), 0);
    return '<div class="dayhead"><span>' + dateNice(d) + '</span><span class="num">' + signMoney(net) + '</span></div><div class="list">' + groups[d].map(t => txRow(t, false)).join('') + '</div>';
  }).join('');
}
function viewHistory() {
  const used = [...new Set(monthTx(S.month).map(t => t.catId))];
  return '<div class="filters"><input id="q" type="search" placeholder="Search note, category or amount" value="' + esc(S.q) + '"><div class="chiprow">' +
    ['all', 'expense', 'income'].map(k => '<button class="pill ' + (S.ftype === k ? 'on' : '') + '" data-action="ftype" data-v="' + k + '">' + (k === 'all' ? 'All' : k === 'expense' ? 'Expenses' : 'Income') + '</button>').join('') +
    '<select id="fcat" style="width:auto;padding:7px 12px;border-radius:99px"><option value="">All categories</option>' + used.map(id => '<option value="' + esc(id) + '"' + (S.fcat === id ? ' selected' : '') + '>' + esc(catById(id).name) + '</option>').join('') + '</select></div></div><div id="histList">' + historyList() + '</div>';
}

function viewBudgets() {
  const st = stats(S.month), bi = budgetInfo(st);
  let h = '<p class="note">Set a monthly limit for each category. It applies to every month. Leave blank for no limit.</p>';
  if (bi.total > 0) { const p = bi.spent / bi.total * 100, s = pctState(p); h += '<section class="card"><h3>Total · ' + monthLabel(S.month) + '</h3><div class="bar"><i class="' + s + '" style="width:' + Math.min(p, 100).toFixed(1) + '%"></i></div><div class="bfoot"><span class="num">' + money(bi.spent) + ' of ' + money(bi.total) + '</span><span>' + p.toFixed(0) + '%' + (s !== 'ok' ? '<span class="tag ' + s + '">' + (s === 'over' ? 'Over' : 'Near limit') + '</span>' : '') + '</span></div></section>'; }
  h += '<section class="card">' + S.cats.filter(c => c.type === 'expense').map(c => {
    const b = S.budgets[c.id] || 0, sp = st.byCat[c.id] || 0, p = b > 0 ? sp / b * 100 : 0, s = pctState(p);
    return '<div class="brow"><div class="bhead"><span class="ic" style="background:' + tint(catColor(c), .2) + ';width:34px;height:34px;font-size:16px">' + esc(c.icon) + '</span><span class="nm">' + esc(c.name) + '</span><input class="bud-input num" data-cat="' + esc(c.id) + '" inputmode="decimal" placeholder="No limit" value="' + (b > 0 ? b : '') + '" aria-label="Budget for ' + esc(c.name) + '"></div>' +
      (b > 0 ? '<div class="bar"><i class="' + s + '" style="width:' + Math.min(p, 100).toFixed(1) + '%"></i></div><div class="bfoot"><span class="num">Spent ' + money(sp) + '</span><span class="num">' + (b >= sp ? money(b - sp) + ' left' : '<span class="tag over">Over by ' + esc(money(sp - b)) + '</span>') + '</span></div>' : (sp > 0 ? '<div class="bfoot"><span class="num">Spent ' + money(sp) + '</span><span>no limit set</span></div>' : '')) + '</div>';
  }).join('') + '</section>';
  return h;
}

/* nice axis max */
function niceMax(v) { if (v <= 0) return 100; const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p; const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10; return n * p; }
function barPath(x, y, w, h, r) { if (h <= 0) return ''; r = Math.min(r, w / 2, h); return 'M' + x + ',' + (y + h) + ' V' + (y + r) + ' Q' + x + ',' + y + ' ' + (x + r) + ',' + y + ' H' + (x + w - r) + ' Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + ' V' + (y + h) + ' Z'; }
function trendMonths() { const a = []; for (let i = 5; i >= 0; i--) a.push(shiftMonth(S.month, -i)); return a; }
function trendChart(months, label) {
  const ms = months || trendMonths(), data = ms.map(m => { const s = stats(m); return { m, inc: s.inc, exp: s.exp }; });
  const W = 340, H = 170, pl = 34, pb = 20, pt = 8, ph = H - pb - pt, mx = niceMax(Math.max(100, ...data.map(d => Math.max(d.inc, d.exp))));
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = pt + ph - ph * i / 4; g += '<line class="grid" x1="' + pl + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text x="' + (pl - 4) + '" y="' + (y + 3) + '" text-anchor="end">' + compact(mx * i / 4) + '</text>'; }
  const gw = (W - pl) / ms.length, bw = Math.min(16, gw / 2 - 3);
  data.forEach((d, i) => {
    const cx = pl + gw * i + gw / 2, hi = d.inc / mx * ph, he = d.exp / mx * ph;
    g += '<path d="' + barPath(cx - bw - 1, pt + ph - hi, bw, hi, 4) + '" fill="var(--s1)"/><path d="' + barPath(cx + 1, pt + ph - he, bw, he, 4) + '" fill="var(--s2)"/>';
    g += '<text x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle"' + (d.m === S.month ? ' style="fill:var(--gold2);font-weight:700"' : '') + '>' + MN[+d.m.slice(5) - 1].slice(0, 3) + '</text>';
    g += '<rect class="tgt" data-action="trend" data-m="' + d.m + '" x="' + (pl + gw * i) + '" y="0" width="' + gw + '" height="' + H + '"><title>' + monthLabel(d.m) + ': income ' + esc(money(d.inc)) + ', spent ' + esc(money(d.exp)) + '</title></rect>';
  });
  g += '<line class="grid" x1="' + pl + '" x2="' + W + '" y1="' + (pt + ph) + '" y2="' + (pt + ph) + '" style="stroke:var(--line2)"/>';
  return { svg: '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Income and spending, ' + (label || 'last six months') + '">' + g + '</svg>', data };
}
function dailyChart(st) {
  const n = daysIn(S.month), W = 340, H = 120, pl = 34, pb = 18, pt = 14, ph = H - pb - pt, vals = []; let max = 0, maxD = 0;
  for (let d = 1; d <= n; d++) { const v = st.byDay[d] || 0; vals.push(v); if (v > max) { max = v; maxD = d; } }
  const mx = niceMax(Math.max(100, max)), gw = (W - pl) / n, bw = Math.max(2, gw - 2);
  let g = '';
  for (let i = 0; i <= 2; i++) { const y = pt + ph - ph * i / 2; g += '<line class="grid" x1="' + pl + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text x="' + (pl - 4) + '" y="' + (y + 3) + '" text-anchor="end">' + compact(mx * i / 2) + '</text>'; }
  vals.forEach((v, i) => {
    const d = i + 1, x = pl + gw * i + 1, h = v / mx * ph;
    g += '<path d="' + barPath(x, pt + ph - h, bw, h, Math.min(3, bw / 2)) + '" fill="var(--s1)"/>';
    if (d === 1 || d % 5 === 0) g += '<text x="' + (x + bw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + d + '</text>';
    g += '<rect class="tgt" data-action="day" data-d="' + d + '" x="' + (pl + gw * i) + '" y="0" width="' + gw + '" height="' + H + '"><title>Day ' + d + ': ' + esc(money(v)) + '</title></rect>';
  });
  if (max > 0) g += '<text x="' + (pl + gw * (maxD - 1) + gw / 2) + '" y="' + (pt + ph - max / mx * ph - 4) + '" text-anchor="' + (maxD > n - 4 ? 'end' : 'middle') + '" style="fill:var(--text);font-weight:700">' + compact(max) + '</text>';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Daily spending">' + g + '</svg>';
}
const yearOf = m => m.slice(0, 4);
function yearStats(y) {
  const o = { inc: 0, exp: 0, byCat: {}, n: 0, months: new Set() };
  S.tx.forEach(t => { if (!t.date.startsWith(y)) return; o.n++; o.months.add(t.date.slice(5, 7)); if (t.type === 'income') o.inc += t.amount; else { o.exp += t.amount; o.byCat[t.catId] = (o.byCat[t.catId] || 0) + t.amount; } });
  return o;
}
function insightsSwitch() { return '<div class="seg2"><button data-action="iview" data-v="month" class="' + (S.iview !== 'year' ? 'on' : '') + '">Month</button><button data-action="iview" data-v="year" class="' + (S.iview === 'year' ? 'on' : '') + '">Year</button></div>'; }
function viewInsightsYear() {
  const y = yearOf(S.month), ys = yearStats(y), nm = ys.months.size, rate = ys.inc > 0 ? (ys.inc - ys.exp) / ys.inc * 100 : null;
  const ms = []; for (let i = 1; i <= 12; i++) ms.push(y + '-' + pad2(i));
  const tr = trendChart(ms, 'each month of ' + y);
  let h = insightsSwitch() + '<div class="metrics"><div class="metric"><small>Spent in ' + y + '</small><b class="num">' + money(ys.exp) + '</b></div><div class="metric"><small>Income in ' + y + '</small><b class="num">' + money(ys.inc) + '</b></div><div class="metric"><small>Avg per month</small><b class="num">' + money(Math.round(nm ? ys.exp / nm : 0)) + '</b></div><div class="metric"><small>Saved of income</small><b class="num">' + (rate === null ? '–' : rate.toFixed(0) + '%') + '</b></div></div>';
  h += '<section class="card chart"><h3>Each month of ' + y + '</h3><div class="legendrow"><span><i class="sw" style="background:var(--s1)"></i>Income</span><span><i class="sw" style="background:var(--s2)"></i>Spent</span></div>' + tr.svg + '<div class="readout num" id="trendRead">Tap a month to see its figures.</div>' +
    '<details><summary>View as table</summary><table><tr><th>Month</th><th>Income</th><th>Spent</th><th>Net</th></tr>' + tr.data.map(d => '<tr><td>' + monthShort(d.m) + '</td><td class="num">' + fmt(d.inc) + '</td><td class="num">' + fmt(d.exp) + '</td><td class="num">' + fmt(d.inc - d.exp) + '</td></tr>').join('') + '</table></details></section>';
  const rows = Object.keys(ys.byCat).map(id => ({ c: catById(id), v: ys.byCat[id] })).sort((a, b) => b.v - a.v);
  h += '<section class="card"><h3>By header · ' + y + '</h3>' + (rows.length ? '<table><tr><th>Header</th><th>Spent</th><th>Share</th><th>Per month</th></tr>' + rows.map(r => '<tr><td>' + esc(r.c.icon + ' ' + r.c.name) + '</td><td class="num">' + fmt(r.v) + '</td><td class="num">' + (r.v / ys.exp * 100).toFixed(0) + '%</td><td class="num">' + fmt(Math.round(nm ? r.v / nm : 0)) + '</td></tr>').join('') + '<tr><td><b>Total</b></td><td class="num"><b>' + fmt(ys.exp) + '</b></td><td></td><td class="num"><b>' + fmt(Math.round(nm ? ys.exp / nm : 0)) + '</b></td></tr></table><p class="note" style="margin-top:8px">Per month is spent divided by the ' + nm + ' month' + (nm === 1 ? '' : 's') + ' of ' + y + ' that have records.</p>' : '<div class="empty">No spending recorded in ' + y + '.</div>') + '</section>';
  const years = [...new Set(S.tx.map(t => yearOf(t.date)))].sort();
  if (years.length > 1) h += '<section class="card"><h3>Year by year</h3><table><tr><th>Year</th><th>Income</th><th>Spent</th><th>Net</th></tr>' + years.map(yy => { const q = yearStats(yy); return '<tr><td>' + yy + '</td><td class="num">' + fmt(q.inc) + '</td><td class="num">' + fmt(q.exp) + '</td><td class="num">' + fmt(q.inc - q.exp) + '</td></tr>'; }).join('') + '</table><p class="note" style="margin-top:8px">Years can have different numbers of recorded months.</p></section>';
  h += '<section class="card"><h3>Reports</h3><div class="actions"><button class="btn" data-action="export-xlsx">Download Excel workbook</button></div></section>';
  return h;
}
function viewInsights() {
  if (S.iview === 'year') return viewInsightsYear();
  const st = stats(S.month), n = daysIn(S.month), now = todayStr();
  const elapsed = now.startsWith(S.month) ? +now.slice(8) : (now < S.month + '-01' ? 0 : n);
  const exps = st.list.filter(t => t.type === 'expense').sort((a, b) => b.amount - a.amount);
  const avg = elapsed ? st.exp / elapsed : 0, rate = st.inc > 0 ? (st.inc - st.exp) / st.inc * 100 : null;
  const tr = trendChart();
  let h = insightsSwitch() + '<div class="metrics"><div class="metric"><small>Avg per day</small><b class="num">' + money(avg) + '</b></div><div class="metric"><small>Saved of income</small><b class="num">' + (rate === null ? '–' : rate.toFixed(0) + '%') + '</b></div><div class="metric"><small>Biggest expense</small><b class="num">' + (exps[0] ? money(exps[0].amount) : '–') + '</b></div><div class="metric"><small>Transactions</small><b class="num">' + st.n + '</b></div></div>';
  h += '<section class="card chart"><h3>Last 6 months</h3><div class="legendrow"><span><i class="sw" style="background:var(--s1)"></i>Income</span><span><i class="sw" style="background:var(--s2)"></i>Spent</span></div>' + tr.svg + '<div class="readout num" id="trendRead">' + monthLabel(S.month) + ': income ' + money(st.inc) + ' · spent ' + money(st.exp) + '</div>' +
    '<details><summary>View as table</summary><table><tr><th>Month</th><th>Income</th><th>Spent</th><th>Net</th></tr>' + tr.data.map(d => '<tr><td>' + monthShort(d.m) + '</td><td class="num">' + fmt(d.inc) + '</td><td class="num">' + fmt(d.exp) + '</td><td class="num">' + fmt(d.inc - d.exp) + '</td></tr>').join('') + '</table></details></section>';
  h += '<section class="card chart"><h3>Daily spending · ' + monthLabel(S.month) + '</h3>' + (st.exp > 0 ? dailyChart(st) + '<div class="readout num" id="dayRead">Tap a bar for that day.</div>' : '<div class="empty">No spending recorded.</div>') + '</section>';
  const rows = Object.keys(st.byCat).map(id => ({ c: catById(id), id, v: st.byCat[id] })).sort((a, b) => b.v - a.v);
  h += '<section class="card"><h3>By category</h3>' + (rows.length ? '<table><tr><th>Category</th><th>Spent</th><th>Share</th><th>Budget</th></tr>' + rows.map(r => { const b = S.budgets[r.id] || 0; return '<tr><td>' + esc(r.c.icon + ' ' + r.c.name) + '</td><td class="num">' + fmt(r.v) + '</td><td class="num">' + (r.v / st.exp * 100).toFixed(0) + '%</td><td class="num">' + (b > 0 ? (r.v > b ? '<span class="tag over">Over</span>' : (r.v / b * 100).toFixed(0) + '%') : '–') + '</td></tr>'; }).join('') + '<tr><td><b>Total</b></td><td class="num"><b>' + fmt(st.exp) + '</b></td><td></td><td></td></tr></table>' : '<div class="empty">No spending recorded.</div>') + '</section>';
  h += '<section class="card"><h3>Reports</h3><div class="actions"><button class="btn" data-action="export-xlsx">Download Excel workbook</button><button class="btn ghost" data-action="export-pdf">Monthly report (print / save as PDF)</button></div></section>';
  return h;
}

function viewMore() {
  const mi = (a, ic, t1, t2) => '<button class="mi" data-action="' + a + '"><span class="ic">' + ic + '</span><span><div class="t1">' + t1 + '</div><div class="t2">' + t2 + '</div></span></button>';
  return '<div class="menu">' +
    mi('bills-manage', '📋', 'Standard bills', 'The list every new month starts from') +
    mi('open-budgets', '🎯', 'Category budgets', 'Monthly limit per category') +
    mi('import', '📥', 'Import from Excel / CSV', 'Only for old records. Not needed day to day') +
    mi('export-xlsx', '📤', 'Export to Excel', 'Transactions, monthly summary, categories, budgets') +
    mi('export-pdf', '🖨️', 'Monthly report (PDF)', 'Print or save ' + monthLabel(S.month) + ' as PDF') +
    mi('cats', '🏷️', 'Categories', 'Add, rename or remove categories') +
    mi('backup', '💾', 'Backup & restore', 'Save a copy of all your data') +
    mi('settings', '⚙️', 'Settings', 'Currency: ' + esc(S.settings.currency)) +
    mi('about', 'ℹ️', 'About', 'Nyam Nyam Inc · Haraka Upesi') +
    '</div>';
}

/* ---------- render ---------- */
function render() {
  if (S.tab === 'bills') autoPlan();
  const v = $('#view');
  v.innerHTML = ({ home: viewHome, bills: viewBills, history: viewHistory, budgets: viewBudgets, insights: viewInsights, more: viewMore })[S.tab]();
  $('#monthLabel').textContent = (S.tab === 'insights' && S.iview === 'year') ? S.month.slice(0, 4) : monthLabel(S.month);
  $('#monthbar').classList.toggle('hidden', S.tab === 'more');
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
}

/* ---------- add / edit transaction ---------- */
function defaultDate() { const t = todayStr(); return t.startsWith(S.month) ? t : S.month + '-01'; }
function openTxSheet(id, keep) {
  const t = id ? S.tx.find(x => x.id === id) : null;
  S.draft = t ? { ...t, amount: String(t.amount) } : { id: null, type: (keep && keep.type) || 'expense', amount: '', catId: '', date: (keep && keep.date) || defaultDate(), note: '', method: S.lastMethod };
  renderTxSheet(true);
}
function readDraft() {
  const d = S.draft; if (!d || !$('#fAmount')) return;
  d.amount = $('#fAmount').value; d.date = $('#fDate').value; d.note = $('#fNote').value.replace(/\s*\n\s*/g, ' '); d.method = $('#fMethod').value;
}
function renderTxSheet(focus) {
  const d = S.draft, cats = S.cats.filter(c => c.type === d.type);
  openSheet('<div class="sheet-head"><h2>' + (d.id ? 'Edit' : 'Add') + ' transaction</h2><button class="x" data-action="close" aria-label="Close">✕</button></div>' +
    '<div class="seg2"><button data-action="type" data-type="expense" class="' + (d.type === 'expense' ? 'on' : '') + '">Expense</button><button data-action="type" data-type="income" class="' + (d.type === 'income' ? 'on' : '') + '">Income</button></div>' +
    '<div class="amtbox"><span>' + esc(S.settings.currency) + '</span><input id="fAmount" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(d.amount) + '"></div>' +
    '<div class="lbl">Category</div><div class="chips">' + cats.map(c => '<button class="chip ' + (d.catId === c.id ? 'on' : '') + '" data-action="pick-cat" data-id="' + esc(c.id) + '"><span>' + esc(c.icon) + '</span>' + esc(c.name) + '</button>').join('') + '</div>' +
    '<div class="row2"><label class="f">Date<input type="date" id="fDate" value="' + esc(d.date) + '"></label><label class="f">Paid via<select id="fMethod">' + METHODS.map(m => '<option' + (m === d.method ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></label></div>' +
    '<label class="f">Note<textarea id="fNote" class="ta" rows="2" maxlength="120" placeholder="What was it for? (optional)">' + esc(d.note) + '</textarea></label>' +
    '<div class="actions ' + (d.id ? 'two' : '') + '">' + (d.id ? '<button class="btn danger" data-action="del-tx">Delete</button>' : '') + '<button class="btn" data-action="save-tx">Save</button>' + (d.id ? '' : '<button class="btn ghost" data-action="save-add">Save and add another</button>') + '</div>');
  if (focus && !d.id) setTimeout(() => { const a = $('#fAmount'); if (a) a.focus(); }, 60);
}
function evalAmount(s) {
  s = String(s).replace(/,/g, '').replace(/[×x]/gi, '*').replace(/÷/g, '/').trim();
  if (!s) return null;
  if (/^[\d.]+$/.test(s)) { const n = parseFloat(s); return isFinite(n) ? n : null; }
  if (!/^[\d.+\-*/() ]+$/.test(s)) return null;
  try { const n = Function('"use strict";return (' + s + ')')(); return isFinite(n) ? n : null; } catch (e) { return null; }
}
async function saveTx(another) {
  readDraft(); const d = S.draft;
  const amt = evalAmount(d.amount);
  if (!amt || amt <= 0) return toast('Enter an amount above zero');
  if (!d.catId) return toast('Pick a category');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return toast('Pick a valid date');
  S.lastMethod = d.method;
  let t;
  if (d.id) { t = S.tx.find(x => x.id === d.id); Object.assign(t, { type: d.type, amount: Math.round(amt * 100) / 100, catId: d.catId, date: d.date, note: d.note.trim(), method: d.method }); }
  else { t = { id: uid(), type: d.type, amount: Math.round(amt * 100) / 100, catId: d.catId, date: d.date, note: d.note.trim(), method: d.method, created: Date.now() }; S.tx.push(t); }
  await syncFromTx(t);
  await pTx([t]);
  S.month = ym(t.date);
  if (another) { toast('Saved ' + money(t.amount)); openTxSheet(null, { type: d.type, date: d.date }); render(); }
  else { closeSheet(); toast('Saved'); render(); }
}
async function delTx() {
  const d = S.draft; if (!d.id) return;
  if (!await ask('Delete this transaction?', 'Delete', true)) return;
  const tt = S.tx.find(x => x.id === d.id);
  if (tt && tt.lineId) { const l = S.lines.find(x => x.id === tt.lineId); if (l) { l.paid = 0; l.txId = null; await pLine([l]); } }
  S.tx = S.tx.filter(x => x.id !== d.id); await pTxDel(d.id); closeSheet(); toast('Deleted'); render();
}

/* ---------- monthly bills ---------- */
const sumBy = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
const lineStatus = l => (l.paid > 0 ? (l.planned > 0 && l.paid < l.planned ? 'part' : (l.planned > 0 && l.paid > l.planned ? 'over' : 'paid')) : 'unpaid');
const monthLines = m => S.lines.filter(l => l.month === m).sort((a, b) => (a.order || 0) - (b.order || 0));
const lastDay = m => m + '-' + pad2(daysIn(m));
function payDate(month) { const t = todayStr(); return t.startsWith(month) ? t : month + '-01'; }
function createPlan(month) {
  const have = new Set(S.lines.filter(l => l.month === month && l.billId).map(l => l.billId));
  const start = Math.max(-1, ...S.lines.filter(l => l.month === month).map(l => l.order || 0)) + 1;
  const recs = S.bills.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).filter(b => !have.has(b.id)).map((b, i) => ({ id: 'l_' + uid() + i, month, billId: b.id, name: b.name, catId: b.catId, planned: b.planned || 0, paid: 0, method: b.method || '', order: start + i, txId: null }));
  S.lines.push(...recs); if (recs.length) pLine(recs); return recs.length;
}
function autoPlan() {
  const k = 'auto_' + S.month;
  if (S.month === ym(todayStr()) && !S.lines.some(l => l.month === S.month) && S.bills.length && !S.settings[k]) { S.settings[k] = true; pSetting(k); createPlan(S.month); }
}
async function syncLineTx(l, date) {
  const t = l.txId ? S.tx.find(x => x.id === l.txId) : null;
  if (l.paid > 0) {
    const note = [l.name, l.payee, l.note].filter(Boolean).join(' · ');
    if (t) { Object.assign(t, { type: 'expense', amount: l.paid, catId: l.catId, date: date || t.date, note, method: l.method || 'Other', lineId: l.id }); await pTx([t]); }
    else { const nt = { id: 'tx_' + uid(), type: 'expense', amount: l.paid, catId: l.catId, date: date || payDate(l.month), note, method: l.method || 'Other', created: Date.now(), lineId: l.id }; S.tx.push(nt); l.txId = nt.id; await pTx([nt]); }
  } else if (t) { S.tx = S.tx.filter(x => x.id !== t.id); await pTxDel(t.id); l.txId = null; }
}
async function syncFromTx(t) {
  if (!t.lineId) return;
  const l = S.lines.find(x => x.id === t.lineId); if (!l) { t.lineId = null; return; }
  if (t.type !== 'expense') { l.paid = 0; l.txId = null; t.lineId = null; }
  else { l.paid = t.amount; l.catId = t.catId; if (t.method) l.method = t.method; }
  await pLine([l]);
}
async function toggleLine(id) {
  const l = S.lines.find(x => x.id === id); if (!l) return;
  if (l.paid > 0) { l.paid = 0; await syncLineTx(l); await pLine([l]); toast('Marked unpaid'); }
  else if (l.planned > 0) { l.paid = l.planned; await syncLineTx(l, payDate(l.month)); await pLine([l]); toast('Marked paid · ' + money(l.paid)); }
  else { openLineSheet(id); return; }
  render();
}
const proofsOf = id => S.proofs.filter(p => p.lineId === id).sort((a, b) => a.created - b.created);
const CLIP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
function lineRow(l) {
  const st = lineStatus(l), n = proofsOf(l.id).length;
  const sub = st === 'paid' ? 'Paid' : st === 'over' ? 'Paid over plan' : st === 'part' ? 'Part paid · ' + fmt(l.planned - l.paid) + ' left' : (l.planned > 0 ? 'Unpaid' : 'Set amount');
  return '<div class="tr"><button class="chk ' + (st === 'paid' || st === 'over' ? 'on' : st === 'part' ? 'part' : '') + '" data-action="line-toggle" data-id="' + l.id + '" aria-label="' + (l.paid > 0 ? 'Mark unpaid' : 'Mark paid') + ': ' + esc(l.name) + '"></button>' +
    '<button class="trmain cols" data-action="line-edit" data-id="' + l.id + '"><span class="nm"><span class="t1">' + esc(l.name) + '</span><span class="t2">' + esc(sub) + (l.method ? ' · ' + esc(l.method) : '') + (l.payee ? ' · ' + esc(l.payee) : '') + '</span></span><b class="num r">' + (l.planned > 0 ? fmt(l.planned) : '–') + '</b><b class="num r ' + (l.paid > 0 ? 'pd' : 'dimt') + '">' + (l.paid > 0 ? fmt(l.paid) : '–') + '</b></button>' +
    '<button class="clip ' + (n ? 'has' : '') + '" data-action="proof-open" data-id="' + l.id + '" aria-label="Proof of payment for ' + esc(l.name) + (n ? ' (' + n + ' attached)' : '') + '">' + CLIP + (n ? '<i>' + n + '</i>' : '') + '</button></div>';
}
function groupLines(lines) {
  const g = {};
  lines.forEach(l => { const k = l.catId || ''; const x = g[k] || (g[k] = { catId: k, lines: [], order: l.order || 0 }); x.lines.push(l); x.order = Math.min(x.order, l.order || 0); });
  return Object.values(g).sort((a, b) => a.order - b.order).map(h => ({ catId: h.catId, lines: h.lines, cat: catById(h.catId), planned: sumBy(h.lines, l => l.planned), paid: sumBy(h.lines, l => l.paid) }));
}
function tableHtml(lines, pick) {
  let h = '<div class="thead"><span></span><span class="cols"><span>Header / bill</span><span class="r">Planned</span><span class="r">Paid</span></span><span></span></div>';
  groupLines(lines).forEach(g => {
    const open = pick || !S.collapsed[g.catId], c = g.cat;
    const inner = '<span class="nm"><span class="t1"><span class="hi" style="background:' + tint(catColor(c), .25) + '">' + esc(c.icon) + '</span>' + esc(c.name) + '</span><span class="t2">' + g.lines.length + (g.lines.length === 1 ? ' bill' : ' bills') + '</span></span><b class="num r">' + fmt(g.planned) + '</b><b class="num r">' + fmt(g.paid) + '</b>';
    h += '<div class="hdr"><span class="hch">' + (pick ? '' : (open ? '▾' : '▸')) + '</span>' +
      (pick ? '<div class="hdrmain cols">' + inner + '</div>' : '<button class="hdrmain cols" data-action="hdr-toggle" data-id="' + esc(g.catId) + '" aria-expanded="' + open + '">' + inner + '</button>') +
      '<button class="addin" data-action="line-new-in" data-cat="' + esc(g.catId) + '" aria-label="Add a bill under ' + esc(c.name) + '">+</button></div>';
    if (open) h += g.lines.map(lineRow).join('');
  });
  h += '<div class="ttot"><span></span><span class="cols"><b>Total</b><b class="num r">' + fmt(sumBy(lines, l => l.planned)) + '</b><b class="num r">' + fmt(sumBy(lines, l => l.paid)) + '</b></span><span></span></div>';
  return h;
}
function viewBills() {
  const lines = monthLines(S.month), st = stats(S.month);
  const planned = sumBy(lines, l => l.planned), paid = sumBy(lines, l => l.paid), left = sumBy(lines, l => Math.max((l.planned || 0) - (l.paid || 0), 0));
  const nPaid = lines.filter(l => ['paid', 'over'].includes(lineStatus(l))).length;
  const other = st.list.filter(t => t.type === 'expense' && !t.lineId), otherSum = sumBy(other, t => t.amount);
  const incomeTx = st.list.filter(t => t.type === 'income');
  let h = '';
  if (!lines.length) {
    h += '<section class="card"><h3>Bills · ' + monthLabel(S.month) + '</h3><div class="empty">No bill list for this month yet.</div><div class="actions">' +
      (S.bills.length ? '<button class="btn" data-action="plan-create">Start from my standard bills (' + S.bills.length + ')</button>' : '<button class="btn" data-action="bills-manage">Set up standard bills</button>') +
      '<button class="btn ghost" data-action="line-new">Add a bill</button></div></section>';
  } else {
    const p = planned > 0 ? Math.min(paid / planned * 100, 100) : 0;
    h += '<section class="card hero"><div class="hero-label">Left to pay · ' + monthLabel(S.month) + '</div><div class="hero-num num">' + money(left) + '</div><div class="bar"><i style="width:' + p.toFixed(1) + '%"></i></div><div class="bud-sum"><div class="row"><span>' + nPaid + ' of ' + lines.length + ' bills paid</span><span class="num">' + money(paid) + ' / ' + money(planned) + '</span></div></div>' +
      '<div style="margin-top:12px"><div class="kvr"><span>Income</span><b class="num">' + money(st.inc) + '</b></div><div class="kvr"><span>Paid on bills</span><b class="num">' + money(paid) + '</b></div>' + (otherSum > 0 ? '<div class="kvr"><span>Other spending</span><b class="num">' + money(otherSum) + '</b></div>' : '') + '<div class="kvr"><span>Balance (income − spent)</span><b class="num ' + (st.bal < 0 ? 'negt' : '') + '">' + signMoney(st.bal) + '</b></div><div class="kvr"><span>Balance after all planned bills</span><b class="num ' + (st.inc - planned - otherSum < 0 ? 'negt' : '') + '">' + signMoney(st.inc - planned - otherSum) + '</b></div></div></section>';
    h += '<section class="card"><h3>Bills · headers and what you pay</h3><p class="note">Tap the circle when paid. Tap a bill to edit it. Tap the paperclip to add proof of payment. Tap + on a header to add a bill under it.</p><div class="tbl">' + tableHtml(lines) + '</div><div class="actions two"><button class="btn ghost" data-action="line-new">Add a bill</button><button class="btn ghost" data-action="hdr-new">Add a header</button></div></section>';
  }
  h += '<section class="card"><h3>Income</h3>' + (incomeTx.length ? '<div class="list">' + incomeTx.map(t => txRow(t, true)).join('') + '</div>' : '<div class="empty">No income recorded this month.</div>') + '<div class="actions"><button class="btn ghost" data-action="add-income">Add income</button></div></section>';
  if (other.length) h += '<section class="card"><h3>Other spending (not in the bill list)</h3><div class="list">' + other.sort((a, b) => b.date.localeCompare(a.date)).map(t => txRow(t, true)).join('') + '</div></section>';
  h += '<div class="actions two"><button class="btn ghost" data-action="bills-manage">Standard bills</button><button class="btn ghost" data-action="cats">Manage headers</button></div>';
  return h;
}
function catChips(selId, action, from) {
  return '<div class="chips">' + S.cats.filter(c => c.type === 'expense').map(c => '<button class="chip ' + (selId === c.id ? 'on' : '') + '" data-action="' + action + '" data-id="' + esc(c.id) + '"><span>' + esc(c.icon) + '</span>' + esc(c.name) + '</button>').join('') + '<button class="chip" data-action="cat-inline" data-from="' + from + '">+ New category</button></div>';
}
function openLineSheet(id, catId) {
  const l = id ? S.lines.find(x => x.id === id) : null, tx = l && l.txId ? S.tx.find(x => x.id === l.txId) : null;
  S.lineDraft = l ? { id: l.id, month: l.month, name: l.name, catId: l.catId, planned: l.planned ? String(l.planned) : '', paid: l.paid ? String(l.paid) : '', method: l.method || S.lastMethod, date: tx ? tx.date : payDate(l.month), note: l.note || '', payee: l.payee || '', code: l.code || '', addStd: false }
    : { id: null, month: S.month, name: '', catId: catId || '', planned: '', paid: '', method: S.lastMethod, date: payDate(S.month), note: '', payee: '', code: '', addStd: true };
  renderLineSheet(true);
}
function readLineDraft() { const d = S.lineDraft; if (!d || !$('#lName')) return; d.name = $('#lName').value; d.planned = $('#lPlanned').value; d.paid = $('#lPaid').value; d.method = $('#lMethod').value; d.date = $('#lDate').value; d.note = $('#lNote').value.replace(/\s*\n\s*/g, ' '); d.payee = $('#lPayee').value; d.code = $('#lCode').value; const a = $('#lStd'); if (a) d.addStd = a.checked; }
function renderLineSheet(focus) {
  const d = S.lineDraft, n = d.id ? proofsOf(d.id).length : 0;
  openSheet('<div class="sheet-head"><h2>' + (d.id ? 'Edit bill' : 'Add a bill') + ' · ' + monthShort(d.month) + '</h2><button class="x" data-action="close" aria-label="Close">✕</button></div>' +
    '<label class="f">Bill name<input id="lName" maxlength="50" placeholder="e.g. House Rent" value="' + esc(d.name) + '"></label><div class="lbl" style="margin-top:14px">Header (category)</div>' + catChips(d.catId, 'line-cat', 'line') +
    '<div class="row2"><label class="f">Planned (' + esc(S.settings.currency) + ')<input id="lPlanned" inputmode="decimal" placeholder="0" value="' + esc(d.planned) + '"></label><label class="f">Paid (' + esc(S.settings.currency) + ')<input id="lPaid" inputmode="decimal" placeholder="0" value="' + esc(d.paid) + '"></label></div>' +
    '<button class="btn ghost block" data-action="line-fullpaid" style="margin-bottom:12px">Mark fully paid</button>' +
    '<div class="row2"><label class="f">Paid via<select id="lMethod">' + METHODS.map(m => '<option' + (m === d.method ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></label><label class="f">Date paid<input type="date" id="lDate" min="' + d.month + '-01" max="' + lastDay(d.month) + '" value="' + esc(d.date) + '"></label></div>' +
    '<div class="row2"><label class="f">Paid to<input id="lPayee" maxlength="40" placeholder="name, optional" value="' + esc(d.payee) + '"></label><label class="f">M-Pesa code<input id="lCode" maxlength="12" autocapitalize="characters" autocomplete="off" placeholder="optional" value="' + esc(d.code) + '"></label></div>' +
    '<label class="f">Note<textarea id="lNote" class="ta" rows="2" maxlength="80" placeholder="optional">' + esc(d.note) + '</textarea></label>' +
    (d.id ? '' : '<label style="display:flex;gap:10px;align-items:center;margin-top:14px;color:var(--muted)"><input type="checkbox" id="lStd" style="width:20px;height:20px"' + (d.addStd ? ' checked' : '') + '> Also add to my standard bills</label>') +
    '<button class="btn ghost block" data-action="line-proofs" style="margin-top:14px">' + CLIP + ' ' + (d.id ? 'Proof of payment (' + n + ')' : 'Save and add proof of payment') + '</button>' +
    '<div class="actions ' + (d.id ? 'two' : '') + '">' + (d.id ? '<button class="btn danger" data-action="line-del">Remove</button>' : '') + '<button class="btn" data-action="line-save">Save</button></div>');
  if (focus && !d.id) setTimeout(() => { const a = $('#lName'); if (a) a.focus(); }, 60);
}
function codeTaken(code, lineId, forProof) {
  if (!code) return null;
  const p = S.proofs.find(x => x.code === code && (forProof || x.lineId !== lineId));
  if (p) return S.lines.find(l => l.id === p.lineId) || { name: 'another bill', month: S.month };
  return S.lines.find(l => l.code === code && l.id !== lineId) || null;
}
const dupMsg = (code, l) => 'M-Pesa code ' + code + ' is already recorded on "' + l.name + '" · ' + monthLabel(l.month) + '.';
async function saveLine(thenProofs) {
  readLineDraft(); const d = S.lineDraft, name = d.name.trim();
  if (!name) return toast('Give the bill a name');
  if (!d.catId) return toast('Pick a header');
  const planned = d.planned.trim() ? evalAmount(d.planned) : 0, paid = d.paid.trim() ? evalAmount(d.paid) : 0;
  if (planned === null || planned < 0 || paid === null || paid < 0) return toast('Check the amounts');
  if (paid > 0 && !(/^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.date.startsWith(d.month))) return toast('Date paid must be in ' + monthLabel(d.month));
  const code = (d.code || '').replace(/\s+/g, '').toUpperCase();
  if (code && !/^[A-Z0-9]{8,12}$/.test(code)) return toast('Check the M-Pesa code');
  const dup = codeTaken(code, d.id, false); if (dup) return toast(dupMsg(code, dup));
  const payee = d.payee.trim(), r2 = n => Math.round(n * 100) / 100; let l;
  if (d.id) { l = S.lines.find(x => x.id === d.id); Object.assign(l, { name, catId: d.catId, planned: r2(planned), paid: r2(paid), method: d.method, note: d.note.trim(), payee, code }); }
  else {
    l = { id: 'l_' + uid(), month: d.month, billId: null, name, catId: d.catId, planned: r2(planned), paid: r2(paid), method: d.method, note: d.note.trim(), payee, code, order: Math.max(-1, ...S.lines.filter(x => x.month === d.month).map(x => x.order || 0)) + 1, txId: null };
    S.lines.push(l);
    if (d.addStd) { const b = { id: 'b_' + uid(), name, catId: d.catId, planned: r2(planned), method: d.method, order: S.bills.length }; S.bills.push(b); l.billId = b.id; await pBill(b); }
  }
  S.lastMethod = d.method || S.lastMethod;
  await syncLineTx(l, d.date); await pLine([l]); S.month = d.month; render();
  if (thenProofs === true) { toast('Saved'); openProofs(l.id); } else { closeSheet(); toast('Saved'); }
}
async function delLine() {
  const d = S.lineDraft; if (!d.id) return;
  const np = proofsOf(d.id).length;
  if (!await ask('Remove "' + d.name + '" from ' + monthLabel(d.month) + '?' + (d.paid ? ' Its payment will be removed from your spending too.' : '') + (np ? ' Its ' + np + ' attached proof' + (np > 1 ? 's' : '') + ' will be deleted.' : ''), 'Remove', true)) return;
  const l = S.lines.find(x => x.id === d.id); l.paid = 0; await syncLineTx(l);
  for (const p of proofsOf(d.id)) { S.proofs = S.proofs.filter(x => x.id !== p.id); await pProofDel(p.id); }
  S.lines = S.lines.filter(x => x.id !== d.id); await pLineDel(d.id); closeSheet(); toast('Removed'); render();
}
/* standard bills */
function openBillsManager() {
  const list = S.bills.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  openSheet('<div class="sheet-head"><h2>Standard bills</h2><button class="x" data-action="close" aria-label="Close">✕</button></div><p class="note">Every new month starts from this list. Changes here do not alter months already started.</p>' +
    '<div class="list">' + (list.length ? list.map(b => { const c = catById(b.catId); return '<button class="tx" data-action="bill-edit" data-id="' + esc(b.id) + '"><span class="ic" style="background:' + tint(catColor(c), .2) + '">' + esc(c.icon) + '</span><span class="mid"><div class="t1">' + esc(b.name) + '</div><div class="t2">' + esc(c.name) + (b.method ? ' · ' + esc(b.method) : '') + '</div></span><span class="amt num out">' + (b.planned > 0 ? fmt(b.planned) : '–') + '</span></button>'; }).join('') : '<div class="empty">No standard bills yet.</div>') + '</div>' +
    '<div class="actions"><button class="btn" data-action="bill-new">Add a standard bill</button><button class="btn ghost" data-action="plan-create">Add missing bills to ' + monthLabel(S.month) + '</button></div>');
}
function openBillForm(id) {
  const b = id ? S.bills.find(x => x.id === id) : null;
  S.billDraft = b ? { id: b.id, name: b.name, catId: b.catId, planned: b.planned ? String(b.planned) : '', method: b.method || '' } : { id: null, name: '', catId: '', planned: '', method: '' };
  renderBillForm();
}
function readBillDraft() { const d = S.billDraft; if (!d || !$('#bName')) return; d.name = $('#bName').value; d.planned = $('#bPlanned').value; d.method = $('#bMethod').value; }
function renderBillForm() {
  const d = S.billDraft;
  openSheet('<div class="sheet-head"><h2>' + (d.id ? 'Edit standard bill' : 'New standard bill') + '</h2><button class="x" data-action="bills-manage" aria-label="Back">‹</button></div>' +
    '<label class="f">Bill name<input id="bName" maxlength="50" value="' + esc(d.name) + '"></label><div class="lbl" style="margin-top:14px">Category</div>' + catChips(d.catId, 'bill-cat', 'bill') +
    '<div class="row2"><label class="f">Usual amount (' + esc(S.settings.currency) + ')<input id="bPlanned" inputmode="decimal" placeholder="0" value="' + esc(d.planned) + '"></label><label class="f">Usually paid via<select id="bMethod"><option value="">Not set</option>' + METHODS.map(m => '<option' + (m === d.method ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></label></div>' +
    '<div class="actions ' + (d.id ? 'two' : '') + '">' + (d.id ? '<button class="btn danger" data-action="bill-del">Delete</button>' : '') + '<button class="btn" data-action="bill-save">Save</button></div>');
}
async function saveBill() {
  readBillDraft(); const d = S.billDraft, name = d.name.trim();
  if (!name) return toast('Give the bill a name');
  if (!d.catId) return toast('Pick a category');
  const planned = d.planned.trim() ? evalAmount(d.planned) : 0; if (planned === null || planned < 0) return toast('Check the amount');
  let b;
  if (d.id) { b = S.bills.find(x => x.id === d.id); Object.assign(b, { name, catId: d.catId, planned: Math.round(planned * 100) / 100, method: d.method }); }
  else { b = { id: 'b_' + uid(), name, catId: d.catId, planned: Math.round(planned * 100) / 100, method: d.method, order: S.bills.length }; S.bills.push(b); }
  await pBill(b); toast('Saved'); openBillsManager();
}
async function delBill() {
  const d = S.billDraft; if (!d.id) return;
  if (!await ask('Delete "' + d.name + '" from your standard bills? Months already started keep it.', 'Delete', true)) return;
  S.bills = S.bills.filter(x => x.id !== d.id); S.lines.forEach(l => { if (l.billId === d.id) l.billId = null; }); await pBillDel(d.id); toast('Deleted'); openBillsManager();
}
function billsPrintHtml() {
  const lines = monthLines(S.month); if (!lines.length) return '';
  return '<h2>Bills: planned and paid</h2><table><tr><th style="text-align:left">Bill</th><th style="text-align:left">Category</th><th style="text-align:right">Planned</th><th style="text-align:right">Paid</th></tr>' +
    lines.map(l => '<tr><td>' + esc(l.name) + '</td><td>' + esc(catById(l.catId).name) + '</td><td style="text-align:right">' + (l.planned > 0 ? fmt(l.planned) : '–') + '</td><td style="text-align:right">' + (l.paid > 0 ? fmt(l.paid) : '–') + '</td></tr>').join('') +
    '<tr><td><b>Total</b></td><td></td><td style="text-align:right"><b>' + fmt(sumBy(lines, l => l.planned)) + '</b></td><td style="text-align:right"><b>' + fmt(sumBy(lines, l => l.paid)) + '</b></td></tr></table>';
}

/* ---------- proof of payment ---------- */
const KIND_ICON = { sms: '💬', pdf: '📄', image: '🖼️' };
const kbSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const MON3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function titleCase(s) { return (s === s.toLowerCase() || s === s.toUpperCase()) ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : s; }
function cleanPayee(s) { return titleCase(String(s).replace(/\s*\+?\d[\d ]{7,}\s*$/, '').replace(/\s+for account.*$/i, '').replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim()); }
function isoDate(d, m, y) { y = +y; if (y < 100) y += 2000; return y + '-' + pad2(+m) + '-' + pad2(+d); }
function parseMpesaSms(raw) {
  const t = String(raw).replace(/\s+/g, ' ').trim(), o = { code: '', amount: 0, date: '', payee: '', dir: '' };
  const num = s => parseFloat(String(s).replace(/,/g, ''));
  let m = t.match(/\b([A-Z0-9]{10})\s+Confirmed/i); if (m) o.code = m[1].toUpperCase();
  if ((m = t.match(/Ksh\.?\s?([\d,]+(?:\.\d+)?)\s+(?:sent to|paid to)\s+(.+?)\s+on\s+\d/i))) { o.dir = 'sent'; o.amount = num(m[1]); o.payee = cleanPayee(m[2]); }
  else if ((m = t.match(/You bought Ksh\.?\s?([\d,]+(?:\.\d+)?)\s+of airtime/i))) { o.dir = 'sent'; o.amount = num(m[1]); o.payee = 'Airtime'; }
  else if ((m = t.match(/Ksh\.?\s?([\d,]+(?:\.\d+)?)\s+withdrawn from\s+(.+?)\s+on\s+\d/i))) { o.dir = 'sent'; o.amount = num(m[1]); o.payee = cleanPayee(m[2]); }
  else if ((m = t.match(/received Ksh\.?\s?([\d,]+(?:\.\d+)?)\s+from\s+(.+?)\s+on\s+\d/i))) { o.dir = 'received'; o.amount = num(m[1]); o.payee = cleanPayee(m[2]); }
  m = t.match(/\bon\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i); if (m) o.date = isoDate(m[1], m[2], m[3]);
  return o;
}
function parseMpesaPdf(txt) {
  const t = String(txt).replace(/\s+/g, ' ').trim(), o = { code: '', amount: 0, date: '', payee: '', dir: 'sent' };
  let m = t.match(/Transaction No\.?:?\s*([A-Z0-9]{10})/i); if (m) o.code = m[1].toUpperCase();
  if ((m = t.match(/Total Amount Paid:?\s*(?:KES|Ksh\.?)?\s*([\d,]+(?:\.\d+)?)/i))) o.amount = parseFloat(m[1].replace(/,/g, ''));
  if ((m = t.match(/(?:Sent To|Paid To):?\s*(.+?)\s+(?:Total Amount|Transaction No|Payment Type|Phone Number|Date:|Hi )/i))) o.payee = cleanPayee(m[1]);
  if ((m = t.match(/Date:?\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/i))) { const mo = MON3.indexOf(m[2].toLowerCase()); if (mo >= 0) o.date = m[3] + '-' + pad2(mo + 1) + '-' + pad2(+m[1]); }
  return o;
}
function maskSms(raw) {
  let s = String(raw).replace(/\s+/g, ' ').trim();
  const i = s.search(/\s*(New M-?PESA balance|Transaction cost|Amount you can transact)/i); if (i > 0) s = s.slice(0, i).trim();
  return s.replace(/\b(\d{4})\d{2,5}(\d{3})\b/g, '$1***$2');
}
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(s); }); }
async function loadPdfJs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  for (const [a, b] of [['lib/pdf.min.js', 'lib/pdf.worker.min.js'], [base + 'pdf.min.js', base + 'pdf.worker.min.js']]) {
    try { await loadScript(a); window.pdfjsLib.GlobalWorkerOptions.workerSrc = b; return window.pdfjsLib; } catch (e) { /* try next */ }
  }
  throw new Error('pdf.js unavailable');
}
async function pdfText(file) {
  const lib = await loadPdfJs(), doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; let out = '';
  for (let i = 1; i <= Math.min(doc.numPages, 3); i++) { const pg = await doc.getPage(i), tc = await pg.getTextContent(); out += tc.items.map(x => x.str).join(' ') + ' '; }
  return out.replace(/\s+/g, ' ').trim();
}
function shrinkImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const r = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * r)); c.height = Math.max(1, Math.round(img.height * r)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.toBlob(b => { URL.revokeObjectURL(url); b ? res(b) : rej(new Error('img')); }, 'image/jpeg', 0.82); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    img.src = url;
  });
}
function proofHead(title, back, lineId) {
  const l = S.lines.find(x => x.id === lineId);
  return '<div class="sheet-head"><div><h2>' + esc(title) + '</h2>' + (l ? '<div class="note" style="margin:2px 0 0">' + esc(l.name) + ' · ' + monthShort(l.month) + '</div>' : '') + '</div><button class="x" data-action="' + (back ? 'proof-back' : 'close') + '" aria-label="' + (back ? 'Back' : 'Close') + '">' + (back ? '‹' : '✕') + '</button></div>';
}
function openProofs(lineId) {
  const l = S.lines.find(x => x.id === lineId); if (!l) return;
  S.proofLine = lineId; const ps = proofsOf(lineId);
  openSheet(proofHead('Proof of payment', false, lineId) +
    (ps.length ? '<div class="plist">' + ps.map(p => '<div class="prow"><button class="pmain" data-action="proof-view" data-id="' + p.id + '"><span class="ic">' + KIND_ICON[p.kind] + '</span><span class="mid"><div class="t1">' + esc(p.code || p.name) + '</div><div class="t2">' + esc((p.kind === 'sms' ? 'M-Pesa message' : p.kind === 'pdf' ? 'Receipt PDF' : 'Photo') + (p.amount ? ' · ' + fmt(p.amount) : '') + (p.date ? ' · ' + p.date : '')) + '</div></span></button><button class="x" data-action="proof-del" data-id="' + p.id + '" aria-label="Remove this proof">✕</button></div>').join('') + '</div>' : '<div class="empty">No proof attached yet. Adding one is optional.</div>') +
    '<div class="actions"><button class="btn" data-action="proof-sms">Paste M-Pesa SMS</button><label class="btn ghost">Upload receipt PDF<input type="file" id="proofPdf" accept="application/pdf,.pdf" hidden></label><label class="btn ghost">Photo or screenshot<input type="file" id="proofImg" accept="image/*" hidden></label></div>' +
    '<p class="note" style="margin-top:12px">Pasted messages and receipt PDFs are read to fill in the code, amount, date and name. Photos and screenshots are attached only. Everything stays on this phone.</p>');
}
async function viewProof(id) {
  const p = S.proofs.find(x => x.id === id); if (!p) return;
  let body = '';
  if (p.kind === 'sms') body = '<div class="smsbox">' + esc(p.text) + '</div>';
  else {
    const blob = await getBlob(id);
    if (!blob) body = '<div class="warnbox">The file for this proof is not on this phone. It was probably not included in the backup that was restored.</div>';
    else {
      if (S.blobUrl) URL.revokeObjectURL(S.blobUrl);
      S.blobUrl = URL.createObjectURL(blob);
      body = p.kind === 'image' ? '<img class="pimg" src="' + S.blobUrl + '" alt="Proof of payment">' : '<div class="actions"><a class="btn" href="' + S.blobUrl + '" target="_blank" rel="noopener">Open PDF</a><button class="btn ghost" data-action="proof-save" data-id="' + id + '">Save a copy</button></div>';
    }
  }
  const kv = (a, b) => b ? '<div class="kvr"><span>' + a + '</span><b>' + esc(b) + '</b></div>' : '';
  openSheet(proofHead(p.code || p.name, true, p.lineId) + '<div>' + kv('M-Pesa code', p.code) + kv('Amount', p.amount > 0 ? money(p.amount) : '') + kv('Date', p.date) + kv('Paid to', p.payee) + kv('File', p.kind === 'sms' ? '' : p.name + ' · ' + kbSize(p.size || 0)) + '</div>' + body);
}
function openSmsSheet() {
  openSheet(proofHead('Paste M-Pesa SMS', true, S.proofLine) + '<p class="note">Paste the M-Pesa confirmation message. The balance, fee and phone number are left out when it is saved.</p><textarea id="smsText" placeholder="ULEE7645YV Confirmed. Ksh700.00 sent to …" style="min-height:120px;font-size:14px"></textarea><div class="actions"><button class="btn" data-action="sms-read">Read message</button></div>');
  setTimeout(() => { const a = $('#smsText'); if (a) a.focus(); }, 60);
}
function previewProof() {
  const p = S.pend, l = S.lines.find(x => x.id === p.lineId); if (!l) return closeSheet();
  const dup = codeTaken(p.code, l.id, true), found = p.code || p.amount > 0;
  const kv = (a, b) => '<div class="kvr"><span>' + a + '</span><b class="' + (b ? '' : 'dimt') + '">' + (b ? esc(b) : 'not found') + '</b></div>';
  let h = proofHead(p.pk === 'sms' ? 'Message read' : 'Receipt read', true, l.id) + '<div class="card" style="margin:0 0 12px">' + kv('M-Pesa code', p.code) + kv('Amount', p.amount > 0 ? money(p.amount) : '') + kv('Date', p.date) + kv('Paid to', p.payee) + '</div>';
  if (dup) return openSheet(h + '<div class="warnbox">' + esc(dupMsg(p.code, dup)) + ' Each code can be recorded only once, so this was not added.</div><div class="actions"><button class="btn ghost" data-action="proof-back">Back</button></div>');
  if (!found) h += '<div class="warnbox">Could not read the details from this ' + (p.pk === 'sms' ? 'message' : 'file') + '. You can still attach it as proof.</div>';
  if (p.dir === 'received') h += '<div class="warnbox">This message is money you received, not a payment. You can still attach it as proof.</div>';
  if (p.date && !p.date.startsWith(l.month)) h += '<p class="note">The payment date is in another month. The bill keeps its own month.</p>';
  h += '<div class="actions">';
  if (p.amount > 0 && p.dir !== 'received') {
    if (l.paid > 0) h += '<button class="btn" data-action="proof-commit" data-mode="add">Add ' + esc(money(p.amount)) + ' to paid (now ' + esc(money(l.paid)) + ')</button><button class="btn ghost" data-action="proof-commit" data-mode="replace">Replace paid with ' + esc(money(p.amount)) + '</button>';
    else h += '<button class="btn" data-action="proof-commit" data-mode="replace">Mark paid ' + esc(money(p.amount)) + ' and attach</button>';
  }
  h += '<button class="btn ghost" data-action="proof-commit" data-mode="attach">Attach only</button></div>';
  openSheet(h);
}
async function commitProof(mode) {
  const p = S.pend; if (!p) return; const l = S.lines.find(x => x.id === p.lineId); if (!l) return closeSheet();
  const dup = codeTaken(p.code, l.id, true); if (dup) return toast(dupMsg(p.code, dup));
  const rec = { id: 'p_' + uid(), lineId: l.id, kind: p.pk, name: p.name, code: p.code || '', amount: p.amount || 0, date: p.date || '', payee: p.payee || '', mime: p.mime || '', size: p.size || 0, text: p.text || '', created: Date.now() };
  S.proofs.push(rec);
  try { await pProof(rec, p.blob); } catch (e) { S.proofs = S.proofs.filter(x => x.id !== rec.id); return toast('Could not save the attachment. The phone storage may be full.'); }
  if ((mode === 'add' || mode === 'replace') && p.amount > 0) {
    l.paid = Math.round((mode === 'add' ? (l.paid || 0) + p.amount : p.amount) * 100) / 100;
    if (p.payee) l.payee = p.payee; if (p.code) l.code = p.code; l.method = 'M-Pesa';
    await syncLineTx(l, p.date && p.date.startsWith(l.month) ? p.date : null); await pLine([l]);
  }
  S.pend = null; render(); toast(mode === 'attach' ? 'Proof attached' : 'Payment recorded and proof attached'); openProofs(l.id);
}
async function startPdfProof(file) {
  if (!db) return toast('Attachments need on-device storage, which is not available here.');
  if (file.size > 10485760) return toast('That file is over 10 MB');
  toast('Reading the receipt…');
  let o = { code: '', amount: 0, date: '', payee: '', dir: 'sent' };
  try { o = parseMpesaPdf(await pdfText(file)); } catch (e) { /* attach only */ }
  S.pend = Object.assign({ pk: 'pdf', lineId: S.proofLine, name: file.name, blob: file, mime: 'application/pdf', size: file.size }, o);
  previewProof();
}
async function startImageProof(file) {
  if (!db) return toast('Attachments need on-device storage, which is not available here.');
  let blob; try { blob = await shrinkImage(file); } catch (e) { return toast('Could not open that picture'); }
  S.pend = { pk: 'image', lineId: S.proofLine, name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', blob, mime: 'image/jpeg', size: blob.size, code: '', amount: 0, date: '', payee: '', dir: '' };
  commitProof('attach');
}

/* ---------- add expense (headers with bills beneath) ---------- */
function openAddExpense() {
  const lines = monthLines(S.month);
  openSheet('<div class="sheet-head"><h2>Add expense · ' + monthShort(S.month) + '</h2><button class="x" data-action="close" aria-label="Close">✕</button></div>' +
    '<p class="note">Pick the bill under its header to record what you paid. Tap + to add a new bill under a header.</p>' +
    (lines.length ? '<div class="tbl">' + tableHtml(lines, true) + '</div>' : '<div class="empty">No bills for ' + monthLabel(S.month) + ' yet.</div>' + (S.bills.length ? '<div class="actions"><button class="btn" data-action="plan-create">Start from my standard bills (' + S.bills.length + ')</button></div>' : '')) +
    '<div class="actions two"><button class="btn ghost" data-action="line-new">New bill</button><button class="btn ghost" data-action="hdr-new">New header</button></div>' +
    '<div class="actions"><button class="btn ghost" data-action="oneoff">One-off spending or income (not a bill)</button></div>');
}

/* ---------- first run ---------- */
async function checkSeed() { try { const r = await fetch('seed.json', { cache: 'no-store' }); if (!r.ok) return null; const t = await r.text(), j = JSON.parse(t); return j && j.app === 'nyamnyam-expenses' ? t : null; } catch (e) { return null; } }
function openWelcome() {
  openSheet('<div class="about"><img src="icons/logo-lockup.png" alt="Nyam Nyam Inc - Haraka Upesi"></div><h2 style="text-align:center;margin-bottom:6px">Welcome</h2>' +
    '<p class="note" style="text-align:center">Plan your monthly bills and record what you pay. Your records stay on this phone and work without internet. Anyone who installs the app gets their own private copy.</p>' +
    '<div class="row2"><label class="f">Your name<input id="wName" maxlength="30" placeholder="optional"></label><label class="f">Currency label<input id="wCur" maxlength="6" value="' + esc(S.settings.currency) + '"></label></div>' +
    '<div class="actions"><button class="btn" data-action="welcome-new">Start fresh</button>' + (S.seed ? '<button class="btn ghost" data-action="welcome-seed">Load my existing records</button>' : '') + '<label class="btn ghost">Restore from a backup file<input type="file" id="welcomeRestore" accept=".json,application/json" hidden></label></div>');
}
async function finishWelcome() {
  const n = $('#wName'), c = $('#wCur');
  if (n) { S.settings.name = n.value.trim(); await pSetting('name'); }
  if (c) { S.settings.currency = c.value.trim() || 'KES'; await pSetting('currency'); }
  S.settings.onboarded = true; await pSetting('onboarded');
}

/* ---------- categories ---------- */
function openCats() {
  const grp = type => '<div class="lbl">' + (type === 'expense' ? 'Expense categories' : 'Income categories') + '</div><div class="list">' + S.cats.filter(c => c.type === type).map(c => '<button class="tx" data-action="cat-edit" data-id="' + esc(c.id) + '"><span class="ic" style="background:' + tint(catColor(c), .2) + '">' + esc(c.icon) + '</span><span class="mid"><div class="t1">' + esc(c.name) + '</div><div class="t2">' + S.tx.filter(t => t.catId === c.id).length + ' transactions</div></span><span style="color:var(--dim)">›</span></button>').join('') + '</div>';
  openSheet('<div class="sheet-head"><h2>Categories</h2><button class="x" data-action="close" aria-label="Close">✕</button></div>' + grp('expense') + grp('income') + '<div class="actions"><button class="btn" data-action="cat-new">New category</button></div>');
}
function openCatForm(id, fixed) {
  const c = id ? S.cats.find(x => x.id === id) : { id: null, name: '', icon: '🏷️', type: 'expense', color: S.cats.length % PAL.length };
  S.catDraft = { ...c, fixedType: !!fixed };
  renderCatForm();
}
function renderCatForm() {
  const c = S.catDraft;
  openSheet('<div class="sheet-head"><h2>' + (c.id ? 'Edit category' : 'New category') + '</h2><button class="x" data-action="cat-back" aria-label="Back">‹</button></div>' +
    (c.id || c.fixedType ? '' : '<div class="seg2"><button data-action="cat-type" data-type="expense" class="' + (c.type === 'expense' ? 'on' : '') + '">Expense</button><button data-action="cat-type" data-type="income" class="' + (c.type === 'income' ? 'on' : '') + '">Income</button></div>') +
    '<label class="f">Name<input id="cName" maxlength="40" value="' + esc(c.name) + '"></label><div class="lbl" style="margin-top:12px">Icon</div><input id="cIcon" maxlength="4" value="' + esc(c.icon) + '" style="width:80px;font-size:22px;text-align:center"><div class="emojis">' + EMOJIS.filter((e, i, a) => a.indexOf(e) === i).map(e => '<button data-action="cat-emoji" data-e="' + e + '">' + e + '</button>').join('') + '</div><div class="lbl">Colour</div><div class="swatches">' + PAL.map((p, i) => '<button data-action="cat-color" data-i="' + i + '" class="' + (c.color === i ? 'on' : '') + '" style="background:' + p + '" aria-label="Colour ' + (i + 1) + '"></button>').join('') + '</div>' +
    '<div class="actions ' + (c.id ? 'two' : '') + '">' + (c.id ? '<button class="btn danger" data-action="cat-del">Delete</button>' : '') + '<button class="btn" data-action="cat-save">Save</button></div>');
}
function readCatDraft() { const c = S.catDraft; if ($('#cName')) { c.name = $('#cName').value; c.icon = $('#cIcon').value; } }
async function saveCat() {
  readCatDraft(); const c = S.catDraft; const name = c.name.trim();
  if (!name) return toast('Give the category a name');
  if (S.cats.some(x => x.id !== c.id && x.type === c.type && x.name.toLowerCase() === name.toLowerCase())) return toast('That category already exists');
  const rec = { id: c.id || 'c_' + uid(), name, icon: (c.icon || '🏷️').trim() || '🏷️', type: c.type, color: c.color };
  const i = S.cats.findIndex(x => x.id === rec.id); if (i >= 0) S.cats[i] = rec; else S.cats.push(rec);
  await pCat(rec); toast('Category saved'); render();
  if (S.catBack) { const f = S.catBack; S.catBack = null; f(rec.id); } else openCats();
}
async function delCat() {
  const c = S.catDraft, used = S.tx.filter(t => t.catId === c.id);
  const fallback = S.cats.find(x => x.type === c.type && x.id !== c.id && /^other/i.test(x.name)) || S.cats.find(x => x.type === c.type && x.id !== c.id);
  if (!fallback) return toast('Keep at least one ' + c.type + ' category');
  if (!await ask('Delete "' + c.name + '"?' + (used.length ? ' Its ' + used.length + ' transactions will move to "' + fallback.name + '".' : ''), 'Delete', true)) return;
  used.forEach(t => t.catId = fallback.id); if (used.length) await pTx(used);
  const ul = S.lines.filter(l => l.catId === c.id); ul.forEach(l => l.catId = fallback.id); if (ul.length) await pLine(ul);
  for (const b of S.bills.filter(b => b.catId === c.id)) { b.catId = fallback.id; await pBill(b); }
  S.cats = S.cats.filter(x => x.id !== c.id); await pCatDel(c.id); delete S.budgets[c.id]; await pBudget(c.id);
  toast('Category deleted'); openCats(); render();
}

/* ---------- import ---------- */
const IMP = { wb: null, sheet: '', rows: [], hdr: 0, map: {}, mode: 'exp', dayFirst: true, skipDup: true };
const FIELDS = [['date', 'Date'], ['amount', 'Amount'], ['category', 'Category'], ['note', 'Description / note'], ['type', 'Type (income / expense)'], ['inc', 'Income column'], ['exp', 'Expense column'], ['method', 'Payment method']];
function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function openImport() {
  openSheet('<div class="sheet-head"><h2>Import from Excel / CSV</h2><button class="x" data-action="close" aria-label="Close">✕</button></div><p class="note">Choose your file (.xlsx, .xls, .csv). Nothing leaves your phone. You will match the columns before anything is added.</p><input type="file" id="impFile" accept=".xlsx,.xls,.xlsm,.csv,.ods"><div id="impBody"></div>');
}
function impGuess(headers) {
  const rx = {
    date: /date|day\b|when|tarehe/i, amount: /^(amount|amt|value|cost|price|total|kes|ksh|sum)\b|amount/i,
    category: /categor|head\b|class|group|expense type|spent on/i, note: /desc|note|detail|narrat|particular|item|memo|remark|purpose|payee|name|comment/i,
    type: /^type$|income.?\/?.?expense|dr.?\/?.?cr|flow|nature|in.?\/?.?out/i, inc: /^(income|credit|cr|deposit|received|money in|in)$/i, exp: /^(expense|expenses|debit|dr|spent|paid|withdraw|money out|out)$/i, method: /method|mode|channel|payment|paid (via|by|with)/i
  };
  const map = {}, used = new Set();
  ['date', 'type', 'inc', 'exp', 'amount', 'category', 'method', 'note'].forEach(f => {
    const i = headers.findIndex((h, k) => !used.has(k) && h && rx[f].test(String(h).trim()));
    if (i >= 0) { map[f] = i; used.add(i); }
  });
  if (map.inc !== undefined && map.exp !== undefined) delete map.amount;
  return map;
}
function impDetectHeader(rows) {
  for (let i = 0; i < Math.min(rows.length - 1, 15); i++) { const r = rows[i]; const txt = r.filter(c => typeof c === 'string' && c.trim() && isNaN(Number(c.replace(/,/g, '')))).length; if (txt >= 2 && txt >= r.filter(c => c !== '').length * .6) return i; }
  return 0;
}
async function impLoad(file) {
  const body = $('#impBody'); body.innerHTML = '<p class="note">Reading…</p>';
  try {
    const buf = await file.arrayBuffer();
    IMP.wb = XLSX.read(buf, { type: 'array', cellDates: true });
  } catch (e) { body.innerHTML = '<div class="warnbox">Could not read that file. Try saving it as .xlsx or .csv.</div>'; return; }
  IMP.sheet = IMP.wb.SheetNames.slice().sort((a, b) => XLSX.utils.sheet_to_json(IMP.wb.Sheets[b], { header: 1 }).length - XLSX.utils.sheet_to_json(IMP.wb.Sheets[a], { header: 1 }).length)[0];
  impSheet();
}
function impSheet() {
  IMP.rows = XLSX.utils.sheet_to_json(IMP.wb.Sheets[IMP.sheet], { header: 1, raw: true, defval: '', blankrows: false });
  IMP.hdr = impDetectHeader(IMP.rows);
  impRemap(); impRender();
}
function impRemap() { IMP.map = impGuess((IMP.rows[IMP.hdr] || []).map(String)); }
function impRender() {
  const hdr = (IMP.rows[IMP.hdr] || []), ncol = Math.max(hdr.length, ...IMP.rows.slice(IMP.hdr, IMP.hdr + 30).map(r => r.length));
  const opts = sel => '<option value="">— none —</option>' + Array.from({ length: ncol }, (_, i) => '<option value="' + i + '"' + (String(sel) === String(i) ? ' selected' : '') + '>' + colName(i) + ' · ' + esc(String(hdr[i] === undefined || hdr[i] === '' ? '(blank)' : hdr[i]).slice(0, 22)) + '</option>').join('');
  $('#impBody').innerHTML = '<div class="row2" style="margin-top:12px">' +
    (IMP.wb.SheetNames.length > 1 ? '<label class="f">Sheet<select id="impSheet">' + IMP.wb.SheetNames.map(n => '<option' + (n === IMP.sheet ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' : '<div></div>') +
    '<label class="f">Header row (blank rows ignored)<input id="impHdr" type="number" min="1" max="50" value="' + (IMP.hdr + 1) + '"></label></div>' +
    '<div class="map">' + FIELDS.map(f => '<label class="f">' + f[1] + '<select data-imp="' + f[0] + '">' + opts(IMP.map[f[0]]) + '</select></label>').join('') + '</div>' +
    '<div class="row2" style="margin-top:12px"><label class="f">Dates are<select id="impDay"><option value="1"' + (IMP.dayFirst ? ' selected' : '') + '>Day first (31/12/2025)</option><option value="0"' + (!IMP.dayFirst ? ' selected' : '') + '>Month first (12/31/2025)</option></select></label>' +
    '<label class="f">If no type column<select id="impMode"><option value="exp"' + (IMP.mode === 'exp' ? ' selected' : '') + '>All rows are expenses</option><option value="inc"' + (IMP.mode === 'inc' ? ' selected' : '') + '>All rows are income</option><option value="sign"' + (IMP.mode === 'sign' ? ' selected' : '') + '>Positive = income, negative = expense</option></select></label></div>' +
    '<label style="display:flex;gap:10px;align-items:center;margin:12px 0;color:var(--muted)"><input type="checkbox" id="impDup" style="width:20px;height:20px"' + (IMP.skipDup ? ' checked' : '') + '> Skip rows already in the app</label><div id="impPreview"></div>';
  impPreview();
}
function parseDate(v, dayFirst) {
  if (v === '' || v == null) return null;
  const mk = (y, m, d) => { if (y < 100) y += 2000; if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null; const dt = new Date(y, m - 1, d); if (dt.getMonth() !== m - 1) return null; return y + '-' + pad2(m) + '-' + pad2(d); };
  if (v instanceof Date) { if (isNaN(v)) return null; const x = new Date(v.getTime() + 12 * 3600 * 1000); return mk(x.getFullYear(), x.getMonth() + 1, x.getDate()); }
  if (typeof v === 'number') { if (v > 20000 && v < 80000) { const x = new Date(Math.round((v - 25569) * 86400) * 1000); return mk(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()); } return null; }
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return mk(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/))) { let a = +m[1], b = +m[2]; if (a > 12) return mk(+m[3], b, a); if (b > 12) return mk(+m[3], a, b); return dayFirst ? mk(+m[3], b, a) : mk(+m[3], a, b); }
  const mi = n => MN.findIndex(x => x.slice(0, 3).toLowerCase() === n.slice(0, 3).toLowerCase()) + 1;
  if ((m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-.,]+([A-Za-z]{3,9})[\s\-.,]+(\d{2,4})/)) && mi(m[2])) return mk(+m[3], mi(m[2]), +m[1]);
  if ((m = s.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/)) && mi(m[1])) return mk(+m[3], mi(m[1]), +m[2]);
  return null;
}
function parseAmount(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (v === '' || v == null) return null;
  let s = String(v).trim(), neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bdr\b/i.test(s);
  s = s.replace(/[^\d.,]/g, '').replace(/,/g, '');
  if (!s) return null; const n = parseFloat(s); if (!isFinite(n)) return null; return neg ? -n : n;
}
function findCatId(name, type, create, plan) {
  const nm = String(name || '').trim() || 'Other';
  const lc = nm.toLowerCase();
  let c = S.cats.find(x => x.type === type && x.name.toLowerCase() === lc) || plan.find(x => x.type === type && x.name.toLowerCase() === lc) ||
    (lc.length >= 3 ? S.cats.find(x => x.type === type && x.name.toLowerCase().startsWith(lc + ' ')) : null);
  if (!c) { c = { id: 'c_' + uid(), name: nm.slice(0, 40), icon: '🏷️', type, color: (S.cats.length + plan.length) % PAL.length }; plan.push(c); }
  return c;
}
function impBuild() {
  const M = IMP.map, rows = IMP.rows.slice(IMP.hdr + 1), out = [], skipped = { date: 0, amount: 0 }, plan = [];
  const g = (r, k) => (M[k] === undefined || M[k] === '' ? '' : r[M[k]]);
  rows.forEach(r => {
    if (r.every(c => c === '')) return;
    const date = parseDate(g(r, 'date'), IMP.dayFirst); if (!date) { skipped.date++; return; }
    let amt = null, type = 'expense';
    if (M.inc !== undefined && M.inc !== '' && M.exp !== undefined && M.exp !== '') {
      const i = parseAmount(g(r, 'inc')), e = parseAmount(g(r, 'exp'));
      if (i && Math.abs(i) > 0 && !(e && Math.abs(e) > 0)) { amt = Math.abs(i); type = 'income'; } else if (e && Math.abs(e) > 0) { amt = Math.abs(e); type = 'expense'; }
    } else {
      const a = parseAmount(g(r, 'amount')); if (a !== null && a !== 0) {
        if (M.type !== undefined && M.type !== '') type = /^\s*(in|inc|income|credit|cr|deposit|receipt|received|salary|\+)/i.test(String(g(r, 'type'))) ? 'income' : 'expense';
        else if (IMP.mode === 'inc') type = 'income'; else if (IMP.mode === 'sign') type = a > 0 ? 'income' : 'expense';
        else type = /^(salary|salaries|wages?|income|business income|bonus|commission|dividends?|interest|allowance|gifts?|other income)$/i.test(String(g(r, 'category')).trim()) ? 'income' : 'expense';
        amt = Math.abs(a);
      }
    }
    if (!amt) { skipped.amount++; return; }
    const cat = findCatId(g(r, 'category'), type, true, plan);
    const mraw = String(g(r, 'method') || '').toLowerCase().replace(/[^a-z]/g, '');
    const method = /mpesa|safaricom|mobile/.test(mraw) ? 'M-Pesa' : /cash/.test(mraw) ? 'Cash' : /bank|eft|cheque|transfer/.test(mraw) ? 'Bank' : /card|visa|master/.test(mraw) ? 'Card' : 'Other';
    out.push({ date, type, amount: Math.round(amt * 100) / 100, cat, note: String(g(r, 'note') || '').trim().slice(0, 120), method });
  });
  return { out, skipped, plan };
}
function impPreview() {
  const b = impBuild(), key = (d, t, a, cid, n) => [d, t, a.toFixed(2), cid, n.toLowerCase()].join('|');
  const have = new Set(S.tx.map(t => key(t.date, t.type, t.amount, t.catId, t.note || '')));
  const fresh = IMP.skipDup ? b.out.filter(o => !have.has(key(o.date, o.type, o.amount, o.cat.id, o.note))) : b.out;
  b.fresh = fresh; IMP.built = b;
  const inc = fresh.filter(o => o.type === 'income').length;
  $('#impPreview').innerHTML = (b.out.length ? '<div class="note"><b>' + fresh.length + '</b> rows ready to import (' + (fresh.length - inc) + ' expenses, ' + inc + ' income)' + (b.out.length - fresh.length ? ', ' + (b.out.length - fresh.length) + ' already in the app' : '') + (b.skipped.date || b.skipped.amount ? '. Skipped: ' + b.skipped.date + ' without a readable date, ' + b.skipped.amount + ' without an amount' : '') + (b.plan.length ? '. ' + b.plan.length + ' new categories will be created' : '') + '.</div>' : '<div class="warnbox">No usable rows yet. Check the header row and that Date and Amount (or Income and Expense) are matched.</div>') +
    (fresh.length ? '<div class="prev"><table><tr><th>Date</th><th>Category</th><th>Note</th><th>Amount</th></tr>' + fresh.slice(0, 6).map(o => '<tr><td>' + o.date + '</td><td>' + esc(o.cat.name) + '</td><td>' + esc(o.note.slice(0, 24)) + '</td><td class="num">' + (o.type === 'income' ? '+' : '') + fmt(o.amount) + '</td></tr>').join('') + '</table></div>' : '') +
    '<div class="actions"><button class="btn" data-action="imp-go"' + (fresh.length ? '' : ' disabled') + '>Import ' + fresh.length + ' rows</button></div>';
}
async function impGo() {
  const b = IMP.built; if (!b || !b.fresh.length) return;
  const newCats = b.plan.filter(c => b.fresh.some(o => o.cat === c));
  newCats.forEach(c => S.cats.push(c)); for (const c of newCats) await pCat(c);
  const recs = b.fresh.map((o, i) => ({ id: uid() + i, type: o.type, amount: o.amount, catId: o.cat.id, date: o.date, note: o.note, method: o.method, created: Date.now() + i }));
  S.tx.push(...recs); await pTx(recs);
  const latest = recs.map(r => r.date).sort().pop(); S.month = ym(latest);
  closeSheet(); render(); toast('Imported ' + recs.length + ' transactions');
}

/* ---------- export ---------- */
function downloadBlob(name, blob) {
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); return true; } catch (e) { return false; }
}
function exportXlsx() {
  if (!S.tx.length) return toast('Nothing to export yet');
  const wb = XLSX.utils.book_new(), sorted = S.tx.slice().sort((a, b) => a.date.localeCompare(b.date));
  const rows = [['Date', 'Type', 'Category', 'Note', 'Paid via', 'Amount (' + S.settings.currency + ')']].concat(sorted.map(t => { const [y, m, d] = t.date.split('-').map(Number); return [new Date(y, m - 1, d, 12), t.type === 'income' ? 'Income' : 'Expense', catById(t.catId).name, t.note || '', t.method || '', t.amount]; }));
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true }); ws['!cols'] = [{ wch: 12 }, { wch: 9 }, { wch: 24 }, { wch: 36 }, { wch: 10 }, { wch: 14 }];
  for (let r = 2; r <= rows.length; r++) { const c = ws['A' + r]; if (c) c.z = 'yyyy-mm-dd'; const a = ws['F' + r]; if (a) a.z = '#,##0.00'; }
  XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
  const months = [...new Set(S.tx.map(t => ym(t.date)))].sort();
  const sum = [['Month', 'Income', 'Expenses', 'Net', 'Saved % of income']].concat(months.map(m => { const s = stats(m); return [monthLabel(m), s.inc, s.exp, s.inc - s.exp, s.inc > 0 ? Math.round((s.inc - s.exp) / s.inc * 1000) / 10 : '']; }));
  const ws2 = XLSX.utils.aoa_to_sheet(sum); ws2['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }]; XLSX.utils.book_append_sheet(wb, ws2, 'Monthly Summary');
  const ecats = S.cats.filter(c => c.type === 'expense' && S.tx.some(t => t.catId === c.id));
  const mat = [['Category'].concat(months.map(monthLabel)).concat(['Total'])].concat(ecats.map(c => { const vals = months.map(m => stats(m).byCat[c.id] || 0); return [c.name].concat(vals).concat([vals.reduce((a, b) => a + b, 0)]); }));
  const tot = ['Total'].concat(months.map(m => stats(m).exp)); tot.push(tot.slice(1).reduce((a, b) => a + b, 0)); mat.push(tot);
  const ws3 = XLSX.utils.aoa_to_sheet(mat); ws3['!cols'] = [{ wch: 26 }].concat(months.map(() => ({ wch: 14 })), [{ wch: 14 }]); XLSX.utils.book_append_sheet(wb, ws3, 'Spending by Category');
  const yrs = [...new Set(S.tx.map(t => yearOf(t.date)))].sort(), ys = [['Year', 'Income', 'Expenses', 'Net', 'Months with records']].concat(yrs.map(y => { const q = yearStats(y); return [y, q.inc, q.exp, q.inc - q.exp, q.months.size]; }));
  const wsy = XLSX.utils.aoa_to_sheet(ys); wsy['!cols'] = [{ wch: 8 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 18 }]; XLSX.utils.book_append_sheet(wb, wsy, 'Yearly Summary');
  const bud = [['Category', 'Monthly budget']].concat(S.cats.filter(c => c.type === 'expense' && S.budgets[c.id] > 0).map(c => [c.name, S.budgets[c.id]]));
  const ws4 = XLSX.utils.aoa_to_sheet(bud); ws4['!cols'] = [{ wch: 26 }, { wch: 16 }]; XLSX.utils.book_append_sheet(wb, ws4, 'Budgets');
  if (S.lines.length) {
    const bp = [['Month', 'Bill', 'Header', 'Planned', 'Paid', 'Left to pay', 'Paid via', 'Paid to', 'M-Pesa code', 'Proofs']].concat(S.lines.slice().sort((a, b) => a.month.localeCompare(b.month) || (a.order || 0) - (b.order || 0)).map(l => [monthLabel(l.month), l.name, catById(l.catId).name, l.planned || 0, l.paid || 0, Math.max((l.planned || 0) - (l.paid || 0), 0), l.method || '', l.payee || '', l.code || '', proofsOf(l.id).length]));
    const ws5 = XLSX.utils.aoa_to_sheet(bp); ws5['!cols'] = [{ wch: 16 }, { wch: 28 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 8 }]; XLSX.utils.book_append_sheet(wb, ws5, 'Bills Planned vs Paid');
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const ok = downloadBlob('NyamNyam_Expenses_' + todayStr() + '.xlsx', new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  toast(ok ? 'Excel file created' : 'Download was blocked here. Open the installed app to export.');
}
function exportPdf() {
  const st = stats(S.month), rows = Object.keys(st.byCat).map(id => ({ c: catById(id), v: st.byCat[id], b: S.budgets[id] || 0 })).sort((a, b) => b.v - a.v);
  const list = st.list.slice().sort((a, b) => a.date.localeCompare(b.date));
  $('#printReport').innerHTML = '<div class="ban"><img src="icons/logo-lockup.png" alt="Nyam Nyam Inc"></div><h1>Monthly expense report · ' + monthLabel(S.month) + '</h1>' + (S.settings.name ? '<div>Prepared for ' + esc(S.settings.name) + '</div>' : '') +
    '<div class="kv"><div>Income: <b>' + esc(money(st.inc)) + '</b></div><div>Spent: <b>' + esc(money(st.exp)) + '</b></div><div>Balance: <b>' + esc(signMoney(st.bal)) + '</b></div></div>' +
    '<h2>Spending by category</h2><table><tr><th style="text-align:left">Category</th><th style="text-align:right">Spent</th><th style="text-align:right">Share</th><th style="text-align:right">Budget</th></tr>' + rows.map(r => '<tr><td>' + esc(r.c.name) + '</td><td style="text-align:right">' + fmt(r.v) + '</td><td style="text-align:right">' + (r.v / st.exp * 100).toFixed(0) + '%</td><td style="text-align:right">' + (r.b > 0 ? fmt(r.b) + (r.v > r.b ? ' (over)' : '') : '–') + '</td></tr>').join('') + '</table>' +
    '<h2>All transactions (' + list.length + ')</h2><table><tr><th style="text-align:left">Date</th><th style="text-align:left">Category</th><th style="text-align:left">Note</th><th style="text-align:right">Amount</th></tr>' + list.map(t => '<tr><td>' + t.date + '</td><td>' + esc(catById(t.catId).name) + '</td><td>' + esc(t.note || '') + '</td><td style="text-align:right">' + (t.type === 'income' ? '+' : '−') + fmt(t.amount) + '</td></tr>').join('') + '</table>' +
    billsPrintHtml() + '<div class="foot">Nyam Nyam Inc · Haraka Upesi · generated ' + todayStr() + '</div>';
  try { window.print(); } catch (e) { toast('Printing is not available here'); }
}

/* ---------- backup / settings / about ---------- */
function backupObj() { return { app: 'nyamnyam-expenses', version: 3, exported: new Date().toISOString(), settings: S.settings, cats: S.cats, budgets: S.budgets, bills: S.bills, lines: S.lines, proofs: S.proofs, tx: S.tx }; }
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function backupWithFiles() { const o = backupObj(); o.files = {}; for (const p of S.proofs) { if (p.kind === 'sms') continue; const b = await getBlob(p.id); if (b) o.files[p.id] = await blobToDataUrl(b); } return o; }
function openBackup() {
  openSheet('<div class="sheet-head"><h2>Backup & restore</h2><button class="x" data-action="close" aria-label="Close">✕</button></div><p class="note">Your data lives only on this phone. Save a backup now and then, especially before clearing browser data or changing phones.</p><div class="actions"><button class="btn" data-action="backup-dl">Download backup file</button><button class="btn ghost" data-action="backup-dl-files">Download backup with attachments</button><button class="btn ghost" data-action="backup-copy">Copy backup as text</button></div><p class="note" style="margin-top:10px">The normal backup is small and keeps the list of proofs and pasted messages. Choose the one with attachments to also keep your receipt PDFs and photos.</p><div class="lbl" style="margin-top:18px">Restore</div><p class="note">Restoring replaces everything currently in the app.</p><input type="file" id="restoreFile" accept=".json,application/json"><div class="lbl" style="margin-top:12px">…or paste backup text</div><textarea id="restoreText" placeholder="Paste backup text here"></textarea><div class="actions"><button class="btn ghost" data-action="restore-text">Restore from pasted text</button></div>');
}
async function restoreFrom(text, skipAsk) {
  let j; try { j = JSON.parse(text); } catch (e) { return toast('That is not a valid backup'); }
  if (!j || j.app !== 'nyamnyam-expenses' || !Array.isArray(j.tx) || !Array.isArray(j.cats)) return toast('That is not a Nyam Nyam backup');
  if (!skipAsk && !await ask('Replace all current data with this backup (' + j.tx.length + ' transactions)?', 'Restore', true)) return;
  S.tx = j.tx; S.cats = j.cats.length ? j.cats : defaultCats(); S.budgets = j.budgets || {}; S.settings = Object.assign({ currency: 'KES' }, j.settings || {});
  S.bills = Array.isArray(j.bills) ? j.bills : defaultBills(); S.lines = Array.isArray(j.lines) ? j.lines : []; S.proofs = Array.isArray(j.proofs) ? j.proofs : []; S.settings.billsSeeded = true; S.settings.onboarded = true;
  await pReplaceAll();
  if (j.files) for (const id of Object.keys(j.files)) { try { await putBlob(id, await (await fetch(j.files[id])).blob()); } catch (e) { /* skip */ } }
  closeSheet(); render(); toast('Backup restored');
}
function openSettings() {
  openSheet('<div class="sheet-head"><h2>Settings</h2><button class="x" data-action="close" aria-label="Close">✕</button></div><label class="f">Your name<input id="sName" maxlength="30" placeholder="optional" value="' + esc(S.settings.name || '') + '"></label><label class="f" style="margin-top:12px">Currency label<input id="sCur" maxlength="6" value="' + esc(S.settings.currency) + '"></label><p class="note" style="margin-top:8px">Shown before amounts, for example KES, Ksh or USD.</p><div class="actions"><button class="btn" data-action="settings-save">Save</button></div><div class="lbl" style="margin-top:22px">Danger zone</div><div class="actions"><button class="btn danger" data-action="erase">Erase all data on this phone</button></div>');
}
function openAbout() {
  openSheet('<div class="sheet-head"><h2>About</h2><button class="x" data-action="close" aria-label="Close">✕</button></div><div class="about"><img src="icons/logo-lockup.png" alt="Nyam Nyam Inc - Haraka Upesi"><p class="note">Nyam Nyam Expense Tracker · version ' + APP_VER + '<br>Private by design: your records stay on this phone and work without internet.<br>Storage: ' + (S.persistMode === 'idb' ? 'on-device database' : S.persistMode === 'ls' ? 'browser storage' : 'temporary (not saved)') + '</p></div>');
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]'); if (!el) return;
  const a = el.dataset.action;
  if (a === 'overlay') { if (e.target === el && S.settings.onboarded) closeSheet(); return; }
  switch (a) {
    case 'tab': S.tab = el.dataset.tab; render(); window.scrollTo(0, 0); break;
    case 'open-budgets': S.tab = 'budgets'; render(); window.scrollTo(0, 0); break;
    case 'add-income': openTxSheet(null, { type: 'income' }); break;
    case 'plan-create': { const n = createPlan(S.month); if (S.settings['auto_' + S.month] === undefined) { S.settings['auto_' + S.month] = true; pSetting('auto_' + S.month); } closeSheet(); render(); toast(n ? 'Added ' + n + ' bills to ' + monthLabel(S.month) : 'Nothing to add. All standard bills are already there.'); break; }
    case 'line-new': openLineSheet(null); break;
    case 'line-edit': openLineSheet(el.dataset.id); break;
    case 'line-toggle': toggleLine(el.dataset.id); break;
    case 'line-cat': readLineDraft(); S.lineDraft.catId = el.dataset.id; renderLineSheet(false); break;
    case 'line-fullpaid': { readLineDraft(); const pv = S.lineDraft.planned.trim() ? evalAmount(S.lineDraft.planned) : 0; if (pv > 0) S.lineDraft.paid = String(pv); else toast('Enter the planned amount first'); renderLineSheet(false); break; }
    case 'line-save': saveLine(); break;
    case 'line-del': delLine(); break;
    case 'bills-manage': openBillsManager(); break;
    case 'bill-new': openBillForm(null); break;
    case 'bill-edit': openBillForm(el.dataset.id); break;
    case 'bill-cat': readBillDraft(); S.billDraft.catId = el.dataset.id; renderBillForm(); break;
    case 'bill-save': saveBill(); break;
    case 'bill-del': delBill(); break;
    case 'cat-inline': { const from = el.dataset.from; if (from === 'line') readLineDraft(); else readBillDraft(); S.catBack = id => { const dr = from === 'line' ? S.lineDraft : S.billDraft; if (id) dr.catId = id; if (from === 'line') renderLineSheet(false); else renderBillForm(); }; openCatForm(null, true); break; }
    case 'cat-back': if (S.catBack) { const f = S.catBack; S.catBack = null; f(null); } else openCats(); break;
    case 'iview': S.iview = el.dataset.v; render(); break;
    case 'month-prev': S.month = shiftMonth(S.month, S.tab === 'insights' && S.iview === 'year' ? -12 : -1); render(); break;
    case 'month-next': S.month = shiftMonth(S.month, S.tab === 'insights' && S.iview === 'year' ? 12 : 1); render(); break;
    case 'month-now': S.month = ym(todayStr()); render(); break;
    case 'add': openAddExpense(); break;
    case 'oneoff': openTxSheet(null); break;
    case 'hdr-toggle': S.collapsed[el.dataset.id] = !S.collapsed[el.dataset.id]; render(); break;
    case 'line-new-in': openLineSheet(null, el.dataset.cat); break;
    case 'hdr-new': S.catBack = id => { if (id) openLineSheet(null, id); else closeSheet(); }; openCatForm(null, true); break;
    case 'line-proofs': saveLine(true); break;
    case 'proof-open': openProofs(el.dataset.id); break;
    case 'proof-back': if (S.proofLine) openProofs(S.proofLine); else closeSheet(); break;
    case 'proof-view': viewProof(el.dataset.id); break;
    case 'proof-sms': openSmsSheet(); break;
    case 'sms-read': { const t = $('#smsText').value.trim(); if (!t) return toast('Paste the message first'); const o = parseMpesaSms(t); S.pend = Object.assign({ pk: 'sms', lineId: S.proofLine, name: 'M-Pesa message', text: maskSms(t), size: t.length }, o); previewProof(); break; }
    case 'proof-commit': commitProof(el.dataset.mode); break;
    case 'proof-del': { const p = S.proofs.find(x => x.id === el.dataset.id); if (p && await ask('Remove this proof' + (p.code ? ' (' + p.code + ')' : '') + '? The payment amount stays as it is.', 'Remove', true)) { S.proofs = S.proofs.filter(x => x.id !== p.id); await pProofDel(p.id); render(); openProofs(p.lineId); toast('Proof removed'); } break; }
    case 'proof-save': { const b = await getBlob(el.dataset.id), p = S.proofs.find(x => x.id === el.dataset.id); if (b && p) downloadBlob(p.name, b); break; }
    case 'backup-dl-files': { toast('Preparing backup…'); const o = await backupWithFiles(); const ok = downloadBlob('NyamNyam_Backup_with_attachments_' + todayStr() + '.json', new Blob([JSON.stringify(o)], { type: 'application/json' })); toast(ok ? 'Backup file created' : 'Download blocked here.'); break; }
    case 'welcome-new': await finishWelcome(); closeSheet(); render(); break;
    case 'welcome-seed': if (S.seed) { await finishWelcome(); await restoreFrom(S.seed, true); } break;
    case 'edit-tx': openTxSheet(el.dataset.id); break;
    case 'close': closeSheet(); break;
    case 'type': readDraft(); S.draft.type = el.dataset.type; renderTxSheet(false); break;
    case 'pick-cat': readDraft(); S.draft.catId = el.dataset.id; renderTxSheet(false); break;
    case 'save-tx': saveTx(false); break;
    case 'save-add': saveTx(true); break;
    case 'del-tx': delTx(); break;
    case 'ftype': S.ftype = el.dataset.v; render(); break;
    case 'seg': { document.querySelectorAll('.donut .seg').forEach(s => s.classList.remove('on')); el.classList.add('on'); $('#dcenter').innerHTML = '<small>' + esc(el.dataset.name) + '</small><b class="num">' + esc(el.dataset.val) + '</b><small>' + esc(el.dataset.pct) + '</small>'; break; }
    case 'trend': { const m = el.dataset.m, s = stats(m); $('#trendRead').textContent = monthLabel(m) + ': income ' + money(s.inc) + ' · spent ' + money(s.exp) + ' · net ' + signMoney(s.inc - s.exp); break; }
    case 'day': { const d = +el.dataset.d, s = stats(S.month); $('#dayRead').textContent = dateNice(S.month + '-' + pad2(d)) + ': ' + money(s.byDay[d] || 0); break; }
    case 'import': openImport(); break;
    case 'imp-go': impGo(); break;
    case 'export-xlsx': exportXlsx(); break;
    case 'export-pdf': exportPdf(); break;
    case 'cats': openCats(); break;
    case 'cat-edit': openCatForm(el.dataset.id); break;
    case 'cat-new': openCatForm(null); break;
    case 'cat-type': readCatDraft(); S.catDraft.type = el.dataset.type; renderCatForm(); break;
    case 'cat-emoji': readCatDraft(); S.catDraft.icon = el.dataset.e; renderCatForm(); break;
    case 'cat-color': readCatDraft(); S.catDraft.color = +el.dataset.i; renderCatForm(); break;
    case 'cat-save': saveCat(); break;
    case 'cat-del': delCat(); break;
    case 'backup': openBackup(); break;
    case 'backup-dl': { const ok = downloadBlob('NyamNyam_Backup_' + todayStr() + '.json', new Blob([JSON.stringify(backupObj(), null, 1)], { type: 'application/json' })); toast(ok ? 'Backup file created' : 'Download blocked here. Use Copy backup as text.'); break; }
    case 'backup-copy': { try { await navigator.clipboard.writeText(JSON.stringify(backupObj())); toast('Backup copied. Paste it somewhere safe.'); } catch (err) { toast('Copy was blocked here'); } break; }
    case 'restore-text': restoreFrom($('#restoreText').value); break;
    case 'settings': openSettings(); break;
    case 'settings-save': { const v = $('#sCur').value.trim() || 'KES'; S.settings.currency = v; S.settings.name = $('#sName').value.trim(); await pSetting('currency'); await pSetting('name'); closeSheet(); render(); toast('Saved'); break; }
    case 'erase': if (await ask('Erase every transaction, budget and custom category on this phone? This cannot be undone.', 'Erase everything', true)) { S.tx = []; S.cats = defaultCats(); S.budgets = {}; S.bills = defaultBills(); S.lines = []; S.proofs = []; S.settings.billsSeeded = true; await pReplaceAll(); closeSheet(); render(); toast('All data erased'); } break;
    case 'about': openAbout(); break;
  }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'impFile' && t.files[0]) impLoad(t.files[0]);
  else if (t.id === 'restoreFile' && t.files[0]) restoreFrom(await t.files[0].text());
  else if (t.id === 'welcomeRestore' && t.files[0]) { await finishWelcome(); restoreFrom(await t.files[0].text(), true); }
  else if (t.id === 'proofPdf' && t.files[0]) { const f = t.files[0]; t.value = ''; startPdfProof(f); }
  else if (t.id === 'proofImg' && t.files[0]) { const f = t.files[0]; t.value = ''; startImageProof(f); }
  else if (t.id === 'impSheet') { IMP.sheet = t.value; impSheet(); }
  else if (t.id === 'impHdr') { IMP.hdr = Math.max(0, (parseInt(t.value, 10) || 1) - 1); impRemap(); impRender(); }
  else if (t.dataset && t.dataset.imp) { IMP.map[t.dataset.imp] = t.value === '' ? '' : +t.value; impPreview(); }
  else if (t.id === 'impDay') { IMP.dayFirst = t.value === '1'; impPreview(); }
  else if (t.id === 'impMode') { IMP.mode = t.value; impPreview(); }
  else if (t.id === 'impDup') { IMP.skipDup = t.checked; impPreview(); }
  else if (t.id === 'fcat') { S.fcat = t.value; $('#histList').innerHTML = historyList(); }
  else if (t.classList && t.classList.contains('bud-input')) {
    const v = evalAmount(t.value), id = t.dataset.cat;
    if (v && v > 0) S.budgets[id] = Math.round(v * 100) / 100; else delete S.budgets[id];
    await pBudget(id); render(); toast('Budget saved');
  }
});
const grow = t => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 160) + 'px'; };
new MutationObserver(() => document.querySelectorAll('textarea.ta').forEach(grow)).observe(document.body, { childList: true, subtree: true });
document.addEventListener('input', e => { if (e.target.classList && e.target.classList.contains('ta')) grow(e.target); if (e.target.id === 'q') { S.q = e.target.value; $('#histList').innerHTML = historyList(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#dlg').classList.contains('hidden') || !S.settings.onboarded) return; closeSheet(); } if (e.key === 'Enter' && e.target.id === 'fAmount') { e.preventDefault(); saveTx(false); } });

/* ---------- boot ---------- */
(async function boot() {
  S.month = ym(todayStr());
  await loadAll();
  if (!S.settings.onboarded && (S.tx.length || S.lines.length)) { S.settings.onboarded = true; await pSetting('onboarded'); }
  render();
  if (!S.settings.onboarded) { S.seed = await checkSeed(); setTimeout(openWelcome, 1400); }
  const sp = $('#splash');
  const hide = () => { sp.classList.add('out'); setTimeout(() => sp.remove(), 600); };
  sp.addEventListener('click', hide); setTimeout(hide, 1300);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {} }
})();

})();
