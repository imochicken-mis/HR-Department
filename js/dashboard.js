// ===================================================================
// KPI Analysis: Overall dashboard + one dashboard per KPI
// ===================================================================
const Dashboard = {
  data: null,
  tab: "overall",
  period: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, department: "" },   // starts on the current month
  // unticked boxes of the Overall filters (empty = show everything)
  hiddenKpis: new Set(),
  hiddenStatuses: new Set(),
  statuses: [
    { value: "achieved", text: "✅ Achieved" },
    { value: "not-achieved", text: "❌ Not Achieved" },
    { value: "no-data", text: "⚪ No Data" },
  ],
  loadId: 0,
  loading: false,
  error: "",

  // comes back to the same KPI tab; held data is shown at once
  async open(container) {
    const id = ++this.loadId;
    const held = Store.peek("dashboard");
    const show = (data) => {
      const first = this.loading;
      this.data = data;
      this.loading = false;
      this.render();
      if (first) this.uncover();
    };
    this.error = "";
    if (App.meta.user.role === "Department Head") this.period.department = App.meta.user.department;
    if (held) show(held);
    else {
      this.loading = true;
      this.data = this.emptyData();
      this.render();
    }
    if (held && Store.isFresh("dashboard")) { this.syncStatus(); return; }
    try {
      const data = await Store.load("dashboard", "dashboard");
      if (id !== this.loadId || App.current !== "Dashboard") return;
      if (data !== held) show(data);
      this.syncStatus();
    } catch (err) {
      if (id !== this.loadId || App.current !== "Dashboard") return;
      if (held) toast(err.message, true);
      else { this.error = err.message; this.renderBody(); }
    }
  },

  // ---------- the "KPI Status" tab of the Google Sheet ----------
  // Kept up to date from here, as in the Transport System: the web works the values out, the server
  // writes them. Rows: every month of this year that has data, up to now, and always the last two months.
  statusSent: "",

  statusRows() {
    const data = this.data;
    const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
    const key = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
    const dates = [].concat(
      ...[data.absenteeism, data.turnover, data.workingHours].map((rows) => (rows || []).map((r) => key(r.Year, r.Month))),
      data.hires.map((r) => String(r["Filled Date"] || "").slice(0, 7)),
      data.grievances.map((r) => String(r["Resolving Date"] || "").slice(0, 7)),
      data.accidents.map((r) => String(r["Date Of Accident"] || "").slice(0, 7)),
    ).filter((d) => d.startsWith(`${year}-`) && d <= key(year, month)).sort();
    const first = dates.length ? Number(dates[0].slice(5, 7)) : month;

    const months = Array.from({ length: month - first + 1 }, (_, i) => [year, first + i]);
    const before = month === 1 ? [year - 1, 12] : [year, month - 1];
    if (!months.some(([y, m]) => y === before[0] && m === before[1])) months.unshift(before);

    const defs = KPI.list(data);
    return [].concat(...months.map(([y, m]) => defs.map((def) => {
      const r = def.compute(data, { year: y, month: m, department: "" });
      return { year: y, month: m, no: def.no, value: r.value === null ? "" : Number(r.value.toFixed(def.decimals)),
        standard: def.standard === null ? "" : def.standard, days: this.daysWithData(def.no, key(y, m), r) };
    })));
  },

  // days of the month that have records; KPI 01 and 02 come from one monthly upload, so 1 or 0
  daysWithData(no, month, result) {
    const field = { "KPI 03": ["accidents", "Date Of Accident"], "KPI 04": ["grievances", "Resolving Date"], "KPI 05": ["hires", "Filled Date"] }[no];
    if (!field) return result.b > 0 ? 1 : 0;
    return new Set(this.data[field[0]].map((r) => String(r[field[1]] || "")).filter((d) => d.startsWith(month))).size;
  },

  // sent only when something changed
  syncStatus() {
    // a Department Head sees one department only, so their numbers are not the company's
    if (App.meta.user.role === "Department Head" || !(this.data.kpiSettings || []).length) return;
    const rows = this.statusRows();
    const json = JSON.stringify(rows);
    if (json === this.statusSent) return;
    this.statusSent = json;
    Api.call("kpiMonths", { data: { rows } }).catch((err) => {
      this.statusSent = "";
      console.warn("KPI Status not saved:", err.message);
    });
  },

  // ---------- loading ----------
  // Until the data arrives the real screen is drawn from this, with the values
  // covered (see "is-loading" in hr.css), so everything already has its size.
  emptyData() {
    return { kpiSettings: [], hires: [], absenteeism: [], turnover: [], grievances: [], accidents: [], workingHours: [] };
  },

  // the data has arrived: uncover the cards and charts one after another
  uncover() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    byId("kpiBody").querySelectorAll(".kpi-card-pro, .panel").forEach((card, i) => {
      card.classList.add("is-loading");
      setTimeout(() => card.classList.remove("is-loading"), 180 * (i + 1));
    });
  },

  // ---------- helpers ----------
  format(def, value) {
    return value === null ? "—" : value.toFixed(def.decimals);
  },
  unit(def) { return def.unit === "%" ? "%" : def.unit ? " " + def.unit : ""; },
  number(n) { return Number(n.toFixed(1)).toLocaleString("en-US"); },
  periodLabel() { return MONTHS[this.period.month - 1] + " " + this.period.year; },

  // ---------- Overall filters: tick the KPIs and statuses to show ----------
  // a KPI without a standard value cannot be judged, so it counts as "No Data"
  shownKpis(defs) {
    return defs.filter((def) => {
      const key = KPI.status(def, def.compute(this.data, this.period).value).key;
      // no status is known while loading, so only the KPI ticks apply then
      return !this.hiddenKpis.has(def.no) && (this.loading || !this.hiddenStatuses.has(key === "not-set" ? "no-data" : key));
    });
  },

  pickText(allText, items, hidden) {
    const count = items.filter((i) => !hidden.has(i.value)).length;
    return count === items.length ? allText : count ? count + " Selected" : "None Selected";
  },

  multiSelect(id, allText, items, hidden) {
    return `<div class="kpi-multi-select" id="${id}">
      <button type="button" class="kpi-ms-display"><span class="kpi-ms-text">${esc(this.pickText(allText, items, hidden))}</span><span>▾</span></button>
      <div class="kpi-ms-dropdown">${items.map((i) => `<label class="kpi-ms-item">
        <input type="checkbox" value="${esc(i.value)}" ${hidden.has(i.value) ? "" : "checked"}> ${esc(i.text)}</label>`).join("")}</div>
    </div>`;
  },

  // only the body is redrawn on a tick, so the list stays open
  bindMultiSelect(id, allText, items, hidden) {
    const wrap = byId(id);
    wrap.querySelector("button").addEventListener("click", () => wrap.classList.toggle("open"));
    wrap.addEventListener("change", (e) => {
      if (e.target.checked) hidden.delete(e.target.value);
      else hidden.add(e.target.value);
      wrap.querySelector(".kpi-ms-text").textContent = this.pickText(allText, items, hidden);
      this.renderBody();
    });
  },

  years() {
    const set = new Set([new Date().getFullYear(), this.period.year]);
    (this.data.absenteeism || []).concat(this.data.turnover || [], this.data.workingHours || []).forEach((r) => set.add(Number(r.Year)));
    this.data.hires.forEach((r) => set.add(Number(String(r["Filled Date"]).slice(0, 4))));
    this.data.grievances.forEach((r) => set.add(Number(String(r["Resolving Date"]).slice(0, 4))));
    this.data.accidents.forEach((r) => set.add(Number(String(r["Date Of Accident"]).slice(0, 4))));
    return [...set].filter((y) => y > 1999).sort((a, b) => b - a);
  },

  // value of one KPI for each month of the chosen year (future months stay empty)
  monthlySeries(def) {
    const now = new Date();
    return MONTHS.map((name, i) => {
      const future = this.period.year > now.getFullYear() || (this.period.year === now.getFullYear() && i > now.getMonth());
      const r = def.compute(this.data, { year: this.period.year, month: i + 1, department: this.period.department });
      return { label: name.slice(0, 3), full: name, value: future && !r.a ? null : r.value, a: r.a, b: r.b };
    });
  },

  // "Good Morning, <full name>" above today's date on the Overall Dashboard.
  // The name is the "Name" column of the Users tab; without one, the user name.
  greeting() {
    const hour = new Date().getHours();
    const part = hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";
    return `Good ${part}, ${App.meta.user.name || App.meta.user.username}`;
  },

  // ---------- screen ----------
  render() {
    const container = byId("content");
    const defs = KPI.list(this.data);
    if (this.tab !== "overall" && !defs.some((d) => d.no === this.tab)) this.tab = "overall";
    const def = defs.find((d) => d.no === this.tab);
    const option = (value, label, selected) => `<option value="${esc(value)}" ${selected ? "selected" : ""}>${esc(label)}</option>`;
    const periodSelects = `
      <select id="kpiYear" class="kpi-filter-select" aria-label="Year">${this.years().map((y) => option(y, y, y === this.period.year)).join("")}</select>
      <select id="kpiMonth" class="kpi-filter-select" aria-label="Month">
        ${MONTHS.map((m, i) => option(i + 1, m, this.period.month === i + 1)).join("")}
      </select>`;
    const kpiItems = defs.map((d) => ({ value: d.no, text: d.no + " — " + d.name }));

    // Overall: heading and filters here. A KPI tab draws its own header card (see detailHtml).
    const head = def ? "" : `<div class="view-head"><div class="dash-head"><h1>KPI Analysis Overview Dashboard</h1>
           <button type="button" class="btn kpi-request-btn" id="kpiRequest">✨ Request a New KPI</button></div>
         <p class="sub">Key Performance Indicators for the HR Department.</p>
         <div class="kpi-filters-wrap">${periodSelects}
           ${this.multiSelect("kpiPick", "All KPIs", kpiItems, this.hiddenKpis)}
           ${this.multiSelect("statusPick", "All Statuses", this.statuses, this.hiddenStatuses)}
         </div></div>`;

    container.innerHTML = `
      <div class="dash-tabs">
        <div class="dash-tab-list">
          <button type="button" class="dash-tab-btn ${def ? "" : "active"}" data-tab="overall">Overall Dashboard</button>
          ${defs.map((d) => `<button type="button" class="dash-tab-btn ${def && d.no === def.no ? "active" : ""}" data-tab="${esc(d.no)}" title="${esc(d.name)}">${esc(d.no)}</button>`).join("")}
        </div>
        <div class="dash-date">${def ? "" : `<div class="dash-greet">${esc(this.greeting())}</div>`}
          <div>📅 ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div></div>
      </div>
      ${head}
      <div id="kpiBody"></div>`;
    container.style.setProperty("--kpi-tabs-h", container.querySelector(".dash-tabs").offsetHeight + "px");

    container.querySelector(".dash-tabs").addEventListener("click", (e) => {
      const button = e.target.closest("[data-tab]");
      if (button) this.show(button.dataset.tab);
    });
    if (!def) {
      this.bindPeriod();
      byId("kpiRequest").addEventListener("click", () => KpiRequest.open());
      this.bindMultiSelect("kpiPick", "All KPIs", kpiItems, this.hiddenKpis);
      this.bindMultiSelect("statusPick", "All Statuses", this.statuses, this.hiddenStatuses);
    }
    this.renderBody();
  },

  renderBody() {
    const defs = KPI.list(this.data);
    const def = defs.find((d) => d.no === this.tab);
    const shown = def ? [def] : this.shownKpis(defs);
    const body = byId("kpiBody");
    this.closeFormula();
    body.classList.toggle("is-loading", this.loading);
    body.setAttribute("aria-busy", this.loading);
    if (this.error && this.loading) {
      body.classList.remove("is-loading");
      body.innerHTML = `<div class="panel empty-state">${esc(this.error)}</div>`;
      return;
    }
    body.innerHTML = def ? this.detailHtml(def) : this.overallHtml(shown);
    if (def) this.bindPeriod();   // the Year and Month of a KPI tab are inside its header card
    body.querySelectorAll("[data-open]").forEach((card) => {
      // ƒx and the switch sit on the card but must not open the KPI tab
      card.addEventListener("click", (e) => { if (!e.target.closest(".kpi-card-actions")) this.show(card.dataset.open); });
      card.addEventListener("keydown", (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); this.show(card.dataset.open); } });
    });
    body.querySelectorAll("[data-fx]").forEach((b) => b.addEventListener("click", () => this.showFormula(b)));
    body.querySelectorAll("[data-switch]").forEach((b) => b.addEventListener("click", () => this.switchKpi(b.dataset.switch)));
    this.drawCharts(shown);
  },

  // ---------- on/off switch: saved in the "KPI Settings" tab, the same for everyone ----------
  async switchKpi(no) {
    const row = (this.data.kpiSettings || []).find((x) => String(x.no).trim().toUpperCase() === no);
    if (!row) { toast('Add this KPI to the "KPI Settings" tab first.', true); return; }
    const redraw = () => {
      if (App.current !== "Dashboard") return;
      this.renderBody();
      const button = document.querySelector(`[data-switch="${no}"]`);
      if (button) button.focus({ preventScroll: true });
    };
    const before = row.status;
    const status = before === "Inactive" ? "Active" : "Inactive";
    row.status = status;   // shown at once, put back if the server refuses
    redraw();
    try {
      await Api.call("kpiStatus", { data: { no, status } });
      Store.invalidate("dashboard");
      Store.item("dashboard").json = "";   // our copy was edited here, so take the server's next answer as new
    } catch (err) {
      row.status = before;
      redraw();
      toast(err.message, true);
    }
  },

  // a formula, with the division drawn as a fraction: top part, line, bottom part
  formulaHtml(f) {
    const read = `${f.top} ÷ ${f.bottom}${f.times ? ` × ${f.times}` : ""}`;
    return `<span class="formula" role="math" aria-label="${esc(read)}">
        <span class="fraction"><span>${esc(f.top)}</span><span>${esc(f.bottom)}</span></span>
        ${f.times ? `<span class="formula-times">× ${esc(f.times)}</span>` : ""}
      </span>${f.note ? `<span class="formula-note">(${esc(f.note)})</span>` : ""}`;
  },

  // ---------- formula pop-up: opens at the side of the card ----------
  showFormula(button) {
    const no = button.dataset.fx;
    const open = byId("kpiFx");
    this.closeFormula();
    if (open && open.dataset.kpi === no) return;   // a second click closes it

    const def = KPI.list(this.data).find((d) => d.no === no);
    const r = def.compute(this.data, this.period);
    const status = KPI.status(def, r.value);
    const box = document.createElement("div");
    box.id = "kpiFx";
    box.dataset.kpi = no;
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", def.name + " formula");
    box.innerHTML = `
      <div class="kpi-fx-head"><div><small>${esc(no)} · ${esc(this.periodLabel())}</small><h3>${esc(def.name)}</h3></div>
        <button type="button" class="kpi-fx-close" aria-label="Close">✕</button></div>
      <div class="kpi-fx-formula"><small>Formula</small>${this.formulaHtml(def.formula)}</div>
      <div class="kpi-fx-part"><span>${esc(def.aName)}</span><b>${this.number(r.a)}</b></div>
      <div class="kpi-fx-part"><span>${esc(def.bName)}</span><b>${this.number(r.b)}</b></div>
      <div class="kpi-fx-part"><span>Actual</span><b>${this.format(def, r.value)}${r.value === null ? "" : esc(this.unit(def))}</b></div>
      <div class="kpi-fx-part"><span>Standard</span><b>${esc(this.standardText(def))}</b></div>
      <div class="kpi-pill ${status.key}">${status.text}</div>`;
    document.body.appendChild(box);
    box.querySelector(".kpi-fx-close").addEventListener("click", () => this.closeFormula());

    // right of the card, else left of it, else (phone) under the button
    const card = button.closest(".kpi-card-pro").getBoundingClientRect();
    const width = box.offsetWidth, height = box.offsetHeight, gap = 10;
    let left = card.right + gap, top = card.top, from = "from-left";
    if (left + width > window.innerWidth - 8) { left = card.left - gap - width; from = "from-right"; }
    if (left < 8) {
      left = Math.max(8, (window.innerWidth - width) / 2);
      top = button.getBoundingClientRect().bottom + gap;
      from = "from-top";
    }
    box.style.left = left + "px";
    box.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + "px";
    box.classList.add(from);
    box.querySelector(".kpi-fx-close").focus({ preventScroll: true });
  },

  closeFormula() {
    const box = byId("kpiFx");
    if (box) box.remove();
  },

  show(tab) {
    this.tab = tab;
    byId("content").scrollTop = 0;
    this.render();
  },

  donut(def, r) {
    const circle = 2 * Math.PI * 50;
    const share = def.partOfWhole && r.b > 0 ? Math.min(r.a / r.b, 1) : 0;
    const colour = { achieved: "#16a34a", "not-achieved": "#dc2626" }[KPI.status(def, r.value).key] || "#2563eb";
    return `<div class="kpi-donut-wrap"><div class="kpi-donut">
      <svg viewBox="0 0 120 120">
        <circle class="bg-circle" cx="60" cy="60" r="50"></circle>
        ${share > 0 ? `<circle class="kpi-seg" cx="60" cy="60" r="50" stroke="${colour}" stroke-dasharray="${(share * circle).toFixed(1)} ${circle.toFixed(1)}"></circle>` : ""}
      </svg>
      <div class="kpi-donut-text"><div class="kpi-donut-value">${esc(this.number(r.a))}</div><div class="kpi-donut-label">${esc(def.aName)}</div></div>
    </div></div>`;
  },

  standardText(def) {
    if (def.standard === null) return "Not set";
    const sign = { "<=": "≤", ">=": "≥" }[def.op] || def.op;
    return `${sign} ${def.standard}${this.unit(def)}`;
  },

  overallHtml(defs) {
    if (!defs.length) return `<div class="panel empty-state">No KPIs match the selected filters.</div>`;
    const cards = defs.map((def) => {
      const r = def.compute(this.data, this.period);
      const status = KPI.status(def, r.value);
      const canSwitch = ["Admin", "HR Manager"].includes(App.meta.user.role);   // the server checks this too
      return `<div class="kpi-card-pro ${status.key === "achieved" || status.key === "not-achieved" ? "kpi-" + status.key : "kpi-neutral"}${def.active ? "" : " kpi-inactive"}"
          role="button" tabindex="0" data-open="${esc(def.no)}">
        <div class="kpi-top-row">
          <div>
            <div class="kpi-id-line"><span class="kpi-icon">${def.icon}</span><div class="kpi-label-number">${esc(def.no)}</div></div>
            <div class="kpi-frequency">Monthly</div>
          </div>
          <div class="kpi-card-actions">
            <button type="button" class="kpi-fx-btn" data-fx="${esc(def.no)}" title="Formula" aria-label="${esc(def.no)} formula" ${this.loading ? "disabled" : ""}>ƒx</button>
            <button type="button" class="kpi-toggle ${def.active ? "" : "off"}" role="switch" aria-checked="${def.active}" aria-label="${esc(def.no)} active"
              data-switch="${esc(def.no)}" title="${(def.active ? "Active" : "Inactive") + (canSwitch ? " — click to change" : "")}" ${this.loading || !canSwitch ? "disabled" : ""}></button>
          </div>
        </div>
        <div class="kpi-title-pro">${esc(def.name)}</div>
        <div class="kpi-value-row"><span class="kpi-value-pro">${this.format(def, r.value)}</span><span class="kpi-unit">${esc(def.unit)}</span></div>
        <div class="kpi-badge-row">
          <div class="kpi-badge-standard">STANDARD: <span>${esc(this.standardText(def))}</span></div>
          <div class="kpi-status-badge ${status.key}">${status.text}</div>
        </div>
        <div class="kpi-progress-line"></div>
        ${this.donut(def, r)}
      </div>`;
    }).join("");

    return `<div class="kpi-grid" id="kpiCardsContainer">${cards}</div>
      <div class="kpi-charts-head"><div class="kpi-charts-head-text">
        <h2>Monthly Comparison — ${esc(this.period.year)}</h2><p>Actual performance against the standard for each KPI</p>
      </div></div>
      <div class="hr-chart-grid">${defs.map((def) => `
        <div class="panel chart-card"><h3>${esc(def.no + " — " + def.name)}${def.unit ? " (" + esc(def.unit) + ")" : ""}</h3>
          <div class="hr-chart" data-kpi="${esc(def.no)}"></div></div>`).join("")}
      </div>`;
  },

  periodSelects() {
    const option = (value, label, selected) => `<option value="${esc(value)}" ${selected ? "selected" : ""}>${esc(label)}</option>`;
    return `
      <select id="kpiYear" class="kpi-filter-select" aria-label="Year">${this.years().map((y) => option(y, y, y === this.period.year)).join("")}</select>
      <select id="kpiMonth" class="kpi-filter-select" aria-label="Month">
        ${MONTHS.map((m, i) => option(i + 1, m, this.period.month === i + 1)).join("")}
      </select>`;
  },

  bindPeriod() {
    byId("kpiYear").addEventListener("change", (e) => { this.period.year = Number(e.target.value); this.render(); });
    byId("kpiMonth").addEventListener("change", (e) => { this.period.month = Number(e.target.value); this.render(); });
  },

  // The header card of one KPI, laid out as in the Transport System:
  // title and filters | status, month value and standard | bar against the standard and the formula
  headerHtml(def, r) {
    const status = KPI.status(def, r.value);
    const value = r.value === null ? null : Number(r.value.toFixed(def.decimals));
    const unit = this.unit(def);
    // bar: ends a quarter past the larger of the value and the standard, so small percentages can be seen
    const full = Math.max(value || 0, def.standard || 0) * 1.25 || 1;
    const share = (n) => Math.max(0, Math.min((n / full) * 100, 100));
    const sum = value === null ? "No data for this month"
      : `= ${this.number(r.a)} ÷ ${this.number(r.b)}${def.formula.times ? ` × ${def.formula.times}` : ""} = ${this.format(def, r.value)}${unit}`;
    return `
      <div class="kpi-new-header">
        <div class="kpi-new-left">
          <div>
            <h2 class="kpi-new-title">${esc(def.no + " — " + def.name)}</h2>
            <p class="kpi-new-subtitle">Data source: ${esc(def.source)} — filter by year and month.</p>
          </div>
          <div class="kpi-new-filters">${this.periodSelects()}</div>
        </div>
        <div class="kpi-new-middle">
          <div class="kpi-new-status ${status.key}">${status.text}</div>
          <div class="kpi-new-stats-row">
            <div class="kpi-new-stat-box"><div class="label">Month Overall</div><div class="value ${status.key}"><strong>${this.format(def, r.value)}${value === null ? "" : esc(unit)}</strong></div></div>
            <div class="kpi-new-stat-box"><div class="label">Standard</div><div class="value"><strong>${esc(this.standardText(def))}</strong></div></div>
          </div>
        </div>
        <div class="kpi-new-right">
          <div class="kpi-new-progress-wrap" role="img" aria-label="${esc(`Actual ${value === null ? "no data" : value + unit}, standard ${this.standardText(def)}`)}">
            <div class="kpi-new-progress-fill ${status.key}" style="width:${value === null ? 0 : share(value)}%">${status.key === "achieved" && share(value) >= 35 ? status.text : ""}</div>
            ${def.standard === null ? "" : `<div class="kpi-new-progress-target" style="left:${share(def.standard)}%" title="Standard ${esc(this.standardText(def))}"></div>`}
          </div>
          <div class="kpi-new-formula-box">
            <div>= ${this.formulaHtml(def.formula)}</div>
            <div class="f-calc kpi-numbers">${esc(sum)}</div>
          </div>
        </div>
      </div>`;
  },

  // Beside the chart, as the Transport System's day cards. HR figures are monthly, so months are counted:
  // of the months of the chosen year that have data, how many met the standard and how many did not.
  monthCards(def, series) {
    const keys = series.map((m) => KPI.status(def, m.value).key);
    const hit = keys.filter((k) => k === "achieved").length;
    const miss = keys.filter((k) => k === "not-achieved").length;
    const total = hit + miss;
    const hitShare = total ? Math.round((hit / total) * 100) : 0;
    const card = (cls, icon, label, n, share) => `
      <div class="kpi-month-card ${cls}">
        <div class="kpi-month-top"><span class="kpi-month-icon" aria-hidden="true">${icon}</span><span class="kpi-month-label">${label}</span></div>
        <div class="kpi-month-num"><strong>${n}</strong><small>${n === 1 ? "month" : "months"}</small></div>
        <div class="kpi-month-bar"><i style="width:${share}%"></i></div>
        <div class="kpi-month-sub">${total ? `${share}% of ${total} ${total === 1 ? "month" : "months"} with data`
          : def.standard === null ? "Standard not set" : `No data for ${esc(this.period.year)}`}</div>
      </div>`;
    return card("ok", "✓", "Achieved Months", hit, hitShare) + card("bad", "✕", "Not Achieved Months", miss, total ? 100 - hitShare : 0);
  },

  detailHtml(def) {
    const r = def.compute(this.data, this.period);

    const series = this.monthlySeries(def);
    const monthRows = series.map((m) => {
      const s = KPI.status(def, m.value);
      return `<tr><td>${esc(m.full)}</td><td>${this.number(m.a)}</td><td>${this.number(m.b)}</td>
        <td><b>${this.format(def, m.value)}</b></td><td><span class="kpi-pill ${s.key}">${s.text}</span></td></tr>`;
    }).join("");

    return `
      ${this.headerHtml(def, r)}
      <div class="kpi-trend-row">
        <div class="panel chart-card"><h3>Monthly trend — ${esc(this.period.year)}</h3><div class="hr-chart" data-kpi="${esc(def.no)}"></div></div>
        <div class="kpi-trend-side">${this.monthCards(def, series)}</div>
      </div>
      <h2 class="kpi-section-title">By month — ${esc(this.period.year)}</h2>
      <div class="panel kpi-month-table"><div class="table-scroll"><table>
        <thead><tr><th>Month</th><th>${esc(def.aName)}</th><th>${esc(def.bName)}</th><th>Actual${def.unit ? " (" + esc(def.unit) + ")" : ""}</th><th>Status</th></tr></thead>
        <tbody>${monthRows}</tbody></table></div></div>`;
  },

  // ---------- charts: one series + the standard as a dashed line ----------
  drawCharts(defs) {
    defs.forEach((def) => {
      const box = document.querySelector(`.hr-chart[data-kpi="${def.no}"]`);
      if (box) this.chart(box, def, this.monthlySeries(def));
    });
  },

  niceMax(value) {
    if (value <= 0) return 1;
    const step = Math.pow(10, Math.floor(Math.log10(value)));
    return [1, 2, 4, 6, 8, 10].map((m) => m * step).find((m) => m >= value);
  },

  chart(box, def, points) {
    if (this.loading) { box.innerHTML = ""; return; }   // an empty 220px box, covered
    const has = points.filter((p) => p.value !== null);
    if (!has.length) { box.innerHTML = `<div class="empty-state">No data for ${esc(this.period.year)}.</div>`; return; }

    const width = Math.max(box.clientWidth, 280), height = box.closest(".kpi-trend-row") ? 320 : 220;   // a KPI tab has the taller chart
    const left = 46, right = 12, top = 22, bottom = 26;
    let max = this.niceMax(Math.max(...has.map((p) => p.value), def.standard || 0) * 1.1);
    if (def.decimals === 0) max = Math.max(4, Math.ceil(max / 4) * 4);   // whole numbers on the axis
    const slot = (width - left - right) / points.length;
    const x = (i) => left + slot * (i + 0.5);
    const y = (v) => top + (height - top - bottom) * (1 - v / max);

    let svg = "";
    [0, 0.25, 0.5, 0.75, 1].forEach((t) => {
      const v = max * t;
      svg += `<line class="grid" x1="${left}" y1="${y(v)}" x2="${width - right}" y2="${y(v)}"></line>
        <text class="axis" x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${this.number(v)}</text>`;
    });
    points.forEach((p, i) => { svg += `<text class="axis" x="${x(i)}" y="${height - 8}" text-anchor="middle">${width < 420 ? p.label[0] : p.label}</text>`; });

    // the line runs on across months without data; only months with data get a dot
    let path = "";
    points.forEach((p, i) => { if (p.value !== null) path += `${path ? "L" : "M"}${x(i)} ${y(p.value)} `; });
    svg += `<path class="line" d="${path}"></path>`;
    points.forEach((p, i) => { if (p.value !== null) svg += `<circle class="dot-mark" cx="${x(i)}" cy="${y(p.value)}" r="4.5"></circle>`; });

    if (def.standard !== null) {
      svg += `<line class="standard" x1="${left}" y1="${y(def.standard)}" x2="${width - right}" y2="${y(def.standard)}"></line>
        <text class="standard-label" x="${width - right}" y="11" text-anchor="end">- - - Standard ${esc(this.standardText(def))}</text>`;
    }
    const last = points.reduce((found, p, i) => (p.value !== null ? i : found), -1);
    svg += `<text class="value-label" x="${Math.min(x(last), width - right - 16)}" y="${y(points[last].value) - 9}" text-anchor="middle">${this.format(def, points[last].value)}</text>`;
    points.forEach((p, i) => {
      svg += `<rect class="hit" x="${left + slot * i}" y="${top}" width="${slot}" height="${height - top - bottom}" data-i="${i}"></rect>`;
    });

    box.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(def.name)} by month">${svg}</svg><div class="chart-tip" hidden></div>`;

    const tip = box.querySelector(".chart-tip");
    box.querySelector("svg").addEventListener("pointermove", (e) => {
      const i = e.target.dataset.i;
      if (i === undefined) { tip.hidden = true; return; }
      const p = points[i];
      tip.innerHTML = `<b>${esc(p.full)} ${esc(this.period.year)}</b><br>${p.value === null ? "No data" : this.format(def, p.value) + esc(this.unit(def))}`;
      tip.hidden = false;
      tip.style.left = Math.min(Math.max(x(Number(i)), 60), width - 60) + "px";
    });
    box.addEventListener("pointerleave", () => { tip.hidden = true; });
  },
};

// a click anywhere else closes an open filter list or formula pop-up
document.addEventListener("click", (e) => {
  const inside = e.target.closest(".kpi-multi-select");
  document.querySelectorAll(".kpi-multi-select.open").forEach((el) => { if (el !== inside) el.classList.remove("open"); });
  if (!e.target.closest("#kpiFx, .kpi-fx-btn")) Dashboard.closeFormula();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") Dashboard.closeFormula(); });
// the pop-up does not move with the page, so scrolling closes it
document.addEventListener("scroll", (e) => { if (e.target.id !== "kpiFx") Dashboard.closeFormula(); }, true);
window.addEventListener("resize", () => Dashboard.closeFormula());

// charts are drawn to the real width, so draw them again when the width changes
let dashboardResizeTimer = 0;
let dashboardWidth = window.innerWidth;
window.addEventListener("resize", () => {
  clearTimeout(dashboardResizeTimer);
  dashboardResizeTimer = setTimeout(() => {
    if (window.innerWidth === dashboardWidth) return;
    dashboardWidth = window.innerWidth;
    if (App.current === "Dashboard" && Dashboard.data) Dashboard.render();
  }, 200);
});
