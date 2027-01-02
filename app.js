// =========================================================================
// WORKSHOP PRO v7 — CORE ENGINE, 2-WAY SYNC & CLEAN ENGLISH UI (app.js)
// =========================================================================

const API_URL_KEY = 'wp7_api_url';
const DB_CACHE_KEY = 'wp7_db_cache';
const QUEUE_KEY = 'wp7_sync_queue';
const PIN_HASH_KEY = 'wp7_pin_hash';

let PIN = '';
let DB = { settings:{}, mechanics:[], customers:[], vehicles:[], parts:[], labour:[], jobs:[], payments:[], supplierTx:[] };
let activeTab = 'home';
let boardFilter = 'WIP';
let repTab = 'analysis';
let khataSub = 'parties';
let billParts = [];
let billLabour = [];
let billEarlierPaid = 0;
let billCustId = '';
let selectedFuel = '';

let syncQueue = [];
let isSyncing = false;
let syncTimer = null;
let deferredPWA = null;

const SEG_RULES = {
  LUX: ['bmw','mercedes','benz','audi','volvo','jaguar','land rover','range rover','porsche','lexus','mini','byd','vellfire','defender','camry'],
  D: ['innova','crysta','hycross','fortuner','xuv700','xuv 700','xuv500','harrier','safari','hector','alcazar','compass','meridian','tucson','tiguan','kodiaq','octavia','superb','civic','corolla','hexa','endeavour','gloster','carnival','hilux','marazzo','alturas'],
  C: ['city','verna','ciaz','slavia','virtus','rapid','vento','creta','seltos','grand vitara','hyryder','elevate','kushaq','taigun','astor','curvv','ertiga','xl6','carens','triber','rumion','scorpio','thar','bolero','s-cross','scross','duster','kicks','wr-v','br-v','c3 aircross','basalt'],
  B: ['dzire','amaze','aura','tigor','xcent','zest','aspire','ameo','brezza','venue','sonet','nexon','xuv300','3xo','fronx','taisor','magnite','kiger','ecosport','exter','syros','kylaq','punch'],
  A: ['alto','spresso','s-presso','kwid','wagonr','wagon r','celerio','tiago','santro','eon','ignis','nano','swift','baleno','i10','i20','altroz','glanza','polo','jazz','brio','micra','figo','beat','spark','ritz','estilo','comet','c3']
};

// ==================== GENERAL HELPERS ====================
function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add('hidden'), 2400);
}

function anyModalOpen() {
  return Array.from(document.querySelectorAll('.modal-bg')).some(m => !m.classList.contains('hidden'));
}

function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('hidden');
  el.scrollTop = 0;
  document.body.classList.add('modal-open');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
  if (!anyModalOpen()) document.body.classList.remove('modal-open');
}

function quickPinHash(str) {
  let h = 5381;
  const s = 'wp7_salt_' + String(str || '');
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i);
  return String(h >>> 0);
}

function getApiUrl() {
  try { return (localStorage.getItem(API_URL_KEY) || '').trim(); } catch (e) { return ''; }
}

function setApiUrl(u) {
  try { localStorage.setItem(API_URL_KEY, String(u || '').trim()); } catch (e) {}
}

function toggleApiUrlBox() {
  document.getElementById('apiUrlBox').classList.toggle('hidden');
}

function saveDbCache() {
  try { localStorage.setItem(DB_CACHE_KEY, JSON.stringify(DB)); } catch (e) {}
}

function loadDbCache() {
  try {
    const raw = localStorage.getItem(DB_CACHE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return (d && d.settings && Array.isArray(d.jobs)) ? d : null;
  } catch (e) { return null; }
}

function loadQueue() {
  try { const s = localStorage.getItem(QUEUE_KEY); syncQueue = s ? (JSON.parse(s) || []) : []; } catch (e) { syncQueue = []; }
}

function saveQueue() {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(syncQueue)); } catch (e) {}
  updateSyncPill();
}

function enqueue(fn, args) {
  syncQueue.push({ fn, args });
  saveQueue();
  saveDbCache();
}

function updateSyncPill(customTxt, cls) {
  const el = document.getElementById('syncPill');
  if (!el) return;
  if (customTxt) { el.textContent = customTxt; el.className = 'sync-pill ' + (cls || ''); return; }
  if (isSyncing) { el.textContent = 'Syncing...'; el.className = 'sync-pill pend'; }
  else if (syncQueue.length > 0) { el.textContent = 'Pending (' + syncQueue.length + ')'; el.className = 'sync-pill pend'; }
  else { el.textContent = 'Synced'; el.className = 'sync-pill'; }
}

function isSubseq(tok, word) {
  let i = 0;
  for (let j = 0; j < word.length && i < tok.length; j++) if (word[j] === tok[i]) i++;
  return i === tok.length;
}

function katkaScore(query, text, boostWords) {
  const tokens = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const hay = String(text || '').toLowerCase();
  const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
  let score = 0;
  for (const t of tokens) {
    if (hay.indexOf(t) >= 0) score += 100;
    else if (words.some(w => isSubseq(t, w))) score += 55;
    else return 0;
  }
  if (boostWords && boostWords.length) {
    boostWords.forEach(bw => { if (bw && bw.length > 1 && hay.indexOf(bw.toLowerCase()) >= 0) score += 45; });
  }
  return score || 1;
}

function detectSegment(make, model) {
  const txt = (String(make || '') + ' ' + String(model || '')).toLowerCase();
  if (!txt.trim()) return 'B';
  for (const seg of ['LUX', 'D', 'C', 'B', 'A']) {
    if (SEG_RULES[seg].some(k => txt.indexOf(k) >= 0)) return seg;
  }
  return 'B';
}

function guessPartCategory(name) {
  const s = String(name || '').toLowerCase();
  if (s.includes('oil filter')) return 'Oil Filter';
  if (s.includes('air filter')) return 'Air Filter';
  if (s.includes('ac filter') || s.includes('cabin')) return 'AC Filter';
  if (s.includes('fuel filter') || s.includes('diesel filter')) return 'Fuel Filter';
  if (s.includes('engine oil') || s.includes('5w') || s.includes('0w') || s.includes('10w') || s.includes('15w')) return 'Engine Oil';
  if (s.includes('coolant') || s.includes('fluid') || s.includes('brake oil') || s.includes('gear oil')) return 'Coolant / Fluids';
  if (s.includes('brake') || s.includes('clutch') || s.includes('disc') || s.includes('pad')) return 'Brake / Clutch';
  if (s.includes('shock') || s.includes('strut') || s.includes('arm') || s.includes('link') || s.includes('bush')) return 'Suspension';
  if (s.includes('bulb') || s.includes('relay') || s.includes('sensor') || s.includes('battery') || s.includes('horn') || s.includes('fuse')) return 'Electrical';
  return 'Parts';
}

function nextLocalJobNo(docType) {
  const seq = Number(DB.settings.nextJobSeq) || 101;
  const prefix = docType === 'SALE' ? 'SL' : (docType === 'EST' ? 'EST' : (DB.settings.jobPrefix || 'JC'));
  DB.settings.nextJobSeq = String(seq + 1);
  return prefix + '-' + seq;
}

// ==================== API & TRUE 2-WAY SYNC ====================
async function apiPost(payload) {
  const url = getApiUrl();
  if (!url) throw new Error('Please enter your Google Apps Script /exec API URL.');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow'
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' — Check Web App deployment access (Anyone).');
  const txt = await res.text();
  let json;
  try { json = JSON.parse(txt); } catch (e) {
    throw new Error('Invalid API response. Ensure Code.gs v7 is deployed with "Who has access: Anyone".');
  }
  if (!json.ok) throw new Error(json.error || 'Server error');
  return json;
}

async function syncNow(silent) {
  if (!PIN || isSyncing) return;
  if (silent && syncQueue.length === 0 && anyModalOpen()) return;
  isSyncing = true;
  updateSyncPill();
  try {
    if (syncQueue.length > 0) {
      const batch = syncQueue.slice();
      const res = await apiPost({ action: 'batch', pin: PIN, ops: batch });
      syncQueue = syncQueue.slice(batch.length);
      saveQueue();
      if (syncQueue.length === 0 && res.data) {
        DB = res.data;
        saveDbCache();
        fillSettingsUI();
        renderActiveTab();
      }
    } else {
      const res = await apiPost({ action: 'pull', pin: PIN, since: DB.settings.lastModified || '0' });
      if (!res.unchanged && res.data && syncQueue.length === 0) {
        DB = res.data;
        saveDbCache();
        fillSettingsUI();
        renderActiveTab();
      }
    }
    isSyncing = false;
    updateSyncPill('Synced', '');
    if (!silent) toast('Synced with Google Sheets.');
  } catch (err) {
    isSyncing = false;
    const msg = err && err.message ? err.message : String(err);
    if (msg.indexOf('WRONG_PIN') >= 0) {
      try { localStorage.removeItem(PIN_HASH_KEY); } catch (e) {}
      lockApp();
      document.getElementById('pinErr').textContent = 'PIN changed on another device. Please unlock again.';
    } else {
      updateSyncPill('Sync Error', 'err');
      if (!silent) toast('Sync failed: ' + msg);
    }
  }
}

function startSyncTimer() {
  if (syncTimer) clearInterval(syncTimer);
  const sec = Number(DB.settings.syncSec !== undefined ? DB.settings.syncSec : 30);
  if (sec > 0) syncTimer = setInterval(() => syncNow(true), sec * 1000);
}

// Auto-pull immediately when switching back to PC tab or opening mobile app!
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && PIN) syncNow(true);
});
window.addEventListener('focus', () => {
  if (PIN && !anyModalOpen()) syncNow(true);
});
window.addEventListener('beforeunload', e => {
  if (syncQueue.length > 0) { e.preventDefault(); e.returnValue = ''; }
});

// ==================== PWA INSTALL & SERVICE WORKER ====================
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPWA = e;
  document.getElementById('installBtnSide').classList.remove('hidden');
  document.getElementById('installBtnTop').classList.remove('hidden');
});

function installPWA() {
  if (!deferredPWA) return toast('Use browser menu -> Install App / Add to Home Screen.');
  deferredPWA.prompt();
  deferredPWA.userChoice.then(() => {
    deferredPWA = null;
    document.getElementById('installBtnSide').classList.add('hidden');
    document.getElementById('installBtnTop').classList.add('hidden');
  });
}

// ==================== AUTH & NAVIGATION ====================
function enterApp(fromCache) {
  document.getElementById('lockScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  document.getElementById('unlockBtn').textContent = 'Unlock';

  const t = todayStr();
  document.getElementById('txFrom').value = t.slice(0, 7) + '-01';
  document.getElementById('txTo').value = t;
  setRepRange('month', true);
  fillSettingsUI();
  startSyncTimer();
  updateSyncPill(fromCache ? 'Refreshing...' : 'Synced', fromCache ? 'pend' : '');
  renderAll();
}

async function doUnlock(silentPin) {
  const p = silentPin || document.getElementById('pinInp').value.trim();
  if (!p) return;
  const typedUrl = (document.getElementById('apiUrlInp').value || '').trim();
  if (typedUrl) setApiUrl(typedUrl);
  if (!getApiUrl()) {
    document.getElementById('apiUrlBox').classList.remove('hidden');
    document.getElementById('pinErr').textContent = 'Please paste your Google Sheet /exec URL.';
    return;
  }

  document.getElementById('pinErr').textContent = '';
  loadQueue();

  // Instant Cache-First Unlock
  const cached = loadDbCache();
  let savedHash = '';
  try { savedHash = localStorage.getItem(PIN_HASH_KEY) || ''; } catch (e) {}
  if (cached && savedHash && savedHash === quickPinHash(p)) {
    PIN = p;
    DB = cached;
    try { sessionStorage.setItem('wp7_pin', p); } catch (e) {}
    enterApp(true);
    setTimeout(() => syncNow(true), 80);
    return;
  }

  document.getElementById('unlockBtn').textContent = 'Connecting...';
  try {
    const res = await apiPost({ action: 'load', pin: p });
    PIN = p;
    DB = res.data;
    try {
      sessionStorage.setItem('wp7_pin', p);
      localStorage.setItem(PIN_HASH_KEY, quickPinHash(p));
    } catch (e) {}
    saveDbCache();
    enterApp(false);
    if (syncQueue.length > 0) syncNow(true);
  } catch (err) {
    document.getElementById('unlockBtn').textContent = 'Unlock';
    const msg = err && err.message ? err.message : String(err);
    document.getElementById('pinErr').textContent = msg.indexOf('WRONG_PIN') >= 0 ? 'Incorrect PIN. Try again.' : msg;
    document.getElementById('apiUrlBox').classList.remove('hidden');
  }
}

function lockApp() {
  PIN = '';
  if (syncTimer) clearInterval(syncTimer);
  try { sessionStorage.removeItem('wp7_pin'); } catch (e) {}
  document.querySelectorAll('.modal-bg').forEach(m => m.classList.add('hidden'));
  document.body.classList.remove('modal-open');
  document.getElementById('pinInp').value = '';
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('lockScreen').classList.remove('hidden');
}

const TAB_TITLES = { home: 'Dashboard', inventory: 'Inventory', khata: 'Parties & Khata', reports: 'Reports', settings: 'Settings & Print' };

function goTab(name) {
  activeTab = name;
  ['home', 'inventory', 'khata', 'reports', 'settings'].forEach(t => {
    document.getElementById('tab-' + t).classList.toggle('hidden', t !== name);
  });
  document.querySelectorAll('.nav-item, .bnav-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-tab') === name);
  });
  document.getElementById('topBrand').textContent = TAB_TITLES[name] || 'Dashboard';
  window.scrollTo({ top: 0, behavior: 'instant' });
  renderActiveTab();
}

function openKhataSub(sub) { goTab('khata'); setKhataSub(sub); }
function openAllTx() { openKhataSub('alltx'); }

function setKhataSub(sub) {
  khataSub = sub;
  ['parties', 'dues', 'alltx'].forEach(x => {
    document.getElementById('k-' + x).classList.toggle('hidden', x !== sub);
    document.getElementById('kt-' + x).classList.toggle('active', x === sub);
  });
  renderKhataAll();
}

function renderActiveTab() {
  document.getElementById('sideBrand').textContent = DB.settings.companyName || 'Workshop Pro';
  if (activeTab === 'home') { renderHome(); renderHomeChart(); }
  else if (activeTab === 'inventory') renderInventory();
  else if (activeTab === 'khata') renderKhataAll();
  else if (activeTab === 'reports') renderReports();
  else if (activeTab === 'settings') { renderLabourMaster(); renderMechanics(); }
}

function renderAll() {
  saveDbCache();
  renderActiveTab();
}

// ==================== DASHBOARD & CHART ====================
function getSupplierBalances() {
  const map = {};
  (DB.supplierTx || []).forEach(t => {
    const k = (t.supplierName || '').trim();
    if (!k) return;
    if (!map[k]) map[k] = { name: k, phone: t.phone || '', bills: 0, paid: 0 };
    if (t.phone) map[k].phone = t.phone;
    if (t.txType === 'BILL') map[k].bills += Number(t.amount) || 0;
    else map[k].paid += Number(t.amount) || 0;
  });
  return Object.values(map).map(x => ({ ...x, bal: Math.max(0, x.bills - x.paid) })).sort((a, b) => b.bal - a.bal);
}

function normPartyKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getPartyLedgers() {
  const byId = {};
  const nameToId = {};
  const ledgers = [];

  function registerLedger(obj) {
    ledgers.push(obj);
    if (obj.id) byId[obj.id] = obj;
    const nk = normPartyKey(obj.name);
    if (nk && !nameToId[nk]) nameToId[nk] = obj;
    return obj;
  }

  (DB.customers || []).forEach(c => {
    registerLedger({
      key: c.id,
      id: c.id,
      name: c.name || 'Unnamed',
      phone: c.phone || '',
      address: c.address || '',
      dob: c.dob || '',
      billed: 0,
      linkedPaid: 0,
      uchakPaid: 0,
      totalPaid: 0,
      netBal: 0,
      billCount: 0,
      lastJobId: '',
      cars: (DB.vehicles || []).filter(v => v.customerId === c.id),
      entries: []
    });
  });

  function resolveLedger(custId, partyName, phone) {
    if (custId && byId[custId]) return byId[custId];
    const nk = normPartyKey(partyName);
    if (nk && nameToId[nk]) return nameToId[nk];
    const cleanName = String(partyName || 'Walk-in Customer').trim() || 'Walk-in Customer';
    const vKey = 'NAME_' + (nk || 'walkin');
    if (byId[vKey]) return byId[vKey];
    return registerLedger({
      key: vKey,
      id: '',
      name: cleanName,
      phone: phone || '',
      address: '',
      dob: '',
      billed: 0,
      linkedPaid: 0,
      uchakPaid: 0,
      totalPaid: 0,
      netBal: 0,
      billCount: 0,
      lastJobId: '',
      cars: [],
      entries: []
    });
  }

  const validJobMap = {};
  (DB.jobs || []).forEach(j => { validJobMap[j.id] = j; });

  // 1. Add all non-estimate bills/sales
  (DB.jobs || []).forEach(j => {
    if (j.docType === 'EST' || j.status === 'ESTIMATE') return;
    const amt = Number(j.grandTotal) || 0;
    const led = resolveLedger(j.customerId, j.customerName, j.customerPhone);
    if (!led.phone && j.customerPhone) led.phone = j.customerPhone;
    if (amt > 0) {
      led.billed += amt;
      led.billCount++;
      led.lastJobId = j.id;
      led.entries.push({
        date: j.date || '',
        type: 'BILL',
        ref: j.jobNo || '',
        detail: (j.docType === 'SALE' ? 'Counter Sale' : 'Service Bill') + (j.carNo ? ' (' + j.carNo + ')' : ''),
        debit: amt,
        credit: 0
      });
    }
  });

  // 2. Add all IN payments (both bill-linked and Uchak / Advance / Kept-from-deleted-bill)
  (DB.payments || []).forEach(p => {
    if (p.type !== 'IN') return;
    const amt = Number(p.amount) || 0;
    if (amt <= 0) return;
    const linkedJob = (p.refId && validJobMap[p.refId]) ? validJobMap[p.refId] : null;
    if (linkedJob) {
      const led = resolveLedger(linkedJob.customerId, linkedJob.customerName || p.partyName, linkedJob.customerPhone);
      led.linkedPaid += amt;
      led.entries.push({
        date: p.date || '',
        type: 'PAY_BILL',
        ref: p.mode || 'Cash',
        detail: 'Payment (' + (linkedJob.jobNo || 'Bill') + ')' + (p.note ? ' — ' + p.note : ''),
        debit: 0,
        credit: amt
      });
    } else {
      const led = resolveLedger('', p.partyName, '');
      led.uchakPaid += amt;
      led.entries.push({
        date: p.date || '',
        type: 'PAY_UCHAK',
        ref: p.mode || 'Cash',
        detail: 'Uchak / Advance' + (p.note ? ' — ' + p.note : ''),
        debit: 0,
        credit: amt
      });
    }
  });

  ledgers.forEach(led => {
    led.billed = Math.round(led.billed * 100) / 100;
    led.linkedPaid = Math.round(led.linkedPaid * 100) / 100;
    led.uchakPaid = Math.round(led.uchakPaid * 100) / 100;
    led.totalPaid = Math.round((led.linkedPaid + led.uchakPaid) * 100) / 100;
    led.netBal = Math.round((led.billed - led.totalPaid) * 100) / 100;
    led.entries.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  });

  return ledgers;
}

function waPartyBalance(key) {
  const led = getPartyLedgers().find(x => x.key === key);
  if (!led) return;
  const s = DB.settings || {};
  let ph = String(led.phone || '').replace(/\D/g, '');
  if (ph.length === 10) ph = '91' + ph;
  const lines = ['*' + (s.companyName || 'Auto Workshop') + '*'];
  lines.push(`Hello ${led.name},`);
  if (led.netBal > 0) {
    lines.push(`Your current account summary:`);
    lines.push(`Total Billed: ${fmt(led.billed)}`);
    lines.push(`Total Paid: ${fmt(led.totalPaid)}`);
    lines.push(`*Net Pending Balance: ${fmt(led.netBal)}*`);
    if (s.upiId) lines.push('UPI ID: ' + s.upiId);
  } else if (led.netBal < 0) {
    lines.push(`You currently have an Advance / Jama credit of *${fmt(Math.abs(led.netBal))}* in your account.`);
  } else {
    lines.push('Your account balance is ₹0 (Settled). Thank you!');
  }
  window.open('https://wa.me/' + ph + '?text=' + encodeURIComponent(lines.join('\n')), '_blank');
}

function openPartyLedger(key) {
  const led = getPartyLedgers().find(x => x.key === key);
  if (!led) return;
  const s = DB.settings || {};
  const col = s.accentColor || '#1e40af';
  let running = 0;
  const rowsHtml = led.entries.length ? led.entries.map((e, idx) => {
    running = Math.round((running + e.debit - e.credit) * 100) / 100;
    const runTxt = running > 0 ? (fmt(running) + ' Due') : (running < 0 ? (fmt(Math.abs(running)) + ' Jama') : '₹0');
    const runCol = running > 0 ? '#b91c1c' : '#15803d';
    return `<tr>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${idx + 1}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;white-space:nowrap;">${esc(fmtDateIN(e.date))}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;"><b>${esc(e.ref)}</b></td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${esc(e.detail)}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;color:#0f172a;">${e.debit ? fmt(e.debit) : '-'}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;color:#15803d;font-weight:700;">${e.credit ? fmt(e.credit) : '-'}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;color:${runCol};font-weight:700;white-space:nowrap;">${runTxt}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="7" style="padding:12px;text-align:center;color:#64748b;">No transactions recorded yet.</td></tr>';

  const statusLbl = led.netBal > 0 ? `Net Receivable (Due): ${fmt(led.netBal)}` : (led.netBal < 0 ? `Advance / Jama Credit: ${fmt(Math.abs(led.netBal))}` : 'Account Settled (₹0)');
  const statusBg = led.netBal > 0 ? '#fee2e2' : '#dcfce7';
  const statusCol = led.netBal > 0 ? '#991b1b' : '#166534';
  const thS = `background:${col};color:#fff;padding:6.5px 7px;text-align:left;font-weight:700;`;
  const thR = `background:${col};color:#fff;padding:6.5px 7px;text-align:right;font-weight:700;white-space:nowrap;`;

  const html = `<div class="inv-root" style="font-size:12.5px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1.5px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px;">
      <div>
        <div style="font-size:19px;font-weight:800;color:#000;">${esc(s.companyName || 'Auto Workshop')}</div>
        <div style="font-size:11px;color:#475569;">${esc(s.address || '')}${s.phone ? ' | Phone: ' + esc(s.phone) : ''}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:15px;font-weight:800;color:${col};">PARTY KHATA STATEMENT</div>
        <div style="font-size:11px;color:#475569;">Date: ${esc(fmtDateIN(todayStr()))}</div>
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;">
      <div>
        <div style="font-size:14.5px;font-weight:800;">${esc(led.name)}</div>
        <div style="font-size:11.5px;color:#475569;">${led.phone ? 'Phone: ' + esc(led.phone) : ''}${led.cars.length ? ' | Vehicles: ' + led.cars.map(v => esc(v.carNo)).join(', ') : ''}</div>
      </div>
      <div style="background:${statusBg};color:${statusCol};padding:6px 12px;border-radius:8px;font-weight:800;font-size:13px;">${statusLbl}</div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
      <thead><tr>
        <th style="${thS}width:28px;">#</th>
        <th style="${thS}width:84px;">Date</th>
        <th style="${thS}width:76px;">Ref/Mode</th>
        <th style="${thS}">Particulars</th>
        <th style="${thR}width:86px;">Billed</th>
        <th style="${thR}width:86px;">Paid</th>
        <th style="${thR}width:104px;">Balance</th>
      </tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="inv-keep-together" style="display:flex;justify-content:flex-end;">
      <table style="width:270px;border-collapse:collapse;font-size:12.5px;">
        <tr><td style="padding:5px 8px;">Total Billed</td><td style="padding:5px 8px;text-align:right;font-weight:700;">${fmt(led.billed)}</td></tr>
        <tr><td style="padding:5px 8px;">Bill Payments</td><td style="padding:5px 8px;text-align:right;color:#15803d;">${fmt(led.linkedPaid)}</td></tr>
        ${led.uchakPaid > 0 ? `<tr><td style="padding:5px 8px;">Uchak / Advance Paid</td><td style="padding:5px 8px;text-align:right;color:#15803d;font-weight:700;">${fmt(led.uchakPaid)}</td></tr>` : ''}
        <tr><td style="padding:6px 8px;background:${statusBg};color:${statusCol};font-weight:800;">${led.netBal < 0 ? 'Advance / Jama' : 'Net Balance Due'}</td><td style="padding:6px 8px;background:${statusBg};color:${statusCol};font-weight:800;text-align:right;">${fmt(Math.abs(led.netBal))}</td></tr>
      </table>
    </div>
  </div>`;

  openPreviewModal(html, 'Khata: ' + led.name, { jobNo: 'Khata_' + led.name, carNo: '', custPhone: led.phone, custName: led.name });
}

function renderHome() {
  const t = todayStr();
  const todayIn = DB.payments.filter(p => p.type === 'IN' && p.date === t);
  const todayOut = DB.payments.filter(p => p.type === 'OUT' && p.date === t);
  const tCashIn = todayIn.filter(p => p.mode === 'Cash').reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const tCashOut = todayOut.filter(p => p.mode === 'Cash').reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const netCash = tCashIn - tCashOut;
  const tUpi = todayIn.filter(p => p.mode !== 'Cash').reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const todaySale = DB.jobs.filter(j => j.docType !== 'EST' && j.status !== 'ESTIMATE' && j.date === t).reduce((s, j) => s + (Number(j.grandTotal) || 0), 0);

  const ledgers = getPartyLedgers();
  const dueParties = ledgers.filter(x => x.netBal > 0).sort((a, b) => b.netBal - a.netBal);
  const jamaParties = ledgers.filter(x => x.netBal < 0).sort((a, b) => a.netBal - b.netBal);
  const totRec = dueParties.reduce((s, x) => s + x.netBal, 0);
  const totJama = jamaParties.reduce((s, x) => s + Math.abs(x.netBal), 0);

  const supList = getSupplierBalances().filter(s => s.bal > 0);
  const totPay = supList.reduce((s, x) => s + x.bal, 0);

  document.getElementById('homeStats').innerHTML = `
    <div class="stat"><div class="stat-l">Today's Sales</div><div class="stat-v" style="color:var(--pri)">${fmt(todaySale)}</div></div>
    <div class="stat"><div class="stat-l">Day Cash (Net)</div><div class="stat-v" style="color:${netCash >= 0 ? 'var(--ok)' : 'var(--err)'}">${fmt(netCash)}</div><div class="mut">In ${fmt(tCashIn)} • Out ${fmt(tCashOut)}</div></div>
    <div class="stat"><div class="stat-l">Today's UPI / Bank</div><div class="stat-v" style="color:#0369a1">${fmt(tUpi)}</div></div>
    <div class="stat"><div class="stat-l">Receivables</div><div class="stat-v" style="color:var(--err)">${fmt(totRec)}</div>${totJama > 0 ? `<div class="mut" style="color:var(--ok);font-weight:700;">Advance / Jama: ${fmt(totJama)}</div>` : ''}</div>
    <div class="stat"><div class="stat-l">Payables</div><div class="stat-v" style="color:var(--warn)">${fmt(totPay)}</div></div>
  `;

  ['WIP', 'PENDING', 'READY', 'ESTIMATE'].forEach(st => {
    const el = document.getElementById('cnt-' + st);
    if (el) el.textContent = DB.jobs.filter(j => j.status === st).length;
  });

  renderBoard();

  document.getElementById('homeReceivables').innerHTML = dueParties.length ? dueParties.slice(0, 6).map(x => `
    <div class="row" style="justify-content:space-between;padding:7px 0;border-bottom:1px solid #f1f5f9;">
      <div>
        <b>${esc(x.name)}</b> <span class="mut">${esc(x.phone || '')}${x.uchakPaid > 0 ? ' • Uchak: ' + fmt(x.uchakPaid) : ''}</span>
      </div>
      <div class="row">
        <b style="color:var(--err)">${fmt(x.netBal)}</b>
        <button class="btn btn-ok btn-sm" onclick="openPayModal('IN','','${esc(x.name)}')">Collect</button>
        <button class="btn btn-out btn-sm" onclick="openPartyLedger('${esc(x.key)}')">Khata</button>
        ${x.phone ? `<button class="btn btn-out btn-sm" onclick="waPartyBalance('${esc(x.key)}')">WA</button>` : ''}
      </div>
    </div>`).join('') : '<div class="mut">No pending customer receivables.</div>';

  document.getElementById('homePayables').innerHTML = supList.length ? supList.slice(0, 6).map(s => `
    <div class="row" style="justify-content:space-between;padding:7px 0;border-bottom:1px solid #f1f5f9;">
      <div><b>${esc(s.name)}</b> <span class="mut">${esc(s.phone)}</span></div>
      <div class="row">
        <b style="color:var(--warn)">${fmt(s.bal)}</b>
        <button class="btn btn-warn btn-sm" onclick="openPayModal('OUT','','${esc(s.name)}')">Pay</button>
      </div>
    </div>`).join('') : '<div class="mut">No pending supplier payables.</div>';
}

function toggleHomeChart() {
  const wrap = document.getElementById('homeChartWrap');
  const btn = document.getElementById('toggleChartBtn');
  const nowHidden = wrap.classList.toggle('hidden');
  btn.textContent = nowHidden ? 'Show' : 'Hide';
}

function renderHomeChart() {
  const period = document.getElementById('chPeriod').value;
  const metric = document.getElementById('chMetric').value;
  const cType = document.getElementById('chType').value;

  const now = new Date();
  const buckets = [];
  const sales = DB.jobs.filter(j => j.docType !== 'EST' && j.status !== 'ESTIMATE' && (Number(j.grandTotal) || 0) > 0);
  const paysIn = DB.payments.filter(p => p.type === 'IN');

  if (period === '7d') {
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      buckets.push({ lbl: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), match: dt => dt === iso });
    }
  } else if (period === 'month') {
    const ym = todayStr().slice(0, 7);
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    [[1, 5], [6, 10], [11, 15], [16, 20], [21, 25], [26, lastDay]].forEach(([s, e]) => {
      buckets.push({
        lbl: s + '-' + e,
        match: dt => dt && dt.startsWith(ym) && Number(dt.slice(8, 10)) >= s && Number(dt.slice(8, 10)) <= e
      });
    });
  } else if (period === '6m') {
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      buckets.push({ lbl: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), match: dt => (dt || '').startsWith(ym) });
    }
  } else {
    const yr = String(now.getFullYear());
    ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].forEach((m, idx) => {
      const ym = yr + '-' + String(idx + 1).padStart(2, '0');
      buckets.push({ lbl: m, match: dt => (dt || '').startsWith(ym) });
    });
  }

  let totSale = 0, totIn = 0, totBills = 0, totParts = 0, totLab = 0;
  const pts = buckets.map(b => {
    const bSales = sales.filter(j => b.match(j.date));
    const bIn = paysIn.filter(p => b.match(p.date)).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const sVal = bSales.reduce((s, j) => s + (Number(j.grandTotal) || 0), 0);
    const pVal = bSales.reduce((s, j) => s + (Number(j.partsSub) || 0), 0);
    const lVal = bSales.reduce((s, j) => s + (Number(j.labourSub) || 0), 0);
    totSale += sVal; totIn += bIn; totBills += bSales.length; totParts += pVal; totLab += lVal;
    return { lbl: b.lbl, val: metric === 'in' ? bIn : (metric === 'count' ? bSales.length : sVal), pVal, lVal };
  });

  const avg = totBills ? Math.round(totSale / totBills) : 0;
  document.getElementById('homeChartSummary').innerHTML = `
    <span>Total Sale: <b style="color:var(--pri)">${fmt(totSale)}</b></span>
    <span>Collection: <b style="color:var(--ok)">${fmt(totIn)}</b></span>
    <span>Bills: <b>${totBills}</b> (Avg ${fmt(avg)})</span>
    <span>Parts: <b>${fmt(totParts)}</b> • Labour: <b style="color:#6d28d9">${fmt(totLab)}</b></span>
  `;

  const W = Math.max(520, pts.length * 64), H = 185, padL = 14, padR = 14, padT = 26, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxV = Math.max(1, ...pts.map(p => cType === 'split' ? (p.pVal + p.lVal) : p.val));
  const step = plotW / pts.length;
  const shortVal = v => metric === 'count' ? String(v) : (v >= 100000 ? (v / 100000).toFixed(1) + 'L' : (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v))));

  let svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:440px;height:185px;display:block;">`;
  for (let g = 0; g <= 3; g++) {
    const y = padT + (plotH * g / 3);
    svg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`;
  }

  if (cType === 'bar') {
    const bw = Math.min(34, step * 0.56);
    const col = metric === 'in' ? '#15803d' : (metric === 'count' ? '#6d28d9' : '#1e40af');
    pts.forEach((p, i) => {
      const cx = padL + step * i + step / 2;
      const bh = Math.round((p.val / maxV) * plotH);
      const y = padT + plotH - bh;
      svg += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${Math.max(2, bh)}" rx="5" fill="${col}"/>`;
      if (p.val > 0) svg += `<text x="${cx}" y="${y - 5}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0f172a">${shortVal(p.val)}</text>`;
      svg += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">${esc(p.lbl)}</text>`;
    });
  } else if (cType === 'line') {
    const col = metric === 'in' ? '#15803d' : (metric === 'count' ? '#6d28d9' : '#1e40af');
    const coords = pts.map((p, i) => ({ x: padL + step * i + step / 2, y: padT + plotH - (p.val / maxV) * plotH, p }));
    const poly = coords.map(c => `${c.x},${c.y}`).join(' ');
    const area = `${coords[0].x},${padT + plotH} ` + poly + ` ${coords[coords.length - 1].x},${padT + plotH}`;
    svg += `<polygon points="${area}" fill="${col}" fill-opacity="0.12"/>`;
    svg += `<polyline points="${poly}" fill="none" stroke="${col}" stroke-width="3" stroke-linejoin="round"/>`;
    coords.forEach(c => {
      svg += `<circle cx="${c.x}" cy="${c.y}" r="4.5" fill="#fff" stroke="${col}" stroke-width="2.5"/>`;
      if (c.p.val > 0) svg += `<text x="${c.x}" y="${c.y - 8}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0f172a">${shortVal(c.p.val)}</text>`;
      svg += `<text x="${c.x}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">${esc(c.p.lbl)}</text>`;
    });
  } else {
    const bw = Math.min(34, step * 0.56);
    pts.forEach((p, i) => {
      const cx = padL + step * i + step / 2;
      const pH = Math.round((p.pVal / maxV) * plotH);
      const lH = Math.round((p.lVal / maxV) * plotH);
      const yP = padT + plotH - pH, yL = yP - lH;
      if (pH > 0) svg += `<rect x="${cx - bw / 2}" y="${yP}" width="${bw}" height="${pH}" fill="#1e40af"/>`;
      if (lH > 0) svg += `<rect x="${cx - bw / 2}" y="${yL}" width="${bw}" height="${lH}" rx="4" fill="#6d28d9"/>`;
      const tot = p.pVal + p.lVal;
      if (tot > 0) svg += `<text x="${cx}" y="${yL - 5}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0f172a">${shortVal(tot)}</text>`;
      svg += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">${esc(p.lbl)}</text>`;
    });
    svg += `<rect x="${W - 150}" y="4" width="10" height="10" fill="#1e40af"/><text x="${W - 136}" y="13" font-size="10.5" font-weight="700" fill="#334155">Parts</text>`;
    svg += `<rect x="${W - 92}" y="4" width="10" height="10" fill="#6d28d9"/><text x="${W - 78}" y="13" font-size="10.5" font-weight="700" fill="#334155">Labour</text>`;
  }
  svg += '</svg>';
  document.getElementById('homeChartBox').innerHTML = svg;
}

