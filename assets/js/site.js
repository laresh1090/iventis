/* ==================================================
   Iventis UI behaviour (front-end only, no backend).
   Each block is keyed off data-* attributes and maps to a
   small "use client" component in Next.js. Visual state is
   driven by aria-* attributes + Tailwind aria variants, so the
   JS never has to swap styling classes.
   ================================================== */
(function () {
  'use strict';

  /* ---------- <MobileNav /> ---------- */
  var menuBtn = document.querySelector('[data-menu-toggle]');
  var menu = document.querySelector('[data-mobile-menu]');
  if (menuBtn && menu) {
    menuBtn.addEventListener('click', function () {
      var open = menuBtn.getAttribute('aria-expanded') !== 'true';
      menuBtn.setAttribute('aria-expanded', String(open));
      menu.classList.toggle('hidden', !open);
    });
    menu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { menu.classList.add('hidden'); menuBtn.setAttribute('aria-expanded', 'false'); });
    });
  }

  /* ---------- <SiteHeader /> solid background after scrolling ---------- */
  var header = document.querySelector('[data-header]');
  if (header) {
    var onScroll = function () { header.setAttribute('data-scrolled', String(window.scrollY > 40)); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---------- reveal on scroll ---------- */
  var reveals = document.querySelectorAll('.iv-reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- generic tab group: [data-tabs] > [role=tab] ----------
     Used by <DomainSwitcher /> and <BillingToggle />. */
  document.querySelectorAll('[data-tabs]').forEach(function (group) {
    var tabs = group.querySelectorAll('[role="tab"]');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        tabs.forEach(function (t) {
          t.setAttribute('aria-selected', String(t === tab));
          // optional linked panel: <button data-panel="x"> shows [data-tab-panel="x"]
          var p = t.getAttribute('data-panel') && document.querySelector('[data-tab-panel="' + t.getAttribute('data-panel') + '"]');
          if (p) p.classList.toggle('hidden', t !== tab);
        });
        group.dispatchEvent(new CustomEvent('iv:tab', { detail: tab }));
      });
    });
  });

  // <DomainSwitcher />
  var domainGroup = document.querySelector('[data-tabs="domain"]');
  if (domainGroup) {
    domainGroup.addEventListener('iv:tab', function (e) {
      document.querySelectorAll('[data-domain-url]').forEach(function (el) { el.textContent = e.detail.getAttribute('data-url'); });
      var note = document.querySelector('[data-domain-note]');
      if (note) note.textContent = e.detail.getAttribute('data-note');
    });
  }

  // <BillingToggle />
  var billingGroup = document.querySelector('[data-tabs="billing"]');
  if (billingGroup) {
    billingGroup.addEventListener('iv:tab', function (e) {
      var yearly = e.detail.getAttribute('data-billing') === 'yearly';
      document.querySelectorAll('[data-price-monthly]').forEach(function (el) {
        el.textContent = el.getAttribute(yearly ? 'data-price-yearly' : 'data-price-monthly');
      });
    });
  }

  /* ---------- <PasswordInput /> show/hide ---------- */
  document.querySelectorAll('[data-password-toggle]').forEach(function (btn) {
    var field = document.getElementById(btn.getAttribute('data-password-toggle'));
    if (!field) return;
    btn.addEventListener('click', function () {
      var show = field.type === 'password';
      field.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });

  /* ---------- <PasswordStrength /> (UI hint only) ---------- */
  document.querySelectorAll('[data-password-meter]').forEach(function (field) {
    var meter = field.closest('div').parentElement.querySelector('[data-strength]');
    var label = meter && meter.querySelector('[data-strength-label]');
    if (!meter) return;
    var names = ['', 'Weak', 'Okay', 'Good', 'Strong'];
    field.addEventListener('input', function () {
      var v = field.value, s = 0;
      if (v.length >= 8) s++;
      if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
      if (/\d/.test(v)) s++;
      if (/[^A-Za-z0-9]/.test(v) || v.length >= 14) s++;
      if (!v) s = 0;
      meter.setAttribute('data-strength', String(s));
      if (label) label.textContent = names[s] || ' ';
    });
  });

  /* ---------- single choice chips: [data-single] > [role=radio] ---------- */
  document.querySelectorAll('[data-single]').forEach(function (group) {
    var opts = group.querySelectorAll('[role="radio"]');
    opts.forEach(function (o) {
      o.addEventListener('click', function () {
        opts.forEach(function (x) { x.setAttribute('aria-checked', String(x === o)); });
        group.dispatchEvent(new CustomEvent('iv:choose', { detail: o }));
      });
    });
  });

  /* ---------- demo forms: [data-fake-form] swaps to [data-form-done] on submit ---------- */
  document.querySelectorAll('[data-fake-form]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var done = document.querySelector('[data-form-done="' + f.getAttribute('data-fake-form') + '"]');
      if (!done) return;
      f.hidden = true;
      done.hidden = false;
      done.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  /* ---------- <ChatWidget /> ----------
     Scripted replies for the UI demo. Replace getReply() with an
     API call later; rendering stays the same. */
  var panel = document.getElementById('iv-chat-panel');
  var log = document.querySelector('[data-chat-log]');
  var form = document.querySelector('[data-chat-form]');
  var input = document.querySelector('[data-chat-input]');
  var launcher = document.querySelector('[data-chat-launcher]');
  if (!panel || !log || !form) return;

  function setOpen(open) {
    panel.setAttribute('data-open', String(open));
    panel.setAttribute('aria-hidden', String(!open));
    if (launcher) launcher.setAttribute('aria-expanded', String(open));
    var badge = document.querySelector('[data-chat-badge]');
    if (badge) badge.remove();
    if (open) setTimeout(function () { input.focus(); }, 150);
  }
  document.querySelectorAll('[data-chat-toggle]').forEach(function (b) {
    b.addEventListener('click', function () { setOpen(panel.getAttribute('data-open') !== 'true'); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && panel.getAttribute('data-open') === 'true') setOpen(false);
  });

  var replies = [
    { match: /extension|chrome|browser/i,
      text: 'The Iventis extension works in Chrome, Edge and Brave. You stay signed in to your own Eventbrite, Luma or Meetup account, and the extension fills in the listing form for you: title, dates, venue, tickets, images and description. You review it before it goes live.' },
    { match: /sync|eventbrite|luma|meetup|facebook|platform|list(ing)? /i,
      text: 'Create your event once in Iventis, then publish it to Eventbrite, Luma, Meetup and others with the browser extension. Sign-ups from those platforms flow back into Iventis, so you have one guest list and one source of truth.' },
    { match: /domain|subdomain|page|url|link/i,
      text: 'Every event gets a registration page. Use a free iventis.co/e/your-event link, a subdomain like yourbrand.iventis.co, or connect your own domain such as events.yourbrand.com.' },
    { match: /email|follow|reminder|template|newsletter/i,
      text: 'Turn on a follow-up sequence: confirmation, reminders, day-of directions, thank-you and a feedback survey. Pick a template for each email and edit the text and design. Iventis sends them on schedule.' },
    { match: /contact|audience|crm|guest|list/i,
      text: 'Everyone who registers, on any platform, lands in your Contacts with the events they attended. Segment them and invite the right people to your next event.' },
    { match: /price|pricing|cost|free|plan/i,
      text: 'Starter is free for your first events. Organiser is $29/month and adds every platform, custom domains and full email sequences. Agency is $99/month for teams.' },
    { match: /check.?in|qr|ticket|door/i,
      text: 'Each guest gets a QR ticket by email. On the day, your team scans tickets with any phone using the Iventis check-in app, even with weak signal.' },
    { match: /^(hi|hello|hey)\b|good (morning|afternoon|evening)/i,
      text: 'Hi! I am Ivy, the Iventis assistant. Ask me about listing on event platforms, registration pages, email follow-ups or pricing.' },
  ];
  var fallback = 'I can help with platform sync, registration pages, email follow-ups, contacts and pricing. For anything else, the team is at hello@iventis.co.';
  function getReply(text) {
    for (var i = 0; i < replies.length; i++) if (replies[i].match.test(text)) return replies[i].text;
    return fallback;
  }

  var AVATAR = '<span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-forest-800 text-[11px] text-gold-400"><i class="fa-solid fa-sparkles"></i></span>';

  function bubble(text, who) {
    var row = document.createElement('div');
    row.className = who === 'user' ? 'flex justify-end' : 'flex items-end gap-2';
    if (who !== 'user') row.insertAdjacentHTML('beforeend', AVATAR);
    var b = document.createElement('div');
    b.className = who === 'user'
      ? 'max-w-[80%] rounded-2xl rounded-br-md bg-brand-500 px-4 py-2.5 text-sm leading-relaxed text-white'
      : 'max-w-[82%] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-sm leading-relaxed text-ink-700 shadow-sm ring-1 ring-ink-100';
    b.textContent = text; // never inject user input as HTML
    row.appendChild(b);
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
  }

  function typing() {
    var row = document.createElement('div');
    row.className = 'flex items-end gap-2';
    row.innerHTML = AVATAR + '<div class="iv-typing flex gap-1 rounded-2xl rounded-bl-md bg-white px-4 py-3.5 shadow-sm ring-1 ring-ink-100"><span></span><span></span><span></span></div>';
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function send(text) {
    text = (text || '').trim();
    if (!text) return;
    bubble(text, 'user');
    input.value = '';
    var chips = document.querySelector('[data-chat-chips]');
    if (chips) chips.remove();
    var t = typing();
    setTimeout(function () { t.remove(); bubble(getReply(text), 'bot'); }, 800);
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });
  document.querySelectorAll('[data-chat-chip]').forEach(function (chip) {
    chip.addEventListener('click', function () { send(chip.textContent); });
  });
})();
