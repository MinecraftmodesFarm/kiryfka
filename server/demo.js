// Демо-режим: временный аккаунт с готовыми чатами и собеседниками-ботами.
// Боты помечены в интерфейсе как «бот»; демо изолировано от настоящих пользователей.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { q, one } from './db.js';
import * as C from './core.js';

const BOTS = [
  ['demo_alisa', 'Алиса', 'Дизайнер. Демо-бот NEXORA'],
  ['demo_max', 'Макс', 'Разработчик. Демо-бот NEXORA'],
  ['demo_kira', 'Кира', 'Путешественница. Демо-бот NEXORA'],
];
const REPLIES = [
  'Получила! Это демо-бот, но сообщение настоящее — прошло через сервер и базу 💜',
  'Попробуй ответить на это сообщение или поставить реакцию.',
  'А голосовые уже пробовал? Микрофон справа внизу 🎙',
  'Звонки проверяй с настоящим другом — или включи тестовый звонок в настройках звуков.',
  'Загляни в подарки: у тебя в демо 3000 Stars ✨',
];

async function bot(username, name, bio) {
  let u = await one('SELECT * FROM users WHERE username=$1', [username]);
  if (!u) u = await one(`INSERT INTO users(nex_id,username,display_name,bio,pass_hash,is_bot) VALUES($1,$2,$3,$4,'!',true)
    ON CONFLICT (username) DO UPDATE SET is_bot=true RETURNING *`, [C.newNexId(), username, name, bio]);
  return u;
}

export async function createDemo() {
  const n = crypto.randomBytes(4).toString('hex');
  const me = await one(`INSERT INTO users(nex_id,username,display_name,bio,pass_hash,demo,stars,premium_until,badge,effect)
    VALUES($1,$2,'Гость','Смотрю демо NEXORA',$3,true,3000,now() + interval '1 day','gem','aurora') RETURNING *`,
    [C.newNexId(), 'guest_' + n, await bcrypt.hash(crypto.randomUUID(), 4)]);
  await q('UPDATE users SET demo_owner=$1 WHERE id=$1', [me.id]);
  await C.directChat(me.id, me.id);
  const bots = [];
  for (const b of BOTS) {
    const u = await bot(...b);
    bots.push(u);
    await q("INSERT INTO friends(a,b,status) VALUES($1,$2,'accepted')", [u.id, me.id]);
  }
  const [alisa, max, kira] = bots;
  const a = await C.directChat(me.id, alisa.id);
  await C.addMessage(a, alisa.id, { text: 'Привет! Это NEXORA 👋' });
  await C.addMessage(a, me.id, { text: 'Привет! Выглядит отлично' });
  await C.addMessage(a, alisa.id, { text: 'Нажми на сообщение — там ответы, реакции, пересылка и закрепление. Напиши мне что-нибудь!' });
  await q("INSERT INTO gift_stock(type) VALUES('jelly') ON CONFLICT DO NOTHING");
  const s = await one("UPDATE gift_stock SET minted=minted+1 WHERE type='jelly' RETURNING minted");
  await q("INSERT INTO gifts(type,serial,owner_id,sender_id,note) VALUES('jelly',$1,$2,$3,'Добро пожаловать!')", [s.minted, me.id, alisa.id]);
  await C.addMessage(a, alisa.id, { type: 'gift', text: 'Добро пожаловать!', meta: { gift: 'jelly', serial: s.minted } });

  const chat = async (type, title, about) => {
    const c = await one('INSERT INTO chats(type,title,about,demo_owner) VALUES($1,$2,$3,$4) RETURNING id', [type, title, about, me.id]);
    await q('INSERT INTO members(chat_id,user_id,role) VALUES($1,$2,$3)', [c.id, me.id, type === 'group' ? 'owner' : 'member']);
    for (const b of bots) await q('INSERT INTO members(chat_id,user_id,role) VALUES($1,$2,$3)', [c.id, b.id, type === 'channel' && b === max ? 'owner' : 'member']);
    return c.id;
  };
  const g = await chat('group', 'Команда NEXORA', 'Демо-группа');
  await C.addMessage(g, max.id, { text: 'Релиз сегодня, все готовы? 🚀' });
  await C.addMessage(g, kira.id, { text: 'Я за! Тёмная тема огонь 🔥' });
  const ch = await chat('channel', 'NEXORA News', 'Официальный демо-канал');
  await C.addMessage(ch, max.id, { text: 'Что нового: каналы, голосовые, звонки, NEX Stars и коллекционные подарки.' });
  return C.userById(me.id);
}

export async function botReply(membership, user, msg) {
  if (!user.demo || membership.type === 'channel' || membership.type === 'saved') return;
  const b = await one(`SELECT u.* FROM members m JOIN users u ON u.id=m.user_id
    WHERE m.chat_id=$1 AND u.is_bot ORDER BY random() LIMIT 1`, [membership.chat_id]);
  if (!b) return;
  setTimeout(async () => {
    try {
      await q('UPDATE members SET last_read=$1 WHERE chat_id=$2 AND user_id=$3', [msg.id, membership.chat_id, b.id]);
      C.emit(user.id, 'read', { chatId: membership.chat_id, userId: b.id, upTo: msg.id });
      C.emit(user.id, 'typing', { chatId: membership.chat_id, userId: b.id, name: b.display_name });
      setTimeout(() => C.addMessage(membership.chat_id, b.id, { text: REPLIES[msg.id % REPLIES.length] }).catch(() => {}), 1600);
    } catch { /* демо-аккаунт уже удалён */ }
  }, 700);
}

export async function cleanupDemos() {
  const old = await q("SELECT id FROM users WHERE demo AND created_at < now() - interval '24 hours'");
  for (const { id } of old) {
    await q('DELETE FROM chats WHERE demo_owner=$1 OR id IN (SELECT chat_id FROM members WHERE user_id=$1)', [id]);
    await q('DELETE FROM files WHERE owner_id=$1', [id]);
    await q('DELETE FROM users WHERE id=$1', [id]);
  }
}