function setBoardFilter(st) {
  boardFilter = st;
  ['WIP', 'PENDING', 'READY', 'ESTIMATE', 'DELIVERED'].forEach(x => {
    document.getElementById('st-' + x).classList.toggle('active', x === st);
  });
  renderBoard();
}

function renderBoard() {
  let list = DB.jobs.filter(j => j.status === boardFilter).sort((a, b) => (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || ''));
  if (boardFilter === 'DELIVERED') list = list.slice(0, 25);
  const box = document.getElementById('boardList');
  if (!list.length) { box.innerHTML = '<div class="mut">No vehicles in this section.</div>'; return; }
  const now = new Date();
  box.innerHTML = list.map(j => {
    const isOverdue = j.status === 'PENDING' && j.schedDateTime && new Date(j.schedDateTime) <= now;
    const cls = isOverdue ? 'OVERDUE' : j.status;
    return `<div class="job-card ${cls}">
      <div class="row" style="justify-content:space-between;">
        <div>
          <b style="font-size:14.5px;">${esc(j.carNo || 'Counter Sale')}</b>
          <span class="badge">${esc(j.jobNo)}</span>
          <span class="badge">${esc(j.make)} ${esc(j.model)} (Seg ${esc(j.segment)})</span>
          ${isOverdue ? '<span class="badge b-err">REMINDER DUE</span>' : ''}
        </div>
        <div><b>${j.grandTotal > 0 ? fmt(j.grandTotal) : 'No Bill Yet'}</b> ${j.balance > 0 ? `<span class="badge b-err">Due: ${fmt(j.balance)}</span>` : ''}</div>
      </div>
      <div class="mut" style="margin:5px 0;">
        Customer: <b>${esc(j.customerName)}</b> (${esc(j.customerPhone || '-')}) • Date: ${esc(fmtDateIN(j.date))} • KM: ${j.odometer || '-'}
        ${j.mechanics ? ' • Mechanic: <b>' + esc(j.mechanics) + '</b>' : ''}
        ${j.schedDateTime ? ' • Scheduled: <b style="color:var(--warn)">' + esc(j.schedDateTime.replace('T', ' ')) + '</b>' : ''}
      </div>
      ${j.complaints && j.complaints.length ? `<div style="font-size:12.5px;margin:4px 0;"><b>Complaints:</b> ${j.complaints.map(esc).join(' • ')}</div>` : ''}
      <div class="row" style="margin-top:9px;">
        ${j.status === 'PENDING' ? `<button class="btn btn-ok btn-sm" onclick="openStartWork('${j.id}')">Start Work</button>` : ''}
        <button class="btn btn-pri btn-sm" onclick="openBillModal('${j.id}')">${j.grandTotal > 0 ? 'Edit Bill' : 'Create Bill'}</button>
        ${j.docType !== 'SALE' ? `<button class="btn btn-out btn-sm" onclick="openJobModal('EDIT','${j.id}')">Edit Card</button>` : ''}
        ${j.docType !== 'SALE' ? `<button class="btn btn-out btn-sm" onclick="printMechanicCopy('${j.id}')">Mech Copy</button>` : ''}
        ${j.grandTotal > 0 ? `<button class="btn btn-ok btn-sm" onclick="shareJobBillImage('${j.id}')">Share Img</button> <button class="btn btn-warn btn-sm" onclick="shareJobBillPdf('${j.id}')">Share PDF</button>` : ''}
        ${j.grandTotal > 0 ? `<button class="btn btn-out btn-sm" onclick="printCustomerDoc('${j.id}')">Print</button>` : ''}
        ${j.customerPhone ? `<button class="btn btn-out btn-sm" onclick="waReminder('${j.id}','AUTO')">WA Text</button>` : ''}
        ${j.status === 'READY' ? `<button class="btn btn-warn btn-sm" onclick="quickDeliver('${j.id}')">Deliver</button>` : ''}
        <button class="btn btn-err btn-sm" onclick="removeJob('${j.id}')">Del</button>
      </div>
    </div>`;
  }).join('');
}

function renderHistorySearch() {
  const q = document.getElementById('globalSearch').value.trim().toLowerCase();
  const box = document.getElementById('historyResult');
  if (q.length < 2) { box.innerHTML = ''; return; }
  const hits = DB.jobs.filter(j => (j.carNo + ' ' + j.customerName + ' ' + j.customerPhone + ' ' + j.jobNo + ' ' + j.model + ' ' + (j.mechanics || '')).toLowerCase().indexOf(q) >= 0)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 12);
  if (!hits.length) { box.innerHTML = '<div class="mut">No matching service records found.</div>'; return; }
  box.innerHTML = `<div class="tbl-wrap"><table>
    <tr><th>Date</th><th>Bill / Job</th><th>Vehicle</th><th>Customer</th><th>KM</th><th>Mechanic (Internal)</th><th>Work</th><th>Total</th><th>Status</th><th></th></tr>
    ${hits.map(j => `<tr>
      <td>${esc(fmtDateIN(j.date))}</td><td><b>${esc(j.jobNo)}</b></td><td><b>${esc(j.carNo)}</b> ${esc(j.model)}</td>
      <td>${esc(j.customerName)}<br><span class="mut">${esc(j.customerPhone)}</span></td><td>${j.odometer || '-'}</td>
      <td><span class="badge b-pri">${esc(j.mechanics || '-')}</span></td>
      <td style="max-width:200px;">${(j.complaints || []).slice(0, 3).map(esc).join(', ') || (j.parts || []).slice(0, 2).map(p => esc(p.name)).join(', ')}</td>
      <td><b>${fmt(j.grandTotal)}</b></td><td><span class="badge">${esc(j.status)}</span></td>
      <td style="white-space:nowrap;"><button class="btn btn-out btn-sm" onclick="openBillModal('${j.id}')">Open</button> <button class="btn btn-out btn-sm" onclick="printCustomerDoc('${j.id}')">Print</button></td>
    </tr>`).join('')}
  </table></div>`;
}

// ==================== OPTIMISTIC CUSTOMER & VEHICLE HELPERS ====================
function localUpsertCustomer(c) {
  if (!c.name) return c.id || '';
  const cleanPh = String(c.phone || '').replace(/\D/g, '');
  const ex = DB.customers.find(x => (c.id && x.id === c.id) || (!c.id && cleanPh && x.phone.replace(/\D/g, '') === cleanPh));
  if (ex) {
    ex.name = c.name;
    ex.phone = cleanPh || ex.phone;
    if (c.address !== undefined) ex.address = c.address;
    if (c.dob !== undefined) ex.dob = c.dob;
    return ex.id;
  }
  const cid = c.id || ('C' + Date.now());
  DB.customers.push({ id: cid, name: c.name, phone: cleanPh, address: c.address || '', dob: c.dob || '' });
  return cid;
}

function localUpsertVehicle(v, custId) {
  const carNo = String(v.carNo || '').toUpperCase().replace(/\s+/g, '').trim();
  if (!carNo) return '';
  const ex = DB.vehicles.find(x => x.carNo.toUpperCase().replace(/\s+/g, '') === carNo);
  if (ex) {
    ex.customerId = custId || ex.customerId;
    ex.make = v.make || ex.make;
    ex.model = v.model || ex.model;
    ex.segment = v.segment || ex.segment;
    ex.fuelType = v.fuelType || ex.fuelType;
    if (v.colour !== undefined) ex.colour = v.colour;
    if (v.odometer > 0) ex.lastKm = v.odometer;
    ex.lastDate = v.date || todayStr();
    return carNo;
  }
  DB.vehicles.push({ carNo, customerId: custId, make: v.make || '', model: v.model || '', segment: v.segment || 'B', fuelType: v.fuelType || 'Petrol', colour: v.colour || '', lastKm: v.odometer || 0, lastDate: v.date || todayStr() });
  return carNo;
}

// ==================== JOB CARD MODAL ====================
function openJobModal(mode, id) {
  const cList = (DB.settings.commonComplaints || '').split(',').map(x => x.trim()).filter(Boolean);
  document.getElementById('compSuggest').innerHTML = cList.map(c => `<option value="${esc(c)}">`).join('');
  document.getElementById('jMechChecks').innerHTML = DB.mechanics.length ? DB.mechanics.map(m =>
    `<label class="chk-inline" style="background:#fff;padding:5px 10px;border:1px solid #cbd5e1;border-radius:8px;"><input type="checkbox" class="j-mech" value="${esc(m.name)}"> ${esc(m.name)}</label>`
  ).join('') : '<span class="mut">No mechanics added yet (Settings -> Mechanics).</span>';

  ['jId','jCustId','jNo','jCName','jCPhone','jCAddr','jCDob','jCarNo','jMake','jModel','jColour','jKm','jNote','jSched'].forEach(x => document.getElementById(x).value = '');
  document.getElementById('jDate').value = todayStr();
  document.getElementById('jSeg').value = 'B';
  document.getElementById('jFuel').value = 'Petrol';
  document.getElementById('lastKmHint').textContent = '';
  document.getElementById('custCarsBar').innerHTML = '';
  initContactPickerUI();
  clearTelChips('job');
  document.querySelectorAll('.chk-item').forEach(c => { c.checked = false; });
  selectedFuel = '';
  document.querySelectorAll('.fuel-btn').forEach(b => b.classList.remove('active'));
  document.querySelector('input[name="startMode"][value="NOW"]').checked = true;
  toggleStartMode();

  let comps = [''];
  if (mode === 'EDIT' && id) {
    const j = DB.jobs.find(x => x.id === id);
    if (j) {
      document.getElementById('jmTitle').textContent = 'Edit Job Card: ' + j.jobNo;
      document.getElementById('jId').value = j.id;
      document.getElementById('jCustId').value = j.customerId || '';
      document.getElementById('jNo').value = j.jobNo;
      document.getElementById('jDate').value = j.date;
      document.getElementById('jCName').value = j.customerName;
      document.getElementById('jCPhone').value = j.customerPhone;
      const cu = DB.customers.find(c => c.id === j.customerId);
      if (cu) { document.getElementById('jCAddr').value = cu.address || ''; document.getElementById('jCDob').value = cu.dob || ''; }
      document.getElementById('jCarNo').value = j.carNo;
      document.getElementById('jMake').value = j.make;
      document.getElementById('jModel').value = j.model;
      document.getElementById('jSeg').value = j.segment || 'B';
      document.getElementById('jFuel').value = j.fuelType || 'Petrol';
      document.getElementById('jColour').value = j.colour || '';
      document.getElementById('jKm').value = j.odometer || '';
      document.getElementById('jNote').value = j.note || '';
      selectedFuel = j.fuelLevel || '';
      document.querySelectorAll('.fuel-btn').forEach(b => { if (b.textContent === selectedFuel) b.classList.add('active'); });
      const chks = (j.checkItems || '').split(',').map(x => x.trim());
      document.querySelectorAll('.chk-item').forEach(c => { c.checked = chks.includes(c.value); });
      const ms = (j.mechanics || '').split(',').map(x => x.trim());
      document.querySelectorAll('.j-mech').forEach(c => { c.checked = ms.includes(c.value); });
      if (j.status === 'PENDING') {
        document.querySelector('input[name="startMode"][value="LATER"]').checked = true;
        document.getElementById('jSched').value = j.schedDateTime || '';
        toggleStartMode();
      }
      comps = (j.complaints && j.complaints.length) ? [...j.complaints, ''] : [''];
    }
  } else {
    document.getElementById('jmTitle').textContent = 'New Job Card';
  }
  renderCompInputs(comps);
  openModal('jobModal');
}

function renderCompInputs(arr) {
  document.getElementById('compList').innerHTML = arr.map((val, idx) => `
    <div class="row" style="margin-bottom:6px;">
      <span class="mut" style="width:20px;">${idx + 1}.</span>
      <input class="comp-in" list="compSuggest" value="${esc(val)}" placeholder="Enter or select complaint..." oninput="onCompType()" style="flex:1;">
    </div>`).join('');
}

function onCompType() {
  const ins = Array.from(document.querySelectorAll('.comp-in'));
  if (ins[ins.length - 1] && ins[ins.length - 1].value.trim() !== '') {
    const div = document.createElement('div');
    div.className = 'row'; div.style.marginBottom = '6px';
    div.innerHTML = `<span class="mut" style="width:20px;">${ins.length + 1}.</span><input class="comp-in" list="compSuggest" placeholder="Next complaint..." oninput="onCompType()" style="flex:1;">`;
    document.getElementById('compList').appendChild(div);
  }
}

function pickFuel(val, el) {
  selectedFuel = val;
  document.querySelectorAll('.fuel-btn').forEach(b => b.classList.remove('active'));
  el.classList.add('active');
}

function toggleStartMode() {
  const later = document.querySelector('input[name="startMode"]:checked').value === 'LATER';
  document.getElementById('mechPickBox').classList.toggle('hidden', later);
  document.getElementById('schedBox').classList.toggle('hidden', !later);
}

function autoDetectSeg() {
  document.getElementById('jSeg').value = detectSegment(document.getElementById('jMake').value, document.getElementById('jModel').value);
}

function searchCust(by) {
  const q = document.getElementById(by === 'name' ? 'jCName' : 'jCPhone').value.trim().toLowerCase();
  const box = document.getElementById(by === 'name' ? 'acCustName' : 'acCustPhone');
  if (q.length < 2) { box.classList.add('hidden'); return; }
  const hits = DB.customers.filter(c => (c.name + ' ' + c.phone).toLowerCase().indexOf(q) >= 0).slice(0, 8);
  if (!hits.length) { box.classList.add('hidden'); return; }
  box.innerHTML = hits.map(c => `<div class="ac-item" onclick="pickCust('${c.id}')"><b>${esc(c.name)}</b><span class="mut">${esc(c.phone)}</span></div>`).join('');
  box.classList.remove('hidden');
}

function pickCust(id) {
  const c = DB.customers.find(x => x.id === id);
  if (!c) return;
  document.getElementById('jCustId').value = c.id;
  document.getElementById('jCName').value = c.name;
  document.getElementById('jCPhone').value = c.phone;
  document.getElementById('jCAddr').value = c.address || '';
  document.getElementById('jCDob').value = c.dob || '';
  document.getElementById('acCustName').classList.add('hidden');
  document.getElementById('acCustPhone').classList.add('hidden');
  const cars = DB.vehicles.filter(v => v.customerId === c.id);
  document.getElementById('custCarsBar').innerHTML = cars.length ? '<span class="mut">Saved Cars: </span>' + cars.map(v =>
    `<span class="chip" onclick="pickCar('${esc(v.carNo)}')">${esc(v.carNo)} (${esc(v.model)})</span>`
  ).join('') : '';
}

function searchCar() {
  const q = document.getElementById('jCarNo').value.trim().toUpperCase().replace(/\s+/g, '');
  const box = document.getElementById('acCar');
  if (q.length < 2) { box.classList.add('hidden'); return; }
  const hits = DB.vehicles.filter(v => v.carNo.toUpperCase().indexOf(q) >= 0).slice(0, 8);
  if (!hits.length) { box.classList.add('hidden'); return; }
  box.innerHTML = hits.map(v => `<div class="ac-item" onclick="pickCar('${esc(v.carNo)}')"><b>${esc(v.carNo)}</b><span class="mut">${esc(v.make)} ${esc(v.model)}</span></div>`).join('');
  box.classList.remove('hidden');
}

function pickCar(carNo) {
  const v = DB.vehicles.find(x => x.carNo.toUpperCase() === carNo.toUpperCase());
  if (!v) return;
  document.getElementById('jCarNo').value = v.carNo;
  document.getElementById('jMake').value = v.make;
  document.getElementById('jModel').value = v.model;
  document.getElementById('jSeg').value = v.segment || detectSegment(v.make, v.model);
  document.getElementById('jFuel').value = v.fuelType || 'Petrol';
  document.getElementById('jColour').value = v.colour || '';
  document.getElementById('lastKmHint').textContent = v.lastKm ? `(Last: ${v.lastKm.toLocaleString('en-IN')} km on ${fmtDateIN(v.lastDate)})` : '';
  document.getElementById('acCar').classList.add('hidden');
  if (!document.getElementById('jCName').value.trim() && v.customerId) pickCust(v.customerId);
}

function submitJobCard(andPrintMech) {
  const cName = document.getElementById('jCName').value.trim();
  const carNo = document.getElementById('jCarNo').value.trim().toUpperCase().replace(/\s+/g, '');
  if (!cName || !carNo) return alert('Please enter Customer Name and Car Number.');
  const isLater = document.querySelector('input[name="startMode"]:checked').value === 'LATER';
  const mechs = isLater ? '' : Array.from(document.querySelectorAll('.j-mech:checked')).map(c => c.value).join(', ');
  const checks = Array.from(document.querySelectorAll('.chk-item:checked')).map(c => c.value).join(', ');
  const comps = Array.from(document.querySelectorAll('.comp-in')).map(i => i.value.trim()).filter(Boolean);
  const id = document.getElementById('jId').value || ('J' + Date.now());
  const prevIdx = DB.jobs.findIndex(x => x.id === id);
  const prev = prevIdx >= 0 ? DB.jobs[prevIdx] : null;
  const jobNo = document.getElementById('jNo').value.trim() || (prev ? prev.jobNo : nextLocalJobNo('JOB'));
  const dt = document.getElementById('jDate').value || todayStr();

  const custId = localUpsertCustomer({
    id: document.getElementById('jCustId').value, name: cName,
    phone: document.getElementById('jCPhone').value.trim(),
    address: document.getElementById('jCAddr').value.trim(), dob: document.getElementById('jCDob').value
  });
  localUpsertVehicle({
    carNo, make: document.getElementById('jMake').value.trim(), model: document.getElementById('jModel').value.trim(),
    segment: document.getElementById('jSeg').value, fuelType: document.getElementById('jFuel').value,
    colour: document.getElementById('jColour').value.trim(), odometer: Number(document.getElementById('jKm').value) || 0, date: dt
  }, custId);

  const doc = {
    id, jobNo, docType: 'JOB', date: dt,
    status: isLater ? 'PENDING' : (prev && (prev.status === 'READY' || prev.status === 'DELIVERED') ? prev.status : 'WIP'),
    customerId: custId, customerName: cName, customerPhone: document.getElementById('jCPhone').value.trim(),
    customerAddress: document.getElementById('jCAddr').value.trim(), customerDob: document.getElementById('jCDob').value,
    carNo, make: document.getElementById('jMake').value.trim(), model: document.getElementById('jModel').value.trim(),
    segment: document.getElementById('jSeg').value, fuelType: document.getElementById('jFuel').value,
    colour: document.getElementById('jColour').value.trim(), fuelLevel: selectedFuel,
    odometer: Number(document.getElementById('jKm').value) || 0,
    checkItems: checks, complaints: comps, note: document.getElementById('jNote').value.trim(),
    mechanics: mechs, schedDateTime: isLater ? document.getElementById('jSched').value : '',
    parts: prev ? prev.parts : [], labour: prev ? prev.labour : [],
    partsSub: prev ? prev.partsSub : 0, labourSub: prev ? prev.labourSub : 0,
    commonDiscType: prev ? prev.commonDiscType : 'RS', commonDiscVal: prev ? prev.commonDiscVal : 0,
    commonDiscAmt: prev ? prev.commonDiscAmt : 0, grandTotal: prev ? prev.grandTotal : 0,
    paidTotal: prev ? prev.paidTotal : 0, balance: prev ? prev.balance : 0,
    nextServKm: prev ? prev.nextServKm : '', nextServDate: prev ? prev.nextServDate : '',
    stockDeducted: prev ? prev.stockDeducted : 'NO', updatedAt: new Date().toISOString()
  };

  if (prevIdx >= 0) DB.jobs[prevIdx] = doc; else DB.jobs.push(doc);
  closeModal('jobModal');
  renderAll();
  enqueue('saveJobOrDoc', [doc]);
  toast('Job Card ' + jobNo + ' saved.');
  if (andPrintMech) printMechanicCopy(id);
}

function openStartWork(id) {
  document.getElementById('swJobId').value = id;
  document.getElementById('swMechChecks').innerHTML = DB.mechanics.length ? DB.mechanics.map(m =>
    `<label class="chk-inline" style="background:#f8fafc;padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;"><input type="checkbox" class="sw-m" value="${esc(m.name)}"> ${esc(m.name)}</label>`
  ).join('') : '<span class="mut">No mechanics configured. Click below to start work directly.</span>';
  openModal('startModal');
}

function confirmStartWork() {
  const id = document.getElementById('swJobId').value;
  const mechs = Array.from(document.querySelectorAll('.sw-m:checked')).map(c => c.value).join(', ');
  const j = DB.jobs.find(x => x.id === id);
  if (j) { j.status = 'WIP'; j.mechanics = mechs; j.updatedAt = new Date().toISOString(); }
  closeModal('startModal');
  renderAll();
  enqueue('updateJobStatus', [id, 'WIP', mechs]);
  toast('Moved to Work In Progress.');
}

function quickDeliver(id) {
  const j = DB.jobs.find(x => x.id === id);
  if (!j) return;
  if (j.balance > 0 && !confirm('Pending balance of ' + fmt(j.balance) + ' will remain in Receivables. Mark as Delivered?')) return;
  j.status = 'DELIVERED';
  j.updatedAt = new Date().toISOString();
  renderAll();
  enqueue('updateJobStatus', [id, 'DELIVERED', j.mechanics || '']);
  toast('Marked as Delivered.');
}

function removeJob(id) {
  const j = DB.jobs.find(x => x.id === id);
  if (!j) return;
  if (!confirm('Delete ' + (j.jobNo || 'this record') + ' (' + (j.customerName || 'Walk-in') + ')?')) return;

  const linkedPays = DB.payments.filter(p => p.type === 'IN' && p.refId === id);
  const paidSum = linkedPays.reduce((s, p) => s + (Number(p.amount) || 0), 0);

  let deleteLinkedPays = false;
  if (linkedPays.length > 0 && paidSum > 0) {
    deleteLinkedPays = confirm(
      fmt(paidSum) + ' is attached to this bill.\n\n' +
      'Press OK -> ALSO DELETE this ' + fmt(paidSum) + ' payment (removes from Cash in Hand — use for wrong/test bills).\n\n' +
      'Press Cancel -> KEEP ' + fmt(paidSum) + ' as Advance / Jama in ' + (j.customerName || 'party') + "'s Khata (Cash stays in hand)."
    );
  }

  DB.jobs = DB.jobs.filter(x => x.id !== id);
  enqueue('deleteJob', [id]);

  if (deleteLinkedPays) {
    const payIds = new Set(linkedPays.map(p => p.id));
    DB.payments = DB.payments.filter(p => !payIds.has(p.id));
    linkedPays.forEach(p => enqueue('deletePayment', [p.id]));
    toast('Bill and attached payment (' + fmt(paidSum) + ') deleted.');
  } else if (linkedPays.length > 0) {
    linkedPays.forEach(p => { p.refId = ''; });
    toast('Bill deleted. ' + fmt(paidSum) + ' kept as Advance / Jama in Party Khata.');
  } else {
    toast('Record deleted.');
  }
  renderAll();
}

// ==================== BILLING MODAL (CLEAN CARD LINES + AUTO-ADD MASTERS) ====================
function openBillModal(id, forceDocType) {
  const j = id ? DB.jobs.find(x => x.id === id) : null;
  const docType = j ? j.docType : (forceDocType || 'SALE');
  document.getElementById('bId').value = j ? j.id : '';
  document.getElementById('bDocType').value = docType;
  document.getElementById('bJobNo').value = j ? j.jobNo : '';
  document.getElementById('bDate').value = j ? j.date : todayStr();
  document.getElementById('bCName').value = j ? j.customerName : (docType === 'SALE' ? 'Walk-in Customer' : '');
  document.getElementById('bCPhone').value = j ? j.customerPhone : '';
  document.getElementById('bCarNo').value = j ? j.carNo : '';
  document.getElementById('bModel').value = j ? j.model : '';
  document.getElementById('bSeg').value = j ? (j.segment || 'B') : 'B';
  document.getElementById('bKm').value = j ? (j.odometer || '') : '';
  document.getElementById('bComDiscVal').value = j ? (j.commonDiscVal || 0) : 0;
  document.getElementById('bComDiscType').value = j ? (j.commonDiscType || 'RS') : 'RS';
  document.getElementById('bNextKm').value = j ? (j.nextServKm || '') : '';
  document.getElementById('bNextDate').value = j ? (j.nextServDate || '') : '';
  document.getElementById('bPayCash').value = '';
  document.getElementById('bPayUpi').value = '';
  billCustId = j ? (j.customerId || '') : '';
  initContactPickerUI();
  clearTelChips('bill');
  billEarlierPaid = j ? (j.paidTotal || 0) : 0;
  billParts = j && j.parts ? JSON.parse(JSON.stringify(j.parts)) : [];
  billLabour = j && j.labour ? JSON.parse(JSON.stringify(j.labour)) : [];

  document.getElementById('bStatus').value = j ? (j.status === 'WIP' ? 'READY' : j.status) : (docType === 'EST' ? 'ESTIMATE' : 'DELIVERED');
  document.getElementById('bmTitle').textContent = docType === 'SALE' ? 'Counter Sale' : (docType === 'EST' ? 'Estimate' : 'Billing: ' + (j ? j.jobNo : ''));
  document.getElementById('bLabourSec').classList.toggle('hidden', docType === 'SALE');
  document.getElementById('btnEstToJob').classList.toggle('hidden', !(docType === 'EST' || (j && j.status === 'ESTIMATE')));

  const compRef = document.getElementById('bCompRef');
  const refBits = [];
  if (j && j.mechanics) refBits.push('<b>Mechanic (Workshop Only):</b> ' + esc(j.mechanics));
  if (j && j.complaints && j.complaints.length) refBits.push('<b>Complaints:</b> ' + j.complaints.map(esc).join(' • '));
  if (j && j.note) refBits.push('<b>Note:</b> ' + esc(j.note));
  if (refBits.length) {
    compRef.innerHTML = refBits.join('<br>');
    compRef.classList.remove('hidden');
  } else compRef.classList.add('hidden');

  renderBillLines();
  openModal('billModal');
}

function searchBillCust() {
  const q = document.getElementById('bCName').value.trim().toLowerCase();
  const box = document.getElementById('acBillCust');
  if (q.length < 2) { box.classList.add('hidden'); return; }
  const hits = DB.customers.filter(c => (c.name + ' ' + c.phone).toLowerCase().indexOf(q) >= 0).slice(0, 6);
  if (!hits.length) { box.classList.add('hidden'); return; }
  box.innerHTML = hits.map(c => `<div class="ac-item" onclick="pickBillCust('${c.id}')"><b>${esc(c.name)}</b><span class="mut">${esc(c.phone)}</span></div>`).join('');
  box.classList.remove('hidden');
}

function pickBillCust(id) {
  const c = DB.customers.find(x => x.id === id);
  if (!c) return;
  billCustId = c.id;
  document.getElementById('bCName').value = c.name;
  document.getElementById('bCPhone').value = c.phone;
  document.getElementById('acBillCust').classList.add('hidden');
}

function fillBillCar() {
  const no = document.getElementById('bCarNo').value.trim().toUpperCase().replace(/\s+/g, '');
  const v = DB.vehicles.find(x => x.carNo.toUpperCase() === no);
  if (v) { document.getElementById('bModel').value = v.model; document.getElementById('bSeg').value = v.segment || 'B'; }
}

function autoDetectBillSeg() {
  document.getElementById('bSeg').value = detectSegment('', document.getElementById('bModel').value);
}

function autoEnsurePartInInventory(name, rate, unit) {
  const clean = String(name || '').trim();
  if (!clean) return '';
  const ex = DB.parts.find(p => p.name.toLowerCase().trim() === clean.toLowerCase());
  if (ex) {
    if (ex.salePrice <= 0 && rate > 0) { ex.salePrice = Number(rate); enqueue('savePart', [ex]); }
    return ex.id;
  }
  const np = {
    id: 'P' + Date.now() + '_' + Math.floor(Math.random() * 90 + 10),
    name: clean, category: guessPartCategory(clean),
    modelTag: document.getElementById('bModel').value.trim(),
    salePrice: Number(rate) || 0, buyPrice: 0, stock: 0, minStock: 2, unit: unit || 'Pcs'
  };
  DB.parts.unshift(np);
  enqueue('savePart', [np]);
  toast('Added to Inventory: ' + clean);
  return np.id;
}

function autoEnsureLabourInMaster(name, rate, seg) {
  const clean = String(name || '').trim();
  if (!clean) return '';
  const ex = DB.labour.find(l => l.name.toLowerCase().trim() === clean.toLowerCase());
  if (ex) {
    const k = seg === 'A' ? 'rateA' : (seg === 'B' ? 'rateB' : (seg === 'C' ? 'rateC' : (seg === 'D' ? 'rateD' : 'rateLux')));
    if ((Number(ex[k]) || 0) <= 0 && rate > 0) { ex[k] = Number(rate); enqueue('saveLabour', [ex]); }
    return ex.id;
  }
  const r = Number(rate) || 0;
  const nl = { id: 'L' + Date.now() + '_' + Math.floor(Math.random() * 90 + 10), name: clean, category: 'General', rateA: r, rateB: r, rateC: r, rateD: r, rateLux: r };
  DB.labour.push(nl);
  enqueue('saveLabour', [nl]);
  toast('Added to Labour Master: ' + clean);
  return nl.id;
}

function showPartAC() {
  const q = document.getElementById('partSearchIn').value.trim();
  const box = document.getElementById('partAC');
  if (!q) { box.classList.add('hidden'); return; }
  const boost = [document.getElementById('bModel').value];
  const scored = DB.parts.map(p => ({ p, sc: katkaScore(q, p.name + ' ' + p.modelTag + ' ' + p.category, boost) }))
    .filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 12);
  if (!scored.length) { box.classList.add('hidden'); return; }
  box.innerHTML = scored.map(({ p, sc }) => `
    <div class="ac-item ${sc > 140 ? 'ac-match' : ''}" onclick="pickPartToBill('${p.id}')">
      <div><b>${esc(p.name)}</b> <span class="mut">(${esc(p.category)} • Stock: ${p.stock})</span></div>
      <b>${fmt(p.salePrice)}</b>
    </div>`).join('');
  box.classList.remove('hidden');
}

