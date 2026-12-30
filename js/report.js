// ===================================================================
// "Report" button of the report tables: filters -> Run Report ->
// preview -> Download Excel / Download PDF (as in Transport-system).
// Built from the rows already on screen, so each person gets only what
// the server let them see.
// ===================================================================
const Report = {
  // date range is always there; these are the extra filters of each report
  // [id, label, options, test(record, chosen)]
  extras: {
    "Time to Hire": [
      ["status", "Status", ["Vacant", "Filled", "Overdue"],
        (r, v) => (v === "Overdue" ? Vacancy.status2(r) === "Overdue" : Vacancy.status(r) === v)],
      ["priority", "Priority", ["Urgent", "Normal", "Low"], (r, v) => r.Priority === v],
    ],
    "Grievance Handling": [
      ["status", "Status", ["Resolved", "Pending"], (r, v) => Boolean(r["Resolving Date"]) === (v === "Resolved")],
    ],
    "Workplace Accident Leave": [
      ["status", "Return", ["On leave", "Returned"], (r, v) => Boolean(r["Return to Work Date"]) === (v === "Returned")],
    ],
  },
  dateLabel: {
    "Time to Hire": "Received", "Grievance Handling": "Reported", "Workplace Accident Leave": "Accident",
  },

  current: null,   // the report on screen

  open() {
    const sheet = Records.sheet;
    const monthly = Records.isMonthly() || Records.companyWide();   // filtered by month, not by date
    const unit = sheet === "Workplace Accident Leave" ? "Section" : "Department";
    let from, to;
    if (Records.companyWide()) {
      to = todayText().slice(0, 7);
      from = `${to.slice(0, 4)}-01`;
    } else if (monthly) {   // January of the year on screen, up to the month on screen
      const { year, month } = Records.period();
      from = `${year}-01`;
      to = `${year}-${String(month).padStart(2, "0")}`;
    } else {
      to = todayText();
      from = `${to.slice(0, 4)}-01-01`;
    }
    const type = monthly ? "month" : "date";
    const what = monthly ? "month" : `${this.dateLabel[sheet]} date`;
    const select = (id, label, options, all) => `<label class="field"><span>${esc(label)}</span>
      <select id="rep-${id}"><option value="">${esc(all)}</option>${options.map((o) => `<option>${esc(o)}</option>`).join("")}</select></label>`;

    this.current = null;
    byId("reportTitle").textContent = `📄 ${sheet} Report`;
    byId("reportBody").innerHTML = `
      <div class="rep-filter-row">
        <label class="field"><span>From ${esc(what)}</span><input type="${type}" id="rep-from" value="${from}"></label>
        <label class="field"><span>To ${esc(what)}</span><input type="${type}" id="rep-to" value="${to}"></label>
        ${Records.companyWide() ? "" : select("dept", unit, App.meta.departments, `All ${unit.toLowerCase()}s`)}
        ${(this.extras[sheet] || []).map(([id, label, options]) => select(id, label, options, "All")).join("")}
        <button type="button" class="btn btn-primary" id="rep-run">Run Report</button>
      </div>
      <div id="rep-result"></div>`;
    byId("rep-run").addEventListener("click", () => this.run());
    // after a filter changes, the report on screen no longer matches: run it again before downloading
    byId("reportBody").querySelectorAll(".rep-filter-row input, .rep-filter-row select").forEach((el) => {
      el.addEventListener("input", () => {
        this.current = null;
        byId("rep-result").querySelectorAll("button").forEach((b) => { b.disabled = true; });
        const note = byId("rep-note");
        if (note) note.textContent = "Filters changed, press Run Report again.";
      });
    });
    byId("reportBackdrop").classList.add("open");
    byId("rep-run").focus();
  },

  close() {
    byId("reportBackdrop").classList.remove("open");
    byId("reportBody").innerHTML = "";
    this.current = null;
  },

  // ---------- what goes into the report ----------
  build(sheet, filter) {
    const monthly = Records.isMonthly();
    const chosen = [];   // shown under the title
    const label = (text) => (monthly || Records.companyWide() ? `${MONTHS[Number(text.slice(5, 7)) - 1]} ${text.slice(0, 4)}` : text);
    chosen.push(`${label(filter.from)} to ${label(filter.to)}`);
    chosen.push(filter.dept ? `${sheet === "Workplace Accident Leave" ? "Section" : "Department"}: ${filter.dept}` : "");
    (this.extras[sheet] || []).forEach(([id, name]) => chosen.push(filter[id] ? `${name}: ${filter[id]}` : ""));

    const inRange = (r) => {
      const date = Records.dateOf(r);
      return date >= filter.from && date <= filter.to && (!filter.dept || r.Department === filter.dept);
    };
    const report = { title: `${sheet} Report`, filters: chosen.filter(Boolean).join(" · "),
      file: `${sheet.replace(/\s+/g, "_")}_Report_${filter.from}_to_${filter.to}`, rows: [], records: 0 };

    if (monthly) {   // one block per month, each with its Total row, as on screen
      const layout = Records.monthly[sheet];
      report.columns = [["Month"], [layout.number], [layout.name], ...layout.columns];
      const data = Records.rows.filter(inRange);
      [...new Set(data.map((r) => Records.dateOf(r)))].sort().forEach((key) => {
        const rows = data.filter((r) => Records.dateOf(r) === key);
        const order = App.meta.departments;
        const place = (r) => (order.includes(r.Department) ? order.indexOf(r.Department) : order.length);
        rows.sort((a, b) => place(a) - place(b)).forEach((r, i) => {
          report.rows.push({ cells: [label(key), i + 1, r.Department, ...layout.columns.map((c) => c[1](r))] });
        });
        report.records += rows.length;
        if (!filter.dept) report.rows.push({ total: true, cells: [label(key), "", "Total", ...layout.total(rows)] });
      });
      return report;
    }

    report.columns = Records.columns();
    const extras = (this.extras[sheet] || []).filter(([id]) => filter[id]);
    Records.rows
      .filter((r) => inRange(r) && extras.every(([id, , , test]) => test(r, filter[id])))
      .sort((a, b) => Records.dateOf(a).localeCompare(Records.dateOf(b)) || Number(a.ID) - Number(b.ID))   // oldest first
      .forEach((r, i) => report.rows.push({ cells: report.columns.map((c) => c[1](r, i)) }));
    report.records = report.rows.length;
    return report;
  },

  table(report) {
    return `<table>${Records.head(report.columns, false)}<tbody>${report.rows.map((row) =>
      `<tr${row.total ? ' class="total-row"' : ""}>${row.cells.map((v) =>
        `<td${/^-?\d+(\.\d+)?[%+]?$/.test(String(v)) ? ' class="num"' : ""}>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  },

  run() {
    const value = (id) => (byId("rep-" + id) ? byId("rep-" + id).value : "");
    const filter = { from: value("from"), to: value("to"), dept: value("dept") };
    (this.extras[Records.sheet] || []).forEach(([id]) => { filter[id] = value(id); });
    if (!filter.from || !filter.to) { toast("Choose both From and To.", true); return; }
    if (filter.from > filter.to) { toast("\"From\" is after \"To\".", true); return; }

    const report = this.build(Records.sheet, filter);
    this.current = report;
    const none = report.records ? "" : "disabled";
    byId("rep-result").innerHTML = `
      <div class="rep-bar">
        <p><b>${esc(report.records)} record${report.records === 1 ? "" : "s"}</b> <span id="rep-note">${esc(report.filters)}</span></p>
        <div>
          <button type="button" class="btn btn-primary" id="rep-excel" ${none}>Download Excel</button>
          <button type="button" class="btn btn-primary" id="rep-pdf" ${none}>Download PDF</button>
        </div>
      </div>
      ${report.records ? `<div class="rep-preview">${this.table(report)}</div>`
        : `<div class="empty-state">No records for these filters.</div>`}`;
    byId("rep-excel").addEventListener("click", () => this.excel(this.current));
    byId("rep-pdf").addEventListener("click", () => this.pdf(this.current));
  },

  heading(report) {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const user = App.meta.user && App.meta.user.username;
    return ["Imo Chicken & Agro (Pvt) Ltd — Human Resources Department", report.title,
      `${report.filters} · Generated ${todayText()} ${time}${user ? " by " + user : ""}`];
  },

  // ---------- PDF: the browser's print window, "Save as PDF" ----------
  pdf(report) {
    if (!report) return;
    const [company, title, info] = this.heading(report);
    let area = byId("printArea");
    if (!area) {
      area = document.createElement("div");
      area.id = "printArea";
      document.body.appendChild(area);
    }
    area.innerHTML = `<p class="print-company">${esc(company)}</p><h1>${esc(title)}</h1><p>${esc(info)}</p>${this.table(report)}`;
    const page = document.title;
    document.title = report.file;   // the file name the print window suggests
    document.body.classList.add("printing");
    window.addEventListener("afterprint", () => {
      document.title = page;
      document.body.classList.remove("printing");
      area.innerHTML = "";
    }, { once: true });
    toast("In the print window choose \"Save as PDF\".");
    window.print();
  },

  // ---------- Excel: a real .xlsx file, made here (no library) ----------
  excel(report) {
    if (!report) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(this.workbook(report));
    link.download = report.file + ".xlsx";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  },

  // styles: 0 plain, 1 title, 2 heading, 3 text, 4 number, 5 percent, 6 date, 7 total text, 8 total number, 9 total percent
  workbook(report) {
    // control characters are not allowed in XML
    const xml = (text) => String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    // typed text stays text (never a formula); "001" keeps its zeros
    const cell = (ref, value, style, total) => {
      const text = value === undefined || value === null ? "" : String(value);
      const number = (n, s) => `<c r="${ref}" s="${s}"><v>${n}</v></c>`;
      if (style === undefined && text !== "") {
        if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(text)) return number(text, total ? 8 : 4);
        if (/^-?\d+(\.\d+)?%$/.test(text)) return number((parseFloat(text) / 100).toFixed(6), total ? 9 : 5);
        if (/^\d{4}-\d{2}-\d{2}$/.test(text) && !isNaN(Date.parse(text))) return number(Date.parse(text) / 86400000 + 25569, 6);
      }
      return `<c r="${ref}" s="${style === undefined ? (total ? 7 : 3) : style}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
    };

    const columns = report.columns;
    const lines = [];
    const merges = [];
    const add = (cells) => { lines.push(`<row r="${lines.length + 1}">${cells.join("")}</row>`); return lines.length; };
    this.heading(report).forEach((text, i) => add([cell("A" + (i + 1), text, i < 2 ? 1 : 0)]));
    add([]);

    // headings: two rows when some columns share a group name (Staff / Other, Leave)
    const grouped = columns.some((c) => c[2]);
    const top = lines.length + 1;
    add(columns.map((c, i) => cell(Excel.letter(i) + top, c[2] ? (i && columns[i - 1][2] === c[2] ? "" : c[2]) : c[0], 2)));
    if (grouped) {
      add(columns.map((c, i) => cell(Excel.letter(i) + (top + 1), c[2] ? c[0] : "", 2)));
      columns.forEach((c, i) => {
        if (!c[2]) merges.push(`${Excel.letter(i)}${top}:${Excel.letter(i)}${top + 1}`);
        else if (!i || columns[i - 1][2] !== c[2]) {
          const last = i + columns.filter((x) => x[2] === c[2]).length - 1;
          if (last > i) merges.push(`${Excel.letter(i)}${top}:${Excel.letter(last)}${top}`);
        }
      });
    }
    report.rows.forEach((row) => {
      const at = lines.length + 1;
      add(row.cells.map((v, i) => cell(Excel.letter(i) + at, v, undefined, row.total)));
    });

    const widths = columns.map((c, i) => {
      const longest = Math.max(c[0].length * 0.7, ...report.rows.map((r) => String(r.cells[i] === undefined ? "" : r.cells[i]).length));
      return Math.min(45, Math.max(9, Math.ceil(longest) + 3));
    });

    const border = `<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border>`;
    const xf = (num, font, fill, bordered, align) =>
      `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="${bordered}" xfId="0" applyNumberFormat="1">${align ? `<alignment ${align} wrapText="1"/>` : ""}</xf>`;
    const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/></patternFill></fill>`;
    const middle = `horizontal="center" vertical="top"`;
    const styles = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>
      <fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FF00245E"/><name val="Calibri"/></font>
        <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts>
      <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("FF00245E")}${fill("FFD6E3F8")}</fills>
      <borders count="2"><border/>${border}</borders>
      <cellStyleXfs count="1"><xf/></cellStyleXfs>
      <cellXfs count="10">${[xf(0, 0, 0, 0), xf(0, 1, 0, 0), xf(0, 2, 2, 1, `horizontal="center" vertical="center"`),
        xf(0, 0, 0, 1, `vertical="top"`), xf(0, 0, 0, 1, middle), xf(10, 0, 0, 1, middle), xf(164, 0, 0, 1, middle),
        xf(0, 3, 3, 1, `vertical="top"`), xf(0, 3, 3, 1, middle), xf(10, 3, 3, 1, middle)].join("")}</cellXfs>
    </styleSheet>`;

    const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const pack = "http://schemas.openxmlformats.org/package/2006/relationships";
    const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
    const name = xml(report.title.replace(/ Report$/, "").replace(/[\\/?*:[\]]/g, " ").slice(0, 31));
    return this.zip({
      "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>
        <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/>
        <Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
      "_rels/.rels": `<Relationships xmlns="${pack}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      "xl/workbook.xml": `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${pack}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
      "xl/styles.xml": styles,
      // printed from Excel: landscape, one page wide
      "xl/worksheets/sheet1.xml": `<worksheet xmlns="${main}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
        <cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
        <sheetData>${lines.join("")}</sheetData>
        ${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}
        <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
        <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`,
    });
  },

  // an .xlsx is a zip file; the parts are stored as they are (no compression)
  zip(files) {
    const table = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc = (bytes) => (bytes.reduce((c, b) => table[(c ^ b) & 255] ^ (c >>> 8), 0xFFFFFFFF) ^ 0xFFFFFFFF) >>> 0;
    const record = (fields) => {   // [bytes, value] pairs, little-endian
      const out = new Uint8Array(fields.reduce((n, f) => n + f[0], 0));
      let at = 0;
      fields.forEach(([size, value]) => { for (let i = 0; i < size; i++) out[at++] = (value >>> (8 * i)) & 255; });
      return out;
    };
    const encoder = new TextEncoder();
    const parts = [], directory = [];
    let offset = 0, directorySize = 0;
    Object.entries(files).forEach(([path, content]) => {
      const name = encoder.encode(path), data = encoder.encode(content), sum = crc(data);
      // version, flags, method (stored), time, date (1 Jan 2026), checksum, sizes, name length
      const common = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x5C21], [4, sum], [4, data.length], [4, data.length], [2, name.length]];
      const local = record([[4, 0x04034B50], ...common, [2, 0]]);
      const central = record([[4, 0x02014B50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
      parts.push(local, name, data);
      directory.push(central, name);
      offset += local.length + name.length + data.length;
      directorySize += central.length + name.length;
    });
    const count = Object.keys(files).length;
    const end = record([[4, 0x06054B50], [2, 0], [2, 0], [2, count], [2, count], [4, directorySize], [4, offset], [2, 0]]);
    return new Blob([...parts, ...directory, end], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  },
};

byId("reportClose").addEventListener("click", () => Report.close());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") Report.close(); });
