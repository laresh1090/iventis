# What makes Ivy hard to copy

**Written:** 2026-12-22, at the start of Phase 2, so the data Ivy needs starts being collected now.
**Owner's requirement (2026-12-22):** "Ivy has to be very unique and compelling, so much that clients can definitely vouch that what they get from Ivy would take a mountain to get as easily from generative AI."

This file is the design brief for Ivy (Phase 4). It says what Ivy will do that a general AI chat (ChatGPT, Gemini, Claude on the web) can't, and what we must start recording now so Ivy has something to work from on day one.

---

## 1. The test every Ivy feature must pass

An organiser could paste a question into ChatGPT for free. So every Ivy feature must stand on at least one thing a general AI chat **does not have**:

| What Ivy has | Why a general AI can't get it |
|---|---|
| **A. The organiser's own history.** Every registration with its time, every check-in with its time, no-shows, ticket sales by tier and day, page visits, where each guest came from, payments and refunds | It lives in Iventis. Pasting it into a chat each time would take hours, and the organiser doesn't have it in one place anyway |
| **B. Numbers from many events (opt-in, anonymised).** What usually happens at a Thursday meetup in Lagos, a paid workshop, a free conference | No single organiser has this; it only exists because many organisers use Iventis |
| **C. The power to act.** Ivy can create the event, fill the platforms' forms through the extension, build the invite list, schedule the reminders | A chat can only give text that the organiser then copies by hand into five places |
| **D. It watches.** Ivy checks every event every day and speaks up when something is off | A chat only answers when asked, and only about what it's told |
| **E. Local knowledge built in.** Nigerian public holidays, payday timing, rainy season, Friday traffic, Naira prices and Paystack fees, Pidgin when the organiser wants it | A general AI knows some of it, inconsistently, and never applies it unprompted |

If a feature passes none of A–E, it isn't an Ivy feature. It's a feature anyone gets for free.

## 2. The rule that makes Ivy trustworthy: our maths, AI's words

- **Every number Ivy states is computed by our own code** from the database, with plain statistics (averages, rates, ranges from past events). The AI model never invents a number.
- The AI model's job is the language: explaining the numbers, writing copy, understanding what the organiser asks.
- **Every insight shows its receipts:** "Based on your last 4 events (612 guests)". Tapping it shows the figures.
- When there isn't enough history, Ivy says so ("After 2 more events I can forecast your turnout") and uses benchmarks (B) if the organiser has opted in.

This is also what makes Ivy compelling: a general AI that guesses a turnout is a toy; a turnout forecast built from your own last 6 events is a tool.

## 3. The signature features

Each has a plain name the organiser will remember and tell other organisers about.

### 3.1 True headcount (passes A, B, E)
"How many people will actually walk in?" A range per ticket type, from the organiser's own show-up rates (free tickets vs paid, early vs late sign-ups, past events of the same kind), the day and time, and the month (rainy season, December).
> "Of your 212 sign-ups, expect **118 to 134** to come. Order **130** meal packs, not 212. Last time you ordered for everyone and 41% didn't come."

This saves real money on food, drinks, chairs and venue size. It's the feature organisers will quote.

### 3.2 Pace check (passes A, B, D)
Compares sign-ups so far with the organiser's past events at the same number of days before the start.
> "You're **22% behind** the Founders Supper Club at this point. At this pace you'll finish at about **160 of 250**. The page had 1,900 visits but only 6% signed up; last time it was 14%. The ticket price is the main change."

Ivy then offers the levers it can actually pull (C): a reminder to past guests, an early-bird ticket, a new listing.

### 3.3 Channel truth (passes A, C)
Every listing the extension creates carries its own tracked link, and registrations pulled back from platforms keep their source. So Ivy knows which channel brings people **who actually come**, not just sign up.
> "Eventbrite brought 40% of your sign-ups but only 24% of the people who came. WhatsApp brought fewer, but 81% of them showed up."

No platform tells an organiser this about the others. Only the place that holds every channel and the door scanner can.

### 3.4 Door plan (passes A)
From past check-in times: when the rush comes and how many scanners are needed.
> "70% of your guests arrive between **6:10 and 6:40 pm**. Put 3 people on the door until 6:45, then 1 is enough. Start the first talk at 6:50, not 6:30: your guests are 25 minutes late on average."

