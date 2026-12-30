// Звонки 1:1 на WebRTC. Сигналинг идёт через socket.io, медиа — напрямую между устройствами (или через TURN).
import { h, $, icon, avatar, toast, dur } from './util.js';
import { play } from './sounds.js';

let socket, config, call = null;

export function initCalls(s, cfg) {
  socket = s; config = cfg;
  s.on('call:incoming', incoming);
  s.on('call:accepted', async ({ id }) => {
    if (call?.id !== id) return;
    call.stopSound(); setStatus('Соединение…');
    await makePeer();
    const offer = await call.pc.createOffer();
    await call.pc.setLocalDescription(offer);
    send({ sdp: call.pc.localDescription });
  });
  s.on('call:signal', ({ id, data }) => {
    if (call?.id !== id) return;
    // сообщения обрабатываются строго по порядку
    call.chain = call.chain.then(() => signal(data)).catch(e => console.error(e));
  });
  s.on('call:taken', ({ id }) => { if (call?.id === id && !call.accepted) close(); });
  s.on('call:end', ({ id, reason }) => { if (call?.id === id) { toast(reason); close(); } });
  s.on('disconnect', () => { if (call && !call.test) { toast('Связь с сервером потеряна, звонок завершён'); close(); } });
}
const send = data => socket.emit('call:signal', { id: call.id, data });

async function signal(data) {
  const pc = call?.pc;
  if (!pc) return;
  if (data.sdp) {
    await pc.setRemoteDescription(data.sdp);
    for (const c of call.queue.splice(0)) await pc.addIceCandidate(c);
    if (data.sdp.type === 'offer') {
      await pc.setLocalDescription(await pc.createAnswer());
      send({ sdp: pc.localDescription });
    }
  } else if (data.candidate) {
    if (pc.remoteDescription) await pc.addIceCandidate(data.candidate); else call.queue.push(data.candidate);
  }
}

async function media(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Браузер не даёт доступ к микрофону. Откройте сайт по HTTPS.');
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: 'user', width: { ideal: 1280 } } : false });
  } catch { throw new Error(video ? 'Нет доступа к камере или микрофону' : 'Нет доступа к микрофону'); }
}

async function makePeer() {
  const pc = new RTCPeerConnection({ iceServers: config.iceServers });
  call.pc = pc;
  call.local.getTracks().forEach(t => pc.addTrack(t, call.local));
  pc.onicecandidate = e => { if (e.candidate && call?.pc === pc) send({ candidate: e.candidate }); };
  pc.ontrack = e => { if (!call) return; call.remote.srcObject = e.streams[0]; call.remote.play().catch(() => {}); };
  pc.onconnectionstatechange = () => {
    if (call?.pc !== pc) return;
    if (pc.connectionState === 'connected' && !call.started) {
      call.started = Date.now(); call.ui.classList.add('live');
      call.timer = setInterval(() => setStatus(dur((Date.now() - call.started) / 1000)), 500);
    }
    if (pc.connectionState === 'failed') { toast('Не удалось соединиться напрямую. Для таких сетей нужен TURN-сервер.', { kind: 'err' }); hangup(); }
  };
}

const setStatus = t => { if (call) $('.call-status', call.ui).textContent = t; };

function screen(peer, video, status) {
  const remote = h('video.remote', { autoplay: true, playsInline: true });
  const localEl = h('video.local', { autoplay: true, playsInline: true, muted: true, onloadedmetadata: e => e.target.classList.add('on') });
  const controls = h('div.call-controls');
  const ui = h('div.call', { class: video ? 'video' : '' }, remote, localEl,
    h('div.call-info', avatar(peer, 112), h('h2', peer.name), h('p.call-status', status)), controls);
  $('#layers').append(ui);
  return { ui, remote, localEl, controls };
}
const round = (ic, label, onclick, cls = '') => h('button.round', { class: cls, onclick, title: label, 'aria-label': label }, icon(ic, 24));

