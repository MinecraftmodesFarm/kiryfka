import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { Server } from 'socket.io';
import { initDb, q, one, persistent } from './db.js';
import * as C from './core.js';
import { api } from './api.js';
import { admin } from './admin.js';
import { cleanupDemos } from './demo.js';
import { attachRealtime } from './realtime.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

async function seedAdmin() {
  const login = (process.env.ADMIN_LOGIN || 'hytern').toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return console.warn('ADMIN_PASSWORD не задан — администратор не создан');
  const hash = await bcrypt.hash(password, 10);
  let u = await one('SELECT * FROM users WHERE username=$1', [login]);
  if (!u) {
    u = await one("INSERT INTO users(nex_id,username,display_name,pass_hash,role,bio) VALUES($1,$2,$2,$3,'admin','Администратор NEXORA') RETURNING *",
      [C.newNexId(), login, hash]);
    await C.directChat(u.id, u.id);
  } else await q("UPDATE users SET role='admin', status='active', pass_hash=$1 WHERE id=$2", [hash, u.id]);
}

await initDb();
await seedAdmin();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  // защита от CSRF: изменяющие запросы принимаются только с заголовком приложения
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.path.startsWith('/api') && req.get('x-nexora') !== '1')
    return res.status(403).json({ error: 'Запрещено' });
  next();
});
app.get('/health', (req, res) => res.json({ ok: true, persistent }));

app.get('/file/:id', async (req, res, next) => {
  try {
    const u = await C.sessionUser(req.headers.cookie);
    if (!u) return res.sendStatus(401);
    const f = await one(`SELECT id,name,mime,size FROM files f WHERE id=$1 AND (owner_id=$2
      OR EXISTS(SELECT 1 FROM users WHERE avatar=f.id)
      OR EXISTS(SELECT 1 FROM messages x JOIN members m ON m.chat_id=x.chat_id AND m.user_id=$2 WHERE x.file_id=f.id))`,
      [req.params.id, u.id]);
    if (!f) return res.sendStatus(404);
    const data = Buffer.from((await one('SELECT data FROM files WHERE id=$1', [f.id])).data);
    // в браузере открываются только безопасные медиа, остальное — скачивание
    const inline = /^(image\/(png|jpe?g|webp|gif)|video\/(mp4|webm|quicktime)|audio\/[\w.+-]+)(;.*)?$/.test(f.mime);
    res.set({
      'Content-Type': inline ? f.mime : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'Cache-Control': 'private, max-age=86400', 'Accept-Ranges': 'bytes',
    });
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      if (start > end) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
      return res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`).end(data.subarray(start, end + 1));
    }
    res.end(data);
  } catch (e) { next(e); }
});

app.use('/api', express.json({ limit: '64kb', type: 'application/json' }), (req, res, next) => { req.body ||= {}; next(); });
app.use('/api/admin', admin);
app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Не найдено' }));
app.get('/admin', (req, res) => res.sendFile(path.join(root, 'admin.html')));
app.use(express.static(root));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status === 413 ? 'Файл слишком большой' : status >= 500 ? 'Ошибка сервера' : err.message });
});

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1e5,
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    try { cb(null, !origin || new URL(origin).host === req.headers.host); } catch { cb(null, false); }
  },
});
C.setIo(io);
attachRealtime(io);

setInterval(async () => {
  try {
    const expired = await q("UPDATE requests SET status='expired', resolved_at=now() WHERE status='pending' AND expires_at<now() RETURNING *");
    for (const r of expired) C.emit(r.user_id, 'request', r);
    await q('DELETE FROM sessions WHERE expires_at<now()');
    await cleanupDemos();
  } catch (e) { console.error(e.message); }
}, 5000).unref();

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`NEXORA: http://localhost:${port}  (база: ${persistent ? 'PostgreSQL' : 'встроенная'})`));
