// Встроенные звуки синтезируются WebAudio (оригинальные), свои файлы хранятся на устройстве в IndexedDB.
export const KINDS = { ringtone: 'Входящий звонок', outgoing: 'Гудки при вызове', message: 'Новое сообщение', send: 'Отправка', notify: 'Уведомление' };
// мелодии: [нота в Гц, старт, длительность]
export const PRESETS = {
  ringtone: {
    'Небула':   { wave: 'triangle', len: 2.4, notes: [[523,0,.3],[659,.15,.3],[784,.3,.3],[1047,.45,.6],[784,1,.25],[988,1.15,.7]] },
    'Пульс':    { wave: 'square',   len: 1.8, notes: [[440,0,.12],[440,.2,.12],[660,.4,.25],[440,.8,.12],[880,1,.3]] },
    'Кристалл': { wave: 'sine',     len: 2.6, notes: [[1319,0,.5],[1109,.25,.5],[880,.5,.5],[1319,.75,.9],[1760,1.2,.9]] },
  },
  outgoing: { 'Гудок': { wave: 'sine', len: 3, notes: [[425,0,1]] }, 'Волна': { wave: 'sine', len: 2.4, notes: [[392,0,.5],[523,.3,.7]] } },
  message: { 'Капля': { wave: 'sine', len: .4, notes: [[880,0,.1],[1320,.07,.18]] }, 'Звон': { wave: 'triangle', len: .5, notes: [[1568,0,.35],[2093,.05,.35]] } },
  send: { 'Взмах': { wave: 'sine', len: .2, notes: [[600,0,.06],[900,.04,.08]] } },
  notify: { 'Аккорд': { wave: 'triangle', len: .8, notes: [[523,0,.5],[659,.08,.5],[784,.16,.5]] } },
};
const load = () => { try { return JSON.parse(localStorage.getItem('nx-sound')) || {}; } catch { return {}; } };
export const settings = { enabled: true, volume: .7, ...load() };
export const save = () => { try { localStorage.setItem('nx-sound', JSON.stringify(settings)); } catch {} };

let ctx;
const audio = () => { ctx ||= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
addEventListener('pointerdown', () => { try { audio(); } catch {} }, { once: true });

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('nexora', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('sounds');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('sounds', mode), req = fn(tx.objectStore('sounds'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
export const getCustom = k => idb('readonly', s => s.get(k)).catch(() => null);
export async function setCustom(kind, file) {
  if (file.size > 5 * 1048576) throw new Error('Звук должен быть меньше 5 МБ');
  if (!file.type.startsWith('audio/')) throw new Error('Нужен аудиофайл (mp3, wav, ogg, m4a)');
  await idb('readwrite', s => s.put({ name: file.name, blob: file }, kind));
}
export const removeCustom = k => idb('readwrite', s => s.delete(k));

function synth(preset) {
  const a = audio(), t = a.currentTime + .02, out = a.createGain();
  out.gain.value = settings.volume * (preset.wave === 'square' ? .12 : .3);
  out.connect(a.destination);
  for (const [f, at, d] of preset.notes) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = preset.wave; o.frequency.value = f;
    g.gain.setValueAtTime(0, t + at);
    g.gain.linearRampToValueAtTime(1, t + at + .015);
    g.gain.exponentialRampToValueAtTime(.001, t + at + d);
    o.connect(g).connect(out); o.start(t + at); o.stop(t + at + d + .02);
  }
  return () => out.disconnect();
}

// возвращает функцию остановки
export async function play(kind, { loop = false, force = false } = {}) {
  if (!settings.enabled && !force) return () => {};
  try {
    const custom = await getCustom(kind);
    if (custom) {
      const url = URL.createObjectURL(custom.blob), el = new Audio(url);
      el.loop = loop; el.volume = settings.volume;
      const stop = () => { el.pause(); URL.revokeObjectURL(url); };
      el.onended = () => URL.revokeObjectURL(url);
      await el.play();
      if (!loop) setTimeout(stop, 15000);
      return stop;
    }
    const set = PRESETS[kind], preset = set[settings[kind]] || Object.values(set)[0];
    let stopNote = synth(preset);
    const timer = loop && setInterval(() => { stopNote = synth(preset); }, preset.len * 1000);
    return () => { clearInterval(timer); stopNote(); };
  } catch { return () => {}; }
}
