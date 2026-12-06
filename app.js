// =========================================================================
// INTRA-OBS & PACU — CORE APPLICATION STATE & MULTI-PAGE ENGINE
// =========================================================================

const STORAGE_KEY = 'intra_obs_pacu_state_v1';
const AUTH_KEY = 'intra_obs_pacu_auth_v1';
const APIKEY_STORAGE = 'intra_obs_pacu_firebase_apikey';

const DEFAULT_STAFF = [
  { id: 'stf-1', role: 'nurse', code: 'ANEST-001', name: 'Ns. Dimas Surya, S.Kep' },
  { id: 'stf-2', role: 'nurse', code: 'ANEST-002', name: 'Ns. Rina Kartika, S.Kep' },
  { id: 'stf-3', role: 'span', code: 'SPAN-01', name: 'dr. Hendra Wijaya, Sp.An' },
  { id: 'stf-4', role: 'span', code: 'SPAN-02', name: 'dr. Maya Putri, Sp.An-TI' }
];

const SIGNIN_ITEMS = [
  'Identitas & Gelang Pasien',
  'Lokasi & Sisi Operasi',
  'Informed Consent Anestesi',
  'Mesin & Obat Anestesi Siap',
  'Pulse Oximeter Terpasang',
  'Riwayat Alergi Dicek',
  'Risiko Aspirasi / Jalan Napas',
  'Risiko Perdarahan > 500 mL'
];

function createEmptyCase(overrides = {}) {
  const id = 'case-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  return {
    id,
    createdAt: new Date().toISOString(),
    unitCode: 'OK-01',
    patient: {
      name: 'Tn. Budi Santoso',
      rm: '00-48-21-90',
      age: '45 th',
      weight: '68',
      asa: 'ASA II',
      allergy: 'Tidak Ada',
      procedure: 'Laparoskopi Kolesistektomi',
      spanId: 'stf-3',
      surgeon: 'dr. Arif Rahman, Sp.B-KBD',
      nurseId: 'stf-1',
      signIn: {
        'Identitas & Gelang Pasien': true,
        'Lokasi & Sisi Operasi': true,
        'Informed Consent Anestesi': true,
        'Mesin & Obat Anestesi Siap': true,
        'Pulse Oximeter Terpasang': true,
        'Riwayat Alergi Dicek': true
      },
      ...overrides
    },
    tech: {
      type: 'GA - ETT (General Anesthesia)',
      airway: 'ETT No. 7.5 Cuffed, kedalaman 21 cm',
      vent: 'VCV • TV 480 mL • RR 12 • PEEP 5 • Sevoflurane 2%',
      lines: ['IV Line #18G Tangan Kiri (RL)'],
      position: 'Supine, bantalan titik tekan terpasang'
    },
    vitals: [],
    drugs: [],
    fluids: [],
    events: [],
    handovers: [],
    pacu: {
      sbar: { s: '', b: '', a: '', r: '' },
      scale: 'aldrete',
      scores: {},
      history: []
    },
    signature: null
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.cases) && parsed.cases.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Gagal membaca storage, memuat data default:', e);
  }
  const initialCase = createEmptyCase();
  const state = {
    darkMode: true,
    unitCode: 'OK-01',
    firebaseConfig: { apiKey: '', projectId: '', databaseURL: '' },
    lockCfg: { enabled: false, pinHash: '' },
    timer: { running: false, elapsedSec: 0, startedAt: null },
    staff: [...DEFAULT_STAFF],
    cases: [initialCase],
    activeCaseId: initialCase.id
  };
  saveState(state);
  return state;
}

let appState = loadState();
let lockCfg = appState.lockCfg || { enabled: false, pinHash: '' };
let authSession = (() => {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
  } catch {
    return null;
  }
})();
let currentLogFilter = 'all';
let timerIntervalId = null;

function saveState(stateObj = appState) {
  appState = stateObj;
  lockCfg = appState.lockCfg || { enabled: false, pinHash: '' };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {
    console.error('Gagal menyimpan ke localStorage:', e);
  }
}

// =========================================================================
// HELPERS UMUM & AKSES KASUS AKTIF
// =========================================================================
function getActiveCase() {
  let c = appState.cases.find(item => item.id === appState.activeCaseId);
  if (!c) {
    c = appState.cases[0] || createEmptyCase();
    if (!appState.cases.length) appState.cases.push(c);
    appState.activeCaseId = c.id;
    saveState();
  }
  c.vitals = c.vitals || [];
  c.drugs = c.drugs || [];
  c.fluids = c.fluids || [];
  c.events = c.events || [];
  c.handovers = c.handovers || [];
  c.pacu = c.pacu || { sbar: { s: '', b: '', a: '', r: '' }, scale: 'aldrete', scores: {}, history: [] };
  c.pacuHistory = c.pacu.history;
  return c;
}

function getActiveNurseInfo() {
  const c = getActiveCase();
  const nurse = appState.staff.find(s => s.id === c.patient.nurseId) ||
    appState.staff.find(s => s.role === 'nurse') ||
    { name: 'Perawat Anestesi', code: 'ANEST-001' };
  return nurse;
}

function getActiveSpanInfo() {
  const c = getActiveCase();
  return appState.staff.find(s => s.id === c.patient.spanId) ||
    appState.staff.find(s => s.role === 'span') ||
    { name: 'Dokter Sp.An', code: 'SPAN-01' };
}

function nowHHMM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function parseNum(v) {
  if (v === null || v === undefined) return NaN;
  return parseFloat(String(v).replace(',', '.').trim());
}

function calcMAP(sbp, dbp) {
  const s = parseNum(sbp);
  const d = parseNum(dbp);
  if (isNaN(s) || isNaN(d)) return null;
  return Math.round((s + 2 * d) / 3);
}

function calcFluidTotals(c = getActiveCase()) {
  let input = 0, ebl = 0, urine = 0;
  (c.fluids || []).forEach(f => {
    const vol = parseNum(f.vol) || 0;
    if (f.dir === 'IN') input += vol;
    else if (f.dir === 'EBL') ebl += vol;
    else if (f.dir === 'URINE') urine += vol;
  });
  const out = ebl + urine;
  return { input, ebl, urine, out, net: input - out };
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    info: 'bg-slate-900 text-white border-slate-700',
    success: 'bg-teal-600 text-white border-teal-500',
    warn: 'bg-amber-600 text-white border-amber-500',
    error: 'bg-rose-600 text-white border-rose-500'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-3.5 py-2.5 rounded-xl border text-xs font-bold shadow-lg transition-all ${colors[type] || colors.info}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 250);
  }, 2600);
}

// =========================================================================
// TEMA, AUTH, KUNCI PIN & TIMER
// =========================================================================
function applyTheme() {
  const isDark = appState.darkMode !== false;
  document.documentElement.classList.toggle('dark', isDark);
  const txt = document.getElementById('desktop-theme-text');
  if (txt) txt.textContent = isDark ? '☀️ Mode Terang' : '🌙 Mode OK (Gelap)';
}

function toggleDarkMode() {
  appState.darkMode = !appState.darkMode;
  saveState();
  applyTheme();
}

function authApiKey() {
  return localStorage.getItem(APIKEY_STORAGE) || appState.firebaseConfig?.apiKey || '';
}

function toggleLoginPassword() {
  const inp = document.getElementById('login-password');
  const btn = document.getElementById('login-toggle-pw');
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  if (btn) btn.textContent = show ? 'Sembunyikan' : 'Lihat';
}

function showLoginView(view) {
  const vLogin = document.getElementById('login-view-login');
  const vForgot = document.getElementById('login-view-forgot');
  if (vLogin) vLogin.classList.toggle('hidden', view !== 'login');
  if (vForgot) vForgot.classList.toggle('hidden', view !== 'forgot');
}

async function submitLogin(e) {
  if (e) e.preventDefault();
  const email = (document.getElementById('login-email')?.value || '').trim();
  const password = (document.getElementById('login-password')?.value || '').trim();
  const apiKey = (document.getElementById('login-apikey')?.value || '').trim();
  const errEl = document.getElementById('login-error');

  if (apiKey) {
    localStorage.setItem(APIKEY_STORAGE, apiKey);
    appState.firebaseConfig.apiKey = apiKey;
    saveState();
  }

  if (!email || !password) {
    if (errEl) errEl.textContent = 'Email dan password wajib diisi.';
    return;
  }

  if (errEl) errEl.textContent = '';
  authSession = {
    email,
    mode: apiKey ? 'firebase' : 'local',
    loggedInAt: new Date().toISOString()
  };
  localStorage.setItem(AUTH_KEY, JSON.stringify(authSession));
  window.location.href = 'intra-op.html';
}

