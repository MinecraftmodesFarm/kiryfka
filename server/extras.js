// Аккаунты, юзы и номера +888, подарки, приватность, чёрный список, сеансы, отложенные сообщения, опросы.
import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { q, one } from './db.js';
import * as C from './core.js';

export const extras = express.Router();
const { fail } = C;
const h = fn => (req, res, next) => fn(req, res).then(out => { if (!res.headersSent) res.json(out ?? { ok: true }); }).catch(next);
const user = fn => h(async (req, res) => {
  req.user = await C.sessionUser(req.headers.cookie);
  if (!req.user) fail(401, 'Требуется вход');
  return fn(req, res);
});
const active = fn => user(async (req, res) => {
  if (req.user.status === 'frozen') fail(403, 'Аккаунт заморожен: доступно только чтение');
  return fn(req, res);
});
const int = v => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 2e9) fail(400, 'Неверное число'); return n; };

export const PRICES = { username: 100, numberRandom: 1000, numberCustom: 5000 };
const RESERVED = ['admin', 'administrator', 'nexora', 'support', 'system', (process.env.ADMIN_LOGIN || 'hytern').toLowerCase()];

export async function usernameTaken(name, myId = 0) {
  if (RESERVED.includes(name)) return true;
  return !!await one(`SELECT 1 FROM users WHERE (username=$1 OR login=$1) AND id<>$2
    UNION SELECT 1 FROM assets WHERE kind='username' AND value=$1 AND owner_id<>$2`, [name, myId]);
}
export const findByHandle = text => {
  const s = String(text || '').trim().replace(/^@/, '');
  const digits = s.replace(/[\s()-]/g, '');
  return one(`SELECT * FROM users WHERE username=lower($1) OR upper(nex_id)=upper($1) OR number=$2`, [s, digits.startsWith('+888') ? digits : '']);
};
const fmt = v => v.replace(/^\+888/, '+888 ');

// ---------- юзы и номера ----------
extras.get('/assets', user(async req => ({
  prices: PRICES, username: req.user.username, number: req.user.number,
  list: await q('SELECT id,kind,value FROM assets WHERE owner_id=$1 ORDER BY id', [req.user.id]),
})));
const ownMain = u => q("INSERT INTO assets(kind,value,owner_id) VALUES('username',$1,$2) ON CONFLICT DO NOTHING", [u.username, u.id]);

extras.post('/username', active(async req => {
  const name = String(req.body.value || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z][a-z0-9_]{3,23}$/.test(name)) fail(400, 'Юзернейм: 4–24 символа, латиница, цифры и _, начинается с буквы');
  if (name === req.user.username) fail(400, 'Это ваш текущий юзернейм');
  if (await usernameTaken(name, req.user.id)) fail(409, 'Юзернейм занят');
  if (await one("SELECT 1 FROM assets WHERE kind='username' AND value=$1 AND owner_id=$2", [name, req.user.id])) fail(409, 'Он уже в вашей коллекции — просто выберите его');
  await C.addStars(req.user.id, -PRICES.username, `Юзернейм @${name}`);
  await ownMain(req.user);
  const got = await one("INSERT INTO assets(kind,value,owner_id) VALUES('username',$1,$2) ON CONFLICT DO NOTHING RETURNING id", [name, req.user.id]);
  if (!got) { await C.addStars(req.user.id, PRICES.username, 'Возврат: юзернейм заняли'); fail(409, 'Юзернейм занят'); }
  await q('UPDATE users SET username=$1 WHERE id=$2', [name, req.user.id]);
  await C.pushMe(req.user.id);
}));

