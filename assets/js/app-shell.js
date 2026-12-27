/* ==================================================
   Iventis app shell: sidebar + top bar for every in-app page.
   One source of truth for navigation during the HTML phase.
   Next.js: becomes app/(app)/layout.tsx with <Sidebar /> and <Topbar />;
   the active item comes from usePathname() instead of data-page.

   Page contract:
     <body data-page="events">
       <div data-app-shell>   ...page content in <main>...   </div>
   ================================================== */
(function () {
  'use strict';

  var NAV = [
    { group: 'Run', items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'fa-grid-2', href: 'dashboard.html' },
      { id: 'events', label: 'Events', icon: 'fa-calendar-star', href: 'events.html' },
      { id: 'sync', label: 'Platform sync', icon: 'fa-arrows-rotate', href: 'sync.html', badge: '4' },
      { id: 'pages', label: 'Registration pages', icon: 'fa-globe', href: 'pages.html' },
    ]},
    { group: 'Engage', items: [
      { id: 'emails', label: 'Email follow-ups', icon: 'fa-envelope-open-text', href: 'emails.html' },
      { id: 'contacts', label: 'Contacts', icon: 'fa-address-book', href: 'contacts.html' },
    ]},
    { group: 'On the day', items: [
      { id: 'checkin', label: 'Check-in', icon: 'fa-qrcode', href: 'checkin.html' },
      { id: 'analytics', label: 'Analytics', icon: 'fa-chart-mixed', href: 'analytics.html' },
    ]},
  ];

  var page = document.body.getAttribute('data-page') || '';
  var shell = document.querySelector('[data-app-shell]');
  if (!shell) return;

  function navLink(it) {
    var on = it.id === page;
    return '<a href="' + it.href + '"' + (on ? ' aria-current="page"' : '') +
      ' class="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-white/65 transition hover:bg-white/[.06] hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white">' +
      '<i class="fa-regular ' + it.icon + ' w-5 text-center text-white/45 transition group-hover:text-white group-aria-[current=page]:text-gold-400"></i>' +
      '<span class="flex-1">' + it.label + '</span>' +
      (it.badge ? '<span class="rounded-full bg-brand-500 px-2 py-0.5 text-[11px] font-bold text-white">' + it.badge + '</span>' : '') +
      '</a>';
  }

  var groups = NAV.map(function (g) {
    return '<div><p class="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-[.18em] text-white/30">' + g.group + '</p>' +
      '<div class="space-y-0.5">' + g.items.map(navLink).join('') + '</div></div>';
  }).join('');

  var sidebar =
    '<aside id="iv-sidebar" data-open="false" class="fixed inset-y-0 left-0 z-50 flex w-[272px] -translate-x-full flex-col bg-forest-900 text-white transition-transform duration-300 data-[open=true]:translate-x-0 lg:translate-x-0">' +
      '<div class="flex h-[72px] items-center justify-between px-5">' +
        '<a href="dashboard.html" class="flex items-center gap-2.5" aria-label="Iventis dashboard">' +
          '<span class="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950"><i class="fa-solid fa-ticket-simple -rotate-12"></i></span>' +
          '<span class="font-display text-2xl font-bold tracking-tight">iventis</span></a>' +
        '<button type="button" data-sidebar-close aria-label="Close menu" class="grid h-9 w-9 place-items-center rounded-lg text-white/60 hover:bg-white/10 lg:hidden"><i class="fa-regular fa-xmark text-lg"></i></button>' +
      '</div>' +
      // workspace switcher
      '<button type="button" class="mx-4 flex items-center gap-3 rounded-2xl bg-white/[.06] p-2.5 text-left ring-1 ring-white/10 transition hover:bg-white/10">' +
        '<span class="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 font-display text-sm font-bold">LF</span>' +
        '<span class="min-w-0 flex-1"><b class="block truncate text-sm">Lagos Founders Meetup</b><span class="text-xs text-white/50">Organiser plan</span></span>' +
        '<i class="fa-regular fa-chevron-down text-xs text-white/40"></i></button>' +
      '<nav class="iv-scroll mt-6 flex-1 space-y-6 overflow-y-auto px-3" aria-label="App">' + groups + '</nav>' +
      // upgrade / extension nudge
      '<div class="relative mx-4 mb-3 mt-4 overflow-hidden rounded-2xl">' +
        '<img src="assets/images/confetti.jpg" alt="" class="absolute inset-0 h-full w-full object-cover opacity-40">' +
        '<div class="relative bg-gradient-to-t from-forest-950/90 to-forest-950/40 p-4">' +
          '<p class="font-display font-bold leading-tight">Extension connected</p>' +
          '<p class="mt-1 text-xs text-white/60">Chrome · v1.4 · syncing 4 platforms</p>' +
          '<div class="mt-3 flex items-center gap-1.5 text-xs font-medium text-brand-300"><span class="iv-ping relative h-2 w-2 rounded-full bg-brand-300"></span>Live</div>' +
        '</div></div>' +
      '<div class="border-t border-white/10 p-3">' +
        '<a href="settings.html"' + (page === 'settings' ? ' aria-current="page"' : '') + ' class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-white/65 hover:bg-white/[.06] hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white"><i class="fa-regular fa-gear w-5 text-center text-white/45"></i>Settings</a>' +
        '<a href="#" class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-white/65 hover:bg-white/[.06] hover:text-white"><i class="fa-regular fa-circle-question w-5 text-center text-white/45"></i>Help &amp; docs</a>' +
      '</div>' +
    '</aside>' +
    '<div data-sidebar-overlay class="fixed inset-0 z-40 hidden bg-forest-950/60 backdrop-blur-sm lg:hidden"></div>';

  var topbar =
    '<header class="sticky top-0 z-30 border-b border-forest-900/10 bg-paper/85 backdrop-blur-xl">' +
      '<div class="flex h-[72px] items-center gap-3 px-4 sm:px-6 lg:px-8">' +
        '<button type="button" data-sidebar-open aria-label="Open menu" class="grid h-10 w-10 place-items-center rounded-xl text-forest-900 hover:bg-forest-900/5 lg:hidden"><i class="fa-regular fa-bars text-lg"></i></button>' +
        '<label class="relative hidden max-w-md flex-1 md:block">' +
          '<span class="sr-only">Search</span>' +
          '<i class="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300"></i>' +
          '<input type="search" placeholder="Search events, guests, emails…" class="h-11 w-full rounded-full bg-white pl-11 pr-14 text-sm text-forest-900 outline-none ring-1 ring-forest-900/10 transition placeholder:text-ink-300 focus:ring-2 focus:ring-brand-500">' +
          '<kbd class="absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-paper px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-500 ring-1 ring-forest-900/10">Ctrl K</kbd>' +
        '</label>' +
        '<div class="ml-auto flex items-center gap-1.5 sm:gap-2">' +
          '<button type="button" aria-label="Search" class="grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/5 md:hidden"><i class="fa-regular fa-magnifying-glass"></i></button>' +
          '<button type="button" class="hidden items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 sm:inline-flex"><i class="fa-solid fa-sparkles text-gold-500"></i>Ask Ivy</button>' +
          '<button type="button" aria-label="Notifications" class="relative grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/5"><i class="fa-regular fa-bell"></i><span class="absolute right-2.5 top-2 h-2 w-2 rounded-full bg-gold-400 ring-2 ring-paper"></span></button>' +
          '<a href="create-event.html" class="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-800 sm:px-5"><i class="fa-regular fa-plus text-gold-400"></i><span class="hidden sm:inline">Create event</span></a>' +
          '<button type="button" aria-label="Account" class="ml-1 overflow-hidden rounded-full ring-2 ring-white"><img src="assets/images/people/p1.jpg" alt="" class="h-10 w-10 object-cover"></button>' +
        '</div>' +
      '</div>' +
    '</header>';

  document.body.insertAdjacentHTML('afterbegin', sidebar);
  shell.classList.add('lg:pl-[272px]', 'min-h-screen');
  shell.insertAdjacentHTML('afterbegin', topbar);

  // mobile open/close
  var aside = document.getElementById('iv-sidebar');
  var overlay = document.querySelector('[data-sidebar-overlay]');
  function setOpen(open) {
    aside.setAttribute('data-open', String(open));
    overlay.classList.toggle('hidden', !open);
    document.body.classList.toggle('overflow-hidden', open);
  }
  document.querySelector('[data-sidebar-open]').addEventListener('click', function () { setOpen(true); });
  document.querySelector('[data-sidebar-close]').addEventListener('click', function () { setOpen(false); });
  overlay.addEventListener('click', function () { setOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
})();