async function submitForgotPassword(e) {
  if (e) e.preventDefault();
  const email = (document.getElementById('forgot-email')?.value || '').trim();
  const msgEl = document.getElementById('forgot-msg');
  if (!email) {
    if (msgEl) {
      msgEl.className = 'min-h-[1rem] text-xs font-semibold text-rose-400';
      msgEl.textContent = 'Masukkan email akun terlebih dahulu.';
    }
    return;
  }
  if (msgEl) {
    msgEl.className = 'min-h-[1rem] text-xs font-semibold text-teal-400';
    msgEl.textContent = `Permintaan reset untuk ${email} dicatat. Hubungi admin unit jika menggunakan mode lokal.`;
  }
}

function doLogout(notice) {
  authSession = null;
  localStorage.removeItem(AUTH_KEY);
  if (notice) sessionStorage.setItem('login_notice', notice);
  window.location.href = 'index.html';
}

function logoutAccount() {
  doLogout('Anda telah keluar dari sesi.');
}

function updateAuthUI() {
  const emailEl = document.getElementById('sidebar-user-email');
  if (emailEl) emailEl.textContent = authSession?.email || 'Mode Lokal';
}

function updateSyncStatusUI() {
  const badge = document.getElementById('sidebar-unit-badge');
  if (badge) badge.textContent = appState.unitCode || 'OK-01';
}

function formatDuration(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}

function getCurrentElapsedSec() {
  const t = appState.timer || { running: false, elapsedSec: 0, startedAt: null };
  if (!t.running || !t.startedAt) return t.elapsedSec || 0;
  return (t.elapsedSec || 0) + Math.max(0, Math.floor((Date.now() - t.startedAt) / 1000));
}

function updateTimerUI() {
  const sec = getCurrentElapsedSec();
  const full = formatDuration(sec);
  const short = full.slice(0, 5);
  const dTimer = document.getElementById('desktop-anes-timer');
  const mTimer = document.getElementById('mobile-anes-timer');
  const dBtn = document.getElementById('desktop-timer-btn');
  const dStat = document.getElementById('desktop-timer-status');

  if (dTimer) dTimer.textContent = full;
  if (mTimer) mTimer.textContent = short;
  if (dBtn) dBtn.textContent = appState.timer?.running ? 'Jeda' : 'Mulai';
  if (dStat) {
    dStat.textContent = appState.timer?.running ? 'Aktif' : 'Jeda';
    dStat.className = appState.timer?.running
      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
      : 'text-amber-500 font-semibold';
  }
}

function toggleAnesTimer() {
  const t = appState.timer || { running: false, elapsedSec: 0, startedAt: null };
  if (t.running) {
    t.elapsedSec = getCurrentElapsedSec();
    t.running = false;
    t.startedAt = null;
  } else {
    t.running = true;
    t.startedAt = Date.now();
  }
  appState.timer = t;
  saveState();
  updateTimerUI();
}

function lockAppNow() {
  const ov = document.getElementById('app-lock-overlay');
  if (ov) ov.classList.remove('hidden');
}

function attemptUnlock(e) {
  if (e) e.preventDefault();
  const inp = document.getElementById('lock-pin-input');
  const err = document.getElementById('lock-pin-error');
  if (!inp) return;
  if (btoa(inp.value) === lockCfg.pinHash || inp.value === lockCfg.pinHash) {
    const ov = document.getElementById('app-lock-overlay');
    if (ov) ov.classList.add('hidden');
    inp.value = '';
    if (err) err.textContent = '';
  } else if (err) {
    err.textContent = 'PIN salah.';
  }
}

// =========================================================================
// INISIALISASI HALAMAN & REFRESH UI KONTEKS
// =========================================================================
async function initPage(pageName, onReady) {
  applyTheme();

  const mount = document.getElementById('burger-mount');
  if (mount) {
    try {
      const res = await fetch('burger.html');
      if (res.ok) mount.innerHTML = await res.text();
    } catch (e) {
      console.warn('Gagal memuat burger.html:', e);
    }
  }

  document.querySelectorAll('.nav-link-desktop').forEach(a => {
    const active = a.dataset.page === pageName;
    a.className = active
      ? 'nav-link-desktop flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-bold bg-teal-600 text-white shadow-sm'
      : 'nav-link-desktop flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800';
  });

  document.querySelectorAll('.nav-link-mobile').forEach(a => {
    const active = a.dataset.page === pageName;
    a.className = active
      ? 'nav-link-mobile block px-3 py-2.5 rounded-xl text-xs font-extrabold bg-teal-600 text-white'
      : 'nav-link-mobile block px-3 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800';
  });

  if (lockCfg.enabled && lockCfg.pinHash) lockAppNow();
  updateAuthUI();
  updateTimerUI();
  updateSyncStatusUI();
  renderDrawerCasesList();
  safeRefreshContextUI();

  if (timerIntervalId) clearInterval(timerIntervalId);
  timerIntervalId = setInterval(updateTimerUI, 1000);

  if (typeof onReady === 'function') onReady();
}

function safeRefreshContextUI() {
  const c = getActiveCase();
  const p = c.patient || {};
  const activeNurse = getActiveNurseInfo();
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText('hdr-patient-name', p.name || 'Pasien Tanpa Nama');
  setText('hdr-asa-badge', p.asa || 'ASA I');
  setText('hdr-rm', `RM: ${p.rm || '-'}`);
  setText('hdr-proc', p.procedure || '-');
  setText('hdr-nurse', activeNurse.name);
  setText('hdr-nurse-id', activeNurse.code);

  const allergyBadge = document.getElementById('hdr-allergy-badge');
  if (allergyBadge) {
    const hasAllergy = p.allergy && !['-', 'tidak ada', 'nihil', 'none'].includes(p.allergy.trim().toLowerCase());
    allergyBadge.classList.toggle('hidden', !hasAllergy);
    if (hasAllergy) allergyBadge.textContent = `ALERGI: ${p.allergy}`;
  }

  const totalLogs =
    c.vitals.length +
    c.drugs.length +
    c.fluids.length +
    c.events.length +
    (c.pacu?.history?.length || 0) +
    (c.handovers?.length || 0);
  setText('desktop-log-badge', totalLogs);

  if (document.getElementById('bar-bp') || document.getElementById('card-bp')) {
    refreshContextUI();
  }
}

function refreshContextUI() {
  const c = getActiveCase();
  const lastV = c.vitals[c.vitals.length - 1];
  const fluids = calcFluidTotals(c);
  const netStr = (fluids.net >= 0 ? '+' : '') + fluids.net;
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  if (lastV) {
    const map = calcMAP(lastV.sbp, lastV.dbp);
    setText('bar-bp', `${lastV.sbp}/${lastV.dbp}`);
    setText('bar-map', map !== null ? `(${map})` : '(-)');
    setText('bar-hr', lastV.hr || '-');
    setText('bar-spo2', lastV.spo2 ? `${lastV.spo2}%` : '-');
    setText('bar-etco2', lastV.etco2 || '-');
    setText('bar-temp', lastV.temp ? `${lastV.temp}°C` : '-');
    setText('bar-last-time', lastV.time || '--:--');

    setText('card-bp', `${lastV.sbp}/${lastV.dbp}`);
    setText('card-map', map !== null ? map : '-');
    setText('card-hr', lastV.hr || '-');
    setText('card-spo2', lastV.spo2 ? `${lastV.spo2}%` : '-');
    setText('card-etco2', lastV.etco2 || '-');
    setText('card-temp', lastV.temp ? `${lastV.temp}°C` : '-');
  } else {
    ['bar-bp', 'bar-hr', 'bar-spo2', 'bar-etco2', 'bar-temp', 'card-bp', 'card-map', 'card-hr', 'card-spo2', 'card-etco2', 'card-temp'].forEach(id => setText(id, '-'));
    setText('bar-map', '(-)');
    setText('bar-last-time', '--:--');
  }

  setText('bar-net-fluid', `${netStr} mL`);
  setText('card-net-fluid', netStr);
  setText('card-in-fluid', fluids.input);
  setText('card-out-fluid', fluids.out);
}

// =========================================================================
// DRAWER, MODAL & QUICK SHEET (BURGER.HTML)
// =========================================================================
function openDrawer() {
  renderDrawerCasesList();
  document.getElementById('nav-drawer-overlay')?.classList.remove('hidden');
}

function closeDrawer() {
  document.getElementById('nav-drawer-overlay')?.classList.add('hidden');
}

function openModal(title, bodyHtml) {
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = bodyHtml;
  document.getElementById('modal-overlay')?.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-overlay')?.classList.add('hidden');
}