extras.post('/numbers', active(async req => {
  const custom = String(req.body.digits || '').replace(/\D/g, '');
  if (req.body.digits && !/^\d{4,8}$/.test(custom)) fail(400, 'Введите от 4 до 8 цифр после +888');
  const price = custom ? PRICES.numberCustom : PRICES.numberRandom;
  const taken = v => one("SELECT 1 FROM assets WHERE kind='number' AND value=$1", [v]);
  let value = '+888' + custom;
  if (custom) { if (await taken(value)) fail(409, 'Этот номер уже занят'); }
  else do value = '+888' + String(crypto.randomInt(10000000, 100000000)); while (await taken(value));
  await C.addStars(req.user.id, -price, `Номер ${fmt(value)}`);
  const got = await one("INSERT INTO assets(kind,value,owner_id) VALUES('number',$1,$2) ON CONFLICT DO NOTHING RETURNING id", [value, req.user.id]);
  if (!got) { await C.addStars(req.user.id, price, 'Возврат: номер заняли'); fail(409, 'Этот номер уже занят'); }
  if (!req.user.number) await q('UPDATE users SET number=$1 WHERE id=$2', [value, req.user.id]);
  await C.pushMe(req.user.id);
  return { value };
}));

const myAsset = async req => await one('SELECT * FROM assets WHERE id=$1 AND owner_id=$2', [int(req.params.id), req.user.id]) || fail(404, 'Не найдено');
extras.post('/assets/:id/use', active(async req => {
  const a = await myAsset(req);
  if (a.kind === 'username') { await ownMain(req.user); await q('UPDATE users SET username=$1 WHERE id=$2', [a.value, req.user.id]); }
  else await q('UPDATE users SET number = CASE WHEN number=$1 THEN NULL ELSE $1 END WHERE id=$2', [a.value, req.user.id]);
  await C.pushMe(req.user.id);
}));
extras.post('/assets/:id/transfer', active(async req => {
  C.rateLimit('tr:' + req.user.id, 20, 600e3);
  const a = await myAsset(req);
  const to = await findByHandle(req.body.to);
  if (!to || to.status === 'banned') fail(404, 'Получатель не найден');
  if (to.id === req.user.id) fail(400, 'Это вы');
  if (a.kind === 'username' && a.value === req.user.username) fail(400, 'Сначала выберите другой юзернейм активным');
  await q('UPDATE assets SET owner_id=$1 WHERE id=$2 AND owner_id=$3', [to.id, a.id, req.user.id]);
  if (a.kind === 'number') await q('UPDATE users SET number=NULL WHERE id=$1 AND number=$2', [req.user.id, a.value]);
  const label = a.kind === 'number' ? fmt(a.value) : '@' + a.value;
  const chat = await C.directChat(req.user.id, to.id);
  await C.addMessage(chat, req.user.id, { type: 'system', text: `${req.user.display_name} передал(а) ${label} → ${to.display_name}` });
  C.emit([req.user.id, to.id], 'chats');
  await C.pushMe(req.user.id);
}));

// ---------- подарки ----------
const myGift = async req => await one('SELECT * FROM gifts WHERE id=$1 AND owner_id=$2', [int(req.params.id), req.user.id]) || fail(404, 'Подарок не найден');
extras.post('/gifts/:id/transfer', active(async req => {
  const g = await myGift(req);
  const to = await C.userById(int(req.body.to));
  if (!to || to.id === req.user.id || to.status === 'banned') fail(404, 'Получатель не найден');
  if (!await C.areFriends(req.user.id, to.id)) fail(403, 'Передавать подарки можно друзьям');
  await q('UPDATE gifts SET owner_id=$1, sender_id=$2, pinned=false, price=NULL WHERE id=$3', [to.id, req.user.id, g.id]);
  const chat = await C.directChat(req.user.id, to.id);
  await C.addMessage(chat, req.user.id, { type: 'gift', meta: { gift: g.type, serial: g.serial, attrs: JSON.parse(g.attrs || '{}') } });
  return { chatId: chat };
}));
extras.post('/gifts/:id/convert', active(async req => {
  const g = await myGift(req);
  const def = C.GIFTS.find(x => x.type === g.type) || fail(404, 'Подарок не найден');
  const gone = await one('DELETE FROM gifts WHERE id=$1 AND owner_id=$2 RETURNING id', [g.id, req.user.id]);
  if (!gone) fail(409, 'Уже обменян');
  await C.addStars(req.user.id, Math.floor(def.price * .7), `Обмен подарка «${def.name}» №${g.serial}`);
}));
extras.post('/gifts/:id/pin', user(async req => {
  const g = await myGift(req);
  await q('UPDATE gifts SET pinned = NOT pinned WHERE id=$1', [g.id]);
}));

