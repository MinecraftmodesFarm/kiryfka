// Общая логика: сессии, права, сериализация, доставка событий.
import crypto from 'node:crypto';
import { q, one } from './db.js';

export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
export const PREMIUM_REACTIONS = ['💜', '🚀', '💎', '👑', '🦄', '⚡', '🎉', '🤯'];
export const BADGES = ['', 'crown', 'gem', 'bolt', 'comet', 'flame'];
export const EFFECTS = ['', 'aurora', 'orbit', 'pulse'];
export const STATUS_EMOJI = ['', '😎', '🔥', '💜', '🚀', '🎮', '🎧', '💼', '📚', '🌙', '🎄', '👑', '💎', '⚡', '🍀', '🐱'];
export const NAME_COLORS = 8;
export const PREMIUM_DAYS = [7, 30, 90, 365];
export const STAR_PACKS = [100, 500, 1000, 5000];
export const GIFTS = [
  { type: 'coin', name: 'Монета NEXORA', rarity: 'common', price: 25, supply: 10000 },
  { type: 'candy', name: 'Карамельная трость', rarity: 'common', price: 25, supply: 10000 },
  { type: 'clover', name: 'Клевер удачи', rarity: 'common', price: 40, supply: 9000 },
  { type: 'heart', name: 'Сердце', rarity: 'common', price: 50, supply: 8000 },
  { type: 'bauble', name: 'Ёлочный шар', rarity: 'common', price: 50, supply: 8000 },
  { type: 'bell', name: 'Колокольчик', rarity: 'common', price: 75, supply: 7000 },
  { type: 'giftbox', name: 'Праздничная коробка', rarity: 'common', price: 80, supply: 7000 },
  { type: 'dice', name: 'Игральные кости', rarity: 'common', price: 100, supply: 6000 },
  { type: 'ring', name: 'Перстень', rarity: 'rare', price: 150, supply: 3000 },
  { type: 'tree', name: 'Новогодняя ёлка', rarity: 'rare', price: 175, supply: 3000 },
  { type: 'snowman', name: 'Снеговик', rarity: 'rare', price: 200, supply: 2500 },
  { type: 'cup', name: 'Кубок чемпиона', rarity: 'rare', price: 250, supply: 2000 },
  { type: 'key', name: 'Ключ от города', rarity: 'rare', price: 250, supply: 2000 },
  { type: 'medal', name: 'Орден почёта', rarity: 'rare', price: 300, supply: 2000 },
  { type: 'potion', name: 'Эликсир', rarity: 'rare', price: 350, supply: 1800 },
  { type: 'globe', name: 'Снежный шар', rarity: 'rare', price: 400, supply: 1500 },
  { type: 'lantern', name: 'Фонарь странника', rarity: 'rare', price: 400, supply: 1500 },
  { type: 'hourglass', name: 'Песочные часы', rarity: 'rare', price: 450, supply: 1500 },
  { type: 'star', name: 'Звезда', rarity: 'epic', price: 600, supply: 700 },
  { type: 'bolt', name: 'Молния', rarity: 'epic', price: 650, supply: 700 },
  { type: 'moon', name: 'Полумесяц', rarity: 'epic', price: 700, supply: 700 },
  { type: 'rocket', name: 'Ракета', rarity: 'epic', price: 750, supply: 600 },
  { type: 'planet', name: 'Планета Некс', rarity: 'epic', price: 800, supply: 600 },
  { type: 'shield', name: 'Щит хранителя', rarity: 'epic', price: 850, supply: 500 },
  { type: 'gem', name: 'Бриллиант', rarity: 'epic', price: 900, supply: 500 },
  { type: 'crystals', name: 'Друза кристаллов', rarity: 'epic', price: 1100, supply: 450 },
  { type: 'sword', name: 'Клинок чести', rarity: 'legendary', price: 1500, supply: 300 },
  { type: 'lamp', name: 'Лампа желаний', rarity: 'legendary', price: 1800, supply: 250 },
  { type: 'egg', name: 'Яйцо дракона', rarity: 'legendary', price: 2000, supply: 200 },
  { type: 'crown', name: 'Императорская корона', rarity: 'legendary', price: 2500, supply: 100 },
  { type: 'scepter', name: 'Скипетр NEXORA', rarity: 'legendary', price: 3500, supply: 50 },
];
// у каждого экземпляра свой набор характеристик; chance — в процентах
export const TRAITS = {
  metal: [['Золото', 38], ['Розовое золото', 25], ['Платина', 16], ['Чёрный хром', 6], ['Синяя сталь', 5], ['Медь', 10]],
  stone: [['Аметист', 28], ['Сапфир', 21], ['Рубин', 18], ['Изумруд', 14], ['Бриллиант', 4], ['Розовый кварц', 10], ['Оникс', 5]],
  backdrop: [['Графит', 22], ['Полночь', 19], ['Бордо', 14], ['Изумрудная ночь', 11], ['Аврора', 5], ['Океан', 11], ['Закат', 9], ['Снежная ночь', 7], ['Чистое золото', 2]],
};
export function rollTraits() {
  return Object.fromEntries(Object.entries(TRAITS).map(([key, list]) => {
    let n = crypto.randomInt(100), i = 0;
    while (n >= list[i][1]) n -= list[i++][1];
    return [key, i];
  }));
}
export const LIMITS = {
  free:    { file: 20 * 1024 * 1024, bio: 70,  pins: 5,  groups: 10, accounts: 3, reactions: 1 },
  premium: { file: 50 * 1024 * 1024, bio: 200, pins: 20, groups: 50, accounts: 6, reactions: 3 },
};

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };
export const isPremium = u => !!u.premium_until && new Date(u.premium_until) > new Date();
export const limits = u => isPremium(u) ? LIMITS.premium : LIMITS.free;

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const cookies = header => Object.fromEntries((header || '').split(';').map(c => c.trim().split('=')).filter(c => c[1]));