function closeQuickSheet() {
  document.getElementById('bottom-sheet-overlay')?.classList.add('hidden');
}

function openQuickSheet(tab) {
  const overlay = document.getElementById('bottom-sheet-overlay');
  const titleEl = document.getElementById('sheet-title');
  const bodyEl = document.getElementById('sheet-body');
  if (!overlay || !bodyEl) return;

  const now = nowHHMM();
  const titles = { vital: '+ Input Vital Sign', obat: '+ Catat Obat', cairan: '+ Catat Cairan', kejadian: '+ Catat Kejadian' };
  if (titleEl) titleEl.textContent = titles[tab] || 'Input Cepat';

  if (tab === 'vital') {
    bodyEl.innerHTML = `
      <form onsubmit="submitSheetVital(event)" class="space-y-2.5">
        <div class="grid grid-cols-3 gap-2">
          <input type="time" id="sv-time" value="${now}" required class="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
          <input type="text" inputmode="decimal" id="sv-sbp" placeholder="Sistolik" required class="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
          <input type="text" inputmode="decimal" id="sv-dbp" placeholder="Diastolik" required class="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
        </div>
        <div class="grid grid-cols-4 gap-2">
          <input type="text" inputmode="decimal" id="sv-hr" placeholder="HR" required class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
          <input type="text" inputmode="decimal" id="sv-spo2" placeholder="SpO2" required class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
          <input type="text" inputmode="decimal" id="sv-etco2" placeholder="EtCO2" class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
          <input type="text" inputmode="decimal" id="sv-temp" placeholder="Suhu" class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
        </div>
        <input type="text" id="sv-note" placeholder="Catatan..." class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
        <button type="submit" class="w-full py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold">Simpan Vital Sign</button>
      </form>`;
  } else if (tab === 'obat') {
    bodyEl.innerHTML = `
      <form onsubmit="submitSheetDrug(event)" class="space-y-2.5">
        <input type="text" id="sd-name" placeholder="Nama Obat" required class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
        <div class="grid grid-cols-3 gap-2">
          <input type="text" id="sd-dose" placeholder="Dosis" required class="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
          <select id="sd-unit" class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs"><option>mg</option><option>mcg</option><option>gram</option><option>mL</option></select>
          <input type="time" id="sd-time" value="${now}" class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">Simpan Obat</button>
      </form>`;
  } else if (tab === 'cairan') {
    bodyEl.innerHTML = `
      <form onsubmit="submitSheetFluid(event)" class="space-y-2.5">
        <div class="grid grid-cols-3 gap-2">
          <select id="sf-dir" class="px-2 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-bold"><option value="IN">Input (+)</option><option value="EBL">EBL (-)</option><option value="URINE">Urine (-)</option></select>
          <input type="text" id="sf-name" placeholder="Jenis Cairan" required class="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
          <input type="text" inputmode="decimal" id="sf-vol" placeholder="mL" required class="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-sky-600 text-white text-xs font-bold">Simpan Cairan</button>
      </form>`;
  } else {
    bodyEl.innerHTML = `
      <form onsubmit="submitSheetEvent(event)" class="space-y-2.5">
        <input type="time" id="se-time" value="${now}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
        <input type="text" id="se-desc" placeholder="Uraian kejadian klinis..." required class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
        <button type="submit" class="w-full py-2.5 rounded-xl bg-amber-600 text-white text-xs font-bold">Simpan Kejadian</button>
      </form>`;
  }

  overlay.classList.remove('hidden');
}

function renderDrawerCasesList() {
  const container = document.getElementById('drawer-cases-list');
  if (!container) return;
  container.innerHTML = appState.cases.map(item => {
    const active = item.id === appState.activeCaseId;
    return `<button onclick="switchActiveCase('${item.id}'); closeDrawer();" class="w-full text-left p-2 rounded-xl border text-xs ${active ? 'border-teal-500 bg-teal-50/60 dark:bg-teal-950/40 font-bold' : 'border-slate-200 dark:border-slate-800'}">
      <div class="truncate">${item.patient.name || 'Tanpa Nama'}</div>
      <div class="text-[10px] text-slate-400 font-mono">RM: ${item.patient.rm || '-'} • ${item.patient.asa || 'ASA I'}</div>
    </button>`;
  }).join('');
}

function switchActiveCase(caseId) {
  if (!appState.cases.some(c => c.id === caseId)) return;
  appState.activeCaseId = caseId;
  saveState();
  safeRefreshContextUI();
  renderDrawerCasesList();
  if (document.getElementById('inp-pt-name')) populatePhaseForms();
  if (document.getElementById('intra-svg-chart-container')) { renderSvgChart(); renderMiniLog(); }
  if (document.getElementById('pacu-summary-headline')) renderPacuTab();
  if (document.getElementById('audit-timeline-list')) renderAuditTimeline();
  if (document.getElementById('print-sheet')) renderLaporanTab();
  showToast('Pasien aktif diganti', 'info');
}

function openCaseSwitcherModal() {
  const listHtml = appState.cases.map(c => {
    const active = c.id === appState.activeCaseId;
    return `<div class="flex items-center justify-between p-2.5 rounded-xl border ${active ? 'border-teal-500 bg-teal-500/10' : 'border-slate-200 dark:border-slate-800'}">
      <button onclick="switchActiveCase('${c.id}'); closeModal();" class="text-left flex-1">
        <div class="text-xs font-bold">${c.patient.name || 'Tanpa Nama'} <span class="font-mono text-[10px] text-teal-500">(${c.patient.asa})</span></div>
        <div class="text-[11px] text-slate-400">RM: ${c.patient.rm || '-'} • ${c.patient.procedure || '-'}</div>
      </button>
    </div>`;
  }).join('');
  openModal('Pilih Pasien Aktif', `<div class="space-y-2">${listHtml}<a href="input-pasien.html?new=1" class="block text-center py-2 rounded-xl bg-teal-600 text-white text-xs font-bold mt-2">+ Tambah Pasien Baru</a></div>`);
}

function openNewPatientModal() {
  openModal('Tambah Kasus Pasien Baru', `
    <form onsubmit="createNewPatientCase(event)" class="space-y-2.5">
      <input type="text" id="np-name" placeholder="Nama Lengkap Pasien" required class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
      <div class="grid grid-cols-2 gap-2">
        <input type="text" id="np-rm" placeholder="No. Rekam Medis" required class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
        <select id="np-asa" class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-bold"><option>ASA I</option><option selected>ASA II</option><option>ASA III</option><option>ASA IV</option></select>
      </div>
      <input type="text" id="np-proc" placeholder="Rencana Tindakan Pembedahan" required class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
      <button type="submit" class="w-full py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold">Mulai Kasus Baru</button>
    </form>
  `);
}

function createNewPatientCase(e) {
  if (e) e.preventDefault();
  const newCase = createEmptyCase({
    name: document.getElementById('np-name')?.value.trim() || 'Pasien Baru',
    rm: document.getElementById('np-rm')?.value.trim() || '-',
    asa: document.getElementById('np-asa')?.value || 'ASA II',
    procedure: document.getElementById('np-proc')?.value.trim() || '-'
  });
  appState.cases.unshift(newCase);
  appState.activeCaseId = newCase.id;
  saveState();
  closeModal();
  switchActiveCase(newCase.id);
  showToast('Kasus pasien baru dibuat', 'success');
}

function openBarcodeModal() {
  openModal('Scan / Cari No. Rekam Medis', `
    <form onsubmit="searchByRM(event)" class="space-y-2.5">
      <input type="text" id="scan-rm-input" placeholder="Masukkan / Scan No. RM..." required class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
      <button type="submit" class="w-full py-2.5 rounded-xl bg-sky-600 text-white text-xs font-bold">Cari Pasien</button>
    </form>
  `);
}

function searchByRM(e) {
  if (e) e.preventDefault();
  const q = (document.getElementById('scan-rm-input')?.value || '').trim().toLowerCase();
  const found = appState.cases.find(c => (c.patient.rm || '').toLowerCase().includes(q));
  if (found) {
    switchActiveCase(found.id);
    closeModal();
  } else {
    showToast('No. RM tidak ditemukan di daftar kasus', 'warn');
  }
}

function openHandoverModal() {
  const nurses = appState.staff.filter(s => s.role === 'nurse');
  const opts = nurses.map(n => `<option value="${n.id}">${n.code} — ${n.name}</option>`).join('');
  openModal('Operan Perawat Anestesi (Handover ID)', `
    <form onsubmit="submitHandover(event)" class="space-y-2.5">
      <label class="block text-xs font-semibold">Perawat Penerima Operan</label>
      <select id="ho-nurse-id" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">${opts}</select>
      <input type="text" id="ho-note" placeholder="Catatan operan (mis. Akses IV lancar, obat tersisa)..." class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs">
      <button type="submit" class="w-full py-2.5 rounded-xl bg-amber-600 text-white text-xs font-bold">Konfirmasi Operan</button>
    </form>
  `);
}