function activeControls() {
  const toggle = (kind, on, off, label) => {
    const track = call.local.getTracks().find(t => t.kind === kind);
    const b = round(on, label, () => { track.enabled = !track.enabled; b.replaceChildren(icon(track.enabled ? on : off, 24)); b.classList.toggle('off', !track.enabled); });
    return track && b;
  };
  call.controls.replaceChildren(...[
    toggle('audio', 'mic', 'micOff', 'Микрофон'),
    call.video && toggle('video', 'video', 'videoOff', 'Камера'),
    call.video && !call.test && navigator.mediaDevices.getDisplayMedia && round('screen', 'Демонстрация экрана', share),
    round('phone', 'Завершить', hangup, 'end'),
  ].filter(Boolean));
}
async function share() {
  const sender = call.pc?.getSenders().find(s => s.track?.kind === 'video');
  if (!sender) return;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const track = stream.getVideoTracks()[0];
    call.screen = track;
    await sender.replaceTrack(track);
    track.onended = () => sender.replaceTrack(call?.local.getVideoTracks()[0] || null);
  } catch {}
}

function close() {
  if (!call) return;
  call.stopSound(); clearInterval(call.timer);
  call.local?.getTracks().forEach(t => t.stop()); call.screen?.stop();
  call.pc?.close(); call.ui.remove(); call = null;
}
export function hangup() {
  if (!call) return;
  if (call.id && !call.test) socket.emit('call:end', { id: call.id });
  close();
}

export async function startCall(peer, video) {
  if (call) return toast('Вы уже в звонке');
  let local;
  try { local = await media(video); } catch (e) { return toast(e.message, { kind: 'err' }); }
  const s = screen(peer, video, 'Вызов…');
  const mine = call = { ...s, video, local, queue: [], chain: Promise.resolve(), stopSound: () => {}, accepted: true };
  call.localEl.srcObject = local;
  activeControls();
  socket.emit('call:invite', { to: peer.id, video }, async res => {
    if (call !== mine) { if (res.id) socket.emit('call:end', { id: res.id }); return; }
    if (res.error) { toast(res.error, { kind: 'err' }); return close(); }
    call.id = res.id;
    const stop = await play('outgoing', { loop: true });
    if (call === mine && !call.pc) call.stopSound = stop; else stop();
  });
}

async function ringUi(peer, video, label, onAccept, onReject, extra) {
  const s = screen(peer, video, label);
  const mine = call = { ...s, ...extra, video, queue: [], chain: Promise.resolve(), stopSound: () => {} };
  call.controls.append(round('phone', 'Отклонить', onReject, 'end'), round(video ? 'video' : 'phone', 'Принять', onAccept, 'accept'));
  navigator.vibrate?.([300, 200, 300]);
  const stop = await play('ringtone', { loop: true });
  if (call === mine && !call.accepted) call.stopSound = stop; else stop();
}

function incoming({ id, from, video }) {
  if (call) return socket.emit('call:end', { id });
  ringUi(from, video, video ? 'Входящий видеозвонок' : 'Входящий звонок', async () => {
    if (call.accepted) return;
    call.accepted = true; call.stopSound(); setStatus('Соединение…');
    try { call.local = await media(video); } catch (e) { toast(e.message, { kind: 'err' }); return hangup(); }
    if (!call) return;
    call.localEl.srcObject = call.local;
    await makePeer();
    activeControls();
    socket.emit('call:accept', { id }, res => { if (res.error) { toast(res.error); close(); } });
  }, hangup, { id });
}

// Показ интерфейса звонка и мелодии без собеседника (для демонстрации).
export function testCall(video) {
  if (call) return;
  ringUi({ name: 'Тестовый звонок', effect: 'pulse' }, video, 'Проверка мелодии и экрана вызова', async () => {
    call.accepted = true; call.stopSound();
    try { call.local = await media(video); } catch (e) { toast(e.message, { kind: 'err' }); return close(); }
    if (!call) return;
    call.localEl.srcObject = call.local; call.ui.classList.add('live');
    setStatus('Тест: проверьте камеру и микрофон');
    activeControls();
  }, close, { test: true });
}
