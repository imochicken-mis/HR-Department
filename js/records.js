// ===================================================================
// One screen for every record type: the 4 reports and User Settings
// Columns and form fields come from the server ("meta"), with what
// the logged-in user may do (add / edit / delete)
// ===================================================================
const Records = {
  sheet: "",
  rows: [],
  filter: { search: "", year: "", department: "" },
  filters: {},   // remembered for each tab
  loadId: 0,

  // Tables with one row per department for one month, filled from uploads (no add / edit forms).
  // columns: [heading, value(record), group heading]
  monthly: {
    "Absenteeism": {
      number: "S/No",
      name: "Department",
      columns: [
        ["Total Absent Days", (r) => Math.ceil(Number(r["Absent Days"]))],
        ["No of Employees", (r) => Math.ceil(Number(r.Headcount))],
        ["Absenteeism Rate", (r) => Records.percent(r["Absent Days"], Number(r.Headcount) * WORKING_DAYS)],
      ],
      // bottom row: the exact figures are added first and only the sum is rounded up (not the rounded rows)
      total(rows) {
        const days = Records.addUp(rows, "Absent Days"), employees = Records.addUp(rows, "Headcount");
        return [Math.ceil(days), Math.ceil(employees), Records.percent(days, employees * WORKING_DAYS)];
      },
    },
    "Turnover": {
      number: "Ref No",
      name: "Departments",
      columns: [
        ["Average Employees", (r) => Math.ceil(Number(r["Staff Average Employees"])), "Staff"],
        ["Resigned Employees", (r) => Math.ceil(Number(r["Staff Resigned Employees"])), "Staff"],
        ["Average Employees", (r) => Math.ceil(Number(r["Other Average Employees"])), "Other"],
        ["Resigned Employees", (r) => Math.ceil(Number(r["Other Resigned Employees"])), "Other"],
        ["Turn Over", (r) => Records.percent(Turnover.resigned(r), Turnover.employees(r))],
      ],
      // bottom row, like Absenteeism: exact figures added first, only the sum rounded up
      total(rows) {
        const sums = {};
        ["Staff Average Employees", "Staff Resigned Employees", "Other Average Employees", "Other Resigned Employees"]
          .forEach((key) => { sums[key] = Records.addUp(rows, key); });
        return [...Object.values(sums).map(Math.ceil), Records.percent(Turnover.resigned(sums), Turnover.employees(sums))];
      },
    },
  },

  // to 2 places, so that adding decimals cannot leave 20.000000000000004 and round up to 21
  addUp: (rows, key) => Math.round(rows.reduce((sum, r) => sum + Number(r[key]), 0) * 100) / 100,

  percent: (part, whole) => (whole > 0 ? (Number(part) / whole * 100).toFixed(2) + "%" : ""),

  // many columns: tighter cells that wrap, so the table fits a laptop screen
  compact: ["Workplace Accident Leave", "Grievance Handling"],

  // tables with their own column order: a field name, or [heading, value(row, rowIndex), group heading]
  layout: {
    "Working Hours": [
      ["S/No", (r, i) => i + 1],
      "Year",
      ["Month", (r) => MONTHS[Number(r.Month) - 1] || r.Month],
      "Total Hours Worked",
      "Remarks",
    ],
    "Grievance Handling": [
      "Ref No",
      "Name",
      "Department",
      "Types of Grievances",
      "Grievance",
      "Grievance Reporting Date",
      "Resolving Action",
      "Resolving Date",
      // days from reporting to resolving
      ["Resolving Time Period", (r) => {
        const days = r["Resolving Date"] ? daysBetween(r["Grievance Reporting Date"], r["Resolving Date"]) : "";
        return days === "" ? "Pending" : `${days} day${days === 1 ? "" : "s"}`;
      }],
      "Grievance Handle By Name",
      "Grievance Handle By Designation",
      "Remark",
    ],
    "Workplace Accident Leave": [
      ["No", (r, i) => i + 1],
      "Name",
      "Age",
      ["Section", (r) => r.Department],
      "Designation",
      "Date Of Accident",
      "Injured body Part",
      "Accident",
      ["Return to Work Date", (r) => r["Return to Work Date"] || "On leave"],
      // the number of leave days goes under its range; "+" = not back yet, still counting
      ...Accident.GROUPS.map(([heading, from, to]) => [heading, (r) => {
        const days = Accident.leaveDays(r);
        return days >= from && days <= to ? days + (r["Return to Work Date"] ? "" : "+") : "";
      }, "Leave"]),
    ],
    "Time to Hire": [
      ["S/No", (r, i) => i + 1],
      "Vacancy",
      ["Vacant Department", (r) => r.Department],
      "Priority",
      "Vacancy Received Date",
      ["Target Filling Date", (r) => Vacancy.target(r)],
      "Filled Date",
      ["Status", (r) => Vacancy.status(r)],
      ["Status 2", (r) => Vacancy.status2(r)],
      ["Filling Type", (r) => Vacancy.fillingType(r)],
      ["Time To Hire", (r) => Vacancy.timeToHire(r)],
    ],
  },

  columns() {
    const list = this.layout[this.sheet] || this.info.fields.filter((f) => f.type !== "textarea").map((f) => f.key);
    return list.map((c) => (typeof c === "string" ? [c, (r) => r[c]] : c));
  },

  // text used for sorting newest first and for the year filter
  dateOf(r) {
    if (this.sheet === "Time to Hire") return r["Vacancy Received Date"] || "";
    if (this.sheet === "Grievance Handling") return r["Grievance Reporting Date"] || "";
    if (this.sheet === "Workplace Accident Leave") return r["Date Of Accident"] || "";
    if (this.sheet === "Absenteeism" || this.sheet === "Turnover" || this.companyWide()) return `${r.Year}-${String(r.Month).padStart(2, "0")}`;
    return "";
  },

  // one figure a month for the whole company: no department to filter by
  companyWide() { return this.sheet === "Working Hours"; },

  get info() { return App.meta.sheets[this.sheet]; },

  async open(container, sheet) {
    this.sheet = sheet;
    this.rows = [];
    this.filter = this.filters[sheet] || (this.filters[sheet] = { search: "", year: "", month: "", department: "" });
    const isUsers = sheet === "Users";
    const unit = sheet === "Workplace Accident Leave" ? "section" : "department";
    const monthly = this.isMonthly();

    container.innerHTML = `
      <div class="view-head">
        <h1>${esc(isUsers ? "User Settings" : sheet)}</h1>
        <p class="sub">${isUsers ? "Who can log in, and what each person may do." : "Human Resources report"}</p>
      </div>
      ${isUsers ? FormLinks.tabs("Users") : ""}
      <div class="toolbar">
        <div class="filters">
          <input type="search" id="recSearch" placeholder="Search…" aria-label="Search">
          ${isUsers ? "" : monthly ? `
          <select id="recYear" class="kpi-filter-select" aria-label="Year"></select>
          <select id="recMonth" class="kpi-filter-select" aria-label="Month">
            ${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select>` : `
          <select id="recYear" class="kpi-filter-select" aria-label="Year"><option value="">All years</option></select>
          ${this.companyWide() ? "" : `<select id="recDept" class="kpi-filter-select" aria-label="${unit}"><option value="">All ${unit}s</option>
            ${App.meta.departments.map((d) => `<option>${esc(d)}</option>`).join("")}</select>`}`}
        </div>
        <div class="tool-actions">
          ${this.info.can.add && !monthly ? `<button type="button" class="btn btn-primary" id="recAdd">+ Add</button>` : ""}
          ${isUsers ? "" : `<button type="button" class="btn btn-amber" id="recReport">📥 Report</button>`}
        </div>
      </div>
      <div class="panel"><div class="table-scroll" id="recTable">${skeletonRows(6)}</div></div>
      <p class="hint" id="recCount"></p>`;

    if (isUsers) FormLinks.bindTabs(container);
    byId("recSearch").value = this.filter.search;
    byId("recSearch").addEventListener("input", (e) => { this.filter.search = e.target.value; this.draw(); });
    if (monthly) {
      const changed = () => { this.filter.year = byId("recYear").value; this.filter.month = byId("recMonth").value; this.draw(); };
      byId("recYear").addEventListener("change", changed);
      byId("recMonth").addEventListener("change", changed);
    } else if (!isUsers) {
      if (byId("recDept")) byId("recDept").value = this.filter.department;
      byId("recYear").addEventListener("change", (e) => { this.filter.year = e.target.value; this.draw(); });
      if (byId("recDept")) byId("recDept").addEventListener("change", (e) => { this.filter.department = e.target.value; this.draw(); });
    }
    if (byId("recAdd")) byId("recAdd").addEventListener("click", () => this.openForm(null, false));
    if (byId("recReport")) byId("recReport").addEventListener("click", () => Report.open());
    byId("recTable").addEventListener("click", (e) => {
      const button = e.target.closest("button[data-act]");
      if (!button) return;
      const row = this.rows.find((r) => String(r.ID) === button.dataset.id);
      if (!row) return;
      if (button.dataset.act === "view") this.openForm(row, true);
      if (button.dataset.act === "edit") this.openForm(row, false);
      if (button.dataset.act === "delete") this.remove(row);
    });
    await this.load();
  },

  show(result) {
    this.rows = result.rows;
    this.fillYears();
    this.draw();
  },

  // what we already have is shown at once; the server is asked only when it is old
  async load() {
    const id = ++this.loadId;
    const sheet = this.sheet;
    const key = "list:" + sheet;
    const held = Store.peek(key);
    if (held) this.show(held);
    if (held && Store.isFresh(key)) return;
    try {
      const result = await Store.load(key, "list", { sheet });
      if (id !== this.loadId || App.current !== sheet) return;   // user already moved on
      if (result !== held) this.show(result);
    } catch (err) {
      if (id !== this.loadId || App.current !== sheet) return;
      if (held) toast(err.message, true);
      else byId("recTable").innerHTML = `<div class="empty-state">${esc(err.message)}</div>`;
    }
  },

  // after add / edit / delete: the list and the KPI numbers are old now
  changed(sheet) {
    Store.invalidate("list:" + sheet, "dashboard");
    if (sheet !== "Users") Store.load("dashboard", "dashboard").catch(() => {});
  },

  isMonthly() { return Boolean(this.monthly[this.sheet]); },

  // the month on screen: the one picked, else the latest month that has data
  period() {
    const latest = this.rows.map((r) => this.dateOf(r)).sort().pop() || todayText().slice(0, 7);
    return { year: Number(this.filter.year || latest.slice(0, 4)), month: Number(this.filter.month || latest.slice(5, 7)) };
  },

  fillYears() {
    const select = byId("recYear");
    if (!select) return;
    const years = [...new Set(this.rows.map((r) => this.dateOf(r).slice(0, 4)).filter(Boolean))].sort().reverse();
    if (this.isMonthly()) {
      const { year, month } = this.period();
      const all = [...new Set([...years, String(year), todayText().slice(0, 4)])].sort().reverse();
      select.innerHTML = all.map((y) => `<option>${esc(y)}</option>`).join("");
      select.value = String(year);
      byId("recMonth").value = String(month);
      return;
    }
    select.innerHTML = `<option value="">All years</option>` + years.map((y) => `<option>${esc(y)}</option>`).join("");
    if (years.includes(this.filter.year)) select.value = this.filter.year;
    else this.filter.year = "";
  },

  cell(key, value) {
    if (key === "Month") return esc(MONTHS[Number(value) - 1] || value);
    if (key === "Return to Work Date" && value === "On leave") return `<span class="badge badge-amber">On leave</span>`;
    if (key === "Resolving Time Period" && value === "Pending") return `<span class="badge badge-amber">Pending</span>`;
    // long text: three lines in the table, the rest on hover or in View
    if (["Grievance", "Resolving Action", "Remark"].includes(key)) return `<div class="clamp" title="${esc(value)}">${esc(value)}</div>`;
    if (["Status", "Status 2", "Filling Type", "Priority"].includes(key)) {
      const colour = { Open: "amber", "In Progress": "amber", Filled: "green", Resolved: "green", Active: "green",
        Inactive: "red", Vacant: "amber", Overdue: "red", "In Time Line": "green",
        Urgent: "red", Normal: "amber", Low: "green" }[value];
      return colour ? `<span class="badge badge-${colour}">${esc(value)}</span>` : esc(value);
    }
    return esc(value);
  },

  // every department of the "General" tab, with its figures for the month
  drawMonthly() {
    const { year, month } = this.period();
    const rows = this.rows.filter((r) => Number(r.Year) === year && Number(r.Month) === month);
    const names = App.meta.departments.slice();
    rows.forEach((r) => { if (!names.includes(r.Department)) names.push(r.Department); });   // never hide data
    const search = this.filter.search.toLowerCase();
    const shown = names.filter((name) => name.toLowerCase().includes(search));

    byId("recCount").textContent = `${rows.length} of ${names.length} departments have data · ${MONTHS[month - 1]} ${year}`;
    if (!shown.length) {
      byId("recTable").innerHTML = `<div class="empty-state">${names.length ? "No department matches the search."
        : "No departments yet: add them in the \"General\" tab of the Google Sheet, then reload."}</div>`;
      return;
    }

    const layout = this.monthly[this.sheet];
    const counted = rows.filter((r) => shown.includes(r.Department));   // a search narrows the total too
    const total = layout.total && counted.length
      ? `<tr class="total-row"><td></td><td>Total</td>${layout.total(counted).map((v) => `<td class="num">${esc(v)}</td>`).join("")}</tr>`
      : "";
    byId("recTable").innerHTML = `<table>
      ${this.head([[layout.number], [layout.name], ...layout.columns], false)}
      <tbody>${shown.map((name, i) => {
        const r = rows.find((x) => x.Department === name);
        return `<tr><td class="num">${i + 1}</td><td>${esc(name)}</td>
          ${layout.columns.map((c) => `<td class="num">${r ? esc(c[1](r)) : ""}</td>`).join("")}</tr>`;
      }).join("")}${total}</tbody></table>`;
  },

  draw() {
    if (this.isMonthly()) { this.drawMonthly(); return; }
    const { fields, can } = this.info;
    const columns = this.columns();
    const f = this.filter;
    const search = f.search.toLowerCase();
    const matches = (value) => String(value).toLowerCase().includes(search);

    const shown = this.rows
      .filter((r) => (!f.year || this.dateOf(r).startsWith(f.year)) &&
        (!f.department || r.Department === f.department) &&
        (!search || fields.some((x) => matches(r[x.key])) ||
          columns.some((c) => !c[2] && c[0] !== "S/No" && c[0] !== "No" && matches(c[1](r)))))
      .sort((a, b) => this.dateOf(b).localeCompare(this.dateOf(a)) || Number(b.ID) - Number(a.ID));

    byId("recCount").textContent = `${shown.length} record${shown.length === 1 ? "" : "s"}`;
    if (!shown.length) {
      byId("recTable").innerHTML = `<div class="empty-state">No records to show.</div>`;
      return;
    }

    const action = (act, id, icon, label) =>
      `<button type="button" data-act="${act}" data-id="${esc(id)}" title="${label}" aria-label="${label}">${icon}</button>`;

    byId("recTable").innerHTML = `<table${this.compact.includes(this.sheet) ? ' class="compact"' : ""}>
      ${this.head(columns)}
      <tbody>${shown.map((r, i) => `<tr>
        ${columns.map((c) => `<td${c[2] ? ' class="mid"' : /Date/.test(c[0]) ? ' class="nowrap"' : ""}>${this.cell(c[0], c[1](r, i))}</td>`).join("")}
        <td class="row-actions">${action("view", r.ID, "👁️", "View")}${can.edit ? action("edit", r.ID, "✏️", "Edit") : ""}${can.del ? action("delete", r.ID, "🗑️", "Delete") : ""}</td>
      </tr>`).join("")}</tbody></table>`;
  },

  // one header row, or two when some columns share a group heading (Leave: 1-2 | 3-4 | 5-Or More)
  head(columns, actions = true) {
    const grouped = columns.filter((c) => c[2]);
    const span = grouped.length ? ` rowspan="2"` : "";
    const top = columns.map((c, i) => {
      if (!c[2]) return `<th${span}>${esc(c[0])}</th>`;
      if (i && columns[i - 1][2] === c[2]) return "";
      return `<th class="group" colspan="${columns.filter((x) => x[2] === c[2]).length}">${esc(c[2])}</th>`;
    }).join("");
    return `<thead${grouped.length ? ' class="grouped"' : ""}><tr>${top}${actions ? `<th class="actions-head"${span}>Actions</th>` : ""}</tr>
      ${grouped.length ? `<tr>${grouped.map((c) => `<th>${esc(c[0])}</th>`).join("")}</tr>` : ""}</thead>`;
  },

  // ---------- form ----------
  input(field, value, readOnly) {
    const attrs = `name="${esc(field.key)}" ${readOnly ? "disabled" : ""} ${field.required ? "required" : ""}`;
    const options = (list) => `<select ${attrs}><option value=""></option>` +
      list.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(label)}</option>`).join("") + `</select>`;

    if (field.type === "select") return options(field.options.map((o) => [o, o]));
    if (field.type === "grievanceType") {
      const list = (App.meta.grievanceTypes || []).slice();
      if (value && !list.includes(value)) list.push(value);   // a record typed before there was a list
      return options(list.map((t) => [t, t]));
    }
    if (field.type === "month") return options(MONTHS.map((m, i) => [i + 1, m]));
    if (field.type === "dept") {
      const list = App.meta.departments.slice();
      if (value && !list.includes(value)) list.push(value);
      return options(list.map((d) => [d, d]));
    }
    if (field.type === "textarea") return `<textarea ${attrs} rows="3" maxlength="2000">${esc(value)}</textarea>`;
    if (field.type === "date") return `<input type="date" ${attrs} value="${esc(value)}">`;
    if (field.type === "int" || field.type === "number") {
      return `<input type="number" ${attrs} value="${esc(value)}" min="${esc(field.min)}" max="${esc(field.max)}" step="${field.type === "int" ? 1 : "any"}">`;
    }
    const locked = this.sheet === "Users" && field.key === "Username" && this.editingId ? "readonly" : "";
    return `<input type="${field.type === "email" ? "email" : "text"}" ${attrs} ${locked} value="${esc(value)}" maxlength="${esc(field.max || 200)}">`;
  },

  defaults() {
    const values = {};
    this.info.fields.forEach((f) => {
      if (f.key === "Status") values.Status = f.options[0];
    });
    if (this.companyWide()) values.Year = new Date().getFullYear();   // the month is left to be chosen
    if (this.sheet === "Grievance Handling") {   // the next number is filled in, and can be changed
      const numbers = this.rows.map((r) => Number(r["Ref No"])).filter((n) => Number.isInteger(n));
      if (numbers.length || !this.rows.length) values["Ref No"] = Math.max(0, ...numbers) + 1;
    }
    return values;
  },

  openForm(row, readOnly) {
    this.editingId = row ? row.ID : null;
    const isUsers = this.sheet === "Users";
    const values = row || this.defaults();
    const form = byId("modalForm");

    byId("modalTitle").textContent = (readOnly ? "View" : row ? "Edit" : "Add") + " — " + (isUsers ? "User" : this.sheet);

    let html = this.info.fields.map((f) => {
      const value = values[f.key] === undefined ? "" : values[f.key];
      const title = `<span>${esc(f.label || f.key)}${f.required && !readOnly ? " *" : ""}</span>`;
      // tick boxes: one label each, so they cannot sit inside a single <label>
      if (f.type === "choice") {
        return `<div class="field">${title}<div class="choice-row">${f.options.map((o) => `
          <label><input type="checkbox" name="${esc(f.key)}" value="${esc(o)}" ${o === value ? "checked" : ""} ${readOnly ? "disabled" : ""}> ${esc(o)}</label>`).join("")}
        </div></div>`;
      }
      // the list with a "+" for a new type: two controls, so again not a <label>
      if (f.type === "grievanceType" && !readOnly && this.info.can.add) {
        return `<div class="field">${title}
          <div class="pick-row">${this.input(f, value, readOnly)}<button type="button" class="btn pick-add" title="Add a new type" aria-label="Add a new grievance type" aria-expanded="false">+</button></div>
          <div class="pick-new" hidden><input type="text" maxlength="100" placeholder="New grievance type" aria-label="New grievance type"><button type="button" class="btn btn-primary">Add</button></div>
        </div>`;
      }
      return `<label class="field ${f.type === "textarea" ? "wide" : ""}">${title}${this.input(f, value, readOnly)}</label>`;
    }).join("");

    if (isUsers && !readOnly) {
      html += `<label class="field"><span>${row ? "New password (blank = keep)" : "Temporary password *"}</span>
        <input type="password" name="Password" autocomplete="new-password" minlength="8" maxlength="100" ${row ? "" : "required"}></label>`;
    }
    if (row && !isUsers) {
      html += `<p class="hint wide">Entered ${esc(row["Entered Date & Time"])} by ${esc(row["Entered By"])}${row["Last Edit Date"] ? " · last edit " + esc(row["Last Edit Date"]) : ""}</p>`;
    }
    if (!readOnly && !App.meta.departments.length && this.info.fields.some((f) => f.type === "dept")) {
      html += `<p class="hint wide">No departments yet: add them in the "General" tab of the Google Sheet, then reload.</p>`;
    }
    html += `<p class="form-error wide" role="alert"></p>`;
    if (!readOnly) html += `<div class="form-actions wide"><button type="submit" class="btn btn-primary">Save</button></div>`;

    form.innerHTML = html;
    // only one box of a group can be ticked
    form.onchange = (e) => {
      if (e.target.type !== "checkbox" || !e.target.checked) return;
      form.querySelectorAll(`input[type=checkbox][name="${e.target.name}"]`).forEach((box) => { box.checked = box === e.target; });
    };
    form.onsubmit = (e) => { e.preventDefault(); if (!readOnly) this.save(form); };
    if (form.querySelector(".pick-new")) this.bindNewType(form);
    byId("modalBackdrop").classList.add("open");
    const first = form.querySelector("input:not([disabled]):not([readonly]), select:not([disabled])");
    if (first) first.focus();
  },

  // "+" beside Types of Grievances: the new type is saved in the "Grievances" column of the "General" tab
  bindNewType(form) {
    const open = form.querySelector(".pick-add");
    const box = form.querySelector(".pick-new");
    const text = box.querySelector("input");
    const add = box.querySelector("button");
    const select = form.querySelector(".pick-row select");
    select.setAttribute("aria-label", "Types of Grievances");
    const show = (yes) => {
      box.hidden = !yes;
      open.setAttribute("aria-expanded", yes);
      if (yes) text.focus(); else text.value = "";
    };
    const save = async () => {
      const name = text.value.trim();
      const error = form.querySelector(".form-error");
      error.textContent = "";
      if (!name) { text.focus(); return; }
      if (add.disabled) return;
      add.disabled = true;
      try {
        const saved = await Api.call("addGrievanceType", { data: { name } });
        App.meta.grievanceTypes = saved.types;
        sessionStorage.setItem("hr_meta", JSON.stringify(App.meta));
        if (![...select.options].some((o) => o.value === saved.name)) select.add(new Option(saved.name, saved.name));
        select.value = saved.name;
        show(false);
        select.focus();
        toast("Grievance type saved");
      } catch (err) { error.textContent = err.message; }
      add.disabled = false;
    };
    open.addEventListener("click", () => show(box.hidden));
    add.addEventListener("click", save);
    text.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); save(); }   // not the form's Save
      if (e.key === "Escape") { e.stopPropagation(); show(false); open.focus(); }   // not the form's close
    });
  },

  closeForm() {
    byId("modalBackdrop").classList.remove("open");
    byId("modalForm").innerHTML = "";
  },

  async save(form) {
    const error = form.querySelector(".form-error");
    error.textContent = "";
    const bad = [...form.elements].find((el) => el.willValidate && !el.checkValidity());
    if (bad) {
      const field = this.info.fields.find((f) => f.key === bad.name);
      error.textContent = `${(field && field.label) || bad.name}: ${bad.validationMessage}`;
      bad.focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    // nothing ticked must reach the server as empty, not as "unchanged"
    this.info.fields.filter((f) => f.type === "choice").forEach((f) => { data[f.key] = data[f.key] || ""; });
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const sheet = this.sheet;
    try {
      if (this.editingId) await Api.call("update", { sheet, id: this.editingId, data });
      else await Api.call("add", { sheet, data });
      this.changed(sheet);
      this.closeForm();
      toast("Saved");
      if (App.current === sheet) await this.load();
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
    }
  },

  async remove(row) {
    if (!confirm(`Delete this record (ID ${row.ID}) permanently?`)) return;
    try {
      const sheet = this.sheet;
      await Api.call("delete", { sheet, id: row.ID });
      this.changed(sheet);
      toast("Deleted");
      if (App.current === sheet) await this.load();
    } catch (err) {
      toast(err.message, true);
    }
  },
};

byId("modalClose").addEventListener("click", () => Records.closeForm());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") Records.closeForm(); });
