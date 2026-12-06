// =========================================================================
// INISIALISASI MULTI-HALAMAN & INJEKSI BURGER NAVIGATION
// =========================================================================
async function initPage(pageName, onReady) {
  applyTheme();
  const mount = document.getElementById('burger-mount');
  if (mount) {
    const res = await fetch('burger.html');
    mount.innerHTML = await res.text();
  }

  // Tandai menu aktif pada sidebar & drawer burger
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
  safeRefreshContextUI();
  if (typeof onReady === 'function') onReady();
}

// Pembungkus aman agar refreshContextUI tidak error jika elemen sticky bar tidak ada di halaman tertentu
function safeRefreshContextUI() {
  const c = getActiveCase();
  const p = c.patient;
  const activeNurse = getActiveNurseInfo();
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

  setText('hdr-patient-name', p.name || 'Pasien Tanpa Nama');
  setText('hdr-asa-badge', p.asa || 'ASA I');
  setText('hdr-rm', `RM: ${p.rm || '-'}`);
  setText('hdr-proc', p.procedure || '-');
  setText('hdr-nurse', activeNurse.name);
  setText('hdr-nurse-id', activeNurse.code);

  const totalLogs = c.vitals.length + c.drugs.length + c.fluids.length + c.events.length + (c.pacuHistory?.length || 0) + (c.handovers?.length || 0);
  setText('desktop-log-badge', totalLogs);

  if (document.getElementById('bar-bp')) {
    refreshContextUI();
  }
}

// Redirect setelah login/logout ke halaman terpisah
const _origSubmitLogin = submitLogin;
submitLogin = async function(e) {
  await _origSubmitLogin(e);
  if (authSession) window.location.href = 'intra-op.html';
};
const _origDoLogout = doLogout;
doLogout = function(notice) {
  _origDoLogout(notice);
  window.location.href = 'login.html';
};