import { h, $, fill, icon, avatar, badges, BADGE_NAMES, api, toast, guard, modal, ask, time, day, size, dur, lastSeen, rich } from './util.js';
import * as sound from './sounds.js';
import { giftArt, giftCard, showGift, backdrop, RARITY } from './gifts.js';
import { showAssets, showSettings, showSounds, applyLook, fmtNumber } from './screens.js';
import { initCalls, startCall, testCall, hangup } from './calls.js';

const S = {
  me: null, config: null, socket: null, chats: [], friends: [], folder: 'all',
  chat: null, messages: [], pinned: [], reply: null, edit: null, typing: new Map(), query: '', found: null,
};
let ui = {};
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const ctx = {
  me: () => S.me, get config() { return S.config; }, get friends() { return S.friends; },
  refreshMe: async () => { S.me = (await api('/me')).me; renderMe(); },
  showPremium: () => showPremium(), testCall: () => testCall(false),
};
// ============ запуск и вход ============
boot();
async function boot() {
  try { await enter(); } catch (e) { e.status === 401 ? authScreen() : offlineScreen(e); }
  setTimeout(() => $('#splash').classList.add('gone'), 350);
}
function offlineScreen(e) {
  $('#root').replaceChildren(h('div.auth', h('div.card', h('h2', 'Не удалось загрузить'), h('p.muted', e.message), h('button.btn', { onclick: () => location.reload() }, 'Повторить'))));
}
function authScreen(adding) {
  let register = false;
  const name = h('input', { placeholder: 'Имя', maxLength: 40, autocomplete: 'name' });
  const login = h('input', { placeholder: 'Логин (a–z, 0–9, _)', required: true, autocomplete: 'username', autocapitalize: 'none', maxLength: 24 });
  const pass = h('input', { placeholder: 'Пароль (от 8 символов)', type: 'password', required: true, autocomplete: 'current-password' });
  const err = h('p.error');
  const submit = h('button.btn', { type: 'submit' }, 'Войти');
  const tabs = ['Вход', 'Регистрация'].map((t, i) => h('button', { type: 'button', class: i ? '' : 'on', onclick: () => {
    register = !!i;
    tabs.forEach((b, j) => b.classList.toggle('on', i === j));
    nameField.classList.toggle('hidden', !register);
    submit.textContent = register ? 'Создать аккаунт' : 'Войти';
    pass.autocomplete = register ? 'new-password' : 'current-password';
    err.textContent = '';
  } }, t));
  const go = async path => {
    err.textContent = '';
    submit.disabled = true;
    try {
      await api(path, { method: 'POST', body: { username: login.value, password: pass.value, name: name.value } });
      if (adding) return location.reload();
      await enter();
    } catch (e) { err.textContent = e.message; }
    submit.disabled = false;
  };
  const eye = h('button.eye', { type: 'button', title: 'Показать пароль', onclick: () => { pass.type = pass.type === 'password' ? 'text' : 'password'; eye.classList.toggle('on'); } }, icon('eye', 18));
  const field = (ic, input, extra) => h('div.field', { class: input.className }, icon(ic, 18), input, extra);
  const nameField = field('user', name), loginField = field('at', login), passField = field('lock', pass, eye);
  nameField.classList.add('hidden');
  $('#root').replaceChildren(h('div.auth.login', h('div.blob.b1'), h('div.blob.b2'), h('div.blob.b3'),
    h('form.card', { onsubmit: e => { e.preventDefault(); go(register ? '/register' : '/login'); } },
      adding && h('button.ib.auth-back', { type: 'button', title: 'Назад', onclick: () => location.reload() }, icon('back')),
      h('img.logo', { src: '/icons/logo.png', alt: 'NEXORA' }), h('h1', 'NEXORA'), h('p.muted', 'Без номера телефона. Только логин и пароль.'),
      h('div.seg', tabs), nameField, loginField, passField, err, submit,
      h('div.features', [['chat', 'Чаты и каналы'], ['video', 'Звонки'], ['gift', 'Подарки']].map(([i, t]) => h('span', icon(i, 15), t))))));
}

async function enter() {
  const { me, config } = await api('/me');
  S.me = me; S.config = config; S.chat = null; S.query = ''; S.found = null;
  applyLook(me.premium);
  buildShell();
  connect();
  await Promise.all([loadChats(), loadFriends()]);
}
function leave(reason) {
  hangup();
  S.socket?.disconnect();
  S.me = null; S.chat = null; S.chats = []; S.friends = [];
  $('#layers').replaceChildren();
  document.body.classList.remove('in-chat', 'premium');
  document.title = 'NEXORA';
  authScreen();
  if (reason) toast(reason, { kind: 'err' });
}

// ============ realtime ============
function connect() {
  const s = S.socket = io();
  initCalls(s, S.config);
  let first = true;
  s.on('connect', () => {
    ui.net.classList.add('hidden');
    if (!first) { loadChats(); loadFriends(); if (S.chat) openChat(S.chat.id); }
    first = false;
  });
  s.on('disconnect', () => ui.net.classList.remove('hidden'));
  s.on('connect_error', e => { if (e.message === 'unauthorized') leave('Сессия завершена'); });
  s.on('logout', leave);
  s.on('me', me => { S.me = me; renderMe(); renderComposer(); });
  s.on('chats', () => loadChats());
  s.on('friends', d => { loadFriends(); loadChats(); if (d.incoming && d.from !== S.me.id) notify('Заявка в друзья', d.name, showFriends); });
  s.on('msg:new', onMessage);
  s.on('msg:update', m => {
    const i = S.messages.findIndex(x => x.id === m.id);
    if (i >= 0) {
      if (m.deleted) S.messages.splice(i, 1); else S.messages[i] = m;
      renderMessages(); loadPinned();
    }
    const c = S.chats.find(x => x.id === m.chatId);
    if (c?.last?.id === m.id) loadChats();
  });
  s.on('read', ({ chatId, upTo }) => {
    const c = S.chats.find(x => x.id === chatId);
    if (!c || c.type === 'channel') return;
    c.readUpTo = Math.max(c.readUpTo, upTo);
    renderList(); if (S.chat?.id === chatId) renderMessages();
  });
  s.on('read:self', ({ chatId }) => { const c = S.chats.find(x => x.id === chatId); if (c) { c.unread = 0; renderList(); } });
  s.on('typing', ({ chatId, userId, name }) => {
    const key = chatId + ':' + userId;
    clearTimeout(S.typing.get(key)?.timer);
    S.typing.set(key, { chatId, name, timer: setTimeout(() => { S.typing.delete(key); renderList(); renderHeader(); }, 3500) });
    renderList(); renderHeader();
  });
  s.on('presence', ({ userId, online, lastSeen: seen }) => {
    for (const u of [...S.chats.map(c => c.peer), ...S.friends.map(f => f.user)])
      if (u?.id === userId) { u.online = online; if (seen) u.lastSeen = seen; }
    renderList(); renderHeader();
  });
  s.on('request', onRequest);
  s.on('admin:request', () => notify('NEXORA', 'Новый запрос на покупку', () => location.assign('/admin')));
}

function onMessage(m) {
  for (const [k, t] of S.typing) if (t.chatId === m.chatId && k.endsWith(':' + m.sender.id)) { clearTimeout(t.timer); S.typing.delete(k); }
  const mine = m.sender.id === S.me.id;
  const c = S.chats.find(x => x.id === m.chatId);
  const open = S.chat?.id === m.chatId;
  if (open && !S.messages.some(x => x.id === m.id)) {
    const stick = mine || ui.scroll.scrollHeight - ui.scroll.scrollTop - ui.scroll.clientHeight < 120;
    S.messages.push(m);
    renderMessages(stick);
    renderHeader(); markRead();
  }
  if (!c) return loadChats();
  c.last = m;
  if (!mine && !(open && document.hasFocus())) c.unread++;
  sortChats(); renderList();
  if (!mine && m.type !== 'system' && !c.muted && !m.silent) {
    if (open && document.hasFocus()) sound.play('message');
    else notify(c.title, (c.type === 'group' ? m.sender.name + ': ' : '') + preview(m), () => openChat(c.id));
  }
}
async function notify(title, body, onclick) {
  sound.play('notify');
  if (document.hidden && window.Notification?.permission === 'granted') {
    const opts = { body, icon: '/icons/icon-192.png', tag: title };
    try { const n = new Notification(title, opts); n.onclick = () => { focus(); onclick?.(); n.close(); }; }
    catch { (await navigator.serviceWorker?.ready)?.showNotification(title, opts); }
  } else toast(body, { title, onclick });
}
addEventListener('focus', () => markRead());
document.addEventListener('visibilitychange', () => markRead());

