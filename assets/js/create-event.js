/* ==================================================
   <EventBuilder /> behaviour (UI only, no backend).
   Next.js: form state in react-hook-form; the preview reads the
   same values; completion is derived state, not DOM checks.
   ================================================== */
(function () {
  'use strict';
  var form = document.querySelector('[data-builder]');
  if (!form) return;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- live preview ---------- */
  function setPreview(key, val) {
    $$('[data-preview="' + key + '"]').forEach(function (el) {
      el.textContent = val || el.getAttribute('data-fallback') || '';
    });
  }
  function slugify(s) { return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50); }

  function fmtWhen() {
    var d = $('[data-bind="date"]').value;
    var t = $('[data-bind="time"]').value;
    if (!d) { setPreview('when', ''); setPreview('datechip', 'Date'); return; }
    var date = new Date(d + 'T' + (t || '00:00'));
    var day = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    var time = t ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
    setPreview('when', day + (time ? ' · ' + time : ''));
    setPreview('datechip', date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
  }

  function syncBindings() {
    var title = $('[data-bind="title"]').value.trim();
    setPreview('title', title);
    setPreview('slug', slugify(title) || 'your-event');
    setPreview('summary', $('[data-bind="summary"]').value.trim());
    var venue = $('[data-bind="venue"]').value.trim();
    var city = $('[data-bind="city"]').value.trim();
    var format = $('[data-format-target]').getAttribute('data-format-target');
    setPreview('venue', format === 'online' ? 'Online event' : [venue, city].filter(Boolean).join(', '));
    fmtWhen();
    var prices = $$('[data-price]').map(function (i) { return i.value === '' ? null : Number(i.value); }).filter(function (v) { return v !== null; });
    var min = prices.length ? Math.min.apply(null, prices) : null;
    setPreview('price', min === null ? '—' : min === 0 ? 'Free' : '₦' + min.toLocaleString('en-NG'));
  }

  /* ---------- format: in person / online / hybrid ---------- */
  var formatGroup = $('[data-format]');
  if (formatGroup) {
    formatGroup.addEventListener('iv:choose', function (e) {
      $('[data-format-target]').setAttribute('data-format-target', e.detail.getAttribute('data-value'));
      update();
    });
  }

  /* ---------- character counter ---------- */
  $$('[data-count]').forEach(function (field) {
    var out = field.parentElement.querySelector('[data-count-out]');
    var paint = function () { if (out) out.textContent = field.value.length; };
    field.addEventListener('input', paint); paint();
  });

  /* ---------- tags ---------- */
  var tagInput = $('[data-tag-input]');
  if (tagInput) {
    tagInput.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ',') return;
      e.preventDefault();
      var v = tagInput.value.trim().replace(/,$/, '');
      if (!v) return;
      var chip = document.createElement('span');
      chip.className = 'inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700';
      chip.textContent = v;
      chip.insertAdjacentHTML('beforeend', '<button type="button" data-remove aria-label="Remove tag" class="text-brand-500 hover:text-forest-900"><i class="fa-regular fa-xmark text-xs"></i></button>');
      tagInput.parentElement.insertBefore(chip, tagInput);
      tagInput.value = '';
    });
  }

  /* ---------- add / remove rows (delegated) ---------- */
  form.addEventListener('click', function (e) {
    var rm = e.target.closest('[data-remove]');
    if (rm) { rm.parentElement.remove(); return; }
    var rr = e.target.closest('[data-remove-row]');
    if (rr) {
      var row = rr.closest('[data-ticket],[data-agenda-row]');
      var list = row.parentElement;
      if (list.children.length > 1) { row.remove(); update(); }
      return;
    }
    if (e.target.closest('[data-add-ticket]')) {
      var tpl = $('[data-ticket-template]');
      $('[data-tickets]').appendChild(tpl.content.cloneNode(true));
      $('[data-tickets]').lastElementChild.querySelector('input').focus();
      return;
    }
    if (e.target.closest('[data-add-agenda]')) {
      var agenda = $('[data-agenda]');
      var copy = agenda.lastElementChild.cloneNode(true);
      copy.querySelectorAll('input').forEach(function (i) { i.value = ''; });
      agenda.appendChild(copy);
      copy.querySelector('input').focus();
      return;
    }
    var pick = e.target.closest('[data-cover-pick]');
    if (pick) {
      var src = pick.getAttribute('data-cover-pick');
      $$('[data-cover]').forEach(function (img) { img.src = src; });
      $$('[data-cover-pick]').forEach(function (b) {
        b.classList.toggle('ring-brand-500', b === pick);
        b.classList.toggle('ring-transparent', b !== pick);
      });
    }
  });

  /* ---------- "Write with Ivy" (scripted demo) ---------- */
  var ivy = $('[data-ivy-write]');
  if (ivy) {
    ivy.addEventListener('click', function () {
      var field = $('[data-bind="summary"]');
      var title = $('[data-bind="title"]').value.trim() || 'this event';
      var text = 'A day of sharp talks and real conversations with the people building ' + (title.length < 40 ? title : 'the future') + '. Come curious, leave connected.';
      text = text.slice(0, 140);
      field.value = '';
      var i = 0;
      ivy.disabled = true;
      (function type() {
        field.value = text.slice(0, ++i);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        if (i < text.length) setTimeout(type, 12); else ivy.disabled = false;
      })();
    });
  }

  /* ---------- completion + nav ticks ---------- */
  var sections = $$('[data-section]');
  var bar = $('[data-completion-bar]');
  var pct = $('[data-completion]');
  var note = $('[data-completion-note]');
  var autosave = $('[data-autosave]');
  var saveTimer;

  function isVisible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }

  function sectionDone(sec) {
    var req = $$('[data-req]', sec).filter(isVisible);
    if (!req.length) {
      if (sec.id === 's-publish') return $$('input[type=checkbox]:checked', sec).length > 0 && sections.filter(function (s) { return s !== sec; }).every(sectionDone);
      return true;
    }
    return req.every(function (f) { return f.value.trim() !== ''; });
  }

  function update() {
    syncBindings();
    var done = 0;
    sections.forEach(function (sec) {
      var ok = sectionDone(sec);
      if (ok) done++;
      var link = $('[data-nav-link][href="#' + sec.id + '"]');
      if (link) link.setAttribute('data-done', String(ok));
    });
    var p = Math.round(done / sections.length * 100);
    if (bar) bar.style.width = p + '%';
    if (pct) pct.textContent = p;
    var left = sections.length - done;
    if (note) note.textContent = left === 0 ? 'Ready to publish everywhere' : left + ' section' + (left > 1 ? 's' : '') + ' to go';
    var basicsReady = ['s-basics', 's-when', 's-where'].every(function (id) { return sectionDone(document.getElementById(id)); });
    $$('[data-ready]').forEach(function (el) {
      el.textContent = basicsReady ? 'Ready' : 'Needs basics';
      el.classList.toggle('text-brand-600', basicsReady);
      el.classList.toggle('text-ink-500', !basicsReady);
    });
    if (autosave) {
      autosave.textContent = 'Saving…';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { autosave.textContent = 'All changes saved'; }, 700);
    }
  }
  form.addEventListener('input', update);
  form.addEventListener('change', update);

  /* ---------- scrollspy ---------- */
  if ('IntersectionObserver' in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        $$('[data-nav-link]').forEach(function (a) {
          a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + en.target.id));
        });
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    sections.forEach(function (s) { spy.observe(s); });
  }

  /* ---------- publish (demo) ---------- */
  form.addEventListener('submit', function () {
    var btn = form.querySelector('[type=submit]');
    btn.innerHTML = '<i class="fa-regular fa-rotate fa-spin"></i>Publishing…';
    setTimeout(function () { window.location.href = 'events.html'; }, 1200);
  });

  syncBindings();
  if (autosave) autosave.textContent = 'All changes saved';
  update();
  if (autosave) autosave.textContent = 'All changes saved';
})();
