try {
  if (localStorage.getItem("habesha-theme") === "dark") {
    document.documentElement.classList.add("dark");
    document.documentElement.dataset.theme = "dark";
    document.documentElement.style.colorScheme = "dark";
  }
} catch {
  // Keep the light default when browser preference storage is unavailable.
}
