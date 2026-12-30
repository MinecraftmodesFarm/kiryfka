import { h, $, fill, api, toast, guard, modal, ask } from './util.js';

let tab = 'stats', timer;
const when = d => d ? new Date(d).toLocaleString('ru') : '—';
const post = (path, body = {}) => api('/admin' + path, { method: 'POST', body });

boot();
async function boot() {
  try { await api('/admin/stats'); shell(); } catch { loginScreen(); }
}
function loginScreen() {
  clearInterval(timer);
  $('#layers').replaceChildren();
  const login = h('input', { placeholder: 'Логин администратора', autocomplete: 'username', autocapitalize: 'none' });
  const pass = h('input', { placeholder: 'Пароль', type: 'password', autocomplete: 'current-password' });
  const err = h('p.error');
  $('#root').replaceChildren(h('div.auth', h('form.card', { onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    try { await post('/login', { username: login.value, password: pass.value }); shell(); } catch (x) { err.textContent = x.message; }
  } }, h('img.logo', { src: '/icons/logo.png', alt: '' }), h('h2', 'Админ-панель'), login, pass, err, h('button.btn', 'Войти'), h('a', { href: '/' }, 'В мессенджер'))));
}
const TABS = { stats: 'Обзор', users: 'Аккаунты', requests: 'Запросы', reports: 'Жалобы', audit: 'Журнал' };
let body, query = '';
function shell() {
  const nav = h('nav.tabs', Object.entries(TABS).map(([k, t]) => h('button', { class: k === tab ? 'on' : '', onclick: e => {
    tab = k; [...nav.children].forEach(b => b.classList.toggle('on', b === e.currentTarget)); draw(); } }, t)));
  body = h('div');
  $('#root').replaceChildren(h('div.adm', h('header', h('img', { src: '/icons/logo.png', alt: '' }), h('h1', 'NEXORA · Админ'),
    h('a.btn.sm.ghost', { href: '/' }, 'Мессенджер'),
    h('button.btn.sm.ghost', { onclick: guard(async () => { await post('/logout'); loginScreen(); }) }, 'Выйти')), nav, body));
  draw();
  clearInterval(timer);
  // запросы живут 2 минуты — обновляем сами
  timer = setInterval(() => { if (!document.hidden && (tab === 'stats' || tab === 'requests')) draw(); }, 4000);
}
let ticket = 0;
async function draw() {
  const mine = ++ticket, current = tab;
  try {
    const nodes = await VIEWS[current]();
    if (mine === ticket) fill(body, nodes);
  } catch (e) { if (e.status === 401) loginScreen(); else toast(e.message, { kind: 'err' }); }
}
let lastPending = 0;
const VIEWS = {
  async stats() {
    const s = await api('/admin/stats');
    if (s.pending > lastPending) toast('Ожидает запросов: ' + s.pending);
    lastPending = s.pending;
    return [h('div.stats', [['Сейчас онлайн', s.online], ['Аккаунтов', s.users], ['Premium', s.premium], ['Заблокировано', s.banned], ['Сообщений', s.messages], ['Запросов ждут', s.pending], ['Открытых жалоб', s.reports], ['Демо-гостей', s.demos]]
      .map(([t, v]) => h('div.stat', h('b', String(v)), h('span', t)))),
      !s.persistent && h('p.line', { style: 'margin-top:12px' }, '⚠️ Используется временная база: после перезапуска сервера данные пропадут. Добавьте переменную DATABASE_URL (см. README).')];
  },
  async users() {
    const list = h('div.tbl');
    let t;
    const load = guard(async () => {
      const users = await api('/admin/users?q=' + encodeURIComponent(query));
      list.replaceChildren(...users.map(u => h('div.line',
        h('div.grow', h('b', u.name, ' ', u.role === 'admin' && '🔨'), h('small', `@${u.username} · ${u.nexId} · ID ${u.id}`)),
        u.online && h('span.pill.on', 'онлайн'), u.premiumUntil && h('span.pill.prem', 'Premium'), u.demo && h('span.pill', 'демо'),
        u.status !== 'active' && h('span.pill', { class: u.status }, u.status === 'banned' ? 'бан' : 'заморожен'),
        h('span.pill', `★ ${u.stars}`), h('button.btn.sm', { onclick: () => profile(u.id, load) }, 'Открыть'))));
      if (!users.length) list.replaceChildren(h('p.muted', 'Никого не найдено'));
    });
    const search = h('input', { placeholder: 'Поиск по логину, NEX ID или номеру ID', type: 'search', value: query, oninput: () => { query = search.value; clearTimeout(t); t = setTimeout(load, 250); } });
    await load();
    return [search, list];
  },
  async requests() {
    const rows = await api('/admin/requests');
    const act = (r, a) => guard(async () => { await post(`/requests/${r.id}/${a}`); toast('Готово'); draw(); });
    return h('div.tbl', rows.length ? rows.map(r => {
      const pending = r.status === 'pending' && new Date(r.expires_at) > new Date();
      return h('div.line', h('div.grow', h('b', r.kind === 'premium' ? `Premium на ${r.amount} дн.` : `${r.amount} Stars`), h('small', `@${r.username} · ${when(r.created_at)}`)),
        h('span.pill', { class: r.status }, { pending: 'ждёт', approved: 'одобрен', rejected: 'отклонён', granted: 'выдан бесплатно', expired: 'истёк' }[r.status]),
        pending && [h('button.btn.sm', { onclick: act(r, 'approve') }, 'Одобрить'), h('button.btn.sm.ghost', { onclick: act(r, 'grant') }, 'Бесплатно'), h('button.btn.sm.danger', { onclick: act(r, 'reject') }, 'Отклонить')]);
    }) : h('p.muted', 'Запросов пока не было'));
  },
  async reports() {
    const rows = await api('/admin/reports');
    return h('div.tbl', rows.length ? rows.map(r => h('div.line',
      h('div.grow', h('b', `@${r.reporter || '—'} → @${r.target || 'удалён'}`), h('div', r.reason), r.snapshot && h('small', 'Сообщение: ' + r.snapshot), h('small', when(r.created_at))),
      h('span.pill', { class: r.status }, r.status === 'open' ? 'открыта' : 'закрыта'),
      r.target_id && h('button.btn.sm.ghost', { onclick: () => profile(r.target_id, draw) }, 'Профиль'),
      r.status === 'open' && h('button.btn.sm', { onclick: guard(async () => { await post(`/reports/${r.id}/close`); draw(); }) }, 'Закрыть'))) : h('p.muted', 'Жалоб нет'));
  },
  async audit() {
    const rows = await api('/admin/audit');
    return h('div.tbl', rows.map(r => h('div.line', h('div.grow', h('b', r.action), ' ', r.target, r.details && h('small', r.details)), h('small', `${r.admin} · ${when(r.created_at)}`))));
  },
};
const profile = guard(async (id, refresh) => {
  const u = await api('/admin/users/' + id);
  const run = (action, data, confirmText) => guard(async () => {
    if (confirmText && !await ask(confirmText, { input: false, danger: true, ok: 'Да' })) return;
    await post(`/users/${u.id}/${action}`, data);
    toast('Готово'); m.close(); refresh?.();
    if (action !== 'delete') profile(u.id, refresh);
  });
  const stars = h('input', { type: 'number', placeholder: 'Сколько Stars (минус — списать)' });
  const isAdmin = u.role === 'admin';
  const m = modal(`${u.name} · @${u.username}`, [
    h('p.muted', `${u.nexId} · ID ${u.id} · ${u.status === 'active' ? 'активен' : u.status === 'banned' ? 'заблокирован' : 'заморожен'}`),
    u.bio && h('p', u.bio),
    h('p', `Создан: ${when(u.createdAt)}`, h('br'), `Был в сети: ${u.online ? 'сейчас' : when(u.lastSeen)}`, h('br'),
      `Сообщений: ${u.messages} · друзей: ${u.friends} · подарков: ${u.gifts} · жалоб: ${u.reports}`, h('br'),
      `Stars: ${u.stars} · Premium: ${u.premiumUntil ? 'до ' + when(u.premiumUntil) : 'нет'}`),
    h('h4', 'Выдать Premium'), h('div.plans', [7, 30, 90, 365].map(d => h('button', { onclick: run('premium', { days: d }) }, h('b', String(d)), 'дней'))),
    u.premiumUntil && h('button.btn.ghost', { onclick: run('unpremium') }, 'Снять Premium'),
    h('h4', 'Stars'), stars, h('button.btn.ghost', { onclick: () => run('stars', { amount: Number(stars.value) })() }, 'Начислить / списать'),
    !isAdmin && [h('h4', 'Модерация'),
      h('div.two', u.status === 'frozen' ? h('button.btn.ghost', { onclick: run('unfreeze') }, 'Разморозить') : h('button.btn.ghost', { onclick: run('freeze') }, 'Заморозить'),
        u.status === 'banned' ? h('button.btn.ghost', { onclick: run('unban') }, 'Разбанить') : h('button.btn.danger', { onclick: run('ban', {}, 'Заблокировать аккаунт?') }, 'Бан')),
      h('button.btn.danger', { onclick: run('delete', {}, 'Удалить аккаунт навсегда?') }, 'Удалить аккаунт')],
    u.transactions.length ? [h('h4', 'Последние операции'), u.transactions.map(t => h('div.tx', h('span', t.note, h('small', when(t.created_at))), h('b', String(t.amount))))] : null,
  ]);
});