function pickPartToBill(id) {
  const p = DB.parts.find(x => x.id === id);
  if (!p) return;
  const qty = Number(document.getElementById('partQtyIn').value) || 1;
  billParts.push({ partId: p.id, name: p.name, qty, unit: p.unit || 'Pcs', rate: p.salePrice, discVal: 0, discType: 'RS' });
  document.getElementById('partSearchIn').value = '';
  document.getElementById('partQtyIn').value = '1';
  document.getElementById('partRateIn').value = '';
  document.getElementById('partAC').classList.add('hidden');
  renderBillLines();
}

function addManualPart() {
  const nm = document.getElementById('partSearchIn').value.trim();
  if (!nm) return;
  const qty = Number(document.getElementById('partQtyIn').value) || 1;
  const rate = Number(document.getElementById('partRateIn').value) || 0;
  const pid = autoEnsurePartInInventory(nm, rate, 'Pcs');
  billParts.push({ partId: pid, name: nm, qty, unit: 'Pcs', rate, discVal: 0, discType: 'RS' });
  document.getElementById('partSearchIn').value = '';
  document.getElementById('partQtyIn').value = '1';
  document.getElementById('partRateIn').value = '';
  document.getElementById('partAC').classList.add('hidden');
  renderBillLines();
}

function getSegRate(l, seg) {
  if (seg === 'A') return l.rateA;
  if (seg === 'B') return l.rateB;
  if (seg === 'C') return l.rateC;
  if (seg === 'D') return l.rateD;
  return l.rateLux || l.rateD;
}

function showLabAC() {
  const q = document.getElementById('labSearchIn').value.trim();
  const box = document.getElementById('labAC');
  if (!q) { box.classList.add('hidden'); return; }
  const seg = document.getElementById('bSeg').value;
  const scored = DB.labour.map(l => ({ l, sc: katkaScore(q, l.name + ' ' + l.category, []) }))
    .filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 12);
  if (!scored.length) { box.classList.add('hidden'); return; }
  box.innerHTML = scored.map(({ l }) => `
    <div class="ac-item" onclick="pickLabToBill('${l.id}')">
      <div><b>${esc(l.name)}</b> <span class="mut">(${esc(l.category)} • Seg ${seg})</span></div>
      <b>${fmt(getSegRate(l, seg))}</b>
    </div>`).join('');
  box.classList.remove('hidden');
}

function pickLabToBill(id) {
  const l = DB.labour.find(x => x.id === id);
  if (!l) return;
  const rt = getSegRate(l, document.getElementById('bSeg').value);
  billLabour.push({ labId: l.id, name: l.name, rate: rt, discVal: 0, discType: 'RS' });
  document.getElementById('labSearchIn').value = '';
  document.getElementById('labRateIn').value = '';
  document.getElementById('labAC').classList.add('hidden');
  renderBillLines();
}

function addManualLabour() {
  const nm = document.getElementById('labSearchIn').value.trim();
  if (!nm) return;
  const rt = Number(document.getElementById('labRateIn').value) || 0;
  const lid = autoEnsureLabourInMaster(nm, rt, document.getElementById('bSeg').value);
  billLabour.push({ labId: lid, name: nm, rate: rt, discVal: 0, discType: 'RS' });
  document.getElementById('labSearchIn').value = '';
  document.getElementById('labRateIn').value = '';
  document.getElementById('labAC').classList.add('hidden');
  renderBillLines();
}

let _dragKind = '';
let _dragIdx = -1;

function movePart(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= billParts.length) return;
  const tmp = billParts[idx];
  billParts[idx] = billParts[target];
  billParts[target] = tmp;
  renderBillLines();
}

function moveLab(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= billLabour.length) return;
  const tmp = billLabour[idx];
  billLabour[idx] = billLabour[target];
  billLabour[target] = tmp;
  renderBillLines();
}

function onLineDragStart(kind, idx, ev) {
  _dragKind = kind;
  _dragIdx = idx;
  if (ev && ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', String(idx)); }
}

function onLineDragOver(kind, idx, ev) {
  if (_dragKind !== kind || _dragIdx === idx) return;
  ev.preventDefault();
  ev.currentTarget.classList.add('drag-over');
}

function onLineDragLeave(ev) {
  ev.currentTarget.classList.remove('drag-over');
}

function onLineDrop(kind, idx, ev) {
  ev.preventDefault();
  ev.currentTarget.classList.remove('drag-over');
  if (_dragKind !== kind || _dragIdx < 0 || _dragIdx === idx) return;
  const arr = kind === 'part' ? billParts : billLabour;
  const [moved] = arr.splice(_dragIdx, 1);
  arr.splice(idx, 0, moved);
  _dragKind = ''; _dragIdx = -1;
  renderBillLines();
}

function renderBillLines() {
  document.getElementById('bPartsList').innerHTML = billParts.length ? billParts.map((p, i) => {
    const net = calcLineNet(p.qty, p.rate, p.discVal, p.discType);
    const isFirst = i === 0;
    const isLast = i === billParts.length - 1;
    return `<div class="line-card" draggable="true" ondragstart="onLineDragStart('part',${i},event)" ondragover="onLineDragOver('part',${i},event)" ondragleave="onLineDragLeave(event)" ondrop="onLineDrop('part',${i},event)">
      <div class="row" style="justify-content:space-between;gap:6px;">
        <span class="line-num" title="Drag or use arrows to reorder">#${i + 1}</span>
        <div class="row" style="gap:3px;flex-wrap:nowrap;">
          <button type="button" class="btn-ord" title="Move Up" ${isFirst ? 'disabled' : ''} onclick="movePart(${i},-1)">▲</button>
          <button type="button" class="btn-ord" title="Move Down" ${isLast ? 'disabled' : ''} onclick="movePart(${i},1)">▼</button>
        </div>
        <input value="${esc(p.name)}" onchange="billParts[${i}].name=this.value" style="flex:1;min-width:150px;font-weight:700;">
        <button type="button" class="btn btn-err btn-sm" onclick="billParts.splice(${i},1);renderBillLines()">Remove</button>
      </div>
      <div class="line-grid">
        <div><label class="lbl">Qty</label><input type="number" step="0.5" value="${p.qty}" oninput="billParts[${i}].qty=Number(this.value)||0;recalcBill()"></div>
        <div><label class="lbl">Rate (₹)</label><input type="number" value="${p.rate}" oninput="billParts[${i}].rate=Number(this.value)||0;recalcBill()"></div>
        <div><label class="lbl">Discount</label>
          <div class="row" style="gap:4px;flex-wrap:nowrap;">
            <input type="number" value="${p.discVal || 0}" oninput="billParts[${i}].discVal=Number(this.value)||0;recalcBill()" style="min-width:0;flex:1;">
            <select onchange="billParts[${i}].discType=this.value;recalcBill()" style="width:52px;padding:8px 4px;"><option value="RS" ${p.discType === 'RS' ? 'selected' : ''}>₹</option><option value="PCT" ${p.discType === 'PCT' ? 'selected' : ''}>%</option></select>
          </div>
        </div>
        <div class="txt-r"><label class="lbl">Amount</label><div style="font-size:15px;font-weight:800;padding:7px 0;" id="pNet_${i}">${fmt(net)}</div></div>
      </div>
    </div>`;
  }).join('') : '<div class="mut">No parts or oils added yet.</div>';

  document.getElementById('bLabList').innerHTML = billLabour.length ? billLabour.map((l, i) => {
    const net = calcLineNet(1, l.rate, l.discVal, l.discType);
    const isFirst = i === 0;
    const isLast = i === billLabour.length - 1;
    return `<div class="line-card" draggable="true" ondragstart="onLineDragStart('lab',${i},event)" ondragover="onLineDragOver('lab',${i},event)" ondragleave="onLineDragLeave(event)" ondrop="onLineDrop('lab',${i},event)">
      <div class="row" style="justify-content:space-between;gap:6px;">
        <span class="line-num" title="Drag or use arrows to reorder">#${i + 1}</span>
        <div class="row" style="gap:3px;flex-wrap:nowrap;">
          <button type="button" class="btn-ord" title="Move Up" ${isFirst ? 'disabled' : ''} onclick="moveLab(${i},-1)">▲</button>
          <button type="button" class="btn-ord" title="Move Down" ${isLast ? 'disabled' : ''} onclick="moveLab(${i},1)">▼</button>
        </div>
        <input value="${esc(l.name)}" onchange="billLabour[${i}].name=this.value" style="flex:1;min-width:150px;font-weight:700;">
        <button type="button" class="btn btn-err btn-sm" onclick="billLabour.splice(${i},1);renderBillLines()">Remove</button>
      </div>
      <div class="line-grid" style="grid-template-columns:repeat(3,1fr);">
        <div><label class="lbl">Charge (₹)</label><input type="number" value="${l.rate}" oninput="billLabour[${i}].rate=Number(this.value)||0;recalcBill()"></div>
        <div><label class="lbl">Discount</label>
          <div class="row" style="gap:4px;flex-wrap:nowrap;">
            <input type="number" value="${l.discVal || 0}" oninput="billLabour[${i}].discVal=Number(this.value)||0;recalcBill()" style="min-width:0;flex:1;">
            <select onchange="billLabour[${i}].discType=this.value;recalcBill()" style="width:52px;padding:8px 4px;"><option value="RS" ${l.discType === 'RS' ? 'selected' : ''}>₹</option><option value="PCT" ${l.discType === 'PCT' ? 'selected' : ''}>%</option></select>
          </div>
        </div>
        <div class="txt-r"><label class="lbl">Amount</label><div style="font-size:15px;font-weight:800;padding:7px 0;" id="lNet_${i}">${fmt(net)}</div></div>
      </div>
    </div>`;
  }).join('') : '<div class="mut">No labour services added yet.</div>';

  recalcBill();
}

function recalcBill() {
  let pSub = 0, lSub = 0;
  billParts.forEach((p, i) => {
    const n = calcLineNet(p.qty, p.rate, p.discVal, p.discType); p.net = n; pSub += n;
    const el = document.getElementById('pNet_' + i); if (el) el.textContent = fmt(n);
  });
  billLabour.forEach((l, i) => {
    const n = calcLineNet(1, l.rate, l.discVal, l.discType); l.net = n; lSub += n;
    const el = document.getElementById('lNet_' + i); if (el) el.textContent = fmt(n);
  });
  const sub = pSub + lSub;
  const cVal = Number(document.getElementById('bComDiscVal').value) || 0;
  const cType = document.getElementById('bComDiscType').value;
  const cAmt = cType === 'PCT' ? Math.round(sub * cVal / 100) : cVal;
  const grand = Math.max(0, Math.round(sub - cAmt));
  const payNow = (Number(document.getElementById('bPayCash').value) || 0) + (Number(document.getElementById('bPayUpi').value) || 0);
  const bal = Math.max(0, grand - billEarlierPaid - payNow);
  document.getElementById('totParts').textContent = fmt(pSub);
  document.getElementById('totLab').textContent = fmt(lSub);
  document.getElementById('totGrand').textContent = fmt(grand);
  document.getElementById('totEarlier').textContent = fmt(billEarlierPaid);
  document.getElementById('totBal').textContent = fmt(bal);
  return { pSub, lSub, cType, cVal, cAmt, grand, payNow, bal };
}

function saveBill(action) {
  const seg = document.getElementById('bSeg').value;
  billParts.forEach(p => {
    if (p.name && !p.partId) p.partId = autoEnsurePartInInventory(p.name, p.rate, p.unit);
    else if (p.partId && p.rate > 0) {
      const mp = DB.parts.find(x => x.id === p.partId);
      if (mp && mp.salePrice <= 0) { mp.salePrice = p.rate; enqueue('savePart', [mp]); }
    }
  });
  billLabour.forEach(l => {
    if (l.name && !l.labId) l.labId = autoEnsureLabourInMaster(l.name, l.rate, seg);
  });

  const totals = recalcBill();
  const id = document.getElementById('bId').value || ('J' + Date.now());
  const prevIdx = DB.jobs.findIndex(x => x.id === id);
  const prev = prevIdx >= 0 ? DB.jobs[prevIdx] : null;
  const dt = document.getElementById('bDocType').value;
  let status = document.getElementById('bStatus').value;
  if (action === 'ESTIMATE') status = prev && prev.docType === 'JOB' ? prev.status : 'ESTIMATE';
  const jobNo = document.getElementById('bJobNo').value.trim() || (prev ? prev.jobNo : nextLocalJobNo(dt));
  const bDate = document.getElementById('bDate').value || todayStr();

  const ts = Date.now();
  const newPays = [];
  const cashNow = Number(document.getElementById('bPayCash').value) || 0;
  const upiNow = Number(document.getElementById('bPayUpi').value) || 0;
  if (cashNow > 0) newPays.push({ id: 'PAY' + ts + '_C', mode: 'Cash', amount: cashNow, date: todayStr() });
  if (upiNow > 0) newPays.push({ id: 'PAY' + ts + '_U', mode: 'UPI', amount: upiNow, date: todayStr() });

  const cName = document.getElementById('bCName').value.trim() || 'Walk-in Customer';
  const cPhone = document.getElementById('bCPhone').value.trim();
  const carNo = document.getElementById('bCarNo').value.trim().toUpperCase().replace(/\s+/g, '');
  if (cName !== 'Walk-in Customer' || cPhone) billCustId = localUpsertCustomer({ id: billCustId, name: cName, phone: cPhone });
  if (carNo) localUpsertVehicle({ carNo, model: document.getElementById('bModel').value.trim(), segment: seg, odometer: Number(document.getElementById('bKm').value) || 0, date: bDate }, billCustId);

  const prevDeducted = prev ? (prev.stockDeducted || 'NO') : 'NO';
  let stockDeducted = prevDeducted;
  if ((dt === 'SALE' || status === 'READY' || status === 'DELIVERED') && prevDeducted !== 'YES') {
    billParts.forEach(item => {
      if (item.partId) {
        const mp = DB.parts.find(x => x.id === item.partId);
        if (mp) mp.stock = Math.max(0, (Number(mp.stock) || 0) - (Number(item.qty) || 0));
      }
    });
    stockDeducted = 'YES';
  }

  newPays.forEach(np => {
    DB.payments.push({ id: np.id, date: np.date, type: 'IN', refType: 'JOB', refId: id, partyName: cName, mode: np.mode, amount: np.amount, note: 'Against ' + jobNo });
  });

  const paidTotal = billEarlierPaid + totals.payNow;
  const balance = Math.max(0, Math.round((totals.grand - paidTotal) * 100) / 100);

  const payload = {
    ...(prev || {}),
    id, jobNo, docType: dt, date: bDate, status,
    customerId: billCustId, customerName: cName, customerPhone: cPhone,
    carNo, model: document.getElementById('bModel').value.trim(), segment: seg,
    odometer: Number(document.getElementById('bKm').value) || 0,
    parts: JSON.parse(JSON.stringify(billParts)),
    labour: JSON.parse(JSON.stringify(billLabour)),
    partsSub: totals.pSub, labourSub: totals.lSub,
    commonDiscType: totals.cType, commonDiscVal: totals.cVal, commonDiscAmt: totals.cAmt,
    grandTotal: totals.grand, paidTotal, balance,
    nextServKm: document.getElementById('bNextKm').value.trim(),
    nextServDate: document.getElementById('bNextDate').value,
    stockDeducted, updatedAt: new Date().toISOString()
  };

  if (prevIdx >= 0) DB.jobs[prevIdx] = payload; else DB.jobs.push(payload);
  closeModal('billModal');
  renderAll();
  enqueue('saveJobOrDoc', [{ ...payload, newPayments: newPays }]);
  toast('Invoice ' + jobNo + ' saved.');

  if (action === 'PREVIEW') printCustomerDoc(id, false);
  else if (action === 'ESTIMATE') printCustomerDoc(id, true);
}

function convertEstToJob() {
  document.getElementById('bDocType').value = 'JOB';
  document.getElementById('bStatus').value = 'WIP';
  saveBill(null);
}

// ==================== INVENTORY ====================
function renderInventory() {
  const q = (document.getElementById('invSearch').value || '').trim();
  const lowOnly = document.getElementById('invLowOnly').checked;
  let list = DB.parts.filter(p => !lowOnly || p.stock <= p.minStock);
  if (q) list = list.map(p => ({ p, sc: katkaScore(q, p.name + ' ' + p.modelTag + ' ' + p.category, []) })).filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc).map(x => x.p);

  const totQty = DB.parts.reduce((s, p) => s + (Number(p.stock) || 0), 0);
  const buyVal = DB.parts.reduce((s, p) => s + ((Number(p.stock) || 0) * (Number(p.buyPrice) || 0)), 0);
  const saleVal = DB.parts.reduce((s, p) => s + ((Number(p.stock) || 0) * (Number(p.salePrice) || 0)), 0);
  const lowCnt = DB.parts.filter(p => p.stock <= p.minStock).length;

  document.getElementById('invStats').innerHTML = `
    <div class="stat"><div class="stat-l">Total Items</div><div class="stat-v">${DB.parts.length}</div></div>
    <div class="stat"><div class="stat-l">Stock Qty</div><div class="stat-v">${totQty}</div></div>
    <div class="stat"><div class="stat-l">Purchase Value</div><div class="stat-v">${fmt(buyVal)}</div></div>
    <div class="stat"><div class="stat-l">Sale Value</div><div class="stat-v" style="color:var(--ok)">${fmt(saleVal)}</div></div>
    <div class="stat"><div class="stat-l">Low Stock</div><div class="stat-v" style="color:var(--err)">${lowCnt}</div></div>
  `;

  document.getElementById('invTable').innerHTML = list.length ? `<table>
    <tr><th>Item</th><th>Category</th><th>Sale</th><th>Buy</th><th>Stock</th><th>Adjust</th><th>Actions</th></tr>
    ${list.slice(0, 150).map(p => `<tr style="${p.stock <= p.minStock ? 'background:#fef2f2;' : ''}">
      <td><b>${esc(p.name)}</b><br><span class="mut">${esc(p.modelTag)}</span></td>
      <td>${esc(p.category)}</td><td><b>${fmt(p.salePrice)}</b></td><td class="mut">${fmt(p.buyPrice)}</td>
      <td><b style="color:${p.stock <= p.minStock ? 'var(--err)' : 'var(--ok)'}">${p.stock} ${esc(p.unit)}</b></td>
      <td><button class="btn btn-ok btn-sm" onclick="adjStock('${p.id}',1)">+1</button> <button class="btn btn-out btn-sm" onclick="adjStock('${p.id}',5)">+5</button> <button class="btn btn-out btn-sm" onclick="adjStock('${p.id}',-1)">-1</button></td>
      <td><button class="btn btn-out btn-sm" onclick="editPart('${p.id}')">Edit</button> <button class="btn btn-err btn-sm" onclick="delPart('${p.id}')">Del</button></td>
    </tr>`).join('')}
  </table>` : '<div class="mut">No inventory items found.</div>';
}

function submitPart() {
  const id = document.getElementById('pId').value || ('P' + Date.now());
  const p = {
    id, name: document.getElementById('pName').value.trim(), category: document.getElementById('pCat').value,
    modelTag: document.getElementById('pTag').value.trim(), salePrice: Number(document.getElementById('pSale').value) || 0,
    buyPrice: Number(document.getElementById('pBuy').value) || 0, stock: Number(document.getElementById('pStock').value) || 0,
    minStock: Number(document.getElementById('pMin').value) || 2, unit: document.getElementById('pUnit').value
  };
  if (!p.name) return alert('Please enter item name.');
  const idx = DB.parts.findIndex(x => x.id === id);
  if (idx >= 0) DB.parts[idx] = p; else DB.parts.unshift(p);
  resetPartForm();
  renderInventory();
  enqueue('savePart', [p]);
  toast('Item saved.');
}

