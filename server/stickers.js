'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const sharp = require('sharp');

const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'stickers.sqlite'));
db.exec(`PRAGMA journal_mode = WAL;
 CREATE TABLE IF NOT EXISTS stickers (
   id TEXT PRIMARY KEY, name TEXT NOT NULL, image BLOB NOT NULL,
   sha256 TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
 );`);
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_STICKERS = 200;
const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const allowedFormats = new Set(['png', 'jpeg', 'webp']);
const publicSticker = row => ({id: row.id, name: row.name,
  imageUrl: `/api/stickers/${row.id}/image`, createdAt: row.created_at});
function json(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}
function fail(status, message) { return Object.assign(new Error(message), {status}); }
async function readImage(req) {
  if (Number(req.headers['content-length']) > MAX_BYTES) {req.resume(); throw fail(413, 'Maximum upload is 2 MB.');}
  const parts = []; let total = 0;
  // Consume the request without retaining oversized data; cap memory usage.
  for await (const part of req) {
    total += part.length;
    if (total <= MAX_BYTES) parts.push(part);
  }
  if (total > MAX_BYTES) throw fail(413, 'Maximum upload is 2 MB.');
  if (!total) throw fail(400, 'Image is required.');
  return Buffer.concat(parts);
}
let activeUploads = 0;
module.exports = async function stickerRoutes(req, res, next) {
  if (!/^\/api\/stickers(?:\/|$)/.test(req.path)) return next();
  try {
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname;
    if (route === '/api/stickers' && req.method === 'GET') {
      const rows = db.prepare('SELECT id,name,created_at FROM stickers ORDER BY created_at DESC, id DESC').all();
      return json(res, 200, {stickers: rows.map(publicSticker), limit: MAX_STICKERS});
    }
    if (route === '/api/stickers' && req.method === 'POST') {
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw fail(403,'Same-origin uploads only.');
      if (req.headers['x-share-consent'] !== 'yes') throw fail(400,'Public sharing consent is required.');
      if (!allowedTypes.has((req.headers['content-type'] || '').split(';')[0].trim())) throw fail(415,'Use PNG, JPG or WEBP.');
      const name = (url.searchParams.get('name') || 'Community sticker').trim().slice(0,60) || 'Community sticker';
      if (activeUploads >= 4) throw fail(429,'Server is busy. Try again.');
      activeUploads++;
      try {
        const input = await readImage(req);
        let image;
        try {
          const opts = {limitInputPixels: 16_000_000, failOn:'error'};
          const info = await sharp(input, opts).metadata();
          if (!allowedFormats.has(info.format)) throw new Error('Unsupported image');
          // Re-encode to PNG, stripping metadata and scaling to a safe size.
          image = await sharp(input, opts).rotate().resize(512,512,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
        } catch { throw fail(400,'Invalid or oversized image.'); }
        const hash = createHash('sha256').update(image).digest('hex');
        const existing = db.prepare('SELECT id,name,created_at FROM stickers WHERE sha256=?').get(hash);
        if (existing) return json(res,200,{sticker:publicSticker(existing),duplicate:true});
        if (db.prepare('SELECT COUNT(*) AS n FROM stickers').get().n >= MAX_STICKERS) throw fail(409,'Shared library is full. Contact the administrator.');
        const row = {id:randomUUID(),name,created_at:new Date().toISOString()};
        db.prepare('INSERT INTO stickers(id,name,image,sha256,created_at) VALUES(?,?,?,?,?)').run(row.id,row.name,image,hash,row.created_at);
        return json(res,201,{sticker:publicSticker(row),duplicate:false});
      } finally { activeUploads--; }
    }
    const match = route.match(/^\/api\/stickers\/([a-f0-9-]{36})\/image$/);
    if (match && req.method === 'GET') {
      const row = db.prepare('SELECT image FROM stickers WHERE id=?').get(match[1]);
      if (!row) return json(res,404,{error:'Sticker not found.'});
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});
      return res.end(Buffer.from(row.image));
    }
    return json(res,404,{error:'Sticker API route not found.'});
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (!e.status) console.error(e);
    json(res,e.status || 500,{error:e.status ? e.message : 'Internal server error.'});
  }
};