function submitHandover(e) {
  if (e) e.preventDefault();
  const c = getActiveCase();
  const fromNurse = getActiveNurseInfo();
  const toId = document.getElementById('ho-nurse-id')?.value;
  const toNurse = appState.staff.find(s => s.id === toId) || fromNurse;
  const note = document.getElementById('ho-note')?.value.trim() || 'Serah terima tugas anestesi';

  c.patient.nurseId = toNurse.id;
  c.handovers.push({
    id: 'ho-' + Date.now(),
    time: nowHHMM(),
    from: `${fromNurse.name} (${fromNurse.code})`,
    to: `${toNurse.name} (${toNurse.code})`,
    note
  });
  saveState();
  closeModal();
  safeRefreshContextUI();
  if (document.getElementById('inp-pt-nurse')) populatePhaseForms();
  if (document.getElementById('audit-timeline-list')) renderAuditTimeline();
  showToast(`Operan ke ${toNurse.name} dicatat`, 'success');
}

function openFirebaseConfigModal() {
  openModal('Konfigurasi Unit & Sinkronisasi', `
    <form onsubmit="saveUnitConfig(event)" class="space-y-2.5">
      <div>
        <label class="block text-xs font-semibold mb-1">Kode Kamar Operasi / Unit</label>
        <input type="text" id="cfg-unit-code" value="${appState.unitCode || 'OK-01'}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Firebase Database URL (Opsional)</label>
        <input type="text" id="cfg-fb-url" value="${appState.firebaseConfig?.databaseURL || ''}" placeholder="https://project-id.firebaseio.com" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">Simpan Pengaturan</button>
    </form>
  `);
}

function saveUnitConfig(e) {
  if (e) e.preventDefault();
  appState.unitCode = document.getElementById('cfg-unit-code')?.value.trim() || 'OK-01';
  appState.firebaseConfig.databaseURL = document.getElementById('cfg-fb-url')?.value.trim() || '';
  saveState();
  updateSyncStatusUI();
  closeModal();
  showToast('Pengaturan unit disimpan', 'success');
}

function openLockSettingsModal() {
  openModal('Pengaturan Kunci Layar PIN', `
    <form onsubmit="savePinSettings(event)" class="space-y-2.5">
      <label class="flex items-center gap-2 text-xs font-bold">
        <input type="checkbox" id="cfg-pin-enabled" ${lockCfg.enabled ? 'checked' : ''}> Aktifkan Kunci PIN saat buka halaman
      </label>
      <input type="password" inputmode="numeric" maxlength="6" id="cfg-pin-val" placeholder="Masukkan PIN baru (4-6 digit)" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-ok-elevated text-xs font-mono">
      <button type="submit" class="w-full py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold">Simpan PIN</button>
    </form>
  `);
}

function savePinSettings(e) {
  if (e) e.preventDefault();
  const enabled = Boolean(document.getElementById('cfg-pin-enabled')?.checked);
  const pin = (document.getElementById('cfg-pin-val')?.value || '').trim();
  appState.lockCfg = {
    enabled,
    pinHash: pin ? btoa(pin) : lockCfg.pinHash
  };
  saveState();
  closeModal();
  showToast('Pengaturan PIN diperbarui', 'success');
}

// =========================================================================
// HALAMAN 1: INPUT PASIEN & TEKNIK ANESTESI
// =========================================================================
function populatePhaseForms() {
  const c = getActiveCase();
  const p = c.patient;
  const t = c.tech;

  const spanSel = document.getElementById('inp-pt-span');
  if (spanSel) {
    spanSel.innerHTML = appState.staff
      .filter(s => s.role === 'span')
      .map(s => `<option value="${s.id}">${s.name}</option>`)
      .join('');
    spanSel.value = p.spanId || '';
  }

  const nurseSel = document.getElementById('inp-pt-nurse');
  if (nurseSel) {
    nurseSel.innerHTML = appState.staff
      .filter(s => s.role === 'nurse')
      .map(s => `<option value="${s.id}">${s.name} (${s.code})</option>`)
      .join('');
    nurseSel.value = p.nurseId || '';
  }

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val || '';
  };

  setVal('inp-pt-name', p.name);
  setVal('inp-pt-rm', p.rm);
  setVal('inp-pt-age', p.age);
  setVal('inp-pt-weight', p.weight);
  setVal('inp-pt-asa', p.asa || 'ASA II');
  setVal('inp-pt-allergy', p.allergy);
  setVal('inp-pt-proc', p.procedure);
  setVal('inp-pt-surgeon', p.surgeon);

  setVal('inp-tech-type', t.type);
  setVal('inp-tech-airway', t.airway);
  setVal('inp-tech-vent', t.vent);
  setVal('inp-tech-pos', t.position);

  const grid = document.getElementById('signin-checklist-grid');
  if (grid) {
    grid.innerHTML = SIGNIN_ITEMS.map(item => {
      const checked = Boolean(p.signIn?.[item]);
      return `<label class="flex items-center gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${checked ? 'border-teal-500/60 bg-teal-50/60 dark:bg-teal-950/30 font-semibold' : 'border-slate-200 dark:border-slate-800'}">
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleSignInItem('${item.replace(/'/g, "\\'")}', this.checked)">
        <span>${item}</span>
      </label>`;
    }).join('');
  }

  renderTechLines();
}

function toggleSignInItem(label, checked) {
  const c = getActiveCase();
  c.patient.signIn = c.patient.signIn || {};
  c.patient.signIn[label] = checked;
  saveState();
  populatePhaseForms();
}

function syncPatientForm() {
  const c = getActiveCase();
  const getVal = id => document.getElementById(id)?.value ?? '';
  c.patient.name = getVal('inp-pt-name');
  c.patient.rm = getVal('inp-pt-rm');
  c.patient.age = getVal('inp-pt-age');
  c.patient.weight = getVal('inp-pt-weight');
  c.patient.asa = getVal('inp-pt-asa');
  c.patient.allergy = getVal('inp-pt-allergy');
  c.patient.procedure = getVal('inp-pt-proc');
  c.patient.spanId = getVal('inp-pt-span');
  c.patient.surgeon = getVal('inp-pt-surgeon');
  c.patient.nurseId = getVal('inp-pt-nurse');
  saveState();
  safeRefreshContextUI();
}

function syncTechForm() {
  const c = getActiveCase();
  const getVal = id => document.getElementById(id)?.value ?? '';
  c.tech.type = getVal('inp-tech-type');
  c.tech.airway = getVal('inp-tech-airway');
  c.tech.vent = getVal('inp-tech-vent');
  c.tech.position = getVal('inp-tech-pos');
  saveState();
}

function renderTechLines() {
  const c = getActiveCase();
  const list = document.getElementById('tech-lines-list');
  const count = document.getElementById('tech-lines-count');
  const lines = c.tech.lines || [];
  if (count) count.textContent = `${lines.length} akses terpasang`;
  if (!list) return;
  list.innerHTML = lines.map((line, idx) => `
    <div class="flex gap-2">
      <input type="text" value="${line.replace(/"/g, '&quot;')}" oninput="updateTechLine(${idx}, this.value)" class="flex-1 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-ok-elevated border border-slate-200 dark:border-slate-700 text-xs">
      <button type="button" onclick="removeTechLine(${idx})" class="px-2.5 py-1.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-bold">Hapus</button>
    </div>
  `).join('');
}

function addTechLine() {
  const c = getActiveCase();
  c.tech.lines = c.tech.lines || [];
  c.tech.lines.push('IV Line #20G');
  saveState();
  renderTechLines();
}

function updateTechLine(idx, val) {
  const c = getActiveCase();
  c.tech.lines[idx] = val;
  saveState();
}

function removeTechLine(idx) {
  const c = getActiveCase();
  c.tech.lines.splice(idx, 1);
  saveState();
  renderTechLines();
}

// =========================================================================
// HALAMAN 2: INTRA-OP MONITORING
// =========================================================================
function copyPreviousVitalsToForm() {
  const c = getActiveCase();
  const last = c.vitals[c.vitals.length - 1];
  if (!last) {
    showToast('Belum ada data vital sebelumnya', 'warn');
    return;
  }
  document.getElementById('v-time').value = nowHHMM();
  document.getElementById('v-sbp').value = last.sbp;
  document.getElementById('v-dbp').value = last.dbp;
  document.getElementById('v-hr').value = last.hr;
  document.getElementById('v-spo2').value = last.spo2;
  document.getElementById('v-etco2').value = last.etco2 || '';
  document.getElementById('v-temp').value = last.temp || '';
}

