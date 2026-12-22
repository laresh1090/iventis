// The practice platform's page script. Plain JavaScript on purpose: it is a
// stand-in for a real platform, not part of Iventis. See ../practice-site.mjs.
(() => {
  const app = document.getElementById("app");
  // The form's own state. Like a React app, only input/change events update it,
  // and every step is drawn again from it.
  const state = {
    title: "", summary: "", category: "", tags: "", format: "",
    startDate: "", startTime: "", endDate: "", endTime: "", venue: "", address: "", city: "",
    description: [], website: "",
    ticketName: "", price: "", quantity: "", free: false,
  };
  const STEPS = [
    { path: "/create/basics", heading: "Basic info" },
    { path: "/create/when", heading: "Date and location" },
    { path: "/create/details", heading: "Details" },
    { path: "/create/tickets", heading: "Tickets" },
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
        ${textField("website", "Website or registration link")}`;
    }
    const price = uid();
    const qty = uid();
    const free = uid();
    return `
      ${textField("ticketName", "Ticket name")}
      <div class="row"><div class="field"><label for="${price}">Price (₦)</label><input type="number" id="${price}" data-key="price" value="${esc(state.price)}"></div>
      <div class="field"><label for="${qty}">Quantity</label><input type="number" id="${qty}" data-key="quantity" value="${esc(state.quantity)}"></div></div>
      <div class="field"><label><input type="checkbox" id="${free}" data-key="free" ${state.free ? "checked" : ""}> Free ticket</label></div>`;
  }

  function render() {
    const path = location.pathname;
    const done = /^\/events\/(\d+)$/.exec(path);
    if (done) {
      app.innerHTML = `<h1>Your event is live!</h1><p>People can now find and book it.</p><p><a id="view" href="/e/${done[1]}">View your event</a></p>`;
      return;
    }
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
      const res = await fetch("/api/publish", { method: "POST", body: JSON.stringify({ ...state, description: state.description.join("\n\n") }) });
      const { id } = await res.json();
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
    const key = el.dataset?.key;
    if (!key) return;
    state[key] = el.type === "checkbox" ? el.checked : el.value;
  }

  window.addEventListener("popstate", render);
  render();
})();
