/* شاشة دخول: تطلب الإيميل والباسورد مع كل فتح للتطبيق */
(function () {
  'use strict';
  // املأ القيمتين دول من Supabase > Project Settings > API (anon / publishable key فقط)
  const SUPABASE_URL = 'https://qkdradsotdqehwoswbhc.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_X6NVp8sKAhYJ5j_KZZEGNQ_ElFmUIo7';

  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0F5C4D;display:flex;align-items:center;justify-content:center;padding:24px';
  box.innerHTML =
    '<form style="background:#fff;color:#111;border-radius:16px;padding:24px;width:100%;max-width:340px;display:grid;gap:12px;text-align:center">' +
    '<h2 style="margin:0">Camgraphy Studio</h2>' +
    '<input name="email" type="email" required placeholder="الإيميل" autocomplete="username" style="padding:12px;font-size:16px;direction:ltr">' +
    '<input name="pass" type="password" required placeholder="الباسورد" autocomplete="current-password" style="padding:12px;font-size:16px;direction:ltr">' +
    '<button style="padding:12px;font-size:16px;background:#0F5C4D;color:#fff;border:0;border-radius:8px">دخول</button>' +
    '<div role="alert" style="color:#b00020"></div></form>';
  document.body.appendChild(box);
  const form = box.querySelector('form');
  const msg = box.querySelector('[role=alert]');

  window.camgraphyAuth = new Promise((resolve) => {
    let client = null;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.textContent = 'جاري الدخول...';
      try {
        if (!client) client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
        const { error } = await client.auth.signInWithPassword({ email: form.email.value.trim(), password: form.pass.value });
        if (error) { msg.textContent = 'الإيميل أو الباسورد غلط'; return; }
        box.remove();
        resolve(client);
      } catch (err) {
        msg.textContent = 'تعذر الاتصال، تأكد من الإنترنت والإعدادات';
      }
    });
  });
})();
