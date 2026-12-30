// ===================================================================
// Shell: sidebar menu, routing, logout
// The server decides what a user may see; the menu only follows it
// ===================================================================
const App = {
  meta: null,
  current: "",

  icons: {
    "Time to Hire": "⏳",
    "Absenteeism": "📉",
    "Turnover": "🔁",
    "Grievance Handling": "🗣️",
    "Workplace Accident Leave": "⛑️",
    "Working Hours": "⏱️",
  },

  reportNames() {
    return Object.keys(this.icons).filter((name) => this.meta.sheets[name]);
  },

  // "Uploads" menu: one page for both Payroll figures, only for those who may add records
  // (a Department Head is read only)
  uploadPage: "Absenteeism & Turnover",
  uploadNames() {
    if (this.meta.user.role === "Department Head") return [];
    return this.meta.sheets.Absenteeism || this.meta.sheets.Turnover ? [this.uploadPage] : [];
  },

  // the upload page is not a sheet, so it is not in "icons" (those are the reports)
  iconOf(name) {
    return name === this.uploadPage ? "📤" : this.icons[name];
  },

  // What the page is drawn from before the server has answered: the last answer
  // of this log in, else a guess from the role. Only for drawing - the server
  // checks every request itself.
  quickMeta(user) {
    try {
      const saved = JSON.parse(sessionStorage.getItem("hr_meta"));
      if (saved && saved.user.username === user.username && saved.user.role === user.role) return saved;
    } catch (e) { /* nothing saved yet */ }
    const sheets = {};
    Object.keys(this.icons)
      .filter((name) => user.role !== "Department Head" || !["Grievance Handling", "Working Hours"].includes(name))
      .forEach((name) => { sheets[name] = {}; });
    if (user.role === "Admin") sheets.Users = {};
    return { user, departments: [], sheets };
  },

  markActive() {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === this.current));
  },

  // the server has said what this report contains
  described(view) {
    return Boolean(this.meta.sheets[view] && this.meta.sheets[view].fields);
  },

  // the name of an upload page ("upload:Absenteeism & Turnover" -> "Absenteeism & Turnover"), else ""
  uploadOf(view) {
    return view.startsWith("upload:") ? view.slice(7) : "";
  },

  // a report opened before the server has said what is in it
  waitingFor(view) {
    return view !== "Dashboard" && view !== "FormLinks" && !this.uploadOf(view) && !this.described(view);
  },

  buildMenu() {
    const item = (view, icon, label) =>
      `<button type="button" class="nav-item" data-view="${esc(view)}" title="${esc(label)}"><span class="ico">${icon}</span>${esc(label)}</button>`;
    const section = (title, names, prefix) => names.length
      ? `<div class="nav-section-label">${title}</div>` + names.map((name) => item(prefix + name, this.iconOf(name), name)).join("")
      : "";
    byId("nav").innerHTML = item("Dashboard", "📊", "KPI Analysis") +
      section("Reports", this.reportNames(), "") +
      section("Uploads", this.uploadNames(), "upload:");
    byId("settingsBtn").hidden = !this.meta.sheets.Users;
    const u = this.meta.user;
    byId("footUser").textContent = `${u.username} (${u.role})` + (u.role === "Department Head" ? ` · ${u.department}` : "");
    this.markActive();
  },

  open(view) {
    this.current = view;
    this.markActive();
    const upload = this.uploadOf(view);
    const title = view === "Users" || view === "FormLinks" ? "User Settings" : view === "Dashboard" ? "KPI Analysis"
      : upload ? `${upload} Upload` : view;
    byId("viewTitle").textContent = title;
    this.closeMenu();
    const content = byId("content");
    content.scrollTop = 0;
    if (view === "Dashboard") Dashboard.open(content);
    else if (view === "FormLinks") FormLinks.open(content);
    else if (upload) Uploads.open(content, `${this.iconOf(upload)} ${title}`);
    else if (this.described(view)) Records.open(content, view);
    // clicked before the server's first answer: opened again when it comes
    else content.innerHTML = `<div class="view-head"><h1>${esc(title)}</h1></div><div class="panel">${skeletonRows(6)}</div>`;
  },

  closeMenu() {
    byId("sidebar").classList.remove("open");
    document.body.classList.remove("menu-open");
  },

  async start() {
    if (!Session.get()) { location.replace("login.html"); return; }

    byId("logoutBtn").addEventListener("click", async () => {
      try { await Api.call("logout"); } catch (e) { /* log out on this device anyway */ }
      Session.clear();
      location.replace("login.html");
    });
    byId("settingsBtn").addEventListener("click", () => this.open("Users"));
    byId("nav").addEventListener("click", (e) => {
      const button = e.target.closest(".nav-item");
      if (button) this.open(button.dataset.view);
    });

    byId("hamburgerBtn").addEventListener("click", () => {
      byId("sidebar").classList.toggle("open");
      document.body.classList.toggle("menu-open");
    });
    document.addEventListener("click", (e) => {
      if (document.body.classList.contains("menu-open") && !e.target.closest("#sidebar, #hamburgerBtn")) this.closeMenu();
    });
    byId("sidebarToggle").addEventListener("click", () => {
      document.querySelector(".app-shell").classList.toggle("sidebar-collapsed");
      byId("sidebar").classList.toggle("collapsed");
    });

    // menu, tabs, titles and filters appear at once; "meta" and the dashboard
    // figures are then fetched side by side, not one after the other
    this.meta = this.quickMeta(Session.get());
    this.buildMenu();
    this.open("Dashboard");

    let meta;
    try {
      meta = await Api.call("meta");
    } catch (err) {
      byId("apiStatus").textContent = "offline";
      if (this.waitingFor(this.current)) {
        byId("content").innerHTML = `<div class="panel empty-state">${esc(err.message)}</div>`;
      } else toast(err.message, true);
      return;
    }
    const waiting = this.waitingFor(this.current);
    this.meta = meta;
    sessionStorage.setItem("hr_meta", JSON.stringify(meta));
    byId("apiStatus").textContent = "connected";
    this.buildMenu();
    const greet = document.querySelector(".dash-greet");   // the name may have changed since the log in
    if (greet) greet.textContent = Dashboard.greeting();
    if (waiting) this.open(this.described(this.current) ? this.current : "Dashboard");
    this.preload();
  },

  // fetch the reports in the background so the first visit to each tab is quick too
  async preload() {
    for (const sheet of this.reportNames()) {
      const key = "list:" + sheet;
      if (Store.peek(key)) continue;
      try { await Store.load(key, "list", { sheet }); } catch (e) { return; }
    }
  },
};

App.start();