// ---------- рынок подарков ----------
const FEE = 0.05;
extras.post('/gifts/:id/sell', active(async req => {
  const g = await myGift(req);
  const price = req.body.price === null ? null : int(req.body.price);
  if (price !== null && (price < 10 || price > 1000000)) fail(400, 'Цена: от 10 до 1 000 000 Stars');
  await q('UPDATE gifts SET price=$1 WHERE id=$2 AND owner_id=$3', [price, g.id, req.user.id]);
}));
extras.get('/market', user(async req => (await q(`SELECT g.*, u.display_name AS seller FROM gifts g JOIN users u ON u.id=g.owner_id
  WHERE g.price IS NOT NULL AND u.status<>'banned' ORDER BY g.price, g.id LIMIT 200`))
  .map(g => ({ id: g.id, type: g.type, serial: g.serial, attrs: JSON.parse(g.attrs || '{}'), price: g.price, seller: g.seller, mine: g.owner_id === req.user.id, at: g.created_at }))));
extras.post('/gifts/:id/buy', active(async req => {
  const id = int(req.params.id), price = int(req.body.price);
  const g = await one('SELECT * FROM gifts WHERE id=$1 AND price=$2', [id, price]) || fail(409, 'Подарок уже продан или цена изменилась');
  if (g.owner_id === req.user.id) fail(400, 'Это ваш подарок');
  const def = C.GIFTS.find(x => x.type === g.type) || fail(404, 'Подарок не найден');
  await C.addStars(req.user.id, -price, `Покупка на рынке: ${def.name} №${g.serial}`);
  const moved = await one('UPDATE gifts SET owner_id=$1, sender_id=$2, price=NULL, pinned=false, note=\'\' WHERE id=$3 AND owner_id=$2 AND price=$4 RETURNING id',
    [req.user.id, g.owner_id, id, price]);
  if (!moved) { await C.addStars(req.user.id, price, 'Возврат: подарок уже продан'); fail(409, 'Подарок уже продан'); }
  await C.addStars(g.owner_id, price - Math.ceil(price * FEE), `Продажа: ${def.name} №${g.serial}`);
}));

// ---------- приватность, чёрный список, сеансы, удаление ----------
extras.patch('/privacy', user(async req => {
  const u = req.user, b = req.body;
  const pick = (v, list, cur) => v === undefined ? cur : list.includes(v) ? v : fail(400, 'Неверное значение');
  if (b.hideRead && !C.isPremium(u)) fail(403, 'Доступно в Premium');
  await q('UPDATE users SET privacy_seen=$1, privacy_msg=$2, privacy_calls=$3, hide_read=$4 WHERE id=$5', [
    pick(b.seen, ['everyone', 'nobody'], u.privacy_seen), pick(b.messages, ['everyone', 'friends'], u.privacy_msg),
    pick(b.calls, ['friends', 'nobody'], u.privacy_calls), typeof b.hideRead === 'boolean' ? b.hideRead : u.hide_read, u.id]);
  await C.pushMe(u.id);
}));
extras.get('/blocks', user(async req => (await q('SELECT u.* FROM blocks b JOIN users u ON u.id=b.b WHERE b.a=$1', [req.user.id])).map(u => C.publicUser(u))));
extras.post('/block/:id', user(async req => {
  const id = int(req.params.id);
  if (id === req.user.id || !await C.userById(id)) fail(400, 'Нельзя заблокировать');
  await q('INSERT INTO blocks(a,b) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, id]);
  await q('DELETE FROM friends WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', [req.user.id, id]);
  C.emit([req.user.id, id], 'friends', {});
}));
extras.delete('/block/:id', user(async req => { await q('DELETE FROM blocks WHERE a=$1 AND b=$2', [req.user.id, int(req.params.id)]); }));

extras.get('/sessions', user(async req => {
  const mine = C.tokenHash(req.headers.cookie);
  const rows = await q("SELECT token_hash,ua,created_at FROM sessions WHERE user_id=$1 AND kind='user' AND expires_at>now() ORDER BY created_at DESC", [req.user.id]);
  return rows.map(r => ({ ua: r.ua, at: r.created_at, current: r.token_hash === mine }));
}));
extras.delete('/sessions', user(async req => {
  await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [req.user.id, C.tokenHash(req.headers.cookie)]);
  C.kick(req.user.id); // остальные устройства отключатся, текущее переподключится
}));
extras.post('/delete-account', user(async req => {
  if (req.user.role === 'admin') fail(400, 'Администратора удалить нельзя');
  if (!await bcrypt.compare(String(req.body.password || ''), req.user.pass_hash)) fail(403, 'Неверный пароль');
  await C.deleteUser(req.user.id);
}));

