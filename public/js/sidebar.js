(() => {
  "use strict";

  // Navigasi sidebar: berpindah antar panel di dalam photobooth tanpa reload halaman.
  const tabs = Array.from(document.querySelectorAll(".side-item[data-panel]"));
  const panels = {
    studio: document.getElementById("panelStudio"),
    analytics: document.getElementById("panelAnalytics"),
  };

  function showPanel(name) {
    if (!panels[name]) return;

    tabs.forEach((tab) => {
      const active = tab.dataset.panel === name;

      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });

    Object.entries(panels).forEach(([key, el]) => {
      el?.classList.toggle("is-hidden", key !== name);
    });

    window.scrollTo({ top: 0, behavior: "instant" });
    document.dispatchEvent(new CustomEvent("panel:change", { detail: { panel: name } }));
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => showPanel(tab.dataset.panel));

    // Panah atas/bawah (atau kiri/kanan di layar kecil) memindahkan tab.
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];

      if (!step) return;

      event.preventDefault();

      const next = tabs[(index + step + tabs.length) % tabs.length];

      next.focus();
      showPanel(next.dataset.panel);
    });
  });

  // Setiap masuk booth selalu mulai dari Studio.
  document.addEventListener("booth:enter", () => showPanel("studio"));
})();
