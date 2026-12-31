// Экраны: юзы и номера, настройки, приватность, устройства, чёрный список, звуки.
import { h, fill, api, toast, guard, modal, ask, icon, avatar, size } from './util.js';
import * as sound from './sounds.js';

const post = (path, body = {}) => api(path, { method: 'POST', body });
const fmtNumber = n => n ? n.replace(/^\+888(\d{4})(\d+)$/, '+888 $1 $2').replace(/^\+888(\d)/, '+888 $1') : '';
export { fmtNumber };
const copy = v => navigator.clipboard.writeText(v).then(() => toast('Скопировано'));

export const showAssets = guard(async (ctx) => {
  const body = h('div.stack');
  const m = modal('Юзернеймы и номера', body);
  const draw = guard(async () => {
    const a = await api('/assets');
    const me = ctx.me();
    const name = h('input', { placeholder: 'новый_юзернейм', maxLength: 24, autocapitalize: 'none' });
    const digits = h('input', { placeholder: 'свои цифры, 4–8', maxLength: 8, inputMode: 'numeric' });
    const run = (fn, ok) => guard(async () => { await fn(); if (ok) toast(ok); await ctx.refreshMe(); await draw(); });
    const buy = (text, price, fn) => run(async () => {
      if (!await ask(`${text} за ${price} Stars?`, { input: false, ok: 'Купить' })) throw new Error('Отменено');
      await fn();
    }, 'Готово');
    const item = x => {
      const active = x.kind === 'username' ? x.value === a.username : x.value === a.number;
      const label = x.kind === 'username' ? '@' + x.value : fmtNumber(x.value);
      return h('div.asset', h('button.asset-name', { onclick: () => copy(label) }, label, active && h('small', 'активен')),
        !(active && x.kind === 'username') && h('button.btn.sm.ghost', { onclick: run(() => post(`/assets/${x.id}/use`)) }, active ? 'Скрыть' : 'Выбрать'),
        !(active && x.kind === 'username') && h('button.btn.sm.ghost', { onclick: guard(async () => {
          const to = await ask(`Передать ${label}`, { placeholder: '@юзернейм, NEX ID или номер получателя', ok: 'Передать' });
          if (!to) return;
          await run(() => post(`/assets/${x.id}/transfer`, { to }), 'Передано')();
        }) }, 'Передать'));
    };
    const names = a.list.filter(x => x.kind === 'username'), numbers = a.list.filter(x => x.kind === 'number');
    fill(body,
      h('div.balance-line', icon('star', 16), `${me.stars} Stars`),
      h('h4', 'Юзернейм'),
      names.length ? names.map(item) : h('div.asset', h('span.asset-name', '@' + a.username, h('small', 'активен'))),
      h('div.inline', name, h('button.btn.sm', { onclick: () => buy('Сменить юзернейм на @' + name.value.trim(), a.prices.username, () => post('/username', { value: name.value }))() }, `${a.prices.username} ★`)),
      h('p.muted.small', 'Старый юзернейм остаётся в коллекции: его можно вернуть или передать.'),
      h('h4', 'Анонимный номер +888'),
      numbers.map(item),
      h('button.btn', { onclick: buy('Случайный номер', a.prices.numberRandom, () => post('/numbers')) }, `Случайный номер · ${a.prices.numberRandom} ★`),
      h('div.inline', h('span.prefix', '+888'), digits, h('button.btn.sm', { onclick: () => {
        if (!/^\d{4,8}$/.test(digits.value)) return toast('Введите от 4 до 8 цифр', { kind: 'err' });
        buy(`Номер +888 ${digits.value}`, a.prices.numberCustom, () => post('/numbers', { digits: digits.value }))();
      } }, `${a.prices.numberCustom} ★`)),
      h('p.muted.small', 'Номер внутренний для NEXORA: по нему можно найти вас в поиске. Позвонить на него из телефонной сети нельзя.'));
  });
  draw();
});

