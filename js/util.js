// ===================================================================
// Small shared helpers
// ===================================================================

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

// Everything that came from a user or the Sheet goes through this before it is put in HTML
const WORKING_DAYS = 25;   // Absenteeism Rate: the company's figure for one month (same in Code.gs)
function esc(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const byId = (id) => document.getElementById(id);

// dates are text "yyyy-mm-dd"; anything else gives ""
function addDays(date, days) {
  const time = Date.parse(date);
  return isNaN(time) ? "" : new Date(time + days * 86400000).toISOString().slice(0, 10);
}
function daysBetween(from, to) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
  return isNaN(days) ? "" : days;
}
function todayText() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Time to Hire: everything that is worked out from the two dates (never stored in the Sheet)
const Vacancy = {
  DAYS_TO_FILL: 30,
  target(r) { return addDays(r["Vacancy Received Date"], this.DAYS_TO_FILL); },
  status(r) { return r["Filled Date"] ? "Filled" : "Vacant"; },
  status2(r) {
    if (r["Filled Date"]) return "Filled";
    const target = this.target(r);
    return target && target < todayText() ? "Overdue" : "In Time Line";
  },
  fillingType(r) {
    if (!r["Filled Date"]) return "";
    return this.target(r) < r["Filled Date"] ? "Overdue" : "In Time Line";
  },
  timeToHire(r) { return r["Filled Date"] ? daysBetween(r["Vacancy Received Date"], r["Filled Date"]) : ""; },
};

// Turnover: Staff and Other are shown apart in the report and added together for the rate
const Turnover = {
  employees: (r) => (Number(r["Staff Average Employees"]) || 0) + (Number(r["Other Average Employees"]) || 0),
  resigned: (r) => (Number(r["Staff Resigned Employees"]) || 0) + (Number(r["Other Resigned Employees"]) || 0),
};

// Workplace accident: the leave columns are worked out from the two dates (never stored in the Sheet)
const Accident = {
  GROUPS: [["1-2", 1, 2], ["3-4", 3, 4], ["5-Or More", 5, Infinity]],
  // calendar days from the accident to the return; counted up to today while not back yet
  leaveDays(r) { return daysBetween(r["Date Of Accident"], r["Return to Work Date"] || todayText()); },
  lostTime(r) { return !r["Return to Work Date"] || this.leaveDays(r) > 0; },
};

const Session = {
  get() {
    try { return JSON.parse(sessionStorage.getItem("hr_user") || "null"); } catch (e) { return null; }
  },
  set(user) { sessionStorage.setItem("hr_user", JSON.stringify(user)); },
  clear() { sessionStorage.removeItem("hr_user"); sessionStorage.removeItem("hr_meta"); },
  token() { const u = this.get(); return u ? u.token : ""; },
};

// Placeholder rows shown while a table is on its way
function skeletonRows(count) {
  return `<div class="skeleton-loader sm"></div>`.repeat(count);
}

// Short message at the bottom of the screen
function toast(message, isError) {
  let box = byId("toast");
  if (!box) {
    box = document.createElement("div");
    box.id = "toast";
    box.setAttribute("role", "status");
    document.body.appendChild(box);
  }
  box.textContent = message;
  box.className = "show" + (isError ? " error" : "");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { box.className = ""; }, isError ? 6000 : 2500);
}
