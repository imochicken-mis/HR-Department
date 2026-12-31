// ===================================================================
// Login, change password, forgot password
// ===================================================================
(function () {
  if (Session.get()) { location.replace("index.html"); return; }

  const titles = { loginForm: "Login", changeForm: "Change password", forgotForm: "Forgot password", resetForm: "Set new password" };

  function show(panel, message) {
    Object.keys(titles).forEach((id) => { byId(id).hidden = id !== panel; });
    byId("panelTitle").textContent = titles[panel];
    say(byId(panel), message || "", true);
  }

  function say(form, message, ok) {
    const box = form.querySelector(".pw-msg");
    box.textContent = message;
    box.className = "pw-msg" + (ok ? " ok" : "");
  }

  document.querySelectorAll("[data-panel]").forEach((link) => {
    link.addEventListener("click", (e) => { e.preventDefault(); show(link.dataset.panel); });
  });

  function onSubmit(id, work) {
    byId(id).addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const button = form.querySelector("button[type=submit]");
      const values = Object.fromEntries(new FormData(form));
      if ("again" in values && values.again !== values.newPassword) {
        say(form, "The two new passwords are not the same.");
        return;
      }
      delete values.again;
      button.disabled = true;
      say(form, "Please wait…", true);
      try {
        await work(values, form);
      } catch (err) {
        say(form, err.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  onSubmit("loginForm", async (values) => {
    const r = await Api.call("login", { data: values });
    Session.set({ token: r.token, username: r.username, name: r.name, role: r.role, department: r.department, access: r.access });
    location.replace("index.html");
  });

  onSubmit("changeForm", async (values, form) => {
    await Api.call("changePassword", { data: values });
    form.reset();
    show("loginForm", "Password changed. Log in with the new password.");
  });

  onSubmit("forgotForm", async (values, form) => {
    const r = await Api.call("forgotPassword", { data: values });
    byId("resetForm").elements.username.value = values.username;
    form.reset();
    show("resetForm", r.message);
  });

  onSubmit("resetForm", async (values, form) => {
    await Api.call("resetPassword", { data: values });
    form.reset();
    show("loginForm", "Password changed. Log in with the new password.");
  });

  if (/[?&]expired=1/.test(location.search)) say(byId("loginForm"), "Session expired. Please log in again.");
})();