### 3.5 Guest radar (passes A, C)
Who to invite, from the organiser's own contacts: regulars, regulars who have gone quiet, people who came to similar events, people who registered twice and never came (send them a "still coming?" check, not a ticket). Ivy builds the list as a real segment, ready to email (Phase 3).

### 3.6 One brief, everywhere (passes C, E)
The organiser describes the event in a few lines, or a voice note. Ivy produces the event (title, description, agenda, tiers, run of show, checklist, budget, emails), and for each platform a version that fits that platform's limits (title length, categories, summary length, which come from its site pack). After the organiser approves, the extension fills every platform's form. A chat gives text; Ivy gives listings that are already filled in.

### 3.7 Ticket coach (passes A, B, E)
From the organiser's own sales: tiers that sold out in two days were priced too low; tiers that never moved were too high or too many. It knows Paystack's fee and whether the organiser absorbs it, round Naira prices, and payday timing (open sales near the 25th, when salaries land).

### 3.8 The 60-second debrief (passes A, D)
When the event ends, Ivy writes the debrief without being asked: turnout vs the forecast, the arrival curve, which channels worked, money in and refunds, the no-show list, and three changes for next time. Thank-you and "we missed you" emails are drafted for the right people.

### 3.9 Ivy watches (passes D)
Once a day, Ivy looks at every upcoming event and only speaks up when something matters: pace dropping, a tier about to sell out, a page with many visits and few sign-ups, a payment the organiser must refund by hand, a listing whose platform form changed. Quiet otherwise. Each nudge comes with one action it can take.

### 3.10 Benchmarks (passes B, opt-in only)
"Thursday meetups in Lagos: median show-up 58%; yours: 71%." Only from workspaces that opt in, only as totals over at least 10 workspaces, never one organiser's figures. This grows with every organiser who joins, which no general AI can copy.

## 4. What must be recorded from now on (Phases 2 and 3)

Ivy's features are only as good as the history behind them. Most of it is already stored; the gaps are filled as each phase is built:

| Needed for | Data | Status |
|---|---|---|
| True headcount, debrief | registration time, ticket type, price paid, check-in time, cancellations | Stored (slices 2, 4, 8) |
| Pace check | daily registrations, page visits | Stored (slices 2, 7) |
| Channel truth | a tracked link per listing; the source of every page visit and registration | **Phase 2**: every listing gets its own link (`?src=<platform>`), and visits and registrations record it |
| Channel truth | registrations pulled from platforms keep their platform as source | **Phase 2** (attendee pull) |
| Door plan | check-in times | Stored (slice 4) |
| Guest radar | one contact across events, attended or not | Stored (slice 3) |
| Ticket coach | when each tier sold out, price and fee | Stored (slices 1, 8) |
| Debrief, nudges | email sends, opens, clicks | Phase 3 |
| Food and venue planning | what the organiser spent per guest (optional field) | Phase 4, asked by Ivy |
| Benchmarks | opt-in flag per workspace | Phase 4 |

## 5. How it's built (Phase 4 outline)

- **Insight engine** (`backend/src/insights/`): plain TypeScript functions, no AI: `turnoutForecast(eventId)`, `paceCheck(eventId)`, `channelTruth(workspaceId)`, `doorPlan(eventId)`, `guestRadar(eventId)`, `ticketCoach(eventId)`. Each returns numbers plus its receipts. Fully unit-tested with made-up histories.
- **Ivy** (the waterfall from research/01): receives the question plus the insight results as tool outputs, and writes the answer. Tools, not routers, as Porter does. Changes only through confirm cards.
- **Watcher**: a daily background job (Phase 3 jobs) runs the insight functions and keeps only nudges above a threshold.
- **The free plan counts AI calls only**: insights computed by our code are free and unlimited; the free allowance is spent only when the AI model writes something. A free organiser still sees the forecast numbers; the paid plan adds the explanations, the writing and the actions.

## 6. Open questions for the owner (when Phase 4 starts)

1. Should the forecast numbers be free for everyone (as in section 5), with the paid plan adding the AI explanations and actions?
2. Benchmarks: opt-in per workspace (proposed) or on by default with an opt-out?
3. Voice notes for "One brief, everywhere": English only at first, or Pidgin too?
