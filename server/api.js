import express from 'express';
import { usernameTaken } from './extras.js';
import { saveUpload } from './files.js';
import bcrypt from 'bcryptjs';
import { q, one } from './db.js';
import * as C from './core.js';

export const api = express.Router();
const { fail } = C;
const h = fn => (req, res, next) => fn(req, res).then(out => { if (!res.headersSent) res.json(out ?? { ok: true }); }).catch(next);
const str = (v, max, min = 0) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) fail(400, `Длина поля: от ${min} до ${max} символов`);
  return s;
};
const int = v => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 2e9) fail(400, 'Неверное число'); return n; };

const auth = h;
const user = fn => h(async (req, res) => {
  req.user = await C.sessionUser(req.headers.cookie);
  if (!req.user) fail(401, 'Требуется вход');
  return fn(req, res);
});
const active = fn => user(async (req, res) => {
  if (req.user.status === 'frozen') fail(403, 'Аккаунт заморожен: доступно только чтение');
  return fn(req, res);
});

// ---------- авторизация ----------
api.post('/register', auth(async (req, res) => {
  C.rateLimit('reg:' + req.ip, 10, 3600e3);
  if ((await one("SELECT value FROM app_settings WHERE key='registration'"))?.value === 'closed') fail(403, 'Регистрация временно закрыта');
  const username = str(req.body.username, 24, 3).toLowerCase();
  if (!/^[a-z0-9_]+$/.test(username)) fail(400, 'Логин: латиница, цифры и _');
  const password = req.body.password;
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) fail(400, 'Пароль: от 8 до 72 символов');
  if (await usernameTaken(username)) fail(409, 'Логин занят');
  const have = await canAddAccount(req);
  const name = str(req.body.name || username, 40, 1);
  const u = await one('INSERT INTO users(nex_id,username,login,display_name,pass_hash) VALUES($1,$2,$2,$3,$4) RETURNING *',
    [C.newNexId(), username, name, await bcrypt.hash(password, 10)]);
  await C.directChat(u.id, u.id);
  await C.createSession(res, u.id, 'user', have);
  return C.publicUser(u, u.id);
}));
async function canAddAccount(req, userId) {
  const have = await C.accounts(req.headers.cookie);
  const max = have.some(a => C.isPremium(a.user)) ? C.LIMITS.premium.accounts : C.LIMITS.free.accounts;
  if (have.length >= max && !have.some(a => a.user.id === userId)) fail(403, `На одном устройстве можно ${max} аккаунта(ов). В Premium — до 6.`);
  return have;
}

async function checkPassword(req) {
  C.rateLimit('login:' + req.ip, 30, 600e3);
  const username = String(req.body.username || '').trim().toLowerCase();
  C.rateLimit('login-u:' + username, 15, 600e3);
  // войти можно по логину регистрации или по текущему юзернейму
  let u = null;
  for (const c of await q('SELECT * FROM users WHERE login=$1 OR username=$1', [username]))
    if (await bcrypt.compare(String(req.body.password || ''), c.pass_hash)) { u = c; break; }
  if (!u) fail(401, 'Неверный логин или пароль');
  if (u.status === 'banned') fail(403, 'Аккаунт заблокирован администратором');
  return u;
}
api.post('/login', auth(async (req, res) => {
  const u = await checkPassword(req);
  await C.createSession(res, u.id, 'user', await canAddAccount(req, u.id));
  return C.publicUser(u, u.id);
}));
api.post('/logout', auth(async (req, res) => {
  const rest = (await C.accounts(req.headers.cookie)).filter(a => a.token !== C.cookies(req.headers.cookie).nx);
  await C.dropSession(req.headers.cookie);
  C.setAccounts(res, rest.map(a => a.token), rest[0]?.token);
  return { switched: !!rest.length };
}));
api.get('/accounts', auth(async req => (await C.accounts(req.headers.cookie)).map(a => ({
  ...C.publicUser(a.user), current: a.token === C.cookies(req.headers.cookie).nx,
}))));
api.post('/accounts/switch', auth(async (req, res) => {
  const list = await C.accounts(req.headers.cookie);
  const next = list.find(a => a.user.id === int(req.body.id)) || fail(404, 'Войдите в этот аккаунт заново');
  C.setAccounts(res, list.map(a => a.token), next.token);
}));

