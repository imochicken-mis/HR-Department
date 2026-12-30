// ===================================================================
// "Uploads" page: one card for the Staff Excel file, one for the Other
// workers' file. A file is read in the browser, shown for a check and
// saved to its own tab ("Staff Uploads" / "Others Uploads").
// Columns are found by their heading text, so it does not matter in which
// row or column of the Excel sheet they are.
// ===================================================================
const Uploads = {
  // "columns" have the same names as the tab's columns (SCHEMA in Code.gs).
  //   header: the text in the Excel file, when it differs; nth: which one, when the file has it twice
  cards: [
    {
      id: "staff", title: "Staff", icon: "👔", note: "Excel file of the staff employees",
      action: "uploadStaff", sheet: "Staff Uploads", anchor: "EMP No", max: 366, unit: "employee(s)",
      // some employees have no EMP No yet: a name with a department is an employee too
      keeps: (r) => r["EMP No"] || (r["Name with Initial"] && r.Department),
      lacks: "an EMP No (and without a Name with Department)",
      columns: [
        { key: "Name with Initial", also: ["Name with Initials"] },
        { key: "EMP No" },
        { key: "Department" },
        { key: "Status" },
        { key: "Leave Taken", number: true },
        { key: "Total No Pay", number: true },
        { key: "Number of no-pay days before joining", number: true },
        { key: "Number of no-pay days after joining", number: true },
        { key: "Number of no-pay days before resignation", number: true },
        { key: "Number of no-pay days after resignation", number: true },
        { key: "Total Absent Days for Absenteeism", number: true },
      ],
    },
    {
      id: "others", title: "Others", icon: "👷", note: "Excel file of the other workers",
      action: "uploadOthers", sheet: "Others Uploads", anchor: "Category", max: 1000000, unit: "row(s)",
      keeps: (r) => r.Department, lacks: "a Department",
      columns: [
        { key: "Category" },
        { key: "Department" },
        { key: "No of Past Employees", number: true },
        { key: "No of New Employees", number: true },
        { key: "No of Resigned employees", number: true },
        { key: "No of Employees on Maternity Leave", number: true, also: ["No of Employees on Matenity Leave"] },
        { key: "No of Employees on 01st Working Day", number: true },
        { key: "No of Employees on Last Working Day", number: true },
        { key: "Total Leave Taken", number: true },
        { key: "Total No Pays", number: true },
        { key: "Number of no-pay days before joining", number: true },
        { key: "Number of no-pay days after joining", number: true },
        { key: "Number of no-pay days before resignation", number: true },
        { key: "Number of no-pay days after resignation", number: true },
        { key: "Total Absent Days for Absenteeism", number: true },
        { key: "Average Employee Count", number: true, also: ["Avarage Employee Count"] },
        { key: "No of Resigned employees (Turnover)", header: "No of Resigned employees", nth: 2, number: true },
      ],
    },
  ],
  types: /\.(xlsx|xls|csv)$/i,
  chosen: {},   // card id -> what was read from its file

  open(content, heading) {
    this.chosen = {};
    const now = new Date(), last = new Date(now.getFullYear(), now.getMonth() - 1, 1);   // Payroll reports the month just ended
    const option = (value, label, chosen) => `<option value="${value}" ${chosen ? "selected" : ""}>${label}</option>`;
    const period = `<div class="upload-period">
      <select class="up-month" aria-label="Month">${MONTHS.map((m, i) => option(i + 1, m, i === last.getMonth())).join("")}</select>
      <select class="up-year" aria-label="Year">${[0, 1, 2].map((n) => now.getFullYear() - n).map((y) => option(y, y, y === last.getFullYear())).join("")}</select>
    </div>`;

    content.innerHTML = `<div class="view-head"><h1>${esc(heading)}</h1></div>
      <div class="upload-grid">${this.cards.map((card) => `
        <section class="panel upload-card" data-card="${card.id}">
          <h2><span aria-hidden="true">${card.icon}</span> ${esc(card.title)}</h2>
          <p>${esc(card.note)}</p>
          ${period}
          <div class="upload-drop">
            <input type="file" accept=".xlsx,.xls,.csv" aria-label="${esc(card.title)} Excel file">
            <b>Choose or drop an Excel file</b>
            <span class="upload-name" aria-live="polite">No file chosen</span>
          </div>
          <label class="upload-sheet" hidden><span>Sheet (tab) of the file</span><select></select><small aria-live="polite"></small></label>
          <button type="button" class="btn btn-primary" disabled>Upload</button>
        </section>`).join("")}
      </div>
      ${this.cards.map((card) => `<div data-preview="${card.id}"></div>`).join("")}`;

    this.cards.forEach((card) => {
      const box = content.querySelector(`[data-card="${card.id}"]`);
      box.querySelector("input").addEventListener("change", (e) => this.picked(card, e.target));
      box.querySelector(".btn").addEventListener("click", () => this.send(card, box));
    });
  },

  // shows what was chosen, reads it and draws the check table
  async picked(card, input) {
    const box = input.parentElement, label = box.querySelector(".upload-name"), file = input.files[0];
    const wrong = Boolean(file) && !this.types.test(file.name);
    if (wrong) input.value = "";   // anything that is not a spreadsheet is put back
    box.classList.toggle("wrong", wrong);
    box.classList.toggle("ready", Boolean(file) && !wrong);
    label.textContent = !file ? "No file chosen"
      : wrong ? "Only .xlsx, .xls or .csv files"
      : `${file.name} (${Math.max(1, Math.round(file.size / 1024)).toLocaleString("en-US")} KB)`;

    const panel = input.closest(".upload-card"), pick = panel.querySelector(".upload-sheet");
    pick.hidden = true;
    this.clear(card, panel);
    if (!file || wrong) return;
    try {
      const sheets = await Excel.read(file);
      if (input.files[0] !== file) return;   // another file was chosen meanwhile
      if (sheets.length === 1) { this.take(card, panel, sheets[0]); return; }
      this.offerSheets(card, panel, sheets);
    } catch (e) {
      box.classList.add("wrong");
      box.classList.remove("ready");
      label.textContent = e.message;
    }
  },

  // A file with several sheets: the user says which one. It is chosen for them only when
  // just one sheet has all the headings (several could be different months).
  offerSheets(card, panel, sheets) {
    const pick = panel.querySelector(".upload-sheet"), select = pick.querySelector("select");
    const fits = sheets.map((sheet, i) => { try { this.readRows(card, [sheet]); return i; } catch (e) { return -1; } }).filter((i) => i >= 0);
    select.innerHTML = `<option value="">Select a sheet…</option>` + sheets.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join("");
    pick.querySelector("small").textContent = fits.length === 1 ? "Chosen for you: the only sheet with the headings."
      : fits.length ? `${fits.length} sheets have the headings: choose the one to upload.`
      : "No sheet has all the headings.";
    pick.hidden = false;
    select.onchange = () => {
      this.clear(card, panel);
      if (select.value !== "") this.take(card, panel, sheets[Number(select.value)]);
    };
    if (fits.length === 1) { select.value = String(fits[0]); select.onchange(); }
  },

  // nothing read: no check table, nothing to upload
  clear(card, panel) {
    const button = panel.querySelector(".btn");
    delete this.chosen[card.id];
    button.disabled = true;
    button.textContent = "Upload";
    document.querySelector(`[data-preview="${card.id}"]`).innerHTML = "";
  },

  // reads one sheet of the file and draws the check table
  take(card, panel, sheet) {
    const preview = document.querySelector(`[data-preview="${card.id}"]`);
    try {
      const read = this.readRows(card, [sheet]);
      this.chosen[card.id] = read;
      preview.innerHTML = this.previewHtml(card, read);
      panel.querySelector(".btn").disabled = read.errors.length > 0 || read.rows.length === 0;
    } catch (e) {
      if (!panel.querySelector(".upload-sheet").hidden) {   // another sheet can still be chosen
        preview.innerHTML = `<div class="panel upload-preview"><h2>${esc(card.title)}: sheet "${esc(sheet.name)}"</h2><ul><li class="error">${esc(e.message)}</li></ul></div>`;
        return;
      }
      const box = panel.querySelector(".upload-drop");
      box.classList.add("wrong");
      box.classList.remove("ready");
      box.querySelector(".upload-name").textContent = e.message;
    }
  },

  // finds the heading cells by their text, then takes the rows below them
  readRows(card, sheets) {
    const plain = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, "");
    const namesOf = (column) => [column.header || column.key].concat(column.also || []).map(plain);
    let best = null;
    sheets.forEach((sheet) => {
      sheet.rows.slice(0, 50).forEach((row, at) => {
        if (!row.some((cell) => plain(cell) === plain(card.anchor))) return;
        // the headings sit on two or three rows (grouped headings), around the anchor cell
        const places = card.columns.map(() => new Map());   // for each column: Excel column -> lowest row it is in
        for (let r = Math.max(0, at - 3); r <= at + 3 && r < sheet.rows.length; r++) {
          sheet.rows[r].forEach((cell, c) => {
            const text = plain(cell);
            card.columns.forEach((column, i) => { if (namesOf(column).includes(text)) places[i].set(c, r); });
          });
        }
        const found = {};
        card.columns.forEach((column, i) => {
          const c = [...places[i].keys()].sort((a, b) => a - b)[(column.nth || 1) - 1];   // left to right
          if (c !== undefined) found[column.key] = { c, r: places[i].get(c) };
        });
        if (!best || Object.keys(found).length > Object.keys(best.found).length) best = { sheet, found };
      });
    });
    if (!best) throw new Error(`No "${card.anchor}" heading found in this file.`);
    const missing = card.columns.filter((x) => !best.found[x.key]).map((x) => x.key);
    if (missing.length) throw new Error("Headings not found: " + missing.join(", "));

    const result = { sheet: best.sheet.name, found: best.found, rows: [], errors: [], notes: [] };
    const first = Math.max(...Object.values(best.found).map((cell) => cell.r)) + 1;
    const left = [];   // rows with something in them that are not taken, so that nobody goes missing unnoticed
    best.sheet.rows.slice(first).forEach((row, i) => {
      const record = {};
      card.columns.forEach((x) => { record[x.key] = String(row[best.found[x.key].c] || "").trim(); });
      if (!Object.values(record).some(Boolean)) return;
      // totals and signature lines are not data
      const total = [record.Department, record.Category, record["Name with Initial"]]
        .some((text) => /^(grand |sub ?)?total\b/i.test(text || ""));
      if (total || !card.keeps(record)) {
        const what = record["Name with Initial"] || record["EMP No"] || record.Department || record.Category || "";
        left.push(`${first + i + 1}${what ? ` (${what})` : ""}`);
        return;
      }
      card.columns.filter((x) => x.number).forEach((x) => {
        const text = record[x.key].replace(/,/g, "");
        if (text === "" || text === "-") { record[x.key] = ""; return; }
        const n = Math.round(Number(text) * 100) / 100;
        if (n >= 0 && n <= card.max) record[x.key] = n;
        else result.errors.push(`Row ${first + i + 1}, column ${Excel.letter(best.found[x.key].c)} (${x.key}): "${record[x.key]}" is not a valid number.`);
      });
      result.rows.push(record);
    });

    if (left.length) {
      result.notes.push(`${left.length} row(s) left out (a total, or without ${card.lacks}). Excel row ${left.slice(0, 10).join(", ")}${left.length > 10 ? " …" : ""}`);
    }
    const noNumber = card.id === "staff" ? result.rows.filter((r) => !r["EMP No"]) : [];
    if (noNumber.length) {
      result.notes.push(`${noNumber.length} employee(s) without an EMP No are counted: ${noNumber.slice(0, 10).map((r) => r["Name with Initial"]).join(", ")}${noNumber.length > 10 ? " …" : ""}`);
    }
    const names = result.rows.map((r) => (card.id === "staff" ? r["EMP No"] : `${r.Category} / ${r.Department}`)).filter(Boolean);
    const keys = names.map((name) => name.toLowerCase());
    const twice = [...new Set(names.filter((name, i) => keys.indexOf(keys[i]) !== i))];
    if (twice.length) result.notes.push(`${card.id === "staff" ? "EMP No" : "Category / Department"} more than once: ${twice.slice(0, 10).join(", ")}`);
    const known = ((App.meta && App.meta.departments) || []).map(plain);
    const unknown = [...new Set(result.rows.map((r) => r.Department).filter((d) => d && known.length && !known.includes(plain(d))))];
    if (unknown.length) result.notes.push('Not in the "General" tab: ' + unknown.slice(0, 10).join(", "));
    return result;
  },

  previewHtml(card, read) {
    const list = (items, kind) => items.map((text) => `<li class="${kind}">${esc(text)}</li>`).join("");
    const shown = read.rows.slice(0, 5);
    return `<div class="panel upload-preview">
      <h2>${esc(card.title)}: ${read.rows.length} ${card.unit} found in sheet "${esc(read.sheet)}"</h2>
      <p>Check that each column took the right data (first ${shown.length} rows).</p>
      <ul>${list(read.errors.slice(0, 10), "error")}${list(read.notes, "note")}</ul>
      <div class="table-scroll"><table>
        <thead><tr>${card.columns.map((x) =>
          `<th>${esc(x.key)}<small>Excel column ${Excel.letter(read.found[x.key].c)}</small></th>`).join("")}</tr></thead>
        <tbody>${shown.map((r) => `<tr>${card.columns.map((x) => `<td>${esc(r[x.key])}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div></div>`;
  },

  async send(card, box) {
    const read = this.chosen[card.id], button = box.querySelector(".btn");
    if (!read) return;
    const year = Number(box.querySelector(".up-year").value), month = Number(box.querySelector(".up-month").value);
    const when = `${MONTHS[month - 1]} ${year}`;
    if (!confirm(`Save ${read.rows.length} ${card.unit} of ${card.title} (sheet "${read.sheet}") for ${when} to "${card.sheet}"?`)) return;

    button.disabled = true;
    button.textContent = "Uploading…";
    const ready = () => { button.disabled = false; button.textContent = "Upload"; };
    try {
      const data = { year, month, rows: read.rows };
      let answer = await Api.call(card.action, { data });
      if (answer.existing && !answer.success) {
        if (!confirm(`${when} already has ${answer.existing} rows in "${card.sheet}". Replace them with this file?`)) { ready(); return; }
        answer = await Api.call(card.action, { data: Object.assign({ replace: true }, data) });
      }
      button.textContent = "Saved ✓";
      Store.invalidate("list:Absenteeism", "list:Turnover", "dashboard");   // all worked out from this upload
      toast(`${answer.saved} rows saved for ${when}.`);
    } catch (e) {
      ready();
      toast(e.message, true);
    }
  },
};