// ============ каркас ============
function buildShell() {
  ui = {};
  ui.net = h('div.net.hidden', 'Переподключение…');
  ui.meBox = h('div.me');
  ui.search = h('input', { placeholder: 'Поиск: чаты, люди, сообщения', type: 'search', oninput: onSearch });
  ui.folders = h('nav.folders', [['all', 'Все'], ['direct', 'Личные'], ['group', 'Группы'], ['channel', 'Каналы']].map(([k, t]) =>
    h('button', { class: S.folder === k ? 'on' : '', onclick: e => { S.folder = k; [...ui.folders.children].forEach(b => b.classList.toggle('on', b === e.currentTarget)); renderList(); } }, t)));
  ui.list = h('div.list');
  ui.main = h('main');
  const tab = (ic, label, fn, cls) => h('button', { class: cls, onclick: fn }, icon(ic, 22), h('span', label));
  ui.reqDot = h('em.hidden');
  ui.tabs = h('nav.tabbar', tab('chat', 'Чаты', () => { ui.search.value = ''; onSearch(); ui.list.scrollTo({ top: 0, behavior: 'smooth' }); }, 'on'),
    h('button', { onclick: showFriends }, icon('users', 22), h('span', 'Друзья'), ui.reqDot),
    tab('gift', 'Подарки', showStars), tab('menu', 'Меню', showMenu));
  $('#root').replaceChildren(h('div.shell',
    h('aside',
      h('div.top', h('button.ib', { onclick: showMenu, 'aria-label': 'Меню' }, icon('menu')), h('div.search', icon('search', 16), ui.search),
        h('button.ib', { onclick: newChatMenu, 'aria-label': 'Новый чат', title: 'Новый чат' }, icon('plus'))),
      ui.net, ui.folders, ui.list, ui.meBox, ui.tabs),
    ui.main));
  renderMe(); renderMain();
}
function renderMe() {
  if (!ui.meBox) return;
  applyLook(S.me.premium);
  document.body.classList.toggle('premium', S.me.premium);
  ui.meBox.replaceChildren(
    h('button.me-user', { onclick: editProfile }, avatar(S.me, 38), h('div', h('b', S.me.name, badges(S.me)), h('small', S.me.frozen ? 'аккаунт заморожен' : S.me.nexId))),
    h('button.stars-pill', { onclick: showStars }, icon('star', 15), String(S.me.stars)));
}

async function loadChats() {
  const list = await api('/chats').catch(() => null);
  if (!list) return;
  S.chats = list; sortChats();
  if (S.chat) {
    const fresh = S.chats.find(c => c.id === S.chat.id);
    if (!fresh) { S.chat = null; renderMain(); document.body.classList.remove('in-chat'); }
    else { S.chat = fresh; renderHeader(); renderComposer(); }
  }
  renderList();
}
async function loadFriends() { S.friends = await api('/friends').catch(() => S.friends); renderList(); }
const sortChats = () => S.chats.sort((a, b) => (b.pinned - a.pinned) || (+new Date(b.last?.at || b.createdAt) - +new Date(a.last?.at || a.createdAt)));

function preview(m) {
  if (!m) return 'Нет сообщений';
  if (m.text && m.type !== 'gift' && m.type !== 'poll') return m.text;
  return { poll: '📊 ' + m.text, image: '🖼 Фото', video: '🎬 Видео', file: '📎 ' + (m.file?.name || 'Файл'), voice: '🎙 Голосовое сообщение', gift: '🎁 Подарок',
    call: m.meta?.missed ? '📞 Пропущенный звонок' : '📞 Звонок' }[m.type] || m.text;
}
const chatAvatar = (c, s) => c.type === 'direct' ? avatar(c.peer, s, { online: c.peer.online })
  : avatar({ name: c.title }, s, { icon: c.type === 'saved' ? 'bookmark' : c.type === 'channel' ? 'channel' : null });

function chatRow(c) {
  const typing = [...S.typing.values()].find(t => t.chatId === c.id);
  const m = c.last;
  return h('button.row', { class: S.chat?.id === c.id ? 'on' : '', onclick: () => openChat(c.id) },
    chatAvatar(c, 50),
    h('div.row-body',
      h('div.row-top', h('b', c.title, c.peer && badges(c.peer)), c.muted && icon('mute', 13), h('time', m ? (day(m.at) === 'Сегодня' ? time(m.at) : new Date(m.at).toLocaleDateString('ru', { day: '2-digit', month: '2-digit' })) : '')),
      h('div.row-sub',
        typing ? h('span.typing', 'печатает…') : h('span', m && m.sender.id === S.me.id && c.type !== 'saved' ? h('i', 'Вы: ') : null, preview(m)),
        c.pinned && !c.unread ? icon('pin', 13) : null,
        c.unread ? h('em', { class: c.muted ? 'dim' : '' }, c.unread > 99 ? '99+' : String(c.unread)) : null)));
}
const userRow = (u, right, onclick) => h('div.row', { onclick: onclick || (() => showProfile(u.id)), role: 'button', tabIndex: 0 },
  avatar(u, 44, { online: u.online }), h('div.row-body', h('div.row-top', h('b', u.name, badges(u))), h('div.row-sub', h('span', '@' + u.username + ' · ' + lastSeen(u)))), right);

function renderList() {
  if (!ui.list) return;
  const total = S.chats.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0);
  document.title = total ? `(${total}) NEXORA` : 'NEXORA';
  const q = S.query.toLowerCase();
  const chats = S.chats.filter(c => (q || !!c.archived === !!S.archive) && (S.folder === 'all' || c.type === S.folder || (S.folder === 'direct' && c.type === 'saved')) && (!q || c.title.toLowerCase().includes(q)));
  const out = chats.map(chatRow);
  const archived = S.chats.filter(c => c.archived).length;
  if (!q && (archived || S.archive)) out.unshift(h('button.banner.ghost', { onclick: () => { S.archive = !S.archive; renderList(); } }, S.archive ? '← Все чаты' : `Архив: ${archived}`));
  const incoming = S.friends.filter(f => f.relation === 'incoming');
  ui.reqDot.textContent = incoming.length; ui.reqDot.classList.toggle('hidden', !incoming.length);
  if (!q && incoming.length) out.unshift(h('button.banner', { onclick: showFriends }, icon('users', 16), `Заявки в друзья: ${incoming.length}`));
  if (q && S.found) {
    const { users, channels, messages } = S.found;
    if (users.length) out.push(h('h4', 'Люди'), ...users.map(u => userRow(u)));
    if (channels.length) out.push(h('h4', 'Группы и каналы'), ...channels.map(c => h('button.row', { onclick: guard(async () => {
      await api(`/channels/${c.id}/join`, { method: 'POST' }); await loadChats(); openChat(c.id); }) },
      avatar({ name: c.title }, 44), h('div.row-body', h('div.row-top', h('b', c.title)), h('div.row-sub', h('span', '@' + c.handle))))));
    if (messages.length) out.push(h('h4', 'Сообщения'), ...messages.map(m => h('button.row', { onclick: () => openChat(m.chatId, m.id) },
      avatar(m.sender, 40), h('div.row-body', h('div.row-top', h('b', S.chats.find(c => c.id === m.chatId)?.title || ''), h('time', day(m.at))), h('div.row-sub', h('span', m.text))))));
  }
  if (!out.length) out.push(h('div.empty-list', h('span.big', icon(q ? 'search' : 'chat', 30)), h('b', q ? 'Ничего не найдено' : 'Пока нет чатов'),
    h('p', q ? 'Проверьте логин или NEX ID' : 'Найдите друга по логину или NEX ID в поиске сверху')));
  ui.list.replaceChildren(...out);
}
let searchTimer;
function onSearch() {
  S.query = ui.search.value.trim(); S.found = null; renderList();
  clearTimeout(searchTimer);
  const q = S.query;
  if (q.length < 2) return;
  searchTimer = setTimeout(guard(async () => {
    const e = encodeURIComponent(q);
    const [users, channels, messages] = await Promise.all([api('/users/search?q=' + e), api('/channels/search?q=' + e), api('/search?q=' + e)]);
    if (q !== S.query) return;
    S.found = { users, channels: channels.filter(c => !S.chats.some(x => x.id === c.id)), messages };
    renderList();
  }), 300);
}