function editPart(id) {
  const p = DB.parts.find(x => x.id === id);
  if (!p) return;
  document.getElementById('pId').value = p.id;
  document.getElementById('pName').value = p.name;
  document.getElementById('pCat').value = p.category;
  document.getElementById('pTag').value = p.modelTag;
  document.getElementById('pSale').value = p.salePrice;
  document.getElementById('pBuy').value = p.buyPrice;
  document.getElementById('pStock').value = p.stock;
  document.getElementById('pMin').value = p.minStock;
  document.getElementById('pUnit').value = p.unit;
  document.getElementById('partFormHdr').textContent = 'Edit Inventory Item';
  document.getElementById('pSaveBtn').textContent = 'Update Item';
  document.getElementById('pCancelBtn').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetPartForm() {
  ['pId','pName','pTag','pSale','pBuy','pStock'].forEach(i => document.getElementById(i).value = '');
  document.getElementById('pMin').value = '2';
  document.getElementById('partFormHdr').textContent = 'Add Inventory Item';
  document.getElementById('pSaveBtn').textContent = '+ Save Item';
  document.getElementById('pCancelBtn').classList.add('hidden');
}

function adjStock(id, d) {
  const p = DB.parts.find(x => x.id === id);
  if (p) p.stock = Math.max(0, (Number(p.stock) || 0) + d);
  renderInventory();
  enqueue('adjustPartStock', [id, d]);
}

function delPart(id) {
  if (!confirm('Delete this inventory item?')) return;
  DB.parts = DB.parts.filter(x => x.id !== id);
  renderInventory();
  enqueue('deletePart', [id]);
}

// ==================== PARTIES, DUES & ALL TRANSACTIONS ====================
function renderKhataAll() {
  renderParties();
  renderDues();
  renderAllTx();
}

function renderParties() {
  const q = (document.getElementById('partySearch').value || '').trim().toLowerCase();
  const list = getPartyLedgers().filter(led => {
    if (!led.id && led.billed === 0 && led.totalPaid === 0) return false;
    if (!q) return true;
    const carsTxt = led.cars.map(v => v.carNo + ' ' + v.model).join(' ');
    return (led.name + ' ' + led.phone + ' ' + (led.address || '') + ' ' + carsTxt).toLowerCase().indexOf(q) >= 0;
  }).sort((a, b) => Math.abs(b.netBal) - Math.abs(a.netBal) || b.billed - a.billed);

  const box = document.getElementById('partiesTbl');
  if (!list.length) { box.innerHTML = '<div class="mut">No customers found.</div>'; return; }

  box.innerHTML = `<table>
    <tr><th>Customer</th><th>Vehicles</th><th>Billed</th><th>Paid</th><th>Net Khata</th><th>Actions</th></tr>
    ${list.map(x => {
      const balHtml = x.netBal > 0
        ? `<span class="badge b-err" style="font-size:12px;">Due: ${fmt(x.netBal)}</span>`
        : (x.netBal < 0
          ? `<span class="badge b-ok" style="font-size:12px;">Jama: ${fmt(Math.abs(x.netBal))}</span>`
          : `<span class="badge b-ok">₹0</span>`);
      return `<tr>
        <td>
          <b>${esc(x.name)}</b><br>
          <span class="mut">${esc(x.phone || '-')}${x.address ? ' • ' + esc(x.address) : ''}</span>
        </td>
        <td>${x.cars.length ? x.cars.map(v => `<span class="chip" onclick="openVehModal('${esc(v.carNo)}')">${esc(v.carNo)} (${esc(v.model)})</span>`).join('') : '<span class="mut">-</span>'}</td>
        <td><b>${fmt(x.billed)}</b> <span class="mut">(${x.billCount})</span></td>
        <td>
          <b style="color:var(--ok)">${fmt(x.totalPaid)}</b>
          ${x.uchakPaid > 0 ? `<br><span class="mut" style="color:var(--pri);font-weight:700;">Uchak: ${fmt(x.uchakPaid)}</span>` : ''}
        </td>
        <td>${balHtml}</td>
        <td style="white-space:nowrap;">
          <button class="btn btn-ok btn-sm" onclick="openPayModal('IN','','${esc(x.name)}')">+ Pay</button>
          <button class="btn btn-out btn-sm" onclick="openPartyLedger('${esc(x.key)}')">Ledger</button>
          ${x.id ? `<button class="btn btn-pri btn-sm" onclick="openPartyModal('${esc(x.id)}')">Edit</button>` : ''}
        </td>
      </tr>`;
    }).join('')}
  </table>`;
}

function openPartyModal(id) {
  const c = id ? DB.customers.find(x => x.id === id) : null;
  document.getElementById('ptModalTitle').textContent = c ? 'Edit Party' : 'New Party';
  document.getElementById('ptId').value = c ? c.id : '';
  document.getElementById('ptName').value = c ? c.name : '';
  document.getElementById('ptPhone').value = c ? c.phone : '';
  document.getElementById('ptAddr').value = c ? (c.address || '') : '';
  document.getElementById('ptDob').value = c ? (c.dob || '') : '';
  initContactPickerUI();
  clearTelChips('party');
  openModal('partyModal');
}

function submitPartyEdit() {
  const id = document.getElementById('ptId').value || ('C' + Date.now());
  const name = document.getElementById('ptName').value.trim();
  const phone = document.getElementById('ptPhone').value.trim().replace(/\D/g, '');
  const address = document.getElementById('ptAddr').value.trim();
  const dob = document.getElementById('ptDob').value;
  if (!name) return alert('Please enter party name.');
  const cust = { id, name, phone, address, dob };
  localUpsertCustomer(cust);
  DB.jobs.forEach(j => { if (j.customerId === id) { j.customerName = name; j.customerPhone = phone; } });
  closeModal('partyModal');
  renderAll();
  enqueue('saveCustomer', [cust]);
  toast('Party details updated.');
}

function openVehModal(carNo) {
  const v = DB.vehicles.find(x => x.carNo.toUpperCase() === carNo.toUpperCase());
  if (!v) return;
  document.getElementById('vCustId').value = v.customerId || '';
  document.getElementById('vCarNo').value = v.carNo;
  document.getElementById('vMake').value = v.make || '';
  document.getElementById('vModel').value = v.model || '';
  document.getElementById('vSeg').value = v.segment || 'B';
  document.getElementById('vFuel').value = v.fuelType || 'Petrol';
  document.getElementById('vColour').value = v.colour || '';
  openModal('vehModal');
}

function submitVehEdit() {
  const veh = {
    carNo: document.getElementById('vCarNo').value.trim().toUpperCase(),
    customerId: document.getElementById('vCustId').value,
    make: document.getElementById('vMake').value.trim(),
    model: document.getElementById('vModel').value.trim(),
    segment: document.getElementById('vSeg').value,
    fuelType: document.getElementById('vFuel').value,
    colour: document.getElementById('vColour').value.trim()
  };
  localUpsertVehicle(veh, veh.customerId);
  closeModal('vehModal');
  renderParties();
  enqueue('saveVehicle', [veh]);
  toast('Vehicle details updated.');
}

function renderDues() {
  const ledgers = getPartyLedgers();
  const dueParties = ledgers.filter(x => x.netBal > 0).sort((a, b) => b.netBal - a.netBal);
  const jamaParties = ledgers.filter(x => x.netBal < 0).sort((a, b) => a.netBal - b.netBal);

  let custHtml = dueParties.length ? `<table>
    <tr><th>Customer</th><th>Billed</th><th>Paid</th><th>Net Due</th><th></th></tr>
    ${dueParties.map(x => `<tr>
      <td><b>${esc(x.name)}</b><br><span class="mut">${esc(x.phone || '-')}${x.uchakPaid > 0 ? ' • Uchak: ' + fmt(x.uchakPaid) : ''}</span></td>
      <td>${fmt(x.billed)}</td>
      <td style="color:var(--ok)">${fmt(x.totalPaid)}</td>
      <td style="color:var(--err)"><b>${fmt(x.netBal)}</b></td>
      <td style="white-space:nowrap;">
        <button class="btn btn-ok btn-sm" onclick="openPayModal('IN','','${esc(x.name)}')">Collect</button>
        <button class="btn btn-out btn-sm" onclick="openPartyLedger('${esc(x.key)}')">Ledger</button>
        ${x.phone ? `<button class="btn btn-out btn-sm" onclick="waPartyBalance('${esc(x.key)}')">WA</button>` : ''}
      </td>
    </tr>`).join('')}
  </table>` : '<div class="mut">No pending customer receivables.</div>';

  if (jamaParties.length) {
    custHtml += `<div style="margin-top:14px;padding-top:10px;border-top:1.5px dashed #cbd5e1;">
      <div style="font-weight:800;font-size:13px;color:var(--ok);margin-bottom:6px;">Customer Advance / Jama Credit (${jamaParties.length})</div>
      <table>
        <tr><th>Customer</th><th>Billed</th><th>Total Paid</th><th>Jama / Adv</th><th></th></tr>
        ${jamaParties.map(x => `<tr>
          <td><b>${esc(x.name)}</b><br><span class="mut">${esc(x.phone || '-')}</span></td>
          <td>${fmt(x.billed)}</td>
          <td style="color:var(--ok)">${fmt(x.totalPaid)}</td>
          <td><span class="badge b-ok" style="font-size:12px;">+${fmt(Math.abs(x.netBal))}</span></td>
          <td><button class="btn btn-out btn-sm" onclick="openPartyLedger('${esc(x.key)}')">Ledger</button></td>
        </tr>`).join('')}
      </table>
    </div>`;
  }
  document.getElementById('khataCustTbl').innerHTML = custHtml;

  const sups = getSupplierBalances();
  document.getElementById('khataSupTbl').innerHTML = sups.length ? `<table>
    <tr><th>Supplier</th><th>Total Bill</th><th>Paid</th><th>Due</th><th></th></tr>
    ${sups.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${fmt(s.bills)}</td><td>${fmt(s.paid)}</td><td style="color:var(--warn)"><b>${fmt(s.bal)}</b></td><td><button class="btn btn-warn btn-sm" onclick="openPayModal('OUT','','${esc(s.name)}')">Pay</button></td></tr>`).join('')}
  </table>` : '<div class="mut">No supplier entries.</div>';
}

function buildAllTransactions() {
  const f = document.getElementById('txFrom').value || '2020-01-01';
  const t = document.getElementById('txTo').value || '2035-12-31';
  const tp = document.getElementById('txType').value;
  const q = (document.getElementById('txSearch').value || '').trim().toLowerCase();
  const list = [];

  DB.jobs.forEach(j => {
    if (j.docType === 'EST' || j.status === 'ESTIMATE' || !(Number(j.grandTotal) > 0)) return;
    const kind = j.docType === 'SALE' ? 'SALE' : 'BILL';
    list.push({ date: j.date, kind, label: kind === 'SALE' ? 'Counter Sale' : 'Service Bill', refNo: j.jobNo, party: j.customerName, sub: j.carNo || j.model, amount: Number(j.grandTotal) || 0, id: j.id, src: 'JOB' });
  });
  const validJobIds = new Set(DB.jobs.map(j => j.id));
  DB.payments.forEach(p => {
    const kind = p.type === 'IN' ? 'IN' : 'OUT';
    const isUchak = p.type === 'IN' && (!p.refId || !validJobIds.has(p.refId));
    const lbl = p.type === 'IN' ? (isUchak ? 'Payment In (Uchak)' : 'Payment In') : ('Out (' + p.refType + ')');
    list.push({ date: p.date, kind, label: lbl, refNo: p.mode, party: p.partyName, sub: p.note, amount: Number(p.amount) || 0, id: p.id, src: 'PAY' });
  });
  DB.supplierTx.filter(s => s.txType === 'BILL').forEach(s => {
    list.push({ date: s.date, kind: 'SUP', label: 'Supplier Bill', refNo: 'Credit', party: s.supplierName, sub: s.note, amount: Number(s.amount) || 0, id: s.id, src: 'SUP' });
  });

  return list.filter(x => {
    if (x.date < f || x.date > t) return false;
    if (tp !== 'ALL' && x.kind !== tp) return false;
    if (q && (x.party + ' ' + x.refNo + ' ' + x.sub + ' ' + x.label).toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function renderAllTx() {
  const list = buildAllTransactions();
  const totBill = list.filter(x => x.kind === 'BILL' || x.kind === 'SALE').reduce((s, x) => s + x.amount, 0);
  const totIn = list.filter(x => x.kind === 'IN').reduce((s, x) => s + x.amount, 0);
  const totOut = list.filter(x => x.kind === 'OUT').reduce((s, x) => s + x.amount, 0);
  const totSup = list.filter(x => x.kind === 'SUP').reduce((s, x) => s + x.amount, 0);

  document.getElementById('txSummary').innerHTML = `
    <span>Entries: <b>${list.length}</b></span>
    <span>Billed: <b style="color:var(--pri)">${fmt(totBill)}</b></span>
    <span>Inflow: <b style="color:var(--ok)">${fmt(totIn)}</b></span>
    <span>Outflow: <b style="color:var(--err)">${fmt(totOut)}</b></span>
    <span>Supplier Credit: <b style="color:var(--warn)">${fmt(totSup)}</b></span>
  `;

  const badgeCls = k => k === 'IN' ? 'b-ok' : (k === 'OUT' ? 'b-err' : (k === 'SUP' ? 'b-warn' : 'b-pri'));
  document.getElementById('allTxTbl').innerHTML = list.length ? `<table>
    <tr><th>Date</th><th>Type</th><th>Ref / Mode</th><th>Party</th><th>Details</th><th class="txt-r">Amount</th><th>Actions</th></tr>
    ${list.slice(0, 250).map(x => `<tr>
      <td>${esc(fmtDateIN(x.date))}</td>
      <td><span class="badge ${badgeCls(x.kind)}">${esc(x.label)}</span></td>
      <td><b>${esc(x.refNo)}</b></td>
      <td><b>${esc(x.party)}</b></td>
      <td class="mut">${esc(x.sub || '-')}</td>
      <td class="txt-r"><b>${fmt(x.amount)}</b></td>
      <td>
        ${x.src === 'JOB' ? `<button class="btn btn-ok btn-sm" onclick="shareJobBillImage('${x.id}')">Img</button> <button class="btn btn-warn btn-sm" onclick="shareJobBillPdf('${x.id}')">PDF</button> <button class="btn btn-out btn-sm" onclick="printCustomerDoc('${x.id}')">Print</button> <button class="btn btn-out btn-sm" onclick="openBillModal('${x.id}')">Open</button>` : ''}
        ${x.src === 'PAY' ? `<button class="btn btn-err btn-sm" onclick="delPay('${x.id}')">Del</button>` : ''}
        ${x.src === 'SUP' ? `<button class="btn btn-err btn-sm" onclick="delSupTx('${x.id}')">Del</button>` : ''}
      </td>
    </tr>`).join('')}
  </table>` : '<div class="mut">No transactions match this filter.</div>';
}

function exportAllTxCSV() {
  const list = buildAllTransactions();
  let csv = 'Date,Type,RefOrMode,Party,Details,Amount\n';
  list.forEach(x => { csv += `${x.date},"${x.label}","${x.refNo}","${(x.party || '').replace(/"/g, '""')}","${(x.sub || '').replace(/"/g, '""')}",${x.amount}\n`; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'All_Transactions_' + todayStr() + '.csv';
  a.click();
}

function delSupTx(id) {
  if (!confirm('Delete this supplier bill entry?')) return;
  DB.supplierTx = DB.supplierTx.filter(x => x.id !== id);
  renderAll();
  enqueue('deleteSupplierTx', [id]);
}

// ==================== PAYMENTS & SUPPLIER BILLS ====================
function ensurePartyDatalist(type) {
  let dl = document.getElementById('payPartyAutoList');
  if (!dl) {
    dl = document.createElement('datalist');
    dl.id = 'payPartyAutoList';
    document.body.appendChild(dl);
  }
  const names = type === 'IN'
    ? [...new Set([...DB.customers.map(c => c.name), ...DB.jobs.map(j => j.customerName)].filter(Boolean))]
    : [...new Set(DB.supplierTx.map(t => t.supplierName).filter(Boolean))];
  dl.innerHTML = names.sort().map(n => `<option value="${esc(n)}">`).join('');
  const inp = document.getElementById('pmParty');
  if (inp) inp.setAttribute('list', 'payPartyAutoList');
}

function openPayModal(type, jobId, partyName) {
  document.getElementById('pmType').value = type;
  document.getElementById('pmDate').value = todayStr();
  document.getElementById('pmTitle').textContent = type === 'IN' ? 'Payment In (Bill or Uchak / Advance)' : 'Payment Out / Expense';
  document.getElementById('pmRefTypeWrap').classList.toggle('hidden', type === 'IN');
  document.getElementById('pmJobWrap').classList.toggle('hidden', type === 'OUT');
  document.getElementById('pmPartyLbl').textContent = type === 'IN' ? 'Customer Name (Pick existing for Khata) *' : 'Supplier / Expense Name *';
  document.getElementById('pmSupPhoneWrap').classList.add('hidden');
  document.getElementById('pmParty').value = partyName || '';
  document.getElementById('pmAmt').value = '';
  document.getElementById('pmNote').value = '';
  ensurePartyDatalist(type);

  if (type === 'IN') {
    const openJobs = DB.jobs.filter(j => j.docType !== 'EST' && (j.balance > 0 || j.status === 'WIP' || j.status === 'PENDING' || j.status === 'READY'));
    document.getElementById('pmJobSel').innerHTML = '<option value="">-- Uchak / Advance (On Party Account) --</option>' + openJobs.map(j =>
      `<option value="${j.id}">${esc(j.jobNo)} | ${esc(j.carNo)} - ${esc(j.customerName)} (Bill Due: ${fmt(j.balance)})</option>`
    ).join('');
    if (jobId) {
      document.getElementById('pmJobSel').value = jobId;
      onPayJobChange();
    } else if (partyName) {
      const led = getPartyLedgers().find(x => normPartyKey(x.name) === normPartyKey(partyName));
      if (led && led.netBal > 0) document.getElementById('pmAmt').value = led.netBal;
    }
  } else {
    document.getElementById('pmRefType').value = 'SUPPLIER';
    togglePayOutFields();
  }
  openModal('payModal');
}

function onPayJobChange() {
  const j = DB.jobs.find(x => x.id === document.getElementById('pmJobSel').value);
  if (j) { document.getElementById('pmParty').value = j.customerName; if (j.balance > 0) document.getElementById('pmAmt').value = j.balance; }
}

function togglePayOutFields() {
  const isSup = document.getElementById('pmRefType').value === 'SUPPLIER';
  document.getElementById('pmPartyLbl').textContent = isSup ? 'Supplier Name *' : 'Expense Title (Rent / Tea / Utility) *';
  document.getElementById('pmSupPhoneWrap').classList.toggle('hidden', !isSup);
}

function submitPayment() {
  const type = document.getElementById('pmType').value;
  const party = document.getElementById('pmParty').value.trim();
  const amt = Number(document.getElementById('pmAmt').value) || 0;
  if (!party || amt <= 0) return alert('Please enter Party Name and Amount.');
  const refType = type === 'IN' ? 'JOB' : document.getElementById('pmRefType').value;
  const refId = type === 'IN' ? document.getElementById('pmJobSel').value : '';
  const dt = document.getElementById('pmDate').value || todayStr();
  const mode = document.getElementById('pmMode').value;
  let note = document.getElementById('pmNote').value.trim();
  if (type === 'IN' && !refId && !note) note = 'Uchak / On Account';
  const phone = document.getElementById('pmSupPhone').value.trim();
  const pid = 'PAY' + Date.now();
  const payload = { id: pid, date: dt, type, refType, refId, partyName: party, phone, mode, amount: amt, note };
  DB.payments.push(payload);

  if (type === 'IN' && refId) {
    const j = DB.jobs.find(x => x.id === refId);
    if (j) { j.paidTotal = (Number(j.paidTotal) || 0) + amt; j.balance = Math.max(0, Math.round((j.grandTotal - j.paidTotal) * 100) / 100); }
  } else if (type === 'IN' && !refId && normPartyKey(party) !== 'walk-in customer') {
    // Ensure customer exists in All Parties so Uchak/Advance immediately shows in Khata!
    const exists = DB.customers.some(c => normPartyKey(c.name) === normPartyKey(party));
    if (!exists) {
      const cid = localUpsertCustomer({ name: party, phone: '' });
      enqueue('saveCustomer', [{ id: cid, name: party, phone: '', address: '', dob: '' }]);
    }
  }
  if (type === 'OUT' && refType === 'SUPPLIER') {
    DB.supplierTx.push({ id: 'STX_' + pid, date: dt, supplierName: party, phone, txType: 'PAY', amount: amt, mode, note });
  }
  closeModal('payModal');
  renderAll();
  enqueue('addPayment', [payload]);
  toast(type === 'IN' && !refId ? ('Uchak payment (' + fmt(amt) + ') added to ' + party + "'s Khata.") : 'Payment saved.');
}

function delPay(id) {
  if (!confirm('Delete this payment entry?')) return;
  const p = DB.payments.find(x => x.id === id);
  DB.payments = DB.payments.filter(x => x.id !== id);
  if (p && p.type === 'IN' && p.refId) {
    const j = DB.jobs.find(x => x.id === p.refId);
    if (j) { j.paidTotal = Math.max(0, (Number(j.paidTotal) || 0) - (Number(p.amount) || 0)); j.balance = Math.max(0, j.grandTotal - j.paidTotal); }
  }
  renderAll();
  enqueue('deletePayment', [id]);
}

function openSupBillModal() {
  document.getElementById('sbDate').value = todayStr();
  ['sbName','sbPhone','sbAmt','sbNote'].forEach(i => document.getElementById(i).value = '');
  const names = [...new Set(DB.supplierTx.map(t => t.supplierName))];
  document.getElementById('supNamesList').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
  openModal('supModal');
}

function submitSupBill() {
  const nm = document.getElementById('sbName').value.trim();
  const amt = Number(document.getElementById('sbAmt').value) || 0;
  if (!nm || amt <= 0) return alert('Please enter Supplier Name and Amount.');
  const obj = { id: 'STX' + Date.now(), date: document.getElementById('sbDate').value, supplierName: nm, phone: document.getElementById('sbPhone').value.trim(), amount: amt, note: document.getElementById('sbNote').value.trim() };
  DB.supplierTx.push({ ...obj, txType: 'BILL', mode: 'Credit' });
  closeModal('supModal');
  renderAll();
  enqueue('addSupplierBill', [obj]);
  toast('Supplier bill added.');
}

// ==================== REPORTS ====================
function setRepRange(kind, skipRender) {
  const d = new Date();
  let f = todayStr(), t = todayStr();
  if (kind === 'month') f = todayStr().slice(0, 7) + '-01';
  else if (kind === 'lastmonth') {
    const ld = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const ed = new Date(d.getFullYear(), d.getMonth(), 0);
    f = ld.getFullYear() + '-' + String(ld.getMonth() + 1).padStart(2, '0') + '-01';
    t = ed.getFullYear() + '-' + String(ed.getMonth() + 1).padStart(2, '0') + '-' + String(ed.getDate()).padStart(2, '0');
  } else if (kind === 'all') { f = '2020-01-01'; t = '2035-12-31'; }
  document.getElementById('repFrom').value = f;
  document.getElementById('repTo').value = t;
  if (!skipRender) renderReports();
}

function setRepTab(t) {
  repTab = t;
  ['analysis', 'allsales', 'party', 'mech', 'due'].forEach(x => document.getElementById('rt-' + x).classList.toggle('active', x === t));
  renderReports();
}

function getFilteredSales() {
  const f = document.getElementById('repFrom').value || '2020-01-01';
  const t = document.getElementById('repTo').value || '2035-12-31';
  return DB.jobs.filter(j => j.docType !== 'EST' && j.status !== 'ESTIMATE' && j.grandTotal > 0 && j.date >= f && j.date <= t);
}

function renderReports() {
  const f = document.getElementById('repFrom').value || '2020-01-01';
  const t = document.getElementById('repTo').value || '2035-12-31';
  const sales = getFilteredSales();
  const pays = DB.payments.filter(p => p.date >= f && p.date <= t);
  const totSales = sales.reduce((s, j) => s + (Number(j.grandTotal) || 0), 0);
  const totParts = sales.reduce((s, j) => s + (Number(j.partsSub) || 0), 0);
  const totLab = sales.reduce((s, j) => s + (Number(j.labourSub) || 0), 0);
  const totIn = pays.filter(p => p.type === 'IN').reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const totOut = pays.filter(p => p.type === 'OUT').reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const cashIn = pays.filter(p => p.type === 'IN' && p.mode === 'Cash').reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const upiIn = pays.filter(p => p.type === 'IN' && p.mode !== 'Cash').reduce((s, p) => s + (Number(p.amount) || 0), 0);

  document.getElementById('repKpis').innerHTML = `
    <div class="stat"><div class="stat-l">Total Billed (${sales.length})</div><div class="stat-v" style="color:var(--pri)">${fmt(totSales)}</div></div>
    <div class="stat"><div class="stat-l">Parts Revenue</div><div class="stat-v">${fmt(totParts)}</div></div>
    <div class="stat"><div class="stat-l">Labour Revenue</div><div class="stat-v" style="color:#6d28d9">${fmt(totLab)}</div></div>
    <div class="stat"><div class="stat-l">Total Inflow</div><div class="stat-v" style="color:var(--ok)">${fmt(totIn)}</div></div>
    <div class="stat"><div class="stat-l">Total Outflow</div><div class="stat-v" style="color:var(--err)">${fmt(totOut)}</div></div>
    <div class="stat"><div class="stat-l">Net Cashflow</div><div class="stat-v" style="color:${totIn - totOut >= 0 ? 'var(--ok)' : 'var(--err)'}">${fmt(totIn - totOut)}</div></div>
  `;

  const box = document.getElementById('repContent');
  if (repTab === 'analysis') {
    const pPct = totSales ? Math.round(totParts * 100 / totSales) : 0;
    const lPct = totSales ? Math.round(totLab * 100 / totSales) : 0;
    const cPct = totIn ? Math.round(cashIn * 100 / totIn) : 0;
    const uPct = totIn ? Math.round(upiIn * 100 / totIn) : 0;
    const pMap = {}, lMap = {};
    sales.forEach(j => {
      (j.parts || []).forEach(p => { pMap[p.name] = (pMap[p.name] || 0) + (Number(p.net) || 0); });
      (j.labour || []).forEach(l => { lMap[l.name] = (lMap[l.name] || 0) + (Number(l.net) || 0); });
    });
    const topP = Object.entries(pMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const topL = Object.entries(lMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
    box.innerHTML = `<div class="grid-2">
      <div class="card"><div class="card-hdr"><h3>Revenue &amp; Collection Split</h3></div>
        <div style="margin-bottom:10px;">Parts &amp; Oils: <b>${fmt(totParts)} (${pPct}%)</b><div class="bar-bg"><div class="bar-fill" style="width:${pPct}%"></div></div></div>
        <div style="margin-bottom:10px;">Labour: <b>${fmt(totLab)} (${lPct}%)</b><div class="bar-bg"><div class="bar-fill" style="width:${lPct}%;background:#6d28d9"></div></div></div>
        <div style="margin-bottom:10px;">Cash In: <b>${fmt(cashIn)} (${cPct}%)</b><div class="bar-bg"><div class="bar-fill" style="width:${cPct}%;background:#15803d"></div></div></div>
        <div>UPI / Bank In: <b>${fmt(upiIn)} (${uPct}%)</b><div class="bar-bg"><div class="bar-fill" style="width:${uPct}%;background:#0369a1"></div></div></div>
      </div>
      <div class="card"><div class="card-hdr"><h3>Top Selling Parts</h3></div>${topP.length ? `<table><tr><th>Item</th><th class="txt-r">Revenue</th></tr>${topP.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="txt-r"><b>${fmt(v)}</b></td></tr>`).join('')}</table>` : '<div class="mut">No data.</div>'}</div>
    </div>
    <div class="card"><div class="card-hdr"><h3>Top Labour Services</h3></div>${topL.length ? `<table><tr><th>Service</th><th class="txt-r">Revenue</th></tr>${topL.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="txt-r"><b>${fmt(v)}</b></td></tr>`).join('')}</table>` : '<div class="mut">No data.</div>'}</div>`;
  } else if (repTab === 'allsales') {
    box.innerHTML = `<div class="card"><div class="tbl-wrap"><table>
      <tr><th>Date</th><th>Bill No</th><th>Type</th><th>Customer</th><th>Vehicle</th><th>Mechanic</th><th>Parts</th><th>Labour</th><th>Total</th><th>Paid</th><th>Due</th><th></th></tr>
      ${sales.sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(j => `<tr>
        <td>${esc(fmtDateIN(j.date))}</td><td><b>${esc(j.jobNo)}</b></td><td>${esc(j.docType)}</td>
        <td>${esc(j.customerName)}</td><td>${esc(j.carNo)}</td><td><span class="mut">${esc(j.mechanics || '-')}</span></td><td>${j.partsSub}</td><td>${j.labourSub}</td>
        <td><b>${fmt(j.grandTotal)}</b></td><td style="color:var(--ok)">${j.paidTotal}</td><td style="color:var(--err)">${j.balance}</td>
        <td style="white-space:nowrap;"><button class="btn btn-ok btn-sm" onclick="shareJobBillImage('${j.id}')">Img</button> <button class="btn btn-warn btn-sm" onclick="shareJobBillPdf('${j.id}')">PDF</button> <button class="btn btn-out btn-sm" onclick="printCustomerDoc('${j.id}')">Print</button></td>
      </tr>`).join('')}
    </table></div></div>`;
  } else if (repTab === 'party') {
    const validJobIds = new Set(DB.jobs.map(j => j.id));
    const pMap = {};
    function getPM(custId, name, phone) {
      const nk = normPartyKey(name || 'Walk-in');
      if (!pMap[nk]) {
        const cust = DB.customers.find(c => (custId && c.id === custId) || normPartyKey(c.name) === nk);
        pMap[nk] = { key: cust ? cust.id : ('NAME_' + nk), id: cust ? cust.id : (custId || ''), name: cust ? cust.name : (name || 'Walk-in'), phone: (cust && cust.phone) || phone || '', bills: 0, total: 0, paid: 0, uchak: 0, cars: new Set() };
      }
      return pMap[nk];
    }
    sales.forEach(j => {
      const pm = getPM(j.customerId, j.customerName, j.customerPhone);
      pm.bills++; pm.total += Number(j.grandTotal) || 0; pm.paid += Number(j.paidTotal) || 0;
      if (j.carNo) pm.cars.add(j.carNo);
    });
    pays.filter(p => p.type === 'IN' && (!p.refId || !validJobIds.has(p.refId))).forEach(p => {
      const pm = getPM('', p.partyName, '');
      const amt = Number(p.amount) || 0;
      pm.paid += amt; pm.uchak += amt;
    });
    const arr = Object.values(pMap).map(x => ({ ...x, bal: Math.round((x.total - x.paid) * 100) / 100 })).sort((a, b) => b.total - a.total || b.paid - a.paid);
    box.innerHTML = `<div class="card"><div class="tbl-wrap"><table>
      <tr><th>Customer</th><th>Vehicles</th><th>Bills</th><th>Total Sale</th><th>Paid</th><th>Net Balance</th><th>Actions</th></tr>
      ${arr.map(x => `<tr>
        <td><b>${esc(x.name)}</b><br><span class="mut">${esc(x.phone)}</span></td><td>${[...x.cars].join(', ') || '-'}</td><td>${x.bills}</td>
        <td><b>${fmt(x.total)}</b></td>
        <td style="color:var(--ok)"><b>${fmt(x.paid)}</b>${x.uchak > 0 ? `<br><span class="mut">Uchak: ${fmt(x.uchak)}</span>` : ''}</td>
        <td>${x.bal > 0 ? `<b style="color:var(--err)">Due: ${fmt(x.bal)}</b>` : (x.bal < 0 ? `<b style="color:var(--ok)">Jama: ${fmt(Math.abs(x.bal))}</b>` : '<b style="color:var(--ok)">₹0</b>')}</td>
        <td style="white-space:nowrap;">
          <button class="btn btn-out btn-sm" onclick="openPartyLedger('${esc(x.key)}')">Ledger</button>
          ${x.id ? `<button class="btn btn-out btn-sm" onclick="openPartyModal('${esc(x.id)}')">Edit</button>` : ''}
          ${x.bal > 0 && x.phone ? `<button class="btn btn-ok btn-sm" onclick="waPartyBalance('${esc(x.key)}')">WA</button>` : ''}
        </td>
      </tr>`).join('')}
    </table></div></div>`;
  } else if (repTab === 'mech') {
    const mMap = {};
    sales.forEach(j => {
      const ms = (j.mechanics || 'Unassigned').split(',').map(x => x.trim()).filter(Boolean);
      ms.forEach(m => {
        if (!mMap[m]) mMap[m] = { name: m, cars: 0, labour: 0, total: 0 };
        mMap[m].cars++; mMap[m].labour += Math.round((j.labourSub || 0) / ms.length); mMap[m].total += Math.round((j.grandTotal || 0) / ms.length);
      });
    });
    const arr = Object.values(mMap).sort((a, b) => b.labour - a.labour);
    box.innerHTML = `<div class="card"><div class="tbl-wrap"><table>
      <tr><th>Mechanic</th><th>Jobs</th><th>Labour Revenue</th><th>Total Billed</th></tr>
      ${arr.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>${m.cars}</td><td><b>${fmt(m.labour)}</b></td><td>${fmt(m.total)}</td></tr>`).join('')}
    </table></div></div>`;
  } else {
    const limit = new Date(); limit.setDate(limit.getDate() + 15);
    const dueList = DB.jobs.filter(j => j.nextServDate && new Date(j.nextServDate) <= limit).sort((a, b) => a.nextServDate.localeCompare(b.nextServDate));
    box.innerHTML = `<div class="card"><div class="card-hdr"><h3>Upcoming Service Due (Next 15 Days)</h3></div>${dueList.length ? `<div class="tbl-wrap"><table>
      <tr><th>Due Date</th><th>Next KM</th><th>Vehicle</th><th>Customer</th><th></th></tr>
      ${dueList.map(j => `<tr><td><b>${esc(fmtDateIN(j.nextServDate))}</b></td><td>${esc(j.nextServKm || '-')}</td><td>${esc(j.carNo)} (${esc(j.model)})</td><td>${esc(j.customerName)} (${esc(j.customerPhone)})</td><td><button class="btn btn-ok btn-sm" onclick="waReminder('${j.id}','DUE')">WA Remind</button></td></tr>`).join('')}
    </table></div>` : '<div class="mut">No vehicles due for service in the next 15 days.</div>'}</div>`;
  }
}