function recordVital(data) {
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  c.vitals.push({
    id: 'v-' + Date.now(),
    time: data.time || nowHHMM(),
    sbp: data.sbp,
    dbp: data.dbp,
    hr: data.hr,
    spo2: data.spo2,
    etco2: data.etco2 || '',
    temp: data.temp || '',
    note: data.note || '',
    by: nurse.code
  });
  c.vitals.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  saveState();
  safeRefreshContextUI();
  renderSvgChart();
  renderMiniLog();
  showToast('Tanda vital tersimpan', 'success');
}

function submitInlineVital(e) {
  e.preventDefault();
  recordVital({
    time: document.getElementById('v-time').value,
    sbp: document.getElementById('v-sbp').value.trim(),
    dbp: document.getElementById('v-dbp').value.trim(),
    hr: document.getElementById('v-hr').value.trim(),
    spo2: document.getElementById('v-spo2').value.trim(),
    etco2: document.getElementById('v-etco2').value.trim(),
    temp: document.getElementById('v-temp').value.trim(),
    note: document.getElementById('v-note').value.trim()
  });
  document.getElementById('v-note').value = '';
  document.getElementById('v-time').value = nowHHMM();
}

function submitSheetVital(e) {
  e.preventDefault();
  recordVital({
    time: document.getElementById('sv-time').value,
    sbp: document.getElementById('sv-sbp').value.trim(),
    dbp: document.getElementById('sv-dbp').value.trim(),
    hr: document.getElementById('sv-hr').value.trim(),
    spo2: document.getElementById('sv-spo2').value.trim(),
    etco2: document.getElementById('sv-etco2').value.trim(),
    temp: document.getElementById('sv-temp').value.trim(),
    note: document.getElementById('sv-note').value.trim()
  });
  closeQuickSheet();
}

function switchQuickEntryTab(tab) {
  document.querySelectorAll('.qentry-tab').forEach(btn => {
    const active = btn.dataset.qtab === tab;
    btn.className = active
      ? 'qentry-tab flex-1 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-800 text-teal-600 dark:text-teal-300 shadow-xs'
      : 'qentry-tab flex-1 py-1.5 rounded-lg text-xs font-bold text-slate-500';
  });
  document.querySelectorAll('.qentry-form').forEach(f => f.classList.add('hidden'));
  document.getElementById(`qform-${tab}`)?.classList.remove('hidden');
}

function fillDrugPreset(name, dose, unit, route) {
  document.getElementById('d-name').value = name;
  document.getElementById('d-dose').value = dose;
  document.getElementById('d-unit').value = unit;
  document.getElementById('d-route').value = route;
  document.getElementById('d-time').value = nowHHMM();
}

function recordDrug(data) {
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  c.drugs.push({
    id: 'd-' + Date.now(),
    time: data.time || nowHHMM(),
    name: data.name,
    dose: data.dose,
    unit: data.unit || 'mg',
    route: data.route || 'IV Bolus',
    by: nurse.code
  });
  saveState();
  safeRefreshContextUI();
  renderMiniLog();
  showToast(`Obat ${data.name} dicatat`, 'success');
}

function submitInlineDrug(e) {
  e.preventDefault();
  recordDrug({
    name: document.getElementById('d-name').value.trim(),
    dose: document.getElementById('d-dose').value.trim(),
    unit: document.getElementById('d-unit').value,
    route: document.getElementById('d-route').value,
    time: document.getElementById('d-time').value
  });
  document.getElementById('d-name').value = '';
  document.getElementById('d-dose').value = '';
}

function submitSheetDrug(e) {
  e.preventDefault();
  recordDrug({
    name: document.getElementById('sd-name').value.trim(),
    dose: document.getElementById('sd-dose').value.trim(),
    unit: document.getElementById('sd-unit').value,
    time: document.getElementById('sd-time').value
  });
  closeQuickSheet();
}

function fillFluidPreset(dir, name, vol) {
  document.getElementById('f-dir').value = dir;
  document.getElementById('f-name').value = name;
  document.getElementById('f-vol').value = vol;
  document.getElementById('f-time').value = nowHHMM();
}

function recordFluid(data) {
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  c.fluids.push({
    id: 'f-' + Date.now(),
    time: data.time || nowHHMM(),
    dir: data.dir,
    name: data.name,
    vol: parseNum(data.vol) || 0,
    by: nurse.code
  });
  saveState();
  safeRefreshContextUI();
  renderMiniLog();
  showToast(`Cairan ${data.name} dicatat`, 'success');
}

function submitInlineFluid(e) {
  e.preventDefault();
  recordFluid({
    dir: document.getElementById('f-dir').value,
    name: document.getElementById('f-name').value.trim(),
    vol: document.getElementById('f-vol').value,
    time: document.getElementById('f-time').value
  });
  document.getElementById('f-name').value = '';
  document.getElementById('f-vol').value = '';
}

function submitSheetFluid(e) {
  e.preventDefault();
  recordFluid({
    dir: document.getElementById('sf-dir').value,
    name: document.getElementById('sf-name').value.trim(),
    vol: document.getElementById('sf-vol').value,
    time: nowHHMM()
  });
  closeQuickSheet();
}

function fillEventPreset(desc) {
  document.getElementById('e-desc').value = desc;
  document.getElementById('e-time').value = nowHHMM();
}

function recordEvent(data) {
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  c.events.push({
    id: 'e-' + Date.now(),
    time: data.time || nowHHMM(),
    desc: data.desc,
    by: nurse.code
  });
  saveState();
  safeRefreshContextUI();
  renderMiniLog();
  showToast('Kejadian klinis dicatat', 'success');
}

function submitInlineEvent(e) {
  e.preventDefault();
  recordEvent({
    time: document.getElementById('e-time').value,
    desc: document.getElementById('e-desc').value.trim()
  });
  document.getElementById('e-desc').value = '';
}

function submitSheetEvent(e) {
  e.preventDefault();
  recordEvent({
    time: document.getElementById('se-time').value,
    desc: document.getElementById('se-desc').value.trim()
  });
  closeQuickSheet();
}