// ============ чат ============
function renderMain() {
  ui.scroll = null;
  if (!S.chat) {
    const card = (ic, title, sub, fn) => h('button.wcard', { onclick: fn }, h('span.tile', icon(ic, 22)), h('b', title), h('small', sub));
    return ui.main.replaceChildren(h('div.welcome', h('img', { src: '/icons/logo.png', alt: '' }), h('h2', 'NEXORA'), h('p', `Привет, ${S.me.name}! Выберите чат или начните новый`),
      h('div.wcards',
        card('search', 'Найти друга', 'по логину или NEX ID', () => ui.search.focus()),
        card('users', 'Создать группу', 'общение с друзьями', () => createChat('group')),
        card('copy', 'Мой NEX ID', S.me.nexId, () => navigator.clipboard.writeText(S.me.nexId).then(() => toast('NEX ID скопирован'))))));
  }
  ui.header = h('header.chat-head');
  ui.pinbar = h('div.pinbar.hidden');
  ui.msgs = h('div.msgs');
  ui.scroll = h('div.scroll', { onscroll: onScroll }, ui.msgs);
  ui.composer = h('footer');
  ui.down = h('button.down.hidden', { title: 'Вниз', onclick: () => ui.scroll.scrollTo({ top: ui.scroll.scrollHeight, behavior: 'smooth' }) }, icon('down', 22));
  ui.main.replaceChildren(ui.header, ui.pinbar, ui.scroll, h('div.downwrap', ui.down), ui.composer);
  ui.main.ondragover = e => e.preventDefault();
  ui.main.ondrop = e => { e.preventDefault(); if (e.dataTransfer.files.length) sendFiles(e.dataTransfer.files); };
}
let opening = 0;
const openChat = guard(async (id, around) => {
  let chat = S.chats.find(c => c.id === id);
  if (!chat) { await loadChats(); chat = S.chats.find(c => c.id === id); }
  if (!chat) return;
  const ticket = ++opening;
  stopRecording(true);
  S.chat = chat; S.messages = []; S.pinned = []; S.reply = S.edit = null; S.selected = null; nodes.clear();
  if (!document.body.classList.contains('in-chat')) { document.body.classList.add('in-chat'); history.pushState({ chat: 1 }, ''); }
  renderMain(); renderHeader(); renderComposer(); renderList();
  fill(ui.msgs, [62, 40, 75, 50, 33].map((w, i) => h('div.skeleton', { class: i % 2 ? 'mine' : '', style: `width:${w}%` })));
  const list = await api(`/chats/${id}/messages${around ? '?around=' + around : ''}`);
  if (ticket !== opening) return;
  S.messages = list; S.complete = !around && list.length < 60;
  renderMessages(!around);
  if (around) jump(around);
  loadPinned(); markRead();
});
addEventListener('popstate', () => closeChat(false));
function closeChat(back = true) {
  if (back && history.state?.chat) return history.back();
  stopRecording(true);
  document.body.classList.remove('in-chat');
  S.chat = null; renderList();
  setTimeout(() => { if (!S.chat && ui.main) renderMain(); }, 250);
}
async function onScroll() {
  ui.down.classList.toggle('hidden', ui.scroll.scrollHeight - ui.scroll.scrollTop - ui.scroll.clientHeight < 250);
  if (ui.scroll.scrollTop > 80 || S.loading || S.complete || !S.messages.length) return;
  S.loading = true;
  const id = S.chat.id;
  const older = await api(`/chats/${id}/messages?before=${S.messages[0].id}`).catch(() => []);
  if (S.chat?.id === id) {
    const height = ui.scroll.scrollHeight;
    S.messages.unshift(...older); S.complete = older.length < 60;
    renderMessages(false);
    ui.scroll.scrollTop += ui.scroll.scrollHeight - height;
  }
  S.loading = false;
}
function markRead() {
  const last = S.messages.at(-1);
  if (!S.chat || !last || document.hidden) return;
  S.socket?.emit('read', { chatId: S.chat.id, upTo: last.id });
}

