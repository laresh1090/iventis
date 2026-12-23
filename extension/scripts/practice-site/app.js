// The practice platform's page script. Plain JavaScript on purpose: it is a
// stand-in for a real platform, not part of Iventis. See ../practice-site.mjs.
(() => {
  const app = document.getElementById("app");
  // The form's own state. Like a React app, only input/change events update it,
  // and every step is drawn again from it.
  const state = {
    title: "", summary: "", category: "", tags: "", format: "",
    startDate: "", startTime: "", endDate: "", endTime: "", venue: "", address: "", city: "",
    description: [], website: "", cover: null,
    ticketName: "", price: "", quantity: "", free: false,
  };
  // The draft outlives a reload in the same tab, as real platforms keep a draft
  // between steps (Eventbrite keeps it on its server). Opening /create/when
  // after filling /create/basics in the same tab shows the answers given there
  // (the address box for an event at a venue). A new tab starts empty. The
  // picture isn't kept: its preview only lives as long as the page.
  const DRAFT = "practice-draft";
  const EMPTY = JSON.stringify(state);
  try {
    Object.assign(state, JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}"), { cover: null });
  } catch {
    sessionStorage.removeItem(DRAFT);
  }
  addEventListener("pagehide", () => sessionStorage.setItem(DRAFT, JSON.stringify({ ...state, cover: null })));
  const STEPS = [
    { path: "/create/basics", heading: "Basic info" },
    { path: "/create/when", heading: "Date and location" },
    { path: "/create/details", heading: "Details" },
    // PRACTICE_CHANGE (see ../practice-site.mjs) pretends the platform changed its form.
    { path: "/create/tickets", heading: window.PRACTICE_CHANGE === "heading" ? "Add your tickets" : "Tickets" },
  ];
  // Ids change on every load, like generated ids on real platforms, so a pack can't rely on them.
  const uid = () => `f-${Math.random().toString(36).slice(2, 8)}`;
  const TIMES = [];
  for (let h = 0; h < 24; h++) for (const m of ["00", "30"]) TIMES.push(`${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`);

  function textField(key, label, extra = "") {
    const id = uid();
    return `<div class="field"><label for="${id}">${label}</label><input type="text" id="${id}" data-key="${key}" value="${esc(state[key])}" ${extra}></div>`;
  }
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

  function stepHtml(i) {
    if (i === 0) {
      const cat = uid();
      const sum = uid();
      return `
        ${textField("title", "Event title *", 'maxlength="75"')}
        <div class="field"><label for="${sum}">Summary</label><textarea id="${sum}" data-key="summary" maxlength="140" rows="2">${esc(state.summary)}</textarea></div>
        <div class="field"><label for="${cat}">Category</label>
          <select id="${cat}" data-key="category">
            <option value="">Choose one</option>
            ${["Business", "Music", "Technology", "Food & Drink", "Community", "Other"].map((c, n) => `<option value="c${n + 1}" ${state.category === `c${n + 1}` ? "selected" : ""}>${c}</option>`).join("")}
          </select></div>
        <div class="field"><input type="text" aria-label="Tags" placeholder="Add tags, separated by commas" data-key="tags" value="${esc(state.tags)}"></div>
        <div class="field"><span class="label">Where will it happen?</span>
          <div class="radios" role="radiogroup" aria-label="Where will it happen?">
            <label><input type="radio" name="format" value="venue" ${state.format === "venue" ? "checked" : ""}> At a venue</label>
            <label><input type="radio" name="format" value="online" ${state.format === "online" ? "checked" : ""}> Online</label>
          </div></div>`;
    }
    if (i === 1) {
      const endTime = uid();
      return `
        <div class="row">${textField("startDate", "Start date", 'placeholder="MM/DD/YYYY"')}
          <div class="field"><span class="label" id="st-label">Start time</span>
            <div class="pv-select" data-key="startTime">
              <div class="pv-select__control"><input role="combobox" aria-labelledby="st-label" readonly value="${esc(state.startTime)}" placeholder="Select…"><span>▾</span></div>
            </div></div></div>
        <div class="row">${textField("endDate", "End date", 'placeholder="MM/DD/YYYY"')}
          <div class="field"><label for="${endTime}">End time</label>
            <select id="${endTime}" data-key="endTime"><option value="">Select…</option>${TIMES.map((t) => `<option ${state.endTime === t ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
        ${state.format === "online" ? "" : textField("venue", "Venue name")}
        <div class="field" id="address-field" style="${state.format === "venue" ? "" : "display:none"}">${textField("address", "Address")}</div>
        ${textField("city", "City")}`;
    }
    if (i === 2) {
      return `
        <div class="field"><span class="label" id="desc-label">Description</span>
          <div class="editor" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="desc-label">${state.description.map((p) => `<p>${esc(p)}</p>`).join("") || "<p><br></p>"}</div></div>
        ${textField("website", "Website or registration link")}
        <div class="field"><span class="label" id="img-label">Event image</span>
          <label class="dropzone" aria-labelledby="img-label">
            ${state.cover ? `<img src="${state.cover.url}" alt="" class="cover"><span>${esc(state.cover.name)} · Change</span>` : "<span>Drag an image here or click to upload (JPG or PNG, up to 10 MB)</span>"}
            <input type="file" accept="image/png,image/jpeg,image/webp" data-key="cover" hidden>
          </label></div>`;
    }
    const price = uid();
    const qty = uid();
    const free = uid();
    return `
      ${textField("ticketName", window.PRACTICE_CHANGE === "label" ? "Ticket name shown on receipts" : "Ticket name")}
      <div class="row"><div class="field"><label for="${price}">Price (₦)</label><input type="number" id="${price}" data-key="price" value="${esc(state.price)}"></div>
      <div class="field"><label for="${qty}">Quantity</label><input type="number" id="${qty}" data-key="quantity" value="${esc(state.quantity)}"></div></div>
      <div class="field"><label><input type="checkbox" id="${free}" data-key="free" ${state.free ? "checked" : ""}> Free ticket</label></div>`;
  }

  function render() {
    const path = location.pathname;
    const done = /^\/events\/(\d+)$/.exec(path);
    if (done) {
      app.innerHTML = `<h1>Your event is live!</h1><p>People can now find and book it.</p><p><a id="view" href="/e/${done[1]}">View your event</a> · <a href="/manage/${done[1]}/attendees">Manage attendees</a></p>`;
      return;
    }
    const manage = /^\/manage\/(\d+)\/attendees$/.exec(path);
    if (manage) return attendees(manage[1]);
    let i = STEPS.findIndex((s) => s.path === path);
    if (i < 0) {
      history.replaceState(null, "", STEPS[0].path);
      i = 0;
    }
    app.innerHTML = `
      <p class="steps">Step ${i + 1} of ${STEPS.length}</p>
      <h1>${STEPS[i].heading}</h1>
      <form id="form" novalidate>${stepHtml(i)}
        <div class="actions">
          ${i > 0 ? '<button type="button" id="back">Back</button>' : "<span></span>"}
          <button class="primary" type="submit">${i === STEPS.length - 1 ? "Publish" : "Save and continue"}</button>
        </div></form>`;
    wire(i);
  }

  function go(path) {
    history.pushState(null, "", path);
    render();
  }

  function wire(i) {
    const form = document.getElementById("form");
    form.addEventListener("input", onChange);
    form.addEventListener("change", onChange);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (i < STEPS.length - 1) return go(STEPS[i + 1].path);
      const res = await fetch("/api/publish", { method: "POST", body: JSON.stringify({ ...state, cover: state.cover ? { name: state.cover.name, size: state.cover.size } : null, description: state.description.join("\n\n") }) });
      const { id } = await res.json();
      Object.assign(state, JSON.parse(EMPTY));
      sessionStorage.removeItem(DRAFT);
      go(`/events/${id}`);
    });
    document.getElementById("back")?.addEventListener("click", () => go(STEPS[i - 1].path));

    // The scripted dropdown: opens on mousedown, options picked with the mouse.
    for (const box of form.querySelectorAll(".pv-select")) {
      const control = box.querySelector(".pv-select__control");
      control.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (box.querySelector(".pv-select__menu")) return closeMenu(box);
        const menu = document.createElement("div");
        menu.className = "pv-select__menu";
        menu.id = uid();
        menu.setAttribute("role", "listbox");
        menu.innerHTML = TIMES.map((t) => `<div class="pv-select__option" role="option">${t}</div>`).join("");
        box.appendChild(menu);
        box.querySelector("input").setAttribute("aria-controls", menu.id);
        box.querySelector("input").setAttribute("aria-expanded", "true");
        menu.addEventListener("mousedown", (ev) => {
          const opt = ev.target.closest(".pv-select__option");
          if (!opt) return;
          ev.preventDefault();
          state[box.dataset.key] = opt.textContent;
          box.querySelector("input").value = opt.textContent;
          closeMenu(box);
        });
      });
    }

    const zone = form.querySelector(".dropzone");
    if (zone) {
      zone.addEventListener("dragover", (e) => e.preventDefault());
      zone.addEventListener("drop", (e) => {
        e.preventDefault();
        takeCover(e.dataTransfer?.files?.[0]);
      });
    }

    // The rich-text editor keeps paragraphs in state. Typing is read back on
    // "input"; scripted text arrives as beforeinput events, which a browser
    // doesn't apply by itself, so the editor applies them (as ProseMirror does).
    const editor = form.querySelector(".editor");
    if (editor) {
      editor.addEventListener("beforeinput", (e) => {
        if (e.isTrusted) return;
        e.preventDefault();
        if (e.inputType === "insertParagraph") state.description.push("");
        if (e.inputType === "insertText") {
          if (!state.description.length) state.description.push("");
          state.description[state.description.length - 1] += e.data ?? "";
        }
        editor.innerHTML = state.description.map((p) => `<p>${esc(p)}</p>`).join("");
      });
      editor.addEventListener("input", (e) => {
        if (!e.isTrusted) return;
        state.description = [...editor.querySelectorAll("p")].map((p) => p.textContent).filter(Boolean);
      });
    }
  }

  // The image box, like a real platform's: a chosen or dropped picture is read
  // and shown; anything that isn't an image is refused.
  function takeCover(file) {
    if (!file || !/^image\//.test(file.type)) return;
    state.cover = { name: file.name, size: file.size, url: URL.createObjectURL(file) };
    render();
  }

  function closeMenu(box) {
    box.querySelector(".pv-select__menu")?.remove();
    box.querySelector("input").removeAttribute("aria-controls");
    box.querySelector("input").setAttribute("aria-expanded", "false");
  }

  function onChange(e) {
    const el = e.target;
    if (el.name === "format") {
      state.format = el.value;
      // The address box appears only for venue events, like a real platform's follow-up question.
      const field = document.getElementById("address-field");
      if (field) field.style.display = state.format === "venue" ? "" : "none";
      return;
    }
    if (el.type === "file") return takeCover(el.files?.[0]);
    const key = el.dataset?.key;
    if (!key) return;
    state[key] = el.type === "checkbox" ? el.checked : el.value;
  }

  // ---------------------------------------------------------------------------
  // The attendee list (two-way, D-72): drawn after its data arrives, like a real
  // platform's. 5 people a page; "Next" changes the page without a page load.
  // ---------------------------------------------------------------------------
  const PER_PAGE = 5;
  const money = (naira) => (naira ? `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: 2 })}` : "Free");
  const shortDate = (iso) =>
    new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

  async function attendees(id, page = 0) {
    if (!app.querySelector("table.attendees")) app.innerHTML = `<p class="steps">Loading attendees…</p>`;
    const res = await fetch(`/api/events/${id}/attendees`);
    if (!res.ok) {
      app.innerHTML = `<h1>Not found</h1><p>There's no event ${esc(id)} on this server (it forgets events when restarted).</p>`;
      return;
    }
    const data = await res.json();
    const pages = Math.max(1, Math.ceil(data.attendees.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    const rows = data.attendees.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
    app.innerHTML = `
      <p class="steps">${esc(data.event)} · ${data.attendees.length} bookings</p>
      <h1>Attendees</h1>
      <div class="toolbar">
        <a data-testid="export-csv" href="/manage/${id}/attendees.csv" download>Export CSV</a>
        <button type="button" id="add">Add a booking</button>
      </div>
      <table class="attendees">
        <thead><tr><th>Order</th><th>Attendee</th><th>Ticket</th><th>Booked</th><th>Paid</th><th>Status</th><th>Answers</th><th></th></tr></thead>
        <tbody>${rows
          .map(
            (b) => `
          <tr class="attendee" data-attendee-id="${esc(b.attendeeId)}">
            <td class="order">#${esc(b.order)}</td>
            <td><b><span class="first">${esc(b.first)}</span> <span class="last">${esc(b.last)}</span></b>
              <div class="email">${esc(b.email)}</div><div class="phone">${esc(b.phone)}</div></td>
            <td class="ticket">${esc(b.ticket)}</td>
            <td class="date">${esc(shortDate(b.orderedAt))}</td>
            <td class="paid">${esc(money(b.paid))}</td>
            <td class="status">${esc(b.status)}</td>
            <td><dl>${b.company ? `<dt>Company</dt><dd data-q="company">${esc(b.company)}</dd>` : ""}<dt>Heard from</dt><dd data-q="heard">${esc(b.heard)}</dd></dl></td>
            <td>${b.status === "Attending" ? `<button type="button" data-act="cancel">Cancel</button> <button type="button" data-act="refund">Refund</button>` : ""}</td>
          </tr>`,
          )
          .join("")}</tbody>
      </table>
      <nav class="pager">
        <button type="button" id="prev" ${page === 0 ? "disabled" : ""}>Previous</button>
        <span>Page ${page + 1} of ${pages}</span>
        <button type="button" id="next" aria-label="Next page" ${page >= pages - 1 ? "disabled" : ""}>Next</button>
      </nav>`;
    document.getElementById("prev").addEventListener("click", () => attendees(id, page - 1));
    document.getElementById("next").addEventListener("click", () => attendees(id, page + 1));
    document.getElementById("add").addEventListener("click", async () => {
      await fetch(`/api/events/${id}/attendees`, { method: "POST" });
      attendees(id, page);
    });
    for (const btn of app.querySelectorAll("button[data-act]")) {
      btn.addEventListener("click", async () => {
        const row = btn.closest("tr");
        await fetch(`/api/events/${id}/attendees/${row.dataset.attendeeId}/${btn.dataset.act}`, { method: "POST" });
        attendees(id, page);
      });
    }
  }

  window.addEventListener("popstate", render);
  render();
})();