function renderSvgChart() {
  const container = document.getElementById('intra-svg-chart-container');
  if (!container) return;
  const c = getActiveCase();
  const vitals = c.vitals || [];

  if (!vitals.length) {
    container.innerHTML = `<div class="h-44 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">Belum ada data tanda vital. Tambahkan entri pertama di panel kiri.</div>`;
    return;
  }

  const w = Math.max(520, vitals.length * 70);
  const h = 200;
  const padL = 36, padR = 20, padT = 18, padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = 200;

  const xAt = idx => padL + (vitals.length === 1 ? plotW / 2 : (idx / (vitals.length - 1)) * plotW);
  const yAt = val => padT + plotH - (Math.min(maxVal, Math.max(0, parseNum(val) || 0)) / maxVal) * plotH;

  let gridLines = '';
  [40, 80, 120, 160, 200].forEach(v => {
    const y = yAt(v);
    gridLines += `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(148,163,184,0.2)" stroke-dasharray="3,3"/>
      <text x="4" y="${y + 3}" fill="#94a3b8" font-size="9" font-family="monospace">${v}</text>`;
  });

  const hrPts = vitals.map((v, i) => `${xAt(i)},${yAt(v.hr)}`).join(' ');
  const spo2Pts = vitals.map((v, i) => `${xAt(i)},${yAt(v.spo2)}`).join(' ');

  let markers = '';
  vitals.forEach((v, i) => {
    const x = xAt(i);
    const yS = yAt(v.sbp);
    const yD = yAt(v.dbp);
    markers += `
      <line x1="${x}" y1="${yS}" x2="${x}" y2="${yD}" stroke="#f43f5e" stroke-width="1.5"/>
      <polygon points="${x - 4},${yS - 4} ${x + 4},${yS - 4} ${x},${yS + 2}" fill="#f43f5e"/>
      <polygon points="${x - 4},${yD + 4} ${x + 4},${yD + 4} ${x},${yD - 2}" fill="#f43f5e"/>
      <circle cx="${x}" cy="${yAt(v.hr)}" r="3.5" fill="#10b981"/>
      <circle cx="${x}" cy="${yAt(v.spo2)}" r="3" fill="#0ea5e9"/>
      <text x="${x}" y="${h - 8}" text-anchor="middle" fill="#94a3b8" font-size="9" font-family="monospace">${v.time}</text>
    `;
  });

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" class="w-full min-w-[480px] h-52">
      ${gridLines}
      <polyline fill="none" stroke="#10b981" stroke-width="2" points="${hrPts}"/>
      <polyline fill="none" stroke="#0ea5e9" stroke-width="1.5" stroke-dasharray="4,2" points="${spo2Pts}"/>
      ${markers}
    </svg>
    <div class="flex flex-wrap gap-4 text-[11px] text-slate-500 mt-1">
      <span><strong class="text-rose-500">▼/▲</strong> Sistolik / Diastolik</span>
      <span><strong class="text-emerald-500">●</strong> Nadi (HR)</span>
      <span><strong class="text-sky-500">●</strong> SpO₂ (%)</span>
    </div>
  `;
}

function buildUnifiedLogs(c = getActiveCase()) {
  const items = [];
  c.vitals.forEach(v => items.push({
    type: 'vital', badge: 'Vital', color: 'text-rose-500',
    time: v.time, title: `TD ${v.sbp}/${v.dbp} (MAP ${calcMAP(v.sbp, v.dbp) ?? '-'}) • HR ${v.hr} • SpO₂ ${v.spo2}%`,
    detail: v.note || `EtCO₂: ${v.etco2 || '-'} • Suhu: ${v.temp || '-'}`, by: v.by
  }));
  c.drugs.forEach(d => items.push({
    type: 'obat', badge: 'Obat', color: 'text-indigo-500',
    time: d.time, title: `${d.name} ${d.dose} ${d.unit}`, detail: d.route, by: d.by
  }));
  c.fluids.forEach(f => items.push({
    type: 'cairan', badge: 'Cairan', color: 'text-sky-500',
    time: f.time, title: `[${f.dir}] ${f.name} — ${f.vol} mL`, detail: f.dir === 'IN' ? 'Input' : 'Output', by: f.by
  }));
  c.events.forEach(e => items.push({
    type: 'kejadian', badge: 'Kejadian', color: 'text-amber-500',
    time: e.time, title: e.desc, detail: 'Catatan Klinis', by: e.by
  }));
  (c.pacu?.history || []).forEach(p => items.push({
    type: 'pacu', badge: 'PACU', color: 'text-teal-500',
    time: p.time, title: `${p.scaleLabel}: Skor ${p.score}/${p.max}`, detail: p.status, by: p.by
  }));
  (c.handovers || []).forEach(h => items.push({
    type: 'operan', badge: 'Operan', color: 'text-purple-500',
    time: h.time, title: `Operan ke ${h.to}`, detail: h.note, by: h.from
  }));
  return items.sort((a, b) => (b.time || '').localeCompare(a.time || ''));
}

function renderMiniLog() {
  const container = document.getElementById('intra-mini-log');
  if (!container) return;
  const logs = buildUnifiedLogs().slice(0, 6);
  if (!logs.length) {
    container.innerHTML = `<div class="py-6 text-center text-xs text-slate-400">Belum ada aktivitas tercatat.</div>`;
    return;
  }
  container.innerHTML = logs.map(l => `
    <div class="py-2 flex items-center justify-between gap-2 text-xs">
      <div class="min-w-0">
        <span class="font-mono text-[11px] text-slate-400 mr-1.5">${l.time}</span>
        <span class="font-bold ${l.color} mr-1.5">[${l.badge}]</span>
        <span class="font-semibold">${l.title}</span>
      </div>
      <span class="text-[10px] font-mono text-slate-400 shrink-0">${l.by || '-'}</span>
    </div>
  `).join('');
}

// =========================================================================
// HALAMAN 3: PACU (SBAR & SKOR PEMULIHAN)
// =========================================================================
const PACU_SCALES = {
  aldrete: {
    label: 'Modified Aldrete Score',
    max: 10,
    passScore: 9,
    criteria: [
      { key: 'act', name: 'Aktivitas Motorik', opts: [[2, 'Gerak 4 ekstremitas'], [1, 'Gerak 2 ekstremitas'], [0, 'Tidak ada gerakan']] },
      { key: 'resp', name: 'Respirasi', opts: [[2, 'Napas dalam & batuk bebas'], [1, 'Dispnea / napas dangkal'], [0, 'Apnea']] },
      { key: 'circ', name: 'Sirkulasi (TD)', opts: [[2, 'TD ±20% pra-anestesi'], [1, 'TD ±20–50% pra-anestesi'], [0, 'TD ±50% pra-anestesi']] },
      { key: 'cons', name: 'Kesadaran', opts: [[2, 'Sadar penuh'], [1, 'Bangun bila dipanggil'], [0, 'Tidak merespons']] },
      { key: 'spo2', name: 'Saturasi O₂', opts: [[2, 'SpO₂ > 92% udara ruang'], [1, 'Perlu O₂ agar SpO₂ > 90%'], [0, 'SpO₂ < 90% dengan O₂']] }
    ]
  },
  steward: {
    label: 'Steward Score (Pediatrik)',
    max: 6,
    passScore: 5,
    criteria: [
      { key: 'cons', name: 'Kesadaran', opts: [[2, 'Bangun / menangis'], [1, 'Berespons terhadap rangsang'], [0, 'Tidak merespons']] },
      { key: 'air', name: 'Jalan Napas', opts: [[2, 'Batuk / menangis kuat'], [1, 'Pertahankan jalan napas baik'], [0, 'Perlu bantuan jalan napas']] },
      { key: 'mov', name: 'Gerakan', opts: [[2, 'Gerak bertujuan'], [1, 'Gerak tanpa tujuan'], [0, 'Tidak bergerak']] }
    ]
  },
  bromage: {
    label: 'Bromage Score (Spinal/Epidural)',
    max: 3,
    passScore: 0,
    inverse: true,
    criteria: [
      { key: 'block', name: 'Derajat Blok Motorik', opts: [[0, '0 — Gerak penuh tungkai & kaki (Siap Pindah)'], [1, '1 — Hanya mampu fleksi lutut'], [2, '2 — Hanya mampu gerak pergelangan kaki'], [3, '3 — Tidak mampu gerak kaki/lutut']] }
    ]
  }
};

function renderPacuTab() {
  const c = getActiveCase();
  const lastV = c.vitals[c.vitals.length - 1];
  const fluids = calcFluidTotals(c);

  const headEl = document.getElementById('pacu-summary-headline');
  const vitEl = document.getElementById('pacu-summary-vitals');
  if (headEl) headEl.textContent = `${c.patient.name} (${c.patient.asa}) — ${c.patient.procedure} • ${c.tech.type}`;
  if (vitEl) {
    vitEl.textContent = lastV
      ? `Vital Terakhir (${lastV.time}): TD ${lastV.sbp}/${lastV.dbp}, HR ${lastV.hr}, SpO₂ ${lastV.spo2}% • Net Cairan: ${fluids.net >= 0 ? '+' : ''}${fluids.net} mL`
      : `Belum ada data vital intra-op • Net Cairan: ${fluids.net >= 0 ? '+' : ''}${fluids.net} mL`;
  }

  const sbar = c.pacu?.sbar || {};
  ['s', 'b', 'a', 'r'].forEach(k => {
    const el = document.getElementById(`sbar-${k}`);
    if (el) el.value = sbar[k] || '';
  });

  const scaleSel = document.getElementById('pacu-scale-select');
  if (scaleSel && c.pacu?.scale) scaleSel.value = c.pacu.scale;

  renderPacuScorer();
  renderPacuHistory();
}

function autoFillSBAR() {
  const c = getActiveCase();
  const lastV = c.vitals[c.vitals.length - 1];
  const fluids = calcFluidTotals(c);
  document.getElementById('sbar-s').value = `Pasien ${c.patient.name} (${c.patient.age || '-'}), pasca ${c.patient.procedure} dengan ${c.tech.type}.`;
  document.getElementById('sbar-b').value = `Status ${c.patient.asa}, Alergi: ${c.patient.allergy || 'Tidak ada'}. Total obat diberikan: ${c.drugs.length} entri.`;
  document.getElementById('sbar-a').value = lastV
    ? `Hemodinamik akhir TD ${lastV.sbp}/${lastV.dbp} mmHg, HR ${lastV.hr} x/mnt, SpO₂ ${lastV.spo2}%. Balance cairan ${fluids.net >= 0 ? '+' : ''}${fluids.net} mL.`
    : `Kondisi stabil pasca tindakan, balance cairan ${fluids.net >= 0 ? '+' : ''}${fluids.net} mL.`;
  document.getElementById('sbar-r').value = 'Observasi TTV tiap 15 menit di PACU, evaluasi nyeri & PONV, nilai skor pemulihan sebelum pindah ruangan.';
  saveSBAR();
  showToast('SBAR terisi otomatis dari data intra-op', 'success');
}

function saveSBAR() {
  const c = getActiveCase();
  c.pacu.sbar = {
    s: document.getElementById('sbar-s')?.value || '',
    b: document.getElementById('sbar-b')?.value || '',
    a: document.getElementById('sbar-a')?.value || '',
    r: document.getElementById('sbar-r')?.value || ''
  };
  saveState();
}

function renderPacuScorer() {
  const c = getActiveCase();
  const scaleKey = document.getElementById('pacu-scale-select')?.value || 'aldrete';
  c.pacu.scale = scaleKey;
  c.pacu.scores = c.pacu.scores || {};
  const cfg = PACU_SCALES[scaleKey];
  const container = document.getElementById('pacu-criteria-container');
  if (!container || !cfg) return;

  container.innerHTML = cfg.criteria.map(crit => {
    const curVal = c.pacu.scores[crit.key] ?? crit.opts[0][0];
    c.pacu.scores[crit.key] = curVal;
    const buttons = crit.opts.map(([val, label]) => {
      const selected = Number(curVal) === Number(val);
      return `<button type="button" onclick="setPacuCriterion('${crit.key}', ${val})" class="text-left px-2.5 py-1.5 rounded-lg text-[11px] border ${selected ? 'border-teal-500 bg-teal-600 text-white font-bold' : 'border-slate-200 dark:border-slate-700'}">${label}</button>`;
    }).join('');
    return `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-ok-elevated space-y-1.5">
      <div class="text-xs font-bold">${crit.name}</div>
      <div class="grid grid-cols-1 gap-1">${buttons}</div>
    </div>`;
  }).join('');

  const total = cfg.criteria.reduce((sum, crit) => sum + Number(c.pacu.scores[crit.key] ?? 0), 0);
  const passed = cfg.inverse ? total === 0 : total >= cfg.passScore;

  const scoreEl = document.getElementById('pacu-current-score');
  const interpEl = document.getElementById('pacu-score-interpretation');
  if (scoreEl) scoreEl.textContent = `${total}/${cfg.max}`;
  if (interpEl) {
    interpEl.textContent = passed ? 'Layak Pindah Ruangan' : 'Lanjutkan Observasi PACU';
    interpEl.className = passed ? 'text-xs font-bold text-emerald-500' : 'text-xs font-bold text-amber-500';
  }
  saveState();
}

function setPacuCriterion(key, val) {
  const c = getActiveCase();
  c.pacu.scores[key] = val;
  saveState();
  renderPacuScorer();
}

function savePacuScoreEntry() {
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  const scaleKey = c.pacu.scale || 'aldrete';
  const cfg = PACU_SCALES[scaleKey];
  const total = cfg.criteria.reduce((sum, crit) => sum + Number(c.pacu.scores[crit.key] ?? 0), 0);
  const passed = cfg.inverse ? total === 0 : total >= cfg.passScore;
  const status = passed ? 'Layak Pindah' : 'Observasi';

  c.pacu.history.unshift({
    id: 'pacu-' + Date.now(),
    time: nowHHMM(),
    scaleLabel: cfg.label,
    score: total,
    max: cfg.max,
    status,
    by: nurse.code
  });
  saveState();
  safeRefreshContextUI();
  renderPacuHistory();
  showToast(`Penilaian PACU (${total}/${cfg.max}) disimpan`, 'success');
}

function renderPacuHistory() {
  const c = getActiveCase();
  const hist = c.pacu?.history || [];
  const list = document.getElementById('pacu-history-list');
  const badge = document.getElementById('pacu-clearance-badge');

  if (badge && hist.length) {
    const latest = hist[0];
    badge.textContent = `${latest.status} (${latest.score}/${latest.max})`;
    badge.className = latest.status === 'Layak Pindah'
      ? 'px-3 py-1.5 rounded-xl text-xs font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
      : 'px-3 py-1.5 rounded-xl text-xs font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';
  }

  if (!list) return;
  if (!hist.length) {
    list.innerHTML = `<div class="p-4 text-center text-xs text-slate-400">Belum ada riwayat skor PACU.</div>`;
    return;
  }
  list.innerHTML = hist.map(h => `
    <div class="px-3 py-2 flex items-center justify-between text-xs">
      <div><span class="font-mono text-slate-400 mr-2">${h.time}</span><strong>${h.scaleLabel}</strong> • Skor <strong>${h.score}/${h.max}</strong></div>
      <span class="px-2 py-0.5 rounded text-[10px] font-bold ${h.status === 'Layak Pindah' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}">${h.status}</span>
    </div>
  `).join('');
}

// =========================================================================
// HALAMAN 4: LOG & AUDIT + EKSPOR CSV
// =========================================================================
function setLogFilter(filter) {
  currentLogFilter = filter;
  renderAuditTimeline();
}

function renderAuditTimeline() {
  const c = getActiveCase();
  const fluids = calcFluidTotals(c);
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText('audit-fluid-in', `${fluids.input} mL`);
  setText('audit-fluid-ebl', `${fluids.ebl} mL`);
  setText('audit-fluid-urine', `${fluids.urine} mL`);
  setText('audit-fluid-net', `${fluids.net >= 0 ? '+' : ''}${fluids.net} mL`);

  document.querySelectorAll('.log-filter-btn').forEach(btn => {
    const active = btn.dataset.lfilter === currentLogFilter;
    btn.className = active
      ? 'log-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-teal-600 text-white'
      : 'log-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-ok-elevated text-slate-500';
  });

  const q = (document.getElementById('log-search-input')?.value || '').trim().toLowerCase();
  const logs = buildUnifiedLogs(c).filter(item => {
    if (currentLogFilter !== 'all' && item.type !== currentLogFilter) return false;
    if (!q) return true;
    return `${item.title} ${item.detail} ${item.by} ${item.time}`.toLowerCase().includes(q);
  });

  const list = document.getElementById('audit-timeline-list');
  if (!list) return;
  if (!logs.length) {
    list.innerHTML = `<div class="py-8 text-center text-xs text-slate-400">Tidak ada entri log yang cocok.</div>`;
    return;
  }

  list.innerHTML = logs.map(l => `
    <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 text-xs">
      <div>
        <div class="flex items-center gap-2">
          <span class="font-mono font-bold text-slate-400">${l.time}</span>
          <span class="font-extrabold uppercase ${l.color}">${l.badge}</span>
          <span class="font-bold">${l.title}</span>
        </div>
        <div class="text-[11px] text-slate-500 mt-0.5">${l.detail}</div>
      </div>
      <span class="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-ok-elevated shrink-0">${l.by || '-'}</span>
    </div>
  `).join('');
}

function exportCaseCSV() {
  const c = getActiveCase();
  const logs = buildUnifiedLogs(c);
  const rows = [['Waktu', 'Kategori', 'Deskripsi', 'Detail', 'Pencatat']];
  logs.forEach(l => rows.push([l.time, l.badge, l.title, l.detail, l.by || '-']));
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Rekap-Anestesi-${(c.patient.rm || 'pasien').replace(/\s+/g, '_')}.csv`;
  a.click();
  showToast('File CSV diunduh', 'success');
}