function renderHeader() {
  const c = S.chat;
  if (!c || !ui.header) return;
  const typing = [...S.typing.values()].filter(t => t.chatId === c.id);
  const sub = typing.length ? h('small.typing', c.type === 'direct' ? 'печатает…' : typing.map(t => t.name).join(', ') + ' печатает…')
    : h('small', { class: c.peer?.online ? 'on' : '' }, c.type === 'direct' ? lastSeen(c.peer) : c.type === 'saved' ? 'заметки для себя'
      : `${c.count} ${c.type === 'channel' ? 'подписчиков' : 'участников'}`);
  fill(ui.header,
    h('button.ib.back', { onclick: () => closeChat(), 'aria-label': 'Назад' }, icon('back')),
    h('button.head-user', { onclick: () => c.type === 'direct' ? showProfile(c.peer.id) : showChatInfo() }, chatAvatar(c, 40), h('div', h('b', c.title, c.peer && badges(c.peer)), sub)),
    c.type === 'direct' && h('button.ib', { onclick: () => startCall(c.peer, false), title: 'Аудиозвонок' }, icon('phone')),
    c.type === 'direct' && h('button.ib', { onclick: () => startCall(c.peer, true), title: 'Видеозвонок' }, icon('video')),
    h('button.ib', { onclick: searchInChat, title: 'Поиск в чате' }, icon('search')),
    h('button.ib', { onclick: showChatInfo, title: 'О чате' }, icon('more')));
}
async function loadPinned() {
  const c = S.chat;
  if (!c) return;
  const list = await api(`/chats/${c.id}/pinned`).catch(() => []);
  if (S.chat?.id !== c.id) return;
  S.pinned = list;
  ui.pinbar.classList.toggle('hidden', !list.length);
  if (list.length) ui.pinbar.replaceChildren(icon('pin', 16),
    h('button', { onclick: () => list.length > 1 ? listMessages('Закреплённые', list) : openAt(list[0].id) }, h('b', list.length > 1 ? `Закреплённые: ${list.length}` : 'Закреплённое сообщение'), h('span', preview(list[0]))));
}
function listMessages(title, list) {
  const m = modal(title, list.map(x => h('button.row', { onclick: () => { m.close(); openAt(x.id); } }, avatar(x.sender, 36),
    h('div.row-body', h('div.row-top', h('b', x.sender.name), h('time', day(x.at))), h('div.row-sub', h('span', preview(x)))))));
}
function openAt(id) { S.messages.some(m => m.id === id) ? jump(id) : openChat(S.chat.id, id); }
function jump(id) {
  const el = ui.msgs.querySelector(`[data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600);
}
function searchInChat() {
  const results = h('div');
  let t;
  const input = h('input', { placeholder: 'Что искать?', type: 'search', oninput: () => {
    clearTimeout(t);
    t = setTimeout(guard(async () => {
      const list = input.value.trim().length < 2 ? [] : await api(`/search?chat=${S.chat.id}&q=${encodeURIComponent(input.value.trim())}`);
      results.replaceChildren(...list.map(x => h('button.row', { onclick: () => { m.close(); openAt(x.id); } }, avatar(x.sender, 36),
        h('div.row-body', h('div.row-top', h('b', x.sender.name), h('time', day(x.at))), h('div.row-sub', h('span', x.text))))));
      if (!list.length) results.replaceChildren(h('p.muted', 'Ничего не найдено'));
    }), 300);
  } });
  const m = modal('Поиск в чате', [input, results]);
  input.focus();
}

const seen = new Set();
const nodes = new Map();
function renderMessages(toBottom) {
  if (!ui.msgs || !S.chat) return;
  const top = ui.scroll.scrollTop;
  const out = [];
  let lastDay = '';
  for (const m of S.messages) {
    const d = day(m.at);
    if (d !== lastDay) { out.push(h('div.day', h('span', d))); lastDay = d; }
    const prev = S.messages[S.messages.indexOf(m) - 1];
    const sig = JSON.stringify([m.text, m.edited, m.pinned, m.reactions, m.votes, S.chat.readUpTo >= m.id, S.selected?.has(m.id), !!S.selected, S.me.premium]);
    let hit = nodes.get(m.id);
    if (!hit || hit.sig !== sig || hit.chat !== S.chat.id) nodes.set(m.id, hit = { sig, chat: S.chat.id, el: bubble(m) });
    const el = hit.el;
    el.classList.remove('cont', 'pop');
    if (prev && prev.type !== 'system' && prev.sender.id === m.sender.id && day(prev.at) === d && new Date(m.at) - new Date(prev.at) < 3e5) el.classList.add('cont');
    if (el.classList.contains('fresh')) { el.classList.add('pop'); el.classList.remove('fresh'); }
    out.push(el);
  }
  if (!out.length) out.push(h('div.day', h('span', S.chat.type === 'saved' ? 'Сохраняйте здесь заметки и файлы' : 'Напишите первое сообщение')));
  ui.msgs.replaceChildren(...out);
  ui.scroll.scrollTop = toBottom ? ui.scroll.scrollHeight : top;
}
function bubble(m) {
  if (m.type === 'system') return h('div.day', { 'data-id': m.id }, h('span', m.text));
  const c = S.chat, mine = m.sender.id === S.me.id && c.type !== 'channel';
  const fresh = !seen.has(m.id) && Date.now() - new Date(m.at) < 8000;
  seen.add(m.id);
  const url = m.file && '/file/' + m.file.id;
  const keep = () => { if (ui.scroll && ui.scroll.scrollHeight - ui.scroll.scrollTop - ui.scroll.clientHeight < 350) ui.scroll.scrollTop = ui.scroll.scrollHeight; };
  let body = null;
  if (m.type === 'image') body = h('img.media', { src: url, alt: m.file.name, onload: keep, onclick: e => { e.stopPropagation(); lightbox(url, m.file.name); } });
  else if (m.type === 'video') body = h('video.media', { src: url, controls: true, preload: 'metadata', playsInline: true, onloadedmetadata: keep });
  else if (m.type === 'voice') body = voicePlayer(url, m.meta?.duration || 0, m.id);
  else if (m.type === 'file') body = h('a.filebox', { href: url, download: m.file.name }, h('span', icon('download')), h('div', h('b', m.file.name), h('small', size(m.file.size))));
  else if (m.type === 'gift') {
    const g = S.config.gifts.find(x => x.type === m.meta.gift);
    if (g) body = h('button.giftmsg', { class: g.rarity, style: backdrop(m.meta.attrs), onclick: () => showGift(ctx, { type: g.type, serial: m.meta.serial, attrs: m.meta.attrs, note: m.text, at: m.at }) },
      giftArt(g.type, m.meta.attrs), h('b', g.name), h('small', `${RARITY[g.rarity]} · №${m.meta.serial} из ${g.supply}`));
    else body = h('div.text', '🎁 Подарок из прежней коллекции');
  } else if (m.type === 'poll') {
    body = pollBox(m);
  } else if (m.type === 'call') {
    body = h('div.callrow', icon(m.meta.video ? 'video' : 'phone', 18), h('div', h('b', m.meta.missed ? 'Пропущенный звонок' : m.meta.video ? 'Видеозвонок' : 'Аудиозвонок'), !m.meta.missed && h('small', dur(m.meta.duration))));
  }
  const counts = {};
  for (const r of m.reactions) { counts[r.emoji] ||= { n: 0, mine: false }; counts[r.emoji].n++; if (r.userId === S.me.id) counts[r.emoji].mine = true; }
  const read = c.readUpTo >= m.id;
  const el = h('div.msg', { class: (mine ? 'mine ' : '') + (fresh ? 'fresh ' : '') + (S.selected?.has(m.id) ? 'selected ' : ''), 'data-id': m.id, oncontextmenu: e => { e.preventDefault(); messageMenu(m, e); } },
    c.type === 'group' && !mine && h('button.msg-ava', { onclick: () => showProfile(m.sender.id) }, avatar(m.sender, 32)),
    h('div.bubble', { onclick: e => {
      if (S.selected) return toggleSelect(m.id);
      if (!e.target.closest('a,button,video,audio,img') && !String(getSelection())) messageMenu(m, e);
    } },
      c.type === 'group' && !mine && h('b.author', { class: 'nc' + (m.sender.nameColor || 0) }, m.sender.name, badges(m.sender)),
      m.forwardedFrom && h('div.fwd', 'Переслано от ', m.forwardedFrom),
      m.reply && h('button.quote', { onclick: () => openAt(m.reply.id) }, h('b', m.reply.name), h('span', m.reply.text)),
      body,
      m.text && !['poll', 'gift'].includes(m.type) && h('div.text', rich(m.text)),
      h('div.meta',
        Object.entries(counts).map(([e, v]) => h('button.react', { class: v.mine ? 'mine' : '', onclick: () => react(m, e) }, e, v.n > 1 ? ' ' + v.n : '')),
        h('span.stamp', m.silent && '🔕', m.pinned && icon('pin', 11), m.edited && 'изм. ', time(m.at),
          mine && c.type !== 'saved' && h('span.ticks', { class: read ? 'read' : '', title: read ? 'Прочитано' : 'Отправлено' }, icon(read ? 'checks' : 'check', 14))))));
  if (/iPhone|iPad/.test(navigator.userAgent)) { // iOS не присылает contextmenu по долгому нажатию
    let t; const stop = () => clearTimeout(t);
    el.addEventListener('touchstart', e => { const p = e.touches[0]; t = setTimeout(() => messageMenu(m, p), 500); }, { passive: true });
    for (const ev of ['touchend', 'touchmove', 'touchcancel']) el.addEventListener(ev, stop, { passive: true });
  }
  return el;
}
function voicePlayer(url, total, id) {
  const audio = new Audio();
  audio.preload = 'none'; audio.src = url;
  const bar = h('i'), label = h('small', dur(total));
  const btn = h('button.vplay', { onclick: () => audio.paused ? (document.querySelectorAll('.voice').forEach(v => v.stop()), audio.play()) : audio.pause() }, icon('play', 18));
  audio.onplay = () => btn.replaceChildren(icon('pause', 18));
  audio.onpause = () => btn.replaceChildren(icon('play', 18));
  audio.ontimeupdate = () => { const d = total || audio.duration || 1; bar.style.width = Math.min(100, audio.currentTime / d * 100) + '%'; label.textContent = dur(audio.currentTime || total); };
  audio.onended = () => { bar.style.width = 0; label.textContent = dur(total); };
  const wave = h('div.wave', Array.from({ length: 28 }, (_, i) => h('s', { style: `height:${25 + ((id * 7 + i * i * 13) % 75)}%` })), bar);
  const el = h('div.voice', btn, h('div', wave, label));
  el.stop = () => audio.pause();
  return el;
}
function lightbox(src, name) {
  const el = h('div.lightbox', { onclick: () => el.remove() }, h('img', { src, alt: name }),
    h('a.ib', { href: src, download: name, onclick: e => e.stopPropagation() }, icon('download')));
  $('#layers').append(el);
}

// ---- меню сообщения ----
const react = guard((m, emoji) => api(`/messages/${m.id}/react`, { method: 'POST', body: { emoji } }));
function popup(x, y, content) {
  document.querySelector('.popback')?.remove();
  const pop = h('div.popup', content);
  const back = h('div.popback', { onclick: () => back.remove(), oncontextmenu: e => { e.preventDefault(); back.remove(); } }, pop);
  pop.addEventListener('click', e => { if (e.target.closest('button')) back.remove(); else e.stopPropagation(); });
  $('#layers').append(back);
  pop.style.left = Math.max(8, Math.min(x, innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = Math.max(8, Math.min(y, innerHeight - pop.offsetHeight - 8)) + 'px';
}
const item = (ic, label, onclick, cls) => h('button.item', { onclick, class: cls }, icon(ic, 18), label);
function messageMenu(m, e) {
  if (S.me.frozen) return toast('Аккаунт заморожен: только чтение');
  const c = S.chat, mine = m.sender.id === S.me.id;
  const manager = ['owner', 'admin'].includes(c.role) && c.type !== 'direct';
  const canPost = c.type !== 'channel' || manager;
  const emojis = [...S.config.reactions, ...S.config.premiumReactions];
  popup(e.clientX - 40, e.clientY - 40, [
    h('div.emojis', emojis.map(em => {
      const locked = S.config.premiumReactions.includes(em) && !S.me.premium;
      return h('button', { class: locked ? 'locked' : '', title: locked ? 'Premium' : '', onclick: () => locked ? showPremium() : react(m, em) }, em);
    })),
    canPost && item('reply', 'Ответить', () => { S.reply = m; S.edit = null; renderComposer(true); }),
    m.text && item('copy', 'Копировать', () => navigator.clipboard.writeText(m.text).then(() => toast('Скопировано'))),
    !['gift', 'call', 'poll'].includes(m.type) && item('forward', 'Переслать', () => forward(m)),
    (c.type === 'direct' || c.type === 'saved' || manager) && item('pin', m.pinned ? 'Открепить' : 'Закрепить', guard(() => api(`/messages/${m.id}/pin`, { method: 'POST' }))),
    mine && !['gift', 'call', 'poll'].includes(m.type) && item('edit', 'Изменить', () => { S.edit = m; S.reply = null; renderComposer(true); }),
    item('check', 'Выбрать', () => { S.selected = new Set([m.id]); renderMessages(); renderComposer(); }),
    !mine && item('flag', 'Пожаловаться', () => report({ messageId: m.id })),
    (mine || manager || c.type === 'direct') && item('trash', 'Удалить', guard(async () => {
      if (await ask('Удалить сообщение?', { input: false, ok: 'Удалить у всех', danger: true })) await api('/messages/' + m.id, { method: 'DELETE' });
    }), 'danger'),
  ]);
}
function forward(m) {
  const md = modal('Переслать в…', S.chats.filter(c => c.type !== 'channel' || c.role !== 'member').map(c =>
    h('button.row', { onclick: guard(async () => { md.close(); await api(`/messages/${m.id}/forward`, { method: 'POST', body: { chatId: c.id } }); toast('Переслано в «' + c.title + '»'); }) },
      chatAvatar(c, 40), h('div.row-body', h('b', c.title)))));
}
const report = guard(async target => {
  const reason = await ask('Жалоба администратору', { placeholder: 'Что случилось?', ok: 'Отправить' });
  if (!reason) return;
  await api('/reports', { method: 'POST', body: { ...target, reason } });
  toast('Жалоба отправлена');
});

// ---- опросы и выбор нескольких ----
function pollBox(m) {
  const total = m.votes.length, mine = m.votes.find(v => v.userId === S.me.id)?.option;
  return h('div.poll', h('b', m.text), h('small', total ? `Голосов: ${total}` : 'Пока никто не голосовал'),
    m.meta.options.map((o, i) => {
      const n = m.votes.filter(v => v.option === i).length, pct = total ? Math.round(n / total * 100) : 0;
      return h('button', { class: mine === i ? 'mine' : '', onclick: guard(() => api(`/messages/${m.id}/vote`, { method: 'POST', body: { option: i } })) },
        h('i', { style: `width:${mine === undefined ? 0 : pct}%` }), h('span', o), mine !== undefined && h('em', pct + '%'));
    }));
}
function createPoll() {
  const chatId = S.chat.id;
  const question = h('input', { placeholder: 'Вопрос', maxLength: 200 });
  const options = h('div.stack');
  const add = () => { if (options.children.length < 10) options.append(h('input', { placeholder: 'Вариант ' + (options.children.length + 1), maxLength: 80 })); };
  add(); add();
  const m = modal('Новый опрос', [question, options, h('button.btn.ghost', { onclick: add }, 'Добавить вариант'), h('button.btn', { onclick: guard(async () => {
    await api(`/chats/${chatId}/polls`, { method: 'POST', body: { question: question.value, options: [...options.children].map(i => i.value) } }); m.close();
  }) }, 'Создать опрос')]);
}
function toggleSelect(id) {
  S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id);
  if (!S.selected.size) S.selected = null;
  renderMessages(); renderComposer();
}
function selectionBar() {
  const done = () => { S.selected = null; renderMessages(); renderComposer(); };
  const picked = () => S.messages.filter(m => S.selected.has(m.id));
  return h('div.composer.selection', h('button.ib', { onclick: done }, icon('close')), h('b', `Выбрано: ${S.selected.size}`),
    h('button.btn.sm.ghost', { onclick: () => { navigator.clipboard.writeText(picked().map(m => m.text).filter(Boolean).join('\n')); toast('Скопировано'); done(); } }, 'Копировать'),
    h('button.btn.sm', { onclick: () => {
      const list = picked().filter(m => !['gift', 'call', 'poll', 'system'].includes(m.type));
      const md = modal('Переслать в…', S.chats.filter(c => c.type !== 'channel' || c.role !== 'member').map(c => h('button.row', { onclick: guard(async () => {
        md.close(); done();
        for (const m of list) await api(`/messages/${m.id}/forward`, { method: 'POST', body: { chatId: c.id } });
        toast('Переслано');
      }) }, chatAvatar(c, 40), h('div.row-body', h('b', c.title)))));
    } }, 'Переслать'),
    h('button.btn.sm.danger', { onclick: guard(async () => {
      const list = picked();
      if (!await ask(`Удалить сообщения (${list.length})?`, { input: false, ok: 'Удалить у всех', danger: true })) return;
      done();
      for (const m of list) await api('/messages/' + m.id, { method: 'DELETE' });
    }) }, 'Удалить'));
}
function sendOptions(x, y, input, chatId) {
  const text = () => input.value.trim();
  popup(x, y, [
    item('mute', 'Отправить без звука', guard(async () => {
      if (!text()) return;
      await api(`/chats/${chatId}/messages`, { method: 'POST', body: { text: text(), silent: true } }); input.value = ''; drafts.delete(chatId); renderComposer(true);
    })),
    item('bell', 'Отправить позже', () => {
      if (!text()) return toast('Сначала напишите сообщение');
      const pad = n => String(n).padStart(2, '0'), d = new Date(Date.now() + 3600e3);
      const when = h('input', { type: 'datetime-local', value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` });
      const md = modal('Отправить позже', [when, h('button.btn', { onclick: guard(async () => {
        await api(`/chats/${chatId}/schedule`, { method: 'POST', body: { text: text(), at: new Date(when.value).toISOString() } });
        md.close(); input.value = ''; drafts.delete(chatId); renderComposer(true); toast('Запланировано');
      }) }, 'Запланировать')]);
    }),
    item('file', 'Запланированные', guard(async () => {
      const list = await api(`/chats/${chatId}/scheduled`);
      const md = modal('Запланированные', list.length ? list.map(s => h('div.asset', h('span.asset-name', s.text, h('small', new Date(s.send_at).toLocaleString('ru'))),
        h('button.ib', { onclick: guard(async () => { await api('/scheduled/' + s.id, { method: 'DELETE' }); md.close(); }) }, icon('trash', 16)))) : h('p.muted', 'Пусто'));
    })),
  ]);
}

