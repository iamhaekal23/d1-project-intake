// public/js/app.js - Main Router & State Orchestrator Modul D1
import { DashboardView } from './views/dashboard.js';
import { FormView } from './views/form.js';
import { DetailView } from './views/detail.js';
import {
  fetchAuditLogs,
  fetchAuthSession,
  fetchProjectIntakeDetail,
  fetchProjects,
  loginF1Strict
} from './api.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

class AppRouter {
  constructor() {
    this.appContent = document.getElementById('appContent');
    this.modalContainer = document.getElementById('modalContainer');
    this.breadcrumbCurrent = document.getElementById('breadcrumbCurrent');
    this.templates = {};
    this.currentView = null;
    this._toastTimer = null;
    this.auditPage = 1;

    const hasToken = Boolean(localStorage.getItem('token'));
    const savedUser = JSON.parse(localStorage.getItem('user') || 'null');

    this.isAuthenticated = false;
    this.currentUser = hasToken && savedUser ? savedUser : null;
    this.authMode = hasToken
      ? (localStorage.getItem('authMode') || 'F1_LIVE_API')
      : 'ANONYMOUS';
  }

  showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toastMsg');
    if (!toast || !toastMsg) return;

    toastMsg.textContent = message;
    if (isError) {
      toast.className = 'fixed top-16 right-8 bg-rose-900 text-white px-5 py-3 rounded-xl shadow-2xl text-xs font-medium z-50 flex items-center border border-rose-700 transition-all duration-300';
    } else {
      toast.className = 'fixed top-16 right-8 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-2xl text-xs font-medium z-50 flex items-center border border-slate-700 transition-all duration-300';
    }

