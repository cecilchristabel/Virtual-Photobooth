const express = require("express");
const path = require("path");
const routes = require("./routes");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const app = express();

app.disable("x-powered-by");
app.use(require("./stickers"));
app.use(express.json({ limit: "2kb" })); // payload hanya metadata, jadi kecil

app.use("/api", routes);
app.use("/api", (_req, res) => res.status(404).json({ error: "Endpoint tidak ditemukan" }));

app.use(express.static(path.join(__dirname, "..", "public")));

app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed" || err.type === "entity.too.large") {
    return res.status(400).json({ error: "Body JSON tidak valid" });
  }

  console.error(err);
  res.status(500).json({ error: "Terjadi kesalahan pada server" });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Paper Snap berjalan di http://${HOST}:${server.address().port}`);
});
server.requestTimeout = 30_000;