function exportSalesCSV() {
  const sales = getFilteredSales();
  let csv = 'Date,BillNo,Type,Customer,Phone,CarNo,Model,PartsSub,LabourSub,Discount,GrandTotal,Paid,Balance,Status\n';
  sales.forEach(j => {
    csv += `${j.date},"${j.jobNo}",${j.docType},"${(j.customerName || '').replace(/"/g, '""')}","${j.customerPhone}","${j.carNo}","${j.model}",${j.partsSub},${j.labourSub},${j.commonDiscAmt},${j.grandTotal},${j.paidTotal},${j.balance},${j.status}\n`;
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'Workshop_Sales_' + todayStr() + '.csv';
  a.click();
}

// ==================== SETTINGS, LABOUR, MECHANICS & CSV IMPORT ====================
function setMasterTab(t) {
  ['print', 'labour', 'import', 'mech'].forEach(x => {
    document.getElementById('m-' + x).classList.toggle('hidden', x !== t);
    document.getElementById('mt-' + x).classList.toggle('active', x === t);
  });
}

function fillSettingsUI() {
  const s = DB.settings || {};
  document.getElementById('sCompName').value = s.companyName || '';
  document.getElementById('sTagline').value = s.tagline || '';
  document.getElementById('sPhone').value = s.phone || '';
  document.getElementById('sUpi').value = s.upiId || '';
  document.getElementById('sEmail').value = s.email || '';
  document.getElementById('sPrefix').value = s.jobPrefix || 'JC';
  document.getElementById('sSyncSec').value = s.syncSec !== undefined ? s.syncSec : '30';
  document.getElementById('sAddr').value = s.address || '';
  document.getElementById('sPaper').value = s.paperSize || 'A4';
  document.getElementById('sColor').value = s.accentColor || '#7c6a1f';
  document.getElementById('sFont').value = s.fontSize || '12.5';
  document.getElementById('sShowLogo').checked = s.showLogo !== 'false';
  document.getElementById('sShowSignImg').checked = s.showSignImg !== 'false';
  document.getElementById('sShowCar').checked = s.showCarBox !== 'false';
  document.getElementById('sShowPDisc').checked = s.showPartDisc !== 'false';
  document.getElementById('sShowTerms').checked = s.showTerms !== 'false';
  document.getElementById('sShowSign').checked = s.showSign !== 'false';
  document.getElementById('sShowUpi').checked = s.showUpi !== 'false';
  document.getElementById('sShowNext').checked = s.showNextServ !== 'false';
  document.getElementById('sTerms').value = s.terms || '';
  document.getElementById('sCompList').value = s.commonComplaints || '';
  document.getElementById('sApiUrl').value = getApiUrl();

  if (s.logoData) {
    document.getElementById('logoPrev').src = s.logoData;
    document.getElementById('logoPrev').classList.remove('hidden');
    document.getElementById('logoClrBtn').classList.remove('hidden');
    document.getElementById('logoInfo').textContent = Math.round(s.logoData.length / 1024) + ' KB saved';
  }
  if (s.signData) {
    document.getElementById('signPrev').src = s.signData;
    document.getElementById('signPrev').classList.remove('hidden');
    document.getElementById('signClrBtn').classList.remove('hidden');
    document.getElementById('signInfo').textContent = Math.round(s.signData.length / 1024) + ' KB saved';
  }
}

function saveAllSettings() {
  const up = {
    companyName: document.getElementById('sCompName').value.trim(),
    tagline: document.getElementById('sTagline').value.trim(),
    phone: document.getElementById('sPhone').value.trim(),
    upiId: document.getElementById('sUpi').value.trim(),
    email: document.getElementById('sEmail').value.trim(),
    jobPrefix: document.getElementById('sPrefix').value.trim() || 'JC',
    syncSec: document.getElementById('sSyncSec').value,
    address: document.getElementById('sAddr').value.trim(),
    logoData: DB.settings.logoData || '',
    signData: DB.settings.signData || '',
    paperSize: document.getElementById('sPaper').value,
    accentColor: document.getElementById('sColor').value,
    fontSize: document.getElementById('sFont').value,
    showLogo: String(document.getElementById('sShowLogo').checked),
    showSignImg: String(document.getElementById('sShowSignImg').checked),
    showCarBox: String(document.getElementById('sShowCar').checked),
    showPartDisc: String(document.getElementById('sShowPDisc').checked),
    showTerms: String(document.getElementById('sShowTerms').checked),
    showSign: String(document.getElementById('sShowSign').checked),
    showUpi: String(document.getElementById('sShowUpi').checked),
    showNextServ: String(document.getElementById('sShowNext').checked),
    terms: document.getElementById('sTerms').value,
    commonComplaints: document.getElementById('sCompList').value
  };
  DB.settings = Object.assign(DB.settings, up);
  document.getElementById('sideBrand').textContent = up.companyName || 'Workshop Pro';
  startSyncTimer();
  enqueue('saveSettings', [up]);
  syncNow(true);
  toast('Settings saved.');
}

function updateApiUrl() {
  const u = document.getElementById('sApiUrl').value.trim();
  if (!u || !u.startsWith('https://script.google.com/')) return alert('Please enter a valid Google Apps Script /exec URL.');
  setApiUrl(u);
  document.getElementById('apiUrlInp').value = u;
  toast('API URL updated. Syncing...');
  syncNow(false);
}

let labCatFilter = 'ALL';
let selectedLabIds = new Set();

function setLabCatFilter(cat) {
  labCatFilter = cat;
  selectedLabIds.clear();
  renderLabourMaster();
}

function toggleLabSel(id, checked) {
  if (checked) selectedLabIds.add(id);
  else selectedLabIds.delete(id);
  const btn = document.getElementById('btnDelSelLabs');
  if (btn) {
    btn.textContent = 'Delete Selected (' + selectedLabIds.size + ')';
    btn.classList.toggle('hidden', selectedLabIds.size === 0);
  }
}

function toggleAllVisibleLabs(checked) {
  document.querySelectorAll('.lab-chk').forEach(cb => {
    cb.checked = checked;
    const id = cb.getAttribute('data-id');
    if (checked) selectedLabIds.add(id); else selectedLabIds.delete(id);
  });
  const btn = document.getElementById('btnDelSelLabs');
  if (btn) {
    btn.textContent = 'Delete Selected (' + selectedLabIds.size + ')';
    btn.classList.toggle('hidden', selectedLabIds.size === 0);
  }
}

function deleteSelectedLabs() {
  const ids = Array.from(selectedLabIds);
  if (!ids.length) return;
  if (!confirm('Delete ' + ids.length + ' selected service(s)?')) return;
  const idSet = new Set(ids);
  DB.labour = DB.labour.filter(x => !idSet.has(x.id));
  selectedLabIds.clear();
  ids.forEach(id => enqueue('deleteLabour', [id]));
  renderLabourMaster();
  toast('Deleted ' + ids.length + ' service(s).');
}

function renderLabourMaster() {
  const q = (document.getElementById('labSearch').value || '').trim();
  const cats = [...new Set(DB.labour.map(l => l.category || 'General'))].sort();
  if (labCatFilter !== 'ALL' && !cats.includes(labCatFilter)) labCatFilter = 'ALL';

  let list = DB.labour.filter(l => labCatFilter === 'ALL' || (l.category || 'General') === labCatFilter);
  if (q) list = list.filter(l => katkaScore(q, l.name + ' ' + l.category, []) > 0);

  const editId = (document.getElementById('lId') && document.getElementById('lId').value) || '';
  const editBanner = editId ? `<div class="edit-banner"><span>Editing Service: ${esc(document.getElementById('lName').value)} — Update fields above and click "+ Save Labour"</span><button class="btn btn-out btn-sm" onclick="resetLabourForm()">Cancel Edit</button></div>` : '';

  const toolbar = `<div class="row" style="justify-content:space-between;margin-bottom:10px;">
    <div class="row" style="gap:6px;">
      <select onchange="setLabCatFilter(this.value)" style="width:auto;padding:6px 10px;font-size:12.5px;">
        <option value="ALL" ${labCatFilter === 'ALL' ? 'selected' : ''}>All Categories (${DB.labour.length})</option>
        ${cats.map(c => `<option value="${esc(c)}" ${labCatFilter === c ? 'selected' : ''}>${esc(c)} (${DB.labour.filter(x => (x.category || 'General') === c).length})</option>`).join('')}
      </select>
      <span class="mut">Showing ${list.length} service(s)</span>
    </div>
    <div class="row">
      <button id="btnDelSelLabs" class="btn btn-err btn-sm ${selectedLabIds.size ? '' : 'hidden'}" onclick="deleteSelectedLabs()">Delete Selected (${selectedLabIds.size})</button>
    </div>
  </div>`;

  document.getElementById('labTable').innerHTML = editBanner + toolbar + (list.length ? `<table>
    <tr>
      <th style="width:32px;"><input type="checkbox" style="width:auto;" onchange="toggleAllVisibleLabs(this.checked)"></th>
      <th>Service</th><th>Category</th><th>Actions</th><th>Seg A</th><th>Seg B</th><th>Seg C</th><th>Seg D</th><th>Lux</th>
    </tr>
    ${list.map(l => `<tr style="${l.id === editId ? 'background:#eff6ff;' : ''}">
      <td><input type="checkbox" class="lab-chk" data-id="${esc(l.id)}" style="width:auto;" ${selectedLabIds.has(l.id) ? 'checked' : ''} onchange="toggleLabSel('${esc(l.id)}', this.checked)"></td>
      <td><b>${esc(l.name)}</b></td>
      <td><span class="badge">${esc(l.category)}</span></td>
      <td style="white-space:nowrap;">
        <button class="btn btn-pri btn-sm" onclick="editLab('${esc(l.id)}')">Edit</button>
        <button class="btn btn-err btn-sm" onclick="delLab('${esc(l.id)}')">Del</button>
      </td>
      <td>${l.rateA}</td><td>${l.rateB}</td><td>${l.rateC}</td><td>${l.rateD}</td><td>${l.rateLux}</td>
    </tr>`).join('')}
  </table>` : '<div class="mut">No labour rates found.</div>');
}

function submitLabour() {
  const id = document.getElementById('lId').value || ('L' + Date.now());
  const isEdit = !!document.getElementById('lId').value;
  const l = {
    id, name: document.getElementById('lName').value.trim(), category: document.getElementById('lCat').value.trim() || 'General',
    rateA: Number(document.getElementById('lA').value) || 0, rateB: Number(document.getElementById('lB').value) || 0,
    rateC: Number(document.getElementById('lC').value) || 0, rateD: Number(document.getElementById('lD').value) || 0,
    rateLux: Number(document.getElementById('lLux').value) || 0
  };
  if (!l.name) return alert('Please enter service name.');
  const idx = DB.labour.findIndex(x => x.id === id);
  if (idx >= 0) DB.labour[idx] = l; else DB.labour.push(l);
  resetLabourForm();
  renderLabourMaster();
  enqueue('saveLabour', [l]);
  toast(isEdit ? 'Service updated.' : 'Service added.');
}

function editLab(id) {
  const l = DB.labour.find(x => x.id === id);
  if (!l) return;
  document.getElementById('lId').value = l.id;
  document.getElementById('lName').value = l.name;
  document.getElementById('lCat').value = l.category;
  document.getElementById('lA').value = l.rateA;
  document.getElementById('lB').value = l.rateB;
  document.getElementById('lC').value = l.rateC;
  document.getElementById('lD').value = l.rateD;
  document.getElementById('lLux').value = l.rateLux;
  renderLabourMaster();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => { const el = document.getElementById('lName'); if (el) el.focus(); }, 250);
  toast('Loaded "' + l.name + '" above for editing.');
}

function resetLabourForm() {
  ['lId','lName','lCat','lA','lB','lC','lD','lLux'].forEach(i => document.getElementById(i).value = '');
  renderLabourMaster();
}

function delLab(id) {
  const l = DB.labour.find(x => x.id === id);
  if (!confirm('Delete service "' + (l ? l.name : id) + '"?')) return;
  DB.labour = DB.labour.filter(x => x.id !== id);
  selectedLabIds.delete(id);
  renderLabourMaster();
  enqueue('deleteLabour', [id]);
  toast('Service deleted.');
}

function renderMechanics() {
  document.getElementById('mechTable').innerHTML = DB.mechanics.length ? `<table>
    <tr><th>Name</th><th>Phone</th><th>Speciality</th><th></th></tr>
    ${DB.mechanics.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.phone)}</td><td>${esc(m.role)}</td><td><button class="btn btn-err btn-sm" onclick="delMech('${m.id}')">Del</button></td></tr>`).join('')}
  </table>` : '<div class="mut">No mechanics added yet.</div>';
}

function submitMech() {
  const nm = document.getElementById('mName').value.trim();
  if (!nm) return alert('Please enter mechanic name.');
  const obj = { id: 'M' + Date.now(), name: nm, phone: document.getElementById('mPhone').value.trim(), role: document.getElementById('mRole').value.trim() };
  DB.mechanics.push(obj);
  ['mName','mPhone','mRole'].forEach(i => document.getElementById(i).value = '');
  renderMechanics();
  enqueue('saveMechanic', [obj]);
  toast('Mechanic added.');
}

function delMech(id) {
  if (!confirm('Delete this mechanic?')) return;
  DB.mechanics = DB.mechanics.filter(x => x.id !== id);
  renderMechanics();
  enqueue('deleteMechanic', [id]);
}

async function doChangePin() {
  const o = document.getElementById('oldPin').value.trim();
  const n = document.getElementById('newPin').value.trim();
  if (!o || !n) return alert('Enter both Current PIN and New PIN.');
  try {
    await apiPost({ action: 'changePin', oldPin: o, newPin: n });
    PIN = n;
    try { sessionStorage.setItem('wp7_pin', n); localStorage.setItem(PIN_HASH_KEY, quickPinHash(n)); } catch (e) {}
    document.getElementById('oldPin').value = '';
    document.getElementById('newPin').value = '';
    toast('PIN updated successfully.');
  } catch (e) {
    alert(e.message || e);
  }
}

// ==================== BULK CSV IMPORTERS ====================
function parseCSV(text) {
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], nxt = text[i + 1];
    if (inQ) {
      if (c === '"' && nxt === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && nxt === '\n') i++;
        row.push(cell.trim());
        if (row.some(x => x !== '')) rows.push(row);
        row = []; cell = '';
      } else cell += c;
    }
  }
  if (cell || row.length) { row.push(cell.trim()); if (row.some(x => x !== '')) rows.push(row); }
  return rows;
}

function findCol(hdrs, keys) {
  for (const k of keys) {
    const i = hdrs.findIndex(h => h.indexOf(k) >= 0);
    if (i >= 0) return i;
  }
  return -1;
}

async function importPartsCSV() {
  const files = Array.from(document.getElementById('csvPartsFile').files);
  if (!files.length) return alert('Select at least one CSV file.');
  const st = document.getElementById('csvPartsStatus');
  st.textContent = 'Reading files...';
  const items = [];
  for (const f of files) {
    const rows = parseCSV(await f.text());
    if (rows.length < 2) continue;
    const h = rows[0].map(x => x.toLowerCase());
    const iName = findCol(h, ['item name','part name','product','name','description','title']);
    const iSale = findCol(h, ['unit price','sale price','selling','mrp','rate','price']);
    const iBuy = findCol(h, ['purchase','buy','cost']);
    const iCat = findCol(h, ['category','group','type']);
    const iStock = findCol(h, ['current stock','stock','qty','quantity','opening']);
    const iTag = findCol(h, ['subcategory','model','brand','car','vehicle','tag']);
    const iUnit = findCol(h, ['unit']);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], nm = r[iName >= 0 ? iName : 0];
      if (!nm) continue;
      items.push({
        name: nm,
        salePrice: Number(String(r[iSale >= 0 ? iSale : 1] || 0).replace(/[^\d.]/g, '')) || 0,
        buyPrice: iBuy >= 0 ? (Number(String(r[iBuy] || 0).replace(/[^\d.]/g, '')) || 0) : 0,
        category: iCat >= 0 ? (r[iCat] || 'Parts') : 'Parts',
        stock: iStock >= 0 ? (Number(String(r[iStock] || 0).replace(/[^\d.]/g, '')) || 0) : 0,
        modelTag: iTag >= 0 ? (r[iTag] || '') : '',
        minStock: 2,
        unit: iUnit >= 0 ? (r[iUnit] || 'Pcs') : 'Pcs'
      });
    }
  }
  if (!items.length) { st.textContent = 'No valid items found in CSV.'; return; }
  let added = 0, updated = 0;
  try {
    for (let i = 0; i < items.length; i += 200) {
      st.textContent = `Importing ${i + 1} - ${Math.min(i + 200, items.length)} of ${items.length}...`;
      const res = await apiPost({ action: 'bulkImportParts', pin: PIN, items: items.slice(i, i + 200) });
      added += res.added || 0; updated += res.updated || 0;
    }
    st.textContent = `Completed! Added ${added}, updated ${updated} items.`;
    DB.settings.lastModified = '0';
    syncNow(false);
  } catch (e) {
    st.textContent = 'Import error: ' + (e.message || e);
  }
}

async function importLabourCSV() {
  const f = document.getElementById('csvLabourFile').files[0];
  if (!f) return alert('Select a Labour CSV file.');
  const st = document.getElementById('csvLabourStatus');
  const rows = parseCSV(await f.text());
  if (rows.length < 2) return;
  const h = rows[0].map(x => x.toLowerCase());
  const iName = findCol(h, ['service','work','labour','item','name','particular']);
  const iCat = findCol(h, ['category','group']);
  const iA = findCol(h, ['seg a','segment a','hatch','a (',' a']);
  const iB = findCol(h, ['seg b','segment b','compact','b (',' b']);
  const iC = findCol(h, ['seg c','segment c','sedan','suv','c (',' c']);
  const iD = findCol(h, ['seg d','segment d','mpv','d (',' d']);
  const iL = findCol(h, ['lux','ev','premium']);
  const items = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i], nm = r[iName >= 0 ? iName : 0];
    if (!nm) continue;
    const num = idx => idx >= 0 ? (Number(String(r[idx] || 0).replace(/[^\d.]/g, '')) || 0) : 0;
    items.push({
      name: nm, category: iCat >= 0 ? (r[iCat] || 'General') : 'General',
      rateA: num(iA >= 0 ? iA : 1), rateB: num(iB >= 0 ? iB : 2),
      rateC: num(iC >= 0 ? iC : 3), rateD: num(iD >= 0 ? iD : 4), rateLux: num(iL >= 0 ? iL : 5)
    });
  }
  st.textContent = `Importing ${items.length} labour rates...`;
  try {
    const res = await apiPost({ action: 'bulkImportLabour', pin: PIN, items });
    st.textContent = `Completed! Added ${res.added || 0}, updated ${res.updated || 0} services.`;
    DB.settings.lastModified = '0';
    syncNow(false);
  } catch (e) {
    st.textContent = 'Import error: ' + (e.message || e);
  }
}

// ==================== LIGHTWEIGHT MOBILE CONTACT PICKER (v13) ====================
const APP_VERSION = 'v13';
const _contactTargets = {
  job:   { nameId: 'jCName', phoneId: 'jCPhone' },
  bill:  { nameId: 'bCName', phoneId: 'bCPhone' },
  party: { nameId: 'ptName', phoneId: 'ptPhone' }
};

function canPickContacts() {
  return typeof navigator !== 'undefined' && !!navigator.contacts && typeof navigator.contacts.select === 'function';
}

function cleanPhoneNum(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

function clearTelChips(ctx) {
  const bar = document.getElementById('cTelChips_' + ctx);
  if (bar) { bar.innerHTML = ''; bar.classList.add('hidden'); }
}

function renderTelChips(ctx, tels, activeNum) {
  const bar = document.getElementById('cTelChips_' + ctx);
  if (!bar) return;
  if (!tels || tels.length <= 1) {
    bar.innerHTML = '';
    bar.classList.add('hidden');
    return;
  }
  bar.innerHTML = '<span class="mut" style="font-size:11px;font-weight:700;">Select No:</span>' +
    tels.map(num => {
      const isAct = num === activeNum;
      const st = isAct ? 'background:var(--pri);color:#fff;border-color:var(--pri);' : '';
      return `<button type="button" class="chip" style="${st}margin:0;" onclick="selectPickedTel('${ctx}','${esc(num)}')">${esc(num)}</button>`;
    }).join('');
  bar.dataset.tels = JSON.stringify(tels);
  bar.classList.remove('hidden');
}

function selectPickedTel(ctx, num) {
  const cfg = _contactTargets[ctx];
  if (!cfg) return;
  const phoneEl = document.getElementById(cfg.phoneId);
  if (phoneEl) phoneEl.value = num;
  const bar = document.getElementById('cTelChips_' + ctx);
  let tels = [];
  try { tels = JSON.parse((bar && bar.dataset.tels) || '[]'); } catch (e) {}
  renderTelChips(ctx, tels, num);
  if (ctx === 'job') {
    const match = DB.customers.find(c => cleanPhoneNum(c.phone) === num);
    if (match) {
      document.getElementById('jCustId').value = match.id;
      const cars = DB.vehicles.filter(v => v.customerId === match.id);
      document.getElementById('custCarsBar').innerHTML = cars.length ? '<span class="mut">Saved Cars: </span>' + cars.map(v =>
        `<span class="chip" onclick="pickCar('${esc(v.carNo)}')">${esc(v.carNo)} (${esc(v.model)})</span>`
      ).join('') : '';
    }
  }
}

function applyPickedContact(ctx, rawName, rawTels) {
  const cfg = _contactTargets[ctx];
  if (!cfg) return;
  const tels = [...new Set((rawTels || []).map(cleanPhoneNum).filter(Boolean))];
  const primaryTel = tels[0] || '';

  const nameEl = document.getElementById(cfg.nameId);
  const phoneEl = document.getElementById(cfg.phoneId);
  document.querySelectorAll('.ac-list').forEach(x => x.classList.add('hidden'));

  const existing = primaryTel ? DB.customers.find(c => cleanPhoneNum(c.phone) === primaryTel) : null;

  if (ctx === 'job') {
    if (existing) {
      pickCust(existing.id);
      renderTelChips('job', tels, primaryTel);
      toast(tels.length > 1 ? 'Existing customer loaded! Tap below to switch number.' : 'Existing customer & saved cars loaded.');
      return;
    }
    document.getElementById('jCustId').value = '';
    document.getElementById('custCarsBar').innerHTML = '';
  } else if (ctx === 'bill') {
    if (existing) {
      pickBillCust(existing.id);
      renderTelChips('bill', tels, primaryTel);
      toast(tels.length > 1 ? 'Existing customer loaded! Tap below to switch number.' : 'Existing customer loaded.');
      return;
    }
    billCustId = '';
  }

  if (nameEl) nameEl.value = rawName || '';
  if (phoneEl) phoneEl.value = primaryTel;
  renderTelChips(ctx, tels, primaryTel);

  if (nameEl) {
    nameEl.focus();
    try { nameEl.setSelectionRange(nameEl.value.length, nameEl.value.length); } catch (e) {}
  }
  toast(tels.length > 1
    ? ('Contact added (' + tels.length + ' numbers) — select number & edit name if needed.')
    : 'Contact added! Edit name if needed.');
}

function parseVCardText(txt) {
  const lines = String(txt || '').replace(/\r\n[ \t]/g, '').split(/\r?\n/);
  let name = '';
  const tels = [];
  for (const line of lines) {
    if (/^FN[:;]/i.test(line)) {
      const idx = line.indexOf(':');
      if (idx >= 0) name = line.slice(idx + 1).trim();
    } else if (/^TEL[:;]/i.test(line)) {
      const idx = line.indexOf(':');
      if (idx >= 0) tels.push(line.slice(idx + 1).trim());
    }
  }
  return { name, tels };
}

function pickVcfFallback(ctx) {
  let inp = document.getElementById('_vcfPickInput');
  if (!inp) {
    inp = document.createElement('input');
    inp.id = '_vcfPickInput';
    inp.type = 'file';
    inp.accept = '.vcf,text/vcard';
    inp.className = 'hidden';
    document.body.appendChild(inp);
  }
  inp.value = '';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const { name, tels } = parseVCardText(await f.text());
    if (!name && !tels.length) return toast('No valid contact found in file.');
    applyPickedContact(ctx, name, tels);
  };
  inp.click();
}

async function pickPhoneContact(ctx) {
  if (canPickContacts()) {
    try {
      const picked = await navigator.contacts.select(['name', 'tel'], { multiple: false });
      if (!picked || !picked.length) return;
      const c = picked[0];
      const rawName = (c.name && c.name[0]) ? String(c.name[0]).trim() : '';
      applyPickedContact(ctx, rawName, c.tel || []);
      return;
    } catch (err) {
      if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
      toast('Contact picker error: ' + (err && err.message ? err.message : err));
      return;
    }
  }
  // Browser does not support direct Phonebook API (e.g. PC Chrome / iPhone / Non-Chrome Android browser)
  const isMob = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (confirm(
    (isMob
      ? 'Direct 1-tap Phonebook Picker works only in Google Chrome (Android) or Chrome-installed PWA.\n\n'
      : 'Direct Phonebook Picker works on Android Chrome mobile.\n\n') +
    'Press OK to pick a saved .vcf Contact file, or Cancel to close.'
  )) {
    pickVcfFallback(ctx);
  }
}

function initContactPickerUI() {
  Object.keys(_contactTargets).forEach(ctx => {
    const cfg = _contactTargets[ctx];
    const nameEl = document.getElementById(cfg.nameId);
    const phoneEl = document.getElementById(cfg.phoneId);

    if (phoneEl && !document.getElementById('cTelChips_' + ctx)) {
      const bar = document.createElement('div');
      bar.id = 'cTelChips_' + ctx;
      bar.className = 'hidden';
      bar.style.cssText = 'margin-top:5px;display:flex;flex-wrap:wrap;gap:5px;align-items:center;';
      phoneEl.parentElement.appendChild(bar);
    }

    if (nameEl && !document.getElementById('btnPickC_' + ctx)) {
      const parent = nameEl.parentElement;
      const lbl = parent.querySelector('label.lbl');
      if (lbl) {
        const hdr = document.createElement('div');
        hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;';
        lbl.style.marginBottom = '0';
        parent.insertBefore(hdr, lbl);
        hdr.appendChild(lbl);

        const btn = document.createElement('button');
        btn.id = 'btnPickC_' + ctx;
        btn.type = 'button';
        btn.className = 'btn btn-pri btn-sm';
        btn.style.cssText = 'padding:2px 8px;font-size:11px;line-height:1.3;border-radius:6px;white-space:nowrap;';
        btn.textContent = '+ Contact';
        btn.title = canPickContacts() ? 'Pick from Phone Contacts' : 'Phone Contacts (Android Chrome) / .vcf';
        btn.onclick = () => pickPhoneContact(ctx);
        hdr.appendChild(btn);
      }
    }
  });

  // Show tiny version stamp on lock screen so user can instantly confirm update loaded
  const lockH2 = document.querySelector('#lockScreen h2');
  if (lockH2 && !lockH2.dataset.verStamped) {
    lockH2.dataset.verStamped = '1';
    lockH2.innerHTML = 'Workshop Pro <span style="font-size:11px;font-weight:700;color:#64748b;vertical-align:middle;">' + APP_VERSION + '</span>';
  }
}

// =========================================================================
// WORKSHOP PRO v18 — SPLIT PARTIES, SALE SUMMARY, PARTY STATEMENT & DAY BOOK
// =========================================================================
let v18SplitKey = '';
let v18SplitFilter = 'ALL';
let v18SplitTxQ = '';
let v18SaleStatus = 'ALL';
let v18SaleQ = '';
let v18StmtKey = '';
let v18DayBookDate = '';

function escJs(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
}

function downloadCsvV18(filename, headers, rows) {
  const clean = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [headers.map(clean).join(',')];
  rows.forEach(r => lines.push(r.map(clean).join(',')));
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function injectV18Styles() {
  if (document.getElementById('wp18Styles')) return;
  const st = document.createElement('style');
  st.id = 'wp18Styles';
  st.textContent = `
    .ps-wrap{display:grid;grid-template-columns:310px 1fr;gap:14px;align-items:start;}
    .ps-left{background:#fff;border:1px solid var(--brd);border-radius:10px;overflow:hidden;box-shadow:var(--shadow-sm);}
    .ps-left-top{padding:9px 10px;border-bottom:1px solid var(--brd);background:#f8fafc;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;}
    .ps-list{max-height:560px;overflow-y:auto;}
    .ps-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;transition:background .12s;}
    .ps-row:hover{background:#f8fafc;}
    .ps-row.active{background:#e8f2fe;border-left:3.5px solid var(--pri);padding-left:9px;}
    .ps-right{background:#fff;border:1px solid var(--brd);border-radius:10px;padding:15px 16px;min-width:0;box-shadow:var(--shadow-sm);}
    .v18-hero{background:linear-gradient(135deg,#f8fbff,#eef5ff);border:1px solid #cfe0f5;border-radius:10px;padding:14px 16px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;}
    .v18-hero-amt{font-size:24px;font-weight:800;color:var(--ink);letter-spacing:-.02em;font-variant-numeric:tabular-nums;}
    .v18-pill-bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:12px;}
    .v18-stmt-foot{margin-top:14px;padding:13px 16px;border-radius:10px;background:#f8fafc;border:1px solid var(--brd);display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;}
    @media(max-width:860px){.ps-wrap{grid-template-columns:1fr;}.ps-list{max-height:240px;}}
  `;
  document.head.appendChild(st);
}

function ensureV18UI() {
  injectV18Styles();
  const rtDue = document.getElementById('rt-due');
  if (rtDue && rtDue.parentElement) {
    const bar = rtDue.parentElement;
    if (!document.getElementById('rt-statement')) {
      const b1 = document.createElement('button');
      b1.id = 'rt-statement';
      b1.className = 'stab';
      b1.textContent = 'Party Statement';
      b1.onclick = () => setRepTab('statement');
      bar.appendChild(b1);
    }
    if (!document.getElementById('rt-daybook')) {
      const b2 = document.createElement('button');
      b2.id = 'rt-daybook';
      b2.className = 'stab';
      b2.textContent = 'Day Book';
      b2.onclick = () => setRepTab('daybook');
      bar.appendChild(b2);
    }
  }
  const lockH2 = document.querySelector('#lockScreen h2');
  if (lockH2) {
    lockH2.innerHTML = 'Workshop Pro <span style="font-size:11px;font-weight:700;color:#64748b;vertical-align:middle;">v18</span>';
  }
}

function buildPartyResolverV18() {
  const byId = {}, byName = {};
  (DB.customers || []).forEach(c => {
    byId[c.id] = c.id;
    const nk = normPartyKey(c.name);
    if (nk && !byName[nk]) byName[nk] = c.id;
  });
  return function(custId, partyName) {
    if (custId && byId[custId]) return custId;
    const nk = normPartyKey(partyName);
    if (nk && byName[nk]) return byName[nk];
    return 'NAME_' + (nk || 'walkin');
  };
}

function getPartyTxV18(led) {
  const resolveKey = buildPartyResolverV18();
  const validJobs = {};
  (DB.jobs || []).forEach(j => { validJobs[j.id] = j; });
  const list = [];

  (DB.jobs || []).forEach(j => {
    if (j.docType === 'EST' || j.status === 'ESTIMATE') return;
    const amt = Number(j.grandTotal) || 0;
    if (amt <= 0) return;
    if (resolveKey(j.customerId, j.customerName) !== led.key) return;
    const bal = Number(j.balance) || 0;
    const paid = Number(j.paidTotal) || 0;
    const st = bal <= 0 ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid');
    list.push({
      date: j.date || '',
      type: j.docType === 'SALE' ? 'Counter Sale' : 'Service Bill',
      badgeCls: 'b-pri',
      ref: j.jobNo || '',
      sub: (j.carNo || '') + (j.model ? ' ' + j.model : ''),
      total: amt,
      bal,
      status: st,
      statusCls: bal <= 0 ? 'b-ok' : (paid > 0 ? 'b-warn' : 'b-err'),
      src: 'JOB',
      id: j.id
    });
  });

  (DB.payments || []).forEach(p => {
    if (p.type !== 'IN') return;
    const amt = Number(p.amount) || 0;
    if (amt <= 0) return;
    const lj = (p.refId && validJobs[p.refId]) ? validJobs[p.refId] : null;
    const key = lj ? resolveKey(lj.customerId, lj.customerName || p.partyName) : resolveKey('', p.partyName);
    if (key !== led.key) return;
    list.push({
      date: p.date || '',
      type: lj ? 'Payment-In' : 'Uchak / Advance',
      badgeCls: 'b-ok',
      ref: p.mode || 'Cash',
      sub: (lj ? ('Against ' + lj.jobNo) : 'On Party Account') + (p.note ? ' • ' + p.note : ''),
      total: amt,
      bal: 0,
      status: lj ? 'Used' : 'Uchak',
      statusCls: lj ? 'b-ok' : 'b-pri',
      src: 'PAY',
      id: p.id
    });
  });

  return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

// ==================== 1. SPLIT-SCREEN PARTIES VIEW ====================
function setSplitFilterV18(f) {
  v18SplitFilter = f;
  renderParties();
}

function selectSplitPartyV18(key) {
  v18SplitKey = key;
  v18SplitTxQ = '';
  document.querySelectorAll('.ps-row').forEach(r => r.classList.toggle('active', r.getAttribute('data-pkey') === key));
  renderSplitDetailV18();
  if (window.innerWidth <= 860) {
    const dp = document.getElementById('psDetailPane');
    if (dp) dp.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function exportSplitPartyCsvV18(key) {
  const led = getPartyLedgers().find(x => x.key === key);
  if (!led) return;
  const txs = getPartyTxV18(led);
  downloadCsvV18(
    'Party_' + (led.name || 'Khata').replace(/[^a-z0-9]/gi, '_') + '_' + todayStr() + '.csv',
    ['Date', 'Type', 'Ref/Mode', 'Details', 'Amount', 'Balance', 'Status'],
    txs.map(x => [x.date, x.type, x.ref, x.sub, x.total, x.bal, x.status])
  );
}

function renderSplitTxOnlyV18() {
  const led = getPartyLedgers().find(x => x.key === v18SplitKey);
  const box = document.getElementById('psTxTblWrap');
  if (!led || !box) return;
  const q = (v18SplitTxQ || '').trim().toLowerCase();
  const list = getPartyTxV18(led).filter(x => !q || (x.type + ' ' + x.ref + ' ' + x.sub + ' ' + x.status + ' ' + x.date).toLowerCase().indexOf(q) >= 0);

  box.innerHTML = list.length ? `<div class="tbl-wrap"><table>
    <tr><th>Date</th><th>Type</th><th>Ref / Mode</th><th>Details</th><th class="txt-r">Amount</th><th class="txt-r">Balance</th><th>Status</th><th>Actions</th></tr>
    ${list.map(x => `<tr>
      <td style="white-space:nowrap;">${esc(fmtDateIN(x.date))}</td>
      <td><span class="badge ${x.badgeCls}">${esc(x.type)}</span></td>
      <td><b>${esc(x.ref)}</b></td>
      <td class="mut">${esc(x.sub || '-')}</td>
      <td class="txt-r"><b>${fmt(x.total)}</b></td>
      <td class="txt-r" style="color:${x.bal > 0 ? 'var(--err)' : 'var(--mut)'};font-weight:700;">${x.src === 'JOB' ? fmt(x.bal) : '-'}</td>
      <td><span class="badge ${x.statusCls}">${esc(x.status)}</span></td>
      <td style="white-space:nowrap;">
        ${x.src === 'JOB' ? `<button class="btn btn-out btn-sm" onclick="openBillModal('${x.id}')">Open</button> <button class="btn btn-out btn-sm" onclick="printCustomerDoc('${x.id}')">Print</button> <button class="btn btn-warn btn-sm" onclick="shareJobBillPdf('${x.id}')">PDF</button> <button class="btn btn-ok btn-sm" onclick="shareJobBillImage('${x.id}')">Img</button>` : ''}
        ${x.src === 'PAY' ? `<button class="btn btn-err btn-sm" onclick="delPay('${x.id}')">Del</button>` : ''}
      </td>
    </tr>`).join('')}
  </table></div>` : '<div class="mut" style="padding:14px 0;">No transactions found for this party.</div>';
}

function renderSplitDetailV18() {
  const pane = document.getElementById('psDetailPane');
  if (!pane) return;
  const led = getPartyLedgers().find(x => x.key === v18SplitKey);
  if (!led) {
    pane.innerHTML = '<div class="mut" style="padding:30px;text-align:center;">Select any party from the left list to view transactions and Khata.</div>';
    return;
  }
  const balBadge = led.netBal > 0
    ? `<span class="badge b-err" style="font-size:12.5px;">Due: ${fmt(led.netBal)}</span>`
    : (led.netBal < 0
      ? `<span class="badge b-ok" style="font-size:12.5px;">Jama: ${fmt(Math.abs(led.netBal))}</span>`
      : `<span class="badge b-ok" style="font-size:12.5px;">Settled (₹0)</span>`);

  pane.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:flex-start;border-bottom:1px solid var(--brd);padding-bottom:11px;margin-bottom:12px;">
      <div>
        <div class="row" style="gap:8px;">
          <h3 style="margin:0;font-size:16px;">${esc(led.name)}</h3>
          ${balBadge}
        </div>
        <div class="mut" style="margin-top:3px;">${esc(led.phone || 'No Phone')}${led.address ? ' • ' + esc(led.address) : ''}</div>
        ${led.cars.length ? `<div style="margin-top:6px;">${led.cars.map(v => `<span class="chip" onclick="openVehModal('${escJs(v.carNo)}')">${esc(v.carNo)} (${esc(v.model)})</span>`).join('')}</div>` : ''}
      </div>
      <div class="row">
        <button class="btn btn-ok btn-sm" onclick="openPayModal('IN','','${escJs(led.name)}')">+ Payment In</button>
        <button class="btn btn-out btn-sm" onclick="openPartyLedger('${escJs(led.key)}')">Ledger / PDF</button>
        <button class="btn btn-out btn-sm" onclick="exportSplitPartyCsvV18('${escJs(led.key)}')">Excel</button>
        ${led.phone ? `<button class="btn btn-out btn-sm" onclick="waPartyBalance('${escJs(led.key)}')">WA</button>` : ''}
        ${led.id ? `<button class="btn btn-pri btn-sm" onclick="openPartyModal('${escJs(led.id)}')">Edit</button>` : ''}
      </div>
    </div>

    <div class="stats" style="margin-bottom:12px;">
      <div class="stat"><div class="stat-l">Total Billed (${led.billCount})</div><div class="stat-v" style="font-size:17px;color:var(--pri)">${fmt(led.billed)}</div></div>
      <div class="stat"><div class="stat-l">Total Paid</div><div class="stat-v" style="font-size:17px;color:var(--ok)">${fmt(led.totalPaid)}</div>${led.uchakPaid > 0 ? `<div class="mut" style="color:var(--pri);font-weight:700;">Uchak: ${fmt(led.uchakPaid)}</div>` : ''}</div>
      <div class="stat"><div class="stat-l">${led.netBal < 0 ? 'Advance / Jama' : 'Net Receivable'}</div><div class="stat-v" style="font-size:17px;color:${led.netBal > 0 ? 'var(--err)' : 'var(--ok)'}">${fmt(Math.abs(led.netBal))}</div></div>
    </div>

    <div class="row" style="justify-content:space-between;margin-bottom:10px;">
      <b style="font-size:13.5px;">Transactions</b>
      <input value="${esc(v18SplitTxQ)}" placeholder="Filter transactions (bill no, car, mode)..." oninput="v18SplitTxQ=this.value;renderSplitTxOnlyV18()" style="max-width:260px;padding:6px 10px;font-size:12.5px;">
    </div>
    <div id="psTxTblWrap"></div>
  `;
  renderSplitTxOnlyV18();
}

renderParties = function() {
  ensureV18UI();
  const q = (document.getElementById('partySearch').value || '').trim().toLowerCase();
  const all = getPartyLedgers().filter(led => led.id || led.billed > 0 || led.totalPaid > 0);
  const dueCnt = all.filter(x => x.netBal > 0).length;
  const jamaCnt = all.filter(x => x.netBal < 0).length;

  let list = all.filter(led => {
    if (v18SplitFilter === 'DUE' && led.netBal <= 0) return false;
    if (v18SplitFilter === 'JAMA' && led.netBal >= 0) return false;
    if (!q) return true;
    const carsTxt = led.cars.map(v => v.carNo + ' ' + v.model).join(' ');
    return (led.name + ' ' + led.phone + ' ' + (led.address || '') + ' ' + carsTxt).toLowerCase().indexOf(q) >= 0;
  }).sort((a, b) => Math.abs(b.netBal) - Math.abs(a.netBal) || b.billed - a.billed);

  const box = document.getElementById('partiesTbl');
  if (!all.length) { box.innerHTML = '<div class="mut">No customers found.</div>'; return; }

  if (!list.some(x => x.key === v18SplitKey)) v18SplitKey = list.length ? list[0].key : '';

  box.innerHTML = `<div class="ps-wrap">
    <div class="ps-left">
      <div class="ps-left-top">
        <div class="row" style="gap:4px;">
          <button class="stab ${v18SplitFilter === 'ALL' ? 'active' : ''}" style="padding:3px 9px;font-size:11px;" onclick="setSplitFilterV18('ALL')">All (${all.length})</button>
          <button class="stab ${v18SplitFilter === 'DUE' ? 'active' : ''}" style="padding:3px 9px;font-size:11px;" onclick="setSplitFilterV18('DUE')">Due (${dueCnt})</button>
          <button class="stab ${v18SplitFilter === 'JAMA' ? 'active' : ''}" style="padding:3px 9px;font-size:11px;" onclick="setSplitFilterV18('JAMA')">Jama (${jamaCnt})</button>
        </div>
      </div>
      <div class="ps-list">
        ${list.length ? list.map(x => {
          const amtCol = x.netBal > 0 ? 'var(--err)' : (x.netBal < 0 ? 'var(--ok)' : 'var(--mut)');
          const amtTxt = x.netBal > 0 ? fmt(x.netBal) : (x.netBal < 0 ? ('+' + fmt(Math.abs(x.netBal))) : '₹0');
          return `<div class="ps-row ${x.key === v18SplitKey ? 'active' : ''}" data-pkey="${esc(x.key)}" onclick="selectSplitPartyV18('${escJs(x.key)}')">
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(x.name)}</div>
              <div class="mut" style="font-size:11px;">${esc(x.phone || '-')}${x.cars.length ? ' • ' + esc(x.cars[0].carNo) : ''}</div>
            </div>
            <div style="text-align:right;white-space:nowrap;font-weight:800;font-size:13px;color:${amtCol};">${amtTxt}</div>
          </div>`;
        }).join('') : '<div class="mut" style="padding:14px;">No matching party.</div>'}
      </div>
    </div>
    <div id="psDetailPane" class="ps-right"></div>
  </div>`;

  renderSplitDetailV18();
};

// ==================== 2. ENHANCED SALE INVOICES (SUMMARY + FILTER + EXCEL) ====================
function getV18FilteredSalesList() {
  let list = getFilteredSales();
  if (v18SaleStatus === 'PAID') list = list.filter(j => (Number(j.balance) || 0) <= 0);
  else if (v18SaleStatus === 'DUE') list = list.filter(j => (Number(j.balance) || 0) > 0);
  else if (v18SaleStatus === 'JOB') list = list.filter(j => j.docType !== 'SALE');
  else if (v18SaleStatus === 'SALE') list = list.filter(j => j.docType === 'SALE');
  const q = (v18SaleQ || '').trim().toLowerCase();
  if (q) list = list.filter(j => (j.jobNo + ' ' + j.customerName + ' ' + j.customerPhone + ' ' + j.carNo + ' ' + j.model + ' ' + (j.mechanics || '')).toLowerCase().indexOf(q) >= 0);
  return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function exportFilteredSalesCsvV18() {
  const list = getV18FilteredSalesList();
  downloadCsvV18(
    'Sale_Invoices_' + todayStr() + '.csv',
    ['Date', 'Bill No', 'Type', 'Party Name', 'Phone', 'Vehicle', 'Model', 'Mechanic', 'Parts', 'Labour', 'Discount', 'Grand Total', 'Received', 'Balance', 'Status'],
    list.map(j => [j.date, j.jobNo, j.docType, j.customerName, j.customerPhone, j.carNo, j.model, j.mechanics || '', j.partsSub, j.labourSub, j.commonDiscAmt, j.grandTotal, j.paidTotal, j.balance, (Number(j.balance) || 0) <= 0 ? 'Paid' : 'Unpaid'])
  );
}

function renderAllSalesTableOnlyV18() {
  const list = getV18FilteredSalesList();
  const totAmt = list.reduce((s, j) => s + (Number(j.grandTotal) || 0), 0);
  const totRec = list.reduce((s, j) => s + (Number(j.paidTotal) || 0), 0);
  const totBal = list.reduce((s, j) => s + (Number(j.balance) || 0), 0);

  const hero = document.getElementById('v18SaleHero');
  if (hero) {
    hero.innerHTML = `
      <div>
        <div class="stat-l">Total Sales Amount (${list.length} Invoices)</div>
        <div class="v18-hero-amt">${fmt(totAmt)}</div>
        <div style="margin-top:4px;font-size:12.5px;font-weight:600;">
          Received: <span style="color:var(--ok);font-weight:800;">${fmt(totRec)}</span>
          <span style="margin:0 8px;color:#cbd5e1;">|</span>
          Balance: <span style="color:var(--err);font-weight:800;">${fmt(totBal)}</span>
        </div>
      </div>
      <div class="row">
        <button class="btn btn-ok btn-sm" onclick="exportFilteredSalesCsvV18()">Export Excel (.csv)</button>
        <button class="btn btn-pri btn-sm" onclick="openBillModal(null,'SALE')">+ Counter Sale</button>
      </div>
    `;
  }

  const wrap = document.getElementById('v18SaleTblWrap');
  if (!wrap) return;
  wrap.innerHTML = list.length ? `<div class="tbl-wrap"><table>
    <tr><th>Date</th><th>Bill No</th><th>Party Name</th><th>Vehicle</th><th>Type</th><th class="txt-r">Amount</th><th class="txt-r">Received</th><th class="txt-r">Balance</th><th>Status</th><th>Actions</th></tr>
    ${list.map(j => {
      const bal = Number(j.balance) || 0;
      const paid = Number(j.paidTotal) || 0;
      const stTxt = bal <= 0 ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid');
      const stCls = bal <= 0 ? 'b-ok' : (paid > 0 ? 'b-warn' : 'b-err');
      return `<tr>
        <td style="white-space:nowrap;">${esc(fmtDateIN(j.date))}</td>
        <td><b>${esc(j.jobNo)}</b></td>
        <td><b>${esc(j.customerName)}</b>${j.mechanics ? `<br><span class="mut">Mech: ${esc(j.mechanics)}</span>` : ''}</td>
        <td>${esc(j.carNo || '-')}${j.model ? `<br><span class="mut">${esc(j.model)}</span>` : ''}</td>
        <td><span class="badge">${j.docType === 'SALE' ? 'Sale' : 'Service'}</span></td>
        <td class="txt-r"><b>${fmt(j.grandTotal)}</b></td>
        <td class="txt-r" style="color:var(--ok);font-weight:700;">${fmt(paid)}</td>
        <td class="txt-r" style="color:${bal > 0 ? 'var(--err)' : 'var(--mut)'};font-weight:700;">${fmt(bal)}</td>
        <td><span class="badge ${stCls}">${stTxt}</span></td>
        <td style="white-space:nowrap;">
          <button class="btn btn-out btn-sm" onclick="openBillModal('${j.id}')">Open</button>
          <button class="btn btn-out btn-sm" onclick="printCustomerDoc('${j.id}')">Print</button>
          <button class="btn btn-warn btn-sm" onclick="shareJobBillPdf('${j.id}')">PDF</button>
          <button class="btn btn-ok btn-sm" onclick="shareJobBillImage('${j.id}')">Img</button>
        </td>
      </tr>`;
    }).join('')}
  </table></div>` : '<div class="mut" style="padding:14px 0;">No sale invoices match this filter.</div>';
}

function renderAllSalesV18(box) {
  box.innerHTML = `<div class="card">
    <div id="v18SaleHero" class="v18-hero"></div>
    <div class="v18-pill-bar" style="justify-content:space-between;">
      <div class="row" style="gap:6px;">
        ${[['ALL','All Invoices'],['PAID','Paid'],['DUE','Unpaid / Due'],['JOB','Service Bills'],['SALE','Counter Sales']].map(([k, lbl]) =>
          `<button class="stab ${v18SaleStatus === k ? 'active' : ''}" onclick="v18SaleStatus='${k}';renderReports()">${lbl}</button>`
        ).join('')}
      </div>
      <input value="${esc(v18SaleQ)}" placeholder="Search party, bill no, car..." oninput="v18SaleQ=this.value;renderAllSalesTableOnlyV18()" style="max-width:250px;padding:6px 10px;font-size:12.5px;">
    </div>
    <div id="v18SaleTblWrap"></div>
  </div>`;
  renderAllSalesTableOnlyV18();
}

// ==================== 3A. DATE-RANGE PARTY STATEMENT ====================
function getPartyStmtDataV18(key, f, t) {
  const led = getPartyLedgers().find(x => x.key === key);
  if (!led) return null;
  let opening = 0, periodSale = 0, periodIn = 0;
  const rows = [];
  (led.entries || []).forEach(e => {
    const dt = e.date || '';
    if (dt < f) {
      opening = Math.round((opening + (e.debit || 0) - (e.credit || 0)) * 100) / 100;
    } else if (dt <= t) {
      periodSale += e.debit || 0;
      periodIn += e.credit || 0;
      rows.push(e);
    }
  });
  let running = opening;
  const finalRows = rows.map(e => {
    running = Math.round((running + (e.debit || 0) - (e.credit || 0)) * 100) / 100;
    return { ...e, running };
  });
  return { led, f, t, opening, periodSale, periodIn, closing: running, rows: finalRows };
}

function exportStmtCsvV18() {
  const f = document.getElementById('repFrom').value || '2020-01-01';
  const t = document.getElementById('repTo').value || '2035-12-31';
  const data = getPartyStmtDataV18(v18StmtKey, f, t);
  if (!data) return toast('Please select a party first.');
  const rows = [['', 'Opening Balance', '', 'Balance before ' + f, '', '', data.opening]];
  data.rows.forEach(r => rows.push([r.date, r.type === 'BILL' ? 'Sale' : 'Payment-In', r.ref, r.detail, r.debit || 0, r.credit || 0, r.running]));
  rows.push(['', 'Closing Balance', '', f + ' to ' + t, data.periodSale, data.periodIn, data.closing]);
  downloadCsvV18('Statement_' + data.led.name.replace(/[^a-z0-9]/gi, '_') + '_' + f + '_to_' + t + '.csv',
    ['Date', 'Txn Type', 'Ref/Mode', 'Particulars', 'Sale (Dr)', 'Received (Cr)', 'Running Balance'], rows);
}

function printStmtV18() {
  const f = document.getElementById('repFrom').value || '2020-01-01';
  const t = document.getElementById('repTo').value || '2035-12-31';
  const d = getPartyStmtDataV18(v18StmtKey, f, t);
  if (!d) return toast('Please select a party first.');
  const s = DB.settings || {};
  const col = s.accentColor || '#1e40af';
  const thS = `background:${col};color:#fff;padding:6.5px 7px;text-align:left;font-weight:700;`;
  const thR = `background:${col};color:#fff;padding:6.5px 7px;text-align:right;font-weight:700;white-space:nowrap;`;
  const fmtBal = v => v > 0 ? (fmt(v) + ' Due') : (v < 0 ? (fmt(Math.abs(v)) + ' Jama') : '₹0');

  const bodyRows = (d.opening !== 0 ? `<tr style="background:#f8fafc;">
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">-</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;font-weight:700;">Opening</td>
      <td colspan="4" style="padding:6px 7px;border-bottom:1px solid #e5e7eb;color:#475569;">Opening Balance prior to ${esc(fmtDateIN(f))}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:700;color:${d.opening > 0 ? '#b91c1c' : '#15803d'};">${fmtBal(d.opening)}</td>
    </tr>` : '') +
    (d.rows.length ? d.rows.map((r, i) => `<tr>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${i + 1}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;white-space:nowrap;">${esc(fmtDateIN(r.date))}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;"><b>${esc(r.ref)}</b></td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${esc(r.detail)}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;">${r.debit ? fmt(r.debit) : '-'}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;color:#15803d;font-weight:700;">${r.credit ? fmt(r.credit) : '-'}</td>
      <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:700;color:${r.running > 0 ? '#b91c1c' : '#15803d'};white-space:nowrap;">${fmtBal(r.running)}</td>
    </tr>`).join('') : '<tr><td colspan="7" style="padding:14px;text-align:center;color:#64748b;">No transactions in this date range.</td></tr>');

  const stBg = d.closing > 0 ? '#fee2e2' : '#dcfce7';
  const stCol = d.closing > 0 ? '#991b1b' : '#166534';
  const html = `<div class="inv-root" style="font-size:12.5px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1.5px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px;">
      <div>
        <div style="font-size:19px;font-weight:800;color:#000;">${esc(s.companyName || 'Auto Workshop')}</div>
        <div style="font-size:11px;color:#475569;">${esc(s.address || '')}${s.phone ? ' | Phone: ' + esc(s.phone) : ''}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:15px;font-weight:800;color:${col};">PARTY STATEMENT</div>
        <div style="font-size:11px;color:#475569;">Period: ${esc(fmtDateIN(f))} to ${esc(fmtDateIN(t))}</div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;">
      <div>
        <div style="font-size:14.5px;font-weight:800;">${esc(d.led.name)}</div>
        <div style="font-size:11.5px;color:#475569;">${d.led.phone ? 'Phone: ' + esc(d.led.phone) : ''}${d.led.cars.length ? ' | Vehicles: ' + d.led.cars.map(v => esc(v.carNo)).join(', ') : ''}</div>
      </div>
      <div style="background:${stBg};color:${stCol};padding:6px 12px;border-radius:8px;font-weight:800;font-size:13px;">Closing: ${fmtBal(d.closing)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
      <thead><tr>
        <th style="${thS}width:28px;">#</th>
        <th style="${thS}width:84px;">Date</th>
        <th style="${thS}width:76px;">Ref/Mode</th>
        <th style="${thS}">Particulars</th>
        <th style="${thR}width:86px;">Sale</th>
        <th style="${thR}width:86px;">Money-In</th>
        <th style="${thR}width:104px;">Balance</th>
      </tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="inv-keep-together" style="display:flex;justify-content:flex-end;">
      <table style="width:280px;border-collapse:collapse;font-size:12.5px;">
        <tr><td style="padding:5px 8px;">Opening Balance</td><td style="padding:5px 8px;text-align:right;font-weight:700;">${fmtBal(d.opening)}</td></tr>
        <tr><td style="padding:5px 8px;">Total Sale (Period)</td><td style="padding:5px 8px;text-align:right;font-weight:700;">${fmt(d.periodSale)}</td></tr>
        <tr><td style="padding:5px 8px;">Total Money-In (Period)</td><td style="padding:5px 8px;text-align:right;color:#15803d;font-weight:700;">${fmt(d.periodIn)}</td></tr>
        <tr><td style="padding:6px 8px;background:${stBg};color:${stCol};font-weight:800;">${d.closing < 0 ? 'Closing Jama' : 'Total Receivable'}</td><td style="padding:6px 8px;background:${stBg};color:${stCol};font-weight:800;text-align:right;">${fmt(Math.abs(d.closing))}</td></tr>
      </table>
    </div>
  </div>`;
  openPreviewModal(html, 'Statement: ' + d.led.name, { jobNo: 'Stmt_' + d.led.name, carNo: '', custPhone: d.led.phone, custName: d.led.name });
}

function renderPartyStatementV18(box) {
  const f = document.getElementById('repFrom').value || '2020-01-01';
  const t = document.getElementById('repTo').value || '2035-12-31';
  const ledgers = getPartyLedgers().filter(x => x.id || x.billed > 0 || x.totalPaid > 0).sort((a, b) => a.name.localeCompare(b.name));
  if (v18StmtKey && !ledgers.some(x => x.key === v18StmtKey)) v18StmtKey = '';
  const data = v18StmtKey ? getPartyStmtDataV18(v18StmtKey, f, t) : null;
  const fmtBal = v => v > 0 ? `<b style="color:var(--err)">${fmt(v)} Due</b>` : (v < 0 ? `<b style="color:var(--ok)">${fmt(Math.abs(v))} Jama</b>` : '<b style="color:var(--ok)">₹0</b>');

  box.innerHTML = `<div class="card">
    <div class="card-hdr">
      <h3>Party Statement <span class="mut">(${esc(fmtDateIN(f))} to ${esc(fmtDateIN(t))})</span></h3>
      <div class="row">
        <select onchange="v18StmtKey=this.value;renderReports()" style="width:auto;min-width:230px;padding:7px 10px;">
          <option value="">-- Select Party --</option>
          ${ledgers.map(x => `<option value="${esc(x.key)}" ${x.key === v18StmtKey ? 'selected' : ''}>${esc(x.name)}${x.netBal > 0 ? ' (Due: ' + fmt(x.netBal) + ')' : (x.netBal < 0 ? ' (Jama: ' + fmt(Math.abs(x.netBal)) + ')' : '')}</option>`).join('')}
        </select>
        ${data ? `<button class="btn btn-pri btn-sm" onclick="printStmtV18()">Print / Share PDF</button>
          <button class="btn btn-ok btn-sm" onclick="exportStmtCsvV18()">Excel (.csv)</button>
          ${data.led.phone ? `<button class="btn btn-out btn-sm" onclick="waPartyBalance('${escJs(data.led.key)}')">WA</button>` : ''}` : ''}
      </div>
    </div>
    ${data ? `
      <div class="tbl-wrap"><table>
        <tr><th>Date</th><th>Txn Type</th><th>Ref / Mode</th><th>Particulars</th><th class="txt-r">Sale (Dr)</th><th class="txt-r">Money-In (Cr)</th><th class="txt-r">Balance</th></tr>
        ${data.opening !== 0 ? `<tr style="background:#f8fafc;"><td>-</td><td><span class="badge">Opening</span></td><td>-</td><td class="mut">Opening balance prior to ${esc(fmtDateIN(f))}</td><td class="txt-r">-</td><td class="txt-r">-</td><td class="txt-r">${fmtBal(data.opening)}</td></tr>` : ''}
        ${data.rows.length ? data.rows.map(r => `<tr>
          <td style="white-space:nowrap;">${esc(fmtDateIN(r.date))}</td>
          <td><span class="badge ${r.type === 'BILL' ? 'b-pri' : 'b-ok'}">${r.type === 'BILL' ? 'Sale' : (r.type === 'PAY_UCHAK' ? 'Uchak' : 'Payment-In')}</span></td>
          <td><b>${esc(r.ref)}</b></td>
          <td class="mut">${esc(r.detail)}</td>
          <td class="txt-r"><b>${r.debit ? fmt(r.debit) : '-'}</b></td>
          <td class="txt-r" style="color:var(--ok);font-weight:700;">${r.credit ? fmt(r.credit) : '-'}</td>
          <td class="txt-r" style="white-space:nowrap;">${fmtBal(r.running)}</td>
        </tr>`).join('') : '<tr><td colspan="7" class="mut" style="text-align:center;padding:18px;">No transactions in this date range.</td></tr>'}
      </table></div>
      <div class="v18-stmt-foot">
        <div><div class="stat-l">Opening Balance</div><div style="font-size:16px;font-weight:800;margin-top:3px;">${fmtBal(data.opening)}</div></div>
        <div><div class="stat-l">Total Sale (Period)</div><div style="font-size:16px;font-weight:800;color:var(--pri);margin-top:3px;">${fmt(data.periodSale)}</div></div>
        <div><div class="stat-l">Total Money-In (Period)</div><div style="font-size:16px;font-weight:800;color:var(--ok);margin-top:3px;">${fmt(data.periodIn)}</div></div>
        <div><div class="stat-l">${data.closing < 0 ? 'Closing Advance / Jama' : 'Total Receivable'}</div><div style="font-size:18px;font-weight:800;margin-top:3px;">${fmtBal(data.closing)}</div></div>
      </div>
    ` : '<div class="mut" style="padding:26px;text-align:center;">Select a party above to generate Date-Range Party Statement.</div>'}
  </div>`;
}

// ==================== 3B. DAY BOOK ====================
function getDayBookDataV18(dt) {
  const rows = [];
  let saleTot = 0, cashIn = 0, upiIn = 0, cashOut = 0, upiOut = 0, supTot = 0;

  (DB.jobs || []).forEach(j => {
    if (j.date !== dt || j.docType === 'EST' || j.status === 'ESTIMATE' || !(Number(j.grandTotal) > 0)) return;
    const amt = Number(j.grandTotal) || 0;
    saleTot += amt;
    rows.push({ kind: j.docType === 'SALE' ? 'Counter Sale' : 'Service Bill', badgeCls: 'b-pri', ref: j.jobNo, party: j.customerName, sub: (j.carNo || '') + (j.model ? ' ' + j.model : ''), inAmt: 0, outAmt: 0, billAmt: amt, src: 'JOB', id: j.id });
  });

  (DB.payments || []).forEach(p => {
    if (p.date !== dt) return;
    const amt = Number(p.amount) || 0;
    if (p.type === 'IN') {
      if (p.mode === 'Cash') cashIn += amt; else upiIn += amt;
      rows.push({ kind: 'Payment In', badgeCls: 'b-ok', ref: p.mode, party: p.partyName, sub: p.note || '', inAmt: amt, outAmt: 0, billAmt: 0, src: 'PAY', id: p.id });
    } else {
      if (p.mode === 'Cash') cashOut += amt; else upiOut += amt;
      rows.push({ kind: 'Out (' + (p.refType || 'Exp') + ')', badgeCls: 'b-err', ref: p.mode, party: p.partyName, sub: p.note || '', inAmt: 0, outAmt: amt, billAmt: 0, src: 'PAY', id: p.id });
    }
  });

  (DB.supplierTx || []).forEach(s => {
    if (s.date !== dt || s.txType !== 'BILL') return;
    const amt = Number(s.amount) || 0;
    supTot += amt;
    rows.push({ kind: 'Supplier Bill', badgeCls: 'b-warn', ref: 'Credit', party: s.supplierName, sub: s.note || '', inAmt: 0, outAmt: 0, billAmt: amt, src: 'SUP', id: s.id });
  });

  return { dt, rows, saleTot, cashIn, upiIn, totIn: cashIn + upiIn, cashOut, upiOut, totOut: cashOut + upiOut, netCash: cashIn - cashOut, supTot };
}

function shiftDayBookV18(days) {
  const cur = v18DayBookDate || todayStr();
  const [y, m, d] = cur.split('-').map(Number);
  const nd = new Date(y, m - 1, d + days);
  v18DayBookDate = nd.getFullYear() + '-' + String(nd.getMonth() + 1).padStart(2, '0') + '-' + String(nd.getDate()).padStart(2, '0');
  renderReports();
}

function exportDayBookCsvV18() {
  const d = getDayBookDataV18(v18DayBookDate || todayStr());
  downloadCsvV18('DayBook_' + d.dt + '.csv',
    ['Date', 'Type', 'Ref/Mode', 'Party', 'Details', 'Billed', 'Money In', 'Money Out'],
    d.rows.map(r => [d.dt, r.kind, r.ref, r.party, r.sub, r.billAmt || '', r.inAmt || '', r.outAmt || ''])
  );
}

function printDayBookV18() {
  const d = getDayBookDataV18(v18DayBookDate || todayStr());
  const s = DB.settings || {};
  const col = s.accentColor || '#1e40af';
  const thS = `background:${col};color:#fff;padding:6.5px 7px;text-align:left;font-weight:700;`;
  const thR = `background:${col};color:#fff;padding:6.5px 7px;text-align:right;font-weight:700;`;
  const html = `<div class="inv-root" style="font-size:12.5px;">
    <div style="display:flex;justify-content:space-between;border-bottom:1.5px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px;">
      <div><div style="font-size:19px;font-weight:800;">${esc(s.companyName || 'Auto Workshop')}</div><div style="font-size:11px;color:#475569;">${esc(s.address || '')}</div></div>
      <div style="text-align:right;"><div style="font-size:15px;font-weight:800;color:${col};">DAY BOOK</div><div style="font-size:12px;font-weight:700;">Date: ${esc(fmtDateIN(d.dt))}</div></div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
      <thead><tr><th style="${thS}">Type</th><th style="${thS}">Ref/Mode</th><th style="${thS}">Party</th><th style="${thS}">Details</th><th style="${thR}">Billed</th><th style="${thR}">In</th><th style="${thR}">Out</th></tr></thead>
      <tbody>${d.rows.length ? d.rows.map(r => `<tr>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;"><b>${esc(r.kind)}</b></td>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${esc(r.ref)}</td>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;">${esc(r.party)}</td>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;color:#475569;">${esc(r.sub || '-')}</td>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;">${r.billAmt ? fmt(r.billAmt) : '-'}</td>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;color:#15803d;font-weight:700;">${r.inAmt ? fmt(r.inAmt) : '-'}</td>
        <td style="padding:6px 7px;border-bottom:1px solid #e5e7eb;text-align:right;color:#b91c1c;font-weight:700;">${r.outAmt ? fmt(r.outAmt) : '-'}</td>
      </tr>`).join('') : '<tr><td colspan="7" style="padding:14px;text-align:center;color:#64748b;">No entries on this date.</td></tr>'}</tbody>
    </table>
    <div class="inv-keep-together" style="display:flex;justify-content:flex-end;">
      <table style="width:280px;border-collapse:collapse;">
        <tr><td style="padding:5px 8px;">Total Sales</td><td style="padding:5px 8px;text-align:right;font-weight:700;">${fmt(d.saleTot)}</td></tr>
        <tr><td style="padding:5px 8px;">Money In (Cash ${fmt(d.cashIn)} / UPI ${fmt(d.upiIn)})</td><td style="padding:5px 8px;text-align:right;color:#15803d;font-weight:700;">${fmt(d.totIn)}</td></tr>
        <tr><td style="padding:5px 8px;">Money Out</td><td style="padding:5px 8px;text-align:right;color:#b91c1c;font-weight:700;">${fmt(d.totOut)}</td></tr>
        <tr style="background:#f1f5f9;"><td style="padding:6px 8px;font-weight:800;">Day Net Cash</td><td style="padding:6px 8px;text-align:right;font-weight:800;">${fmt(d.netCash)}</td></tr>
      </table>
    </div>
  </div>`;
  openPreviewModal(html, 'Day Book: ' + fmtDateIN(d.dt), { jobNo: 'DayBook_' + d.dt, carNo: '', custPhone: '', custName: '' });
}

function renderDayBookV18(box) {
  if (!v18DayBookDate) v18DayBookDate = todayStr();
  const d = getDayBookDataV18(v18DayBookDate);
  box.innerHTML = `<div class="card">
    <div class="card-hdr">
      <h3>Day Book <span class="mut">(${esc(fmtDateIN(d.dt))})</span></h3>
      <div class="row">
        <button class="btn btn-out btn-sm" onclick="shiftDayBookV18(-1)">◀ Prev</button>
        <input type="date" value="${esc(d.dt)}" onchange="v18DayBookDate=this.value;renderReports()" style="width:auto;padding:6px 9px;">
        <button class="btn btn-out btn-sm" onclick="shiftDayBookV18(1)">Next ▶</button>
        <button class="btn btn-out btn-sm" onclick="v18DayBookDate=todayStr();renderReports()">Today</button>
        <button class="btn btn-pri btn-sm" onclick="printDayBookV18()">Print / PDF</button>
        <button class="btn btn-ok btn-sm" onclick="exportDayBookCsvV18()">Excel (.csv)</button>
      </div>
    </div>
    <div class="stats" style="margin-bottom:12px;">
      <div class="stat"><div class="stat-l">Day Sales</div><div class="stat-v" style="font-size:17px;color:var(--pri)">${fmt(d.saleTot)}</div></div>
      <div class="stat"><div class="stat-l">Money In</div><div class="stat-v" style="font-size:17px;color:var(--ok)">${fmt(d.totIn)}</div><div class="mut">Cash ${fmt(d.cashIn)} • UPI ${fmt(d.upiIn)}</div></div>
      <div class="stat"><div class="stat-l">Money Out</div><div class="stat-v" style="font-size:17px;color:var(--err)">${fmt(d.totOut)}</div><div class="mut">Cash ${fmt(d.cashOut)} • UPI ${fmt(d.upiOut)}</div></div>
      <div class="stat"><div class="stat-l">Net Cash (Day)</div><div class="stat-v" style="font-size:17px;color:${d.netCash >= 0 ? 'var(--ok)' : 'var(--err)'}">${fmt(d.netCash)}</div></div>
      <div class="stat"><div class="stat-l">Supplier Credit</div><div class="stat-v" style="font-size:17px;color:var(--warn)">${fmt(d.supTot)}</div></div>
    </div>
    ${d.rows.length ? `<div class="tbl-wrap"><table>
      <tr><th>Type</th><th>Ref / Mode</th><th>Party</th><th>Details</th><th class="txt-r">Billed</th><th class="txt-r">Money In</th><th class="txt-r">Money Out</th><th>Actions</th></tr>
      ${d.rows.map(r => `<tr>
        <td><span class="badge ${r.badgeCls}">${esc(r.kind)}</span></td>
        <td><b>${esc(r.ref)}</b></td>
        <td><b>${esc(r.party)}</b></td>
        <td class="mut">${esc(r.sub || '-')}</td>
        <td class="txt-r"><b>${r.billAmt ? fmt(r.billAmt) : '-'}</b></td>
        <td class="txt-r" style="color:var(--ok);font-weight:700;">${r.inAmt ? fmt(r.inAmt) : '-'}</td>
        <td class="txt-r" style="color:var(--err);font-weight:700;">${r.outAmt ? fmt(r.outAmt) : '-'}</td>
        <td style="white-space:nowrap;">
          ${r.src === 'JOB' ? `<button class="btn btn-out btn-sm" onclick="openBillModal('${r.id}')">Open</button> <button class="btn btn-out btn-sm" onclick="printCustomerDoc('${r.id}')">Print</button> <button class="btn btn-warn btn-sm" onclick="shareJobBillPdf('${r.id}')">PDF</button>` : ''}
          ${r.src === 'PAY' ? `<button class="btn btn-err btn-sm" onclick="delPay('${r.id}')">Del</button>` : ''}
          ${r.src === 'SUP' ? `<button class="btn btn-err btn-sm" onclick="delSupTx('${r.id}')">Del</button>` : ''}
        </td>
      </tr>`).join('')}
    </table></div>` : '<div class="mut" style="padding:18px;text-align:center;">No transactions recorded on ' + esc(fmtDateIN(d.dt)) + '.</div>'}
  </div>`;
}

// ==================== HOOK REPORTS & BOOT ====================
const _v18OrigRenderReports = renderReports;

setRepTab = function(t) {
  ensureV18UI();
  repTab = t;
  ['analysis', 'allsales', 'statement', 'daybook', 'party', 'mech', 'due'].forEach(x => {
    const el = document.getElementById('rt-' + x);
    if (el) el.classList.toggle('active', x === t);
  });
  renderReports();
};

renderReports = function() {
  ensureV18UI();
  if (repTab === 'allsales' || repTab === 'statement' || repTab === 'daybook') {
    const f = document.getElementById('repFrom').value || '2020-01-01';
    const t = document.getElementById('repTo').value || '2035-12-31';
    const sales = getFilteredSales();
    const pays = DB.payments.filter(p => p.date >= f && p.date <= t);
    const totSales = sales.reduce((s, j) => s + (Number(j.grandTotal) || 0), 0);
    const totParts = sales.reduce((s, j) => s + (Number(j.partsSub) || 0), 0);
    const totLab = sales.reduce((s, j) => s + (Number(j.labourSub) || 0), 0);
    const totIn = pays.filter(p => p.type === 'IN').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const totOut = pays.filter(p => p.type === 'OUT').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    document.getElementById('repKpis').innerHTML = `
      <div class="stat"><div class="stat-l">Total Billed (${sales.length})</div><div class="stat-v" style="color:var(--pri)">${fmt(totSales)}</div></div>
      <div class="stat"><div class="stat-l">Parts Revenue</div><div class="stat-v">${fmt(totParts)}</div></div>
      <div class="stat"><div class="stat-l">Labour Revenue</div><div class="stat-v" style="color:#6d28d9">${fmt(totLab)}</div></div>
      <div class="stat"><div class="stat-l">Total Inflow</div><div class="stat-v" style="color:var(--ok)">${fmt(totIn)}</div></div>
      <div class="stat"><div class="stat-l">Total Outflow</div><div class="stat-v" style="color:var(--err)">${fmt(totOut)}</div></div>
      <div class="stat"><div class="stat-l">Net Cashflow</div><div class="stat-v" style="color:${totIn - totOut >= 0 ? 'var(--ok)' : 'var(--err)'}">${fmt(totIn - totOut)}</div></div>
    `;
    const box = document.getElementById('repContent');
    if (repTab === 'allsales') renderAllSalesV18(box);
    else if (repTab === 'statement') renderPartyStatementV18(box);
    else renderDayBookV18(box);
  } else {
    _v18OrigRenderReports();
  }
};

// =========================================================================
// WORKSHOP PRO v21 — DESKTOP SPREADSHEET + MOBILE 2-ROW CARD WORKSPACE
// =========================================================================
let _v19Built = false;
let _v20AcState = { kind: '', idx: -1, items: [], hi: -1, anchor: null };

function injectV19Styles() {
  const oldSt = document.getElementById('wp19Styles');
  if (oldSt) oldSt.remove();
  const st = document.createElement('style');
  st.id = 'wp19Styles';
  st.textContent = `
    /* FULL-SCREEN CLEAN DESKTOP CANVAS FOR BILLING & JOB CARD */
    #billModal.modal-bg, #jobModal.modal-bg {
      padding: 0 !important;
      background: #f3f5f8 !important;
      backdrop-filter: none !important;
      align-items: stretch !important;
    }
    #billModal .modal, #jobModal .modal {
      max-width: 100% !important;
      width: 100% !important;
      min-height: 100vh !important;
      margin: 0 !important;
      padding: 0 !important;
      border-radius: 0 !important;
      border: none !important;
      box-shadow: none !important;
      background: #f3f5f8 !important;
      display: flex;
      flex-direction: column;
    }

    /* JOB CARD FULL-SCREEN CLEAN LAYOUT */
    #jobModal .modal-hdr {
      background: #ffffff !important;
      border-bottom: 1px solid #dde3ec !important;
      padding: 12px 24px !important;
      margin: 0 !important;
      position: sticky;
      top: 0;
      z-index: 25;
      box-shadow: 0 1px 3px rgba(15, 23, 42, .04);
    }
    #jobModal .modal > *:not(.modal-hdr) {
      width: 100%;
      max-width: 1220px;
      margin-left: auto !important;
      margin-right: auto !important;
    }
    #jobModal .modal > div:not(.modal-hdr), #jobModal .modal > .sec-box, #jobModal .modal > .row {
      padding-left: 16px;
      padding-right: 16px;
    }
    #jobModal .sec-box {
      background: #ffffff !important;
      border: 1px solid #e2e8f0 !important;
      border-radius: 10px !important;
      padding: 16px 18px !important;
      margin-top: 14px !important;
      margin-bottom: 0 !important;
      box-shadow: 0 1px 2px rgba(15, 23, 42, .04);
    }
    #jobModal .modal > .row:last-child {
      background: #ffffff;
      border-top: 1px solid #dde3ec;
      padding: 12px 24px !important;
      margin-top: 18px !important;
      max-width: 100% !important;
      position: sticky;
      bottom: 0;
      z-index: 20;
      justify-content: flex-end;
      box-shadow: 0 -2px 8px rgba(15, 23, 42, .04);
    }

    /* V21 BILL / SALE / ESTIMATE WORKSPACE */
    .v19-topbar {
      background: #ffffff;
      border-bottom: 1px solid #dde3ec;
      padding: 10px 22px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      position: sticky;
      top: 0;
      z-index: 30;
      box-shadow: 0 1px 3px rgba(15, 23, 42, .04);
    }
    .v19-title { font-size: 16.5px; font-weight: 800; color: #111827; margin: 0; letter-spacing: -.01em; }
    .v19-payseg {
      display: inline-flex;
      align-items: center;
      background: #eef2f7;
      border-radius: 999px;
      padding: 3px;
      gap: 2px;
      border: 1px solid #dce3ee;
    }
    .v19-payseg button {
      border: none;
      background: transparent;
      color: #475569;
      font-size: 12px;
      font-weight: 700;
      padding: 4px 12px;
      border-radius: 999px;
      cursor: pointer;
      transition: all .14s;
    }
    .v19-payseg button.active {
      background: #0074e4;
      color: #ffffff;
      box-shadow: 0 1px 3px rgba(0, 116, 228, .28);
    }
    .v19-payseg button.active.is-credit { background: #475569; }
    .v19-payseg button.active.is-cash { background: #16a34a; }

    .v19-body {
      flex: 1;
      width: 100%;
      max-width: 1320px;
      margin: 0 auto;
      padding: 16px 22px 24px;
    }

    /* 3-COLUMN TOP HEADER FORM */
    .v19-head-grid {
      display: grid;
      grid-template-columns: 1.2fr 1.2fr 0.95fr;
      gap: 18px;
      margin-bottom: 14px;
      align-items: start;
    }
    .v19-hcol {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 13px 15px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
    }
    .v19-meta-row {
      display: grid;
      grid-template-columns: 105px 1fr;
      align-items: center;
      gap: 8px;
      margin-bottom: 7px;
    }
    .v19-meta-row:last-child { margin-bottom: 0; }
    .v19-meta-lbl { font-size: 12px; font-weight: 600; color: #64748b; text-align: right; }
    .v19-meta-in {
      border: none !important;
      border-bottom: 1px solid #cbd5e1 !important;
      border-radius: 0 !important;
      padding: 5px 4px !important;
      background: transparent !important;
      font-size: 13px !important;
      font-weight: 600;
      box-shadow: none !important;
    }
    .v19-meta-in:focus { border-bottom-color: #0074e4 !important; }

    /* DESKTOP SPREADSHEET TABLE */
    .v19-sheet {
      background: #ffffff;
      border: 1px solid #dce3ee;
      border-radius: 10px;
      margin-bottom: 14px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, .04);
      overflow: hidden;
    }
    .v19-sheet-top {
      padding: 9px 14px;
      background: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .v19-sheet-title {
      font-size: 12px;
      font-weight: 800;
      color: #1e293b;
      text-transform: uppercase;
      letter-spacing: .05em;
    }
    .v19-sheet-hint { font-size: 11.5px; color: #64748b; }
    .v19-tbl-wrap { width: 100%; overflow-x: auto; }
    .v19-tbl {
      width: 100%;
      border-collapse: collapse;
      min-width: 680px;
      font-size: 13px;
    }
    .v19-tbl th {
      background: #f8fafc;
      color: #475569;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .04em;
      padding: 8px 7px;
      border-bottom: 1px solid #dce3ee;
      border-right: 1px solid #edf1f7;
    }
    .v19-tbl th:last-child, .v19-tbl td:last-child { border-right: none; }
    .v19-tbl td {
      padding: 3px 5px;
      border-bottom: 1px solid #edf1f7;
      border-right: 1px solid #edf1f7;
      vertical-align: middle;
      background: #ffffff;
    }
    .v19-tbl tr.drag-over td { background: #eff6ff !important; }
    .v19-tbl tr:hover td { background: #fafcff; }
    .v19-cell-in {
      width: 100%;
      border: 1px solid transparent !important;
      background: transparent !important;
      border-radius: 5px !important;
      padding: 6px 7px !important;
      font-size: 13px !important;
      color: #111827;
      box-shadow: none !important;
    }
    .v19-cell-in:hover { background: #f8fafc !important; border-color: #e2e8f0 !important; }
    .v19-cell-in:focus { background: #ffffff !important; border-color: #0074e4 !important; box-shadow: 0 0 0 2px rgba(0, 116, 228, .14) !important; }
    .v19-cell-num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    .v19-amt { font-weight: 800; color: #111827; text-align: right; padding: 0 8px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .v19-tfoot td {
      background: #f8fafc !important;
      border-top: 1.5px solid #dce3ee;
      border-bottom: none;
      padding: 8px 8px;
      font-weight: 700;
    }
    .v19-addrow-btn {
      background: #ffffff;
      color: #0074e4;
      border: 1.5px solid #93c5fd;
      border-radius: 6px;
      padding: 5px 12px;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      letter-spacing: .02em;
    }
    .v19-addrow-btn:hover { background: #eff6ff; border-color: #0074e4; }
    .v19-icobtn {
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      border-radius: 5px;
      padding: 3px 6px;
      font-size: 11px;
      font-weight: 800;
      cursor: pointer;
      line-height: 1.1;
    }
    .v19-icobtn:hover:not(:disabled) { border-color: #0074e4; color: #0074e4; background: #eff6ff; }
    .v19-icobtn.del:hover { border-color: #dc2626; color: #dc2626; background: #fef2f2; }
    .v19-icobtn:disabled { opacity: .28; cursor: not-allowed; }

    /* FLOATING INLINE AUTOCOMPLETE POPOVER */
    .v20-ac-pop {
      position: fixed;
      z-index: 9999;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 14px 32px rgba(15, 23, 42, .22);
      max-height: 270px;
      overflow-y: auto;
    }
    .v20-ac-row {
      padding: 9px 11px;
      cursor: pointer;
      border-bottom: 1px solid #f1f5f9;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      font-size: 13px;
    }
    .v20-ac-row:last-child { border-bottom: none; }
    .v20-ac-row:hover, .v20-ac-row.hi { background: #e8f2fe; }
    .v20-ac-row.match { background: #f0fdf4; }
    .v20-ac-row.match.hi { background: #dcfce7; }
    .v20-ac-new {
      padding: 9px 11px;
      font-size: 12px;
      color: #0074e4;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      cursor: pointer;
      font-weight: 600;
    }
    .v20-ac-new:hover { background: #eff6ff; }

    /* BOTTOM 2-COLUMN SUMMARY */
    .v19-bot-grid {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 18px;
      align-items: start;
    }
    .v19-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 14px 16px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
    }
    .v19-sum-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 6px 0;
      font-size: 13px;
      color: #334155;
    }
    .v19-grand-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-top: 8px;
      padding: 10px 12px;
      background: #f8fafc;
      border: 1.5px solid #cbd5e1;
      border-radius: 8px;
    }
    .v19-grand-val { font-size: 20px; font-weight: 800; color: #111827; font-variant-numeric: tabular-nums; }

    /* STICKY WHITE BOTTOM ACTION BAR */
    .v19-footer {
      background: #ffffff;
      border-top: 1px solid #dde3ec;
      padding: 11px 22px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      position: sticky;
      bottom: 0;
      z-index: 30;
      box-shadow: 0 -2px 10px rgba(15, 23, 42, .05);
    }

    /* TABLET BREAKPOINT */
    @media (max-width: 900px) {
      .v19-head-grid, .v19-bot-grid { grid-template-columns: 1fr; gap: 10px; }
      .v19-body { padding: 10px 10px 18px; }
      .v19-topbar, .v19-footer { padding: 10px 12px; }
      .v19-meta-row { grid-template-columns: 92px 1fr; }
    }

    /* =====================================================================
       MOBILE CLEAN MULTI-ROW CARD LAYOUT (FULL-WIDTH ITEM NAME, ZERO SCROLL)
       ===================================================================== */
    @media (max-width: 768px) {
      .v19-sheet-hint { display: none; }
      .v19-tbl-wrap { overflow-x: visible !important; }
      .v19-tbl { min-width: 0 !important; display: block !important; width: 100% !important; }
      .v19-tbl thead { display: none !important; }
      .v19-tbl tbody, .v19-tbl tfoot { display: block !important; width: 100% !important; }

      .v19-tbl tbody tr {
        display: grid !important;
        gap: 7px 6px;
        padding: 10px 10px 9px !important;
        border-bottom: 1.5px solid #e2e8f0 !important;
        background: #ffffff !important;
      }
      .v19-tbl tbody tr:nth-child(even) { background: #fbfcfe !important; }
      .v19-tbl tbody td {
        display: block !important;
        border: none !important;
        padding: 0 !important;
        width: auto !important;
        min-width: 0 !important;
        background: transparent !important;
      }

      /* TINY FIELD LABELS ABOVE MOBILE INPUTS */
      .v19-tbl tbody td[data-lbl]::before {
        content: attr(data-lbl);
        display: block;
        font-size: 10px;
        font-weight: 700;
        color: #64748b;
        text-transform: uppercase;
        letter-spacing: .03em;
        margin-bottom: 3px;
      }

      /* CRISP TAPPABLE INPUTS ON MOBILE */
      .v19-cell-in {
        border: 1px solid #cbd5e1 !important;
        background: #ffffff !important;
        border-radius: 7px !important;
        padding: 7px 8px !important;
        font-size: 13.5px !important;
      }
      .v19-cell-in:focus {
        border-color: #0074e4 !important;
        box-shadow: 0 0 0 2px rgba(0, 116, 228, .15) !important;
      }

      /* PARTS TABLE: ROW 1 = # + FULL-WIDTH NAME | ROW 2 = QTY + UNIT + RATE + DISC | ROW 3 = AMT + ORDER */
      .v20-parts-tbl tbody tr {
        grid-template-columns: 28px 34px 64px 1fr 1.15fr;
      }
      .v20-parts-tbl tbody td:nth-child(1) {
        grid-column: 1 / 2;
        grid-row: 1;
        display: flex !important;
        align-items: center;
        justify-content: center;
        background: #eef2f7 !important;
        color: #475569;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 800;
        min-height: 36px;
      }
      .v20-parts-tbl tbody td:nth-child(2) {
        grid-column: 2 / 6;
        grid-row: 1;
      }
      .v20-parts-tbl tbody td:nth-child(2) .v19-cell-in {
        font-size: 14px !important;
        font-weight: 700 !important;
        padding: 8px 10px !important;
      }
      .v20-parts-tbl tbody td:nth-child(3) { grid-column: 1 / 3; grid-row: 2; }
      .v20-parts-tbl tbody td:nth-child(4) { grid-column: 3 / 4; grid-row: 2; }
      .v20-parts-tbl tbody td:nth-child(5) { grid-column: 4 / 5; grid-row: 2; }
      .v20-parts-tbl tbody td:nth-child(6) { grid-column: 5 / 6; grid-row: 2; }
      .v20-parts-tbl tbody td:nth-child(7) {
        grid-column: 1 / 4;
        grid-row: 3;
        display: flex !important;
        align-items: center;
        gap: 6px;
        padding-top: 3px !important;
      }
      .v20-parts-tbl tbody td:nth-child(7)::before {
        content: 'Amount:';
        font-size: 11.5px;
        font-weight: 600;
        color: #64748b;
      }
      .v20-parts-tbl tbody td:nth-child(7) .v19-amt {
        padding: 0;
        text-align: left;
        font-size: 15px;
        color: #0074e4;
      }
      .v20-parts-tbl tbody td:nth-child(8) {
        grid-column: 4 / 6;
        grid-row: 3;
        display: flex !important;
        justify-content: flex-end;
        align-items: center;
        gap: 5px;
        padding-top: 3px !important;
      }

      /* LABOUR TABLE: ROW 1 = # + FULL-WIDTH SERVICE | ROW 2 = CHARGE + DISC | ROW 3 = AMT + ORDER */
      .v20-lab-tbl tbody tr {
        grid-template-columns: 28px 1fr 1.15fr;
      }
      .v20-lab-tbl tbody td:nth-child(1) {
        grid-column: 1 / 2;
        grid-row: 1;
        display: flex !important;
        align-items: center;
        justify-content: center;
        background: #eef2f7 !important;
        color: #475569;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 800;
        min-height: 36px;
      }
      .v20-lab-tbl tbody td:nth-child(2) {
        grid-column: 2 / 4;
        grid-row: 1;
      }
      .v20-lab-tbl tbody td:nth-child(2) .v19-cell-in {
        font-size: 14px !important;
        font-weight: 700 !important;
        padding: 8px 10px !important;
      }
      .v20-lab-tbl tbody td:nth-child(3) { grid-column: 1 / 3; grid-row: 2; }
      .v20-lab-tbl tbody td:nth-child(4) { grid-column: 3 / 4; grid-row: 2; }
      .v20-lab-tbl tbody td:nth-child(5) {
        grid-column: 1 / 3;
        grid-row: 3;
        display: flex !important;
        align-items: center;
        gap: 6px;
        padding-top: 3px !important;
      }
      .v20-lab-tbl tbody td:nth-child(5)::before {
        content: 'Amount:';
        font-size: 11.5px;
        font-weight: 600;
        color: #64748b;
      }
      .v20-lab-tbl tbody td:nth-child(5) .v19-amt {
        padding: 0;
        text-align: left;
        font-size: 15px;
        color: #0074e4;
      }
      .v20-lab-tbl tbody td:nth-child(6) {
        grid-column: 3 / 4;
        grid-row: 3;
        display: flex !important;
        justify-content: flex-end;
        align-items: center;
        gap: 5px;
        padding-top: 3px !important;
      }

      .v19-icobtn { padding: 5px 9px; font-size: 12px; }

      /* CLEAN MOBILE FOOTER ROW */
      .v19-tbl tfoot tr.v19-tfoot {
        display: flex !important;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 10px !important;
        background: #f8fafc !important;
        border-top: 1.5px solid #dce3ee;
      }
      .v19-tbl tfoot tr.v19-tfoot td {
        display: inline-flex !important;
        align-items: center;
        border: none !important;
        padding: 0 !important;
        background: transparent !important;
      }
      .v19-tbl tfoot tr.v19-tfoot td:last-child { display: none !important; }
      #v19PartsQtyTot::before { content: 'Qty: '; color: #64748b; font-weight: 600; margin-right: 3px; }
      .v20-ac-pop { max-height: 215px; }
    }
  `;
  document.head.appendChild(st);
}

function buildV19BillWorkspace() {
  if (_v19Built) return;
  const modalBox = document.querySelector('#billModal .modal');
  if (!modalBox) return;
  _v19Built = true;

  modalBox.innerHTML = `
    <input type="hidden" id="bId">
    <input type="hidden" id="bDocType">

    <div class="v19-topbar">
      <div class="row" style="gap:10px;">
        <h3 id="bmTitle" class="v19-title">Sale</h3>
        <div id="v19PayModeWrap" class="v19-payseg" title="Quick Payment Mode">
          <button type="button" id="v19PmCredit" onclick="setV19PayMode('CREDIT')">Credit</button>
          <button type="button" id="v19PmCash" onclick="setV19PayMode('CASH')">Cash</button>
          <button type="button" id="v19PmUpi" onclick="setV19PayMode('UPI')">UPI</button>
        </div>
      </div>
      <div class="row" style="gap:8px;">
        <button type="button" class="btn btn-out btn-sm" onclick="v20CloseAc();closeModal('billModal')">✕ Close</button>
      </div>
    </div>

    <div class="v19-body">
      <div id="bCompRef" class="hidden" style="background:#fffbeb;border:1px solid #fde68a;color:#78350f;border-radius:8px;padding:8px 12px;margin-bottom:12px;font-size:12.5px;"></div>

      <div class="v19-head-grid">
        <div class="v19-hcol">
          <div class="ac-wrap" style="margin-bottom:9px;">
            <label class="lbl">Customer *</label>
            <input id="bCName" placeholder="Search or enter customer name..." oninput="searchBillCust()" autocomplete="off">
            <div id="acBillCust" class="ac-list hidden"></div>
          </div>
          <div>
            <label class="lbl">Phone Number</label>
            <input id="bCPhone" type="tel" placeholder="10-digit mobile number">
          </div>
        </div>

        <div class="v19-hcol">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div>
              <label class="lbl">Car No</label>
              <input id="bCarNo" placeholder="GJ05XX1234" onchange="fillBillCar()" style="text-transform:uppercase;">
            </div>
            <div>
              <label class="lbl">Make &amp; Model</label>
              <input id="bModel" placeholder="Swift / Creta / i20" onchange="autoDetectBillSeg()">
            </div>
            <div>
              <label class="lbl">Kilometers</label>
              <input id="bKm" type="number" placeholder="Current KM">
            </div>
            <div>
              <label class="lbl">Next Service Date</label>
              <input id="bNextDate" type="date">
            </div>
          </div>
        </div>

        <div class="v19-hcol">
          <div class="v19-meta-row">
            <span class="v19-meta-lbl">Invoice No</span>
            <input id="bJobNo" class="v19-meta-in" placeholder="Auto">
          </div>
          <div class="v19-meta-row">
            <span class="v19-meta-lbl">Invoice Date</span>
            <input id="bDate" type="date" class="v19-meta-in">
          </div>
          <div class="v19-meta-row">
            <span class="v19-meta-lbl">Car Segment</span>
            <select id="bSeg" class="v19-meta-in">
              <option value="A">Seg A (Hatchback)</option>
              <option value="B">Seg B (Compact)</option>
              <option value="C">Seg C (Sedan / SUV)</option>
              <option value="D">Seg D (MPV / Big SUV)</option>
              <option value="LUX">Luxury / EV</option>
            </select>
          </div>
          <div class="v19-meta-row">
            <span class="v19-meta-lbl">Status</span>
            <select id="bStatus" class="v19-meta-in">
              <option value="WIP">Work In Progress</option>
              <option value="PENDING">Pending</option>
              <option value="READY">Ready for Delivery</option>
              <option value="DELIVERED">Delivered / Billed</option>
              <option value="ESTIMATE">Estimate</option>
            </select>
          </div>
        </div>
      </div>

      <!-- PARTS & OILS INLINE-AUTOCOMPLETE TABLE -->
      <div class="v19-sheet">
        <div class="v19-sheet-top">
          <span class="v19-sheet-title">Parts &amp; Oils</span>
          <span class="v19-sheet-hint">Type item directly in row • Enter picks &amp; jumps to Rate → Next Row</span>
        </div>
        <div id="bPartsList"></div>
      </div>

      <!-- LABOUR & SERVICES INLINE-AUTOCOMPLETE TABLE -->
      <div id="bLabourSec" class="v19-sheet">
        <div class="v19-sheet-top">
          <span class="v19-sheet-title">Labour &amp; Services</span>
          <span class="v19-sheet-hint">Type service directly in row • Segment rate auto-fills</span>
        </div>
        <div id="bLabList"></div>
      </div>

      <div class="v19-bot-grid">
        <div class="v19-card">
          <div class="row" style="justify-content:space-between;margin-bottom:10px;">
            <b style="font-size:13.5px;color:#111827;">Payment Received Now</b>
            <div class="row" style="gap:5px;">
              <button type="button" class="btn btn-ok btn-sm" onclick="setV19PayMode('CASH')">Full Cash</button>
              <button type="button" class="btn btn-pri btn-sm" onclick="setV19PayMode('UPI')">Full UPI</button>
              <button type="button" class="btn btn-out btn-sm" onclick="setV19PayMode('CREDIT')">Clear (₹0)</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
            <div>
              <label class="lbl">Cash Received (₹)</label>
              <input id="bPayCash" type="number" placeholder="0" oninput="recalcBill()">
            </div>
            <div>
              <label class="lbl">UPI / Bank Received (₹)</label>
              <input id="bPayUpi" type="number" placeholder="0" oninput="recalcBill()">
            </div>
          </div>
          <div>
            <label class="lbl">Next Service Due KM (Optional)</label>
            <input id="bNextKm" type="number" placeholder="e.g. 60000">
          </div>
        </div>

        <div class="v19-card">
          <div class="v19-sum-row">
            <span>Parts &amp; Oils Subtotal</span>
            <b id="totParts">₹0</b>
          </div>
          <div class="v19-sum-row">
            <span>Labour Subtotal</span>
            <b id="totLab">₹0</b>
          </div>
          <div class="v19-sum-row">
            <span>Overall Discount</span>
            <div class="row" style="gap:5px;flex-wrap:nowrap;">
              <input id="bComDiscVal" type="number" value="0" oninput="recalcBill()" style="width:92px;padding:5px 8px;text-align:right;font-weight:700;">
              <select id="bComDiscType" onchange="recalcBill()" style="width:58px;padding:5px 4px;font-weight:700;">
                <option value="RS">₹</option>
                <option value="PCT">%</option>
              </select>
            </div>
          </div>
          <div class="v19-grand-row">
            <span style="font-size:15px;font-weight:800;color:#111827;">Total</span>
            <span id="totGrand" class="v19-grand-val">₹0</span>
          </div>
          <div class="v19-sum-row" style="margin-top:6px;">
            <span class="mut">Earlier Paid</span>
            <b id="totEarlier" style="color:var(--ok);">₹0</b>
          </div>
          <div class="v19-sum-row" style="border-top:1px dashed #e2e8f0;padding-top:7px;">
            <b style="color:#111827;">Balance Due</b>
            <b id="totBal" style="font-size:15.5px;color:var(--err);">₹0</b>
          </div>
        </div>
      </div>
    </div>

    <div class="v19-footer">
      <div class="row">
        <button type="button" id="btnEstToJob" class="btn btn-warn hidden" onclick="convertEstToJob()">Convert to Job Card</button>
      </div>
      <div class="row" style="gap:9px;">
        <button type="button" class="btn btn-out" onclick="saveBill('ESTIMATE')">Save Estimate</button>
        <button type="button" class="btn btn-out" style="border-color:#93c5fd;color:#0074e4;font-weight:700;" onclick="saveBill('PREVIEW')">Save &amp; Print</button>
        <button type="button" class="btn btn-pri" style="padding:9px 26px;font-size:13.5px;" onclick="saveBill(null)">Save</button>
      </div>
    </div>
  `;
}

// ==================== FLOATING INLINE AUTOCOMPLETE ENGINE ====================
function v20GetAcPop() {
  let pop = document.getElementById('v20AcPop');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'v20AcPop';
    pop.className = 'v20-ac-pop hidden';
    document.body.appendChild(pop);
  }
  return pop;
}

function v20CloseAc() {
  const pop = document.getElementById('v20AcPop');
  if (pop) pop.classList.add('hidden');
  _v20AcState = { kind: '', idx: -1, items: [], hi: -1, anchor: null };
}

function v20PositionAc(anchor) {
  const pop = v20GetAcPop();
  if (!anchor) return;
  const r = anchor.getBoundingClientRect();
  const vpW = (window.visualViewport && window.visualViewport.width) || window.innerWidth;
  const vpH = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
  const isMob = vpW <= 768;
  const popW = isMob ? (vpW - 16) : Math.min(Math.max(r.width + 60, 300), vpW - 16);
  let left = isMob ? 8 : Math.min(r.left, vpW - popW - 8);
  if (left < 8) left = 8;
  const spaceBelow = vpH - r.bottom - 10;
  pop.style.width = popW + 'px';
  pop.style.left = left + 'px';
  if (spaceBelow < 150 && r.top > 180) {
    pop.style.top = 'auto';
    pop.style.bottom = (window.innerHeight - r.top + 3) + 'px';
  } else {
    pop.style.bottom = 'auto';
    pop.style.top = (r.bottom + 3) + 'px';
  }
}

function v20RenderAcPop() {
  const pop = v20GetAcPop();
  const { kind, idx, items, hi, anchor } = _v20AcState;
  if (!anchor) return v20CloseAc();
  const typed = (anchor.value || '').trim();
  if (!typed) return v20CloseAc();

  const seg = (document.getElementById('bSeg') && document.getElementById('bSeg').value) || 'B';
  let html = '';

  if (kind === 'part') {
    html = items.map((x, k) => `
      <div class="v20-ac-row ${x.sc > 140 ? 'match' : ''} ${k === hi ? 'hi' : ''}" onmousedown="event.preventDefault();v20PickAc(${k})">
        <div style="min-width:0;">
          <div style="font-weight:700;color:#111827;">${esc(x.p.name)}</div>
          <div class="mut" style="font-size:11px;">${esc(x.p.category)} • Stock: ${x.p.stock} ${esc(x.p.unit || 'Pcs')}</div>
        </div>
        <b style="white-space:nowrap;color:#111827;">${fmt(x.p.salePrice)}</b>
      </div>`).join('');
    const exactMatch = items.some(x => x.p.name.toLowerCase().trim() === typed.toLowerCase());
    if (!exactMatch) {
      html += `<div class="v20-ac-new" onmousedown="event.preventDefault();v20KeepNewAndJumpRate('part',${idx})">+ Keep "${esc(typed)}" as New Part (auto-saves to Inventory) → Enter Rate</div>`;
    }
  } else {
    html = items.map((x, k) => `
      <div class="v20-ac-row ${k === hi ? 'hi' : ''}" onmousedown="event.preventDefault();v20PickAc(${k})">
        <div style="min-width:0;">
          <div style="font-weight:700;color:#111827;">${esc(x.l.name)}</div>
          <div class="mut" style="font-size:11px;">${esc(x.l.category)} • Seg ${esc(seg)}</div>
        </div>
        <b style="white-space:nowrap;color:#111827;">${fmt(getSegRate(x.l, seg))}</b>
      </div>`).join('');
    const exactMatch = items.some(x => x.l.name.toLowerCase().trim() === typed.toLowerCase());
    if (!exactMatch) {
      html += `<div class="v20-ac-new" onmousedown="event.preventDefault();v20KeepNewAndJumpRate('lab',${idx})">+ Keep "${esc(typed)}" as New Service (auto-saves to Master) → Enter Charge</div>`;
    }
  }

  pop.innerHTML = html;
  v20PositionAc(anchor);
  pop.classList.remove('hidden');

  const hiEl = pop.querySelector('.v20-ac-row.hi');
  if (hiEl) hiEl.scrollIntoView({ block: 'nearest' });
}

function v20IsBlankPart(p) {
  return !p || (!(p.name && p.name.trim()) && !(Number(p.rate) || 0));
}

function v20IsBlankLab(l) {
  return !l || (!(l.name && l.name.trim()) && !(Number(l.rate) || 0));
}

function v20EnsureTrailingBlankRows() {
  if (!billParts.length || !v20IsBlankPart(billParts[billParts.length - 1])) {
    billParts.push({ partId: '', name: '', qty: 1, unit: 'Pcs', rate: 0, discVal: 0, discType: 'RS' });
  }
  if (!billLabour.length || !v20IsBlankLab(billLabour[billLabour.length - 1])) {
    billLabour.push({ labId: '', name: '', rate: 0, discVal: 0, discType: 'RS' });
  }
}

function v20AppendBlankRowDOM(kind) {
  if (kind === 'part') {
    const newIdx = billParts.length;
    billParts.push({ partId: '', name: '', qty: 1, unit: 'Pcs', rate: 0, discVal: 0, discType: 'RS' });
    const tbody = document.getElementById('v20PartsTbody');
    if (tbody) tbody.insertAdjacentHTML('beforeend', v20BuildPartRowHTML(billParts[newIdx], newIdx));
  } else {
    const newIdx = billLabour.length;
    billLabour.push({ labId: '', name: '', rate: 0, discVal: 0, discType: 'RS' });
    const tbody = document.getElementById('v20LabTbody');
    if (tbody) tbody.insertAdjacentHTML('beforeend', v20BuildLabRowHTML(billLabour[newIdx], newIdx));
  }
}

function v20OnItemInput(kind, idx, el) {
  const val = el.value;
  if (kind === 'part') {
    if (billParts[idx]) {
      billParts[idx].name = val;
      billParts[idx].partId = '';
    }
    if (idx === billParts.length - 1 && val.trim() !== '') {
      v20AppendBlankRowDOM('part');
    }
    recalcBill();
    const q = val.trim();
    if (!q) return v20CloseAc();
    const boost = [document.getElementById('bModel').value];
    const items = DB.parts.map(p => ({ p, sc: katkaScore(q, p.name + ' ' + p.modelTag + ' ' + p.category, boost) }))
      .filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 12);
    _v20AcState = { kind: 'part', idx, items, hi: items.length ? 0 : -1, anchor: el };
    v20RenderAcPop();
  } else {
    if (billLabour[idx]) {
      billLabour[idx].name = val;
      billLabour[idx].labId = '';
    }
    if (idx === billLabour.length - 1 && val.trim() !== '') {
      v20AppendBlankRowDOM('lab');
    }
    recalcBill();
    const q = val.trim();
    if (!q) return v20CloseAc();
    const items = DB.labour.map(l => ({ l, sc: katkaScore(q, l.name + ' ' + l.category, []) }))
      .filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 12);
    _v20AcState = { kind: 'lab', idx, items, hi: items.length ? 0 : -1, anchor: el };
    v20RenderAcPop();
  }
}

function v20FocusSelect(id) {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el) {
      el.focus();
      try { el.select(); } catch (e) {}
    }
  }, 15);
}

