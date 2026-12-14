// The «التقط المقررات» bookmark is no longer offered. A bookmark saved before still loads this file
// on the student portal: it says so and points to the website's import, which needs no sign-in.
(function () {
  'use strict';
  window.__QU_BOOKMARKLET_LOADED__ = false;
  var en = window.__QU_BOOKMARKLET_LANG__ === 'en';
  var url = 'https://qustudent.net/?import=1';
  var old = document.getElementById('qu-student-bookmark-note');
  if (old) old.remove();

  var box = document.createElement('div');
  box.id = 'qu-student-bookmark-note';
  box.dir = en ? 'ltr' : 'rtl';
  box.setAttribute('role', 'dialog');
  box.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;' +
    'background:rgba(15,23,42,.45);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Tahoma,sans-serif;';

  var card = document.createElement('div');
  card.style.cssText =
    'background:#fff;color:#0f172a;max-width:380px;width:calc(100% - 40px);border-radius:16px;padding:22px;' +
    'box-shadow:0 20px 50px rgba(15,23,42,.25);text-align:' + (en ? 'left' : 'right') + ';line-height:1.6;';

  var title = document.createElement('div');
  title.style.cssText = 'font-size:17px;font-weight:700;margin-bottom:8px;';
  title.textContent = en ? 'This bookmark no longer works' : 'هذه الإشارة المرجعية لم تعد تعمل';

  var text = document.createElement('div');
  text.style.cssText = 'font-size:14px;color:#475569;margin-bottom:16px;';
  text.textContent = en
    ? 'You can now import your offered courses on qustudent.net without signing in: choose your university and major. You can delete this bookmark.'
    : 'يمكنك الآن استيراد مقرراتك المطروحة من qustudent.net بدون تسجيل الدخول: اختر جامعتك وتخصصك. يمكنك حذف هذه الإشارة المرجعية.';

  var go = document.createElement('a');
  go.href = url;
  go.target = '_blank';
  go.rel = 'noopener';
  go.textContent = en ? 'Open QU Student' : 'افتح QU Student';
  go.style.cssText =
    'display:inline-block;background:#0E7490;color:#fff;text-decoration:none;font-weight:600;font-size:14px;' +
    'padding:10px 16px;border-radius:10px;';

  var close = document.createElement('button');
  close.type = 'button';
  close.textContent = en ? 'Close' : 'إغلاق';
  close.style.cssText =
    'background:none;border:0;color:#475569;font-size:14px;font-weight:600;padding:10px 14px;cursor:pointer;';
  close.onclick = function () {
    box.remove();
  };
  box.onclick = function (e) {
    if (e.target === box) box.remove();
  };

  var actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;';
  actions.appendChild(go);
  actions.appendChild(close);
  card.appendChild(title);
  card.appendChild(text);
  card.appendChild(actions);
  box.appendChild(card);
  document.body.appendChild(box);
})();
