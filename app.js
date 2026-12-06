// =========================================================================
// INISIALISASI MULTI-HALAMAN & INJEKSI BURGER NAVIGATION
// =========================================================================
async function initPage(pageName, onReady) {
  if (typeof applyTheme === 'function') {
    applyTheme();
  }

  const mount = document.getElementById('burger-mount');
  if (mount) {
    const res = await fetch('burger.html');
    if (res.ok) {
      mount.innerHTML = await res.text();
    }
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

  if (typeof lockCfg !== 'undefined' && lockCfg?.enabled && lockCfg?.pinHash && typeof lockAppNow === 'function') {
    lockAppNow();
  }
  if (typeof updateAuthUI === 'function') updateAuthUI();
  if (typeof updateTimerUI === 'function') updateTimerUI();
  if (typeof updateSyncStatusUI === 'function') updateSyncStatusUI();

  safeRefreshContextUI();

  if (typeof onReady === 'function') {
    onReady();
  }
}

// Pembungkus aman agar refreshContextUI tidak error jika elemen sticky bar tidak ada di halaman tertentu
function safeRefreshContextUI() {
  if (typeof getActiveCase !== 'function' || typeof getActiveNurseInfo !== 'function') return;

  const c = getActiveCase();
  if (!c) return;

  const p = c.patient || {};
  const activeNurse = getActiveNurseInfo() || { name: '-', code: '-' };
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

  const totalLogs =
    (c.vitals?.length || 0) +
    (c.drugs?.length || 0) +
    (c.fluids?.length || 0) +
    (c.events?.length || 0) +
    (c.pacuHistory?.length || 0) +
    (c.handovers?.length || 0);

  setText('desktop-log-badge', totalLogs);

  if (document.getElementById('bar-bp') && typeof refreshContextUI === 'function') {
    refreshContextUI();
  }
}

// Bungkus submitLogin & doLogout dengan guard agar tidak rekursif atau memanggil fungsi yang belum ada
if (typeof window.submitLogin === 'function' && !window.submitLogin._wrappedForRedirect) {
  const _origSubmitLogin = window.submitLogin;
  window.submitLogin = async function(e) {
    await _origSubmitLogin.call(this, e);
    if (typeof window.authSession !== 'undefined' && window.authSession) {
      window.location.href = 'intra-op.html';
    }
  };
  window.submitLogin._wrappedForRedirect = true;
}

if (typeof window.doLogout === 'function' && !window.doLogout._wrappedForRedirect) {
  const _origDoLogout = window.doLogout;
  window.doLogout = function(notice) {
    _origDoLogout.call(this, notice);
    window.location.href = 'index.html';
  };
  window.doLogout._wrappedForRedirect = true;
}