const tokens = header => (cookies(header).nxs || '').split('.').filter(Boolean);
const cookieOpts = (res, maxAge) => ({ httpOnly: true, sameSite: 'strict', secure: res.req.secure, maxAge, path: '/' });
export const tokenHash = header => sha(cookies(header).nx || '');
// список вошедших на этом устройстве аккаунтов
export async function accounts(header) {
  const list = [...new Set([...tokens(header), cookies(header).nx].filter(Boolean))].slice(-8);
  if (!list.length) return [];
  const rows = await q(`SELECT s.token_hash, u.* FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash = ANY($1::text[]) AND s.kind='user' AND s.expires_at>now() AND u.status<>'banned'`, [list.map(sha)]);
  const out = [];
  for (const token of list) {
    const user = rows.find(r => r.token_hash === sha(token));
    if (user && !out.some(a => a.user.id === user.id)) out.push({ token, user });
  }
  return out;
}
export function setAccounts(res, list, activeToken) {
  if (!list.length) { res.clearCookie('nx'); res.clearCookie('nxs'); return; }
  res.cookie('nx', activeToken, cookieOpts(res, 30 * 86400e3));
  res.cookie('nxs', list.join('.'), cookieOpts(res, 30 * 86400e3));
}
export async function createSession(res, userId, kind, existing = []) {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = kind === 'admin' ? 8 * 3600e3 : 30 * 86400e3;
  await q('INSERT INTO sessions(token_hash,user_id,kind,expires_at,ua) VALUES($1,$2,$3,$4,$5)',
    [sha(token), userId, kind, new Date(Date.now() + maxAge), String(res.req.get('user-agent') || '').slice(0, 200)]);
  if (kind === 'admin') res.cookie('nxa', token, cookieOpts(res, maxAge));
  else setAccounts(res, [...existing.filter(a => a.user.id !== userId).map(a => a.token), token], token);
}
export async function sessionUser(header, kind = 'user') {
  const token = cookies(header)[kind === 'admin' ? 'nxa' : 'nx'];
  if (!token) return null;
  const u = await one(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=$1 AND s.kind=$2 AND s.expires_at>now()`, [sha(token), kind]);
  if (!u || u.status === 'banned' || (kind === 'admin' && u.role !== 'admin')) return null;
  return u;
}
export const dropSession = (header, kind = 'user') => {
  const t = cookies(header)[kind === 'admin' ? 'nxa' : 'nx'];
  return t ? q('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]) : null;
};

// ---- realtime ----
let io;
export const online = new Map(); // userId -> число открытых вкладок
export const setIo = x => { io = x; };
export const room = id => 'u' + id;
export const emit = (userIds, event, data) => { for (const id of [].concat(userIds)) io?.to(room(id)).emit(event, data); };
export const kick = userId => io?.in(room(userId)).disconnectSockets(true);
export const memberIds = async chatId => (await q('SELECT user_id FROM members WHERE chat_id=$1', [chatId])).map(r => r.user_id);

export function publicUser(u, viewerId) {
  if (!u) return { id: 0, name: 'Удалённый аккаунт', username: '', deleted: true };
  const self = viewerId === u.id, hidden = u.privacy_seen === 'nobody' && !self, prem = isPremium(u);
  return {
    id: u.id, nexId: u.nex_id, username: u.username, name: u.display_name, bio: u.bio, avatar: u.avatar,
    number: u.number, verified: u.verified, admin: u.role === 'admin', premium: prem,
    badge: prem ? u.badge : '', effect: prem ? u.effect : '', emoji: prem ? u.emoji : '', nameColor: prem ? u.name_color : 0,
    online: !hidden && online.has(u.id), lastSeen: hidden ? null : u.last_seen, hiddenSeen: hidden,
    ...(self ? {
      stars: u.stars, premiumUntil: u.premium_until, frozen: u.status === 'frozen', limits: limits(u),
      privacy: { seen: u.privacy_seen, messages: u.privacy_msg, calls: u.privacy_calls, hideRead: u.hide_read },
    } : {}),
  };
}
export const areFriends = async (a, b) => !!await one("SELECT 1 FROM friends WHERE status='accepted' AND ((a=$1 AND b=$2) OR (a=$2 AND b=$1))", [a, b]);
export const isBlocked = async (a, b) => !!await one('SELECT 1 FROM blocks WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', [a, b]);
export async function assertCanPost(m, u) {
  if (m.type === 'channel' && !['owner', 'admin'].includes(m.role)) fail(403, 'Писать в канал могут только администраторы');
  if (m.type !== 'direct') return;
  const peer = await one('SELECT u.* FROM members m JOIN users u ON u.id=m.user_id WHERE m.chat_id=$1 AND m.user_id<>$2', [m.chat_id, u.id]);
  if (!peer) fail(403, 'Аккаунт собеседника удалён');
  if (await isBlocked(u.id, peer.id)) fail(403, 'Переписка недоступна: чёрный список');
  if (peer.privacy_msg === 'friends' && u.role !== 'admin' && !await areFriends(u.id, peer.id)) fail(403, 'Пользователь принимает сообщения только от друзей');
}
export async function deleteUser(id) {
  emit(id, 'logout', 'Аккаунт удалён');
  const chats = (await q('SELECT chat_id FROM members WHERE user_id=$1', [id])).map(r => r.chat_id);
  await q('DELETE FROM chats WHERE direct_key=$1', [`saved:${id}`]);
  await q('DELETE FROM users WHERE id=$1', [id]);
  await q('DELETE FROM files WHERE owner_id IS NULL AND NOT EXISTS(SELECT 1 FROM messages WHERE file_id=files.id)');
  kick(id);
  for (const c of chats) emit(await memberIds(c), 'chats');
}
export const userById = id => one('SELECT * FROM users WHERE id=$1', [id]);
export async function pushMe(userId) {
  const u = await userById(userId);
  if (u) emit(userId, 'me', publicUser(u, userId));
}

export async function membership(chatId, userId) {
  const m = await one(`SELECT m.*, c.type, c.title FROM members m JOIN chats c ON c.id=m.chat_id
    WHERE m.chat_id=$1 AND m.user_id=$2`, [Number(chatId) || 0, userId]);
  if (!m) fail(404, 'Чат не найден');
  return m;
}

export async function hydrate(rows) {
  if (!rows.length) return [];
  const ids = rows.map(r => Number(r.id));
  const reacts = await q('SELECT * FROM reactions WHERE message_id = ANY($1::bigint[])', [ids]);
  const fileIds = rows.map(r => r.file_id).filter(Boolean);
  const files = fileIds.length ? await q('SELECT id,name,mime,size FROM files WHERE id = ANY($1::text[])', [fileIds]) : [];
  const replyIds = rows.map(r => r.reply_to).filter(Boolean).map(Number);
  const replies = replyIds.length ? await q(`SELECT m.id,m.text,m.type,m.deleted,u.display_name FROM messages m
    LEFT JOIN users u ON u.id=m.sender_id WHERE m.id = ANY($1::bigint[])`, [replyIds]) : [];
  const votes = rows.some(r => r.type === 'poll') ? await q('SELECT * FROM votes WHERE message_id = ANY($1::bigint[])', [ids]) : [];
  const senderIds = [...new Set(rows.map(r => r.sender_id).filter(Boolean))];
  const senders = senderIds.length ? await q('SELECT * FROM users WHERE id = ANY($1::int[])', [senderIds]) : [];
  return rows.map(r => {
    const rp = replies.find(x => String(x.id) === String(r.reply_to));
    return {
      id: Number(r.id), chatId: r.chat_id, sender: publicUser(senders.find(s => s.id === r.sender_id)),
      type: r.type, text: r.deleted ? '' : r.text,
      file: files.find(f => f.id === r.file_id) || null,
      reply: rp ? { id: Number(rp.id), name: rp.display_name || 'Удалённый', text: rp.deleted ? 'Сообщение удалено' : (rp.text || rp.type) } : null,
      forwardedFrom: r.forwarded_from, meta: r.meta ? JSON.parse(r.meta) : null,
      pinned: r.pinned, deleted: r.deleted, at: r.created_at, edited: !!r.edited_at,
      silent: r.silent, votes: votes.filter(x => String(x.message_id) === String(r.id)).map(x => ({ userId: x.user_id, option: x.option })),
      reactions: reacts.filter(x => String(x.message_id) === String(r.id)).map(x => ({ userId: x.user_id, emoji: x.emoji })),
    };
  });
}

export async function broadcastMessage(row, event = 'msg:new') {
  const [msg] = await hydrate([row]);
  emit(await memberIds(row.chat_id), event, msg);
  return msg;
}

export async function addMessage(chatId, senderId, { type = 'text', text = '', fileId = null, replyTo = null, forwardedFrom = null, meta = null, silent = false }) {
  const row = await one(`INSERT INTO messages(chat_id,sender_id,type,text,file_id,reply_to,forwarded_from,meta,silent)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [chatId, senderId, type, text, fileId, replyTo, forwardedFrom, meta ? JSON.stringify(meta) : null, silent]);
  if (senderId) await q('UPDATE members SET last_read=$1 WHERE chat_id=$2 AND user_id=$3', [row.id, chatId, senderId]);
  return broadcastMessage(row);
}

