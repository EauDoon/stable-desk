// Apply the saved theme before the first paint. This file is a classic script
// in the head of each page. Without a saved choice, the system theme applies.
(() => {
  const KEY = "stable-desk:theme";
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") root.dataset.theme = saved;
  } catch {
    /* Storage is off. The system theme applies. */
  }
  const current = () =>
    root.dataset.theme || (system.matches ? "dark" : "light");
  document.addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector("[data-theme-toggle]");
    const update = () => {
      const label = `Use ${current() === "dark" ? "light" : "dark"} theme`;
      button.setAttribute("aria-label", label);
      button.title = label;
    };
    button.addEventListener("click", () => {
      root.dataset.theme = current() === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, root.dataset.theme);
      } catch {
        /* The choice lasts until this page closes. */
      }
      update();
    });
    system.addEventListener("change", update);
    button.hidden = false;
    update();
  });
})();