// ---------- профиль ----------
api.get('/me', user(async req => ({
  me: C.publicUser(req.user, req.user.id),
  config: {
    reactions: C.REACTIONS, premiumReactions: C.PREMIUM_REACTIONS, statusEmoji: C.STATUS_EMOJI, traits: C.TRAITS, gifts: C.GIFTS, premiumDays: C.PREMIUM_DAYS,
    starPacks: C.STAR_PACKS, limits: C.LIMITS, iceServers: iceServers(),
  },
})));
function iceServers() {
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) list.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER, credential: process.env.TURN_PASS });
  return list;
}
api.patch('/me', active(async req => {
  const u = req.user, b = req.body;
  const name = b.name !== undefined ? str(b.name, 40, 1) : u.display_name;
  const bio = b.bio !== undefined ? str(b.bio, C.limits(u).bio) : u.bio;
  let avatar = u.avatar;
  if (b.avatar !== undefined) {
    avatar = null;
    if (b.avatar) {
      const f = await one('SELECT id,mime,size FROM files WHERE id=$1 AND owner_id=$2', [String(b.avatar), u.id]);
      if (!f || !/^image\/(png|jpe?g|webp|gif)$/.test(f.mime) || f.size > 5e6) fail(400, 'Аватар: картинка до 5 МБ');
      if (f.mime === 'image/gif' && !C.isPremium(u)) fail(403, 'Анимированный аватар — только в Premium');
      avatar = f.id;
    }
  }
  let badge = u.badge, effect = u.effect, emoji = u.emoji, color = u.name_color;
  if (b.emoji !== undefined || b.nameColor !== undefined) {
    if (!C.isPremium(u)) fail(403, 'Доступно в Premium');
    if (b.emoji !== undefined) emoji = C.STATUS_EMOJI.includes(b.emoji) ? b.emoji : fail(400, 'Нет такого статуса');
    if (b.nameColor !== undefined) color = int(b.nameColor) < C.NAME_COLORS ? int(b.nameColor) : fail(400, 'Нет такого цвета');
  }
  if (b.badge !== undefined || b.effect !== undefined) {
    if (!C.isPremium(u)) fail(403, 'Доступно в Premium');
    if (b.badge !== undefined) badge = C.BADGES.includes(b.badge) ? b.badge : fail(400, 'Нет такого значка');
    if (b.effect !== undefined) effect = C.EFFECTS.includes(b.effect) ? b.effect : fail(400, 'Нет такого эффекта');
  }
  await q('UPDATE users SET display_name=$1,bio=$2,avatar=$3,badge=$4,effect=$5,emoji=$7,name_color=$8 WHERE id=$6', [name, bio, avatar, badge, effect, u.id, emoji, color]);
  await C.pushMe(u.id);
}));
api.post('/password', active(async req => {
  if (!(await bcrypt.compare(String(req.body.old || ''), req.user.pass_hash))) fail(403, 'Старый пароль неверный');
  const p = req.body.password;
  if (typeof p !== 'string' || p.length < 8 || p.length > 72) fail(400, 'Пароль: от 8 до 72 символов');
  await q('UPDATE users SET pass_hash=$1 WHERE id=$2', [await bcrypt.hash(p, 10), req.user.id]);
}));

// ---------- файлы ----------
api.post('/upload', active(async req => {
  C.rateLimit('up:' + req.user.id, 60, 600e3);
  return saveUpload(req, req.user);
}));

