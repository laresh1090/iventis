/* ==================================================
   <EmailEditor /> behaviour (UI only, no backend).
   Next.js: one `draft` state object drives both the controls and
   the <EmailPreview template={...} accent={...} blocks={...} />.
   ================================================== */
(function () {
  'use strict';
  var drawer = document.getElementById('email-editor');
  if (!drawer) return;

  var $ = function (s) { return drawer.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(drawer.querySelectorAll(s)); };
  var preview = $('[data-email-preview]');

  // sample values used to render merge tags in the preview
  var SAMPLE = { '{first_name}': 'Amara', '{event_name}': 'Lagos Product Summit 2026', '{ticket_type}': 'VIP', '{event_date}': 'Sat 28 Nov' };
  function render(text) {
    return Object.keys(SAMPLE).reduce(function (t, k) { return t.split(k).join(SAMPLE[k]); }, text);
  }
  function paint(key) {
    var field = $('[data-ed="' + key + '"]');
    $$('[data-out="' + key + '"]').forEach(function (el) { el.textContent = render(field.value); });
    if (key === 'heading') $('[data-editor-title]').textContent = field.value || 'Untitled email';
  }
  $$('[data-ed]').forEach(function (f) {
    f.addEventListener('input', function () { paint(f.getAttribute('data-ed')); });
  });

  function setTemplate(name) {
    preview.setAttribute('data-template', name);
    $$('[data-template-pick] [role="radio"]').forEach(function (r) {
      r.setAttribute('aria-checked', String(r.getAttribute('data-value') === name));
    });
  }
  $('[data-template-pick]').addEventListener('iv:choose', function (e) { setTemplate(e.detail.getAttribute('data-value')); });

  $$('[data-accent]').forEach(function (r) {
    r.addEventListener('change', function () { preview.style.setProperty('--accent', r.value); });
  });

  $$('[data-block]').forEach(function (b) {
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on));
      var out = $('[data-block-out="' + b.getAttribute('data-block') + '"]');
      if (out) out.hidden = !on;
    });
  });

  // merge-tag chips insert at the cursor of the subject line
  var subject = $('[data-ed="subject"]');
  $$('[data-token]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var tok = chip.getAttribute('data-token');
      var s = subject.selectionStart != null ? subject.selectionStart : subject.value.length;
      var e = subject.selectionEnd != null ? subject.selectionEnd : s;
      subject.value = subject.value.slice(0, s) + tok + subject.value.slice(e);
      subject.focus();
      subject.setSelectionRange(s + tok.length, s + tok.length);
      paint('subject');
    });
  });

  // desktop / mobile preview width
  var frame = $('[data-email-frame]');
  var device = $('[data-tabs="device"]');
  device.addEventListener('iv:tab', function (e) {
    var mobile = e.detail.getAttribute('data-device') === 'mobile';
    frame.classList.toggle('max-w-[600px]', !mobile);
    frame.classList.toggle('max-w-[360px]', mobile);
  });

  // load the clicked email into the editor
  drawer.addEventListener('iv:drawer-open', function () {
    var o = drawer.ivOpener;
    if (!o) return;
    if (o.getAttribute('data-subject')) { subject.value = o.getAttribute('data-subject'); paint('subject'); }
    if (o.getAttribute('data-heading')) { $('[data-ed="heading"]').value = o.getAttribute('data-heading'); paint('heading'); }
    if (o.getAttribute('data-template')) setTemplate(o.getAttribute('data-template'));
  });

  ['subject', 'heading', 'body'].forEach(paint);
})();
