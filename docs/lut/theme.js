// theme.js - shared Auto / Dark / Light theme control (segmented buttons with data-theme-set).
const KEY = "om10mi-theme";

export function initTheme() {
  const buttons = [...document.querySelectorAll("[data-theme-set]")];
  if (!buttons.length) return;
  let start = "auto";
  try { start = localStorage.getItem(KEY) || "auto"; } catch { /* private mode */ }
  const apply = (value, save) => {
    document.documentElement.dataset.theme = value;
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.themeSet === value));
    if (save) { try { localStorage.setItem(KEY, value); } catch { /* private mode */ } }
  };
  for (const b of buttons) {
    b.type = "button";
    b.addEventListener("click", () => apply(b.dataset.themeSet, true));
  }
  apply(["auto", "dark", "light"].includes(start) ? start : "auto", false);
}