export const WALLPAPERS = [['pattern', 'Узор'], ['plain', 'Без узора'], ['dusk', 'Сумерки', true], ['ocean', 'Океан', true], ['ember', 'Угли', true], ['forest', 'Лес', true]];
export const ACCENTS = [['violet', '#8b5cf6'], ['blue', '#3b82f6', true], ['emerald', '#10b981', true], ['rose', '#f43f5e', true], ['amber', '#f59e0b', true]];
const prefs = () => { try { return JSON.parse(localStorage.getItem('nx-look')) || {}; } catch { return {}; } };
export function applyLook(premium) {
  const p = prefs(), d = document.documentElement;
  const allowed = (list, id) => list.find(x => x[0] === id && (premium || !x[2])) ? id : list[0][0];
  d.dataset.wall = allowed(WALLPAPERS, p.wall); d.dataset.accent = allowed(ACCENTS, p.accent);
  d.style.setProperty('--msg-size', (p.size || 14.5) + 'px');
}
const setLook = (k, v, premium) => { try { localStorage.setItem('nx-look', JSON.stringify({ ...prefs(), [k]: v })); } catch {} applyLook(premium); };

export function showSettings(ctx) {
  const row = (ic, label, fn) => h('button.item', { onclick: fn }, h('span.tile', icon(ic, 18)), label);
  modal('Настройки', [
    row('smile', 'Оформление чатов', () => showLook(ctx)),
    row('lock', 'Приватность', () => showPrivacy(ctx)),
    row('close', 'Чёрный список', showBlocks),
    row('install', 'Устройства и сеансы', showSessions),
    row('sound', 'Звуки и рингтоны', () => showSounds(ctx)),
    !ctx.me().admin && row('trash', 'Удалить аккаунт', guard(async () => {
      const password = await ask('Удаление без возврата. Введите пароль.', { ok: 'Удалить аккаунт', danger: true });
      if (password) await post('/delete-account', { password });
    })),
  ]);
}
function showLook(ctx) {
  const premium = ctx.me().premium;
  const chips = (key, list, render) => {
    const box = h('div.chips', list.map(x => h('button', { class: document.documentElement.dataset[key] === x[0] ? 'on' : '', onclick: e => {
      if (x[2] && !premium) return ctx.showPremium();
      setLook(key, x[0], premium); [...box.children].forEach(b => b.classList.toggle('on', b === e.currentTarget));
    } }, render(x), x[2] && !premium && ' 🔒')));
    return box;
  };
  modal('Оформление', [
    h('h4', 'Обои чата'), chips('wall', WALLPAPERS, x => x[1]),
    h('h4', 'Цвет акцента'), chips('accent', ACCENTS, x => h('span.dot', { style: 'background:' + x[1] })),
    h('label', 'Размер текста сообщений', h('input', { type: 'range', min: 13, max: 19, step: .5, value: prefs().size || 14.5, oninput: e => setLook('size', Number(e.target.value), premium) })),
  ]);
}
function showPrivacy(ctx) {
  const me = ctx.me(), p = me.privacy;
  const select = (label, key, options) => h('label', label, h('select', { onchange: guard(async e => { await api('/privacy', { method: 'PATCH', body: { [key]: e.target.value } }); await ctx.refreshMe(); }) },
    options.map(([v, t]) => h('option', { value: v, selected: p[key] === v }, t))));
  const hide = h('input', { type: 'checkbox', checked: p.hideRead, onchange: guard(async () => {
    if (!me.premium) { hide.checked = false; return ctx.showPremium(); }
    await api('/privacy', { method: 'PATCH', body: { hideRead: hide.checked } }); await ctx.refreshMe();
  }) });
  modal('Приватность', [
    select('Кто видит, когда я в сети', 'seen', [['everyone', 'Все'], ['nobody', 'Никто']]),
    select('Кто может мне писать', 'messages', [['everyone', 'Все'], ['friends', 'Только друзья']]),
    select('Кто может мне звонить', 'calls', [['friends', 'Друзья'], ['nobody', 'Никто']]),
    h('label.switch', 'Не показывать, что я прочитал (Premium)', hide),
  ]);
}
const showBlocks = guard(async () => {
  const list = await api('/blocks');
  const m = modal('Чёрный список', list.length ? list.map(u => h('div.row', avatar(u, 40), h('div.row-body', h('b', u.name)),
    h('button.btn.sm.ghost', { onclick: guard(async () => { await api('/block/' + u.id, { method: 'DELETE' }); m.close(); showBlocks(); }) }, 'Разблокировать')))
    : h('p.muted', 'Список пуст'));
});
const device = ua => `${/iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Устройство'} · ${/Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'браузер'}`;
const showSessions = guard(async () => {
  const list = await api('/sessions');
  const m = modal('Устройства', [list.map(s => h('div.asset', h('span.asset-name', device(s.ua), h('small', s.current ? 'это устройство' : new Date(s.at).toLocaleString('ru'))))),
    list.length > 1 && h('button.btn.danger', { onclick: guard(async () => { await api('/sessions', { method: 'DELETE' }); m.close(); toast('Другие сеансы завершены'); }) }, 'Завершить все другие сеансы')]);
});

