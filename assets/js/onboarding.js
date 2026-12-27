/* ==================================================
   Onboarding wizard (UI only, no backend).
   Next.js: <OnboardingWizard /> with `step` in useState;
   each [data-step-panel] becomes a step component.
   ================================================== */
(function () {
  'use strict';
  var root = document.querySelector('[data-onboarding]');
  if (!root) return;

  var TOTAL = 5;
  var step = 1;
  var panels = root.querySelectorAll('[data-step-panel]');
  var items = root.querySelectorAll('[data-step-item]');
  var progress = root.querySelector('[data-progress]');
  var back = root.querySelector('[data-back]');
  var next = root.querySelector('[data-next]');
  var nextLabel = root.querySelector('[data-next-label]');
  var skip = root.querySelector('[data-skip]');
  var actions = root.querySelector('[data-actions]');

  function show(n) {
    step = Math.max(1, Math.min(TOTAL, n));
    root.setAttribute('data-step', String(step));
    panels.forEach(function (p) { p.hidden = Number(p.getAttribute('data-step-panel')) !== step; });
    items.forEach(function (li) {
      var i = Number(li.getAttribute('data-step-item'));
      if (i === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      li.setAttribute('data-done', String(i < step));
    });
    root.querySelectorAll('[data-step-num]').forEach(function (el) { el.textContent = step; });
    if (progress) progress.style.width = (step / TOTAL * 100) + '%';
    back.classList.toggle('invisible', step === 1);
    skip.classList.toggle('hidden', step === 1 || step === TOTAL);
    nextLabel.textContent = step === TOTAL - 1 ? 'Finish setup' : 'Continue';
    actions.hidden = step === TOTAL;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  next.addEventListener('click', function () { show(step + 1); });
  skip.addEventListener('click', function () { show(step + 1); });
  back.addEventListener('click', function () { show(step - 1); });

  /* multi-select cards / toggles */
  root.querySelectorAll('[data-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    });
  });

  /* single-select chip groups */
  root.querySelectorAll('[data-single]').forEach(function (group) {
    var opts = group.querySelectorAll('[role="radio"]');
    opts.forEach(function (o) {
      o.addEventListener('click', function () {
        opts.forEach(function (x) { x.setAttribute('aria-checked', String(x === o)); });
      });
    });
  });

  /* brand name -> slug + live preview */
  var src = root.querySelector('[data-slug-source]');
  var slug = root.querySelector('[data-slug-out]');
  var slugPreview = root.querySelector('[data-slug-preview]');
  var brandName = root.querySelector('[data-brand-name]');
  var initials = root.querySelector('[data-brand-initials]');
  var slugEdited = false;
  function slugify(s) { return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }
  function syncPreview() {
    if (slugPreview) slugPreview.textContent = slug.value || 'your-brand';
  }
  if (src && slug) {
    src.addEventListener('input', function () {
      var v = src.value.trim();
      if (!slugEdited) slug.value = slugify(v);
      if (brandName) brandName.textContent = v || 'Your brand';
      if (initials) initials.textContent = (v.match(/\b[a-z0-9]/gi) || ['Y']).slice(0, 2).join('').toUpperCase();
      syncPreview();
    });
    slug.addEventListener('input', function () { slugEdited = true; slug.value = slugify(slug.value); syncPreview(); });
  }

  /* brand colour -> preview accent */
  var preview = root.querySelector('[data-brand-preview]');
  root.querySelectorAll('[data-swatch]').forEach(function (r) {
    r.addEventListener('change', function () { if (preview) preview.style.setProperty('--accent', r.value); });
  });

  /* fake extension install */
  var ext = root.querySelector('[data-ext]');
  var extBtn = root.querySelector('[data-ext-install]');
  if (ext && extBtn) extBtn.addEventListener('click', function () { ext.setAttribute('data-installed', 'true'); });

  /* team invite rows */
  var invites = root.querySelector('[data-invites]');
  var addInvite = root.querySelector('[data-invite-add]');
  if (invites && addInvite) {
    addInvite.addEventListener('click', function () {
      var row = invites.querySelector('[data-invite-row]').cloneNode(true);
      row.querySelector('input').value = '';
      invites.appendChild(row);
      row.querySelector('input').focus();
    });
  }

  show(1);
})();
