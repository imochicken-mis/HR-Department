// ===================================================================
// Light / dark mode. Loaded in <head>, so a dark page never flashes
// white first. The choice is kept in this browser only.
// ===================================================================
(function () {
  const root = document.documentElement;
  const saved = () => {
    try { return localStorage.getItem("hr_theme") === "dark"; } catch (e) { return false; }
  };

  function apply(dark) {
    if (dark) root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
    const button = document.getElementById("themeBtn");
    if (!button) return;
    button.textContent = dark ? "☀️" : "🌙";
    button.title = dark ? "Light mode" : "Dark mode";
    button.setAttribute("aria-label", button.title);
  }

  apply(saved());
  document.addEventListener("DOMContentLoaded", () => {
    apply(saved());
    const button = document.getElementById("themeBtn");
    if (button) button.addEventListener("click", () => {
      const dark = !root.hasAttribute("data-theme");
      try { localStorage.setItem("hr_theme", dark ? "dark" : "light"); } catch (e) { /* private window */ }
      apply(dark);
    });
  });

  // paper is white: reports are always printed in the light colours
  window.addEventListener("beforeprint", () => root.removeAttribute("data-theme"));
  window.addEventListener("afterprint", () => apply(saved()));
})();
