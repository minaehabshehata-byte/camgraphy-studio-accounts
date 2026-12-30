/* =====================================================================
   Camgraphy Studio — Accounting App Engine (app.js)
   Full RTL financial ledger, fixed expenses, internal transfers,
   reconciliation, receivables, roles/PIN permissions, audit log,
   SVG charts, CSV/PDF/JSON exports, and real-time sync integration.
   ===================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'camgraphy_studio_state_v1';
  const ACTIVE_USER_KEY = 'camgraphy_active_user_v1';
  const THEME_KEY = 'camgraphy_theme_v1';
  const DEFAULT_LOGO = './icons/icon-192.png';

  const MONTH_NAMES = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  const INCOME_CATS = [
    'جلسات تصوير',
    'إنتاج فيديو وريلز',
    'حجز استوديو / بودكاست',
    'مونتاج وتصميم',
    'تأجير معدات',
    'إيرادات أخرى'
  ];

  const EXPENSE_CATS = [
    'إيجار الاستوديو',
    'مرتبات وفريلانسرز',
    'كهرباء ومياه وإنترنت',
    'أقساط معدات وكاميرات',
    'صيانة وإضاءة وخامات',
    'إعلانات وتسويق',
    'ضيافة ونثريات ومواصلات',
    'اشتراكات برامج',
    'مصاريف أخرى'
  ];

  const CHART_COLORS = [
    '#0F5C4D', '#C03E34', '#1F6088', '#D4821A',
    '#4A7C59', '#7B5E57', '#2B8A7E', '#B55D4C', '#6F807A'
  ];

  const ROLE_LABELS = {
    owner: 'مالك / مدير',
    partner: 'شريك',
    accountant: 'محاسب',
    staff: 'موظف تسجيل'
  };

  const PERM_DEFS = [
    { key: 'viewProfit', label: 'مشاهدة صافي الربح والأرصدة' },
    { key: 'addTx', label: 'إضافة حركات يومية' },
    { key: 'editDeleteTx', label: 'تعديل وحذف كل الحركات' },
    { key: 'manageFixed', label: 'إدارة ودفع المصاريف الثابتة' },
    { key: 'reconcile', label: 'جرد الخزنة والبنك والتسويات' },
    { key: 'exportReports', label: 'تصدير التقارير والنسخ' },
    { key: 'manageTeamSync', label: 'إدارة الفريق والمزامنة والتصفير' }
  ];

  const ROLE_DEFAULT_PERMS = {
    owner: { viewProfit: true, addTx: true, editDeleteTx: true, manageFixed: true, reconcile: true, exportReports: true, manageTeamSync: true },
    partner: { viewProfit: true, addTx: true, editDeleteTx: true, manageFixed: true, reconcile: true, exportReports: true, manageTeamSync: false },
    accountant: { viewProfit: true, addTx: true, editDeleteTx: true, manageFixed: true, reconcile: true, exportReports: true, manageTeamSync: false },
    staff: { viewProfit: false, addTx: true, editDeleteTx: false, manageFixed: false, reconcile: false, exportReports: false, manageTeamSync: false }
  };

  const PAGE_META = {
    dashboard: { title: 'الملخص الشهري', subtitle: 'متابعة الكاش والبنك وصافي الربح' },
    transactions: { title: 'سجل الحركات', subtitle: 'كل الفلوس الداخلة والخارجة والتحويلات' },
    fixed: { title: 'المصاريف الثابتة', subtitle: 'الإيجار، المرتبات، النت، والأقساط' },
    reconcile: { title: 'الجرد والمستحقات', subtitle: 'حل الزيادة والنقصان ومتابعة الآجل' },
    settings: { title: 'الصلاحيات والمزامنة', subtitle: 'الهوية، الفريق، والربط السحابي اللحظي' }
  };

  /* -------------------- Utility Helpers -------------------- */
  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function currentMonthStr() {
    return todayStr().slice(0, 7);
  }

  function shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatMonthLabel(ym) {
    const [y, m] = ym.split('-').map(Number);
    return `${MONTH_NAMES[m - 1] || ''} ${y}`;
  }

  function formatMoney(n, withCurrency = false) {
    const val = Number(n || 0);
    const formatted = Math.abs(val).toLocaleString('en-US', {
      minimumFractionDigits: Math.abs(val % 1) > 0.001 ? 2 : 0,
      maximumFractionDigits: 2
    });
    const signed = val < -0.001 ? `-${formatted}` : formatted;
    return withCurrency ? `${signed} ${state.settings.currency}` : signed;
  }

  function formatDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleString('ar-EG', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function $(id) { return document.getElementById(id); }

  function toast(msg, kind = 'default') {
    const box = $('toastContainer');
    if (!box) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 220ms ease';
      setTimeout(() => el.remove(), 240);
    }, 2800);
  }

  /* -------------------- Demo Data Generator -------------------- */
  function createDemoState() {
    const cur = currentMonthStr();
    const m1 = shiftMonth(cur, -1);
    const m2 = shiftMonth(cur, -2);
    const m3 = shiftMonth(cur, -3);
    const m4 = shiftMonth(cur, -4);
    const m5 = shiftMonth(cur, -5);
    const now = Date.now();

    const fixedExpenses = [
      { id: 'fx_rent', name: 'إيجار Camgraphy Studio', amount: 12000, category: 'إيجار الاستوديو', dueDay: 1, defaultAccount: 'bank', active: true },
      { id: 'fx_sal', name: 'مرتبات الفريق الثابتة', amount: 18000, category: 'مرتبات وفريلانسرز', dueDay: 28, defaultAccount: 'bank', active: true },
      { id: 'fx_net', name: 'إنترنت فايبر الاستوديو', amount: 850, category: 'كهرباء ومياه وإنترنت', dueDay: 5, defaultAccount: 'cash', active: true },
      { id: 'fx_elec', name: 'كهرباء ومياه الاستوديو', amount: 1450, category: 'كهرباء ومياه وإنترنت', dueDay: 15, defaultAccount: 'cash', active: true },
      { id: 'fx_cam', name: 'قسط عدسة وكاميرا Sony', amount: 4500, category: 'أقساط معدات وكاميرات', dueDay: 10, defaultAccount: 'bank', active: true },
      { id: 'fx_soft', name: 'اشتراك Adobe & Cloud', amount: 1100, category: 'اشتراكات برامج', dueDay: 20, defaultAccount: 'bank', active: true }
    ];

    const transactions = [
      // Prior months summary entries for 6-month cashflow chart
      { id: 'tx_h5i', type: 'income', amount: 48000, account: 'bank', category: 'جلسات تصوير', service: 'تصوير', desc: 'حملات تصوير متنوعة', date: `${m5}-18`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 150e8 },
      { id: 'tx_h5e', type: 'expense', amount: 39000, account: 'bank', category: 'إيجار الاستوديو', service: 'عام', desc: 'مصاريف وتشغيل الشهر', date: `${m5}-20`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 149e8 },
      { id: 'tx_h4i', type: 'income', amount: 56000, account: 'bank', category: 'إنتاج فيديو وريلز', service: 'فيديو', desc: 'باقات ريلز وإعلانات', date: `${m4}-16`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 120e8 },
      { id: 'tx_h4e', type: 'expense', amount: 42500, account: 'bank', category: 'مرتبات وفريلانسرز', service: 'عام', desc: 'مصاريف وتشغيل الشهر', date: `${m4}-22`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 119e8 },
      { id: 'tx_h3i', type: 'income', amount: 51500, account: 'cash', category: 'حجز استوديو / بودكاست', service: 'بودكاست', desc: 'حجوزات بودكاست وتصوير', date: `${m3}-12`, createdBy: 'usr_partner', createdByName: 'شريك الاستوديو', createdAt: now - 90e8 },
      { id: 'tx_h3e', type: 'expense', amount: 44000, account: 'bank', category: 'إيجار الاستوديو', service: 'عام', desc: 'مصاريف ثابتة وتشغيل', date: `${m3}-25`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 89e8 },
      { id: 'tx_h2i', type: 'income', amount: 64000, account: 'bank', category: 'جلسات تصوير', service: 'تصوير', desc: 'سيشن موسمي وبراندات', date: `${m2}-15`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 60e8 },
      { id: 'tx_h2e', type: 'expense', amount: 46500, account: 'bank', category: 'مرتبات وفريلانسرز', service: 'عام', desc: 'مصاريف ثابتة وتسويق', date: `${m2}-26`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 59e8 },
      { id: 'tx_h1i', type: 'income', amount: 59000, account: 'bank', category: 'إنتاج فيديو وريلز', service: 'فيديو', desc: 'مشاريع فيديو ومنتجات', date: `${m1}-14`, createdBy: 'usr_partner', createdByName: 'شريك الاستوديو', createdAt: now - 30e8 },
      { id: 'tx_h1e', type: 'expense', amount: 43200, account: 'bank', category: 'إيجار الاستوديو', service: 'عام', desc: 'مصاريف الشهر الماضي', date: `${m1}-27`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 29e8 },

      // Current month detailed transactions
      { id: 'tx_c1', type: 'income', amount: 18500, account: 'bank', category: 'جلسات تصوير', service: 'تصوير', desc: 'سيشن كولكشن شتاء — براند Aura', date: `${cur}-03`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 7e8 },
      { id: 'tx_c2', type: 'expense', amount: 12000, account: 'bank', category: 'إيجار الاستوديو', service: 'عام', desc: 'إيجار Camgraphy Studio', date: `${cur}-02`, fixedId: 'fx_rent', fixedMonth: cur, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 8e8 },
      { id: 'tx_c3', type: 'expense', amount: 850, account: 'cash', category: 'كهرباء ومياه وإنترنت', service: 'عام', desc: 'إنترنت فايبر الاستوديو', date: `${cur}-05`, fixedId: 'fx_net', fixedMonth: cur, createdBy: 'usr_staff', createdByName: 'موظف الاستقبال', createdAt: now - 6e8 },
      { id: 'tx_c4', type: 'income', amount: 14000, account: 'cash', category: 'حجز استوديو / بودكاست', service: 'بودكاست', desc: 'تصوير 4 حلقات بودكاست', date: `${cur}-07`, createdBy: 'usr_staff', createdByName: 'موظف الاستقبال', createdAt: now - 5e8 },
      { id: 'tx_c5', type: 'transfer', amount: 7000, fromAccount: 'cash', toAccount: 'bank', account: 'cash', category: 'تحويل داخلي', service: 'عام', desc: 'إيداع جزء من إيراد الكاش بالبنك', date: `${cur}-08`, createdBy: 'usr_partner', createdByName: 'شريك الاستوديو', createdAt: now - 4.5e8 },
      { id: 'tx_c6', type: 'expense', amount: 4500, account: 'bank', category: 'أقساط معدات وكاميرات', service: 'تصوير', desc: 'قسط عدسة وكاميرا Sony', date: `${cur}-10`, fixedId: 'fx_cam', fixedMonth: cur, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 4e8 },
      { id: 'tx_c7', type: 'income', amount: 22000, account: 'bank', category: 'إنتاج فيديو وريلز', service: 'فيديو', desc: 'إعلان + 6 ريلز — مطعم فلافور', date: `${cur}-12`, createdBy: 'usr_partner', createdByName: 'شريك الاستوديو', createdAt: now - 3e8 },
      { id: 'tx_c8', type: 'expense', amount: 5200, account: 'cash', category: 'مرتبات وفريلانسرز', service: 'فيديو', desc: 'مونتير فريلانسر — حملة مطعم', date: `${cur}-13`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 2.5e8 },
      { id: 'tx_c9', type: 'expense', amount: 2600, account: 'cash', category: 'صيانة وإضاءة وخامات', service: 'تصوير', desc: 'خلفية ورقية + بطاريات فلاش', date: `${cur}-15`, createdBy: 'usr_staff', createdByName: 'موظف الاستقبال', createdAt: now - 2e8 },
      { id: 'tx_c10', type: 'expense', amount: 3400, account: 'bank', category: 'إعلانات وتسويق', service: 'عام', desc: 'تمويل إعلانات إنستجرام', date: `${cur}-17`, createdBy: 'usr_partner', createdByName: 'شريك الاستوديو', createdAt: now - 1.5e8 },
      { id: 'tx_c11', type: 'income', amount: 9500, account: 'bank', category: 'مونتاج وتصميم', service: 'تصميم', desc: 'هوية بصرية وبوستات سوشيال', date: `${cur}-19`, createdBy: 'usr_owner', createdByName: 'المدير', createdAt: now - 1e8 },
      { id: 'tx_c12', type: 'expense', amount: 780, account: 'cash', category: 'ضيافة ونثريات ومواصلات', service: 'عام', desc: 'قهوة ومياه للعملاء ومواصلات معدات', date: `${cur}-20`, createdBy: 'usr_staff', createdByName: 'موظف الاستقبال', createdAt: now - 5e7 }
    ];

    const receivables = [
      { id: 'rec_1', kind: 'owed_to_us', party: 'براند نوفا للملابس', amount: 7500, dueDate: `${cur}-28`, note: 'الدفعة المتبقية من سيشن الكتالوج', settled: false, createdAt: now - 3e8 },
      { id: 'rec_2', kind: 'owed_to_us', party: 'دكتور كريم عيادة أسنان', amount: 4000, dueDate: `${cur}-30`, note: 'باقي باقة 3 ريلز تعريفية', settled: false, createdAt: now - 2e8 },
      { id: 'rec_3', kind: 'we_owe', party: 'أحمد سعيد (كولورست فريلانسر)', amount: 2800, dueDate: `${cur}-29`, note: 'تصحيح ألوان إعلان المطعم', settled: false, createdAt: now - 1.5e8 }
    ];

    const team = [
      { id: 'usr_owner', name: 'المدير', role: 'owner', pin: '1234', active: true, perms: { ...ROLE_DEFAULT_PERMS.owner } },
      { id: 'usr_partner', name: 'شريك الاستوديو', role: 'partner', pin: '2222', active: true, perms: { ...ROLE_DEFAULT_PERMS.partner } },
      { id: 'usr_staff', name: 'موظف الاستقبال', role: 'staff', pin: '3333', active: true, perms: { ...ROLE_DEFAULT_PERMS.staff } }
    ];

    return {
      isDemo: true,
      meta: { updatedAt: now, version: 1 },
      settings: {
        studioName: 'Camgraphy Studio',
        currency: 'ج.م',
        logoDataUrl: '',
        openingCash: 4500,
        openingBank: 15000,
        pinLockEnabled: false
      },
      team,
      transactions,
      fixedExpenses,
      receivables,
      reconciliations: [
        { id: 'rn_1', date: `${m1}-30`, account: 'cash', expected: 6200, actual: 6150, diff: -50, note: 'فرق فكة ونثريات بسيطة', byName: 'المدير', createdAt: now - 25e8 }
      ],
      auditLog: [
        { id: 'au_1', ts: now - 5e7, userName: 'موظف الاستقبال', role: 'staff', action: 'إضافة مصروف', details: '780 ج.م — ضيافة ونثريات (كاش)' },
        { id: 'au_2', ts: now - 1e8, userName: 'المدير', role: 'owner', action: 'إضافة دخل', details: '9,500 ج.م — هوية بصرية وبوستات (بنك)' },
        { id: 'au_3', ts: now - 4.5e8, userName: 'شريك الاستوديو', role: 'partner', action: 'تحويل داخلي', details: '7,000 ج.م — من الخزنة إلى البنك' }
      ]
    };
  }

  /* -------------------- App State -------------------- */
  let state = loadState();
  let selectedMonth = currentMonthStr();
  let activeView = 'dashboard';
  let activeReconcileSubtab = 'cashbank';
  let txFilter = 'all'; // all | income | expense | transfer | adjustment | cash | bank
  let txCategoryFilter = 'all';
  let txServiceFilter = 'all';
  let txSearchQuery = '';
  let activeUserId = localStorage.getItem(ACTIVE_USER_KEY) || state.team[0]?.id || 'usr_owner';
  let pinBuffer = '';
  let pendingPayFixedId = null;
  let pendingSettleRecId = null;
  let currentModalTxType = 'income';
  let currentModalAcc = 'cash';
  let currentModalDir = 'bank_to_cash';
  let currentCodeHelperText = '';

  const syncEngine = new window.StudioSyncEngine();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.settings && Array.isArray(parsed.transactions)) {
          return normalizeState(parsed);
        }
      }
    } catch (e) {
      console.warn('Failed to parse saved state', e);
    }
    return createDemoState();
  }

  function normalizeState(s) {
    if (!s.meta) s.meta = { updatedAt: Date.now(), version: 1 };
    if (!s.settings) s.settings = {};
    if (!s.settings.studioName) s.settings.studioName = 'Camgraphy Studio';
    if (!s.settings.currency) s.settings.currency = 'ج.م';
    if (!Array.isArray(s.team) || !s.team.length) {
      s.team = [{ id: 'usr_owner', name: 'المدير', role: 'owner', pin: '1234', active: true, perms: { ...ROLE_DEFAULT_PERMS.owner } }];
    }
    if (!Array.isArray(s.fixedExpenses)) s.fixedExpenses = [];
    if (!Array.isArray(s.receivables)) s.receivables = [];
    if (!Array.isArray(s.reconciliations)) s.reconciliations = [];
    if (!Array.isArray(s.auditLog)) s.auditLog = [];
    return s;
  }

  function persistState({ broadcast = true, audit = null } = {}) {
    if (audit) {
      const u = getActiveUser();
      state.auditLog.unshift({
        id: uid('au'),
        ts: Date.now(),
        userName: u.name,
        role: u.role,
        action: audit.action,
        details: audit.details || ''
      });
      if (state.auditLog.length > 200) state.auditLog.length = 200;
    }
    state.meta.updatedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      toast('تنبيه: مساحة التخزين على الجهاز ممتلئة، صدّر نسخة احتياطية', 'error');
    }
    if (broadcast) {
      syncEngine.schedulePush(state);
    }
  }

  /* -------------------- Permissions -------------------- */
  function getActiveUser() {
    let u = state.team.find(m => m.id === activeUserId && m.active !== false);
    if (!u) {
      u = state.team.find(m => m.active !== false) || state.team[0];
      activeUserId = u.id;
      localStorage.setItem(ACTIVE_USER_KEY, activeUserId);
    }
    return u;
  }

  function can(permKey) {
    const u = getActiveUser();
    if (!u) return false;
    if (u.role === 'owner') return true;
    return Boolean(u.perms && u.perms[permKey]);
  }

  function requirePerm(permKey, message = 'ليس لديك صلاحية تنفيذ هذا الإجراء') {
    if (!can(permKey)) {
      toast(message, 'error');
      return false;
    }
    return true;
  }

  /* -------------------- Accounting Calculations -------------------- */
  function computeBalances() {
    let cash = Number(state.settings.openingCash || 0);
    let bank = Number(state.settings.openingBank || 0);

    for (const tx of state.transactions) {
      const amt = Number(tx.amount || 0);
      if (tx.type === 'income') {
        if (tx.account === 'bank') bank += amt;
        else cash += amt;
      } else if (tx.type === 'expense') {
        if (tx.account === 'bank') bank -= amt;
        else cash -= amt;
      } else if (tx.type === 'transfer') {
        if (tx.fromAccount === 'cash' && tx.toAccount === 'bank') {
          cash -= amt; bank += amt;
        } else if (tx.fromAccount === 'bank' && tx.toAccount === 'cash') {
          bank -= amt; cash += amt;
        }
      } else if (tx.type === 'adjustment') {
        // Adjustment carries signed delta (positive surplus / negative shortage)
        const signed = Number(tx.signedAmount !== undefined ? tx.signedAmount : amt);
        if (tx.account === 'bank') bank += signed;
        else cash += signed;
      }
    }
    return { cash, bank, total: cash + bank };
  }

  function computeMonthMetrics(ym) {
    let income = 0, incomeCash = 0, incomeBank = 0;
    let expense = 0, expenseCash = 0, expenseBank = 0;
    let adjustments = 0;
    const catMap = {};

    for (const tx of state.transactions) {
      if (!tx.date || !tx.date.startsWith(ym)) continue;
      const amt = Number(tx.amount || 0);
      if (tx.type === 'income') {
        income += amt;
        if (tx.account === 'bank') incomeBank += amt; else incomeCash += amt;
      } else if (tx.type === 'expense') {
        expense += amt;
        if (tx.account === 'bank') expenseBank += amt; else expenseCash += amt;
        const c = tx.category || 'مصاريف أخرى';
        catMap[c] = (catMap[c] || 0) + amt;
      } else if (tx.type === 'adjustment') {
        adjustments += Number(tx.signedAmount !== undefined ? tx.signedAmount : 0);
      }
    }

    const netProfit = income - expense;
    const margin = income > 0 ? Math.round((netProfit / income) * 100) : 0;

    const breakdown = Object.entries(catMap)
      .map(([name, amount]) => ({ name, amount, pct: expense > 0 ? Math.round((amount / expense) * 100) : 0 }))
      .sort((a, b) => b.amount - a.amount);

    return { income, incomeCash, incomeBank, expense, expenseCash, expenseBank, netProfit, margin, adjustments, breakdown };
  }

  function getFixedPaymentForMonth(fixedId, ym) {
    return state.transactions.find(tx => tx.type === 'expense' && tx.fixedId === fixedId && (tx.fixedMonth === ym || (tx.date && tx.date.startsWith(ym))));
  }

  /* -------------------- Branding & Theme -------------------- */
  function applyBranding() {
    const logo = state.settings.logoDataUrl || DEFAULT_LOGO;
    ['sidebarLogoImg', 'mobileLogoImg', 'pinLogoImg', 'printLogoImg', 'settingsLogoPreview'].forEach(id => {
      const img = $(id);
      if (img) img.src = logo;
    });
    const name = state.settings.studioName || 'Camgraphy Studio';
    $('sidebarBrandName').textContent = name;
    $('printBrandName').textContent = name;
    $('pinTitle').textContent = name;
    document.title = `${name} — نظام حسابات الاستوديو`;

    $('studioNameInput').value = name;
    $('currencyInput').value = state.settings.currency || 'ج.م';
    $('openingCashInput').value = state.settings.openingCash ?? 0;
    $('openingBankInput').value = state.settings.openingBank ?? 0;
    $('txCurrencyLabel').textContent = state.settings.currency || 'ج.م';
    $('pinLockToggle').checked = Boolean(state.settings.pinLockEnabled);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    const icon = $('themeIcon');
    if (icon) {
      icon.innerHTML = theme === 'dark'
        ? '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    }
  }

  /* -------------------- Rendering Functions -------------------- */
  function renderAll() {
    applyBranding();
    renderUserHeader();
    $('monthLabel').textContent = formatMonthLabel(selectedMonth);
    $('printPeriodLabel').textContent = `الفترة: ${formatMonthLabel(selectedMonth)}`;
    $('printDateLabel').textContent = `تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}`;

    $('demoBanner').classList.toggle('hidden', !state.isDemo);

    // Update unpaid fixed badge
    const unpaidCount = state.fixedExpenses.filter(f => f.active !== false && !getFixedPaymentForMonth(f.id, selectedMonth)).length;
    const badge = $('unpaidFixedBadge');
    if (unpaidCount > 0) {
      badge.textContent = unpaidCount;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    // Populate category filter select
    populateFilterCategories();

    renderDashboard();
    renderTransactionsView();
    renderFixedView();
    renderReconcileView();
    renderReceivablesView();
    renderSettingsView();
  }

  function renderUserHeader() {
    const u = getActiveUser();
    $('activeUserAvatar').textContent = (u.name || 'م').trim().charAt(0);
    $('activeUserName').textContent = u.name;
    $('activeUserRole').textContent = ROLE_LABELS[u.role] || u.role;
  }

  function populateFilterCategories() {
    const sel = $('txCategoryFilter');
    const prev = txCategoryFilter;
    const allCats = [...new Set([...INCOME_CATS, ...EXPENSE_CATS, 'تحويل داخلي', 'تسوية جرد'])];
    sel.innerHTML = `<option value="all">كل البنود</option>` +
      allCats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    sel.value = allCats.includes(prev) ? prev : 'all';
  }

  function renderDashboard() {
    const cur = state.settings.currency;
    const hideNumbers = !can('viewProfit');
    const mask = (v) => hideNumbers ? '••••' : formatMoney(v);

    const bal = computeBalances();
    const metrics = computeMonthMetrics(selectedMonth);

    $('kpiTotalBalance').innerHTML = `${mask(bal.total)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('kpiCashBalance').textContent = mask(bal.cash);
    $('kpiBankBalance').textContent = mask(bal.bank);

    $('kpiNetProfit').innerHTML = `${mask(metrics.netProfit)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('kpiNetProfit').classList.toggle('kpi-positive', !hideNumbers && metrics.netProfit > 0);
    $('kpiNetProfit').classList.toggle('kpi-negative', !hideNumbers && metrics.netProfit < 0);

    $('kpiMarginBadge').textContent = hideNumbers ? 'مخفي' : `${metrics.margin}% هامش`;
    $('kpiMarginBadge').className = `tag ${hideNumbers ? 'tag-neutral' : (metrics.netProfit >= 0 ? 'tag-income' : 'tag-expense')}`;

    if (Math.abs(metrics.adjustments) > 0.01 && !hideNumbers) {
      $('kpiAdjNote').textContent = `تسويات جرد منفصلة هذا الشهر: ${formatMoney(metrics.adjustments, true)}`;
    } else {
      $('kpiAdjNote').textContent = 'التحويلات الداخلية وتسويات الجرد لا تؤثر على الربح';
    }

    $('kpiIncome').innerHTML = `${mask(metrics.income)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('kpiIncomeCash').textContent = mask(metrics.incomeCash);
    $('kpiIncomeBank').textContent = mask(metrics.incomeBank);

    $('kpiExpense').innerHTML = `${mask(metrics.expense)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('kpiExpenseCash').textContent = mask(metrics.expenseCash);
    $('kpiExpenseBank').textContent = mask(metrics.expenseBank);

    // Expense Breakdown Donut + Bars
    renderExpenseBreakdown(metrics, hideNumbers);

    // Break-even Progress Bar
    const fixedTotal = state.fixedExpenses.filter(f => f.active !== false).reduce((s, f) => s + Number(f.amount || 0), 0);
    const bePct = fixedTotal > 0 ? Math.min(100, Math.round((metrics.income / fixedTotal) * 100)) : 0;
    const rawPct = fixedTotal > 0 ? Math.round((metrics.income / fixedTotal) * 100) : 0;
    $('breakEvenPct').textContent = hideNumbers ? '••%' : `${rawPct}%`;
    const bar = $('breakEvenBar');
    bar.style.width = `${hideNumbers ? 0 : bePct}%`;
    bar.className = `progress-fill ${rawPct >= 100 ? 'income' : rawPct >= 60 ? 'warn' : 'danger'}`;
    $('breakEvenLeft').textContent = `الدخل: ${mask(metrics.income)} ${cur}`;
    $('breakEvenRight').textContent = `الثابت الشهري: ${mask(fixedTotal)} ${cur}`;

    // 6-Month Cashflow Chart
    renderSixMonthChart(hideNumbers);

    // Unpaid Fixed Expenses Strip
    const unpaid = state.fixedExpenses.filter(f => f.active !== false && !getFixedPaymentForMonth(f.id, selectedMonth));
    const fixedArea = $('dashUnpaidFixed');
    if (!unpaid.length) {
      fixedArea.innerHTML = `<div class="empty-state" style="padding:22px 12px;"><div class="empty-state-icon">✅</div><div class="empty-state-title">كل المصاريف الثابتة مدفوعة لهذا الشهر</div></div>`;
    } else {
      fixedArea.innerHTML = `<div class="tx-list">` + unpaid.slice(0, 5).map(f => `
        <div class="tx-item">
          <div class="tx-icon expense">📅</div>
          <div class="tx-body">
            <div class="tx-title">${escapeHtml(f.name)}</div>
            <div class="tx-meta"><span>يستحق يوم ${f.dueDay || 1}</span> • <span>${f.defaultAccount === 'bank' ? 'بنك / إنستاباي' : 'كاش'}</span></div>
          </div>
          <div class="tx-right" style="flex-direction:row; align-items:center; gap:8px;">
            <strong class="num" style="font-size:0.9rem;">${formatMoney(f.amount)}</strong>
            ${can('manageFixed') ? `<button type="button" class="btn btn-soft btn-sm" data-payfixed="${f.id}">ادفع</button>` : ''}
          </div>
        </div>
      `).join('') + `</div>`;
    }

    // Recent Transactions
    const monthTxs = state.transactions
      .filter(tx => tx.date && tx.date.startsWith(selectedMonth))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 6);

    const recentArea = $('dashRecentTx');
    if (!monthTxs.length) {
      recentArea.innerHTML = `<div class="empty-state" style="padding:22px 12px;"><div class="empty-state-icon">📒</div><div class="empty-state-title">لا توجد حركات في هذا الشهر بعد</div><button type="button" class="btn btn-primary btn-sm" id="dashEmptyAddBtn">سجّل أول معاملة</button></div>`;
      const btn = $('dashEmptyAddBtn');
      if (btn) btn.addEventListener('click', () => openTxModal());
    } else {
      recentArea.innerHTML = monthTxs.map(tx => renderTxItemHtml(tx, true)).join('');
    }

    // Receivables Snippet
    const pendingToUs = state.receivables.filter(r => !r.settled && r.kind === 'owed_to_us').reduce((s, r) => s + Number(r.amount || 0), 0);
    const pendingWeOwe = state.receivables.filter(r => !r.settled && r.kind === 'we_owe').reduce((s, r) => s + Number(r.amount || 0), 0);
    $('dashReceivablesSummary').innerHTML = `
      <span class="tag tag-income" style="padding:6px 12px; font-size:0.84rem;">💰 لينا عند العملاء: <strong class="num">${mask(pendingToUs)} ${escapeHtml(cur)}</strong></span>
      <span class="tag tag-expense" style="padding:6px 12px; font-size:0.84rem;">🧾 علينا لفريلانسرز / موردين: <strong class="num">${mask(pendingWeOwe)} ${escapeHtml(cur)}</strong></span>
    `;
  }

  function renderExpenseBreakdown(metrics, hideNumbers) {
    const area = $('expenseBreakdownArea');
    $('expenseCatCount').textContent = `${metrics.breakdown.length} بنود`;

    if (hideNumbers) {
      area.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🔒</div><div class="empty-state-title">تم إخفاء تفاصيل المصاريف والأرباح لهذا المستخدم</div></div>`;
      return;
    }

    if (!metrics.breakdown.length) {
      area.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📊</div><div class="empty-state-title">لا توجد مصاريف مسجلة في هذا الشهر</div><div class="empty-state-desc">سجّل مصروفاتك لتظهر النسب والرسم البياني هنا فوراً</div></div>`;
      return;
    }

    const r = 68;
    const circ = 2 * Math.PI * r;
    let offset = 0;

    const segments = metrics.breakdown.map((item, idx) => {
      const len = metrics.expense > 0 ? (item.amount / metrics.expense) * circ : 0;
      const color = CHART_COLORS[idx % CHART_COLORS.length];
      const seg = `<circle class="donut-segment" cx="95" cy="95" r="${r}" stroke="${color}"
        stroke-dasharray="${Math.max(0, len - 2)} ${circ}"
        stroke-dashoffset="${-offset}"
        data-catclick="${escapeHtml(item.name)}">
        <title>${escapeHtml(item.name)}: ${formatMoney(item.amount, true)} (${item.pct}%)</title>
      </circle>`;
      offset += len;
      return seg;
    }).join('');

    const bars = metrics.breakdown.map((item, idx) => {
      const color = CHART_COLORS[idx % CHART_COLORS.length];
      return `
        <button type="button" class="cat-row" data-catclick="${escapeHtml(item.name)}" title="اضغط لعرض حركات هذا البند">
          <div class="cat-row-top">
            <span class="cat-name-wrap">
              <span class="cat-dot" style="background:${color}"></span>
              <span class="cat-name">${escapeHtml(item.name)}</span>
            </span>
            <span class="cat-val-wrap">
              <strong>${formatMoney(item.amount)}</strong>
              <span class="cat-pct">${item.pct}%</span>
            </span>
          </div>
          <div class="cat-bar-track">
            <div class="cat-bar-fill" style="width:${item.pct}%; background:${color}"></div>
          </div>
        </button>
      `;
    }).join('');

    area.innerHTML = `
      <div class="chart-layout">
        <div class="donut-wrap">
          <svg class="donut-svg" viewBox="0 0 190 190" role="img" aria-label="توزيع المصاريف">
            <circle cx="95" cy="95" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="24"/>
            ${segments}
          </svg>
          <div class="donut-center">
            <span class="donut-center-label">إجمالي الصرف</span>
            <span class="donut-center-value">${formatMoney(metrics.expense)}</span>
            <span style="font-size:0.7rem; color:var(--ink-muted);">${escapeHtml(state.settings.currency)}</span>
          </div>
        </div>
        <div class="cat-bars">${bars}</div>
      </div>
    `;
  }

  function renderSixMonthChart(hideNumbers) {
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const ym = shiftMonth(selectedMonth, -i);
      const m = computeMonthMetrics(ym);
      months.push({ ym, label: MONTH_NAMES[Number(ym.split('-')[1]) - 1], inc: m.income, exp: m.expense });
    }
    const maxVal = Math.max(1, ...months.flatMap(m => [m.inc, m.exp]));
    $('sixMonthChart').innerHTML = months.map(m => {
      const incH = hideNumbers ? 12 : Math.max(4, Math.round((m.inc / maxVal) * 108));
      const expH = hideNumbers ? 8 : Math.max(4, Math.round((m.exp / maxVal) * 108));
      return `
        <div class="bar-col" title="${m.label}: دخل ${hideNumbers ? '••' : formatMoney(m.inc)} | مصروف ${hideNumbers ? '••' : formatMoney(m.exp)}">
          <div class="bar-pair">
            <div class="bar-stick inc" style="height:${incH}px"></div>
            <div class="bar-stick exp" style="height:${expH}px"></div>
          </div>
          <span class="bar-month ${m.ym === selectedMonth ? 'current' : ''}">${m.label}</span>
        </div>
      `;
    }).join('');
  }

  function renderTxItemHtml(tx, compact = false) {
    const isInc = tx.type === 'income';
    const isExp = tx.type === 'expense';
    const isTr = tx.type === 'transfer';
    const isAdj = tx.type === 'adjustment';

    const icon = isInc ? '↗' : isExp ? '↙' : isTr ? '⇄' : '⚖';
    const sign = isInc ? '+' : isExp ? '−' : isAdj ? (Number(tx.signedAmount || 0) >= 0 ? '+' : '−') : '';
    const displayAmt = isAdj ? Math.abs(Number(tx.signedAmount !== undefined ? tx.signedAmount : tx.amount)) : Number(tx.amount || 0);

    let accTag = '';
    if (isTr) {
      accTag = `<span class="tag tag-transfer">${tx.fromAccount === 'bank' ? 'بنك ⬅ كاش' : 'كاش ⬅ بنك'}</span>`;
    } else if (tx.account === 'bank') {
      accTag = `<span class="tag tag-neutral">💳 بنك / إنستاباي</span>`;
    } else {
      accTag = `<span class="tag tag-neutral">💵 كاش</span>`;
    }

    const canModify = can('editDeleteTx') || (tx.createdBy === getActiveUser().id && can('addTx'));

    return `
      <div class="tx-item">
        <div class="tx-icon ${tx.type}">${icon}</div>
        <div class="tx-body">
          <div class="tx-title">${escapeHtml(tx.desc || tx.category || 'معاملة')}</div>
          <div class="tx-meta">
            <span>${escapeHtml(tx.category || '')}</span>
            ${tx.service && tx.service !== 'عام' ? `<span>• ${escapeHtml(tx.service)}</span>` : ''}
            ${accTag}
            <span>• ${escapeHtml(tx.date || '')}</span>
            ${tx.createdByName ? `<span>• بواسطة: ${escapeHtml(tx.createdByName)}</span>` : ''}
          </div>
        </div>
        <div class="tx-right">
          <span class="tx-amount ${tx.type}">${sign}${formatMoney(displayAmt)} <small style="font-family:var(--font-ar); font-weight:500;">${escapeHtml(state.settings.currency)}</small></span>
          ${!compact && canModify && !isAdj ? `
            <div class="tx-actions no-print">
              <button type="button" class="tx-action-btn" data-edittx="${tx.id}">تعديل</button>
              <button type="button" class="tx-action-btn del" data-deltx="${tx.id}">حذف</button>
            </div>
          ` : ''}
          ${!compact && isAdj && can('reconcile') ? `
            <div class="tx-actions no-print">
              <button type="button" class="tx-action-btn del" data-deltx="${tx.id}">حذف</button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function getFilteredTransactions() {
    const q = txSearchQuery.trim().toLowerCase();
    return state.transactions
      .filter(tx => tx.date && tx.date.startsWith(selectedMonth))
      .filter(tx => {
        if (txFilter === 'income' || txFilter === 'expense' || txFilter === 'transfer' || txFilter === 'adjustment') {
          return tx.type === txFilter;
        }
        if (txFilter === 'cash') {
          return tx.type === 'transfer' ? (tx.fromAccount === 'cash' || tx.toAccount === 'cash') : tx.account === 'cash';
        }
        if (txFilter === 'bank') {
          return tx.type === 'transfer' ? (tx.fromAccount === 'bank' || tx.toAccount === 'bank') : tx.account === 'bank';
        }
        return true;
      })
      .filter(tx => txCategoryFilter === 'all' || tx.category === txCategoryFilter)
      .filter(tx => txServiceFilter === 'all' || tx.service === txServiceFilter)
      .filter(tx => {
        if (!q) return true;
        return [tx.desc, tx.category, tx.service, tx.createdByName, tx.date].some(f => String(f || '').toLowerCase().includes(q));
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  }

  function renderTransactionsView() {
    const list = getFilteredTransactions();
    $('txCountLabel').textContent = `${list.length} حركة في ${formatMonthLabel(selectedMonth)}`;

    let sumInc = 0, sumExp = 0, sumTr = 0;
    list.forEach(t => {
      if (t.type === 'income') sumInc += Number(t.amount || 0);
      else if (t.type === 'expense') sumExp += Number(t.amount || 0);
      else if (t.type === 'transfer') sumTr += Number(t.amount || 0);
    });

    const cur = state.settings.currency;
    const hide = !can('viewProfit');
    $('txFilteredSummary').innerHTML = `
      <span>دخل القائمة: <strong class="num kpi-positive">${hide ? '••' : formatMoney(sumInc)} ${escapeHtml(cur)}</strong></span>
      <span>• مصاريف القائمة: <strong class="num kpi-negative">${hide ? '••' : formatMoney(sumExp)} ${escapeHtml(cur)}</strong></span>
      <span>• تحويلات داخلية: <strong class="num" style="color:var(--transfer)">${hide ? '••' : formatMoney(sumTr)} ${escapeHtml(cur)}</strong></span>
    `;

    const container = $('txListContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🔍</div><div class="empty-state-title">مفيش حركات مطابقة للبحث أو الفلتر</div><div class="empty-state-desc">جرّب مسح الفلاتر أو إضافة معاملة جديدة</div></div>`;
      return;
    }
    container.innerHTML = list.map(tx => renderTxItemHtml(tx, false)).join('');
  }

  function renderFixedView() {
    const cur = state.settings.currency;
    const active = state.fixedExpenses.filter(f => f.active !== false);
    let total = 0, paid = 0;

    const cards = active.map(f => {
      const payment = getFixedPaymentForMonth(f.id, selectedMonth);
      total += Number(f.amount || 0);
      if (payment) paid += Number(payment.amount || f.amount || 0);

      return `
        <div class="fixed-card ${payment ? 'paid' : ''}">
          <div class="fixed-top">
            <div>
              <div class="fixed-name">${escapeHtml(f.name)}</div>
              <div class="fixed-sub">${escapeHtml(f.category)} • يوم ${f.dueDay || 1} من كل شهر</div>
            </div>
            <span class="tag ${payment ? 'tag-income' : 'tag-warn'}">${payment ? '✓ مدفوع' : 'غير مدفوع'}</span>
          </div>
          <div class="fixed-amount">${formatMoney(f.amount)} <small style="font-family:var(--font-ar); font-size:0.78rem; font-weight:500;">${escapeHtml(cur)}</small></div>
          <div class="fixed-footer">
            <span style="font-size:0.78rem; color:var(--ink-muted);">
              ${payment ? `دُفع (${payment.account === 'bank' ? 'بنك' : 'كاش'}) يوم ${payment.date}` : `المفضل: ${f.defaultAccount === 'bank' ? 'بنك / إنستاباي' : 'كاش'}`}
            </span>
            <div style="display:flex; gap:6px;">
              ${!payment && can('manageFixed') ? `<button type="button" class="btn btn-primary btn-sm" data-payfixed="${f.id}">سجّل الدفع</button>` : ''}
              ${can('manageFixed') ? `<button type="button" class="btn btn-secondary btn-sm" data-editfixed="${f.id}">تعديل</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    $('fixedTotalVal').innerHTML = `${formatMoney(total)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('fixedPaidVal').innerHTML = `${formatMoney(paid)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('fixedRemVal').innerHTML = `${formatMoney(Math.max(0, total - paid))} <span class="kpi-currency">${escapeHtml(cur)}</span>`;

    $('fixedListContainer').innerHTML = cards || `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-state-icon">📅</div><div class="empty-state-title">لم تضف أي مصاريف ثابتة بعد</div><div class="empty-state-desc">أضف الإيجار، المرتبات، الإنترنت، وأقساط المعدات لتتابعها كل شهر بسهولة</div></div>`;
  }

  function renderReconcileView() {
    const bal = computeBalances();
    const cur = state.settings.currency;
    $('reconCashExpected').textContent = `${formatMoney(bal.cash)} ${cur}`;
    $('reconBankExpected').textContent = `${formatMoney(bal.bank)} ${cur}`;
    updateReconDiffPreview('cash');
    updateReconDiffPreview('bank');

    const hist = [...state.reconciliations].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!hist.length) {
      $('reconHistoryContainer').innerHTML = `<div class="empty-state" style="padding:20px;"><div class="empty-state-title">لا توجد عمليات جرد مسجلة بعد</div></div>`;
      return;
    }
    $('reconHistoryContainer').innerHTML = `
      <table class="data-table">
        <thead>
          <tr><th>التاريخ</th><th>الحساب</th><th>الدفتري</th><th>الفعلي</th><th>الفرق</th><th>ملاحظة</th><th>بواسطة</th></tr>
        </thead>
        <tbody>
          ${hist.map(r => `
            <tr>
              <td class="num">${escapeHtml(r.date)}</td>
              <td>${r.account === 'bank' ? '💳 بنك / إنستاباي' : '💵 خزنة كاش'}</td>
              <td class="num">${formatMoney(r.expected)}</td>
              <td class="num">${formatMoney(r.actual)}</td>
              <td><span class="tag ${r.diff === 0 ? 'tag-income' : r.diff > 0 ? 'tag-transfer' : 'tag-expense'}">${r.diff === 0 ? 'متطابق' : (r.diff > 0 ? `زيادة +${formatMoney(r.diff)}` : `عجز ${formatMoney(r.diff)}`)}</span></td>
              <td>${escapeHtml(r.note || '—')}</td>
              <td>${escapeHtml(r.byName || '—')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  function updateReconDiffPreview(acc) {
    const bal = computeBalances();
    const expected = acc === 'bank' ? bal.bank : bal.cash;
    const input = $(acc === 'bank' ? 'reconBankActual' : 'reconCashActual');
    const box = $(acc === 'bank' ? 'reconBankDiffBox' : 'reconCashDiffBox');
    const raw = input.value;
    if (raw === '' || isNaN(Number(raw))) {
      box.className = 'recon-diff balanced';
      box.innerHTML = `<span>اكتب الرصيد الفعلي لحساب الفرق</span><span class="num">—</span>`;
      return;
    }
    const diff = Number((Number(raw) - expected).toFixed(2));
    if (Math.abs(diff) < 0.01) {
      box.className = 'recon-diff balanced';
      box.innerHTML = `<span>✓ متطابق تماماً</span><span class="num">0 ${escapeHtml(state.settings.currency)}</span>`;
    } else if (diff > 0) {
      box.className = 'recon-diff surplus';
      box.innerHTML = `<span>↑ يوجد زيادة في الرصيد</span><span class="num">+${formatMoney(diff)} ${escapeHtml(state.settings.currency)}</span>`;
    } else {
      box.className = 'recon-diff shortage';
      box.innerHTML = `<span>↓ يوجد عجز (نقص) في الرصيد</span><span class="num">${formatMoney(diff)} ${escapeHtml(state.settings.currency)}</span>`;
    }
  }

  function renderReceivablesView() {
    const cur = state.settings.currency;
    const owedToUs = state.receivables.filter(r => !r.settled && r.kind === 'owed_to_us').reduce((s, r) => s + Number(r.amount || 0), 0);
    const weOwe = state.receivables.filter(r => !r.settled && r.kind === 'we_owe').reduce((s, r) => s + Number(r.amount || 0), 0);

    $('recOwedToUsVal').innerHTML = `${formatMoney(owedToUs)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;
    $('recWeOweVal').innerHTML = `${formatMoney(weOwe)} <span class="kpi-currency">${escapeHtml(cur)}</span>`;

    const list = [...state.receivables].sort((a, b) => Number(a.settled) - Number(b.settled) || (b.createdAt || 0) - (a.createdAt || 0));
    if (!list.length) {
      $('receivablesListContainer').innerHTML = `<div class="empty-state"><div class="empty-state-icon">🧾</div><div class="empty-state-title">لا توجد مستحقات أو ديون مسجلة</div></div>`;
      return;
    }

    $('receivablesListContainer').innerHTML = list.map(r => {
      const isToUs = r.kind === 'owed_to_us';
      return `
        <div class="tx-item" style="${r.settled ? 'opacity:0.55;' : ''}">
          <div class="tx-icon ${isToUs ? 'income' : 'expense'}">${isToUs ? '💰' : '🧾'}</div>
          <div class="tx-body">
            <div class="tx-title">${escapeHtml(r.party)} ${r.settled ? '<span class="tag tag-neutral">تمت التسوية ✓</span>' : ''}</div>
            <div class="tx-meta">
              <span class="tag ${isToUs ? 'tag-income' : 'tag-expense'}">${isToUs ? 'لينا عند عميل' : 'علينا لمورد/فريلانسر'}</span>
              ${r.dueDate ? `<span>• يستحق: ${escapeHtml(r.dueDate)}</span>` : ''}
              ${r.note ? `<span>• ${escapeHtml(r.note)}</span>` : ''}
            </div>
          </div>
          <div class="tx-right" style="gap:6px;">
            <strong class="tx-amount ${isToUs ? 'income' : 'expense'}">${formatMoney(r.amount)} ${escapeHtml(cur)}</strong>
            <div class="tx-actions no-print">
              ${!r.settled && can('addTx') ? `<button type="button" class="btn btn-soft btn-sm" data-settlerec="${r.id}">${isToUs ? 'تم التحصيل' : 'تم الدفع'}</button>` : ''}
              ${can('editDeleteTx') ? `<button type="button" class="tx-action-btn del" data-delrec="${r.id}">حذف</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderSettingsView() {
    // Sync provider inputs
    const cfg = syncEngine.config;
    document.querySelectorAll('#syncProviderTabs .seg-btn').forEach(btn => {
      const active = btn.dataset.provider === cfg.provider;
      btn.classList.toggle('active', active);
      btn.classList.toggle('transfer', active);
    });
    ['local', 'supabase', 'firebase'].forEach(p => {
      $(`syncPanel-${p}`).classList.toggle('hidden', p !== cfg.provider);
    });
    $('sbUrl').value = cfg.sbUrl || '';
    $('sbKey').value = cfg.sbKey || '';
    $('sbWorkspaceId').value = cfg.workspaceId || 'camgraphy-studio-main';
    $('sbPasscode').value = cfg.passcode || '';
    $('fbConfigJson').value = cfg.fbConfigJson || '';
    $('fbWorkspaceId').value = cfg.workspaceId || 'camgraphy-studio-main';
    $('fbPasscode').value = cfg.passcode || '';

    // Team list
    $('teamListContainer').innerHTML = state.team.map(m => {
      const permsCount = m.role === 'owner' ? PERM_DEFS.length : PERM_DEFS.filter(p => m.perms && m.perms[p.key]).length;
      const isCurrent = m.id === getActiveUser().id;
      return `
        <div class="member-card">
          <div class="member-info">
            <div class="user-avatar" style="width:40px; height:40px;">${escapeHtml((m.name || 'م').charAt(0))}</div>
            <div>
              <div style="font-weight:700; font-size:0.94rem;">
                ${escapeHtml(m.name)}
                ${isCurrent ? '<span class="tag tag-brand">أنت الآن</span>' : ''}
              </div>
              <div style="font-size:0.78rem; color:var(--ink-muted);">
                ${ROLE_LABELS[m.role] || m.role} • PIN: ${can('manageTeamSync') ? escapeHtml(m.pin || '----') : '••••'} • ${permsCount}/${PERM_DEFS.length} صلاحيات
              </div>
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${!isCurrent ? `<button type="button" class="btn btn-soft btn-sm" data-switchuser="${m.id}">تبديل لهذا الحساب</button>` : ''}
            ${can('manageTeamSync') ? `<button type="button" class="btn btn-secondary btn-sm" data-editmember="${m.id}">تعديل الصلاحيات</button>` : ''}
            ${can('manageTeamSync') && m.role !== 'owner' && state.team.length > 1 ? `<button type="button" class="btn btn-danger btn-sm" data-delmember="${m.id}">حذف</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    // Audit log
    $('auditCountTag').textContent = `${state.auditLog.length} عملية`;
    if (!state.auditLog.length) {
      $('auditLogContainer').innerHTML = `<div class="empty-state" style="padding:18px;"><div class="empty-state-title">لا توجد عمليات مسجلة في السجل بعد</div></div>`;
    } else {
      $('auditLogContainer').innerHTML = `
        <table class="data-table">
          <thead><tr><th>الوقت</th><th>المستخدم</th><th>الدور</th><th>الإجراء</th><th>التفاصيل</th></tr></thead>
          <tbody>
            ${state.auditLog.slice(0, 40).map(a => `
              <tr>
                <td class="num" style="font-size:0.78rem;">${formatDateTime(a.ts)}</td>
                <td><strong>${escapeHtml(a.userName)}</strong></td>
                <td><span class="tag tag-neutral">${ROLE_LABELS[a.role] || a.role}</span></td>
                <td>${escapeHtml(a.action)}</td>
                <td style="white-space:normal; min-width:200px;">${escapeHtml(a.details)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }
  }

  /* -------------------- Navigation -------------------- */
  function switchView(view) {
    if (!PAGE_META[view]) view = 'dashboard';
    activeView = view;
    document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
    $(`view-${view}`).classList.add('active');

    document.querySelectorAll('.nav-item, .bnav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });

    $('pageTitle').textContent = PAGE_META[view].title;
    $('pageSubtitle').textContent = `${state.settings.studioName} — ${PAGE_META[view].subtitle}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function switchReconcileSubtab(subtab) {
    activeReconcileSubtab = subtab;
    document.querySelectorAll('#view-reconcile .subtab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.subtab === subtab);
    });
    $('subpanel-cashbank').classList.toggle('hidden', subtab !== 'cashbank');
    $('subpanel-receivables').classList.toggle('hidden', subtab !== 'receivables');
  }

  /* -------------------- Modals -------------------- */
  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  function populateTxCategories(type, selected = '') {
    const cats = type === 'income' ? INCOME_CATS : EXPENSE_CATS;
    $('txCategorySelect').innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (selected && cats.includes(selected)) $('txCategorySelect').value = selected;
  }

  function setModalTxType(type) {
    currentModalTxType = type;
    document.querySelectorAll('#txTypeControl .seg-btn').forEach(btn => {
      btn.classList.remove('active', 'income', 'expense', 'transfer');
      if (btn.dataset.txtype === type) btn.classList.add('active', type);
    });
    const isTr = type === 'transfer';
    $('txSingleAccountWrap').classList.toggle('hidden', isTr);
    $('txCatServiceRow').classList.toggle('hidden', isTr);
    $('txTransferWrap').classList.toggle('hidden', !isTr);
    if (!isTr) {
      $('txAccountLabel').textContent = type === 'income' ? 'تم استلام الفلوس في:' : 'اتدفع من:';
      populateTxCategories(type);
    }
  }

  function openTxModal(editTx = null) {
    if (!editTx && !requirePerm('addTx')) return;
    $('txForm').reset();
    $('txEditId').value = editTx ? editTx.id : '';
    $('txModalTitle').textContent = editTx ? 'تعديل المعاملة' : 'تسجيل معاملة جديدة';
    $('txCurrencyLabel').textContent = state.settings.currency;

    if (editTx) {
      setModalTxType(editTx.type);
      $('txAmountInput').value = editTx.amount;
      $('txDescInput').value = editTx.desc || '';
      $('txDateInput').value = editTx.date || todayStr();
      if (editTx.type === 'transfer') {
        currentModalDir = `${editTx.fromAccount}_to_${editTx.toAccount}`;
        document.querySelectorAll('#txTransferWrap .pill-opt').forEach(p => p.classList.toggle('active', p.dataset.dir === currentModalDir));
      } else {
        currentModalAcc = editTx.account || 'cash';
        document.querySelectorAll('#txSingleAccountWrap .pill-opt').forEach(p => p.classList.toggle('active', p.dataset.acc === currentModalAcc));
        populateTxCategories(editTx.type, editTx.category);
        $('txServiceSelect').value = editTx.service || 'تصوير';
      }
    } else {
      setModalTxType('income');
      currentModalAcc = 'cash';
      currentModalDir = 'bank_to_cash';
      document.querySelectorAll('#txSingleAccountWrap .pill-opt').forEach(p => p.classList.toggle('active', p.dataset.acc === 'cash'));
      document.querySelectorAll('#txTransferWrap .pill-opt').forEach(p => p.classList.toggle('active', p.dataset.dir === 'bank_to_cash'));
      $('txDateInput').value = todayStr();
    }
    openModal('txModal');
  }

  function openFixedModal(item = null) {
    if (!requirePerm('manageFixed')) return;
    $('fixedForm').reset();
    $('fixedEditId').value = item ? item.id : '';
    $('fixedModalTitle').textContent = item ? 'تعديل مصروف ثابت' : 'إضافة مصروف ثابت جديد';
    $('fixedCatSelect').innerHTML = EXPENSE_CATS.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (item) {
      $('fixedNameInput').value = item.name;
      $('fixedAmountInput').value = item.amount;
      $('fixedDueDayInput').value = item.dueDay || 1;
      $('fixedCatSelect').value = item.category || EXPENSE_CATS[0];
      $('fixedDefaultAccSelect').value = item.defaultAccount || 'bank';
    }
    openModal('fixedModal');
  }

  function openPayFixedModal(fixedId) {
    if (!requirePerm('manageFixed')) return;
    const item = state.fixedExpenses.find(f => f.id === fixedId);
    if (!item) return;
    pendingPayFixedId = fixedId;
    $('payFixedDesc').textContent = `تسجيل دفع "${item.name}" لشهر ${formatMonthLabel(selectedMonth)}`;
    $('payFixedAmount').value = item.amount;
    document.querySelectorAll('#payFixedAccToggle .pill-opt').forEach(p => {
      p.classList.toggle('active', p.dataset.acc === (item.defaultAccount || 'bank'));
    });
    openModal('payFixedModal');
  }

  function openMemberModal(member = null) {
    if (!requirePerm('manageTeamSync')) return;
    $('memberForm').reset();
    $('memberEditId').value = member ? member.id : '';
    $('memberModalTitle').textContent = member ? 'تعديل المستخدم والصلاحيات' : 'إضافة مستخدم جديد للفريق';
    const perms = member ? { ...ROLE_DEFAULT_PERMS[member.role], ...(member.perms || {}) } : { ...ROLE_DEFAULT_PERMS.staff };

    if (member) {
      $('memberNameInput').value = member.name;
      $('memberPinInput').value = member.pin || '';
      $('memberRoleSelect').value = member.role;
    } else {
      $('memberRoleSelect').value = 'staff';
      $('memberPinInput').value = String(Math.floor(1000 + Math.random() * 9000));
    }

    renderMemberPermsCheckboxes(perms);
    openModal('memberModal');
  }

  function renderMemberPermsCheckboxes(perms) {
    $('memberPermsGrid').innerHTML = PERM_DEFS.map(p => `
      <label class="perm-check">
        <input type="checkbox" data-permkey="${p.key}" ${perms[p.key] ? 'checked' : ''}>
        <span>${p.label}</span>
      </label>
    `).join('');
  }

  /* -------------------- PIN Lock Screen -------------------- */
  function openPinLock() {
    pinBuffer = '';
    $('pinError').textContent = '';
    updatePinDots();
    const sel = $('pinMemberSelect');
    sel.innerHTML = state.team.filter(m => m.active !== false).map(m =>
      `<option value="${m.id}">${escapeHtml(m.name)} (${ROLE_LABELS[m.role] || m.role})</option>`
    ).join('');
    sel.value = getActiveUser().id;
    $('pinOverlay').classList.remove('hidden');
  }

  function updatePinDots() {
    document.querySelectorAll('#pinDots .pin-dot').forEach((dot, idx) => {
      dot.classList.toggle('filled', idx < pinBuffer.length);
    });
  }

  function handlePinDigit(d) {
    if (pinBuffer.length >= 4) return;
    pinBuffer += d;
    updatePinDots();
    if (pinBuffer.length === 4) {
      const targetId = $('pinMemberSelect').value;
      const member = state.team.find(m => m.id === targetId);
      if (member && String(member.pin) === pinBuffer) {
        activeUserId = member.id;
        localStorage.setItem(ACTIVE_USER_KEY, activeUserId);
        $('pinOverlay').classList.add('hidden');
        renderAll();
        toast(`أهلاً يا ${member.name} 👋`, 'success');
      } else {
        $('pinError').textContent = 'رمز الدخول غير صحيح، حاول مرة أخرى';
        setTimeout(() => { pinBuffer = ''; updatePinDots(); }, 350);
      }
    }
  }

  /* -------------------- Export CSV / JSON / Print -------------------- */
  function exportCsv(transactions, filename) {
    if (!requirePerm('exportReports')) return;
    const headers = ['التاريخ', 'النوع', 'الوصف', 'البند', 'القسم', 'الحساب', 'المبلغ', 'المستخدم'];
    const typeAr = { income: 'دخل', expense: 'مصروف', transfer: 'تحويل داخلي', adjustment: 'تسوية جرد' };
    const rows = transactions.map(tx => {
      const acc = tx.type === 'transfer'
        ? (tx.fromAccount === 'bank' ? 'بنك إلى كاش' : 'كاش إلى بنك')
        : (tx.account === 'bank' ? 'بنك / إنستاباي' : 'كاش');
      const amt = tx.type === 'adjustment' ? (tx.signedAmount ?? tx.amount) : tx.amount;
      return [tx.date, typeAr[tx.type] || tx.type, tx.desc || '', tx.category || '', tx.service || '', acc, amt, tx.createdByName || ''];
    });
    const csv = '\uFEFF' + [headers, ...rows]
      .map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('تم تصدير ملف Excel (CSV عربي) بنجاح ✓', 'success');
  }

  function exportJsonBackup() {
    if (!requirePerm('exportReports')) return;
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `camgraphy-studio-backup-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('تم تحميل النسخة الاحتياطية JSON ✓', 'success');
  }

  /* -------------------- Event Listeners -------------------- */
  function bindEvents() {
    // Navigation
    document.querySelectorAll('.nav-item, .bnav-item').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.body.addEventListener('click', (e) => {
      const goto = e.target.closest('[data-goto]');
      if (goto) {
        switchView(goto.dataset.goto);
        if (goto.dataset.subtab) switchReconcileSubtab(goto.dataset.subtab);
        return;
      }

      const closeBtn = e.target.closest('[data-close]');
      if (closeBtn) {
        closeModal(closeBtn.dataset.close);
        return;
      }

      const catClick = e.target.closest('[data-catclick]');
      if (catClick) {
        txCategoryFilter = catClick.dataset.catclick;
        txFilter = 'expense';
        document.querySelectorAll('#txFilterChips .chip').forEach(c => c.classList.toggle('active', c.dataset.txfilter === 'expense'));
        switchView('transactions');
        renderTransactionsView();
        return;
      }

      const editTxBtn = e.target.closest('[data-edittx]');
      if (editTxBtn) {
        const tx = state.transactions.find(t => t.id === editTxBtn.dataset.edittx);
        if (tx) openTxModal(tx);
        return;
      }

      const delTxBtn = e.target.closest('[data-deltx]');
      if (delTxBtn) {
        const id = delTxBtn.dataset.deltx;
        const tx = state.transactions.find(t => t.id === id);
        if (!tx) return;
        const allowed = can('editDeleteTx') || (tx.createdBy === getActiveUser().id && can('addTx')) || (tx.type === 'adjustment' && can('reconcile'));
        if (!allowed) return toast('ليس لديك صلاحية حذف هذه الحركة', 'error');
        if (!confirm(`متأكد من حذف "${tx.desc || tx.category}" بمبلغ ${formatMoney(tx.amount, true)}؟`)) return;
        state.transactions = state.transactions.filter(t => t.id !== id);
        persistState({ audit: { action: 'حذف معاملة', details: `${tx.desc || tx.category} (${formatMoney(tx.amount, true)})` } });
        renderAll();
        toast('تم حذف المعاملة', 'success');
        return;
      }

      const payFixedBtn = e.target.closest('[data-payfixed]');
      if (payFixedBtn) {
        openPayFixedModal(payFixedBtn.dataset.payfixed);
        return;
      }

      const editFixedBtn = e.target.closest('[data-editfixed]');
      if (editFixedBtn) {
        const item = state.fixedExpenses.find(f => f.id === editFixedBtn.dataset.editfixed);
        if (item) openFixedModal(item);
        return;
      }

      const settleBtn = e.target.closest('[data-settlerec]');
      if (settleBtn) {
        const rec = state.receivables.find(r => r.id === settleBtn.dataset.settlerec);
        if (!rec) return;
        pendingSettleRecId = rec.id;
        $('settleRecTitle').textContent = rec.kind === 'owed_to_us' ? 'تأكيد تحصيل مستحق من عميل' : 'تأكيد دفع مستحق لفريلانسر/مورد';
        $('settleRecDesc').textContent = `${rec.party} — ${formatMoney(rec.amount, true)}`;
        openModal('settleRecModal');
        return;
      }

      const delRecBtn = e.target.closest('[data-delrec]');
      if (delRecBtn) {
        if (!requirePerm('editDeleteTx')) return;
        const rec = state.receivables.find(r => r.id === delRecBtn.dataset.delrec);
        if (!rec || !confirm(`حذف مستحق "${rec.party}"؟`)) return;
        state.receivables = state.receivables.filter(r => r.id !== rec.id);
        persistState({ audit: { action: 'حذف مستحق', details: `${rec.party} (${formatMoney(rec.amount, true)})` } });
        renderAll();
        return;
      }

      const swBtn = e.target.closest('[data-switchuser]');
      if (swBtn) {
        const target = state.team.find(m => m.id === swBtn.dataset.switchuser);
        if (!target) return;
        if (state.settings.pinLockEnabled) {
          openPinLock();
          $('pinMemberSelect').value = target.id;
        } else {
          activeUserId = target.id;
          localStorage.setItem(ACTIVE_USER_KEY, activeUserId);
          renderAll();
          toast(`تم التبديل إلى: ${target.name}`, 'success');
        }
        return;
      }

      const editMemBtn = e.target.closest('[data-editmember]');
      if (editMemBtn) {
        const m = state.team.find(x => x.id === editMemBtn.dataset.editmember);
        if (m) openMemberModal(m);
        return;
      }

      const delMemBtn = e.target.closest('[data-delmember]');
      if (delMemBtn) {
        if (!requirePerm('manageTeamSync')) return;
        const m = state.team.find(x => x.id === delMemBtn.dataset.delmember);
        if (!m || !confirm(`حذف المستخدم "${m.name}"؟`)) return;
        state.team = state.team.filter(x => x.id !== m.id);
        persistState({ audit: { action: 'حذف مستخدم', details: m.name } });
        renderAll();
        toast('تم حذف المستخدم', 'success');
      }
    });

    // Close modal when clicking backdrop
    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.add('hidden');
      });
    });

    // Escape closes modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.add('hidden'));
      }
    });

    // Topbar buttons
    $('prevMonthBtn').addEventListener('click', () => { selectedMonth = shiftMonth(selectedMonth, -1); renderAll(); });
    $('nextMonthBtn').addEventListener('click', () => { selectedMonth = shiftMonth(selectedMonth, 1); renderAll(); });
    $('sidebarAddBtn').addEventListener('click', () => openTxModal());
    $('mobileFabBtn').addEventListener('click', () => openTxModal());
    $('txViewAddBtn').addEventListener('click', () => openTxModal());
    $('syncStatusBtn').addEventListener('click', () => {
      switchView('settings');
      $('syncSectionCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    $('themeToggleBtn').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });
    $('lockBtn').addEventListener('click', openPinLock);
    $('userSwitchBtn').addEventListener('click', openPinLock);

    // PIN Pad
    $('pinPad').addEventListener('click', (e) => {
      const btn = e.target.closest('.pin-key');
      if (!btn) return;
      if (btn.dataset.digit !== undefined) handlePinDigit(btn.dataset.digit);
      else if (btn.dataset.action === 'clear') { pinBuffer = ''; updatePinDots(); }
      else if (btn.dataset.action === 'back') { pinBuffer = pinBuffer.slice(0, -1); updatePinDots(); }
    });

    // Tx modal segmented controls
    document.querySelectorAll('#txTypeControl .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => setModalTxType(btn.dataset.txtype));
    });
    document.querySelectorAll('#txSingleAccountWrap .pill-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        currentModalAcc = btn.dataset.acc;
        document.querySelectorAll('#txSingleAccountWrap .pill-opt').forEach(p => p.classList.toggle('active', p === btn));
      });
    });
    document.querySelectorAll('#txTransferWrap .pill-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        currentModalDir = btn.dataset.dir;
        document.querySelectorAll('#txTransferWrap .pill-opt').forEach(p => p.classList.toggle('active', p === btn));
      });
    });

    // Save Transaction Form
    $('txForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = Number($('txAmountInput').value);
      if (!amount || amount <= 0) return toast('أدخل مبلغ صحيح أكبر من صفر', 'error');
      const editId = $('txEditId').value;
      const u = getActiveUser();
      const date = $('txDateInput').value || todayStr();
      const desc = $('txDescInput').value.trim();

      let obj;
      if (currentModalTxType === 'transfer') {
        const [fromAccount, toAccount] = currentModalDir === 'cash_to_bank' ? ['cash', 'bank'] : ['bank', 'cash'];
        obj = {
          type: 'transfer', amount, fromAccount, toAccount, account: fromAccount,
          category: 'تحويل داخلي', service: 'عام',
          desc: desc || (fromAccount === 'bank' ? 'سحب من البنك للخزنة' : 'إيداع من الخزنة للبنك'),
          date
        };
      } else {
        obj = {
          type: currentModalTxType, amount, account: currentModalAcc,
          category: $('txCategorySelect').value,
          service: $('txServiceSelect').value,
          desc: desc || $('txCategorySelect').value,
          date
        };
      }

      if (editId) {
        const idx = state.transactions.findIndex(t => t.id === editId);
        if (idx >= 0) {
          state.transactions[idx] = { ...state.transactions[idx], ...obj, updatedAt: Date.now(), updatedByName: u.name };
          persistState({ audit: { action: 'تعديل معاملة', details: `${obj.desc} — ${formatMoney(amount, true)}` } });
        }
        toast('تم تعديل المعاملة وحفظها ✓', 'success');
      } else {
        state.transactions.unshift({
          id: uid('tx'), ...obj,
          createdBy: u.id, createdByName: u.name, createdAt: Date.now()
        });
        persistState({ audit: { action: obj.type === 'income' ? 'إضافة دخل' : obj.type === 'expense' ? 'إضافة مصروف' : 'تحويل داخلي', details: `${obj.desc} — ${formatMoney(amount, true)}` } });
        toast('تم تسجيل المعاملة لحظياً ✓', 'success');
      }

      selectedMonth = date.slice(0, 7);
      closeModal('txModal');
      renderAll();
    });

    // Transaction filters
    $('txSearchInput').addEventListener('input', (e) => { txSearchQuery = e.target.value; renderTransactionsView(); });
    $('txCategoryFilter').addEventListener('change', (e) => { txCategoryFilter = e.target.value; renderTransactionsView(); });
    $('txServiceFilter').addEventListener('change', (e) => { txServiceFilter = e.target.value; renderTransactionsView(); });
    document.querySelectorAll('#txFilterChips .chip').forEach(btn => {
      btn.addEventListener('click', () => {
        txFilter = btn.dataset.txfilter;
        document.querySelectorAll('#txFilterChips .chip').forEach(c => c.classList.toggle('active', c === btn));
        renderTransactionsView();
      });
    });

    // Exports & Print
    $('exportCsvBtn').addEventListener('click', () => exportCsv(getFilteredTransactions(), `camgraphy-studio-${selectedMonth}.csv`));
    $('settingsExportCsvBtn').addEventListener('click', () => exportCsv(state.transactions, `camgraphy-studio-all-${todayStr()}.csv`));
    $('printReportBtn').addEventListener('click', () => { if (requirePerm('exportReports')) window.print(); });
    $('settingsPrintBtn').addEventListener('click', () => { if (requirePerm('exportReports')) { switchView('dashboard'); setTimeout(() => window.print(), 250); } });
    $('settingsExportJsonBtn').addEventListener('click', exportJsonBackup);
    $('importJsonInput').addEventListener('change', async (e) => {
      if (!requirePerm('manageTeamSync')) return;
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || !Array.isArray(parsed.transactions)) throw new Error('Invalid');
        state = normalizeState(parsed);
        persistState({ audit: { action: 'استرجاع نسخة احتياطية', details: file.name } });
        renderAll();
        toast('تم استرجاع النسخة الاحتياطية بنجاح ✓', 'success');
      } catch (err) {
        toast('ملف النسخة الاحتياطية غير صالح', 'error');
      }
      e.target.value = '';
    });

    // Fixed Expenses
    $('addFixedBtn').addEventListener('click', () => openFixedModal());
    $('fixedForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!requirePerm('manageFixed')) return;
      const id = $('fixedEditId').value;
      const data = {
        name: $('fixedNameInput').value.trim(),
        amount: Number($('fixedAmountInput').value),
        dueDay: Number($('fixedDueDayInput').value) || 1,
        category: $('fixedCatSelect').value,
        defaultAccount: $('fixedDefaultAccSelect').value,
        active: true
      };
      if (id) {
        const idx = state.fixedExpenses.findIndex(f => f.id === id);
        if (idx >= 0) state.fixedExpenses[idx] = { ...state.fixedExpenses[idx], ...data };
      } else {
        state.fixedExpenses.push({ id: uid('fx'), ...data });
      }
      persistState({ audit: { action: id ? 'تعديل مصروف ثابت' : 'إضافة مصروف ثابت', details: `${data.name} — ${formatMoney(data.amount, true)}` } });
      closeModal('fixedModal');
      renderAll();
      toast('تم حفظ المصروف الثابت ✓', 'success');
    });

    document.querySelectorAll('#payFixedAccToggle .pill-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#payFixedAccToggle .pill-opt').forEach(p => p.classList.toggle('active', p === btn));
      });
    });

    $('confirmPayFixedBtn').addEventListener('click', () => {
      if (!pendingPayFixedId) return;
      const item = state.fixedExpenses.find(f => f.id === pendingPayFixedId);
      if (!item) return;
      const amt = Number($('payFixedAmount').value) || Number(item.amount);
      const accBtn = document.querySelector('#payFixedAccToggle .pill-opt.active');
      const account = accBtn ? accBtn.dataset.acc : 'bank';
      const u = getActiveUser();

      state.transactions.unshift({
        id: uid('tx'),
        type: 'expense',
        amount: amt,
        account,
        category: item.category,
        service: 'عام',
        desc: item.name,
        date: todayStr().startsWith(selectedMonth) ? todayStr() : `${selectedMonth}-${String(Math.min(28, item.dueDay || 1)).padStart(2, '0')}`,
        fixedId: item.id,
        fixedMonth: selectedMonth,
        createdBy: u.id, createdByName: u.name, createdAt: Date.now()
      });

      persistState({ audit: { action: 'دفع مصروف ثابت', details: `${item.name} — ${formatMoney(amt, true)} (${account === 'bank' ? 'بنك' : 'كاش'})` } });
      closeModal('payFixedModal');
      renderAll();
      toast(`تم تسجيل دفع "${item.name}" ✓`, 'success');
    });

    // Reconcile Subtabs & Live Diff
    document.querySelectorAll('#view-reconcile .subtab').forEach(btn => {
      btn.addEventListener('click', () => switchReconcileSubtab(btn.dataset.subtab));
    });
    $('reconCashActual').addEventListener('input', () => updateReconDiffPreview('cash'));
    $('reconBankActual').addEventListener('input', () => updateReconDiffPreview('bank'));

    function commitRecon(account) {
      if (!requirePerm('reconcile')) return;
      const input = $(account === 'bank' ? 'reconBankActual' : 'reconCashActual');
      const noteInput = $(account === 'bank' ? 'reconBankNote' : 'reconCashNote');
      if (input.value === '' || isNaN(Number(input.value))) {
        return toast('اكتب الرصيد الفعلي أولاً', 'error');
      }
      const bal = computeBalances();
      const expected = account === 'bank' ? bal.bank : bal.cash;
      const actual = Number(input.value);
      const diff = Number((actual - expected).toFixed(2));
      const note = noteInput.value.trim();
      const u = getActiveUser();

      state.reconciliations.unshift({
        id: uid('rn'), date: todayStr(), account, expected, actual, diff, note, byName: u.name, createdAt: Date.now()
      });

      if (Math.abs(diff) >= 0.01) {
        state.transactions.unshift({
          id: uid('tx'),
          type: 'adjustment',
          amount: Math.abs(diff),
          signedAmount: diff,
          account,
          category: 'تسوية جرد',
          service: 'عام',
          desc: note || (diff > 0 ? 'تسوية جرد — زيادة في الرصيد' : 'تسوية جرد — عجز في الرصيد'),
          date: todayStr(),
          createdBy: u.id, createdByName: u.name, createdAt: Date.now()
        });
      }

      persistState({
        audit: {
          action: account === 'bank' ? 'جرد البنك / إنستاباي' : 'جرد الخزنة كاش',
          details: `الدفتري ${formatMoney(expected)} | الفعلي ${formatMoney(actual)} | الفرق ${diff >= 0 ? '+' : ''}${formatMoney(diff)}`
        }
      });

      input.value = '';
      noteInput.value = '';
      renderAll();
      toast(Math.abs(diff) < 0.01 ? 'الرصيد متطابق تماماً وتم توثيق الجرد ✓' : 'تم اعتماد تسوية الجرد بدون التأثير على صافي الربح ✓', 'success');
    }

    $('commitCashReconBtn').addEventListener('click', () => commitRecon('cash'));
    $('commitBankReconBtn').addEventListener('click', () => commitRecon('bank'));

    // Receivables
    $('addReceivableBtn').addEventListener('click', () => {
      if (!requirePerm('addTx')) return;
      $('recForm').reset();
      openModal('recModal');
    });
    document.querySelectorAll('#recKindToggle .pill-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#recKindToggle .pill-opt').forEach(p => p.classList.toggle('active', p === btn));
      });
    });
    $('recForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const kindBtn = document.querySelector('#recKindToggle .pill-opt.active');
      const rec = {
        id: uid('rec'),
        kind: kindBtn ? kindBtn.dataset.kind : 'owed_to_us',
        party: $('recPartyInput').value.trim(),
        amount: Number($('recAmountInput').value),
        dueDate: $('recDueDateInput').value,
        note: $('recNoteInput').value.trim(),
        settled: false,
        createdAt: Date.now()
      };
      state.receivables.unshift(rec);
      persistState({ audit: { action: 'إضافة مستحق/دين', details: `${rec.party} — ${formatMoney(rec.amount, true)}` } });
      closeModal('recModal');
      renderAll();
      toast('تم حفظ المستحق ✓', 'success');
    });
    document.querySelectorAll('#settleRecAccToggle .pill-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#settleRecAccToggle .pill-opt').forEach(p => p.classList.toggle('active', p === btn));
      });
    });
    $('confirmSettleRecBtn').addEventListener('click', () => {
      const rec = state.receivables.find(r => r.id === pendingSettleRecId);
      if (!rec) return;
      const accBtn = document.querySelector('#settleRecAccToggle .pill-opt.active');
      const account = accBtn ? accBtn.dataset.acc : 'bank';
      const u = getActiveUser();
      rec.settled = true;
      rec.settledAt = Date.now();
      state.transactions.unshift({
        id: uid('tx'),
        type: rec.kind === 'owed_to_us' ? 'income' : 'expense',
        amount: rec.amount,
        account,
        category: rec.kind === 'owed_to_us' ? 'جلسات تصوير' : 'مرتبات وفريلانسرز',
        service: 'عام',
        desc: `${rec.kind === 'owed_to_us' ? 'تحصيل مستحق من' : 'دفع مستحق لـ'} ${rec.party}${rec.note ? ` (${rec.note})` : ''}`,
        date: todayStr(),
        createdBy: u.id, createdByName: u.name, createdAt: Date.now()
      });
      persistState({ audit: { action: 'تسوية مستحق', details: `${rec.party} — ${formatMoney(rec.amount, true)}` } });
      closeModal('settleRecModal');
      renderAll();
      toast('تمت التسوية وتسجيل المعاملة ✓', 'success');
    });

    // Studio Branding & Logo Upload
    $('logoFileInput').addEventListener('change', (e) => {
      if (!requirePerm('manageTeamSync')) return;
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const size = 256;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0F5C4D';
          ctx.fillRect(0, 0, size, size);
          // Center crop cover
          const ratio = Math.max(size / img.width, size / img.height);
          const w = img.width * ratio;
          const h = img.height * ratio;
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          state.settings.logoDataUrl = canvas.toDataURL('image/png', 0.9);
          persistState({ audit: { action: 'تحديث لوجو الاستوديو', details: file.name } });
          applyBranding();
          toast('تم تحديث لوجو Camgraphy Studio بنجاح ✓', 'success');
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });

    $('resetLogoBtn').addEventListener('click', () => {
      if (!requirePerm('manageTeamSync')) return;
      state.settings.logoDataUrl = '';
      persistState({ audit: { action: 'استعادة اللوجو الافتراضي', details: '' } });
      applyBranding();
      toast('تمت استعادة الأيقونة الافتراضية', 'success');
    });

    $('saveBrandingBtn').addEventListener('click', () => {
      if (!requirePerm('manageTeamSync')) return;
      state.settings.studioName = $('studioNameInput').value.trim() || 'Camgraphy Studio';
      state.settings.currency = $('currencyInput').value.trim() || 'ج.م';
      state.settings.openingCash = Number($('openingCashInput').value || 0);
      state.settings.openingBank = Number($('openingBankInput').value || 0);
      persistState({ audit: { action: 'تحديث إعدادات الاستوديو', details: state.settings.studioName } });
      renderAll();
      toast('تم حفظ بيانات الاستوديو ✓', 'success');
    });

    // PIN lock toggle
    $('pinLockToggle').addEventListener('change', (e) => {
      if (!requirePerm('manageTeamSync')) {
        e.target.checked = !e.target.checked;
        return;
      }
      state.settings.pinLockEnabled = e.target.checked;
      persistState({ audit: { action: 'إعداد قفل PIN', details: e.target.checked ? 'تفعيل' : 'إيقاف' } });
      toast(e.target.checked ? 'تم تفعيل شاشة القفل برمز PIN' : 'تم إيقاف القفل التلقائي', 'success');
    });

    // Team Member Management
    $('addMemberBtn').addEventListener('click', () => openMemberModal());
    $('memberRoleSelect').addEventListener('change', (e) => {
      renderMemberPermsCheckboxes(ROLE_DEFAULT_PERMS[e.target.value] || ROLE_DEFAULT_PERMS.staff);
    });
    $('memberForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!requirePerm('manageTeamSync')) return;
      const editId = $('memberEditId').value;
      const perms = {};
      document.querySelectorAll('#memberPermsGrid input[data-permkey]').forEach(chk => {
        perms[chk.dataset.permkey] = chk.checked;
      });
      const memberData = {
        name: $('memberNameInput').value.trim(),
        pin: $('memberPinInput').value.trim(),
        role: $('memberRoleSelect').value,
        active: true,
        perms
      };
      if (!/^\d{4}$/.test(memberData.pin)) return toast('رمز PIN لازم يكون 4 أرقام', 'error');

      if (editId) {
        const idx = state.team.findIndex(m => m.id === editId);
        if (idx >= 0) state.team[idx] = { ...state.team[idx], ...memberData };
      } else {
        state.team.push({ id: uid('usr'), ...memberData });
      }
      persistState({ audit: { action: editId ? 'تعديل صلاحيات مستخدم' : 'إضافة مستخدم', details: `${memberData.name} (${ROLE_LABELS[memberData.role]})` } });
      closeModal('memberModal');
      renderAll();
      toast('تم حفظ المستخدم والصلاحيات ✓', 'success');
    });

    // Reset / Start Fresh / Demo
    const openFresh = () => {
      if (!requirePerm('manageTeamSync')) return;
      $('freshCashInput').value = 0;
      $('freshBankInput').value = 0;
      openModal('startFreshModal');
    };
    $('startFreshBtn').addEventListener('click', openFresh);
    $('bannerStartFreshBtn').addEventListener('click', openFresh);

    $('confirmStartFreshBtn').addEventListener('click', () => {
      if (!requirePerm('manageTeamSync')) return;
      state.isDemo = false;
      state.transactions = [];
      state.receivables = [];
      state.reconciliations = [];
      state.settings.openingCash = Number($('freshCashInput').value || 0);
      state.settings.openingBank = Number($('freshBankInput').value || 0);
      persistState({ audit: { action: 'البدء من الصفر', details: `خزنة: ${formatMoney(state.settings.openingCash)} | بنك: ${formatMoney(state.settings.openingBank)}` } });
      closeModal('startFreshModal');
      renderAll();
      toast('مبروك! التطبيق جاهز بأرقامك الحقيقية الآن 🚀', 'success');
    });

    $('reloadDemoBtn').addEventListener('click', () => {
      if (!requirePerm('manageTeamSync')) return;
      if (!confirm('إعادة تحميل البيانات التجريبية؟ سيتم استبدال الحركات الحالية.')) return;
      const keepBranding = { ...state.settings };
      state = createDemoState();
      state.settings.studioName = keepBranding.studioName;
      state.settings.logoDataUrl = keepBranding.logoDataUrl;
      persistState({ audit: { action: 'إعادة تحميل بيانات تجريبية', details: '' } });
      renderAll();
      toast('تم تحميل البيانات التجريبية', 'success');
    });

    // Cloud Sync Provider Tabs
    document.querySelectorAll('#syncProviderTabs .seg-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const provider = btn.dataset.provider;
        document.querySelectorAll('#syncProviderTabs .seg-btn').forEach(b => {
          b.classList.toggle('active', b === btn);
          b.classList.toggle('transfer', b === btn);
        });
        ['local', 'supabase', 'firebase'].forEach(p => {
          $(`syncPanel-${p}`).classList.toggle('hidden', p !== provider);
        });
        if (provider === 'local') {
          syncEngine.saveConfig({ provider: 'local' });
          await syncEngine.connect();
          toast('تم التحويل إلى الوضع المحلي + التزامن بين التبويبات');
        }
      });
    });

    $('saveSupabaseBtn').addEventListener('click', async () => {
      if (!requirePerm('manageTeamSync')) return;
      syncEngine.saveConfig({
        provider: 'supabase',
        sbUrl: $('sbUrl').value.trim(),
        sbKey: $('sbKey').value.trim(),
        workspaceId: $('sbWorkspaceId').value.trim() || 'camgraphy-studio-main',
        passcode: $('sbPasscode').value
      });
      await syncEngine.connect();
    });

    $('saveFirebaseBtn').addEventListener('click', async () => {
      if (!requirePerm('manageTeamSync')) return;
      syncEngine.saveConfig({
        provider: 'firebase',
        fbConfigJson: $('fbConfigJson').value.trim(),
        workspaceId: $('fbWorkspaceId').value.trim() || 'camgraphy-studio-main',
        passcode: $('fbPasscode').value
      });
      await syncEngine.connect();
    });

    $('syncNowBtn').addEventListener('click', async () => {
      await syncEngine.pushNow();
      toast('تمت المزامنة', 'success');
    });

    $('copyDeviceLinkBtn').addEventListener('click', async () => {
      if (!requirePerm('manageTeamSync')) return;
      const link = syncEngine.buildPairingLink();
      try {
        await navigator.clipboard.writeText(link);
        toast('تم نسخ رابط إعداد الجهاز — ابعته لفريقك الموثوق فقط', 'success');
      } catch (e) {
        prompt('انسخ رابط إعداد الجهاز:', link);
      }
    });

    $('showSupabaseSqlBtn').addEventListener('click', () => {
      $('codeHelperTitle').textContent = 'كود إعداد جدول Supabase والمزامنة اللحظية (SQL)';
      $('codeHelperDesc').textContent = 'افتح مشروعك المجاني في Supabase > SQL Editor > الصق الكود واضغط Run.';
      currentCodeHelperText = window.CAMGRAPHY_SUPABASE_SQL;
      $('codeHelperBox').textContent = currentCodeHelperText;
      openModal('codeHelperModal');
    });

    $('showFirebaseRulesBtn').addEventListener('click', () => {
      $('codeHelperTitle').textContent = 'قواعد أمان Firebase Firestore';
      $('codeHelperDesc').textContent = 'افتح Firebase Console > Firestore Database > Rules والصق القواعد.';
      currentCodeHelperText = window.CAMGRAPHY_FIREBASE_RULES;
      $('codeHelperBox').textContent = currentCodeHelperText;
      openModal('codeHelperModal');
    });

    $('copyCodeHelperBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(currentCodeHelperText);
        toast('تم نسخ الكود ✓', 'success');
      } catch (e) {
        toast('انسخ الكود يدوياً من الصندوق', 'error');
      }
    });
  }

  /* -------------------- Bootstrap -------------------- */
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function handleUrlShortcuts() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'add') {
      setTimeout(() => openTxModal(), 150);
    } else if (params.get('tab')) {
      switchView(params.get('tab'));
    }
  }

  async function init() {
    const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
    applyTheme(savedTheme);
    bindEvents();
    renderAll();

    // Connect real-time sync engine
    await syncEngine.init({
      getLocalState: () => state,
      onRemoteState: (remoteState, source) => {
        if (!remoteState || !remoteState.settings) return;
        state = normalizeState(remoteState);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
        renderAll();
        toast(source === 'tab' ? 'تحديث فوري من تبويب آخر ⚡' : 'وصلت معاملة جديدة لحظياً ☁️', 'success');
      },
      onStatusChange: ({ status, message, lastSyncAt }) => {
        const pill = $('syncStatusBtn');
        const mapCls = { local: 'local', online: 'online', connecting: 'syncing', syncing: 'syncing', error: 'error' };
        pill.className = `sync-pill ${mapCls[status] || 'local'}`;
        $('syncStatusText').textContent = message;

        const badge = $('syncModeBadge');
        badge.textContent = message;
        badge.className = `tag ${status === 'online' ? 'tag-income' : status === 'error' ? 'tag-expense' : 'tag-warn'}`;

        $('lastSyncInfo').textContent = lastSyncAt ? `آخر مزامنة: ${formatDateTime(lastSyncAt)}` : `الحالة: ${message}`;
      }
    });

    if (state.settings.pinLockEnabled) {
      openPinLock();
    }

    handleUrlShortcuts();
    registerServiceWorker();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