function v20KeepNewAndJumpRate(kind, idx) {
  v20CloseAc();
  renderBillLines();
  if (kind === 'part') {
    v20FocusSelect('v20PRate_' + idx);
  } else {
    v20FocusSelect('v20LRate_' + idx);
  }
}

function v20PickAc(itemIdx) {
  const { kind, idx, items } = _v20AcState;
  const chosen = items[itemIdx];
  if (!chosen) return v20CloseAc();

  if (kind === 'part') {
    const p = chosen.p;
    const cur = billParts[idx] || { qty: 1, discVal: 0, discType: 'RS' };
    billParts[idx] = {
      partId: p.id,
      name: p.name,
      qty: Number(cur.qty) || 1,
      unit: p.unit || 'Pcs',
      rate: Number(p.salePrice) || 0,
      discVal: Number(cur.discVal) || 0,
      discType: cur.discType || 'RS'
    };
    v20CloseAc();
    renderBillLines();
    v20FocusSelect('v20PRate_' + idx);
  } else {
    const l = chosen.l;
    const seg = (document.getElementById('bSeg') && document.getElementById('bSeg').value) || 'B';
    const cur = billLabour[idx] || { discVal: 0, discType: 'RS' };
    billLabour[idx] = {
      labId: l.id,
      name: l.name,
      rate: Number(getSegRate(l, seg)) || 0,
      discVal: Number(cur.discVal) || 0,
      discType: cur.discType || 'RS'
    };
    v20CloseAc();
    renderBillLines();
    v20FocusSelect('v20LRate_' + idx);
  }
}

