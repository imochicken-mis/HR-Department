// ===================================================================
// KPI calculations (no screen code here)
//
// NOTE: these are commonly used formulas. Change them here once the
// company's own formulas are known. "standard" is the default: a value typed
// in the "Standard" column of the "KPI Settings" tab replaces it.
//
// period = { year: 2026, month: 1-12 or 0 (full year), department: "" (all) }
// ===================================================================
const KPI = (function () {
  const num = (v) => Number(v) || 0;
  const sum = (rows, f) => rows.reduce((total, r) => total + f(r), 0);

  function inPeriod(date, p) {
    const d = String(date || "");
    return num(d.slice(0, 4)) === p.year && (!p.month || num(d.slice(5, 7)) === p.month);
  }

  const ofDepartment = (rows, p) => (p.department ? rows.filter((r) => r.Department === p.department) : rows);

  // rows of the "Absenteeism" or "Turnover" tab that fall in the period
  const monthlyRows = (rows, p) => ofDepartment(rows || [], p)
    .filter((r) => num(r.Year) === p.year && (!p.month || num(r.Month) === p.month));

  // Average headcount over a period: each department's monthly average, added together
  function periodHeadcount(rows) {
    const byDepartment = {};
    rows.forEach((r) => { (byDepartment[r.Department] = byDepartment[r.Department] || []).push(Turnover.employees(r)); });
    return Object.values(byDepartment).reduce((total, list) => total + list.reduce((s, n) => s + n, 0) / list.length, 0);
  }

  const ratio = (a, b, scale) => (b > 0 ? (a / b) * scale : null);

  const defs = [
    {
      no: "KPI 01", name: "Absenteeism Rate", unit: "%", direction: "lower", decimals: 2, standard: "<=7%", icon: "🛌", source: "Absenteeism",
      formula: { top: "Total Absent Days", bottom: `No of Employees × ${WORKING_DAYS}`, times: "100" },
      aName: "Absent days", bName: `No of employees × ${WORKING_DAYS}`, partOfWhole: true,
      compute(data, p) {
        const rows = monthlyRows(data.absenteeism, p);
        const a = sum(rows, (r) => num(r["Absent Days"]));
        const b = sum(rows, (r) => num(r.Headcount) * WORKING_DAYS);
        return { a, b, value: ratio(a, b, 100) };
      },
    },
    {
      no: "KPI 02", name: "Employee Turnover Rate", unit: "%", direction: "lower", decimals: 2, standard: "<=6%", icon: "🔁", source: "Turnover",
      formula: { top: "Resigned employees (Staff + Other)", bottom: "Average employees (Staff + Other)", times: "100" },
      aName: "Resigned", bName: "Average employees", partOfWhole: true,
      compute(data, p) {
        const rows = monthlyRows(data.turnover, p).filter((r) => Turnover.employees(r) > 0);
        const a = sum(rows, Turnover.resigned);
        const b = periodHeadcount(rows);
        return { a, b, value: ratio(a, b, 100) };
      },
    },
    {
      no: "KPI 03", name: "LTIF Rate", unit: "", direction: "lower", decimals: 2, standard: "<30", icon: "⛑️", source: "Workplace Accident Leave + Working Hours",
      formula: { top: "Lost time injuries × 1,000,000", bottom: "Total hours worked" },
      aName: "Lost time injuries", bName: "Hours worked",
      compute(data, p) {
        const a = ofDepartment(data.accidents, p)
          .filter((r) => Accident.lostTime(r) && inPeriod(r["Date Of Accident"], p)).length;
        // the hours are one figure for the whole company, so one department alone gets no value
        const b = sum(monthlyRows(data.workingHours, p), (r) => num(r["Total Hours Worked"]));
        return { a, b, value: ratio(a, b, 1000000) };
      },
    },
    {
      no: "KPI 04", name: "Grievance Resolution Time", unit: "Days", direction: "lower", decimals: 0, icon: "🤝", source: "Grievance Handling",
      formula: { top: "Total days from Grievance Reporting Date to Resolving Date", bottom: "Grievances resolved" },
      aName: "Total days", bName: "Grievances resolved",
      compute(data, p) {
        // grievances resolved in the period; one still pending has no number of days yet
        const rows = ofDepartment(data.grievances, p)
          .filter((r) => r["Grievance Reporting Date"] && inPeriod(r["Resolving Date"], p));
        const a = sum(rows, (r) => num(daysBetween(r["Grievance Reporting Date"], r["Resolving Date"])));
        return { a, b: rows.length, value: ratio(a, rows.length, 1) };
      },
    },
    {
      no: "KPI 05", name: "Time to Hire", unit: "Days", direction: "lower", decimals: 0, icon: "⏳", source: "Time to Hire",
      formula: { top: "Total days from Vacancy Received Date to Filled Date", bottom: "Positions filled" },
      aName: "Total days", bName: "Positions filled",
      compute(data, p) {
        const rows = ofDepartment(data.hires, p).filter((r) => r["Vacancy Received Date"] && inPeriod(r["Filled Date"], p));
        const a = sum(rows, (r) => num(Vacancy.timeToHire(r)));
        return { a, b: rows.length, value: ratio(a, rows.length, 1) };
      },
    },
  ];

  // "<=7%", "<30", "15 days" or a plain number (then the direction decides: at most / at least)
  function readStandard(text, direction) {
    const m = String(text || "").replace(/days?|[%,\s]/gi, "").match(/^(<=|>=|≤|≥|<|>)?(\d*\.?\d+)$/);
    if (!m) return { standard: null, op: "" };
    const op = { "≤": "<=", "≥": ">=" }[m[1]] || m[1] || (direction === "lower" ? "<=" : ">=");
    return { standard: Number(m[2]), op };
  }

  // KPI definition merged with its row in the "KPI Settings" tab (Standard and Status come from there)
  function list(data) {
    return defs.map((d) => {
      const s = (data.kpiSettings || []).find((x) => String(x.no).trim().toUpperCase() === d.no) || {};
      // a row still in another unit (KPI 04 used to be a %) holds a value that no longer fits
      const typed = s.unit && s.unit !== d.unit ? "" : String(s.standard === undefined ? "" : s.standard).trim();
      return Object.assign({}, d, readStandard(typed || d.standard, d.direction), {
        active: s.status !== "Inactive",   // switched off: still shown, but dimmed
      });
    });
  }

  // judged on the number as it is shown, so "30 Days" never fails against "30 Days"
  function status(def, value) {
    if (value === null) return { key: "no-data", text: "⚪ No Data" };
    if (def.standard === null) return { key: "not-set", text: "⚪ Standard not set" };
    const shown = Number(value.toFixed(def.decimals));
    const ok = { "<": shown < def.standard, "<=": shown <= def.standard, ">": shown > def.standard, ">=": shown >= def.standard }[def.op];
    return ok ? { key: "achieved", text: "✅ Achieved" } : { key: "not-achieved", text: "❌ Not Achieved" };
  }

  return { list, status };
})();
