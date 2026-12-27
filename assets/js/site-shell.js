/* ==================================================
   Logged-out (guest) shell: <SiteHeader />, <SiteFooter />, <ChatWidget />.
   Renders into [data-site-header], [data-site-footer], [data-site-chat].
   In Next.js this file becomes app/(site)/layout.tsx; the active link
   comes from usePathname() instead of <body data-page>.
   Load BEFORE site.js (site.js wires up the menu + chat it renders).
   ================================================== */
(function () {
  'use strict';
  var page = document.body.getAttribute('data-page') || '';

  var NAV = [
    { id: 'features', label: 'Features', href: 'features.html' },
    { id: 'pricing', label: 'Pricing', href: 'pricing.html' },
    { id: 'about', label: 'About', href: 'about.html' },
    { id: 'contact', label: 'Contact', href: 'contact.html' },
  ];
  function cur(id) { return id === page ? ' aria-current="page"' : ''; }

  var LOGO = '<span class="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950"><i class="fa-solid fa-ticket-simple -rotate-12"></i></span>';

  var header =
    '<header data-header data-scrolled="false" class="group/h fixed inset-x-0 top-0 z-50 px-4 pt-4 transition-all">' +
      '<div class="mx-auto flex h-16 max-w-site items-center justify-between rounded-full border border-white/10 bg-forest-950/40 pl-5 pr-2 backdrop-blur-xl transition-colors group-data-[scrolled=true]/h:bg-forest-950/90">' +
        '<a href="index.html" class="flex items-center gap-2.5" aria-label="Iventis home">' + LOGO +
          '<span class="font-display text-2xl font-bold tracking-tight text-white">iventis</span></a>' +
        '<nav class="hidden items-center gap-1 text-[15px] font-medium text-white/70 lg:flex" aria-label="Main">' +
          NAV.map(function (n) {
            return '<a href="' + n.href + '"' + cur(n.id) + ' class="rounded-full px-4 py-2 transition hover:bg-white/10 hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white">' + n.label + '</a>';
          }).join('') +
        '</nav>' +
        '<div class="flex items-center gap-1.5">' +
          '<a href="login.html" class="hidden rounded-full px-4 py-2 text-[15px] font-medium text-white/80 transition hover:text-white sm:block">Sign in</a>' +
          '<a href="signup.html" class="hidden items-center gap-2 rounded-full bg-gold-400 px-5 py-3 text-[15px] font-semibold text-forest-950 transition hover:bg-gold-300 sm:inline-flex">Start organising <i class="fa-regular fa-arrow-right text-sm"></i></a>' +
          '<button data-menu-toggle aria-expanded="false" aria-label="Menu" class="group grid h-12 w-12 place-items-center rounded-full text-white hover:bg-white/10 lg:hidden">' +
            '<i class="fa-regular fa-bars text-lg group-aria-expanded:hidden"></i><i class="fa-regular fa-xmark hidden text-xl group-aria-expanded:block"></i></button>' +
        '</div>' +
      '</div>' +
      '<div data-mobile-menu class="mx-auto mt-2 hidden max-w-site rounded-3xl border border-white/10 bg-forest-950/95 p-4 backdrop-blur-xl lg:hidden">' +
        '<nav class="grid text-lg font-medium text-white" aria-label="Mobile">' +
          '<a href="index.html"' + cur('home') + ' class="rounded-2xl px-4 py-3 hover:bg-white/5 aria-[current=page]:text-gold-400">Home</a>' +
          NAV.map(function (n) { return '<a href="' + n.href + '"' + cur(n.id) + ' class="rounded-2xl px-4 py-3 hover:bg-white/5 aria-[current=page]:text-gold-400">' + n.label + '</a>'; }).join('') +
          '<a href="login.html" class="rounded-2xl px-4 py-3 hover:bg-white/5">Sign in</a>' +
        '</nav>' +
        '<a href="signup.html" class="mt-3 flex items-center justify-center gap-2 rounded-full bg-gold-400 py-3.5 font-semibold text-forest-950">Start organising <i class="fa-regular fa-arrow-right text-sm"></i></a>' +
      '</div>' +
    '</header>';

  function col(title, links) {
    return '<div><h4 class="text-sm font-bold uppercase tracking-widest text-brand-300">' + title + '</h4><ul class="mt-5 space-y-3 text-white/65">' +
      links.map(function (l) { return '<li><a href="' + l[1] + '" class="flex items-center gap-2 hover:text-white">' + l[0] + '</a></li>'; }).join('') + '</ul></div>';
  }

  var footer =
    '<footer class="overflow-hidden bg-white px-4 pb-4">' +
      '<div class="overflow-hidden rounded-[44px] bg-forest-900 px-6 pt-16 text-white sm:px-12">' +
        '<div class="mx-auto grid max-w-site gap-12 sm:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">' +
          '<div class="sm:col-span-3 lg:col-span-1">' +
            '<a href="index.html" class="flex items-center gap-2.5"><span class="grid h-10 w-10 place-items-center rounded-full bg-gold-400 text-forest-950"><i class="fa-solid fa-ticket-simple -rotate-12"></i></span><span class="font-display text-3xl font-bold">iventis</span></a>' +
            '<p class="mt-5 max-w-xs text-white/55">The event operating system. Create once, list everywhere, follow up forever.</p>' +
            '<form class="mt-7 flex max-w-sm rounded-full bg-white/[.07] p-1.5 ring-1 ring-white/10" onsubmit="return false">' +
              '<label for="news" class="sr-only">Email address</label>' +
              '<input id="news" type="email" placeholder="Get organiser tips" class="min-w-0 flex-1 bg-transparent px-4 text-sm text-white outline-none placeholder:text-white/40">' +
              '<button class="rounded-full bg-gold-400 px-5 py-2.5 text-sm font-semibold text-forest-950 hover:bg-gold-300">Subscribe</button></form>' +
          '</div>' +
          col('Product', [['Platform sync', 'features.html#sync'], ['Registration pages', 'features.html#pages'], ['Email follow-ups', 'features.html#emails'], ['Contacts', 'features.html#contacts'], ['Check-in &amp; analytics', 'features.html#day']]) +
          col('Company', [['About', 'about.html'], ['Pricing', 'pricing.html'], ['Contact', 'contact.html'], ['Book a demo', 'contact.html?topic=demo']]) +
          '<div>' + col('Extension', [['<i class="fa-brands fa-chrome"></i>Chrome', '#'], ['<i class="fa-brands fa-edge"></i>Edge', '#']]).replace(/^<div>|<\/div>$/g, '') +
            '<div class="mt-7 flex gap-2">' +
              '<a href="#" aria-label="Instagram" class="grid h-10 w-10 place-items-center rounded-full bg-white/[.07] hover:bg-gold-400 hover:text-forest-950"><i class="fa-brands fa-instagram"></i></a>' +
              '<a href="#" aria-label="LinkedIn" class="grid h-10 w-10 place-items-center rounded-full bg-white/[.07] hover:bg-gold-400 hover:text-forest-950"><i class="fa-brands fa-linkedin-in"></i></a>' +
              '<a href="#" aria-label="Twitter" class="grid h-10 w-10 place-items-center rounded-full bg-white/[.07] hover:bg-gold-400 hover:text-forest-950"><i class="fa-brands fa-twitter"></i></a>' +
            '</div></div>' +
        '</div>' +
        '<div class="mx-auto mt-14 flex max-w-site flex-col justify-between gap-2 border-t border-white/10 py-6 text-sm text-white/45 sm:flex-row">' +
          '<p>© 2026 Iventis. All rights reserved.</p><p class="flex gap-6"><a href="#" class="hover:text-white">Privacy</a><a href="#" class="hover:text-white">Terms</a></p></div>' +
        '<p aria-hidden="true" class="iv-outline -mb-[0.22em] select-none text-center font-display text-[22vw] font-bold leading-none tracking-tighter">iventis</p>' +
      '</div>' +
    '</footer>';

  function chip(t) { return '<button data-chat-chip class="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-forest-900 ring-1 ring-forest-900/15 transition hover:bg-forest-900 hover:text-white">' + t + '</button>'; }

  var chat =
    '<div class="fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-3 sm:bottom-7 sm:right-7">' +
      '<section id="iv-chat-panel" data-open="false" aria-hidden="true" aria-label="Chat with Ivy" class="flex h-[min(600px,calc(100vh-120px))] w-[calc(100vw-40px)] flex-col overflow-hidden rounded-[28px] bg-paper shadow-poster ring-1 ring-forest-900/10 sm:w-[390px]">' +
        '<div class="relative isolate overflow-hidden px-5 pb-6 pt-5 text-white">' +
          '<img src="assets/images/hall-crowd.jpg" alt="" class="absolute inset-0 -z-20 h-full w-full object-cover">' +
          '<div aria-hidden="true" class="absolute inset-0 -z-10 bg-gradient-to-br from-forest-950/95 via-forest-900/90 to-brand-700/80"></div>' +
          '<div class="flex items-start justify-between"><div class="flex items-center gap-3">' +
            '<span class="relative grid h-12 w-12 place-items-center rounded-full bg-gold-400 text-lg text-forest-950"><i class="fa-solid fa-sparkles"></i><span class="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-brand-300 ring-2 ring-forest-900"></span></span>' +
            '<div><p class="font-display text-xl font-bold leading-tight">Ivy</p><p class="text-xs text-white/65">Iventis assistant · replies instantly</p></div></div>' +
            '<button data-chat-toggle aria-label="Close chat" class="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/20"><i class="fa-regular fa-xmark"></i></button></div>' +
          '<p class="mt-5 font-display text-2xl font-bold leading-tight">Planning an event?<br><span class="text-gold-300">Ask me anything.</span></p>' +
        '</div>' +
        '<div data-chat-log class="iv-scroll flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">' +
          '<div class="flex items-end gap-2"><span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-forest-800 text-[11px] text-gold-400"><i class="fa-solid fa-sparkles"></i></span>' +
            '<div class="max-w-[82%] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-sm leading-relaxed text-ink-700 shadow-sm ring-1 ring-ink-100">Hi 👋 I\'m Ivy. I can show you how Iventis lists your event everywhere, runs registration and sends your follow-ups.</div></div>' +
          '<div data-chat-chips class="flex flex-wrap gap-2 pl-9">' + chip('How does Eventbrite sync work?') + chip('Can I use my own domain?') + chip('Email follow-up templates') + chip('Pricing') + '</div>' +
        '</div>' +
        '<form data-chat-form class="m-3 mt-0 flex items-center gap-2 rounded-full bg-white p-1.5 ring-1 ring-forest-900/10 focus-within:ring-brand-500">' +
          '<label for="iv-chat-input" class="sr-only">Message</label>' +
          '<input id="iv-chat-input" data-chat-input type="text" autocomplete="off" placeholder="Ask about Iventis…" class="min-w-0 flex-1 bg-transparent px-3 text-sm text-forest-900 outline-none placeholder:text-ink-300">' +
          '<button type="submit" aria-label="Send" class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400 transition hover:bg-forest-800"><i class="fa-solid fa-paper-plane-top"></i></button>' +
        '</form>' +
      '</section>' +
      '<button data-chat-toggle data-chat-launcher aria-expanded="false" aria-label="Chat with Ivy" class="group relative flex h-16 items-center gap-3 rounded-full bg-forest-900 pl-2 pr-2 text-white shadow-poster ring-1 ring-white/10 transition hover:-translate-y-0.5 aria-expanded:pr-2 sm:pr-6">' +
        '<span class="grid h-12 w-12 place-items-center rounded-full bg-gold-400 text-lg text-forest-950"><i class="fa-solid fa-sparkles group-aria-expanded:hidden"></i><i class="fa-regular fa-xmark hidden text-xl group-aria-expanded:block"></i></span>' +
        '<span class="hidden text-left text-sm leading-tight sm:block sm:group-aria-expanded:hidden"><b class="block">Ask Ivy</b><span class="text-xs text-white/55">we reply instantly</span></span>' +
        '<span data-chat-badge class="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-brand-400 text-[11px] font-bold ring-2 ring-white">1</span>' +
      '</button>' +
    '</div>';

  function mount(sel, html) { var el = document.querySelector(sel); if (el) el.outerHTML = html; }
  mount('[data-site-header]', header);
  mount('[data-site-footer]', footer);
  mount('[data-site-chat]', chat);
})();