// =========================================================================
// HALAMAN 5: LAPORAN, TANDA TANGAN & MASTER DATA
// =========================================================================
function switchLaporanSubTab(tab) {
  document.querySelectorAll('.lsub-btn').forEach(btn => {
    const active = btn.dataset.lsub === tab;
    btn.className = active
      ? 'lsub-btn px-4 py-2 rounded-xl text-xs font-bold bg-teal-600 text-white'
      : 'lsub-btn px-4 py-2 rounded-xl text-xs font-bold text-slate-500';
  });
  document.getElementById('laporan-sub-preview')?.classList.toggle('hidden', tab !== 'preview');
  document.getElementById('laporan-sub-master')?.classList.toggle('hidden', tab !== 'master');
  if (tab === 'master') renderMasterDataTab();
}

function renderLaporanTab() {
  switchLaporanSubTab('preview');
  const c = getActiveCase();
  const p = c.patient;
  const nurse = getActiveNurseInfo();
  const span = getActiveSpanInfo();
  const fluids = calcFluidTotals(c);

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText('pr-unit-code', appState.unitCode || 'OK-01');
  setText('pr-date', new Date(c.createdAt).toLocaleDateString('id-ID'));
  setText('pr-rm', `RM: ${p.rm || '-'}`);
  setText('pr-asa', p.asa || 'ASA I');
  setText('pr-name', p.name || '-');
  setText('pr-age-wt', `${p.age || '-'} / ${p.weight || '-'} kg`);
  setText('pr-proc', p.procedure || '-');
  setText('pr-allergy', p.allergy || 'Tidak Ada');
  setText('pr-span', span.name);
  setText('pr-surgeon', p.surgeon || '-');
  setText('pr-nurse', `${nurse.name} (${nurse.code})`);
  setText('pr-tech', c.tech.type || '-');
  setText('pr-sig-span', span.name);
  setText('pr-sig-nurse', `${nurse.name} (${nurse.code})`);

  const tbody = document.getElementById('pr-vitals-tbody');
  if (tbody) {
    tbody.innerHTML = c.vitals.length
      ? c.vitals.map(v => `<tr>
          <td class="p-1.5 border-r border-slate-300 font-mono">${v.time}</td>
          <td class="p-1.5 border-r border-slate-300 font-mono">${v.sbp}/${v.dbp}</td>
          <td class="p-1.5 border-r border-slate-300 font-mono">${calcMAP(v.sbp, v.dbp) ?? '-'}</td>
          <td class="p-1.5 border-r border-slate-300 font-mono">${v.hr}</td>
          <td class="p-1.5 border-r border-slate-300 font-mono">${v.spo2}%</td>
          <td class="p-1.5 border-r border-slate-300 font-mono">${v.etco2 || '-'}</td>
          <td class="p-1.5 border-r border-slate-300 font-mono">${v.temp || '-'}</td>
          <td class="p-1.5">${v.note || '-'} (${v.by || '-'})</td>
        </tr>`).join('')
      : `<tr><td colspan="8" class="p-3 text-center text-slate-400">Belum ada data tanda vital tercatat.</td></tr>`;
  }

  const medsList = document.getElementById('pr-meds-events-list');
  if (medsList) {
    const entries = [
      ...c.drugs.map(d => `<li><strong class="font-mono">${d.time}</strong> [Obat] ${d.name} ${d.dose} ${d.unit} (${d.route})</li>`),
      ...c.events.map(e => `<li><strong class="font-mono">${e.time}</strong> [Kejadian] ${e.desc}</li>`),
      ...(c.handovers || []).map(h => `<li><strong class="font-mono">${h.time}</strong> [Operan] ${h.from} → ${h.to}</li>`)
    ];
    medsList.innerHTML = entries.length ? entries.join('') : `<li class="text-slate-400">Tidak ada catatan medikasi/kejadian.</li>`;
  }

  const balEl = document.getElementById('pr-balance-pacu');
  if (balEl) {
    const latestPacu = c.pacu?.history?.[0];
    balEl.innerHTML = `
      <div>Input Cairan: <strong>${fluids.input} mL</strong> • EBL: <strong>${fluids.ebl} mL</strong> • Urine: <strong>${fluids.urine} mL</strong></div>
      <div>Net Balance: <strong>${fluids.net >= 0 ? '+' : ''}${fluids.net} mL</strong></div>
      <div class="pt-1 border-t border-slate-200">Skor PACU Terakhir: <strong>${latestPacu ? `${latestPacu.scaleLabel} ${latestPacu.score}/${latestPacu.max} (${latestPacu.status})` : 'Belum dinilai'}</strong></div>
    `;
  }

  const compList = document.getElementById('doc-completeness-list');
  if (compList) {
    const checks = [
      ['Identitas & No. RM Pasien', Boolean(p.name && p.rm)],
      ['Serial Vital Sign Intra-Op', c.vitals.length > 0],
      ['Balance Cairan Tercatat', c.fluids.length > 0],
      ['Penilaian Skor PACU', (c.pacu?.history?.length || 0) > 0],
      ['Tanda Tangan Digital', Boolean(c.signature)]
    ];
    compList.innerHTML = checks.map(([label, ok]) => `
      <div class="flex items-center justify-between">
        <span>${label}</span>
        <span class="font-bold ${ok ? 'text-emerald-500' : 'text-amber-500'}">${ok ? '✓ Lengkap' : '• Belum'}</span>
      </div>
    `).join('');
  }

  renderSavedSignature();
}

