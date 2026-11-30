// Light/dark theme. The tokens live in index.css; this only chooses and remembers which set is active.

export const THEME_KEY = "digitreader.theme";

/** Storage can throw (private mode, blocked cookies), so never assume it exists. */
function storage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readTheme() {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

export function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", next === "light" ? "#ECF1FC" : "#060914");
  try {
    storage()?.setItem(THEME_KEY, next);
  } catch {
    /* the theme still applies for this visit */
  }
  return next;
}

export const toggleTheme = () => applyTheme(readTheme() === "dark" ? "light" : "dark");
