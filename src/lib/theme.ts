/**
 * Runs in <head> before first paint so every page, signed in or not, opens in the
 * right theme: the saved choice if there is one, otherwise the system setting.
 * DashboardShell reads and writes the same "theme" key.
 */
export const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem("theme");var d=s?s==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;
