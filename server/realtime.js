// Присутствие, «печатает», прочтение и сигналинг WebRTC.
import crypto from 'node:crypto';
import { q, one } from './db.js';
import * as C from './core.js';

const calls = new Map(); // id -> {a, b, aSock, bSock, chatId, video, startedAt, timer}
const busy = id => [...calls.values()].some(c => c.a === id || c.b === id);

async function watchers(userId) {
  return (await q('SELECT DISTINCT m2.user_id AS id FROM members m1 JOIN members m2 ON m2.chat_id=m1.chat_id JOIN chats c ON c.id=m1.chat_id WHERE m1.user_id=$1 AND c.type<>\'channel\'', [userId])).map(r => r.id);
}

async function endCall(io, id, reason) {
  const c = calls.get(id);
  if (!c) return;
  calls.delete(id);
  clearTimeout(c.timer);
  C.emit([c.a, c.b], 'call:end', { id, reason });
  const duration = c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0;
  await C.addMessage(c.chatId, c.a, { type: 'call', meta: { video: c.video, duration, missed: !c.startedAt } }).catch(() => {});
}

export function attachRealtime(io) {
  io.use(async (socket, next) => {
    const u = await C.sessionUser(socket.request.headers.cookie).catch(() => null);
    if (!u) return next(new Error('unauthorized'));
    socket.data.id = u.id;
    next();
  });
  io.on('connection', async socket => {
    const me = socket.data.id;
    const on = (event, fn) => socket.on(event, (data, ack) => {
      Promise.resolve(fn(data || {}, typeof ack === 'function' ? ack : () => {}))
        .catch(e => { if (!e.status) console.error(e); if (typeof ack === 'function') ack({ error: e.status ? e.message : 'Ошибка' }); });
    });
    socket.join(C.room(me));
    C.online.set(me, (C.online.get(me) || 0) + 1);

    on('typing', async ({ chatId }) => {
      C.rateLimit('ty:' + me, 60, 60e3);
      const m = await C.membership(chatId, me);
      if (m.type === 'channel') return;
      const u = await C.userById(me);
      C.emit((await C.memberIds(m.chat_id)).filter(x => x !== me), 'typing', { chatId: m.chat_id, userId: me, name: u.display_name });
    });
    on('read', async ({ chatId, upTo }) => {
      const m = await C.membership(chatId, me);
      const max = await one('SELECT COALESCE(max(id),0) AS id FROM messages WHERE chat_id=$1', [m.chat_id]);
      const id = Math.min(Number(upTo) || 0, Number(max.id));
      if (id <= Number(m.last_read)) return;
      await q('UPDATE members SET last_read=$1 WHERE chat_id=$2 AND user_id=$3', [id, m.chat_id, me]);
      C.emit(me, 'read:self', { chatId: m.chat_id, upTo: id });
      const u = await C.userById(me);
      if (m.type !== 'channel' && !(u.hide_read && C.isPremium(u))) C.emit((await C.memberIds(m.chat_id)).filter(x => x !== me), 'read', { chatId: m.chat_id, userId: me, upTo: id });
    });

    on('call:invite', async ({ to, video }, ack) => {
      C.rateLimit('call:' + me, 20, 600e3);
      const u = await C.userById(me), peer = await C.userById(Number(to) || 0);
      if (!u || u.status !== 'active') C.fail(403, 'Звонки недоступны');
      if (!peer || peer.id === me || peer.status === 'banned') C.fail(404, 'Пользователь не найден');
      // звонить можно тем, с кем уже есть личный чат с перепиской, или друзьям
      if (!await C.areFriends(me, peer.id)) C.fail(403, 'Звонить можно только друзьям');
      if (peer.privacy_calls === 'nobody' || await C.isBlocked(me, peer.id)) C.fail(403, 'Пользователь не принимает звонки');
      if (!C.online.has(peer.id)) C.fail(409, 'Пользователь не в сети');
      if (busy(me) || busy(peer.id)) C.fail(409, 'Линия занята');
      const id = crypto.randomUUID();
      const chatId = await C.directChat(me, peer.id);
      const call = { a: me, b: peer.id, aSock: socket.id, bSock: null, chatId, video: !!video, startedAt: 0 };
      call.timer = setTimeout(() => endCall(io, id, 'Нет ответа'), 45000);
      calls.set(id, call);
      C.emit(peer.id, 'call:incoming', { id, from: C.publicUser(u), video: call.video });
      ack({ id });
    });
    on('call:accept', async ({ id }, ack) => {
      const c = calls.get(id);
      if (!c || c.b !== me || c.bSock) return ack({ error: 'Звонок уже завершён' });
      c.bSock = socket.id;
      c.startedAt = Date.now();
      clearTimeout(c.timer);
      socket.to(C.room(me)).emit('call:taken', { id });
      io.to(c.aSock).emit('call:accepted', { id });
      ack({});
    });
    on('call:signal', ({ id, data }) => {
      const c = calls.get(id);
      if (!c) return;
      if (socket.id === c.aSock && c.bSock) io.to(c.bSock).emit('call:signal', { id, data });
      else if (socket.id === c.bSock) io.to(c.aSock).emit('call:signal', { id, data });
    });
    on('call:end', ({ id }) => {
      const c = calls.get(id);
      if (c && (c.a === me || c.b === me)) return endCall(io, id, 'Звонок завершён');
    });

    socket.on('disconnect', async () => {
      for (const [id, c] of calls) if (c.aSock === socket.id || c.bSock === socket.id) endCall(io, id, 'Связь прервана');
      const n = (C.online.get(me) || 1) - 1;
      if (n > 0) return C.online.set(me, n);
      C.online.delete(me);
      try {
        await q('UPDATE users SET last_seen=now() WHERE id=$1', [me]);
        if ((await C.userById(me))?.privacy_seen === 'nobody') return;
        C.emit(await watchers(me), 'presence', { userId: me, online: false, lastSeen: new Date() });
      } catch (e) { console.error(e.message); }
    });

    if (C.online.get(me) === 1 && (await C.userById(me))?.privacy_seen !== 'nobody') C.emit(await watchers(me), 'presence', { userId: me, online: true });
  });
}
