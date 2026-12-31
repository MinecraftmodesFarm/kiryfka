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
import { attachRealtime } from './realtime.js';
import { serveFile } from './files.js';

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
// разовая очистка временных аккаунтов и ботов из прошлой версии
await q('DELETE FROM chats WHERE demo_owner IS NOT NULL OR id IN (SELECT m.chat_id FROM members m JOIN users u ON u.id=m.user_id WHERE u.demo OR u.is_bot)');
await q('DELETE FROM users WHERE demo OR is_bot');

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
process.on('unhandledRejection', e => console.error('unhandled', e));
app.get('/health', (req, res) => res.json({ ok: true, persistent }));

app.get('/file/:id', (req, res, next) => serveFile(req, res).catch(next));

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
  } catch (e) { console.error(e.message); }
}, 5000).unref();

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`NEXORA: http://localhost:${port}  (база: ${persistent ? 'PostgreSQL' : 'встроенная'})`));