// ---------- люди и друзья ----------
api.get('/users/search', user(async req => {
  const s = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 30);
  if (s.length < 2) return [];
  const digits = s.replace(/[\s()-]/g, '');
  const rows = await q(`SELECT * FROM users WHERE (strpos(username,lower($1))>0 OR upper(nex_id)=upper($1) OR strpos(lower(display_name),lower($1))>0 OR number=$3)
    AND id<>$2 AND status<>'banned' LIMIT 40`, [s, req.user.id, digits.startsWith('+888') ? digits : '']);
  return rows.slice(0, 20).map(r => C.publicUser(r));
}));
async function reachable(req, id) {
  const other = await C.userById(int(id));
  if (!other || other.status === 'banned') fail(404, 'Пользователь не найден');
  return other;
}
api.get('/users/:id', user(async req => {
  const other = int(req.params.id) === req.user.id ? req.user : await reachable(req, req.params.id);
  const gifts = await q(`SELECT g.*, u.display_name AS from_name FROM gifts g LEFT JOIN users u ON u.id=g.sender_id
    WHERE owner_id=$1 ORDER BY g.pinned DESC, g.id DESC LIMIT 200`, [other.id]);
  const rel = await one('SELECT * FROM friends WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', [req.user.id, other.id]);
  const blocked = !!await one('SELECT 1 FROM blocks WHERE a=$1 AND b=$2', [req.user.id, other.id]);
  return {
    blocked,
    user: C.publicUser(other, req.user.id),
    relation: !rel ? 'none' : rel.status === 'accepted' ? 'friends' : rel.a === req.user.id ? 'outgoing' : 'incoming',
    gifts: gifts.map(g => ({ id: g.id, type: g.type, serial: g.serial, from: g.from_name, note: g.note, at: g.created_at, attrs: JSON.parse(g.attrs || '{}'), pinned: g.pinned, price: g.price })),
  };
}));
api.get('/friends', user(async req => {
  const rows = await q(`SELECT u.*, f.status AS fs, f.a FROM friends f
    JOIN users u ON u.id = CASE WHEN f.a=$1 THEN f.b ELSE f.a END WHERE f.a=$1 OR f.b=$1 ORDER BY u.display_name`, [req.user.id]);
  return rows.map(r => ({ user: C.publicUser(r), relation: r.fs === 'accepted' ? 'friends' : r.a === req.user.id ? 'outgoing' : 'incoming' }));
}));
api.post('/friends/:id', active(async req => {
  C.rateLimit('fr:' + req.user.id, 40, 600e3);
  const other = await reachable(req, req.params.id), me = req.user.id;
  if (other.id === me) fail(400, 'Это вы');
  if (await C.isBlocked(me, other.id)) fail(403, 'Пользователь в чёрном списке');
  const rel = await one('SELECT * FROM friends WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', [me, other.id]);
  if (!rel) await q('INSERT INTO friends(a,b,status) VALUES($1,$2,$3)', [me, other.id, 'pending']);
  else if (rel.b === me) await q("UPDATE friends SET status='accepted' WHERE a=$1 AND b=$2", [other.id, me]);
  C.emit([me, other.id], 'friends', { from: me, name: req.user.display_name, incoming: !rel });
}));
api.delete('/friends/:id', user(async req => {
  const id = int(req.params.id);
  await q('DELETE FROM friends WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', [req.user.id, id]);
  C.emit([req.user.id, id], 'friends', {});
}));

