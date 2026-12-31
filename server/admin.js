// Админ-API. Каждый запрос проверяет отдельную админ-сессию и роль на сервере,
// каждое изменение пишется в журнал.
import express from 'express';
import bcrypt from 'bcryptjs';
import { usernameTaken } from './extras.js';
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
    (SELECT count(*)::int FROM users) AS users,
    (SELECT count(*)::int FROM users WHERE premium_until>now()) AS premium,
    (SELECT count(*)::int FROM users WHERE status='banned') AS banned,
    (SELECT count(*)::int FROM messages) AS messages,
    (SELECT count(*)::int FROM requests WHERE status='pending' AND expires_at>now()) AS pending,
    (SELECT count(*)::int FROM reports WHERE status='open') AS reports`);
  const days = await q(`SELECT to_char(d,'DD.MM') AS day,
    (SELECT count(*)::int FROM users WHERE created_at::date=d::date) AS users,
    (SELECT count(*)::int FROM messages WHERE created_at::date=d::date) AS messages
    FROM generate_series(current_date - 6, current_date, interval '1 day') d ORDER BY d`);
  const storage = await one('SELECT COALESCE(SUM(size),0)::bigint AS bytes, count(*)::int AS files FROM files');
  const reg = await one("SELECT value FROM app_settings WHERE key='registration'");
  return { ...s, online: C.online.size, persistent, days, storage: { bytes: Number(storage.bytes), files: storage.files }, registrationOpen: reg?.value !== 'closed' };
}));
const view = u => ({
  number: u.number, verified: u.verified,
  id: u.id, nexId: u.nex_id, username: u.username, name: u.display_name, bio: u.bio, role: u.role, status: u.status,
  premiumUntil: C.isPremium(u) ? u.premium_until : null, stars: u.stars, createdAt: u.created_at,
  lastSeen: u.last_seen, online: C.online.has(u.id),
});
admin.get('/users', h(async req => {
  const s = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 30);
  const rows = await q(`SELECT * FROM users WHERE
    ($1='' OR strpos(username,lower($1))>0 OR strpos(upper(nex_id),upper($1))>0 OR id::text=$1 OR strpos(lower(display_name),lower($1))>0 OR strpos(number,$1)>0)
    ORDER BY id DESC LIMIT 500`, [s]);
  return rows.map(view);
}));
async function target(req) {
  const u = await C.userById(int(req.params.id));
  if (!u) fail(404, 'Аккаунт не найден');
  return u;
}
admin.get('/users/:id', h(async req => {
  const u = await target(req);
  const counts = await one(`SELECT (SELECT count(*)::int FROM messages WHERE sender_id=$1) AS messages,
    (SELECT count(*)::int FROM friends WHERE (a=$1 OR b=$1) AND status='accepted') AS friends,
    (SELECT count(*)::int FROM gifts WHERE owner_id=$1) AS gifts,
    (SELECT count(*)::int FROM reports WHERE target_id=$1) AS reports`, [u.id]);
  const tx = await q('SELECT * FROM transactions WHERE user_id=$1 ORDER BY id DESC LIMIT 20', [u.id]);
  const assets = await q('SELECT kind,value FROM assets WHERE owner_id=$1 ORDER BY id', [u.id]);
  return { ...view(u), ...counts, transactions: tx, assets };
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
    await C.deleteUser(u.id);
  } else if (a === 'password') {
    const p = String(req.body.password || '');
    if (p.length < 8 || p.length > 72) fail(400, 'Пароль: от 8 до 72 символов');
    if (u.role === 'admin') fail(400, 'Пароль админа задаётся в настройках сервера');
    await q('UPDATE users SET pass_hash=$1 WHERE id=$2', [await bcrypt.hash(p, 10), u.id]);
    await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    C.kick(u.id);
  } else if (a === 'logout') {
    await q("DELETE FROM sessions WHERE user_id=$1 AND kind='user'", [u.id]);
    C.emit(u.id, 'logout', 'Сеанс завершён администратором');
    setTimeout(() => C.kick(u.id), 300);
  } else if (a === 'verify') {
    await q('UPDATE users SET verified = NOT verified WHERE id=$1', [u.id]);
    await C.pushMe(u.id);
  } else if (a === 'rename') {
    const name = String(req.body.name || '').trim();
    if (!name || name.length > 40) fail(400, 'Имя: 1–40 символов');
    await q('UPDATE users SET display_name=$1 WHERE id=$2', [name, u.id]);
    await C.pushMe(u.id);
  } else if (a === 'username') {
    const name = String(req.body.value || '').trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(name)) fail(400, 'Юзернейм: латиница, цифры и _');
    if (await usernameTaken(name, u.id)) fail(409, 'Юзернейм занят');
    await q("INSERT INTO assets(kind,value,owner_id) VALUES('username',$1,$3),('username',$2,$3) ON CONFLICT DO NOTHING", [u.username, name, u.id]);
    await q('UPDATE users SET username=$1 WHERE id=$2', [name, u.id]);
    await C.pushMe(u.id);
  } else if (a === 'number') {
    const digits = String(req.body.digits || '').replace(/\D/g, '');
    if (!/^\d{3,8}$/.test(digits)) fail(400, 'От 3 до 8 цифр после +888');
    const ok = await one("INSERT INTO assets(kind,value,owner_id) VALUES('number',$1,$2) ON CONFLICT DO NOTHING RETURNING id", ['+888' + digits, u.id]);
    if (!ok) fail(409, 'Номер занят');
    await q('UPDATE users SET number=$1 WHERE id=$2', ['+888' + digits, u.id]);
    await C.pushMe(u.id);
  } else if (a === 'gift') {
    const gift = C.GIFTS.find(g => g.type === req.body.type) || fail(400, 'Нет такого подарка');
    await q('INSERT INTO gift_stock(type) VALUES($1) ON CONFLICT DO NOTHING', [gift.type]);
    const stock = await one('UPDATE gift_stock SET minted=minted+1 WHERE type=$1 AND minted<$2 RETURNING minted', [gift.type, gift.supply]);
    if (!stock) fail(409, 'Тираж закончился');
    const attrs = C.rollTraits();
    await q("INSERT INTO gifts(type,serial,owner_id,sender_id,note,attrs) VALUES($1,$2,$3,$4,'От администрации',$5)", [gift.type, stock.minted, u.id, req.admin.id, JSON.stringify(attrs)]);
    if (u.id !== req.admin.id) await C.addMessage(await C.directChat(req.admin.id, u.id), req.admin.id, { type: 'gift', meta: { gift: gift.type, serial: stock.minted, attrs } });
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
  await log(req.admin, a, who, req.body.days || req.body.amount || req.body.value || req.body.digits || req.body.type || req.body.name || '');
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

admin.get('/gifts', h(async () => C.GIFTS));
admin.post('/broadcast', h(async req => {
  const text = String(req.body.text || '').trim();
  if (!text || text.length > 4000) fail(400, 'Введите текст объявления');
  let c = await one("SELECT id FROM chats WHERE handle='nexora'");
  c ||= await one("INSERT INTO chats(type,title,about,handle) VALUES('channel','NEXORA','Официальные объявления','nexora') RETURNING id");
  await q(`INSERT INTO members(chat_id,user_id,role) SELECT $1,id,CASE WHEN role='admin' THEN 'owner' ELSE 'member' END FROM users ON CONFLICT DO NOTHING`, [c.id]);
  C.emit(await C.memberIds(c.id), 'chats');
  await C.addMessage(c.id, req.admin.id, { text });
  await log(req.admin, 'объявление всем', '', text.slice(0, 100));
}));
admin.get('/chats', h(async () => q(`SELECT c.id,c.type,c.title,c.handle,c.created_at,
  (SELECT count(*)::int FROM members WHERE chat_id=c.id) AS members,
  (SELECT count(*)::int FROM messages WHERE chat_id=c.id) AS messages
  FROM chats c WHERE c.type IN ('group','channel') ORDER BY c.id DESC LIMIT 300`)));
admin.post('/chats/:id/delete', h(async req => {
  const id = int(req.params.id);
  const c = await one("SELECT * FROM chats WHERE id=$1 AND type IN ('group','channel')", [id]);
  if (!c) fail(404, 'Чат не найден');
  const ids = await C.memberIds(id);
  await q('DELETE FROM chats WHERE id=$1', [id]);
  C.emit(ids, 'chats');
  await log(req.admin, 'чат удалён', c.title);
}));
admin.post('/registration', h(async req => {
  const value = req.body.open ? 'open' : 'closed';
  await q("INSERT INTO app_settings VALUES('registration',$1) ON CONFLICT (key) DO UPDATE SET value=$1", [value]);
  await log(req.admin, 'регистрация', '', value);
}));
