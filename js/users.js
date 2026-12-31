// ===================================================================
// Settings > User Access: one card per user, and a window with the
// user's details and the tabs they may use (as in the Transport System)
// The server checks every request against the same ticks.
// ===================================================================
const Users = {
  rows: [],
  search: "",
  loadId: 0,
  colours: ["#3B82F6", "#8B5CF6", "#F59E0B", "#EF4444", "#10B981", "#06B6D4"],
  labels: { "Uploads": "Uploads (Absenteeism & Turnover)" },

  get fields() { return App.meta.sheets.Users.fields; },
  // the server is older than this page: it does not send the tab list
  get tabs() { return App.meta.tabs || []; },

  list(text) { return String(text || "").split(",").map((s) => s.trim()).filter(Boolean); },

  // the ticks a user has now: their own, else what the role starts with
  ticksOf(user) {
    const start = (App.meta.roleTabs || {})[user.Role] || { allowed: [], noEdit: [], noDelete: [] };
    if (user.Role === "Admin" || !user["Allowed Tabs"]) return start;
    return { allowed: this.list(user["Allowed Tabs"]), noEdit: this.list(user["No Edit Tabs"]), noDelete: this.list(user["No Delete Tabs"]) };
  },

  // tabs a role can never have, ticked or not
  closed(role, key) { return role === "Department Head" && (App.meta.headClosed || []).includes(key); },

  async open(container) {
    container.innerHTML = `
      <div class="view-head"><h1>User Settings</h1><p class="sub">Who can log in, and which tabs each person may use.</p></div>
      ${FormLinks.tabs("Users")}
      <div class="toolbar">
        <div class="filters"><input type="search" id="userSearch" placeholder="Search users…" aria-label="Search users"></div>
        <div class="tool-actions"><button type="button" class="btn btn-primary" id="userAdd">+ Add</button></div>
      </div>
      <div id="userCards"><div class="panel">${skeletonRows(4)}</div></div>`;
    FormLinks.bindTabs(container);
    byId("userSearch").value = this.search;
    byId("userSearch").addEventListener("input", (e) => { this.search = e.target.value; this.draw(); });
    byId("userAdd").addEventListener("click", () => this.openForm(null));
    byId("userCards").addEventListener("click", (e) => {
      const card = e.target.closest(".user-tile");
      if (card) this.openForm(this.rows.find((u) => String(u.ID) === card.dataset.id));
    });
    await this.load();
  },

  async load() {
    const id = ++this.loadId;
    const stale = () => id !== this.loadId || App.current !== "Users";
    const held = Store.peek("list:Users");
    if (held) { this.rows = held.rows; this.draw(); }
    if (held && Store.isFresh("list:Users")) return;
    try {
      const result = await Store.load("list:Users", "list", { sheet: "Users" });
      if (stale()) return;
      this.rows = result.rows;
      this.draw();
    } catch (err) {
      if (stale()) return;
      if (held) toast(err.message, true);
      else byId("userCards").innerHTML = `<div class="panel empty-state">${esc(err.message)}</div>`;
    }
  },

  draw() {
    const box = byId("userCards");
    if (!box) return;
    const search = this.search.toLowerCase();
    const shown = this.rows.filter((u) => [u.Username, u.Name, u.Role, u.Department, u.Email, u.Status]
      .join(" ").toLowerCase().includes(search));
    if (!shown.length) { box.innerHTML = `<div class="panel empty-state">No users to show.</div>`; return; }

    const total = this.tabs.length;
    box.innerHTML = `<div class="user-tiles">${shown.map((u) => {
      const i = this.rows.indexOf(u);
      const ticks = this.ticksOf(u);
      const count = this.tabs.filter((t) => ticks.allowed.includes(t.key) && !this.closed(u.Role, t.key)).length;
      const inactive = u.Status !== "Active";
      const colour = inactive ? "#94A3B8" : u.Role === "Admin" ? "#2563EB" : this.colours[(i + 1) % this.colours.length];
      const where = u.Role === "Department Head" ? ` · ${u.Department || "no department"}` : "";
      return `<button type="button" class="user-tile${inactive ? " user-off" : ""}" data-id="${esc(u.ID)}" style="--cc:${colour}">
        <span class="user-tile-top"><span class="user-tile-no">${String(i + 1).padStart(2, "0")}</span><span class="user-tile-ic">${esc((u.Username || "?")[0].toUpperCase())}</span></span>
        <span class="user-tile-label">${esc(u.Username)}</span>
        <span class="user-tile-value">${total ? (count === total ? "All" : count) : "—"}<small>${count === total ? "tabs" : "tabs allowed"}</small></span>
        <span class="user-tile-meta">${esc(u.Name || "No name")}</span>
        <span class="user-tile-meta">${esc(u.Role)}${esc(where)}${inactive ? " · Inactive" : ""}</span>
        <span class="user-tile-meta">${esc(u.Email || "No email")}</span>
        <span class="user-tile-share"><span class="user-tile-bar"><span style="width:${total ? Math.round((count / total) * 100) : 0}%"></span></span><b>${count}/${total}</b></span>
      </button>`;
    }).join("")}</div>`;
  },

  // ---------- the window ----------
  input(field, value) {
    const attrs = `name="${esc(field.key)}" ${field.required ? "required" : ""}`;
    const options = (list, blank) => `<select ${attrs}>${blank ? `<option value=""></option>` : ""}${list.map((v) =>
      `<option ${v === value ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
    if (field.type === "select") return options(field.options, field.key === "Role");
    if (field.type === "dept") {
      const list = App.meta.departments.slice();
      if (value && !list.includes(value)) list.push(value);
      return options(list, true);
    }
    const locked = field.key === "Username" && this.editingId ? "readonly" : "";
    return `<input type="${field.type === "email" ? "email" : "text"}" ${attrs} ${locked} value="${esc(value)}" maxlength="${esc(field.max || 200)}" autocomplete="off">`;
  },

  openForm(user) {
    this.editingId = user ? user.ID : null;
    const form = byId("modalForm");
    const values = user || { Status: "Active" };
    byId("modalTitle").textContent = user ? `🔐 Access — ${user.Username}` : "Add — User";
    byId("modalBackdrop").querySelector(".modal").classList.add("user-modal");

    form.innerHTML = this.fields.filter((f) => f.type !== "tabs").map((f) =>
      `<label class="field"><span>${esc(f.key)}${f.required ? " *" : ""}</span>${this.input(f, values[f.key] || "")}</label>`).join("") +
      `<label class="field"><span>${user ? "New password (blank = keep)" : "Temporary password *"}</span>
        <input type="password" name="Password" autocomplete="new-password" minlength="6" maxlength="100" ${user ? "" : "required"}></label>
      <div class="wide" id="permBox"></div>
      <p class="form-error wide" role="alert"></p>
      <div class="form-actions wide"><button type="submit" class="btn btn-primary">💾 Save</button></div>`;

    this.drawTicks(this.ticksOf(values), values.Role || "");
    form.elements.Role.addEventListener("change", (e) => {
      const role = e.target.value;
      // back to the saved ticks for the saved role, else what the new role starts with
      this.drawTicks(this.ticksOf(user && role === user.Role ? user : { Role: role }), role);
    });
    form.onchange = (e) => this.ticked(e.target);
    form.onsubmit = (e) => { e.preventDefault(); this.save(form); };
    byId("modalBackdrop").classList.add("open");
    const first = form.querySelector("input:not([readonly]), select");
    if (first) first.focus();
  },

  drawTicks(ticks, role) {
    const box = byId("permBox");
    if (!this.tabs.length) {
      box.innerHTML = `<p class="hint">⚠️ The server is an older version: tab access cannot be set. Paste the new Code.gs, run Setup tabs and deploy a New version (see SETUP.md).</p>`;
      return;
    }
    if (!role) { box.innerHTML = `<p class="hint">Choose the Role to see the tab access.</p>`; return; }

    const admin = role === "Admin";
    const head = role === "Department Head";
    const cell = (group, tab, on, off) => `<td class="perm-cb"><input type="checkbox" data-group="${group}" data-tab="${esc(tab)}"
      aria-label="${esc(tab)}: ${group}" ${on ? "checked" : ""} ${off ? "disabled" : ""}></td>`;
    const none = `<td class="perm-cb perm-none">—</td>`;
    const rows = this.tabs.map((t, i) => {
      const shut = this.closed(role, t.key);
      const allowed = !shut && ticks.allowed.includes(t.key);
      const noEdit = head || ticks.noEdit.includes(t.key);
      const noDelete = head || ticks.noDelete.includes(t.key);
      const full = allowed && (!t.writes || (!noEdit && !noDelete));
      return `<tr data-row="${esc(t.key)}"><td class="perm-no">${i + 1}</td>
        <td class="perm-sub">${esc(this.labels[t.key] || t.key)}</td>
        ${cell("allowed", t.key, allowed, admin || shut)}
        ${t.writes ? cell("noedit", t.key, noEdit, admin || head || shut) + cell("nodelete", t.key, noDelete, admin || head || shut) : none + none}
        ${cell("full", t.key, full, admin || head || shut)}</tr>`;
    }).join("");

    box.innerHTML = `<div class="perm-scroll"><table class="perm-table">
        <thead><tr><th>No</th><th>Tab</th><th>Allowed</th><th>No Edit</th><th>No Delete</th><th>Full Access</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <p class="hint">${admin ? "An Admin always has every tab."
        : head ? "A Department Head sees their own department only, read only."
        : "Allowed = can open the tab · No Edit = cannot add or change · No Delete = cannot delete."}</p>`;
  },

  ticked(box) {
    if (!box.dataset.group) return;
    const row = box.closest("tr");
    const get = (group) => row.querySelector(`input[data-group="${group}"]`);
    const noEdit = get("noedit"), noDelete = get("nodelete");
    if (box.dataset.group === "full") {   // allowed, with no restriction
      get("allowed").checked = box.checked;
      if (box.checked && noEdit) { noEdit.checked = false; noDelete.checked = false; }
    }
    get("full").checked = get("allowed").checked && (!noEdit || (!noEdit.checked && !noDelete.checked));
  },

  async save(form) {
    const error = form.querySelector(".form-error");
    error.textContent = "";
    const bad = [...form.elements].find((el) => el.willValidate && !el.checkValidity());
    if (bad) { error.textContent = `${bad.name}: ${bad.validationMessage}`; bad.focus(); return; }

    const data = {};
    this.fields.filter((f) => f.type !== "tabs").forEach((f) => { data[f.key] = form.elements[f.key].value; });
    data.Password = form.elements.Password.value;
    if (this.tabs.length && data.Role !== "Admin") {
      const picked = (group) => [...form.querySelectorAll(`input[data-group="${group}"]:checked`)].map((b) => b.dataset.tab).join(", ");
      data["Allowed Tabs"] = picked("allowed") || "None";
      data["No Edit Tabs"] = picked("noedit");
      data["No Delete Tabs"] = picked("nodelete");
    }

    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      if (this.editingId) await Api.call("update", { sheet: "Users", id: this.editingId, data });
      else await Api.call("add", { sheet: "Users", data });
      Store.invalidate("list:Users");
      Records.closeForm();
      toast("Saved");
      if (App.current === "Users") await this.load();
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
    }
  },
};
