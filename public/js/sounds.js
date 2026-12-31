// Настоящие звуки из Android (AOSP, Apache 2.0) и свои файлы пользователя (хранятся на устройстве в IndexedDB).
export const KINDS = { ringtone: 'Входящий звонок', outgoing: 'Гудки при вызове', message: 'Сообщение в открытом чате', notify: 'Уведомление', send: 'Отправка' };
const set = (prefix, names) => Object.fromEntries(names.map(n => [n[0].toUpperCase() + n.slice(1), `/sounds/${prefix}-${n}.mp3`]));
export const PRESETS = {
  ringtone: set('ring', ['orion', 'lyra', 'pegasus', 'luna', 'ganymede', 'atria', 'dione', 'callisto']),
  outgoing: { 'Телефонные гудки': 'tone' },
  message: set('msg', ['tethys', 'europa', 'io', 'rhea', 'titan']),
  notify: set('ntf', ['elara', 'ceres', 'iapetus']),
  send: set('send', ['tap', 'tick', 'soft']),
};
const load = () => { try { return JSON.parse(localStorage.getItem('nx-sound')) || {}; } catch { return {}; } };
export const settings = { enabled: true, volume: .8, ...load() };
export const save = () => { try { localStorage.setItem('nx-sound', JSON.stringify(settings)); } catch {} };

// ---- свои звуки: библиотека треков и выбор для каждого события ----
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('nexora-sounds', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('tracks', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('tracks', mode), req = fn(tx.objectStore('tracks'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
export const tracks = () => idb('readonly', s => s.getAll()).catch(() => []);
export async function addTrack(file) {
  if (file.size > 15 * 1048576) throw new Error('Файл должен быть меньше 15 МБ');
  if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(file.name)) throw new Error('Нужен аудиофайл: mp3, m4a, wav, ogg');
  const id = 'own:' + Date.now() + Math.random().toString(36).slice(2, 7);
  await idb('readwrite', s => s.put({ id, name: file.name.replace(/\.[^.]+$/, ''), blob: file }));
  return id;
}
export const removeTrack = id => idb('readwrite', s => s.delete(id));

// Гудки телефонной сети: 425 Гц, 1 с сигнал, 3 с пауза.
let ctx;
function ringback() {
  ctx ||= new AudioContext(); ctx.resume();
  const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
  const osc = ctx.createOscillator(); osc.frequency.value = 425; osc.connect(gain); osc.start();
  const level = settings.volume * .14;
  const beep = () => { const t = ctx.currentTime; gain.gain.setTargetAtTime(level, t, .01); gain.gain.setTargetAtTime(0, t + 1, .01); };
  beep(); const timer = setInterval(beep, 4000);
  return () => { clearInterval(timer); try { osc.stop(); } catch {} gain.disconnect(); };
}

// возвращает функцию остановки; override — конкретный трек (для прослушивания)
export async function play(kind, { loop = false, force = false, override } = {}) {
  if (!settings.enabled && !force) return () => {};
  try {
    const chosen = override || settings[kind];
    let src = PRESETS[kind][chosen] || Object.values(PRESETS[kind])[0], url;
    if (String(chosen).startsWith('own:')) {
      const track = (await tracks()).find(t => t.id === chosen);
      if (track) src = url = URL.createObjectURL(track.blob);
    }
    if (src === 'tone') {
      const stop = ringback();
      if (!loop) setTimeout(stop, 1200);
      return stop;
    }
    const el = new Audio(src);
    el.loop = loop; el.volume = settings.volume;
    const stop = () => { el.pause(); if (url) URL.revokeObjectURL(url); };
    el.onended = () => url && URL.revokeObjectURL(url);
    await el.play();
    if (!loop) setTimeout(stop, 12000);
    return stop;
  } catch { return () => {}; }
}