// ---------- отложенные сообщения и опросы ----------
const canPost = async (req, chatId) => {
  const m = await C.membership(chatId, req.user.id);
  await C.assertCanPost(m, req.user);
  return m;
};
extras.post('/chats/:id/schedule', active(async req => {
  const m = await canPost(req, req.params.id);
  const text = String(req.body.text || '').trim(), at = new Date(req.body.at);
  if (!text || text.length > 4000) fail(400, 'Пустое или слишком длинное сообщение');
  if (!(at > Date.now() + 5000 && at < Date.now() + 366 * 864e5)) fail(400, 'Выберите время в будущем');
  const n = await one('SELECT count(*)::int AS n FROM scheduled WHERE user_id=$1', [req.user.id]);
  if (n.n >= (C.isPremium(req.user) ? 100 : 10)) fail(403, 'Лимит отложенных сообщений. В Premium он выше.');
  await q('INSERT INTO scheduled(user_id,chat_id,text,send_at) VALUES($1,$2,$3,$4)', [req.user.id, m.chat_id, text, at]);
}));
extras.get('/chats/:id/scheduled', user(async req => {
  const m = await C.membership(req.params.id, req.user.id);
  return q('SELECT id,text,send_at FROM scheduled WHERE user_id=$1 AND chat_id=$2 ORDER BY send_at', [req.user.id, m.chat_id]);
}));
extras.delete('/scheduled/:id', user(async req => { await q('DELETE FROM scheduled WHERE id=$1 AND user_id=$2', [int(req.params.id), req.user.id]); }));
export async function runScheduled() {
  for (const s of await q('DELETE FROM scheduled WHERE send_at<=now() RETURNING *')) {
    try {
      const u = await C.userById(s.user_id);
      if (!u || u.status !== 'active') continue;
      await C.assertCanPost(await C.membership(s.chat_id, u.id), u);
      await C.addMessage(s.chat_id, u.id, { text: s.text });
    } catch (e) { if (!e.status) console.error(e.message); }
  }
}
extras.post('/chats/:id/polls', active(async req => {
  C.rateLimit('poll:' + req.user.id, 20, 600e3);
  const m = await canPost(req, req.params.id);
  const question = String(req.body.question || '').trim().slice(0, 200);
  const options = (Array.isArray(req.body.options) ? req.body.options : []).map(o => String(o).trim().slice(0, 80)).filter(Boolean).slice(0, 10);
  if (!question || options.length < 2) fail(400, 'Нужен вопрос и минимум два варианта');
  return C.addMessage(m.chat_id, req.user.id, { type: 'poll', text: question, meta: { options } });
}));
extras.post('/messages/:id/vote', active(async req => {
  const row = await one("SELECT * FROM messages WHERE id=$1 AND type='poll' AND deleted=false", [int(req.params.id)]);
  if (!row) fail(404, 'Опрос не найден');
  await C.membership(row.chat_id, req.user.id);
  const option = int(req.body.option);
  if (option >= JSON.parse(row.meta).options.length) fail(400, 'Нет такого варианта');
  await q(`INSERT INTO votes(message_id,user_id,option) VALUES($1,$2,$3) ON CONFLICT (message_id,user_id) DO UPDATE SET option=$3`, [row.id, req.user.id, option]);
  await C.broadcastMessage(row, 'msg:update');
}));