export async function directChat(a, b) {
  if (a === b) {
    const key = `saved:${a}`;
    let c = await one('SELECT id FROM chats WHERE direct_key=$1', [key]);
    if (!c) {
      c = await one("INSERT INTO chats(type,title,direct_key) VALUES('saved','Избранное',$1) RETURNING id", [key]);
      await q("INSERT INTO members(chat_id,user_id,role) VALUES($1,$2,'owner')", [c.id, a]);
    }
    return c.id;
  }
  const key = [a, b].sort((x, y) => x - y).join(':');
  let c = await one('SELECT id FROM chats WHERE direct_key=$1', [key]);
  if (!c) {
    c = await one("INSERT INTO chats(type,direct_key) VALUES('direct',$1) ON CONFLICT (direct_key) DO UPDATE SET type='direct' RETURNING id", [key]);
    await q('INSERT INTO members(chat_id,user_id) VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING', [c.id, a, b]);
  }
  return c.id;
}

export const newNexId = () => 'NX-' + Array.from(crypto.randomBytes(8), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

export async function addStars(userId, amount, note) {
  const r = await one('UPDATE users SET stars=stars+$1 WHERE id=$2 AND stars+$1>=0 RETURNING stars', [amount, userId]);
  if (!r) fail(400, 'Недостаточно Stars');
  await q('INSERT INTO transactions(user_id,amount,note) VALUES($1,$2,$3)', [userId, amount, note]);
  await pushMe(userId);
}
export async function grantPremium(userId, days) {
  await q(`UPDATE users SET premium_until = GREATEST(COALESCE(premium_until, now()), now()) + ($1 * interval '1 day') WHERE id=$2`, [days, userId]);
  await pushMe(userId);
}

const buckets = new Map();
export function rateLimit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) buckets.set(key, b = { n: 0, reset: now + windowMs });
  if (++b.n > max) fail(429, 'Слишком часто. Подождите немного.');
}
setInterval(() => { for (const [k, b] of buckets) if (b.reset < Date.now()) buckets.delete(k); }, 600e3).unref();
