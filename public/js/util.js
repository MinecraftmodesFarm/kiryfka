export const $ = (s, el = document) => el.querySelector(s);
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (props instanceof Node || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}

const P = {
  menu: 'M4 7h16M4 12h16M4 17h16', down: 'M6 9l6 6 6-6', chat: 'M4 5h16v11H9l-5 4z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3', at: 'M12 8a4 4 0 100 8 4 4 0 000-8zM16 12v2a3 3 0 006 0v-2a10 10 0 10-4 8', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  send: 'M4 12l16-8-6 16-3-6z', clip: 'M20 11l-8 8a5 5 0 01-7-7l9-9a3.5 3.5 0 015 5l-9 9a2 2 0 01-3-3l8-8',
  mic: 'M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3', micOff: 'M4 4l16 16M9 9v2a3 3 0 005 2M15 10V6a3 3 0 00-6-1M5 11a7 7 0 0011 5.700M12 18v3',
  phone: 'M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  video: 'M3 7h12v10H3zM15 11l6-4v10l-6-4', videoOff: 'M3 7h12v10H3zM15 11l6-4v10l-6-4M3 3l18 18',
  screen: 'M3 5h18v12H3zM8 21h8M12 17v4', more: 'M12 5h.01M12 12h.01M12 19h.01', plus: 'M12 5v14M5 12h14',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 11a3.500 3.500 0 000-7M18 14a6 6 0 014 6',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0', channel: 'M3 10v4h3l8 5V5l-8 5zM18 9a4 4 0 010 6',
  bookmark: 'M6 3h12v18l-6-4-6 4z', star: 'M12 3l2.700 5.800 6.300.700-4.700 4.300 1.300 6.200-5.600-3.200L6.400 20l1.300-6.200L3 9.500l6.300-.700z',
  diamond: 'M6 4h12l3 5-9 11L3 9zM3 9h18M9 4l3 16 3-16', sound: 'M4 9v6h4l5 4V5L8 9zM17 9a5 5 0 010 6M20 6a9 9 0 010 12',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4', logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10', pin: 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8',
  reply: 'M10 7L4 12l6 5M4 12h9a7 7 0 017 7', forward: 'M14 7l6 5-6 5M20 12h-9a7 7 0 00-7 7', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', flag: 'M5 21V4h13l-3 4 3 4H5', gift: 'M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7S10 3 8 4s0 3 4 3c4 0 6-2 4-3s-4 3-4 3',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14', file: 'M6 3h8l4 4v14H6zM14 3v4h4', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z', install: 'M5 4h14v16H5zM12 8v7M9 12l3 3 3-3', check: 'M5 13l4 4L19 7', checks: 'M2 13l4 4L16 7M11 16l1 1L22 7',
  mute: 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6', smile: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 14s1.500 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
};
export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('class', 'ic ic-' + name);
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', P[name]); s.append(p);
  return s;
}
// replaceChildren, который пропускает false/null
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
export function svg(markup, cls) { // только для наших статичных картинок
  const t = document.createElement('template');
  t.innerHTML = markup;
  const el = t.content.firstElementChild;
  if (cls) el.setAttribute('class', cls);
  return el;
}
const HAMMER = '<svg viewBox="0 0 24 24" width="16" height="16"><g transform="rotate(-45 12 12)"><rect x="10.6" y="8" width="2.8" height="15" rx="1.4" fill="#c9a46a"/><path d="M5 3.5h11.5c2 0 3.6 1.1 4.5 3.2V9c-.9-.9-2-1.3-3.5-1.3H5a1 1 0 01-1-1V4.5a1 1 0 011-1z" fill="#d9d6e8"/></g></svg>';
const BADGE = {
  crown: ['👑', 'Корона'], gem: ['💎', 'Самоцвет'], bolt: ['⚡', 'Молния'], comet: ['☄️', 'Комета'], flame: ['🔥', 'Пламя'],
};
export const BADGE_NAMES = BADGE;
export function badges(u) {
  return [
    u.verified && h('span.badge.verified', { title: 'Подтверждённый аккаунт' }, '✓'),
    u.emoji && h('span.badge', u.emoji),
    u.admin && h('span.badge.hammer', { title: 'Администратор NEXORA' }, svg(HAMMER)),
    u.premium && h('span.badge.prem', { title: 'NEXORA Premium' }, BADGE[u.badge]?.[0] || '✦'),
  ];
}
const hue = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
export function avatar(u, size = 44, opts = {}) {
  const name = u.name || u.title || '?';
  const inner = u.avatar ? h('img', { src: '/file/' + u.avatar, alt: '' })
    : opts.icon ? icon(opts.icon, size * .5) : h('span', [...name][0]?.toUpperCase() || '?');
  return h('div.ava', { class: (u.effect ? 'fx-' + u.effect : '') + (opts.online ? ' is-online' : ''), style: `--s:${size}px;--h:${240 + hue(name) % 100}` }, h('div.ava-in', inner));
}

