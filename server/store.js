// Penyimpanan sesi berbasis file JSON (tanpa dependensi tambahan).
// Untuk produksi, ganti modul ini dengan database (SQLite/PostgreSQL) tanpa mengubah routes.
const fs = require("fs");
const path = require("path");

const FILE = process.env.DATA_FILE || path.join(__dirname, "..", "data", "sessions.json");

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

let sessions = load();

function persist() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(sessions, null, 2));
  fs.renameSync(tmp, FILE); // tulis atomik agar file tidak rusak saat crash
}

module.exports = {
  all: () => sessions,

  add({ photoCount, filters }) {
    const record = {
      id: sessions.reduce((max, s) => Math.max(max, s.id), 0) + 1,
      createdAt: new Date().toISOString(),
      photoCount,
      filters,
    };

    sessions.push(record);
    persist();
    return record;
  },

  replaceAll(list) {
    sessions = list;
    persist();
  },
};
