const express = require("express");
const store = require("./store");

const FILTERS = ["Normal", "B&W", "Sepia", "Vintage", "Cool Blue"];
const MAX_PHOTOS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const router = express.Router();

// Zona waktu dikirim klien (?tz=Asia/Jakarta) agar "hari ini" sesuai waktu pengguna, bukan UTC.
function resolveTimeZone(value) {
  if (!value) return "UTC";

  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}

// Menghasilkan "YYYY-MM-DD" pada zona waktu tertentu.
function dayKey(date, timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function filterCounts() {
  const counts = Object.fromEntries(FILTERS.map((name) => [name, 0]));

  store.all().forEach((session) => {
    session.filters.forEach((name) => {
      if (name in counts) counts[name]++;
    });
  });

  return counts;
}

router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "Paper Snap Analytics API" });
});

// KPI ringkasan
router.get("/analytics/summary", (req, res) => {
  const sessions = store.all();
  const tz = resolveTimeZone(req.query.tz);
  const today = dayKey(new Date(), tz);
  const totalPhotos = sessions.reduce((sum, s) => sum + s.photoCount, 0);

  const [topName, topCount] = Object.entries(filterCounts()).sort((a, b) => b[1] - a[1])[0];

  res.json({
    totalSessions: sessions.length,
    totalPhotos,
    averagePhotosPerSession: sessions.length ? Number((totalPhotos / sessions.length).toFixed(1)) : 0,
    today: sessions.filter((s) => dayKey(new Date(s.createdAt), tz) === today).length,
    topFilter: topCount > 0 ? topName : null,
  });
});

// Sesi per hari; hari tanpa sesi tetap muncul dengan count 0 supaya grafik tidak melompat.
router.get("/analytics/daily", (req, res) => {
  const tz = resolveTimeZone(req.query.tz);
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 90);
  const series = new Map();

  for (let i = days - 1; i >= 0; i--) {
    series.set(dayKey(new Date(Date.now() - i * DAY_MS), tz), 0);
  }

  store.all().forEach((session) => {
    const key = dayKey(new Date(session.createdAt), tz);

    if (series.has(key)) series.set(key, series.get(key) + 1);
  });

  res.json([...series].map(([date, count]) => ({ date, count })));
});

// Popularitas filter
router.get("/analytics/filters", (_req, res) => {
  res.json(Object.entries(filterCounts()).map(([filter, count]) => ({ filter, count })));
});

// Riwayat sesi, terbaru lebih dulu
router.get("/sessions", (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

  res.json(
    [...store.all()]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit)
  );
});

// Catat satu sesi setelah photostrip berhasil dibuat.
// Hanya metadata: tidak ada gambar/blob yang diterima atau disimpan.
router.post("/sessions", (req, res) => {
  const { photoCount, filters } = req.body || {};

  const valid =
    Number.isInteger(photoCount) &&
    photoCount >= 1 &&
    photoCount <= MAX_PHOTOS &&
    Array.isArray(filters) &&
    filters.length === photoCount &&
    filters.every((name) => FILTERS.includes(name));

  if (!valid) {
    return res.status(400).json({
      error: `photoCount harus 1-${MAX_PHOTOS} dan filters berisi satu filter valid per foto (${FILTERS.join(", ")}).`,
    });
  }

  res.status(201).json({ message: "Session recorded", session: store.add({ photoCount, filters }) });
});

module.exports = router;