    toast.classList.remove('hidden');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 4500);
  }

  setActiveNav(activeId) {
    const navIds = ['navProjectIntake', 'navAuditLog'];
    navIds.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (id === activeId) {
        el.className = 'w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-slate-800 text-white font-medium text-xs shadow-sm transition';
      } else {
        el.className = 'w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl text-slate-300 hover:bg-slate-800/70 hover:text-white font-medium text-xs transition';
      }
    });
  }

  updateAuthActionButton(isLoggedIn = this.isAuthenticated) {
    const btn = document.getElementById('btnAuthAction');
    if (!btn) return;

    if (isLoggedIn) {
      btn.innerHTML = '<span>Logout</span>';
      btn.className = 'w-full flex items-center justify-center space-x-1.5 bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-[11px] font-semibold rounded-lg px-2.5 py-2 transition';
    } else {
      btn.innerHTML = '<span>Login</span>';
      btn.className = 'w-full flex items-center justify-center space-x-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold rounded-lg px-2.5 py-2 transition';
    }
  }

  updateAuthModeBadges(authMode = this.authMode) {
    this.authMode = authMode || 'ANONYMOUS';
    if (this.isAuthenticated) {
      localStorage.setItem('authMode', this.authMode);
    }

    const sidebarBadge = document.getElementById('sidebarAuthBadge');
    const topBarBadge = document.getElementById('topBarAuthMode');
    const isF1Live = this.isAuthenticated && this.authMode === 'F1_LIVE_API';

    if (sidebarBadge) {
      if (!this.isAuthenticated) {
        sidebarBadge.textContent = 'Belum Masuk';
        sidebarBadge.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-700/60 text-slate-300 border border-slate-600/60';
      } else if (isF1Live) {
        sidebarBadge.textContent = 'Mode Live';
        sidebarBadge.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      } else {
        sidebarBadge.textContent = 'Mode Lokal';
        sidebarBadge.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40';
      }
    }

    if (topBarBadge) {
      if (!this.isAuthenticated || !this.currentUser) {
        topBarBadge.textContent = 'Belum Masuk · Silakan Login F-1';
        topBarBadge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200';
      } else if (isF1Live) {
        const roleLabel = this.currentUser.peran || 'AM';
        topBarBadge.textContent = `Mode Live · ${roleLabel}`;
        topBarBadge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200';
      } else {
        const roleLabel = this.currentUser.peran || 'AM';
        topBarBadge.textContent = `Mode Lokal · ${roleLabel}`;
        topBarBadge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200';
      }
    }
  }

  async loadComponents() {
    try {
      const [dashHtml, formHtml, detailHtml, modalHtml] = await Promise.all([
        fetch('/components/dashboardView.html').then(r => r.text()),
        fetch('/components/formView.html').then(r => r.text()),
        fetch('/components/detailView.html').then(r => r.text()),
        fetch('/components/clientModal.html').then(r => r.text())
      ]);

      this.templates = {
        dashboard: dashHtml,
        form: formHtml,
        detail: detailHtml
      };

      if (this.modalContainer) {
        this.modalContainer.innerHTML = modalHtml;
      }
    } catch (err) {
      console.error('Gagal memuat template antarmuka:', err);
      this.showToast('Gagal memuat template antarmuka modular', true);
    }
  }

  updateSidebarProfile(user = null) {
    const currentUser = user !== null ? user : this.currentUser;

    const nameEl = document.getElementById('sidebarUserName');
    const roleEl = document.getElementById('sidebarUserRole');
    const avatarEl = document.getElementById('sidebarUserAvatar');

    if (!this.isAuthenticated || !currentUser) {
      if (nameEl) nameEl.textContent = 'Belum Masuk';
      if (roleEl) roleEl.textContent = 'Silakan login layanan F-1';
      if (avatarEl) {
        avatarEl.textContent = '--';
        avatarEl.className = 'w-8 h-8 rounded-lg bg-[#1e293b] text-slate-400 font-bold text-xs flex items-center justify-center border border-slate-700 shrink-0';
      }
      this.updateAuthActionButton(false);
      this.updateAuthModeBadges('ANONYMOUS');
      return;
    }

    if (nameEl) nameEl.textContent = currentUser.namaLengkap || 'Pengguna F-1';
    if (roleEl) {
      roleEl.textContent = currentUser.peran === 'AM'
        ? 'Account Manager'
        : currentUser.peran === 'PM' ? 'Project Manager' : (currentUser.peran || 'Pengguna');
    }

    if (avatarEl && currentUser.namaLengkap) {
      let initials = 'AM';
      if (currentUser.namaLengkap === 'Account Manager') {
        initials = 'AM';
      } else {
        initials = currentUser.namaLengkap
          .split(' ')
          .filter(Boolean)
          .map(n => n[0])
          .slice(0, 2)
          .join('')
          .toUpperCase();
      }
      avatarEl.textContent = initials || '--';
      avatarEl.className = 'w-8 h-8 rounded-lg bg-[#1e293b] text-cyan-400 font-bold text-xs flex items-center justify-center border border-slate-700 shrink-0';
    }

    this.updateAuthActionButton(true);
    this.updateAuthModeBadges(this.authMode);
  }

  // Modal Login F-1 Live (Strict — Tidak Diam-Diam Fallback ke Demo)
  openF1LoginModal() {
    const modal = document.getElementById('f1LoginModal');
    const errBox = document.getElementById('f1LoginError');
    if (errBox) {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    }
  }

  closeF1LoginModal() {
    const modal = document.getElementById('f1LoginModal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  async handleF1LoginSubmit(e) {
    e.preventDefault();
    const usernameInput = document.getElementById('f1EmailOrUsername');
    const passwordInput = document.getElementById('f1Password');
    const errBox = document.getElementById('f1LoginError');
    const submitBtn = document.getElementById('btnSubmitF1Login');

    const emailOrUsername = usernameInput?.value?.trim() || '';
    const password = passwordInput?.value || '';

    if (errBox) {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menghubungi F1...';
    }

    try {
      const authData = await loginF1Strict(emailOrUsername, password);
      localStorage.setItem('token', authData.accessToken || authData.token);

      const cleanName = (authData.user.namaLengkap || emailOrUsername)
        .replace(/\s*\(Demo\)\s*/gi, '')
        .trim();

      const f1User = {
        akunId: authData.user.akunId,
        employeeId: authData.user.employeeId || null,
        namaLengkap: cleanName,
        email: authData.user.email || emailOrUsername,
        peran: authData.user.peran || 'AM',
        roleCode: authData.user.roleCode || authData.user.peran || 'AM'
      };

      this.isAuthenticated = true;
      this.currentUser = f1User;
      this.authMode = authData.authMode || 'F1_LIVE_API';
      localStorage.setItem('user', JSON.stringify(f1User));

      if (passwordInput) passwordInput.value = '';
      this.updateSidebarProfile(f1User);
      this.closeF1LoginModal();

      DashboardView.currentPage = 1;
      if (this.currentView === 'audit') {
        await this.navigateToAuditLogs();
      } else {
        await this.navigateToDashboard();
      }
      this.showToast(`[Mode Live] Login berhasil sebagai ${f1User.namaLengkap} (${f1User.peran})`);
    } catch (err) {
      if (errBox) {
        const cleanMsg = (err.message || '')
          .replace(/\s*\[req-[^\]]+\]/gi, '')
          .trim();

        const isCredentialError = /salah|invalid|credential|unauthorized/i.test(cleanMsg);
        errBox.textContent = isCredentialError
          ? 'Email, username, atau password salah.'
          : (cleanMsg || 'Gagal terhubung ke layanan autentikasi F-1.');
        errBox.classList.remove('hidden');
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Masuk';
      }
    }
  }

  renderLoginRequiredState() {
    this.currentView = 'login-required';
    if (this.breadcrumbCurrent) this.breadcrumbCurrent.textContent = 'Autentikasi layanan';
    if (this.appContent) {
      this.appContent.innerHTML = `
        <div class="max-w-md mx-auto mt-16 bg-white rounded-2xl border border-slate-200 shadow-xs p-6 text-center space-y-4">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm">
            F-1
          </div>
          <div class="space-y-1">
            <h2 class="text-base font-bold text-slate-900">Autentikasi Layanan Diperlukan</h2>
            <p class="text-xs text-slate-500">
              Silakan masuk menggunakan akun layanan F-1 (AM atau PM) untuk mengakses dasbor dan data proyek D-1.
            </p>
          </div>
          <button id="btnPromptF1Login" type="button" class="w-full px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition">
            Masuk dengan Akun F-1
          </button>
        </div>
      `;
      document.getElementById('btnPromptF1Login')?.addEventListener('click', () => {
        this.openF1LoginModal();
      });
    }
  }

  // Inisialisasi sesi awal: verifikasi token sah ke backend, tanpa auto-demo
  async ensureInitialSession() {
    const existingToken = localStorage.getItem('token');
    if (existingToken) {
      try {
        const session = await fetchAuthSession();
        if (session?.authenticated && session?.actor) {
          const actor = session.actor;
          const savedUser = JSON.parse(localStorage.getItem('user') || 'null');
          this.isAuthenticated = true;
          this.authMode = session.authMode || 'F1_LIVE_API';
          this.currentUser = {
            akunId: actor.actorUserId || savedUser?.akunId || '',
            employeeId: actor.employeeId || savedUser?.employeeId || null,
            namaLengkap: actor.actorName || savedUser?.namaLengkap || 'Pengguna F-1',
            email: actor.email || savedUser?.email || '',
            peran: actor.actorRole || savedUser?.peran || 'AM',
            roleCode: actor.rawRoleCode || actor.actorRole || savedUser?.roleCode || 'AM'
          };
          localStorage.setItem('user', JSON.stringify(this.currentUser));
          this.updateSidebarProfile(this.currentUser);
          return true;
        }
      } catch (err) {
        console.warn('[D1] Gagal memeriksa sesi aktif:', err.message);
      }
    }

    // Tidak ada token sah -> kembali ke kondisi netral Belum Masuk
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('authMode');
    this.isAuthenticated = false;
    this.currentUser = null;
    this.authMode = 'ANONYMOUS';
    this.updateSidebarProfile(null);
    this.renderLoginRequiredState();
    this.openF1LoginModal();
    return false;
  }

  async navigateToDashboard() {
    if (!this.isAuthenticated || !this.currentUser) {
      this.renderLoginRequiredState();
      this.openF1LoginModal();
      return;
    }

    this.currentView = 'dashboard';
    this.setActiveNav('navProjectIntake');
    if (this.breadcrumbCurrent) this.breadcrumbCurrent.textContent = 'Dasbor proyek';
    this.appContent.innerHTML = this.templates.dashboard;

    const isPm = this.currentUser.peran === 'PM';
    document.getElementById('draftMetricCard')?.classList.toggle('hidden', isPm);
    document.getElementById('amPmFilter')?.classList.toggle('hidden', isPm);
    document.getElementById('metricsCardGrid')?.classList.toggle('lg:grid-cols-4', !isPm);
    document.getElementById('metricsCardGrid')?.classList.toggle('lg:grid-cols-3', isPm);

    const btnNavCreate = document.getElementById('btnNavCreate');
    if (btnNavCreate) {
      btnNavCreate.classList.toggle('hidden', this.currentUser.peran !== 'AM');
      btnNavCreate.addEventListener('click', () => this.navigateToCreate());
    }

    document.getElementById('btnExportProjects')?.addEventListener('click', async () => {
      try {
        const json = await fetchProjects({
          page: 1,
          limit: 100
        });
        const projects = json.data || json.items || json || [];

        if (!Array.isArray(projects) || projects.length === 0) {
          this.showToast('Tidak ada data proyek untuk diekspor', true);
          return;
        }

        const headers = [
          'Kode Proyek', 'ID Proyek (UUID)', 'Nama Proyek', 'Klien',
          'Account Manager (AM)', 'Project Manager (PM)', 'Estimasi Mulai',
          'Estimasi Selesai', 'Nilai Indikatif (Rp)', 'Status Proyek',
          'Dokumen Lengkap (WI-01)', 'PO Diterima'
        ];

        const rows = projects.map(p => [
          `"${p.canonicalCode || '—'}"`,
          `"${p.projectId || ''}"`,
          `"${(p.projectName || '').replace(/"/g, '""')}"`,
          `"${(p.clientName || p.clientId || '').replace(/"/g, '""')}"`,
          `"${p.amName || 'Account Manager'}"`,
          `"${p.pmName || 'Sandy Walsh'}"`,
          `"${p.startDate || '—'}"`,
          `"${p.targetEndDate || '—'}"`,
          `"${Number(p.indicativeValue || 0)}"`,
          `"${p.status || 'DRAFT'}"`,
          `"${p.documentsComplete ? 'LENGKAP' : 'BELUM'}"`,
          `"${p.poReceived ? 'PO DITERIMA' : 'BELUM ADA PO'}"`
        ]);

        const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const todayStr = new Date().toISOString().slice(0, 10);
        link.setAttribute('href', url);
        link.setAttribute('download', `Daftar_Proyek_Intake_${todayStr}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        this.showToast('Data proyek berhasil diekspor ke CSV');
      } catch (err) {
        console.error('Gagal mengekspor data:', err);
        this.showToast('Terjadi kesalahan saat mengekspor data', true);
      }
    });

    const searchInput = document.getElementById('searchInput');
    const statusFilter = document.getElementById('statusFilter');
    const amPmFilter = document.getElementById('amPmFilter');

    const handleFilter = () => {
      DashboardView.currentPage = 1;
      DashboardView.render(
        (id) => this.navigateToDetail(id),
        (id) => this.navigateToEdit(id),
        this.currentUser
      );
    };

    searchInput?.addEventListener('input', handleFilter);
    statusFilter?.addEventListener('change', handleFilter);
    amPmFilter?.addEventListener('change', handleFilter);

    await DashboardView.render(
      (id) => this.navigateToDetail(id),
      (id) => this.navigateToEdit(id),
      this.currentUser
    );
  }

  // Halaman Jejak Audit Global (Membaca GET /api/v1/audit-logs - AU-04)
  async navigateToAuditLogs() {
    if (!this.isAuthenticated || !this.currentUser) {
      this.renderLoginRequiredState();
      this.openF1LoginModal();
      return;
    }

    this.currentView = 'audit';
    this.setActiveNav('navAuditLog');
    if (this.breadcrumbCurrent) this.breadcrumbCurrent.textContent = 'Jejak Audit (Append-Only)';

    this.appContent.innerHTML = `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div class="flex items-center space-x-2.5">
              <h1 class="text-xl font-bold text-slate-900">Jejak Audit Perubahan Penting</h1>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                Append-Only · Hanya Baca
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-1">
              Menampilkan 8 elemen audit permanen dari PostgreSQL (persisten pasca-restart server, tidak dapat diubah/dihapus).
            </p>
          </div>
          <button id="btnRefreshAudit" type="button" class="inline-flex items-center space-x-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-sm transition">
            <span>↻ Muat Ulang Audit</span>
          </button>
        </div>

        <!-- Bar Filter Audit -->
        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 md:grid-cols-5 gap-3">
          <input id="auditFilterObjectId" type="text" placeholder="Filter Object / Project ID..." class="md:col-span-2 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500">
          <select id="auditFilterAction" class="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
            <option value="">Semua Aksi</option>
            <option value="CREATE_DRAFT">CREATE_DRAFT</option>
            <option value="UPDATE_DRAFT">UPDATE_DRAFT</option>
            <option value="HANDOVER">HANDOVER</option>
            <option value="APPROVE_HANDOVER">APPROVE_HANDOVER</option>
            <option value="APPROVE_HANDOVER_RETRY">APPROVE_HANDOVER_RETRY</option>
            <option value="REJECT_HANDOVER">REJECT_HANDOVER</option>
            <option value="DELETE_DRAFT">DELETE_DRAFT</option>
            <option value="UPDATE_DOC_STATUS">UPDATE_DOC_STATUS</option>
            <option value="ATTEMPT_DELETE_AUDIT_LOG">ATTEMPT_DELETE_AUDIT_LOG</option>
          </select>
          <select id="auditFilterOutcome" class="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
            <option value="">Semua Hasil</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="REJECTED">REJECTED</option>
            <option value="IDEMPOTENT_REPLAY">IDEMPOTENT_REPLAY</option>
          </select>
          <select id="auditFilterOrder" class="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
            <option value="desc">Terbaru Dulu</option>
            <option value="asc">Terlama Dulu</option>
          </select>
        </div>

        <!-- Tabel Jejak Audit -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th class="px-4 py-3">Waktu (WIB) & Event ID</th>
                  <th class="px-4 py-3">Pelaku & Mode</th>
                  <th class="px-4 py-3">Aksi & Objek</th>
                  <th class="px-4 py-3">Sebelum → Sesudah</th>
                  <th class="px-4 py-3">Hasil & Alasan</th>
                  <th class="px-4 py-3">Korelasi & Layanan</th>
                </tr>
              </thead>
              <tbody id="auditTableBody" class="divide-y divide-slate-100 text-xs">
                <tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Memuat catatan jejak audit...</td></tr>
              </tbody>
            </table>
          </div>
          <div class="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <span id="auditPaginationInfo">Memuat...</span>
            <div class="flex space-x-2">
              <button id="btnAuditPrev" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 font-semibold">← Sebelumnya</button>
              <button id="btnAuditNext" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 font-semibold">Berikutnya →</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const reload = () => {
      this.auditPage = 1;
      this.renderAuditLogTable();
    };

    document.getElementById('btnRefreshAudit')?.addEventListener('click', () => this.renderAuditLogTable());
    document.getElementById('auditFilterObjectId')?.addEventListener('change', reload);
    document.getElementById('auditFilterAction')?.addEventListener('change', reload);
    document.getElementById('auditFilterOutcome')?.addEventListener('change', reload);
    document.getElementById('auditFilterOrder')?.addEventListener('change', reload);

    document.getElementById('btnAuditPrev')?.addEventListener('click', () => {
      if (this.auditPage > 1) {
        this.auditPage -= 1;
        this.renderAuditLogTable();
      }
    });
    document.getElementById('btnAuditNext')?.addEventListener('click', () => {
      this.auditPage += 1;
      this.renderAuditLogTable();
    });

    await this.renderAuditLogTable();
  }

  async renderAuditLogTable() {
    const tbody = document.getElementById('auditTableBody');
    const infoEl = document.getElementById('auditPaginationInfo');
    const prevBtn = document.getElementById('btnAuditPrev');
    const nextBtn = document.getElementById('btnAuditNext');
    if (!tbody) return;

    const objectId = document.getElementById('auditFilterObjectId')?.value?.trim() || '';
    const action = document.getElementById('auditFilterAction')?.value || '';
    const outcome = document.getElementById('auditFilterOutcome')?.value || '';
    const order = document.getElementById('auditFilterOrder')?.value || 'desc';

    try {
      const res = await fetchAuditLogs({
        page: this.auditPage,
        limit: 10,
        order,
        objectId: objectId || undefined,
        action: action || undefined,
        outcome: outcome || undefined
      });

      const logs = res.data || [];
      const meta = res.meta || { page: 1, total: logs.length, totalPages: 1 };

      if (infoEl) {
        infoEl.textContent = `Halaman ${meta.page} dari ${meta.totalPages} · Total ${meta.total} peristiwa audit`;
      }
      if (prevBtn) prevBtn.disabled = meta.page <= 1;
      if (nextBtn) nextBtn.disabled = meta.page >= meta.totalPages;

      if (logs.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Tidak ada catatan audit yang cocok dengan filter.</td></tr>';
        return;
      }

      const summarizeState = (state) => {
        if (!state || typeof state !== 'object') return '—';
        const parts = [];
        if (state.status) parts.push(`status=${state.status}`);
        if (state.canonicalCode) parts.push(`kode=${state.canonicalCode}`);
        if (typeof state.poReceived === 'boolean') parts.push(`PO=${state.poReceived}`);
        if (state.projectName && parts.length < 3) parts.push(`nama="${state.projectName}"`);
        return parts.length > 0 ? parts.join(', ') : JSON.stringify(state).slice(0, 80);
      };

      const outcomeBadge = (oc) => {
        if (oc === 'SUCCESS') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
        if (oc === 'REJECTED') return 'bg-rose-50 text-rose-700 border-rose-200';
        if (oc === 'IDEMPOTENT_REPLAY') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
        return 'bg-slate-100 text-slate-700 border-slate-200';
      };

      tbody.innerHTML = logs.map((item) => `
        <tr class="hover:bg-slate-50/80 align-top">
          <td class="px-4 py-3 whitespace-nowrap">
            <div class="font-mono text-[11px] font-semibold text-slate-800">${escapeHtml(item.timestamp)}</div>
            <div class="font-mono text-[10px] text-slate-400 mt-0.5 truncate max-w-[190px]" title="${escapeHtml(item.eventId)}">${escapeHtml(item.eventId)}</div>
          </td>
          <td class="px-4 py-3">
            <div class="font-semibold text-slate-800">${escapeHtml(item.actor?.name || item.actor?.userId || '—')}</div>
            <div class="flex items-center flex-wrap gap-1 mt-1">
              <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">${escapeHtml(item.actor?.role || 'SYSTEM')}</span>
              <span class="px-1.5 py-0.5 rounded ${item.actor?.authMode === 'F1_LIVE_API' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'} font-medium text-[10px]">${escapeHtml(item.actor?.authMode || 'SEED_INITIAL')}</span>
            </div>
          </td>
          <td class="px-4 py-3">
            <div class="font-mono font-bold text-blue-700 text-[11px]">${escapeHtml(item.action)}</div>
            <div class="text-[10px] text-slate-500 mt-0.5">${escapeHtml(item.entityType)}</div>
            <div class="font-mono text-[10px] text-slate-400 truncate max-w-[160px]" title="${escapeHtml(item.objectId)}">${escapeHtml(item.objectId || '—')}</div>
          </td>
          <td class="px-4 py-3 max-w-[230px]">
            <div class="text-[10px] text-slate-500"><span class="font-semibold text-slate-700">Sebelum:</span> ${escapeHtml(summarizeState(item.before))}</div>
            <div class="text-[10px] text-slate-600 mt-1"><span class="font-semibold text-slate-800">Sesudah:</span> ${escapeHtml(summarizeState(item.after))}</div>
          </td>
          <td class="px-4 py-3 max-w-[240px]">
            <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${outcomeBadge(item.outcome)}">${escapeHtml(item.outcome)}</span>
            <p class="text-[11px] text-slate-600 mt-1 leading-snug">${escapeHtml(item.reason || item.details || '—')}</p>
          </td>
          <td class="px-4 py-3 whitespace-nowrap">
            <div class="font-mono text-[10px] text-slate-700 truncate max-w-[170px]" title="${escapeHtml(item.correlationId || '')}">${escapeHtml(item.correlationId || '—')}</div>
            <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(item.service?.name || 'd1-project-intake')} v${escapeHtml(item.service?.version || '0.3.0')}</div>
          </td>
        </tr>
      `).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="px-4 py-8 text-center text-rose-600">${escapeHtml(err.message || 'Gagal memuat jejak audit')}</td></tr>`;
    }
  }

  async navigateToCreate() {
    if (!this.isAuthenticated || !this.currentUser || this.currentUser.peran !== 'AM') {
      this.showToast('Hanya akun AM yang dapat membuat proyek', true);
      return;
    }
    this.currentView = 'create';
    this.setActiveNav('navProjectIntake');
    if (this.breadcrumbCurrent) this.breadcrumbCurrent.textContent = 'Draf proyek baru';
    this.appContent.innerHTML = this.templates.form;

    await FormView.loadMasterData();
    FormView.resetForCreate();
    this.attachFormEvents();
  }

  async navigateToEdit(projectId) {
    if (!this.isAuthenticated || !this.currentUser || this.currentUser.peran !== 'AM') {
      this.showToast('Hanya akun AM yang dapat mengubah proyek', true);
      return;
    }
    this.currentView = 'edit';
    this.setActiveNav('navProjectIntake');
    if (this.breadcrumbCurrent) this.breadcrumbCurrent.textContent = 'Ubah draf proyek';
    this.appContent.innerHTML = this.templates.form;

    await FormView.loadMasterData();
    try {
      const res = await fetchProjectIntakeDetail(projectId);
      const proj = res.data || res;
      FormView.populateForEdit(proj);
      this.attachFormEvents();
    } catch (err) {
      this.showToast(err.message || 'Gagal memuat proyek', true);
      this.navigateToDashboard();
    }
  }

  attachFormEvents() {
    document.getElementById('btnBackFromCreate')?.addEventListener('click', () => this.navigateToDashboard());
    document.getElementById('btnCancelCreate')?.addEventListener('click', () => this.navigateToDashboard());

    const form = document.getElementById('projectForm');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      FormView.handleFormSubmit(
        false,
        async (saved, msg) => {
          if (this.currentView === 'edit') {
            await this.navigateToDetail(saved.projectId);
          } else {
            await this.navigateToDashboard();
          }
          this.showToast(msg);
        },
        (errMsg) => this.showToast(errMsg, true)
      );
    });

    document.getElementById('btnSimpanKirim')?.addEventListener('click', () => {
      FormView.handleFormSubmit(
        true,
        async (saved, msg) => {
          if (this.currentView === 'edit') {
            await this.navigateToDetail(saved.projectId);
          } else {
            await this.navigateToDashboard();
          }
          this.showToast(msg);
        },
        (errMsg) => this.showToast(errMsg, true)
      );
    });

    FormView.initClientModal(
      (newClient) => this.showToast(`Draf klien "${newClient.companyName || newClient.name}" berhasil ditambahkan`),
      (err) => this.showToast(err, true)
    );
  }

  async navigateToDetail(projectId) {
    if (!this.isAuthenticated || !this.currentUser) {
      this.renderLoginRequiredState();
      this.openF1LoginModal();
      return;
    }

    this.currentView = 'detail';
    this.setActiveNav('navProjectIntake');
    if (this.breadcrumbCurrent) this.breadcrumbCurrent.textContent = 'Detail proyek';
    this.appContent.innerHTML = this.templates.detail;

    document.getElementById('btnBackFromDetail')?.addEventListener('click', () => this.navigateToDashboard());

    DetailView.initListeners(
      (id) => this.navigateToEdit(id),
      (msg, isErr) => this.showToast(msg, isErr),
      () => this.navigateToDashboard()
    );

    await DetailView.loadAndRender(projectId, (msg, isErr) => this.showToast(msg, isErr));
  }

  async init() {
    this.updateSidebarProfile(null);
    await this.loadComponents();

    const requireLoginFirst = () => {
      if (!this.isAuthenticated) {
        this.openF1LoginModal();
        this.showToast('Silakan login terlebih dahulu menggunakan akun F-1.', true);
        return false;
      }
      return true;
    };

    ['navProjectIntake', 'menuIntake'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', (e) => {
        e.preventDefault();
        if (requireLoginFirst()) this.navigateToDashboard();
      });
    });

    document.getElementById('navAuditLog')?.addEventListener('click', (e) => {
      e.preventDefault();
      if (requireLoginFirst()) this.navigateToAuditLogs();
    });

    document.getElementById('breadcrumbRoot')?.addEventListener('click', () => {
      if (requireLoginFirst()) this.navigateToDashboard();
    });

    // 1 Tombol Dinamis Sidebar: Login saat belum masuk, Logout saat sudah masuk
    document.getElementById('btnAuthAction')?.addEventListener('click', () => {
      if (this.isAuthenticated) {
        localStorage.clear();
        location.reload();
      } else {
        this.openF1LoginModal();
      }
    });

    // Modal Login F-1 Live
    document.getElementById('btnCloseF1Modal')?.addEventListener('click', () => this.closeF1LoginModal());
    document.getElementById('btnCancelF1Modal')?.addEventListener('click', () => this.closeF1LoginModal());
    document.getElementById('f1LoginForm')?.addEventListener('submit', (e) => this.handleF1LoginSubmit(e));

    // Pastikan token aktif sah sebelum merender data terautentikasi
    const isAuthenticated = await this.ensureInitialSession();
    if (isAuthenticated) {
      await this.navigateToDashboard();
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const router = new AppRouter();
  router.init();
});