(() => {
  "use strict";

  // Ubah lewat <script>window.PAPER_SNAP_API = "https://host/api"</script> bila API di server lain.
  const API_BASE = (window.PAPER_SNAP_API || "/api").replace(/\/$/, "");
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const DAYS = 14;
  const PALETTE = ["#fde047", "#bae6fd", "#fca5a5", "#86efac", "#c4b5fd"];

  const $ = (id) => document.getElementById(id);
  const ui = {
    status: $("analyticsStatus"),
    refresh: $("refreshBtn"),
    sessions: $("totalSessions"),
    photos: $("totalPhotos"),
    average: $("averagePhotos"),
    topFilter: $("topFilter"),
    body: $("sessionsBody"),
    badge: $("todayBadge"),
    apiStatus: $("apiStatus"),
    apiText: $("apiStatusText"),
    chartNote: $("chartNote"),
    charts: document.querySelector(".an-charts"),
  };

  let dailyChart = null;
  let filterChart = null;
  let isStale = true; // data di layar belum mutakhir
  let isLoading = false;

  async function request(path, options = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
    });

    if (!response.ok) {
      throw new Error(`${options.method || "GET"} ${path} gagal (HTTP ${response.status})`);
    }

    return response.json();
  }

  function setApiState(online) {
    ui.apiStatus?.classList.toggle("is-online", online);
    ui.apiStatus?.classList.toggle("is-offline", !online);

    if (ui.apiText) {
      ui.apiText.textContent = online ? "Analytics aktif" : "Analytics offline";
    }
  }

  function updateBadge(todayCount) {
    if (!ui.badge) return;

    ui.badge.textContent = String(todayCount);
    ui.badge.classList.toggle("is-hidden", !todayCount);
  }

 
  async function refreshBadge() {
    try {
      const summary = await request(`/analytics/summary?tz=${encodeURIComponent(TZ)}`);

      updateBadge(summary.today);
      setApiState(true);
    } catch (error) {
      console.warn("Analytics API tidak tersedia:", error.message);
      setApiState(false);
    }
  }

  async function loadDashboard() {
    if (isLoading) return;

    isLoading = true;
    ui.refresh.disabled = true;
    ui.status.textContent = "Mengambil data dari REST API…";

    try {
      const q = `tz=${encodeURIComponent(TZ)}`;
      const [summary, daily, filters, sessions] = await Promise.all([
        request(`/analytics/summary?${q}`),
        request(`/analytics/daily?${q}&days=${DAYS}`),
        request("/analytics/filters"),
        request("/sessions?limit=20"),
      ]);

      ui.sessions.textContent = summary.totalSessions;
      ui.photos.textContent = summary.totalPhotos;
      ui.average.textContent = summary.averagePhotosPerSession;
      ui.topFilter.textContent = summary.topFilter || "—";

      updateBadge(summary.today);
      renderDailyChart(daily);
      renderFilterChart(filters);
      renderSessions(sessions);

      setApiState(true);
      isStale = false;
      ui.status.textContent = `Diperbarui: ${new Date().toLocaleTimeString("id-ID")}`;
    } catch (error) {
      console.error(error);
      setApiState(false);
      ui.status.textContent = "Tidak dapat memuat data. Pastikan server aktif (npm start).";
    } finally {
      isLoading = false;
      ui.refresh.disabled = false;
    }
  }

  function chartsAvailable() {
    const ok = typeof window.Chart !== "undefined";

    ui.chartNote?.classList.toggle("is-hidden", ok);
    ui.charts?.classList.toggle("is-hidden", !ok);

    if (ok) {
      Chart.defaults.color = "#f2f2f2";
      Chart.defaults.borderColor = "rgba(255, 255, 255, 0.12)";
      Chart.defaults.font.family = "'Space Grotesk', sans-serif";
    }

    return ok;
  }

  function renderDailyChart(rows) {
    if (!chartsAvailable()) return;

    dailyChart?.destroy();

    dailyChart = new Chart($("dailyChart"), {
      type: "line",
      data: {
        labels: rows.map((row) => new Date(`${row.date}T00:00:00`)
          .toLocaleDateString("id-ID", { day: "numeric", month: "short" })),
        datasets: [{
          label: "Jumlah sesi",
          data: rows.map((row) => row.count),
          borderColor: PALETTE[0],
          backgroundColor: "rgba(253, 224, 71, 0.18)",
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 3,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  }

  function renderFilterChart(rows) {
    if (!chartsAvailable()) return;

    filterChart?.destroy();

    filterChart = new Chart($("filterChart"), {
      type: "doughnut",
      data: {
        labels: rows.map((row) => row.filter),
        datasets: [{
          data: rows.map((row) => row.count),
          backgroundColor: PALETTE,
          borderColor: "#2a2a2a",
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } },
      },
    });
  }

  function renderSessions(rows) {
    ui.body.replaceChildren();

    if (!rows.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");

      td.colSpan = 4;
      td.textContent = "Belum ada sesi. Buat photostrip pertama kamu!";
      tr.appendChild(td);
      ui.body.appendChild(tr);
      return;
    }

    rows.forEach((session) => {
      const tr = document.createElement("tr");
      const values = [
        session.id,
        new Date(session.createdAt).toLocaleString("id-ID"),
        session.photoCount,
        session.filters.join(", "),
      ];

      values.forEach((value) => {
        const td = document.createElement("td");

        td.textContent = value;
        tr.appendChild(td);
      });

      ui.body.appendChild(tr);
    });
  }

  // Dipancarkan booth.js setiap kali photostrip baru berhasil dibuat.
  document.addEventListener("photostrip:built", async (event) => {
    const { photoCount, filters } = event.detail;

    try {
      await request("/sessions", {
        method: "POST",
        body: JSON.stringify({ photoCount, filters }),
      });

      isStale = true;
      refreshBadge();
    } catch (error) {
      // Photobooth tetap berfungsi penuh walaupun analytics sedang offline.
      console.warn("Sesi tidak tercatat:", error.message);
      setApiState(false);
    }
  });

  document.addEventListener("panel:change", (event) => {
    if (event.detail.panel === "analytics" && isStale) loadDashboard();
  });

  document.addEventListener("booth:enter", refreshBadge);
  ui.refresh?.addEventListener("click", loadDashboard);
})();