// ---------- чаты ----------
async function chatList(userId) {
  const rows = await q(`SELECT c.*, m.role, m.last_read, m.muted, m.pinned, m.archived,
      (SELECT count(*)::int FROM members x WHERE x.chat_id=c.id) AS count,
      (SELECT count(*)::int FROM messages x WHERE x.chat_id=c.id AND x.id>m.last_read AND x.deleted=false AND x.sender_id IS DISTINCT FROM $1) AS unread,
      (SELECT max(id) FROM messages x WHERE x.chat_id=c.id AND x.deleted=false) AS last_id
    FROM members m JOIN chats c ON c.id=m.chat_id WHERE m.user_id=$1`, [userId]);
  if (!rows.length) return [];
  const last = await C.hydrate(await q('SELECT * FROM messages WHERE id = ANY($1::bigint[])', [rows.map(r => Number(r.last_id || 0))]));
  const peers = await q(`SELECT u.*, m.chat_id, CASE WHEN u.hide_read AND u.premium_until>now() THEN 0 ELSE m.last_read END AS peer_read FROM members m JOIN users u ON u.id=m.user_id
    WHERE m.user_id<>$1 AND m.chat_id = ANY($2::int[])`, [userId, rows.map(r => r.id)]);
  return rows.map(c => {
    const p = c.type === 'direct' ? peers.find(x => x.chat_id === c.id) : null;
    const others = peers.filter(x => x.chat_id === c.id);
    return {
      id: c.id, type: c.type, about: c.about, handle: c.handle, role: c.role, count: c.count,
      title: c.type === 'direct' ? (p?.display_name || 'Удалённый аккаунт') : c.title,
      peer: c.type === 'direct' ? C.publicUser(p) : null,
      unread: c.unread, muted: c.muted, pinned: c.pinned, archived: c.archived,
      readUpTo: c.type === 'channel' ? 0 : Math.max(0, ...others.map(x => Number(x.peer_read))),
      last: last.find(l => l.chatId === c.id) || null, createdAt: c.created_at,
    };
  });
}
api.get('/chats', user(req => chatList(req.user.id)));
api.post('/chats/direct/:id', user(async req => {
  const id = int(req.params.id);
  if (id !== req.user.id) await reachable(req, id);
  return { id: await C.directChat(req.user.id, id) };
}));
api.post('/chats', active(async req => {
  const type = req.body.type === 'channel' ? 'channel' : 'group';
  const title = str(req.body.title, 60, 1), about = str(req.body.about || '', 200);
  let handle = String(req.body.handle || '').trim().toLowerCase().replace(/^@/, '') || null;
  if (handle && !/^[a-z0-9_]{3,30}$/.test(handle)) fail(400, 'Адрес: латиница, цифры и _ (3–30)');
  if (handle && await one('SELECT 1 FROM chats WHERE handle=$1', [handle])) fail(409, 'Адрес занят');
  const owned = await one("SELECT count(*)::int AS n FROM members m JOIN chats c ON c.id=m.chat_id WHERE m.user_id=$1 AND m.role='owner' AND c.type<>'saved'", [req.user.id]);
  if (owned.n >= C.limits(req.user).groups) fail(403, 'Достигнут лимит созданных групп и каналов');
  const c = await one('INSERT INTO chats(type,title,about,handle) VALUES($1,$2,$3,$4) RETURNING id',
    [type, title, about, handle]);
  await q("INSERT INTO members(chat_id,user_id,role) VALUES($1,$2,'owner')", [c.id, req.user.id]);
  await invite(req, c.id, req.body.members);
  await C.addMessage(c.id, null, { type: 'system', text: `${req.user.display_name}: ${type === 'channel' ? 'канал создан' : 'группа создана'}` });
  return { id: c.id };
}));
// приглашать можно только своих друзей
async function invite(req, chatId, list) {
  for (const raw of Array.isArray(list) ? list.slice(0, 100) : []) {
    const id = int(raw);
    const f = await one("SELECT 1 FROM friends WHERE status='accepted' AND ((a=$1 AND b=$2) OR (a=$2 AND b=$1))", [req.user.id, id]);
    if (f) await q('INSERT INTO members(chat_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [chatId, id]);
  }
  C.emit(await C.memberIds(chatId), 'chats');
}
const manager = m => (m.type === 'group' || m.type === 'channel') && (m.role === 'owner' || m.role === 'admin');
api.get('/chats/:id/members', user(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  if (m.type === 'channel' && !manager(m)) return [];
  const rows = await q('SELECT u.*, m.role AS mrole FROM members m JOIN users u ON u.id=m.user_id WHERE m.chat_id=$1 LIMIT 500', [m.chat_id]);
  return rows.map(r => ({ ...C.publicUser(r), role: r.mrole }));
}));
api.post('/chats/:id/members', active(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  if (!manager(m)) fail(403, 'Только администраторы чата');
  await invite(req, m.chat_id, req.body.members);
}));
api.patch('/chats/:id/members/:uid', active(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  if (m.role !== 'owner' || m.type === 'direct') fail(403, 'Только владелец');
  const role = req.body.role === 'admin' ? 'admin' : 'member';
  await q("UPDATE members SET role=$1 WHERE chat_id=$2 AND user_id=$3 AND role<>'owner'", [role, m.chat_id, int(req.params.uid)]);
  C.emit(await C.memberIds(m.chat_id), 'chats');
}));
api.delete('/chats/:id/members/:uid', user(async req => {
  const m = await C.membership(req.params.id, req.user.id), uid = int(req.params.uid);
  if (m.type === 'direct' || m.type === 'saved') fail(400, 'Из этого чата выйти нельзя');
  if (uid !== req.user.id && !manager(m)) fail(403, 'Только администраторы чата');
  const all = await C.memberIds(m.chat_id);
  if (uid === req.user.id && m.role === 'owner') await q('DELETE FROM chats WHERE id=$1', [m.chat_id]);
  else await q("DELETE FROM members WHERE chat_id=$1 AND user_id=$2 AND role<>'owner'", [m.chat_id, uid]);
  C.emit(all, 'chats');
}));
api.patch('/chats/:id/prefs', user(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  if (typeof req.body.archived === 'boolean') await q('UPDATE members SET archived=$1 WHERE chat_id=$2 AND user_id=$3', [req.body.archived, m.chat_id, req.user.id]);
  if (typeof req.body.muted === 'boolean') await q('UPDATE members SET muted=$1 WHERE chat_id=$2 AND user_id=$3', [req.body.muted, m.chat_id, req.user.id]);
  if (typeof req.body.pinned === 'boolean') {
    if (req.body.pinned) {
      const n = await one('SELECT count(*)::int AS n FROM members WHERE user_id=$1 AND pinned', [req.user.id]);
      if (n.n >= C.limits(req.user).pins) fail(403, 'Лимит закреплённых чатов. В Premium он выше.');
    }
    await q('UPDATE members SET pinned=$1 WHERE chat_id=$2 AND user_id=$3', [req.body.pinned, m.chat_id, req.user.id]);
  }
}));
api.get('/channels/search', user(async req => {
  const s = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 30);
  if (s.length < 2) return [];
  return q(`SELECT id,type,title,about,handle FROM chats WHERE handle IS NOT NULL
    AND (strpos(handle,lower($1))>0 OR strpos(lower(title),lower($1))>0) LIMIT 20`, [s]);
}));
api.post('/channels/:id/join', active(async req => {
  const c = await one('SELECT * FROM chats WHERE id=$1 AND handle IS NOT NULL', [int(req.params.id)]);
  if (!c) fail(404, 'Не найдено');
  await q('INSERT INTO members(chat_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [c.id, req.user.id]);
  C.emit(req.user.id, 'chats');
  return { id: c.id };
}));

// ---------- сообщения ----------
api.get('/chats/:id/messages', user(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  const before = Number(req.query.before) || 9e15, around = Number(req.query.around) || 0;
  const rows = around
    ? await q('SELECT * FROM messages WHERE chat_id=$1 AND deleted=false AND id>=$2 ORDER BY id LIMIT 300', [m.chat_id, around - 20])
    : (await q('SELECT * FROM messages WHERE chat_id=$1 AND deleted=false AND id<$2 ORDER BY id DESC LIMIT 60', [m.chat_id, before])).reverse();
  return C.hydrate(rows);
}));
api.get('/chats/:id/pinned', user(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  return C.hydrate(await q('SELECT * FROM messages WHERE chat_id=$1 AND pinned AND deleted=false ORDER BY id DESC LIMIT 50', [m.chat_id]));
}));
api.get('/search', user(async req => {
  const s = String(req.query.q || '').trim().slice(0, 100);
  if (s.length < 2) return [];
  const chat = Number(req.query.chat) || 0;
  return C.hydrate(await q(`SELECT x.* FROM messages x JOIN members m ON m.chat_id=x.chat_id AND m.user_id=$1
    WHERE x.deleted=false AND x.type<>'system' AND strpos(lower(x.text),lower($2))>0 AND ($3=0 OR x.chat_id=$3)
    ORDER BY x.id DESC LIMIT 50`, [req.user.id, s, chat]));
}));
async function canPost(req, chatId) {
  const m = await C.membership(chatId, req.user.id);
  await C.assertCanPost(m, req.user);
  return m;
}
api.post('/chats/:id/messages', active(async req => {
  C.rateLimit('msg:' + req.user.id, 120, 60e3);
  const m = await canPost(req, req.params.id), b = req.body;
  const text = str(b.text || '', 4000);
  let type = 'text', fileId = null, meta = null;
  if (b.fileId) {
    const f = await one('SELECT id,mime FROM files WHERE id=$1 AND owner_id=$2', [String(b.fileId), req.user.id]);
    if (!f) fail(400, 'Файл не найден');
    fileId = f.id;
    if (b.voice && f.mime.startsWith('audio/')) { type = 'voice'; meta = { duration: Math.min(3600, Number(b.duration) || 0) }; }
    else if (b.asFile) type = 'file';
    else type = /^image\/(png|jpe?g|webp|gif)$/.test(f.mime) ? 'image' : /^video\//.test(f.mime) ? 'video' : 'file';
  } else if (!text) fail(400, 'Пустое сообщение');
  let replyTo = null;
  if (b.replyTo) replyTo = (await one('SELECT id FROM messages WHERE id=$1 AND chat_id=$2', [int(b.replyTo), m.chat_id]))?.id ?? null;
  const msg = await C.addMessage(m.chat_id, req.user.id, { type, text, fileId, replyTo, meta, silent: b.silent === true });
  return msg;
}));
async function ownMessage(req) {
  const row = await one('SELECT * FROM messages WHERE id=$1 AND deleted=false', [int(req.params.id)]);
  if (!row) fail(404, 'Сообщение не найдено');
  const m = await C.membership(row.chat_id, req.user.id);
  return { row, m };
}
api.patch('/messages/:id', active(async req => {
  const { row } = await ownMessage(req);
  if (row.sender_id !== req.user.id || ['gift', 'call', 'system', 'poll'].includes(row.type)) fail(403, 'Нельзя редактировать');
  await canPost(req, row.chat_id);
  const text = str(req.body.text, 4000, row.file_id ? 0 : 1);
  await C.broadcastMessage(await one('UPDATE messages SET text=$1, edited_at=now() WHERE id=$2 RETURNING *', [text, row.id]), 'msg:update');
}));
api.delete('/messages/:id', active(async req => {
  const { row, m } = await ownMessage(req);
  if (row.sender_id !== req.user.id && !manager(m) && m.type !== 'direct') fail(403, 'Нельзя удалить');
  const upd = await one("UPDATE messages SET deleted=true, pinned=false, text='', file_id=NULL WHERE id=$1 RETURNING *", [row.id]);
  if (row.file_id) await q(`DELETE FROM files WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM messages WHERE file_id=$1)
    AND NOT EXISTS(SELECT 1 FROM users WHERE avatar=$1)`, [row.file_id]);
  await C.broadcastMessage(upd, 'msg:update');
}));
api.post('/messages/:id/react', active(async req => {
  const { row } = await ownMessage(req), emoji = String(req.body.emoji || '');
  const base = C.REACTIONS.includes(emoji), prem = C.PREMIUM_REACTIONS.includes(emoji);
  if (!base && !prem) fail(400, 'Нет такой реакции');
  if (prem && !C.isPremium(req.user)) fail(403, 'Эта реакция — в Premium');
  const mine = await q('SELECT emoji FROM reactions WHERE message_id=$1 AND user_id=$2', [row.id, req.user.id]);
  if (mine.some(r => r.emoji === emoji)) await q('DELETE FROM reactions WHERE message_id=$1 AND user_id=$2 AND emoji=$3', [row.id, req.user.id, emoji]);
  else {
    // сверх лимита (1, в Premium 3) самая лишняя реакция заменяется
    for (const extra of mine.slice(0, Math.max(0, mine.length - C.limits(req.user).reactions + 1)))
      await q('DELETE FROM reactions WHERE message_id=$1 AND user_id=$2 AND emoji=$3', [row.id, req.user.id, extra.emoji]);
    await q('INSERT INTO reactions VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [row.id, req.user.id, emoji]);
  }
  await C.broadcastMessage(row, 'msg:update');
}));
api.post('/messages/:id/pin', active(async req => {
  const { row, m } = await ownMessage(req);
  if ((m.type === 'group' || m.type === 'channel') && !manager(m)) fail(403, 'Закреплять могут администраторы чата');
  const upd = await one('UPDATE messages SET pinned = NOT pinned WHERE id=$1 RETURNING *', [row.id]);
  await C.broadcastMessage(upd, 'msg:update');
}));
api.post('/messages/:id/forward', active(async req => {
  const { row } = await ownMessage(req);
  if (['gift', 'call', 'system', 'poll'].includes(row.type)) fail(400, 'Это сообщение нельзя переслать');
  const target = await canPost(req, int(req.body.chatId));
  const sender = await C.userById(row.sender_id);
  await C.addMessage(target.chat_id, req.user.id, {
    type: row.type, text: row.text, fileId: row.file_id, meta: row.meta ? JSON.parse(row.meta) : null,
    forwardedFrom: row.forwarded_from || sender?.display_name || 'Удалённый аккаунт',
  });
}));

// ---------- Premium, Stars, подарки ----------
api.get('/requests', user(req => q('SELECT * FROM requests WHERE user_id=$1 ORDER BY id DESC LIMIT 20', [req.user.id])));
api.post('/requests', active(async req => {
  C.rateLimit('rq:' + req.user.id, 8, 600e3);
  const kind = req.body.kind === 'stars' ? 'stars' : 'premium', amount = int(req.body.amount);
  if (!(kind === 'stars' ? C.STAR_PACKS : C.PREMIUM_DAYS).includes(amount)) fail(400, 'Нет такого пакета');
  if (await one("SELECT 1 FROM requests WHERE user_id=$1 AND status='pending' AND expires_at>now()", [req.user.id])) fail(409, 'Запрос уже ожидает ответа');
  const r = await one("INSERT INTO requests(user_id,kind,amount,expires_at) VALUES($1,$2,$3,now() + interval '2 minutes') RETURNING *",
    [req.user.id, kind, amount]);
  const admins = await q("SELECT id FROM users WHERE role='admin'");
  C.emit(admins.map(a => a.id), 'admin:request', r);
  return r;
}));
api.get('/transactions', user(req => q('SELECT * FROM transactions WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [req.user.id])));
api.get('/gifts/stock', user(async () => Object.fromEntries((await q('SELECT * FROM gift_stock')).map(r => [r.type, r.minted]))));
api.post('/gifts/send', active(async req => {
  const gift = C.GIFTS.find(g => g.type === req.body.type) || fail(400, 'Нет такого подарка');
  const to = int(req.body.to) === req.user.id ? req.user : await reachable(req, req.body.to);
  if (to.id !== req.user.id &&
    !await one("SELECT 1 FROM friends WHERE status='accepted' AND ((a=$1 AND b=$2) OR (a=$2 AND b=$1))", [req.user.id, to.id]))
    fail(403, 'Подарки можно отправлять друзьям');
  const note = str(req.body.note || '', 140);
  await C.addStars(req.user.id, -gift.price, `Подарок «${gift.name}» → ${to.display_name}`);
  await q('INSERT INTO gift_stock(type) VALUES($1) ON CONFLICT DO NOTHING', [gift.type]);
  const stock = await one('UPDATE gift_stock SET minted=minted+1 WHERE type=$1 AND minted<$2 RETURNING minted', [gift.type, gift.supply]);
  if (!stock) { await C.addStars(req.user.id, gift.price, 'Возврат: тираж закончился'); fail(409, 'Тираж этого подарка закончился'); }
  const attrs = C.rollTraits();
  await q('INSERT INTO gifts(type,serial,owner_id,sender_id,note,attrs) VALUES($1,$2,$3,$4,$5,$6)', [gift.type, stock.minted, to.id, req.user.id, note, JSON.stringify(attrs)]);
  const chat = await C.directChat(req.user.id, to.id);
  await C.addMessage(chat, req.user.id, { type: 'gift', text: note, meta: { gift: gift.type, serial: stock.minted, attrs } });
  return { chatId: chat };
}));

// ---------- жалобы ----------
api.post('/reports', active(async req => {
  C.rateLimit('rep:' + req.user.id, 10, 3600e3);
  const reason = str(req.body.reason, 500, 3);
  let target, snapshot = '';
  if (req.body.messageId) {
    const row = await one('SELECT * FROM messages WHERE id=$1', [int(req.body.messageId)]);
    if (!row) fail(404, 'Сообщение не найдено');
    await C.membership(row.chat_id, req.user.id);
    target = row.sender_id;
    snapshot = row.text || `[${row.type}]`;
  } else target = (await reachable(req, req.body.userId)).id;
  await q('INSERT INTO reports(reporter_id,target_id,snapshot,reason) VALUES($1,$2,$3,$4)', [req.user.id, target, snapshot, reason]);
}));

export { checkPassword, h, int, str };
