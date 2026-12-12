# Paper Snap V3 — Integrated Photobooth

Gabungan `scratch uas(2).zip` (landing page, Studio, Analytics, Express) dan `snap_club_shared_stickers(2).zip` (sticker editor dan shared sticker API). Satu server, satu port, tanpa kebutuhan server kedua.

## Menjalankan di Windows / VS Code

1. Ekstrak ZIP. Buka folder `PaperSnap_Integrated` di VS Code.
2. Gunakan Node.js **22.13 atau lebih baru** (`node -v`) dan npm.
3. Buka Terminal, jalankan `npm install`, lalu `npm start`.
4. Buka `http://localhost:3000` di Chrome/Edge dan izinkan kamera. Jika kamera tidak tersedia, gunakan Upload Photo(s).
5. Opsional: untuk tipografi asli di semua bagian, salin sendiri font dari folder `scratch uas/public/Aset/` pada ZIP sumber Anda ke `public/Aset/`: Blackadder ITC, PixelOperator, CoalhandLuke, Droid Serif, EDLavonia. Font biner tidak disertakan pada paket ini; logo Paper Snap sudah berupa PNG dan tersedia fallback. Google Fonts dan grafik Chart.js memakai CDN, sehingga grafik memerlukan koneksi internet.

Jangan membuka index.html langsung atau memakai Live Server untuk pengujian full-stack; API dilayani Express. `npm install` menghasilkan package-lock.json baru karena dependensi sharp ditambahkan.

## Flow

- Landing → Start (transisi tirai) → Studio. Pilih filter dan countdown, ambil tiga foto atau upload foto. Klik slot untuk memilih foto, ikon kaca pembesar untuk preview, dan × untuk mengosongkan slot tertentu sebelum retake/upload kembali. Satu upload mengganti slot terpilih; multi-upload mengisi slot kosong.
- Preview strip dibuat otomatis setelah ketiga slot terisi. Continue to Editing hanya aktif bila ketiga foto sudah tersedia dan proses capture/upload selesai.
- Editing: kamera dihentikan, canvas yang sama dipindahkan ke panel hasil di kiri, pengaturan warna/caption/tanggal dan sticker ada di kanan. Pilih sticker, klik/drag di strip atau gunakan dropdown Selected sticker. Zoom 8–65% lebar strip, Tilt −180° sampai 180°, Delete untuk sticker terpilih, Clear stickers untuk semuanya. Maksimal 30 sticker per strip. Download mengunduh PNG dari canvas yang juga dipakai sebagai preview.
- Back to photos mempertahankan foto dan sticker; Retake All menghapus foto dan sticker dan kembali ke capture. Exit Booth menghapus sesi foto di browser. Analytics tetap berada pada sidebar yang sama.
- 20 built-in stickers: 8 asli, 8 tambahan dari aset sumber, 4 SVG baru (heart, sparkles, bow, smiley). Community stickers dapat dipublikasikan melalui upload PNG/JPG/WEBP sampai 2 MB dengan persetujuan berbagi publik. Tidak perlu publikasi untuk memakai sticker bawaan. Library bersama berlaku bagi pengguna yang terhubung ke server yang sama.

## Struktur

- `public/index.html`: markup landing, capture, editing, Analytics.
- `public/css/editor.css`: layout baru, sticker palette, responsive CSS.
- `public/js/booth.js`: kamera, upload, filter, preview, retake, navigasi editing, sticker canvas, ekspor PNG.
- `public/js/sidebar.js`, `public/js/analytics.js`, `public/js/landing.js`: navigasi, analytics dan animasi sumber.
- `server/index.js`: satu Express server.
- `server/stickers.js`: shared sticker routes + SQLite + sharp; validasi MIME, ukuran, persetujuan, deduplikasi SHA-256, re-encode PNG, batas 200 sticker.
- `server/routes.js`, `server/store.js`: analytics dan penyimpanan metadata sesi. Data tiga sesi lama dari ZIP sumber dipertahankan.
- `tests/api.test.cjs`: pengujian backend dengan database sementara.

## API

| Method | Route | Fungsi |
|---|---|---|
| GET | /api/health | Health check |
| GET | /api/analytics/summary | KPI |
| GET | /api/analytics/daily | Tren harian |
| GET | /api/analytics/filters | Popularitas filter |
| GET | /api/sessions | Riwayat |
| POST | /api/sessions | Metadata 1–3 foto dan filter |
| GET | /api/stickers | Daftar sticker publik |
| POST | /api/stickers?name=... | Upload body biner image; header X-Share-Consent: yes |
| GET | /api/stickers/:id/image | PNG sticker |

Foto pengguna dan final photo strip tetap di browser; hanya metadata sesi dan sticker yang sengaja dipublikasikan dikirim ke backend. Analytics mencatat satu sesi ketika strip pertama selesai; perubahan/retake individual berikutnya tidak membuat sesi baru. Retake All memulai sesi baru. Library publik tidak memiliki autentikasi atau moderasi; proyek ini ditujukan untuk demo lokal, bukan deployment publik tanpa pengamanan tambahan. Default bind 127.0.0.1; gunakan HOST sesuai kebutuhan jika memang ingin diakses dari jaringan lain (kamera membutuhkan HTTPS kecuali localhost).

## Pengujian

Jalankan `npm test`. Backend telah diuji pada Node 22.16 dengan Express 4.22.3 dan sharp 0.34.1: health, static HTML, analytics, POST session, POST/GET sticker, PNG, validasi, deduplikasi dan persistensi setelah restart. JavaScript juga lolos node --check dan referensi HTML diperiksa. Browser otomatis pada lingkungan pengembangan memblokir navigasi localhost (ERR_BLOCKED_BY_ADMINISTRATOR), sehingga pengujian kamera, rendering visual, drag/slider dan unduhan nyata belum dapat dikonfirmasi secara end-to-end.

Checklist uji manual: Start → capture/upload 3 foto → preview dan hapus satu slot → isi lagi → Continue → pilih sticker → drag → zoom → rotate → delete → clear → pilih sticker lagi → download PNG dan buka hasilnya → Back to photos → Analytics → Retake All → Exit.