function initSignatureCanvas() {
  const canvas = document.getElementById('sig-canvas');
  if (!canvas || canvas._sigBound) return;
  canvas._sigBound = true;
  const ctx = canvas.getContext('2d');
  let drawing = false;

  const getPos = e => {
    const rect = canvas.getBoundingClientRect();
    const pt = e.touches ? e.touches[0] : e;
    return {
      x: (pt.clientX - rect.left) * (canvas.width / rect.width),
      y: (pt.clientY - rect.top) * (canvas.height / rect.height)
    };
  };

  const start = e => {
    drawing = true;
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };
  const move = e => {
    if (!drawing) return;
    e.preventDefault();
    const pos = getPos(e);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0d9488';
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };
  const end = () => { drawing = false; };

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  canvas.addEventListener('touchstart', start, { passive: true });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', end);
}

function clearSignatureCanvas() {
  const canvas = document.getElementById('sig-canvas');
  if (!canvas) return;
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

function applyCanvasSignature() {
  const canvas = document.getElementById('sig-canvas');
  if (!canvas) return;
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  c.signature = {
    type: 'canvas',
    dataUrl: canvas.toDataURL('image/png'),
    audit: `TTD Digital • ${nurse.code} • ${new Date().toLocaleString('id-ID')}`
  };
  saveState();
  renderLaporanTab();
  showToast('Tanda tangan diterapkan ke lembar', 'success');
}

function generateBarcodeIdSignature() {
  const c = getActiveCase();
  const nurse = getActiveNurseInfo();
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 12);
  c.signature = {
    type: 'barcode',
    code: `${nurse.code}-${c.patient.rm || 'RM'}-${stamp}`,
    audit: `Verified ID • ${nurse.name} • ${new Date().toLocaleString('id-ID')}`
  };
  saveState();
  renderLaporanTab();
  showToast('Barcode ID TTD dibuat', 'success');
}

function renderSavedSignature() {
  const c = getActiveCase();
  const box = document.getElementById('pr-sig-render');
  const audit = document.getElementById('pr-sig-audit');
  if (!box) return;
  if (!c.signature) {
    box.innerHTML = 'Belum ditandatangani';
    if (audit) audit.textContent = '';
    return;
  }
  if (c.signature.type === 'canvas') {
    box.innerHTML = `<img src="${c.signature.dataUrl}" alt="TTD" class="max-h-14 object-contain">`;
  } else {
    box.innerHTML = `<div class="px-2.5 py-1 border border-slate-900 font-mono font-bold text-[11px] tracking-widest">||||| ${c.signature.code} |||||</div>`;
  }
  if (audit) audit.textContent = c.signature.audit || '';
}

function handlePrintSheet() {
  window.print();
}

function renderMasterDataTab() {
  const casesBox = document.getElementById('master-cases-list');
  if (casesBox) {
    casesBox.innerHTML = appState.cases.map(c => `
      <div class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
        <div class="min-w-0">
          <div class="font-bold truncate">${c.patient.name}</div>
          <div class="text-[10px] text-slate-400 font-mono">RM: ${c.patient.rm} • ${c.patient.asa}</div>
        </div>
        <button onclick="switchActiveCase('${c.id}'); renderLaporanTab();" class="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-bold shrink-0">Buka</button>
      </div>
    `).join('');
  }

  const staffBox = document.getElementById('master-staff-list');
  if (staffBox) {
    staffBox.innerHTML = appState.staff.map(s => `
      <div class="p-2 rounded-xl bg-slate-50 dark:bg-ok-elevated flex items-center justify-between text-xs">
        <div><span class="font-mono font-bold text-teal-500 mr-1.5">${s.code}</span><span>${s.name}</span></div>
        <span class="text-[10px] uppercase text-slate-400">${s.role}</span>
      </div>
    `).join('');
  }
}

function addMasterStaff(e) {
  if (e) e.preventDefault();
  const role = document.getElementById('mst-role')?.value || 'nurse';
  const code = document.getElementById('mst-code')?.value.trim().toUpperCase();
  const name = document.getElementById('mst-name')?.value.trim();
  if (!code || !name) return;
  appState.staff.push({ id: 'stf-' + Date.now(), role, code, name });
  saveState();
  document.getElementById('mst-code').value = '';
  document.getElementById('mst-name').value = '';
  renderMasterDataTab();
  showToast('Staf ditambahkan ke master data', 'success');
}

function resetDemoData() {
  if (!confirm('Reset semua data pasien dan log ke kondisi awal?')) return;
  localStorage.removeItem(STORAGE_KEY);
  appState = loadState();
  window.location.reload();
}
