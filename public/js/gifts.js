// Карточки подарков. 3D-движок загружается только когда нужен.
import { h, $, fill, api, toast, guard, modal, ask, day, icon } from './util.js';

export const RARITY = { common: 'Обычный', rare: 'Редкий', epic: 'Эпический', legendary: 'Легендарный' };
const BACK = [['#3a3a46', '#17171d'], ['#2b3a7a', '#0d1026'], ['#6b1d35', '#1f0a12'], ['#14594a', '#07201b'], ['#6d28d9', '#0f5b63'], ['#0e6ba8', '#052238'], ['#c2531f', '#3a0d2e'], ['#5b7fa6', '#111c33'], ['#c8961f', '#3d2704']];
let engine, queue = Promise.resolve();
const load = () => engine ||= import('/vendor/gifts3d.js').catch(e => { engine = null; throw e; });
export const backdrop = attrs => { const [a, b] = BACK[attrs?.backdrop || 0]; return `--b1:${a};--b2:${b}`; };

export function giftArt(type, attrs) {
  const img = h('img.gift-art', { alt: '', draggable: false });
  // по одной картинке за кадр, чтобы телефон не подвисал на большой витрине
  load().then(m => { queue = queue.then(() => new Promise(done => requestAnimationFrame(() => { try { img.src = m.thumbnail(type, attrs); } finally { done(); } }))).catch(() => {}); }).catch(() => { img.alt = '🎁'; });
  return img;
}
export function giftCard(def, attrs, extra, onclick) {
  return h('button.gift', { class: def.rarity, style: attrs ? backdrop(attrs) : '', onclick, type: 'button' }, giftArt(def.type, attrs), h('b', def.name), extra);
}

// полноэкранный просмотр с живой моделью и характеристиками
export function showGift(ctx, gift, { own, onChange, buy } = {}) {
  const def = ctx.config.gifts.find(x => x.type === gift.type);
  if (!def) return;
  const T = ctx.config.traits;
  const canvas = h('canvas.gift-live');
  const row = (label, key) => { const [name, chance] = T[key][gift.attrs?.[key] || 0]; return h('div.trait', h('span', label), h('b', name), h('em', chance + '%')); };
  const act = (fn) => guard(async () => { await fn(); });
  const m = modal(def.name, [
    h('div.gift-stage', { style: backdrop(gift.attrs) }, canvas, h('small', 'Крутите пальцем или мышью')),
    h('div.traits',
      h('div.trait', h('span', 'Редкость'), h('b', { class: 'rar ' + def.rarity }, RARITY[def.rarity])),
      h('div.trait', h('span', 'Экземпляр'), h('b', `№${gift.serial} из ${def.supply}`)),
      row('Металл', 'metal'), row('Камень', 'stone'), row('Фон', 'backdrop'),
      gift.from !== undefined && h('div.trait', h('span', 'От'), h('b', gift.from || 'удалённый аккаунт')),
      gift.at && h('div.trait', h('span', 'Получен'), h('b', day(gift.at)))),
    gift.note && h('p.center', '«' + gift.note + '»'),
    buy && h('button.btn', { onclick: act(async () => {
      if (!await ask(`Купить «${def.name}» за ${gift.price} Stars?`, { input: false, ok: 'Купить' })) return;
      await api(`/gifts/${gift.id}/buy`, { method: 'POST', body: { price: gift.price } }); m.close(); toast('Подарок ваш'); buy();
    }) }, icon('star', 18), `Купить за ${gift.price} Stars`),
    own && [
      h('div.two',
        h('button.btn', { onclick: () => {
          const friends = ctx.friends.filter(f => f.relation === 'friends');
          const pick = modal('Кому передать', friends.length ? friends.map(({ user }) => h('button.item', { onclick: act(async () => {
            await api(`/gifts/${gift.id}/transfer`, { method: 'POST', body: { to: user.id } });
            pick.close(); m.close(); toast('Подарок передан'); onChange?.();
          }) }, user.name)) : h('p.muted', 'Сначала добавьте друзей'));
        } }, icon('forward', 18), 'Передать'),
        h('button.btn.ghost', { onclick: act(async () => { await api(`/gifts/${gift.id}/pin`, { method: 'POST' }); m.close(); onChange?.(); }) }, icon('pin', 18), gift.pinned ? 'Открепить' : 'Закрепить')),
      h('button.btn.ghost', { onclick: act(async () => {
        let price = null;
        if (!gift.price) {
          const v = await ask('Цена в Stars', { placeholder: 'Например, ' + def.price * 2, ok: 'Выставить', text: 'Покупатель заплатит эту сумму, вы получите на 5% меньше.' });
          if (!v) return;
          price = Number(v);
        }
        await api(`/gifts/${gift.id}/sell`, { method: 'POST', body: { price } }); m.close(); toast(price ? 'Выставлено на рынок' : 'Снято с продажи'); onChange?.();
      }) }, icon('diamond', 18), gift.price ? `Снять с продажи (${gift.price} ★)` : 'Продать на рынке'),
      h('button.btn.ghost', { onclick: act(async () => {
        const stars = Math.floor(def.price * .7);
        if (!await ask(`Обменять на ${stars} Stars? Подарок исчезнет.`, { input: false, ok: 'Обменять', danger: true })) return;
        await api(`/gifts/${gift.id}/convert`, { method: 'POST' }); m.close(); toast(`Получено ${stars} Stars`); onChange?.();
      }) }, icon('star', 18), `Обменять на ${Math.floor(def.price * .7)} Stars`),
    ],
  ]);
  load().then(x => { if (canvas.isConnected) x.mount(canvas, gift.type, gift.attrs); }).catch(() => toast('Не удалось загрузить 3D', { kind: 'err' }));
}
