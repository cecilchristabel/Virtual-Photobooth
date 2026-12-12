// Mengisi data contoh untuk melihat dashboard: npm run seed
const store = require("./store");

const FILTERS = ["Normal", "B&W", "Sepia", "Vintage", "Cool Blue"];
const DAY_MS = 24 * 60 * 60 * 1000;

let seed = 7; // generator deterministik agar hasilnya selalu sama
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const list = [];

for (let daysAgo = 9; daysAgo >= 0; daysAgo--) {
  const perDay = 1 + Math.floor(rand() * 4);

  for (let i = 0; i < perDay; i++) {
    const photoCount = rand() < 0.85 ? 3 : 2;

    list.push({
      id: list.length + 1,
      createdAt: new Date(Date.now() - daysAgo * DAY_MS - Math.floor(rand() * 8) * 3600 * 1000).toISOString(),
      photoCount,
      filters: Array.from({ length: photoCount }, () => FILTERS[Math.floor(rand() * FILTERS.length)]),
    });
  }
}

store.replaceAll(list);
console.log(`Data contoh dibuat: ${list.length} sesi.`);