// ---- ввод сообщения ----
let drafts = new Map();
const EMOJI = '😀 😂 🤣 😊 😍 🥰 😘 😎 🤩 🥳 😉 🙃 😇 🤔 🤨 😐 🙄 😴 😢 😭 😡 🤯 😱 🥶 🤝 👍 👎 👏 🙏 💪 👋 ✌️ 🤙 ❤️ 💜 💔 🔥 ✨ ⭐ 🎉 🎁 🎂 🚀 💎 👑 ⚡ 🌙 ☀️ 🐱 🐶 🍕 ☕ 🎮 🎧 📷 📌 ✅ ❌ ❓ 💯'.split(' ');
function renderComposer(focus) {
  const c = S.chat;
  if (!c || !ui.composer) return;
  if (S.me.frozen) return ui.composer.replaceChildren(h('div.readonly', 'Аккаунт заморожен администратором: доступно только чтение'));
  if (c.type === 'channel' && c.role === 'member') return ui.composer.replaceChildren(h('button.readonly', { onclick: guard(async () => {
    await api(`/chats/${c.id}/prefs`, { method: 'PATCH', body: { muted: !c.muted } }); await loadChats(); }) }, c.muted ? 'Включить уведомления' : 'Выключить уведомления'));
  if (recorder) return;
  if (S.selected) return fill(ui.composer, selectionBar());
  const chatId = c.id;
  const input = h('textarea', { rows: 1, placeholder: 'Сообщение', maxLength: 4000, value: S.edit ? S.edit.text : drafts.get(chatId) || '' });
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
  const action = h('button.send');
  const setAction = () => {
    const text = input.value.trim() || S.edit;
    action.replaceChildren(icon(text ? (S.edit ? 'check' : 'send') : 'mic'));
    action.title = text ? 'Отправить' : 'Записать голосовое';
    action.classList.toggle('has', !!text);
  };
  let lastTyping = 0;
  input.oninput = () => {
    grow(); setAction();
    if (!S.edit) drafts.set(chatId, input.value);
    if (Date.now() - lastTyping > 2500 && input.value) { lastTyping = Date.now(); S.socket.emit('typing', { chatId }); }
  };
  let busy = false;
  const submit = guard(async () => {
    const text = input.value.trim();
    if (!text && !S.edit) return record();
    if (busy) return;
    busy = true;
    try {
      if (S.edit) { await api('/messages/' + S.edit.id, { method: 'PATCH', body: { text } }); S.edit = null; drafts.delete(chatId); renderComposer(true); }
      else {
        await api(`/chats/${chatId}/messages`, { method: 'POST', body: { text, replyTo: S.reply?.id } });
        input.value = ''; drafts.delete(chatId); sound.play('send');
        if (S.reply) { S.reply = null; renderComposer(true); } else { grow(); setAction(); input.focus(); }
      }
    } finally { busy = false; }
  });
  let held = false, holdTimer;
  action.onclick = () => { if (!held) submit(); held = false; };
  action.oncontextmenu = e => { e.preventDefault(); if (input.value.trim() && !S.edit) sendOptions(e.clientX - 220, e.clientY - 180, input, chatId); };
  action.onpointerdown = e => { holdTimer = setTimeout(() => { held = true; sendOptions(e.clientX - 220, e.clientY - 180, input, chatId); }, 550); };
  action.onpointerup = action.onpointerleave = () => clearTimeout(holdTimer);
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); submit(); }
    if (e.key === 'Escape' && (S.reply || S.edit)) { S.reply = S.edit = null; renderComposer(true); }
  };
  input.onpaste = e => { if (e.clipboardData.files.length) { e.preventDefault(); sendFiles(e.clipboardData.files); } };
  const pick = (accept, asFile) => () => {
    const f = h('input', { type: 'file', multiple: true, accept, onchange: () => sendFiles(f.files, asFile) });
    f.click();
  };
  const ctx = S.edit || S.reply;
  fill(ui.composer,
    ctx && h('div.context', icon(S.edit ? 'edit' : 'reply', 18), h('div', h('b', S.edit ? 'Редактирование' : ctx.sender.name), h('span', preview(ctx))),
      h('button.ib', { onclick: () => { S.reply = S.edit = null; renderComposer(true); } }, icon('close', 16))),
    h('div.composer',
      h('button.ib', { title: 'Прикрепить', onclick: e => popup(e.clientX, e.clientY - 120, [item('video', 'Фото или видео', pick('image/*,video/*')), item('file', 'Файл', pick('', true)), c.type !== 'saved' && item('users', 'Опрос', createPoll), item('bell', 'Запланированные', () => sendOptions(e.clientX, e.clientY - 180, input, chatId))].filter(Boolean)) }, icon('clip')),
      h('div.inputwrap', input, h('button.ib', { type: 'button', title: 'Эмодзи', onclick: e => popup(e.clientX - 260, e.clientY - 280,
        h('div.picker-emoji', EMOJI.map(em => h('button', { onclick: ev => { ev.stopPropagation(); input.setRangeText(em, input.selectionStart, input.selectionEnd, 'end'); input.dispatchEvent(new Event('input')); } }, em)))) }, icon('smile'))),
      action));
  setAction(); grow();
  if (focus) input.focus();
}
async function upload(blob, name) {
  const limit = S.me.limits.file;
  if (blob.size > limit) throw new Error(`Файл больше лимита (${size(limit)})${!S.me.premium ? '. В Premium — до 50 МБ' : ''}`);
  const bar = h('i'), label = h('span', name), box = h('div.toast.upload', label, h('div', bar));
  $('#toasts').append(box);
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/upload?name=${encodeURIComponent(name)}&type=${encodeURIComponent(blob.type || 'application/octet-stream')}`);
    x.setRequestHeader('x-nexora', '1'); x.setRequestHeader('content-type', 'application/octet-stream');
    x.upload.onprogress = e => { bar.style.width = (e.loaded / e.total * 100) + '%'; };
    x.onload = () => { box.remove(); let d = {}; try { d = JSON.parse(x.responseText); } catch {} x.status === 200 ? resolve(d) : reject(new Error(d.error || 'Не удалось загрузить файл')); };
    x.onerror = () => { box.remove(); reject(new Error('Нет связи с сервером')); };
    x.send(blob);
  });
}
const sendFiles = guard(async (files, asFile) => {
  const chatId = S.chat?.id;
  if (!chatId || S.me.frozen) return;
  const reply = S.reply?.id;
  if (S.reply) { S.reply = null; renderComposer(); }
  for (const f of [...files].slice(0, 10)) {
    const up = await upload(f, f.name);
    await api(`/chats/${chatId}/messages`, { method: 'POST', body: { fileId: up.id, asFile, replyTo: reply } });
    sound.play('send');
  }
});

// ---- голосовые ----
let recorder = null;
const record = guard(async () => {
  if (recorder) return;
  if (!window.MediaRecorder || !navigator.mediaDevices) throw new Error('Запись голоса не поддерживается этим браузером');
  const chatId = S.chat.id, replyTo = S.reply?.id;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('Нет доступа к микрофону'); });
  if (S.chat?.id !== chatId) return stream.getTracks().forEach(t => t.stop());
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [], started = Date.now();
  const rec = recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
  const label = h('b', '0:00');
  const timer = setInterval(() => { label.textContent = dur((Date.now() - started) / 1000); if (Date.now() - started > 600e3) stopRecording(); }, 250);
  rec.ondataavailable = e => chunks.push(e.data);
  rec.onstop = guard(async () => {
    clearInterval(timer); stream.getTracks().forEach(t => t.stop());
    recorder = null;
    renderComposer();
    if (rec.cancelled) return;
    const blob = new Blob(chunks, { type: (rec.mimeType || type || 'audio/webm').split(';')[0] });
    const up = await upload(blob, 'voice.' + (blob.type.split('/')[1] || 'webm'));
    await api(`/chats/${chatId}/messages`, { method: 'POST', body: { fileId: up.id, voice: true, duration: (Date.now() - started) / 1000, replyTo } });
    S.reply = null; sound.play('send'); renderComposer();
  });
  rec.start();
  ui.composer.replaceChildren(h('div.composer.recording',
    h('button.ib.danger', { onclick: () => stopRecording(true), title: 'Отменить' }, icon('trash')),
    h('div.rec', h('i'), label, h('span', 'Идёт запись…')),
    h('button.send.has', { onclick: () => stopRecording(), title: 'Отправить' }, icon('send'))));
});
function stopRecording(cancel) {
  if (!recorder || recorder.state === 'inactive') return;
  recorder.cancelled = !!cancel;
  recorder.stop();
  if (cancel) recorder = null;
}

// ============ меню, профили, группы ============
function showMenu() {
  const close = () => { back.classList.add('out'); setTimeout(() => back.remove(), 200); };
  const row = (ic, label, fn, cls, extra) => h('button.item', { class: cls, onclick: () => { close(); fn(); } }, h('span.tile', icon(ic, 18)), label, extra && h('small', extra));
  const accountsBox = h('div.accounts');
  api('/accounts').then(list => fill(accountsBox,
    list.filter(a => !a.current).map(a => h('button.item', { onclick: guard(async () => { await api('/accounts/switch', { method: 'POST', body: { id: a.id } }); location.reload(); }) },
      avatar(a, 34), h('span', a.name), h('small', '@' + a.username))),
    h('button.item', { onclick: () => { close(); hangup(); S.socket.disconnect(); $('#layers').replaceChildren(); document.body.classList.remove('in-chat'); authScreen(true); } }, h('span.tile', icon('plus', 18)), 'Добавить аккаунт'))).catch(() => {});
  const back = h('div.drawer-back', { onclick: e => { if (e.target === back) close(); } },
    h('div.drawer',
      h('div.drawer-head',
        h('div.drawer-top', avatar(S.me, 68), h('button.ib', { onclick: close, 'aria-label': 'Закрыть' }, icon('close'))),
        h('b', S.me.name, badges(S.me)), h('small', '@' + S.me.username),
        S.me.number && h('small', fmtNumber(S.me.number)),
        h('button.nexid', { onclick: () => navigator.clipboard.writeText(S.me.nexId).then(() => toast('NEX ID скопирован')) }, h('b', S.me.nexId), icon('copy', 14))),
      accountsBox,
      h('nav',
        row('user', 'Мой профиль', editProfile),
        row('users', 'Друзья', showFriends),
        row('bookmark', 'Избранное', openSaved),
        row('plus', 'Новая группа', () => createChat('group')),
        row('channel', 'Новый канал', () => createChat('channel')),
        h('hr'),
        row('diamond', 'NEXORA Premium', showPremium, 'gold', S.me.premium ? 'активен' : ''),
        row('star', 'NEX Stars и подарки', showStars, '', String(S.me.stars)),
        row('gift', 'Мои подарки', () => showCollection()),
        row('diamond', 'Рынок подарков', () => showMarket()),
        h('hr'),
        row('at', 'Юзернеймы и номера', () => showAssets(ctx)),
        row('lock', 'Настройки', () => showSettings(ctx)),
        row('sound', 'Звуки и рингтоны', () => showSounds(ctx)),
        row('bell', 'Уведомления', askNotifications),
        row('install', 'Установить приложение', install),
        S.me.admin && row('shield', 'Админ-панель', () => window.open('/admin', '_blank')),
        row('logout', 'Выйти', guard(async () => { const r = await api('/logout', { method: 'POST' }); r.switched ? location.reload() : leave(); }), 'danger'))));
  $('#layers').append(back);
}
const openSaved = guard(async () => { const { id } = await api('/chats/direct/' + S.me.id, { method: 'POST' }); await loadChats(); openChat(id); });
async function askNotifications() {
  if (!window.Notification) return toast('Браузер не поддерживает уведомления. На iPhone сначала добавьте сайт на экран «Домой».');
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Уведомления включены (пока приложение открыто или свёрнуто)' : 'Уведомления запрещены в настройках браузера');
}
async function install() {
  if (installPrompt) { installPrompt.prompt(); installPrompt = null; return; }
  modal('Установка', [h('p', 'Телефон: в меню браузера выберите «Добавить на главный экран» (iPhone — кнопка «Поделиться»).'), h('p', 'Компьютер: в Chrome или Edge нажмите значок установки в адресной строке.')]);
}
function newChatMenu(e) {
  popup(e.clientX - 200, e.clientY + 12, [
    item('users', 'Новая группа', () => createChat('group')),
    item('channel', 'Новый канал', () => createChat('channel')),
    item('search', 'Найти людей', () => { ui.search.focus(); toast('Введите логин, имя или NEX ID'); }),
  ]);
}
const friendPicker = exclude => {
  const picked = new Set();
  const list = S.friends.filter(f => f.relation === 'friends' && !exclude.includes(f.user.id));
  const el = h('div.picker', list.length ? list.map(({ user: u }) => h('label.row', avatar(u, 36), h('div.row-body', h('b', u.name)),
    h('input', { type: 'checkbox', onchange: e => e.target.checked ? picked.add(u.id) : picked.delete(u.id) })))
    : h('p.muted', 'Нет друзей, которых можно добавить'));
  return { el, picked };
};
function createChat(type) {
  const title = h('input', { placeholder: type === 'group' ? 'Название группы' : 'Название канала', maxLength: 60 });
  const about = h('input', { placeholder: 'Описание (необязательно)', maxLength: 200 });
  const handle = h('input', { placeholder: 'Публичный адрес, например my_news (необязательно)', maxLength: 30, autocapitalize: 'none' });
  const p = friendPicker([]);
  const m = modal(type === 'group' ? 'Новая группа' : 'Новый канал', [title, about, handle, h('h4', 'Пригласить друзей'), p.el,
    h('button.btn', { onclick: guard(async () => {
      const { id } = await api('/chats', { method: 'POST', body: { type, title: title.value, about: about.value, handle: handle.value, members: [...p.picked] } });
      m.close(); await loadChats(); openChat(id);
    }) }, 'Создать')]);
  title.focus();
}
const showChatInfo = guard(async () => {
  const c = S.chat;
  if (c.type === 'direct') return chatActions(c, [item('user', 'Профиль', () => showProfile(c.peer.id))]);
  if (c.type === 'saved') return chatActions(c, []);
  const members = await api(`/chats/${c.id}/members`);
  const manager = c.role !== 'member';
  const owner = c.role === 'owner';
  const extra = [
    h('div.center', chatAvatar(c, 80), h('h2', c.title), c.about && h('p.muted', c.about), c.handle && h('p.accent', '@' + c.handle)),
    manager && item('plus', 'Добавить друзей', () => {
      m.close();
      const p = friendPicker(members.map(u => u.id));
      const md = modal('Добавить', [p.el, h('button.btn', { onclick: guard(async () => { await api(`/chats/${c.id}/members`, { method: 'POST', body: { members: [...p.picked] } }); md.close(); }) }, 'Добавить')]);
    }),
    members.length ? h('h4', 'Участники') : null,
    members.map(u => userRow(u, h('div.row-actions',
      u.role !== 'member' && h('small.tag', u.role === 'owner' ? 'владелец' : 'админ'),
      owner && u.role !== 'owner' && h('button.ib', { title: u.role === 'admin' ? 'Снять админа' : 'Сделать админом', onclick: guard(async e => { e.stopPropagation(); await api(`/chats/${c.id}/members/${u.id}`, { method: 'PATCH', body: { role: u.role === 'admin' ? 'member' : 'admin' } }); m.close(); }) }, icon('shield', 16)),
      manager && u.role !== 'owner' && u.id !== S.me.id && h('button.ib', { title: 'Удалить', onclick: guard(async e => { e.stopPropagation(); await api(`/chats/${c.id}/members/${u.id}`, { method: 'DELETE' }); m.close(); }) }, icon('close', 16))))),
    item('logout', owner ? 'Удалить для всех' : 'Выйти', guard(async () => {
      if (!await ask(owner ? 'Удалить чат для всех?' : 'Выйти из чата?', { input: false, danger: true, ok: owner ? 'Удалить' : 'Выйти' })) return;
      await api(`/chats/${c.id}/members/${S.me.id}`, { method: 'DELETE' }); m.close(); closeChat();
    }), 'danger'),
  ];
  const m = chatActions(c, extra);
});
function chatActions(c, extra) {
  const pref = (key, value) => guard(async () => { await api(`/chats/${c.id}/prefs`, { method: 'PATCH', body: { [key]: value } }); m.close(); await loadChats(); });
  const m = modal(c.title, [extra,
    item('pin', c.pinned ? 'Открепить чат' : 'Закрепить чат', pref('pinned', !c.pinned)),
    item('bookmark', c.archived ? 'Вернуть из архива' : 'В архив', pref('archived', !c.archived)),
    item(c.muted ? 'bell' : 'mute', c.muted ? 'Включить уведомления' : 'Выключить уведомления', pref('muted', !c.muted))]);
  return m;
}
function showFriends() {
  const group = (title, rel, buttons) => {
    const list = S.friends.filter(f => f.relation === rel);
    return list.length ? [h('h4', title), list.map(f => userRow(f.user, h('div.row-actions', buttons(f.user)), () => { m.close(); showProfile(f.user.id); }))] : null;
  };
  const act = (u, method) => guard(async e => { e.stopPropagation(); await api('/friends/' + u.id, { method }); await loadFriends(); m.close(); showFriends(); });
  const m = modal('Друзья', [
    group('Входящие заявки', 'incoming', u => [h('button.btn.sm', { onclick: act(u, 'POST') }, 'Принять'), h('button.ib', { onclick: act(u, 'DELETE') }, icon('close', 16))]),
    group('Друзья', 'friends', u => h('button.ib', { onclick: guard(async e => { e.stopPropagation(); const { id } = await api('/chats/direct/' + u.id, { method: 'POST' }); m.close(); await loadChats(); openChat(id); }) }, icon('send', 18))),
    group('Отправленные заявки', 'outgoing', u => h('button.btn.sm.ghost', { onclick: act(u, 'DELETE') }, 'Отменить')),
    !S.friends.length && h('p.muted', `Друзей пока нет. Отправьте другу свой NEX ID: ${S.me.nexId}`),
  ]);
}

const showProfile = guard(async id => {
  if (id === S.me.id) return editProfile();
  if (!id) return;
  const { user: u, relation, gifts, blocked } = await api('/users/' + id);
  const friend = async method => { await api('/friends/' + u.id, { method }); await loadFriends(); m.close(); showProfile(u.id); };
  const chat = async then => { const r = await api('/chats/direct/' + u.id, { method: 'POST' }); m.close(); await loadChats(); await openChat(r.id); then?.(); };
  const m = modal('Профиль', [
    profileHead(u),
    h('div.actions',
      h('button.act', { onclick: guard(() => chat()) }, icon('send'), 'Написать'),
      h('button.act', { onclick: guard(() => chat(() => startCall(u, false))) }, icon('phone'), 'Звонок'),
      h('button.act', { onclick: guard(() => chat(() => startCall(u, true))) }, icon('video'), 'Видео'),
      h('button.act', { onclick: () => { m.close(); giftShop(u); } }, icon('gift'), 'Подарить')),
    relation === 'none' && h('button.btn', { onclick: guard(() => friend('POST')) }, 'Добавить в друзья'),
    relation === 'incoming' && h('button.btn', { onclick: guard(() => friend('POST')) }, 'Принять заявку'),
    relation === 'outgoing' && h('button.btn.ghost', { onclick: guard(() => friend('DELETE')) }, 'Отменить заявку'),
    relation === 'friends' && item('close', 'Удалить из друзей', guard(() => friend('DELETE')), 'danger'),
    giftShelf(gifts),
    item('lock', blocked ? 'Разблокировать' : 'Заблокировать', guard(async () => { await api('/block/' + u.id, { method: blocked ? 'DELETE' : 'POST' }); await loadFriends(); m.close(); showProfile(u.id); }), 'danger'),
    item('flag', 'Пожаловаться на пользователя', () => report({ userId: u.id }), 'danger'),
  ]);
});
function profileHead(u) {
  return h('div.profile-head', { class: u.effect ? 'fx-bg-' + u.effect : '' }, avatar(u, 96), h('h2', { class: 'nc' + (u.nameColor || 0) }, u.name, badges(u)),
    u.number && h('button.number', { onclick: () => navigator.clipboard.writeText(u.number).then(() => toast('Номер скопирован')) }, fmtNumber(u.number)),
    h('p', { class: u.online ? 'accent' : 'muted' }, lastSeen(u)), u.bio && h('p', u.bio),
    h('button.nexid', { onclick: () => navigator.clipboard.writeText(u.nexId).then(() => toast('NEX ID скопирован')) }, h('span', '@' + u.username), h('b', u.nexId), icon('copy', 14)));
}
function giftShelf(gifts, onChange) {
  if (!gifts.length) return null;
  return [h('h4', `Коллекция подарков · ${gifts.length}`), h('div.gifts', gifts.map(g => {
    const def = S.config.gifts.find(x => x.type === g.type);
    return def && giftCard(def, g.attrs, h('small.serial', `${g.pinned ? '📌 ' : ''}№${g.serial}`), () => showGift(ctx, g, { own: !!onChange, onChange }));
  }))];
}

const editProfile = guard(async () => {
  const { gifts } = await api('/users/' + S.me.id);
  const me = S.me;
  const name = h('input', { value: me.name, maxLength: 40 });
  const bio = h('input', { value: me.bio, maxLength: me.limits.bio, placeholder: 'О себе' });
  const save = async body => { await api('/me', { method: 'PATCH', body }); S.me = (await api('/me')).me; renderMe(); };
  const reopen = () => { m.close(); editProfile(); };
  const pickAvatar = () => {
    const f = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', onchange: guard(async () => {
      if (!f.files[0]) return;
      const up = await upload(f.files[0], f.files[0].name);
      await save({ avatar: up.id }); reopen();
    }) });
    f.click();
  };
  const chooser = (key, options) => h('div.chips', options.map(([v, label]) => h('button', { class: (me[key] || '') === v ? 'on' : '',
    onclick: guard(async () => { if (!me.premium) return showPremium(); await save({ [key]: v }); reopen(); }) }, label)));
  const oldP = h('input', { type: 'password', placeholder: 'Старый пароль', autocomplete: 'current-password' });
  const newP = h('input', { type: 'password', placeholder: 'Новый пароль', autocomplete: 'new-password' });
  const m = modal('Мой профиль', [
    profileHead(me),
    h('div.two', h('button.btn.ghost.sm', { onclick: pickAvatar }, 'Сменить фото'), me.avatar && h('button.btn.ghost.sm', { onclick: guard(async () => { await save({ avatar: null }); reopen(); }) }, 'Убрать фото')),
    h('label', 'Имя', name), h('label', 'О себе', bio),
    h('button.btn', { onclick: guard(async () => { await save({ name: name.value, bio: bio.value }); toast('Сохранено'); reopen(); }) }, 'Сохранить'),
    h('h4', 'Значок Premium'), chooser('badge', [['', '✦'], ...Object.entries(BADGE_NAMES).map(([k, [e, t]]) => [k, `${e} ${t}`])]),
    h('h4', 'Анимация профиля'), chooser('effect', [['', 'Нет'], ['aurora', 'Аврора'], ['orbit', 'Орбита'], ['pulse', 'Пульс']]),
    h('h4', 'Эмодзи-статус · Premium'), chooser('emoji', S.config.statusEmoji.map(e => [e, e || 'Нет'])),
    h('h4', 'Цвет имени · Premium'), h('div.chips', [0, 1, 2, 3, 4, 5, 6, 7].map(i => h('button', { class: (me.nameColor || 0) === i ? 'on' : '',
      onclick: guard(async () => { if (!me.premium) return showPremium(); await save({ nameColor: i }); reopen(); }) }, h('b', { class: 'nc' + i }, 'Имя')))),
    me.premium && h('p.muted', `Premium до ${new Date(me.premiumUntil).toLocaleString('ru')}`),
    giftShelf(gifts, () => reopen()),
    h('button.btn.ghost', { onclick: () => { m.close(); showAssets(ctx); } }, icon('at', 18), 'Юзернеймы и номера +888'),
    h('details', h('summary', 'Сменить пароль'), oldP, newP, h('button.btn.ghost', { onclick: guard(async () => {
      await api('/password', { method: 'POST', body: { old: oldP.value, password: newP.value } }); oldP.value = newP.value = ''; toast('Пароль изменён');
    }) }, 'Изменить')),
  ]);
});

// ============ Premium, Stars, подарки ============
let waiting = null; // открытое окно ожидания запроса
function requestFlow(kind, amount) {
  return guard(async () => {
    const r = await api('/requests', { method: 'POST', body: { kind, amount } });
    showWaiting(r);
  })();
}
function showWaiting(r) {
  const clock = h('div.clock'), text = h('p', 'Запрос отправлен администратору. Ждём ответа…');
  const total = new Date(r.expires_at) - new Date(r.created_at), end = Date.now() + total;
  const tick = () => { const left = Math.max(0, end - Date.now()); clock.textContent = dur(Math.ceil(left / 1000)); clock.style.setProperty('--p', left / total); };
  tick();
  const timer = setInterval(tick, 250);
  const m = modal(r.kind === 'premium' ? `Premium · ${r.amount} дней` : `${r.amount} Stars`, h('div.center', clock, text), { onclose: () => { clearInterval(timer); waiting = null; } });
  waiting = { id: r.id, done: msg => { clearInterval(timer); clock.classList.add('done'); clock.textContent = ''; text.textContent = msg; } };
}
function onRequest(r) {
  const msg = {
    approved: 'Администратор одобрил запрос 🎉', granted: 'Администратор выдал это бесплатно 🎁',
    rejected: 'Администратор отклонил запрос', expired: 'Разработчик сейчас не в сети',
  }[r.status];
  if (!msg) return;
  if (waiting?.id === r.id) { waiting.done(msg); sound.play('notify'); } else notify('NEXORA', msg);
}
function showPremium() {
  let days = 30;
  const chips = h('div.plans', S.config.premiumDays.map(d => h('button', { class: d === days ? 'on' : '', onclick: e => { days = d; [...chips.children].forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, h('b', String(d)), 'дней')));
  modal('NEXORA Premium', [
    h('div.premium-hero', h('img', { src: '/icons/logo.png', alt: '' }), h('h2', 'Premium'), S.me.premium && h('p', `Активен до ${new Date(S.me.premiumUntil).toLocaleDateString('ru')}`)),
    h('ul.perks', [['👑', 'Значки, эмодзи-статус и цвет имени'], ['🌌', 'Анимации профиля и GIF-аватар'], ['💜', '8 дополнительных реакций и до 3 на сообщение'],
      ['📦', 'Файлы до 50 МБ вместо 20, хранилище 300 МБ'], ['👥', '6 аккаунтов на устройстве вместо 3'], ['🙈', 'Можно скрыть, что вы прочитали сообщение'],
      ['🎨', 'Дополнительные обои и цвета оформления'], ['📌', '20 закреплённых чатов и 100 отложенных сообщений'], ['✍️', 'Описание до 200 символов, до 50 групп и каналов']].map(([e, t]) => h('li', h('span', e), t))),
    chips,
    h('button.btn.shine', { onclick: () => requestFlow('premium', days) }, 'Получить Premium'),
    h('small.muted', 'Оплата и выдача — через администратора. Запрос ждёт ответа 2 минуты.'),
  ]);
}
const showStars = guard(async () => {
  const history_ = await api('/transactions');
  const m = modal('NEX Stars', [
    h('div.balance', icon('star', 36), h('b', String(S.me.stars)), h('span', 'ваш баланс')),
    h('button.btn.shine', { onclick: () => { m.close(); giftShop(S.me); } }, icon('gift'), 'Магазин подарков'),
    h('h4', 'Купить Stars через администратора'),
    h('div.plans', S.config.starPacks.map(n => h('button', { onclick: () => { m.close(); requestFlow('stars', n); } }, h('b', String(n)), 'Stars'))),
    h('h4', 'История операций'),
    history_.length ? history_.map(t => h('div.tx', h('span', t.note, h('small', new Date(t.created_at).toLocaleString('ru'))), h('b', { class: t.amount > 0 ? 'plus' : 'minus' }, (t.amount > 0 ? '+' : '') + t.amount))) : h('p.muted', 'Операций пока нет'),
  ]);
});
const ORDER = [['all', 'Все'], ['common', 'Обычные'], ['rare', 'Редкие'], ['epic', 'Эпические'], ['legendary', 'Легендарные']];
// кнопки-фильтры по редкости над сеткой подарков
function rarityGrid(items, card, empty) {
  let filter = 'all';
  const grid = h('div.gifts');
  const draw = () => {
    const list = items.filter(x => filter === 'all' || x.def.rarity === filter);
    fill(grid, list.length ? list.map(card) : h('p.muted', empty));
  };
  const chips = h('div.chips', ORDER.map(([k, label]) => h('button', { class: k === filter ? 'on' : '', onclick: e => { filter = k; [...chips.children].forEach(b => b.classList.toggle('on', b === e.currentTarget)); draw(); } }, label)));
  draw();
  return [chips, grid];
}
const defOf = type => S.config.gifts.find(g => g.type === type);
const giftShop = guard(async target => {
  const stock = await api('/gifts/stock');
  let to = target.id;
  const people = [S.me, ...S.friends.filter(f => f.relation === 'friends').map(f => f.user)];
  if (!people.some(u => u.id === to)) people.push(target);
  const select = h('select', { onchange: e => { to = Number(e.target.value); } }, people.map(u => h('option', { value: u.id, selected: u.id === to }, u.id === S.me.id ? 'Себе' : u.name)));
  const m = modal(`Магазин подарков · ${S.config.gifts.length}`, [
    h('label', 'Получатель', select),
    rarityGrid(S.config.gifts.map(def => ({ def })), ({ def: g }) => giftCard(g, null, [h('small', `осталось ${g.supply - (stock[g.type] || 0)}`), h('span.price', icon('star', 13), String(g.price))], guard(async () => {
      const note = await ask(`${g.name} за ${g.price} Stars`, { placeholder: 'Подпись (необязательно)', ok: 'Отправить' });
      if (note === null) return;
      const { chatId } = await api('/gifts/send', { method: 'POST', body: { type: g.type, to, note: note.slice(0, 140) } });
      m.close(); await loadChats(); openChat(chatId);
    }))),
    h('small.muted', 'Металл, камень и фон выпадают случайно. Это коллекционные предметы внутри NEXORA, не блокчейн-NFT.'),
  ], { wide: true });
});
const showCollection = guard(async () => {
  const { gifts } = await api('/users/' + S.me.id);
  const items = gifts.map(g => ({ g, def: defOf(g.type) })).filter(x => x.def);
  const kinds = new Set(items.map(x => x.g.type)).size;
  const m = modal(`Мои подарки · ${items.length}`, [
    h('p.muted', `Собрано видов: ${kinds} из ${S.config.gifts.length}`),
    rarityGrid(items, ({ g, def }) => giftCard(def, g.attrs, h('small.serial', g.price ? `продаётся: ${g.price} ★` : `${g.pinned ? '📌 ' : ''}№${g.serial}`),
      () => showGift(ctx, g, { own: true, onChange: () => { m.close(); showCollection(); } })), 'Здесь пока пусто'),
    h('button.btn', { onclick: () => { m.close(); giftShop(S.me); } }, icon('gift', 18), 'В магазин'),
  ], { wide: true });
});
const showMarket = guard(async () => {
  const items = (await api('/market')).map(g => ({ g, def: defOf(g.type) })).filter(x => x.def);
  const reopen = () => { m.close(); showMarket(); };
  const m = modal('Рынок подарков', [
    h('p.muted', `Ваш баланс: ${S.me.stars} Stars. Свой подарок выставляется из раздела «Мои подарки».`),
    rarityGrid(items, ({ g, def }) => giftCard(def, g.attrs, [h('small', g.mine ? 'ваш лот' : g.seller), h('span.price', icon('star', 13), String(g.price))],
      () => showGift(ctx, g, g.mine ? { own: true, onChange: reopen } : { buy: reopen })), 'Сейчас никто ничего не продаёт'),
  ], { wide: true });
});

