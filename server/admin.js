// Админ-API. Каждый запрос проверяет отдельную админ-сессию и роль на сервере,
// каждое изменение пишется в журнал.
import express from 'express';
import { q, one, persistent } from './db.js';
import * as C from './core.js';
import { checkPassword, h, int } from './api.js';

export const admin = express.Router();
const { fail } = C;

admin.post('/login', h(async (req, res) => {
  const u = await checkPassword(req);
  if (u.role !== 'admin') fail(403, 'Нет прав администратора');
  await C.createSession(res, u.id, 'admin');
  await log(u, 'вход в панель', '', req.ip);
}));
admin.use((req, res, next) => {
  C.sessionUser(req.headers.cookie, 'admin').then(u => {
    if (!u) return next(new C.HttpError(401, 'Требуется вход администратора'));
    req.admin = u;
    next();
  }).catch(next);
});
const log = (a, action, target = '', details = '') =>
  q('INSERT INTO audit(admin,action,target,details) VALUES($1,$2,$3,$4)', [a.username, action, target, String(details)]);

admin.post('/logout', h(async (req, res) => { await C.dropSession(req.headers.cookie, 'admin'); res.clearCookie('nxa'); }));
admin.get('/stats', h(async () => {
  const s = await one(`SELECT
    (SELECT count(*)::int FROM users WHERE NOT is_bot AND NOT demo) AS users,
    (SELECT count(*)::int FROM users WHERE demo) AS demos,
    (SELECT count(*)::int FROM users WHERE premium_until>now() AND NOT demo AND NOT is_bot) AS premium,
    (SELECT count(*)::int FROM users WHERE status='banned') AS banned,
    (SELECT count(*)::int FROM messages) AS messages,
    (SELECT count(*)::int FROM requests WHERE status='pending' AND expires_at>now()) AS pending,
    (SELECT count(*)::int FROM reports WHERE status='open') AS reports`);
  return { ...s, online: C.online.size, persistent };
}));
const view = u => ({
  id: u.id, nexId: u.nex_id, username: u.username, name: u.display_name, bio: u.bio, role: u.role, status: u.status,
  premiumUntil: C.isPremium(u) ? u.premium_until : null, stars: u.stars, demo: u.demo, createdAt: u.created_at,
  lastSeen: u.last_seen, online: C.online.has(u.id),
});
admin.get('/users', h(async req => {
  const s = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 30);
  const rows = await q(`SELECT * FROM users WHERE NOT is_bot AND
    ($1='' OR strpos(username,lower($1))>0 OR strpos(upper(nex_id),upper($1))>0 OR id::text=$1)
    ORDER BY demo, id DESC LIMIT 500`, [s]);
  return rows.map(view);
}));
async function target(req) {
  const u = await C.userById(int(req.params.id));
  if (!u || u.is_bot) fail(404, 'Аккаунт не найден');
  return u;
}
admin.get('/users/:id', h(async req => {
  const u = await target(req);
  const counts = await one(`SELECT (SELECT count(*)::int FROM messages WHERE sender_id=$1) AS messages,
    (SELECT count(*)::int FROM friends WHERE (a=$1 OR b=$1) AND status='accepted') AS friends,
    (SELECT count(*)::int FROM gifts WHERE owner_id=$1) AS gifts,
    (SELECT count(*)::int FROM reports WHERE target_id=$1) AS reports`, [u.id]);
  const tx = await q('SELECT * FROM transactions WHERE user_id=$1 ORDER BY id DESC LIMIT 20', [u.id]);
  return { ...view(u), ...counts, transactions: tx };
}));
admin.post('/users/:id/:action', h(async req => {
  const u = await target(req), a = req.params.action, who = `@${u.username} (#${u.id})`;
  if (u.role === 'admin' && ['ban', 'freeze', 'delete'].includes(a)) fail(400, 'Администратора нельзя заблокировать или удалить');
  if (a === 'ban') {
    await q("UPDATE users SET status='banned' WHERE id=$1", [u.id]);
    await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    C.emit(u.id, 'logout', 'Аккаунт заблокирован администратором');
    setTimeout(() => C.kick(u.id), 300);
  } else if (a === 'unban' || a === 'unfreeze') {
    await q("UPDATE users SET status='active' WHERE id=$1", [u.id]);
    await C.pushMe(u.id);
  } else if (a === 'freeze') {
    await q("UPDATE users SET status='frozen' WHERE id=$1", [u.id]);
    await C.pushMe(u.id);
  } else if (a === 'delete') {
    C.emit(u.id, 'logout', 'Аккаунт удалён администратором');
    const chats = (await q('SELECT chat_id FROM members WHERE user_id=$1', [u.id])).map(r => r.chat_id);
    await q("DELETE FROM chats WHERE direct_key=$1", [`saved:${u.id}`]);
    await q('DELETE FROM users WHERE id=$1', [u.id]);
    await q('DELETE FROM files WHERE owner_id IS NULL AND NOT EXISTS(SELECT 1 FROM messages WHERE file_id=files.id)');
    C.kick(u.id);
    for (const c of chats) C.emit(await C.memberIds(c), 'chats');
  } else if (a === 'premium') {
    const days = int(req.body.days);
    if (!C.PREMIUM_DAYS.includes(days)) fail(400, 'Срок: 7, 30, 90 или 365');
    await C.grantPremium(u.id, days);
  } else if (a === 'unpremium') {
    await q("UPDATE users SET premium_until=NULL, badge='', effect='' WHERE id=$1", [u.id]);
    await C.pushMe(u.id);
  } else if (a === 'stars') {
    const n = Number(req.body.amount);
    if (!Number.isInteger(n) || !n || Math.abs(n) > 1e6) fail(400, 'Неверное количество');
    await C.addStars(u.id, n, n > 0 ? 'Начислено администратором' : 'Списано администратором');
  } else fail(404, 'Неизвестное действие');
  await log(req.admin, a, who, req.body.days || req.body.amount || '');
}));
admin.get('/requests', h(async () => q(`SELECT r.*, u.username, u.display_name FROM requests r JOIN users u ON u.id=r.user_id
  ORDER BY (r.status='pending') DESC, r.id DESC LIMIT 100`)));