function v20OnItemKey(kind, idx, ev) {
  const pop = document.getElementById('v20AcPop');
  const isOpen = pop && !pop.classList.contains('hidden') && _v20AcState.kind === kind && _v20AcState.idx === idx;

  if (ev.key === 'ArrowDown' && isOpen && _v20AcState.items.length) {
    ev.preventDefault();
    _v20AcState.hi = (_v20AcState.hi + 1) % _v20AcState.items.length;
    v20RenderAcPop();
  } else if (ev.key === 'ArrowUp' && isOpen && _v20AcState.items.length) {
    ev.preventDefault();
    _v20AcState.hi = (_v20AcState.hi - 1 + _v20AcState.items.length) % _v20AcState.items.length;
    v20RenderAcPop();
  } else if (ev.key === 'Escape') {
    v20CloseAc();
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    if (isOpen && _v20AcState.hi >= 0 && _v20AcState.items[_v20AcState.hi]) {
      v20PickAc(_v20AcState.hi);
    } else if (ev.target.value.trim()) {
      v20KeepNewAndJumpRate(kind, idx);
    }
  } else if (ev.key === 'Tab') {
    v20CloseAc();
  }
}

function v20OnCellEnter(kind, idx, field, ev) {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  if (kind === 'part') {
    if (field === 'qty') {
      v20FocusSelect('v20PRate_' + idx);
    } else {
      if (idx >= billParts.length - 1) v20AppendBlankRowDOM('part');
      v20FocusSelect('v19PName_' + (idx + 1));
    }
  } else {
    if (idx >= billLabour.length - 1) v20AppendBlankRowDOM('lab');
    v20FocusSelect('v19LName_' + (idx + 1));
  }
}

function v20RemoveRow(kind, idx) {
  v20CloseAc();
  if (kind === 'part') {
    billParts.splice(idx, 1);
  } else {
    billLabour.splice(idx, 1);
  }
  renderBillLines();
}

function addBlankPartRowV19() {
  const last = billParts.length - 1;
  if (last >= 0 && v20IsBlankPart(billParts[last])) {
    v20FocusSelect('v19PName_' + last);
    return;
  }
  v20AppendBlankRowDOM('part');
  v20FocusSelect('v19PName_' + (billParts.length - 1));
}

function addBlankLabRowV19() {
  const last = billLabour.length - 1;
  if (last >= 0 && v20IsBlankLab(billLabour[last])) {
    v20FocusSelect('v19LName_' + last);
    return;
  }
  v20AppendBlankRowDOM('lab');
  v20FocusSelect('v19LName_' + (billLabour.length - 1));
}

