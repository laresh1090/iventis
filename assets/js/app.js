/* ==================================================
   Shared in-app behaviour (UI only, no backend).
   Each block maps to a small client component in Next.js.
   ================================================== */
(function () {
  'use strict';

  /* ---------- <Tooltip /> for any [data-tip] (charts, icons) ---------- */
  var tip = document.querySelector('[data-tooltip]');
  if (tip) {
    var show = function (el) {
      tip.textContent = el.getAttribute('data-tip');
      tip.classList.remove('hidden');
      var r = el.getBoundingClientRect();
      var t = tip.getBoundingClientRect();
      var left = Math.min(window.innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2));
      tip.style.left = left + 'px';
      tip.style.top = Math.max(8, r.top - t.height - 8) + 'px';
    };
    var hide = function () { tip.classList.add('hidden'); };
    document.querySelectorAll('[data-tip]').forEach(function (el) {
      el.addEventListener('mouseenter', function () { show(el); });
      el.addEventListener('focus', function () { show(el); });
      el.addEventListener('mouseleave', hide);
      el.addEventListener('blur', hide);
    });
    window.addEventListener('scroll', hide, { passive: true });
  }

  /* ---------- toggles: [data-toggle] flips aria-pressed ---------- */
  document.querySelectorAll('[data-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    });
  });

  /* ---------- single choice: [data-single] > [role=radio] ---------- */
  document.querySelectorAll('[data-single]').forEach(function (group) {
    var opts = group.querySelectorAll('[role="radio"]');
    opts.forEach(function (o) {
      o.addEventListener('click', function () {
        opts.forEach(function (x) { x.setAttribute('aria-checked', String(x === o)); });
        group.dispatchEvent(new CustomEvent('iv:choose', { detail: o }));
      });
    });
  });

  /* ---------- <ViewToggle /> grid/list: [data-view-root] gets data-view ---------- */
  var viewRoot = document.querySelector('[data-view-root]');
  var viewGroup = document.querySelector('[data-tabs="view"]');
  if (viewRoot && viewGroup) {
    viewGroup.addEventListener('iv:tab', function (e) {
      viewRoot.setAttribute('data-view', e.detail.getAttribute('data-view'));
    });
  }

  /* ---------- <EventFilter /> status tabs filter cards by data-status ---------- */
  var statusGroup = document.querySelector('[data-tabs="status"]');
  if (statusGroup) {
    statusGroup.addEventListener('iv:tab', function (e) {
      var want = e.detail.getAttribute('data-status');
      var shown = 0;
      document.querySelectorAll('[data-event]').forEach(function (card) {
        var ok = want === 'all' || card.getAttribute('data-status') === want;
        card.hidden = !ok;
        if (ok) shown++;
      });
      var empty = document.querySelector('[data-empty]');
      if (empty) empty.hidden = shown > 0;
    });
  }

  /* ---------- <Drawer /> slide-over: [data-drawer-open="id"] opens #id ---------- */
  var openDrawer = null;
  function setDrawer(el, open) {
    if (!el) return;
    el.setAttribute('data-open', String(open));
    el.setAttribute('aria-hidden', String(!open));
    var scrim = document.querySelector('[data-drawer-scrim]');
    if (scrim) scrim.classList.toggle('hidden', !open);
    document.body.classList.toggle('overflow-hidden', open);
    openDrawer = open ? el : null;
    if (open) el.dispatchEvent(new CustomEvent('iv:drawer-open'));
  }
  document.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-drawer-open]');
    if (opener) {
      var d = document.getElementById(opener.getAttribute('data-drawer-open'));
      if (d) { d.ivOpener = opener; setDrawer(d, true); }
      return;
    }
    if (e.target.closest('[data-drawer-close]') || e.target.closest('[data-drawer-scrim]')) setDrawer(openDrawer, false);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openDrawer) setDrawer(openDrawer, false); });

  /* ---------- <SelectableTable />: row checkboxes + bulk bar ---------- */
  var selectAll = document.querySelector('[data-select-all]');
  var bulk = document.querySelector('[data-bulk-bar]');
  function rows() { return Array.prototype.slice.call(document.querySelectorAll('[data-select-row]')); }
  function paintBulk() {
    var n = rows().filter(function (c) { return c.checked; }).length;
    if (bulk) {
      bulk.hidden = n === 0;
      var c = bulk.querySelector('[data-bulk-count]');
      if (c) c.textContent = n;
    }
    if (selectAll) {
      selectAll.checked = n > 0 && n === rows().length;
      selectAll.indeterminate = n > 0 && n < rows().length;
    }
  }
  if (selectAll) selectAll.addEventListener('change', function () { rows().forEach(function (c) { c.checked = selectAll.checked; }); paintBulk(); });
  rows().forEach(function (c) { c.addEventListener('change', paintBulk); });
  var clear = document.querySelector('[data-bulk-clear]');
  if (clear) clear.addEventListener('click', function () { rows().forEach(function (c) { c.checked = false; }); paintBulk(); });

  /* ---------- <Toast /> + copy-to-clipboard: [data-copy="text"] ---------- */
  var toast = document.querySelector('[data-toast]');
  var toastTimer;
  window.ivToast = function (msg) {
    if (!toast) return;
    var t = toast.querySelector('[data-toast-text]');
    if (t) t.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 1800);
  };
  document.addEventListener('click', function (e) {
    var c = e.target.closest('[data-copy]');
    if (!c) return;
    var text = c.getAttribute('data-copy');
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {});
    window.ivToast('Copied ' + text);
  });

  /* ---------- simple live search over [data-search-item] ---------- */
  var search = document.querySelector('[data-search]');
  if (search) {
    search.addEventListener('input', function () {
      var q = search.value.trim().toLowerCase();
      document.querySelectorAll('[data-search-item]').forEach(function (el) {
        el.classList.toggle('!hidden', q && el.textContent.toLowerCase().indexOf(q) === -1);
      });
    });
  }
})();
