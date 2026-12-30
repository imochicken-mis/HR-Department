// ===================================================================
// "Request a New KPI" (button on the Overall Dashboard), like the
// Transport System. The server saves it in the "KPI Req" tab and
// emails the MIS team.
// ===================================================================
const KpiRequest = {
  // where the data of a new KPI could come from
  sources: ["Time to Hire", "Absenteeism", "Turnover", "Grievance Handling", "Workplace Accident Leave",
    "Staff Uploads", "Others Uploads"],

  open() {
    const form = byId("modalForm");
    const text = (name, rows, placeholder, hint) => `<label class="field wide"><span>${name} *</span>
      ${hint ? `<small class="field-hint">${hint}</small>` : ""}
      <textarea name="${name}" rows="${rows}" maxlength="2000" placeholder="${placeholder}" required></textarea></label>`;

    byId("modalTitle").textContent = "Request a New KPI";
    form.innerHTML = `
      <p class="form-intro wide">Tell us what you would like to measure. The MIS team will review your request and get back to you.</p>
      <label class="field wide"><span>KPI Name *</span>
        <input type="text" name="KPI Name" maxlength="200" placeholder="e.g. Training Completion Rate" required></label>
      ${text("Purpose", 3, "What does this KPI measure, and what decision or improvement will it support?")}
      ${text("Formula", 3, "e.g. (Employees trained ÷ Total employees) × 100",
        "Explain how the value is calculated. Add the target or standard if you have one.")}
      <div class="field wide"><span>Data Sources *</span>
        <small class="field-hint">Select every system tab the formula takes its data from.</small>
        <div class="kpi-src-grid">${this.sources.map((s) =>
          `<label class="kpi-src-chip"><input type="checkbox" name="source" value="${esc(s)}"><span>${esc(s)}</span></label>`).join("")}</div>
        <input type="text" name="other" class="kpi-src-other" maxlength="200" aria-label="Other data source"
          placeholder="Other source (optional): type it here"></div>
      <p class="form-error wide" role="alert"></p>
      <div class="form-actions wide"><button type="submit" class="btn btn-primary">Submit Request</button></div>`;

    form.onchange = null;   // left over from a report's form
    form.onsubmit = (e) => { e.preventDefault(); this.send(form); };
    byId("modalBackdrop").classList.add("open");
    form.querySelector("input").focus();
  },

  async send(form) {
    const error = form.querySelector(".form-error");
    const values = new FormData(form);
    const value = (name) => String(values.get(name) || "").trim();
    const data = { "KPI Name": value("KPI Name"), "Purpose": value("Purpose"), "Formula": value("Formula") };
    error.textContent = "";

    const empty = Object.keys(data).find((key) => !data[key]);
    if (empty) { error.textContent = `${empty} is required.`; form.elements[empty].focus(); return; }
    data["Data Sources"] = values.getAll("source").concat(value("other") || []).join(", ");
    if (!data["Data Sources"]) { error.textContent = "Select at least one data source, or type it."; return; }

    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "Sending…";
    try {
      const result = await Api.call("kpiRequest", { data });
      if (form.contains(button)) Records.closeForm();   // not if the user closed it and opened something else
      toast(result.mailed ? "KPI request submitted to the MIS team" : "KPI request saved, but the email could not be sent", !result.mailed);
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
      button.textContent = "Submit Request";
    }
  },
};
