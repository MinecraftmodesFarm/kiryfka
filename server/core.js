// Общая логика: сессии, права, сериализация, доставка событий.
import crypto from 'node:crypto';
import { q, one } from './db.js';

export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
export const PREMIUM_REACTIONS = ['💜', '🚀', '💎', '👑', '🦄', '⚡', '🎉', '🤯'];
export const BADGES = ['', 'crown', 'gem', 'bolt', 'comet', 'flame'];
export const EFFECTS = ['', 'aurora', 'orbit', 'pulse'];
export const PREMIUM_DAYS = [7, 30, 90, 365];
export const STAR_PACKS = [100, 500, 1000, 5000];
export const GIFTS = [
  { type: 'spark',   name: 'Искра',           rarity: 'common',    price: 25,   supply: 10000 },
  { type: 'cube',    name: 'Неокуб',          rarity: 'common',    price: 50,   supply: 8000 },
  { type: 'planet',  name: 'Планета Некс',    rarity: 'rare',      price: 150,  supply: 3000 },
  { type: 'crystal', name: 'Аметист',         rarity: 'rare',      price: 250,  supply: 2000 },
  { type: 'jelly',   name: 'Звёздная медуза', rarity: 'epic',      price: 600,  supply: 700 },
  { type: 'phoenix', name: 'Феникс',          rarity: 'epic',      price: 900,  supply: 500 },
  { type: 'crown',   name: 'Корона NEXORA',   rarity: 'legendary', price: 2500, supply: 100 },
];
export const LIMITS = {
  free:    { file: 10 * 1024 * 1024, bio: 70,  pins: 5,  groups: 10 },
  premium: { file: 50 * 1024 * 1024, bio: 200, pins: 20, groups: 50 },
};

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };
export const isPremium = u => !!u.premium_until && new Date(u.premium_until) > new Date();
export const limits = u => isPremium(u) ? LIMITS.premium : LIMITS.free;

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const cookies = header => Object.fromEntries((header || '').split(';').map(c => c.trim().split('=')).filter(c => c[1]));

export async function createSession(res, userId, kind) {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = kind === 'admin' ? 8 * 3600e3 : 30 * 86400e3;
  await q('INSERT INTO sessions VALUES($1,$2,$3,$4)', [sha(token), userId, kind, new Date(Date.now() + maxAge)]);
  res.cookie(kind === 'admin' ? 'nxa' : 'nx', token, {
    httpOnly: true, sameSite: 'strict', secure: res.req.secure, maxAge, path: '/',
  });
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
  return {
    id: u.id, nexId: u.nex_id, username: u.username, name: u.display_name, bio: u.bio, avatar: u.avatar,
    admin: u.role === 'admin', premium: isPremium(u), badge: isPremium(u) ? u.badge : '',
    effect: isPremium(u) ? u.effect : '', bot: u.is_bot,
    online: u.is_bot || online.has(u.id), lastSeen: u.last_seen,
    ...(viewerId === u.id ? {
      stars: u.stars, premiumUntil: u.premium_until, demo: u.demo,
      frozen: u.status === 'frozen', limits: limits(u),
    } : {}),
  };
}
export const userById = id => one('SELECT * FROM users WHERE id=$1', [id]);
export async function pushMe(userId) {
  const u = await userById(userId);
  if (u) emit(userId, 'me', publicUser(u, userId));
}

export async function membership(chatId, userId) {
  const m = await one(`SELECT m.*, c.type, c.title, c.demo_owner FROM members m JOIN chats c ON c.id=m.chat_id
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
      reactions: reacts.filter(x => String(x.message_id) === String(r.id)).map(x => ({ userId: x.user_id, emoji: x.emoji })),
    };
  });
}

export async function broadcastMessage(row, event = 'msg:new') {
  const [msg] = await hydrate([row]);
  emit(await memberIds(row.chat_id), event, msg);
  return msg;
}

export async function addMessage(chatId, senderId, { type = 'text', text = '', fileId = null, replyTo = null, forwardedFrom = null, meta = null }) {
  const row = await one(`INSERT INTO messages(chat_id,sender_id,type,text,file_id,reply_to,forwarded_from,meta)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [chatId, senderId, type, text, fileId, replyTo, forwardedFrom, meta ? JSON.stringify(meta) : null]);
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