export function showSounds(ctx) {
  const rows = h('div.stack');
  let stop = null;
  const stopAll = () => { stop?.(); stop = null; };
  const listen = async (kind, override) => { stopAll(); stop = await sound.play(kind, { force: true, override }); };
  const draw = guard(async () => {
    const own = await sound.tracks();
    const file = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav,.ogg', multiple: true, hidden: true, onchange: guard(async () => {
      for (const f of file.files) await sound.addTrack(f);
      toast('Добавлено в «Мои треки»'); await draw();
    }) });
    const events = Object.entries(sound.KINDS).map(([kind, title]) => {
      const names = Object.keys(sound.PRESETS[kind]);
      const current = sound.settings[kind] || names[0];
      const select = h('select', { onchange: e => { sound.settings[kind] = e.target.value; sound.save(); listen(kind); } },
        h('optgroup', { label: 'Стандартные' }, names.map(n => h('option', { value: n, selected: current === n }, n))),
        own.length ? h('optgroup', { label: 'Мои треки' }, own.map(t => h('option', { value: t.id, selected: current === t.id }, t.name))) : null);
      return h('div.sound-row', h('b', title), h('div', select, h('button.ib', { title: 'Прослушать', onclick: () => listen(kind) }, icon('play', 16))));
    });
    fill(rows,
      h('button.btn', { onclick: () => file.click() }, icon('plus', 18), 'Загрузить свой MP3'), file,
      own.length ? [h('h4', 'Мои треки'), own.map(t => h('div.asset', h('button.asset-name', { onclick: () => listen('ringtone', t.id) }, t.name, h('small', size(t.blob.size))),
        h('button.btn.sm', { onclick: () => { sound.settings.ringtone = t.id; sound.save(); toast('Это ваш рингтон'); draw(); } }, sound.settings.ringtone === t.id ? '✓ Рингтон' : 'На звонок'),
        h('button.ib', { title: 'Удалить', onclick: guard(async () => { stopAll(); await sound.removeTrack(t.id); await draw(); }) }, icon('trash', 16))))] : null,
      events);
  });
  draw();
  modal('Звуки и рингтоны', [
    h('label.switch', 'Звуки включены', h('input', { type: 'checkbox', checked: sound.settings.enabled, onchange: e => { sound.settings.enabled = e.target.checked; sound.save(); stopAll(); } })),
    h('label', 'Громкость', h('input', { type: 'range', min: 0, max: 1, step: .05, value: sound.settings.volume, oninput: e => { sound.settings.volume = Number(e.target.value); sound.save(); } })),
    h('button.btn.ghost', { onclick: stopAll }, icon('pause', 18), 'Остановить'),
    rows,
    h('p.muted.small', 'Свои треки хранятся только на этом устройстве. Стандартные звуки — из Android (Apache 2.0).'),
    h('button.btn.ghost', { onclick: () => { stopAll(); ctx.testCall(); } }, icon('phone', 18), 'Показать экран входящего звонка'),
  ], { onclose: stopAll });
}
