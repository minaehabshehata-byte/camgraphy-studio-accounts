/* =====================================================================
   Camgraphy Studio — Real-Time Sync Engine (sync.js)
   Supports:
   1) Instant local cross-tab sync via BroadcastChannel + storage event
   2) Supabase Realtime (Postgres Changes + instant upsert)
   3) Firebase Firestore (onSnapshot real-time listener)
   ===================================================================== */

(function (window) {
  'use strict';

  const SYNC_CFG_KEY = 'camgraphy_sync_config_v1';
  const CLIENT_ID_KEY = 'camgraphy_client_id_v1';

  const SUPABASE_SQL_SETUP = `-- انسخ هذا الكود وشغّله داخل Supabase > SQL Editor
create table if not exists public.studio_workspaces (
  id text primary key,
  passcode_hash text not null default '',
  payload jsonb not null default '{}'::jsonb,
  updated_at bigint not null default 0,
  updated_by text not null default ''
);

-- تفعيل المزامنة اللحظية (Realtime)
alter publication supabase_realtime add table public.studio_workspaces;

-- تفعيل Row Level Security مع سياسة مفتوحة لمساحة العمل المحمية بكود الغرفة
alter table public.studio_workspaces enable row level security;

drop policy if exists "Allow studio sync read" on public.studio_workspaces;
create policy "Allow studio sync read"
  on public.studio_workspaces for select
  using (true);

drop policy if exists "Allow studio sync write" on public.studio_workspaces;
create policy "Allow studio sync write"
  on public.studio_workspaces for insert
  with check (true);

drop policy if exists "Allow studio sync update" on public.studio_workspaces;
create policy "Allow studio sync update"
  on public.studio_workspaces for update
  using (true);

-- ملاحظة أمان: لمستوى أمان أعلى مع عدد كبير من الموظفين،
-- فعّل Supabase Authentication (Email/Password) وقيّد السياسات بـ auth.role() = 'authenticated'.`;

  const FIREBASE_RULES_SETUP = `// انسخ هذه القواعد داخل Firebase Console > Firestore Database > Rules
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /camgraphy_workspaces/{workspaceId} {
      // اسمح بالقراءة والكتابة لمساحة العمل فقط عند وجود معرف صحيح
      allow read, write: if workspaceId == "camgraphy-studio-main";
      // ملاحظة أمان: عند إضافة تسجيل دخول Firebase Auth يمكنك استبدال الشرط بـ:
      // allow read, write: if request.auth != null;
    }
  }
}`;

  function getClientId() {
    let id = localStorage.getItem(CLIENT_ID_KEY);
    if (!id) {
      id = 'dev_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
      localStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  }

  async function hashPasscode(pass) {
    const raw = String(pass || '').trim();
    if (!raw) return '';
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder().encode('camgraphy::' + raw);
      const buf = await window.crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Simple deterministic fallback if subtle crypto is unavailable (e.g. non-HTTPS LAN)
    let h = 5381;
    const str = 'camgraphy::' + raw;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) + h) + str.charCodeAt(i);
    }
    return 'fb_' + (h >>> 0).toString(16);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('تعذر تحميل مكتبة المزامنة: ' + src));
      document.head.appendChild(s);
    });
  }

  class StudioSyncEngine {
    constructor() {
      this.clientId = getClientId();
      this.config = this.loadConfig();
      this.status = 'local'; // local | connecting | online | syncing | error
      this.statusMessage = 'محلي + فوري بين التبويبات';
      this.lastSyncAt = null;
      this.dirty = false;
      this.pushTimer = null;

      this.onRemoteState = null;
      this.onStatusChange = null;
      this.getLocalState = null;

      this.bc = null;
      this.supabase = null;
      this.sbChannel = null;
      this.fbApp = null;
      this.fbDb = null;
      this.fbUnsub = null;
    }

    loadConfig() {
      try {
        const raw = localStorage.getItem(SYNC_CFG_KEY);
        if (raw) {
          return Object.assign({
            provider: 'local',
            workspaceId: 'camgraphy-studio-main',
            passcode: '',
            sbUrl: '',
            sbKey: '',
            fbConfigJson: ''
          }, JSON.parse(raw));
        }
      } catch (e) { /* ignore */ }
      return {
        provider: 'local',
        workspaceId: 'camgraphy-studio-main',
        passcode: '',
        sbUrl: '',
        sbKey: '',
        fbConfigJson: ''
      };
    }

    saveConfig(nextConfig) {
      this.config = Object.assign({}, this.config, nextConfig);
      localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(this.config));
    }

    setStatus(status, message) {
      this.status = status;
      this.statusMessage = message;
      if (typeof this.onStatusChange === 'function') {
        this.onStatusChange({ status, message, lastSyncAt: this.lastSyncAt, provider: this.config.provider });
      }
    }

    async init({ getLocalState, onRemoteState, onStatusChange }) {
      this.getLocalState = getLocalState;
      this.onRemoteState = onRemoteState;
      this.onStatusChange = onStatusChange;

      // Apply pairing link hash if present (#setup=...)
      this.tryImportFromUrlHash();

      // Local cross-tab real-time sync
      if ('BroadcastChannel' in window) {
        this.bc = new BroadcastChannel('camgraphy_studio_sync_v1');
        this.bc.onmessage = (evt) => {
          const msg = evt.data;
          if (!msg || msg.clientId === this.clientId) return;
          if (msg.type === 'state_update' && msg.payload) {
            this.lastSyncAt = Date.now();
            if (typeof this.onRemoteState === 'function') {
              this.onRemoteState(msg.payload, 'tab');
            }
          }
        };
      }

      // Browser online/offline listeners
      window.addEventListener('online', () => {
        if (this.config.provider !== 'local' && this.dirty) {
          this.pushNow();
        }
      });
      window.addEventListener('offline', () => {
        if (this.config.provider !== 'local') {
          this.setStatus('error', 'أوفلاين — التغييرات محفوظة محلياً');
        }
      });

      // Connect configured cloud provider
      await this.connect();
    }

    tryImportFromUrlHash() {
      try {
        const hash = window.location.hash || '';
        if (!hash.startsWith('#setup=')) return;
        const b64 = decodeURIComponent(hash.slice(7));
        const decoded = JSON.parse(decodeURIComponent(escape(atob(b64))));
        if (decoded && decoded.provider) {
          this.saveConfig(decoded);
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      } catch (e) {
        console.warn('Invalid setup link', e);
      }
    }

    buildPairingLink() {
      const clean = {
        provider: this.config.provider,
        workspaceId: this.config.workspaceId,
        passcode: this.config.passcode,
        sbUrl: this.config.sbUrl,
        sbKey: this.config.sbKey,
        fbConfigJson: this.config.fbConfigJson
      };
      const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(clean))));
      return window.location.origin + window.location.pathname + '#setup=' + encodeURIComponent(b64);
    }

    async disconnect() {
      if (this.sbChannel && this.supabase) {
        try { await this.supabase.removeChannel(this.sbChannel); } catch (e) { /* ignore */ }
        this.sbChannel = null;
      }
      if (this.fbUnsub) {
        try { this.fbUnsub(); } catch (e) { /* ignore */ }
        this.fbUnsub = null;
      }
    }

    async connect() {
      await this.disconnect();

      if (this.config.provider === 'local') {
        this.setStatus('local', 'محلي + فوري بين التبويبات');
        return;
      }

      if (!navigator.onLine) {
        this.setStatus('error', 'أوفلاين — سيتم الاتصال فور عودة الإنترنت');
        return;
      }

      if (this.config.provider === 'supabase') {
        await this.connectSupabase();
      } else if (this.config.provider === 'firebase') {
        await this.connectFirebase();
      }
    }

    async connectSupabase() {
      const url = (this.config.sbUrl || '').trim();
      const key = (this.config.sbKey || '').trim();
      const wsId = (this.config.workspaceId || 'camgraphy-studio-main').trim();

      if (!url || !key) {
        this.setStatus('error', 'أكمل رابط ومفتاح Supabase');
        return;
      }

      this.setStatus('connecting', 'جاري الاتصال بـ Supabase...');
      try {
        await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js');
        if (!window.supabase || !window.supabase.createClient) {
          throw new Error('لم يتم تحميل مكتبة Supabase');
        }
        this.supabase = window.supabase.createClient(url, key);
        const passHash = await hashPasscode(this.config.passcode);

        // Initial pull
        const { data, error } = await this.supabase
          .from('studio_workspaces')
          .select('*')
          .eq('id', wsId)
          .maybeSingle();

        if (error) throw error;

        if (data && data.payload && Object.keys(data.payload).length > 0) {
          if (data.passcode_hash && passHash && data.passcode_hash !== passHash) {
            this.setStatus('error', 'كلمة سر الغرفة غير مطابقة');
            return;
          }
          const local = this.getLocalState();
          if ((data.updated_at || 0) > (local.meta?.updatedAt || 0)) {
            this.lastSyncAt = Date.now();
            this.onRemoteState && this.onRemoteState(data.payload, 'supabase');
          } else if ((local.meta?.updatedAt || 0) > (data.updated_at || 0)) {
            await this.pushSupabase(local, passHash);
          }
        } else {
          // Initialize remote workspace with current local data
          await this.pushSupabase(this.getLocalState(), passHash);
        }

        // Subscribe to real-time updates
        this.sbChannel = this.supabase
          .channel('studio-ws-' + wsId)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'studio_workspaces', filter: `id=eq.${wsId}` },
            async (payload) => {
              const row = payload.new;
              if (!row || !row.payload) return;
              if (row.updated_by === this.clientId) return;
              if (row.passcode_hash && passHash && row.passcode_hash !== passHash) return;
              this.lastSyncAt = Date.now();
              this.onRemoteState && this.onRemoteState(row.payload, 'supabase');
              this.setStatus('online', 'متصل لحظياً • Supabase');
            }
          )
          .subscribe((state) => {
            if (state === 'SUBSCRIBED') {
              this.lastSyncAt = Date.now();
              this.setStatus('online', 'متصل لحظياً • Supabase');
            }
          });

      } catch (err) {
        console.error('Supabase sync error:', err);
        this.setStatus('error', 'فشل اتصال Supabase: تحقق من الإعدادات');
      }
    }

    async pushSupabase(state, passHashOverride) {
      if (!this.supabase) return;
      const wsId = (this.config.workspaceId || 'camgraphy-studio-main').trim();
      const passHash = passHashOverride !== undefined ? passHashOverride : await hashPasscode(this.config.passcode);
      const now = state.meta?.updatedAt || Date.now();

      const { error } = await this.supabase
        .from('studio_workspaces')
        .upsert({
          id: wsId,
          passcode_hash: passHash,
          payload: state,
          updated_at: now,
          updated_by: this.clientId
        }, { onConflict: 'id' });

      if (error) throw error;
    }

    async connectFirebase() {
      const cfgRaw = (this.config.fbConfigJson || '').trim();
      const wsId = (this.config.workspaceId || 'camgraphy-studio-main').trim();
      if (!cfgRaw) {
        this.setStatus('error', 'ألصق إعدادات Firebase JSON');
        return;
      }

      let fbCfg;
      try {
        fbCfg = JSON.parse(cfgRaw);
      } catch (e) {
        this.setStatus('error', 'صيغة Firebase JSON غير صحيحة');
        return;
      }

      this.setStatus('connecting', 'جاري الاتصال بـ Firebase...');
      try {
        await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
        await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js');

        const appName = 'camgraphy_app';
        const existing = (window.firebase.apps || []).find(a => a.name === appName);
        if (existing) {
          this.fbApp = existing;
        } else {
          this.fbApp = window.firebase.initializeApp(fbCfg, appName);
        }
        this.fbDb = window.firebase.firestore(this.fbApp);
        const passHash = await hashPasscode(this.config.passcode);
        const docRef = this.fbDb.collection('camgraphy_workspaces').doc(wsId);

        this.fbUnsub = docRef.onSnapshot(async (snap) => {
          if (!snap.exists) {
            await this.pushFirebase(this.getLocalState(), passHash);
            this.lastSyncAt = Date.now();
            this.setStatus('online', 'متصل لحظياً • Firebase');
            return;
          }
          const data = snap.data();
          if (data.passcodeHash && passHash && data.passcodeHash !== passHash) {
            this.setStatus('error', 'كلمة سر الغرفة غير مطابقة');
            return;
          }
          if (data.updatedBy !== this.clientId && data.payload) {
            const local = this.getLocalState();
            if ((data.updatedAt || 0) >= (local.meta?.updatedAt || 0)) {
              this.lastSyncAt = Date.now();
              this.onRemoteState && this.onRemoteState(data.payload, 'firebase');
            }
          }
          this.lastSyncAt = Date.now();
          this.setStatus('online', 'متصل لحظياً • Firebase');
        }, (err) => {
          console.error('Firebase listener error:', err);
          this.setStatus('error', 'خطأ في اتصال Firebase');
        });
      } catch (err) {
        console.error('Firebase init error:', err);
        this.setStatus('error', 'تعذر تهيئة Firebase');
      }
    }

    async pushFirebase(state, passHashOverride) {
      if (!this.fbDb) return;
      const wsId = (this.config.workspaceId || 'camgraphy-studio-main').trim();
      const passHash = passHashOverride !== undefined ? passHashOverride : await hashPasscode(this.config.passcode);
      const docRef = this.fbDb.collection('camgraphy_workspaces').doc(wsId);
      await docRef.set({
        passcodeHash: passHash,
        payload: state,
        updatedAt: state.meta?.updatedAt || Date.now(),
        updatedBy: this.clientId
      });
    }

    broadcastLocal(state) {
      if (this.bc) {
        try {
          this.bc.postMessage({ type: 'state_update', clientId: this.clientId, payload: state });
        } catch (e) { /* ignore */ }
      }
    }

    schedulePush(state) {
      this.broadcastLocal(state);
      if (this.config.provider === 'local') return;

      this.dirty = true;
      clearTimeout(this.pushTimer);
      this.pushTimer = setTimeout(() => {
        this.pushNow();
      }, 350);
    }

    async pushNow() {
      if (this.config.provider === 'local') {
        const s = this.getLocalState && this.getLocalState();
        if (s) this.broadcastLocal(s);
        this.lastSyncAt = Date.now();
        this.setStatus('local', 'محلي + فوري بين التبويبات');
        return;
      }
      if (!navigator.onLine) {
        this.dirty = true;
        this.setStatus('error', 'أوفلاين — محفوظ بالانتظار');
        return;
      }
      const state = this.getLocalState && this.getLocalState();
      if (!state) return;

      this.setStatus('syncing', 'جاري المزامنة اللحظية...');
      try {
        if (this.config.provider === 'supabase') {
          await this.pushSupabase(state);
          this.lastSyncAt = Date.now();
          this.dirty = false;
          this.setStatus('online', 'متصل لحظياً • Supabase');
        } else if (this.config.provider === 'firebase') {
          await this.pushFirebase(state);
          this.lastSyncAt = Date.now();
          this.dirty = false;
          this.setStatus('online', 'متصل لحظياً • Firebase');
        }
      } catch (err) {
        console.error('Push error:', err);
        this.dirty = true;
        this.setStatus('error', 'تعذر الرفع — سيُعاد المحاولة');
      }
    }
  }

  window.StudioSyncEngine = StudioSyncEngine;
  window.CAMGRAPHY_SUPABASE_SQL = SUPABASE_SQL_SETUP;
  window.CAMGRAPHY_FIREBASE_RULES = FIREBASE_RULES_SETUP;
})(window);