function v20BuildPartRowHTML(p, i) {
  const units = ['Pcs', 'Ltr', 'Set', 'Pair', 'Job', 'Kg', 'Mtr'];
  const net = calcLineNet(p.qty, p.rate, p.discVal, p.discType);
  const uCur = p.unit || 'Pcs';
  const uOpts = (units.includes(uCur) ? units : [uCur, ...units]).map(u => `<option value="${esc(u)}" ${u === uCur ? 'selected' : ''}>${esc(u)}</option>`).join('');
  const isTrailingBlank = (i === billParts.length - 1) && v20IsBlankPart(p);
  const lastRealIdx = billParts.length - (v20IsBlankPart(billParts[billParts.length - 1]) ? 2 : 1);

  return `<tr draggable="${isTrailingBlank ? 'false' : 'true'}" ondragstart="onLineDragStart('part',${i},event)" ondragover="onLineDragOver('part',${i},event)" ondragleave="onLineDragLeave(event)" ondrop="onLineDrop('part',${i},event)">
    <td style="text-align:center;color:#64748b;font-weight:700;width:34px;cursor:${isTrailingBlank ? 'default' : 'grab'};" title="Drag to reorder">${i + 1}</td>
    <td>
      <input id="v19PName_${i}" class="v19-cell-in" style="font-weight:600;" autocomplete="off"
        placeholder="Type part / oil name to search or add new..."
        value="${esc(p.name)}"
        oninput="v20OnItemInput('part',${i},this)"
        onfocus="if(this.value.trim())v20OnItemInput('part',${i},this)"
        onkeydown="v20OnItemKey('part',${i},event)">
    </td>
    <td data-lbl="Qty" style="width:74px;">
      <input id="v20PQty_${i}" class="v19-cell-in v19-cell-num" type="number" step="0.5" value="${p.qty}"
        oninput="billParts[${i}].qty=Number(this.value)||0;recalcBill()"
        onkeydown="v20OnCellEnter('part',${i},'qty',event)">
    </td>
    <td data-lbl="Unit" style="width:74px;">
      <select class="v19-cell-in" style="padding:5px 3px !important;" onchange="billParts[${i}].unit=this.value">${uOpts}</select>
    </td>
    <td data-lbl="Rate ₹" style="width:108px;">
      <input id="v20PRate_${i}" class="v19-cell-in v19-cell-num" type="number" value="${p.rate}"
        oninput="billParts[${i}].rate=Number(this.value)||0;recalcBill()"
        onkeydown="v20OnCellEnter('part',${i},'rate',event)">
    </td>
    <td data-lbl="Discount" style="width:128px;">
      <div class="row" style="gap:3px;flex-wrap:nowrap;">
        <input id="v20PDisc_${i}" class="v19-cell-in v19-cell-num" type="number" value="${p.discVal || 0}"
          oninput="billParts[${i}].discVal=Number(this.value)||0;recalcBill()"
          onkeydown="v20OnCellEnter('part',${i},'disc',event)"
          style="min-width:0;flex:1;">
        <select class="v19-cell-in" onchange="billParts[${i}].discType=this.value;recalcBill()" style="width:46px;padding:5px 2px !important;">
          <option value="RS" ${p.discType === 'RS' ? 'selected' : ''}>₹</option>
          <option value="PCT" ${p.discType === 'PCT' ? 'selected' : ''}>%</option>
        </select>
      </div>
    </td>
    <td style="width:110px;"><div class="v19-amt" id="pNet_${i}">${fmt(net)}</div></td>
    <td style="width:92px;white-space:nowrap;text-align:center;">
      <button type="button" class="v19-icobtn" title="Up" ${isTrailingBlank || i === 0 ? 'disabled' : ''} onclick="movePart(${i},-1)">▲</button>
      <button type="button" class="v19-icobtn" title="Down" ${isTrailingBlank || i >= lastRealIdx ? 'disabled' : ''} onclick="movePart(${i},1)">▼</button>
      <button type="button" class="v19-icobtn del" title="Remove" ${isTrailingBlank && billParts.length === 1 ? 'disabled' : ''} onclick="v20RemoveRow('part',${i})">✕</button>
    </td>
  </tr>`;
}

function v20BuildLabRowHTML(l, i) {
  const net = calcLineNet(1, l.rate, l.discVal, l.discType);
  const isTrailingBlank = (i === billLabour.length - 1) && v20IsBlankLab(l);
  const lastRealIdx = billLabour.length - (v20IsBlankLab(billLabour[billLabour.length - 1]) ? 2 : 1);

  return `<tr draggable="${isTrailingBlank ? 'false' : 'true'}" ondragstart="onLineDragStart('lab',${i},event)" ondragover="onLineDragOver('lab',${i},event)" ondragleave="onLineDragLeave(event)" ondrop="onLineDrop('lab',${i},event)">
    <td style="text-align:center;color:#64748b;font-weight:700;width:34px;cursor:${isTrailingBlank ? 'default' : 'grab'};" title="Drag to reorder">${i + 1}</td>
    <td>
      <input id="v19LName_${i}" class="v19-cell-in" style="font-weight:600;" autocomplete="off"
        placeholder="Type service / labour name to search or add new..."
        value="${esc(l.name)}"
        oninput="v20OnItemInput('lab',${i},this)"
        onfocus="if(this.value.trim())v20OnItemInput('lab',${i},this)"
        onkeydown="v20OnItemKey('lab',${i},event)">
    </td>
    <td data-lbl="Charge ₹" style="width:120px;">
      <input id="v20LRate_${i}" class="v19-cell-in v19-cell-num" type="number" value="${l.rate}"
        oninput="billLabour[${i}].rate=Number(this.value)||0;recalcBill()"
        onkeydown="v20OnCellEnter('lab',${i},'rate',event)">
    </td>
    <td data-lbl="Discount" style="width:136px;">
      <div class="row" style="gap:3px;flex-wrap:nowrap;">
        <input id="v20LDisc_${i}" class="v19-cell-in v19-cell-num" type="number" value="${l.discVal || 0}"
          oninput="billLabour[${i}].discVal=Number(this.value)||0;recalcBill()"
          onkeydown="v20OnCellEnter('lab',${i},'disc',event)"
          style="min-width:0;flex:1;">
        <select class="v19-cell-in" onchange="billLabour[${i}].discType=this.value;recalcBill()" style="width:46px;padding:5px 2px !important;">
          <option value="RS" ${l.discType === 'RS' ? 'selected' : ''}>₹</option>
          <option value="PCT" ${l.discType === 'PCT' ? 'selected' : ''}>%</option>
        </select>
      </div>
    </td>
    <td style="width:110px;"><div class="v19-amt" id="lNet_${i}">${fmt(net)}</div></td>
    <td style="width:92px;white-space:nowrap;text-align:center;">
      <button type="button" class="v19-icobtn" title="Up" ${isTrailingBlank || i === 0 ? 'disabled' : ''} onclick="moveLab(${i},-1)">▲</button>
      <button type="button" class="v19-icobtn" title="Down" ${isTrailingBlank || i >= lastRealIdx ? 'disabled' : ''} onclick="moveLab(${i},1)">▼</button>
      <button type="button" class="v19-icobtn del" title="Remove" ${isTrailingBlank && billLabour.length === 1 ? 'disabled' : ''} onclick="v20RemoveRow('lab',${i})">✕</button>
    </td>
  </tr>`;
}

function setV19PayMode(mode) {
  const t = recalcBill();
  const rem = Math.max(0, Math.round((t.grand - billEarlierPaid) * 100) / 100);
  if (mode === 'CASH') {
    document.getElementById('bPayCash').value = rem || '';
    document.getElementById('bPayUpi').value = '';
  } else if (mode === 'UPI') {
    document.getElementById('bPayCash').value = '';
    document.getElementById('bPayUpi').value = rem || '';
  } else {
    document.getElementById('bPayCash').value = '';
    document.getElementById('bPayUpi').value = '';
  }
  recalcBill();
}

function syncV19PayModePills() {
  const wrap = document.getElementById('v19PayModeWrap');
  if (!wrap) return;
  const dt = (document.getElementById('bDocType') && document.getElementById('bDocType').value) || 'SALE';
  wrap.classList.toggle('hidden', dt === 'EST');
  const cash = Number(document.getElementById('bPayCash').value) || 0;
  const upi = Number(document.getElementById('bPayUpi').value) || 0;
  const bCr = document.getElementById('v19PmCredit');
  const bCa = document.getElementById('v19PmCash');
  const bUp = document.getElementById('v19PmUpi');
  if (bCr) bCr.className = (cash <= 0 && upi <= 0) ? 'active is-credit' : '';
  if (bCa) bCa.className = (cash > 0 && upi <= 0) ? 'active is-cash' : '';
  if (bUp) bUp.className = (upi > 0) ? 'active' : '';
}

const _v19OrigRecalc = recalcBill;
recalcBill = function() {
  const res = _v19OrigRecalc();
  const qTot = billParts.filter(p => !v20IsBlankPart(p)).reduce((s, p) => s + (Number(p.qty) || 0), 0);
  const elQ = document.getElementById('v19PartsQtyTot');
  const elP = document.getElementById('v19PartsAmtTot');
  const elL = document.getElementById('v19LabAmtTot');
  if (elQ) elQ.textContent = Number.isInteger(qTot) ? String(qTot) : qTot.toFixed(1);
  if (elP) elP.textContent = fmt(res.pSub);
  if (elL) elL.textContent = fmt(res.lSub);
  syncV19PayModePills();
  return res;
};

renderBillLines = function() {
  v20EnsureTrailingBlankRows();

  document.getElementById('bPartsList').innerHTML = `<div class="v19-tbl-wrap"><table class="v19-tbl v20-parts-tbl">
    <thead><tr>
      <th style="text-align:center;width:34px;">#</th>
      <th>Item</th>
      <th style="text-align:right;width:74px;">Qty</th>
      <th style="width:74px;">Unit</th>
      <th style="text-align:right;width:108px;">Price / Unit</th>
      <th style="text-align:center;width:128px;">Discount</th>
      <th style="text-align:right;width:110px;">Amount</th>
      <th style="text-align:center;width:92px;">Order</th>
    </tr></thead>
    <tbody id="v20PartsTbody">${billParts.map((p, i) => v20BuildPartRowHTML(p, i)).join('')}</tbody>
    <tfoot><tr class="v19-tfoot">
      <td colspan="2"><button type="button" class="v19-addrow-btn" onclick="addBlankPartRowV19()">+ ADD ROW</button></td>
      <td id="v19PartsQtyTot" style="text-align:right;color:#111827;">0</td>
      <td colspan="3" style="text-align:right;color:#64748b;font-size:11.5px;">PARTS TOTAL</td>
      <td id="v19PartsAmtTot" class="v19-amt">₹0</td>
      <td></td>
    </tr></tfoot>
  </table></div>`;

  document.getElementById('bLabList').innerHTML = `<div class="v19-tbl-wrap"><table class="v19-tbl v20-lab-tbl">
    <thead><tr>
      <th style="text-align:center;width:34px;">#</th>
      <th>Service / Labour</th>
      <th style="text-align:right;width:120px;">Charge (₹)</th>
      <th style="text-align:center;width:136px;">Discount</th>
      <th style="text-align:right;width:110px;">Amount</th>
      <th style="text-align:center;width:92px;">Order</th>
    </tr></thead>
    <tbody id="v20LabTbody">${billLabour.map((l, i) => v20BuildLabRowHTML(l, i)).join('')}</tbody>
    <tfoot><tr class="v19-tfoot">
      <td colspan="2"><button type="button" class="v19-addrow-btn" onclick="addBlankLabRowV19()">+ ADD ROW</button></td>
      <td colspan="2" style="text-align:right;color:#64748b;font-size:11.5px;">LABOUR TOTAL</td>
      <td id="v19LabAmtTot" class="v19-amt">₹0</td>
      <td></td>
    </tr></tfoot>
  </table></div>`;

  recalcBill();
};

const _v19OrigSaveBill = saveBill;
saveBill = function(action) {
  v20CloseAc();
  billParts = billParts.filter(p => !v20IsBlankPart(p));
  billLabour = billLabour.filter(l => !v20IsBlankLab(l));
  return _v19OrigSaveBill(action);
};

function initV19Workspace() {
  injectV19Styles();
  buildV19BillWorkspace();
  initContactPickerUI();
  const lockH2 = document.querySelector('#lockScreen h2');
  if (lockH2) {
    lockH2.innerHTML = 'Workshop Pro <span style="font-size:11px;font-weight:700;color:#64748b;vertical-align:middle;">v21</span>';
  }
}

// =========================================================================
// WORKSHOP PRO v22 — BACK/CLOSE GUARD, BULK PARTY & BILLS IMPORT, PWA ICON
// =========================================================================
let _v22GuardArmed = false;
let _v22AllowExit = false;

function v22EnsureConfirmModal() {
  if (document.getElementById('v22ConfirmModal')) return;
  const div = document.createElement('div');
  div.id = 'v22ConfirmModal';
  div.className = 'modal-bg hidden';
  div.style.zIndex = '250';
  div.innerHTML = `<div class="modal modal-sm" style="margin-top:16vh;">
    <div class="modal-hdr">
      <h3 id="v22CmTitle">Confirm</h3>
      <button type="button" class="btn btn-out btn-sm" onclick="closeModal('v22ConfirmModal')">✕</button>
    </div>
    <div id="v22CmMsg" style="font-size:13.5px;color:var(--sub);margin-bottom:16px;line-height:1.5;"></div>
    <div class="row" style="justify-content:flex-end;gap:8px;">
      <button type="button" id="v22CmCancel" class="btn btn-out" onclick="closeModal('v22ConfirmModal')">Stay (Cancel)</button>
      <button type="button" id="v22CmOk" class="btn btn-err">OK</button>
    </div>
  </div>`;
  document.body.appendChild(div);
}

function v22ShowConfirm(title, msg, okText, okCls, onOk) {
  v22EnsureConfirmModal();
  document.getElementById('v22CmTitle').textContent = title;
  document.getElementById('v22CmMsg').textContent = msg;
  const okBtn = document.getElementById('v22CmOk');
  okBtn.textContent = okText || 'OK';
  okBtn.className = 'btn ' + (okCls || 'btn-err');
  okBtn.onclick = () => {
    closeModal('v22ConfirmModal');
    if (typeof onOk === 'function') onOk();
  };
  openModal('v22ConfirmModal');
}

function v22ArmBackGuard() {
  if (!PIN || _v22GuardArmed) return;
  try {
    history.pushState({ wpGuard: 1 }, '', location.href);
    _v22GuardArmed = true;
  } catch (e) {}
}

window.addEventListener('popstate', () => {
  if (!PIN || _v22AllowExit) return;
  try { history.pushState({ wpGuard: 1 }, '', location.href); } catch (e) {}

  const cm = document.getElementById('v22ConfirmModal');
  if (cm && !cm.classList.contains('hidden')) {
    closeModal('v22ConfirmModal');
    return;
  }

  const openModals = Array.from(document.querySelectorAll('.modal-bg')).filter(
    m => m.id !== 'v22ConfirmModal' && !m.classList.contains('hidden')
  );
  if (openModals.length) {
    const top = openModals[openModals.length - 1];
    const formIds = ['billModal', 'jobModal', 'partyModal', 'payModal', 'supModal', 'vehModal'];
    if (formIds.includes(top.id)) {
      v22ShowConfirm(
        'Form Bandh Karvu Chhe?',
        'Save karya vagar back jasho to bharelo data jato rehse.',
        'Close Form',
        'btn-err',
        () => {
          if (typeof v20CloseAc === 'function') v20CloseAc();
          closeModal(top.id);
        }
      );
    } else {
      closeModal(top.id);
    }
    return;
  }

  v22ShowConfirm(
    'Workshop Pro Bandh Karvu Chhe?',
    'Bhul thi Back dabai gayu hoy to Stay par click karo.',
    'Exit App',
    'btn-err',
    () => {
      _v22AllowExit = true;
      history.go(-2);
    }
  );
});

window.addEventListener('beforeunload', e => {
  if (PIN && !_v22AllowExit) {
    e.preventDefault();
    e.returnValue = '';
  }
});

document.addEventListener('pointerdown', () => {
  if (PIN && !_v22GuardArmed) v22ArmBackGuard();
}, { passive: true });

// ==================== EXACT SQUARE PWA ICON GENERATOR (192 & 512) ====================
function v22DownloadSquareIcons() {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const makePng = (size, fname) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, size, size);
      const scale = Math.min(size / img.width, size / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      const a = document.createElement('a');
      a.href = c.toDataURL('image/png');
      a.download = fname;
      a.click();
    };
    makePng(192, 'icon-192.png');
    setTimeout(() => makePng(512, 'icon-512.png'), 400);
    toast('Downloaded icon-192.png & icon-512.png! Upload both to GitHub.');
  };
  img.onerror = () => alert('logo.png load na thayu — check karo ke GitHub ma logo.png upload chhe.');
  img.src = './logo.png?t=' + Date.now();
}

// ==================== BULK PARTY & OLD BILLS CSV IMPORTER ====================
function v22ParseDate(raw) {
  const s = String(raw || '').split(',')[0].trim();
  if (!s) return todayStr();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    let yr = m[3];
    if (yr.length === 2) yr = '20' + yr;
    return yr + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  return todayStr();
}

function v22ParseNum(raw) {
  const s = String(raw || '').replace(/,/g, '').replace(/[^\d.\-]/g, '');
  return Number(s) || 0;
}

function v22ExtractCarNo(text) {
  const m = String(text || '').toUpperCase().match(/\b([A-Z]{2}\s*\d{1,2}\s*[A-Z]{1,3}\s*\d{3,4})\b/);
  return m ? m[1].replace(/\s+/g, '') : '';
}

function v22EnsureImportUI() {
  const impWrap = document.getElementById('m-import');
  if (!impWrap || document.getElementById('v22PartyImpCard')) return;

  const extra = document.createElement('div');
  extra.innerHTML = `
    <div id="v22PartyImpCard" class="card">
      <div class="card-hdr">
        <h3>Bulk Import Parties (Vyapar / Excel CSV)</h3>
        <button type="button" class="btn btn-out btn-sm" onclick="v22SamplePartyCsv()">Sample CSV</button>
      </div>
      <div class="mut" style="margin-bottom:8px;">Vyapar → <b>Reports → All parties → xls</b> export kari Excel ma <b>CSV</b> save kari upload karo. Duplicate naam/number skip thase.</div>
      <input id="csvPartyFile" type="file" accept=".csv" style="margin-bottom:8px;">
      <div class="row" style="gap:14px;margin-bottom:10px;">
        <label class="chk-inline"><input type="checkbox" id="impPartyCars" checked> Auto-detect Car No from Party Name (e.g. GJ05...)</label>
        <label class="chk-inline"><input type="checkbox" id="impPartyBal"> Import Opening Due Balance <span class="mut">(Old Bills import na karta hoy to j tick karo)</span></label>
      </div>
      <div class="row">
        <button type="button" class="btn btn-pri" onclick="importPartiesCSV()">Import Parties CSV</button>
        <span id="csvPartyStatus" class="mut" style="font-weight:700;"></span>
      </div>
    </div>

    <div id="v22BillsImpCard" class="card">
      <div class="card-hdr"><h3>Bulk Import Old Sale Bills (Vyapar Sale CSV)</h3></div>
      <div class="mut" style="margin-bottom:8px;">Vyapar → <b>Reports → Sale → xls</b> export kari Excel ma <b>CSV</b> save karo. Juna bills stock ma thi minus nahi thay ane duplicate Bill No skip thase.</div>
      <div class="grid" style="margin-bottom:8px;">
        <div>
          <label class="lbl">Select Sale CSV File</label>
          <input id="csvBillsFile" type="file" accept=".csv">
        </div>
        <div>
          <label class="lbl">Import Scope (Speed Safe)</label>
          <select id="impBillScope">
            <option value="RECENT_DUE">Last 12 Months + All Unpaid/Due Bills (Recommended)</option>
            <option value="DUE_ONLY">Only Unpaid / Balance Due Bills</option>
            <option value="ALL">All Rows in CSV (Max ~2,500 recommended)</option>
          </select>
        </div>
      </div>
      <div class="row">
        <button type="button" class="btn btn-pri" onclick="importOldBillsCSV()">Import Old Bills CSV</button>
        <span id="csvBillsStatus" class="mut" style="font-weight:700;"></span>
      </div>
    </div>

    <div class="card">
      <div class="card-hdr"><h3>Fix Mobile App Icon (Remove Chrome Badge)</h3></div>
      <div class="mut" style="margin-bottom:9px;">Android ma Chrome nu nanu nisan hatavva exact square <b>icon-192.png</b> ane <b>icon-512.png</b> download kari GitHub par upload karo.</div>
      <button type="button" class="btn btn-ok btn-sm" onclick="v22DownloadSquareIcons()">Download Exact 192 &amp; 512 PNG Icons</button>
    </div>
  `;
  impWrap.appendChild(extra);
}

function v22SamplePartyCsv() {
  downloadCsvV18('Sample_Parties.csv',
    ['Party Name', 'Phone Number', 'Address', 'Car No', 'Receivable Balance'],
    [['RAMESHBHAI PATEL SWIFT GJ05AB1234', '9876543210', 'Varachha, Surat', 'GJ05AB1234', '2500']]
  );
}

async function importPartiesCSV() {
  const f = document.getElementById('csvPartyFile').files[0];
  if (!f) return alert('Pehla Party CSV file select karo.');
  const st = document.getElementById('csvPartyStatus');
  st.textContent = 'Reading CSV...';

  const rows = parseCSV(await f.text());
  if (rows.length < 2) { st.textContent = 'CSV khali chhe.'; return; }

  const h = rows[0].map(x => x.toLowerCase());
  const iName = findCol(h, ['party name', 'customer name', 'name', 'party', 'customer']);
  const iPhone = findCol(h, ['phone', 'mobile', 'contact', 'tel', 'number']);
  const iAddr = findCol(h, ['address', 'billing address', 'city', 'area']);
  const iCar = findCol(h, ['car no', 'vehicle', 'reg no', 'registration']);
  const iRec = findCol(h, ['receivable', 'to receive', 'due', 'balance', 'closing']);
  const wantCars = document.getElementById('impPartyCars').checked;
  const wantBal = document.getElementById('impPartyBal').checked;

  const ops = [];
  const existingPhones = new Set(DB.customers.map(c => cleanPhoneNum(c.phone)).filter(Boolean));
  const existingNames = new Map(DB.customers.map(c => [normPartyKey(c.name), c]));
  const existingCars = new Set(DB.vehicles.map(v => v.carNo.toUpperCase().replace(/\s+/g, '')));
  let added = 0, skipped = 0, carsAdded = 0, duesAdded = 0;
  const baseTs = Date.now();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const nm = (r[iName >= 0 ? iName : 0] || '').trim();
    if (!nm || nm.toLowerCase() === 'total') continue;
    const ph = iPhone >= 0 ? cleanPhoneNum(r[iPhone]) : '';
    const addr = iAddr >= 0 ? (r[iAddr] || '').trim() : '';
    const nk = normPartyKey(nm);

    let custId = '';
    if (existingNames.has(nk)) {
      custId = existingNames.get(nk).id;
      skipped++;
    } else if (ph && existingPhones.has(ph)) {
      const m = DB.customers.find(c => cleanPhoneNum(c.phone) === ph);
      custId = m ? m.id : '';
      skipped++;
    } else {
      custId = 'C' + (baseTs + i);
      const cust = { id: custId, name: nm, phone: ph, address: addr, dob: '' };
      ops.push({ fn: 'saveCustomer', args: [cust] });
      existingNames.set(nk, cust);
      if (ph) existingPhones.add(ph);
      added++;
    }

    if (wantCars && custId) {
      const rawCar = (iCar >= 0 && r[iCar]) ? r[iCar].toUpperCase().replace(/\s+/g, '') : v22ExtractCarNo(nm);
      if (rawCar && !existingCars.has(rawCar)) {
        existingCars.add(rawCar);
        ops.push({
          fn: 'saveVehicle',
          args: [{ carNo: rawCar, customerId: custId, make: '', model: '', segment: detectSegment('', nm), fuelType: 'Petrol', colour: '' }]
        });
        carsAdded++;
      }
    }

    if (wantBal && iRec >= 0 && custId) {
      const rawBalTxt = String(r[iRec] || '');
      const isPayable = /pay|cr/i.test(rawBalTxt);
      const dueAmt = isPayable ? 0 : Math.max(0, v22ParseNum(rawBalTxt));
      const obJobNo = 'OB-' + custId.slice(-5);
      const alreadyHasOb = DB.jobs.some(j => j.jobNo === obJobNo);
      if (dueAmt > 0 && !alreadyHasOb) {
        ops.push({
          fn: 'saveJobOrDoc',
          args: [{
            id: 'JOB_OB_' + (baseTs + i), jobNo: obJobNo, docType: 'SALE', date: todayStr(),
            status: 'DELIVERED', customerId: custId, customerName: nm, customerPhone: ph,
            carNo: '', model: 'Opening Balance', segment: 'B', odometer: 0,
            parts: [{ partId: '', name: 'Opening Due Balance (Vyapar)', qty: 1, unit: 'Job', rate: dueAmt, discVal: 0, discType: 'RS', net: dueAmt }],
            labour: [], partsSub: dueAmt, labourSub: 0, commonDiscType: 'RS', commonDiscVal: 0, commonDiscAmt: 0,
            grandTotal: dueAmt, paidTotal: 0, balance: dueAmt, stockDeducted: 'YES', updatedAt: new Date().toISOString()
          }]
        });
        duesAdded++;
      }
    }
  }

  if (!ops.length) {
    st.textContent = `Badhi parties (${skipped}) already save chhe.`;
    return;
  }

  try {
    for (let i = 0; i < ops.length; i += 25) {
      st.textContent = `Uploading ${i + 1} - ${Math.min(i + 25, ops.length)} of ${ops.length}...`;
      await apiPost({ action: 'batch', pin: PIN, ops: ops.slice(i, i + 25) });
    }
    st.textContent = `Done! Added ${added} parties, ${carsAdded} cars${duesAdded ? ', ' + duesAdded + ' opening dues' : ''} (${skipped} skipped).`;
    DB.settings.lastModified = '0';
    syncNow(false);
  } catch (e) {
    st.textContent = 'Import error: ' + (e.message || e);
  }
}

async function importOldBillsCSV() {
  const f = document.getElementById('csvBillsFile').files[0];
  if (!f) return alert('Pehla Sale Bills CSV file select karo.');
  const st = document.getElementById('csvBillsStatus');
  st.textContent = 'Reading CSV...';

  const rows = parseCSV(await f.text());
  if (rows.length < 2) { st.textContent = 'CSV khali chhe.'; return; }

  const h = rows[0].map(x => x.toLowerCase());
  const iDate = findCol(h, ['date', 'invoice date', 'bill date']);
  const iNo = findCol(h, ['invoice no', 'bill no', 'ref no', 'voucher', 'number']);
  const iParty = findCol(h, ['party name', 'customer', 'party', 'name']);
  const iPhone = findCol(h, ['phone', 'mobile', 'contact']);
  const iCar = findCol(h, ['car no', 'vehicle', 'reg']);
  const iTot = findCol(h, ['total', 'grand total', 'invoice amount', 'sale amount', 'amount']);
  const iRec = findCol(h, ['received', 'paid']);
  const iBal = findCol(h, ['balance', 'due']);
  const iMode = findCol(h, ['payment type', 'payment mode', 'mode', 'pay']);

  const scope = document.getElementById('impBillScope').value;
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  const cutoffIso = cutoff.getFullYear() + '-' + String(cutoff.getMonth() + 1).padStart(2, '0') + '-' + String(cutoff.getDate()).padStart(2, '0');

  const existingNos = new Set(DB.jobs.map(j => String(j.jobNo || '').trim().toLowerCase()).filter(Boolean));
  const ops = [];
  let skippedDup = 0, skippedFilter = 0;
  const baseTs = Date.now();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const party = (r[iParty >= 0 ? iParty : 2] || '').trim();
    if (!party || party.toLowerCase() === 'total') continue;

    const dt = iDate >= 0 ? v22ParseDate(r[iDate]) : todayStr();
    const rawNo = iNo >= 0 ? String(r[iNo] || '').trim() : '';
    const billNo = rawNo ? (/^[a-z]/i.test(rawNo) ? rawNo : ('VY-' + rawNo)) : ('VY-' + (baseTs + i));

    if (existingNos.has(billNo.toLowerCase())) { skippedDup++; continue; }

    const total = Math.max(0, v22ParseNum(iTot >= 0 ? r[iTot] : 0));
    if (total <= 0) continue;

    let paid = iRec >= 0 ? Math.max(0, v22ParseNum(r[iRec])) : -1;
    let bal = iBal >= 0 ? Math.max(0, v22ParseNum(r[iBal])) : -1;
    if (paid < 0 && bal >= 0) paid = Math.max(0, total - bal);
    else if (bal < 0 && paid >= 0) bal = Math.max(0, total - paid);
    else if (paid < 0 && bal < 0) { paid = total; bal = 0; }

    if (scope === 'DUE_ONLY' && bal <= 0) { skippedFilter++; continue; }
    if (scope === 'RECENT_DUE' && dt < cutoffIso && bal <= 0) { skippedFilter++; continue; }

    const ph = iPhone >= 0 ? cleanPhoneNum(r[iPhone]) : '';
    const carNo = (iCar >= 0 && r[iCar]) ? r[iCar].toUpperCase().replace(/\s+/g, '') : v22ExtractCarNo(party);
    const modeRaw = iMode >= 0 ? String(r[iMode] || '').trim() : 'Cash';
    const mode = /cash/i.test(modeRaw) ? 'Cash' : (modeRaw ? 'UPI' : 'Cash');
    const jid = 'JVY' + (baseTs + i);
    const newPays = paid > 0 ? [{ id: 'PAYVY' + (baseTs + i), mode, amount: paid, date: dt }] : [];

    existingNos.add(billNo.toLowerCase());
    ops.push({
      fn: 'saveJobOrDoc',
      args: [{
        id: jid, jobNo: billNo, docType: 'SALE', date: dt, status: 'DELIVERED',
        customerId: '', customerName: party, customerPhone: ph,
        carNo, model: '', segment: detectSegment('', party), odometer: 0,
        parts: [{ partId: '', name: 'Imported Bill Summary (' + billNo + ')', qty: 1, unit: 'Job', rate: total, discVal: 0, discType: 'RS', net: total }],
        labour: [], partsSub: total, labourSub: 0, commonDiscType: 'RS', commonDiscVal: 0, commonDiscAmt: 0,
        grandTotal: total, paidTotal: paid, balance: bal, stockDeducted: 'YES',
        newPayments: newPays, updatedAt: new Date().toISOString()
      }]
    });
  }

  if (!ops.length) {
    st.textContent = `Koi navu bill na malyu (${skippedDup} duplicate, ${skippedFilter} filtered).`;
    return;
  }
  if (ops.length > 2000 && !confirm(ops.length + ' bills import thase — browser storage heavy thai sake chhe. Continue karvu chhe?')) {
    st.textContent = 'Import cancelled.';
    return;
  }

  try {
    for (let i = 0; i < ops.length; i += 20) {
      st.textContent = `Importing bills ${i + 1} - ${Math.min(i + 20, ops.length)} of ${ops.length}...`;
      await apiPost({ action: 'batch', pin: PIN, ops: ops.slice(i, i + 20) });
    }
    st.textContent = `Done! Imported ${ops.length} bills (${skippedDup} duplicate, ${skippedFilter} skipped).`;
    DB.settings.lastModified = '0';
    syncNow(false);
  } catch (e) {
    st.textContent = 'Import error: ' + (e.message || e);
  }
}

const _v22OrigEnterApp = enterApp;
enterApp = function(fromCache) {
  _v22AllowExit = false;
  _v22GuardArmed = false;
  const r = _v22OrigEnterApp(fromCache);
  v22ArmBackGuard();
  v22EnsureImportUI();
  return r;
};

const _v22OrigLockApp = lockApp;
lockApp = function() {
  _v22GuardArmed = false;
  _v22AllowExit = false;
  return _v22OrigLockApp();
};

function initV22() {
  v22EnsureConfirmModal();
  v22EnsureImportUI();
  const lockH2 = document.querySelector('#lockScreen h2');
  if (lockH2) {
    lockH2.innerHTML = 'Workshop Pro <span style="font-size:11px;font-weight:700;color:#64748b;vertical-align:middle;">v22</span>';
  }
}

// ==================== BOOT ====================
document.addEventListener('click', e => {
  if (!e.target.closest('.ac-wrap')) document.querySelectorAll('.ac-list').forEach(x => x.classList.add('hidden'));
  if (!e.target.closest('#v20AcPop') && !(e.target.id && (e.target.id.startsWith('v19PName_') || e.target.id.startsWith('v19LName_')))) {
    v20CloseAc();
  }
});
window.addEventListener('scroll', () => {
  if (_v20AcState.anchor) v20PositionAc(_v20AcState.anchor);
}, true);
window.addEventListener('resize', () => {
  if (_v20AcState.anchor) v20PositionAc(_v20AcState.anchor);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    if (_v20AcState.anchor) v20PositionAc(_v20AcState.anchor);
  });
}

(function boot() {
  initContactPickerUI();
  ensureV18UI();
  initV19Workspace();
  initV22();
  const savedUrl = getApiUrl();
  if (savedUrl) {
    document.getElementById('apiUrlInp').value = savedUrl;
    document.getElementById('apiUrlBox').classList.add('hidden');
  } else {
    document.getElementById('apiUrlBox').classList.remove('hidden');
  }
  try {
    const sp = sessionStorage.getItem('wp7_pin');
    if (sp && savedUrl) doUnlock(sp);
  } catch (e) {}
})();
