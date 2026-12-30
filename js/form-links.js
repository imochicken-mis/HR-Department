// ===================================================================
// Settings > P/Form Links: the public forms (no login) and their PIN
// The forms themselves are served by Apps Script (apps-script/Code.gs)
// ===================================================================
const FormLinks = {
  links: [
    ["All Forms (one link)", "forms", "One link with a button for each form below."],
    ["Grievance form", "grievance", "For any employee. No PIN. It goes into Grievance Handling."],
    ["Workplace Accident report", "accident", "For supervisors. PIN needed. It goes into Workplace Accident Leave."],
    ["Vacancy Request", "vacancy", "For department heads. PIN needed. It goes into Time to Hire."],
  ],

  // the two tabs of User Settings
  tabs(active) {
    return `<div class="subtabs settings-tabs">${[["Users", "User Access"], ["FormLinks", "P/Form Links"]]
      .map(([view, label]) => `<button type="button" class="subtab-btn${view === active ? " active" : ""}" data-settings="${view}">${label}</button>`)
      .join("")}</div>`;
  },

  bindTabs(container) {
    container.querySelectorAll("[data-settings]").forEach((button) =>
      button.addEventListener("click", () => App.open(button.dataset.settings)));
  },

  open(container) {
    const rows = this.links.map(([label, page, hint]) => {
      const url = esc(`${API_URL}?page=${page}`);
      return `<div class="form-link-row">
        <div class="form-link-info"><b>${label}</b><span class="hint">${hint}</span></div>
        <input type="text" readonly value="${url}" class="form-link-input" aria-label="${label} link">
        <button type="button" class="btn btn-primary" data-copy="${url}">📋 Copy</button>
        <a class="btn btn-amber form-link-open" href="${url}" target="_blank" rel="noopener">↗ Open</a>
      </div>`;
    }).join("");

    container.innerHTML = `
      <div class="view-head"><h1>User Settings</h1><p class="sub">Forms anyone with the link can fill, without a log in.</p></div>
      ${this.tabs("FormLinks")}
      <div class="panel form-link-panel"><div class="panel-head"><h2>🔗 Public Forms (no login)</h2></div>
        <div class="panel-body">${rows}</div></div>
      <div class="panel form-link-panel"><div class="panel-head"><h2>🔒 Form PIN</h2></div>
        <div class="panel-body">
          <p class="hint">Asked by the Accident and Vacancy forms. Give it only to supervisors and department heads.</p>
          <form class="form-pin" id="pinForm" novalidate>
            <input type="text" id="pinInput" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="New PIN (4–8 digits)" aria-label="New PIN">
            <button type="submit" class="btn btn-primary" id="pinSave">Save PIN</button>
          </form>
          <p class="hint" id="pinStatus">Checking…</p>
        </div></div>`;

    this.bindTabs(container);
    container.querySelectorAll(".form-link-input").forEach((input) => input.addEventListener("click", () => input.select()));
    container.querySelectorAll("[data-copy]").forEach((button) => button.addEventListener("click", () => this.copy(button)));
    byId("pinForm").addEventListener("submit", (e) => { e.preventDefault(); this.savePin(); });
    this.loadStatus();
  },

  async copy(button) {
    const input = button.parentElement.querySelector(".form-link-input");
    try { await navigator.clipboard.writeText(button.dataset.copy); }
    catch (e) { input.select(); document.execCommand("copy"); }   // no clipboard on a plain http address
    button.textContent = "✅ Copied";
    setTimeout(() => { button.textContent = "📋 Copy"; }, 1600);
  },

  showStatus(pinSet) {
    const status = byId("pinStatus");
    if (!status) return;   // the user already moved to another page
    status.textContent = pinSet ? "✅ A PIN is set. It is not shown again: type a new one to change it."
      : "⚠️ No PIN yet: the Accident and Vacancy forms stay closed until you save one.";
  },

  failed(err) {
    const status = byId("pinStatus");
    if (status) status.textContent = err.message === "Unknown action"
      ? "⚠️ The server is an older version. Paste the new Code.gs and deploy a New version (see SETUP.md)."
      : err.message;
  },

  async loadStatus() {
    try { this.showStatus((await Api.call("formPin", { data: {} })).pinSet); }
    catch (err) { this.failed(err); }
  },

  async savePin() {
    const input = byId("pinInput"), button = byId("pinSave");
    const pin = input.value.trim();
    if (!/^\d{4,8}$/.test(pin)) { toast("The PIN must be 4 to 8 digits.", true); return; }
    button.disabled = true;
    try {
      const result = await Api.call("formPin", { data: { pin } });
      input.value = "";
      this.showStatus(result.pinSet);
      toast("PIN saved");
    } catch (err) {
      this.failed(err);
      toast(err.message, true);
    }
    button.disabled = false;
  },
};