export async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch('/api' + path, {
    method, headers: { 'x-nexora': '1', ...(body ? { 'content-type': 'application/json' } : raw ? { 'content-type': 'application/octet-stream' } : {}) },
    body: raw || (body && JSON.stringify(body)),
  }).catch(() => { throw new Error('Нет связи с сервером'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || (res.status === 413 ? 'Файл слишком большой' : 'Ошибка')), { status: res.status });
  return data;
}

export function toast(text, { title, onclick, kind } = {}) {
  const t = h('div.toast', { class: kind || '', onclick: () => { onclick?.(); t.remove(); } }, title && h('b', title), h('span', text));
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 4500);
}
export const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, { kind: 'err' }); } };

export function modal(title, body, { wide, onclose } = {}) {
  const box = h('div.modal', { class: wide ? 'wide' : '' },
    h('header', h('h3', title), h('button.ib', { onclick: () => close(), 'aria-label': 'Закрыть' }, icon('close'))),
    h('div.modal-body', body));
  const back = h('div.backdrop', { onclick: e => { if (e.target === back) close(); } }, box);
  let closed = false;
  function close() {
    if (closed) return; closed = true;
    back.classList.add('out'); setTimeout(() => back.remove(), 180); onclose?.();
  }
  $('#layers').append(back);
  return { close, body: box.querySelector('.modal-body') };
}
export function ask(title, { value = '', placeholder, ok = 'Готово', danger, input = true, text } = {}) {
  return new Promise(resolve => {
    let result = null;
    const field = input && h('textarea', { value, placeholder: placeholder || '', rows: 3 });
    const m = modal(title, [text && h('p.muted', text), field,
      h('button.btn', { class: danger ? 'danger' : '', onclick: () => { result = input ? field.value.trim() : true; m.close(); } }, ok)],
      { onclose: () => resolve(result) });
    if (field) field.focus(); // field === false в окнах без ввода
  });
}

export const time = d => new Date(d).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
export const day = d => {
  const x = new Date(d), now = new Date();
  if (x.toDateString() === now.toDateString()) return 'Сегодня';
  if (x.toDateString() === new Date(now - 864e5).toDateString()) return 'Вчера';
  return x.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: x.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};
export const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(n / 1024)) + ' КБ';
export const dur = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const lastSeen = u => u.hiddenSeen ? 'был(а) недавно' : u.online ? 'в сети' : u.lastSeen ? `был(а) ${day(u.lastSeen).toLowerCase()} в ${time(u.lastSeen)}` : 'не в сети';
// **жирный**, __курсив__, ~~зачёркнутый~~, ||спойлер||, `код` и ссылки
const MARKS = /(https?:\/\/[^\s]+|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\|\|[^|\n]+\|\||`[^`\n]+`)/g;
export function rich(text) {
  return text.split(MARKS).map((p, i) => {
    if (!(i % 2)) return p;
    if (p.startsWith('http')) return h('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p);
    if (p.startsWith('`')) return h('code', p.slice(1, -1));
    const inner = p.slice(2, -2);
    if (p.startsWith('||')) return h('span.spoiler', { onclick: e => { e.stopPropagation(); e.currentTarget.classList.add('open'); } }, inner);
    return h(p.startsWith('**') ? 'b' : p.startsWith('__') ? 'i' : 's', inner);
  });
}
export function linkify(text) {
  return text.split(/(https?:\/\/[^\s]+)/g).map((p, i) => i % 2 ? h('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p) : p);
}