admin.post('/requests/:id/:action', h(async req => {
  const action = { approve: 'approved', reject: 'rejected', grant: 'granted' }[req.params.action] || fail(404, 'Неизвестное действие');
  const r = await one("UPDATE requests SET status=$1, resolved_at=now() WHERE id=$2 AND status='pending' AND expires_at>now() RETURNING *",
    [action, int(req.params.id)]);
  if (!r) fail(409, 'Запрос уже обработан или истёк');
  if (action !== 'rejected') {
    if (r.kind === 'premium') await C.grantPremium(r.user_id, r.amount);
    else await C.addStars(r.user_id, r.amount, action === 'granted' ? 'Подарок администратора' : 'Покупка одобрена администратором');
  }
  C.emit(r.user_id, 'request', r);
  await log(req.admin, 'запрос: ' + action, `#${r.id} пользователь ${r.user_id}`, `${r.kind} ${r.amount}`);
}));
admin.get('/reports', h(async () => q(`SELECT r.*, a.username AS reporter, b.username AS target FROM reports r
  LEFT JOIN users a ON a.id=r.reporter_id LEFT JOIN users b ON b.id=r.target_id ORDER BY (r.status='open') DESC, r.id DESC LIMIT 200`)));
admin.post('/reports/:id/close', h(async req => {
  await q("UPDATE reports SET status='closed' WHERE id=$1", [int(req.params.id)]);
  await log(req.admin, 'жалоба закрыта', '#' + req.params.id);
}));
admin.get('/audit', h(async () => q('SELECT * FROM audit ORDER BY id DESC LIMIT 300')));
