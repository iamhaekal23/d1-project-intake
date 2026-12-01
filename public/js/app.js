// public/js/app.js - Main Router & State Orchestrator Modul D1
import { DashboardView } from './views/dashboard.js';
import { FormView } from './views/form.js';
import { DetailView } from './views/detail.js';
import {
  demoSwitchAccount,
  fetchAuditLogs,
  fetchAuthSession,
  fetchEmployees,
  fetchProjectIntakeDetail,
  fetchProjects,
  loginF1,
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
    this.pmCandidates = [];
    this.isF2Live = false;
    this.livePmAccounts = [];
    this.auditPage = 1;

    this.amAccount = {
      akunId: '01929b4a-6e2a-7b3f-8c71-0ab4e3d9f2a1',
      employeeId: null,
      namaLengkap: 'Fikri Lazuardi Fadilla (AM)',
      email: 'fikri.lazuardi@anaheimnimbus.co.id',
      peran: 'AM',
      roleCode: 'AM'
    };

    const savedPmAccounts = JSON.parse(localStorage.getItem('pmAccounts') || '[]');
    this.pmAccounts = Array.isArray(savedPmAccounts)
      ? savedPmAccounts.filter(account => account && account.employeeId && account.namaLengkap)
      : [];

    const savedUser = JSON.parse(localStorage.getItem('user'));
    this.currentUser = savedUser ? {
      ...savedUser,
      ...(savedUser.peran === 'PM' && !savedUser.employeeId
        ? { employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01' }
        : {})
    } : this.amAccount;

    this.authMode = localStorage.getItem('authMode') || 'DEMO_LOCAL';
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

  updateAuthModeBadges(authMode = this.authMode) {
    this.authMode = authMode || 'DEMO_LOCAL';
    localStorage.setItem('authMode', this.authMode);

    const sidebarBadge = document.getElementById('sidebarAuthBadge');
    const topBarBadge = document.getElementById('topBarAuthMode');
    const isF1Live = this.authMode === 'F1_LIVE_API';

    if (sidebarBadge) {
      if (isF1Live) {
        sidebarBadge.textContent = 'F-1 Live JWT';
        sidebarBadge.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      } else {
        sidebarBadge.textContent = 'Mode Demo Lokal';
        sidebarBadge.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40';
      }
    }

    if (topBarBadge) {
      const roleLabel = this.currentUser?.peran || 'AM';
      if (isF1Live) {
        topBarBadge.textContent = `F-1 Live JWT · ${roleLabel} (${this.currentUser?.namaLengkap || 'Terautentikasi'})`;
        topBarBadge.className = 'inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200';
      } else {
        topBarBadge.textContent = `Mode Demo Lokal · ${roleLabel} (${this.currentUser?.namaLengkap || 'Simulasi'})`;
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
    const currentUser = user || this.currentUser || this.amAccount;

    const nameEl = document.getElementById('sidebarUserName');
    const roleEl = document.getElementById('sidebarUserRole');
    const avatarEl = document.getElementById('sidebarUserAvatar');

    if (nameEl) nameEl.textContent = currentUser.namaLengkap;
    if (roleEl) {
      roleEl.textContent = currentUser.peran === 'AM'
        ? 'Account Manager'
        : currentUser.peran === 'PM' ? 'Project Manager' : (currentUser.peran || 'Pengguna');
    }

    if (avatarEl && currentUser.namaLengkap) {
      let initials = 'AM';
      if (currentUser.namaLengkap.includes('Fikri')) {
        initials = 'FL';
      } else if (currentUser.namaLengkap === 'Account Manager') {
        initials = 'AM';
      } else {
        initials = currentUser.namaLengkap.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
      }
      avatarEl.textContent = initials;
    }

    const accountSwitcher = document.getElementById('accountSwitcher');
    if (accountSwitcher) accountSwitcher.value = this.getAccountKey(currentUser);
    this.updateAuthModeBadges(this.authMode);
  }

  getDefaultPmAccount() {
    return {
      akunId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01',
      employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01',
      namaLengkap: 'Haekal Khadafy',
      email: 'haekal.khadafy@anaheimnimbus.co.id',
      peran: 'PM',
      roleCode: 'PM'
    };
  }

  getPmAccounts() {
    if (this.isF2Live && this.livePmAccounts && this.livePmAccounts.length > 0) {
      return this.livePmAccounts;
    }

    const accounts = [this.getDefaultPmAccount(), ...this.pmAccounts];
    if (this.currentUser.peran === 'PM'
      && this.currentUser.employeeId
      && !accounts.some(account => account.employeeId === this.currentUser.employeeId)) {
      accounts.push(this.currentUser);
    }
    return accounts;
  }

  getAccountKey(user) {
    return user.peran === 'PM' ? `PM:${user.employeeId}` : 'AM';
  }

  renderAccountSwitcher(selectedKey = this.getAccountKey(this.currentUser)) {
    const accountSwitcher = document.getElementById('accountSwitcher');
    if (!accountSwitcher) return;

    const amDisplayName = this.amAccount.namaLengkap.replace(' (AM)', '');
    accountSwitcher.replaceChildren(new Option(`AM · ${amDisplayName}`, 'AM'));

    this.getPmAccounts().forEach(account => {
      accountSwitcher.add(new Option(`PM · ${account.namaLengkap}`, this.getAccountKey(account)));
    });

    const validKeys = Array.from(accountSwitcher.options).map(opt => opt.value);
    accountSwitcher.value = validKeys.includes(selectedKey) ? selectedKey : 'AM';
  }

  async syncAccountsWithF2() {
    try {
      const res = await fetchEmployees();
      const items = res.items || res.data || (Array.isArray(res) ? res : []);
      const isLive = res.source === 'F2_LIVE_API' || res.source === 'F2_API';

      if (isLive && items.length > 0) {
        this.isF2Live = true;
        const pms = items.filter(emp => {
          const title = (emp.namaJabatan || emp.jobTitle || '').toLowerCase();
          return (
            title.includes('project manager') ||
            title.includes('manajer proyek') ||
            title.includes('pm')
          ) && !title.includes('junior');
        });
        const targetList = pms.length > 0 ? pms : items;

        this.livePmAccounts = targetList.map(pm => {
          const empId = pm.employeeId || pm.id;
          const nama = pm.namaLengkap || pm.name || 'Sandy Walsh';
          return {
            akunId: empId,
            employeeId: empId,
            namaLengkap: nama,
            email: `${nama.toLowerCase().replace(/[^a-z0-9]/g, '.')}@anaheimnimbus.co.id`,
            peran: 'PM',
            roleCode: 'PM',
            namaJabatan: pm.namaJabatan || 'Project Manager'
          };
        });

        localStorage.removeItem('pmAccounts');
        this.pmAccounts = [];
        this.renderAccountSwitcher();
      } else {
        this.isF2Live = false;
        this.livePmAccounts = [];
        this.renderAccountSwitcher();
      }
    } catch (err) {
      console.warn('[App] F-2 luring, menggunakan daftar PM fallback:', err.message);
      this.isF2Live = false;
      this.livePmAccounts = [];
      this.renderAccountSwitcher();
    }
  }

  async loadPmCandidates() {
    const result = await fetchEmployees();
    const employees = result.items || result.data || (Array.isArray(result) ? result : []);
    const addedIds = new Set(this.getPmAccounts().map(account => account.employeeId));
    this.pmCandidates = employees.filter(employee => {
      const employeeId = employee.employeeId || employee.id;
      const title = employee.namaJabatan || employee.jobTitle || '';
      return employeeId
        && (!title || /project manager|manajer proyek|\bpm\b/i.test(title))
        && !addedIds.has(employeeId);
    });

    const candidateSelect = document.getElementById('pmAccountCandidate');
    if (!candidateSelect) return;
    candidateSelect.replaceChildren(new Option(
      this.pmCandidates.length ? 'Pilih pegawai PM' : 'Tidak ada PM lain tersedia',
      ''
    ));
    this.pmCandidates.forEach(employee => {
      const employeeId = employee.employeeId || employee.id;
      const name = employee.namaLengkap || employee.name || 'Tanpa Nama';
      candidateSelect.add(new Option(name, employeeId));
    });
  }

  async addPmAccount() {
    const candidateId = document.getElementById('pmAccountCandidate')?.value;
    const employee = this.pmCandidates.find(item => (item.employeeId || item.id) === candidateId);
    if (!employee) {
      this.showToast('Pilih pegawai PM terlebih dahulu', true);
      return;
    }

    const employeeId = employee.employeeId || employee.id;
    const account = {
      akunId: employeeId,
      employeeId,
      namaLengkap: employee.namaLengkap || employee.name || 'Tanpa Nama',
      email: employee.email || '',
      peran: 'PM',
      roleCode: 'PM'
    };
    this.pmAccounts = [...this.pmAccounts, account];
    localStorage.setItem('pmAccounts', JSON.stringify(this.pmAccounts));
    this.renderAccountSwitcher(this.getAccountKey(account));
    document.getElementById('addPmAccountPanel')?.classList.add('hidden');
    document.getElementById('btnAddPmAccount')?.setAttribute('aria-expanded', 'false');
    await this.switchAccount(this.getAccountKey(account));
  }

  // Switch Akun Demo Lokal: wajib memperbarui token Bearer via /api/v1/auth/demo-switch
  async switchAccount(accountKey) {
    let selectedAccount = null;

    if (accountKey === 'AM') {
      selectedAccount = this.amAccount;
    } else {
      selectedAccount = this.getPmAccounts().find(account => this.getAccountKey(account) === accountKey);
    }

    if (!selectedAccount) return;

    try {
      const switchRes = await demoSwitchAccount({
        role: selectedAccount.peran,
        akunId: selectedAccount.akunId,
        employeeId: selectedAccount.employeeId,
        namaLengkap: selectedAccount.namaLengkap,
        email: selectedAccount.email
      });

      localStorage.setItem('token', switchRes.accessToken || switchRes.token);
      this.currentUser = {
        ...selectedAccount,
        ...(switchRes.user || {})
      };
      localStorage.setItem('user', JSON.stringify(this.currentUser));
      this.updateAuthModeBadges(switchRes.authMode || 'DEMO_LOCAL');

      DashboardView.currentPage = 1;
      this.updateSidebarProfile(this.currentUser);
      if (this.currentView === 'audit') {
        await this.navigateToAuditLogs();
      } else {
        await this.navigateToDashboard();
      }
      this.showToast(`[Mode Demo Lokal] Beralih ke ${this.currentUser.peran} · ${this.currentUser.namaLengkap}`);
    } catch (err) {
      this.showToast(err.message || 'Gagal beralih akun demo lokal', true);
    }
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
      submitBtn.textContent = 'Menghubungi F-1...';
    }

    try {
      const authData = await loginF1Strict(emailOrUsername, password);
      localStorage.setItem('token', authData.accessToken || authData.token);

      const f1User = {
        akunId: authData.user.akunId,
        employeeId: authData.user.employeeId || null,
        namaLengkap: authData.user.namaLengkap || emailOrUsername,
        email: authData.user.email || emailOrUsername,
        peran: authData.user.peran || 'AM',
        roleCode: authData.user.roleCode || authData.user.peran || 'AM'
      };

      this.currentUser = f1User;
      if (f1User.peran === 'AM') {
        this.amAccount = f1User;
      }
      localStorage.setItem('user', JSON.stringify(f1User));
      this.updateAuthModeBadges(authData.authMode || 'F1_LIVE_API');
      this.renderAccountSwitcher();
      this.updateSidebarProfile(f1User);
      this.closeF1LoginModal();

      if (this.currentView === 'audit') {
        await this.navigateToAuditLogs();
      } else {
        await this.navigateToDashboard();
      }
      this.showToast(`[F-1 Live JWT] Login berhasil sebagai ${f1User.namaLengkap} (${f1User.peran})`);
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || 'Gagal autentikasi ke layanan F-1.';
        errBox.classList.remove('hidden');
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Masuk via F-1 Live';
      }
    }
  }

  // Inisialisasi sesi awal: jaga sesi aktif yang sudah sah, atau buat token awal jika belum ada
  async ensureInitialSession() {
    const existingToken = localStorage.getItem('token');
    if (existingToken) {
      try {
        const session = await fetchAuthSession();
        if (session?.authenticated && session?.actor) {
          this.updateAuthModeBadges(session.authMode || this.authMode);
          return;
        }
      } catch {
        // lanjut membuat sesi baru
      }
    }

    // Coba login F-1 default; jika F-1 offline otomatis mendapat token fallback/demo
    try {
      const authData = await loginF1('account.manager', 'Password123!');
      if (authData?.user) {
        localStorage.setItem('token', authData.accessToken || authData.token);
        const isLive = authData.source === 'F1_LIVE_API';
        const activeName = isLive
          ? 'Account Manager'
          : (authData.user.namaLengkap || 'Fikri Lazuardi Fadilla (AM)');

        this.amAccount = {
          akunId: authData.user.akunId,
          employeeId: authData.user.employeeId || null,
          namaLengkap: activeName,
          email: authData.user.email || 'account.manager@anaheimnimbus.co.id',
          peran: 'AM',
          roleCode: authData.user.roleCode || 'AM'
        };
        this.currentUser = this.amAccount;
        localStorage.setItem('user', JSON.stringify(this.currentUser));
        this.updateAuthModeBadges(authData.authMode || (isLive ? 'F1_LIVE_API' : 'DEMO_LOCAL'));
        this.renderAccountSwitcher();
        this.updateSidebarProfile(this.currentUser);
      }
    } catch (err) {
      console.warn('[D1] Gagal inisialisasi sesi awal, mengaktifkan demo-switch AM:', err.message);
      await this.switchAccount('AM');
    }
  }

  async navigateToDashboard() {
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
          limit: 100,
          pmEmployeeId: this.currentUser.peran === 'PM' ? this.currentUser.employeeId : undefined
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
              Menampilkan 8 elemen audit permanen dari SQLite (persisten pasca-restart server, tidak dapat diubah/dihapus).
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
              <span class="px-1.5 py-0.5 rounded ${item.actor?.authMode === 'F1_LIVE_API' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'} font-medium text-[10px]">${escapeHtml(item.actor?.authMode || 'DEMO_LOCAL')}</span>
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
    if (this.currentUser.peran !== 'AM') {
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
    if (this.currentUser.peran !== 'AM') {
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
    this.updateSidebarProfile();
    await this.loadComponents();

    ['navProjectIntake', 'menuIntake'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', (e) => {
        e.preventDefault();
        this.navigateToDashboard();
      });
    });

    document.getElementById('navAuditLog')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.navigateToAuditLogs();
    });

    document.getElementById('breadcrumbRoot')?.addEventListener('click', () => {
      this.navigateToDashboard();
    });

    document.getElementById('btnLogout')?.addEventListener('click', () => {
      localStorage.clear();
      location.reload();
    });

    // Modal Login F-1 Live
    document.getElementById('btnOpenF1Login')?.addEventListener('click', () => this.openF1LoginModal());
    document.getElementById('btnCloseF1Modal')?.addEventListener('click', () => this.closeF1LoginModal());
    document.getElementById('btnCancelF1Modal')?.addEventListener('click', () => this.closeF1LoginModal());
    document.getElementById('f1LoginForm')?.addEventListener('submit', (e) => this.handleF1LoginSubmit(e));

    // Switch Akun Demo Lokal
    document.getElementById('accountSwitcher')?.addEventListener('change', (event) => {
      this.switchAccount(event.target.value);
    });

    document.getElementById('btnAddPmAccount')?.addEventListener('click', async () => {
      const panel = document.getElementById('addPmAccountPanel');
      if (!panel) return;
      panel.classList.toggle('hidden');
      document.getElementById('btnAddPmAccount')?.setAttribute(
        'aria-expanded',
        String(!panel.classList.contains('hidden'))
      );
      if (!panel.classList.contains('hidden')) {
        try {
          await this.loadPmCandidates();
        } catch (err) {
          panel.classList.add('hidden');
          document.getElementById('btnAddPmAccount')?.setAttribute('aria-expanded', 'false');
          console.error('Gagal memuat daftar akun PM:', err);
          this.showToast(err.message || 'Gagal memuat daftar pegawai PM', true);
        }
      }
    });
    document.getElementById('btnSavePmAccount')?.addEventListener('click', () => this.addPmAccount());
    document.getElementById('btnCancelAddPmAccount')?.addEventListener('click', () => {
      document.getElementById('addPmAccountPanel')?.classList.add('hidden');
      document.getElementById('btnAddPmAccount')?.setAttribute('aria-expanded', 'false');
    });

    // Pastikan token aktif sah sebelum merender data terautentikasi
    await this.ensureInitialSession();
    await this.syncAccountsWithF2();
    await this.navigateToDashboard();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const router = new AppRouter();
  router.init();
});