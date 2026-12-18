try {
  if (localStorage.getItem("habesha-theme") === "dark") {
    document.documentElement.classList.add("dark");
    document.documentElement.dataset.theme = "dark";
    document.documentElement.style.colorScheme = "dark";
  }
} catch {
  // Keep the light default when browser preference storage is unavailable.
}
try {
  // Portal sidebar state (admin and customer), applied before paint.
  document.documentElement.dataset.sidebar = localStorage.getItem("ethio-sidebar") === "collapsed" ? "collapsed" : "expanded";
} catch {
  document.documentElement.dataset.sidebar = "expanded";
}
