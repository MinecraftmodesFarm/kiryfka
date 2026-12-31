// Файлы лежат в базе кусками по 256 КБ: память сервера не зависит от размера файла.
import crypto from 'node:crypto';
import { q, one } from './db.js';
import * as C from './core.js';

const CHUNK = 256 * 1024;
const TOTAL_CAP = 600 * 1024 * 1024; // общий потолок, чтобы не переполнить бесплатную базу
let uploading = 0;

export async function saveUpload(req, user) {
  const limit = C.limits(user).file;
  const declared = Number(req.headers['content-length']) || 0;
  if (declared > limit) C.fail(413, `Файл больше лимита ${limit / 1048576} МБ`);
  const used = await one(`SELECT COALESCE(SUM(size) FILTER (WHERE owner_id=$1),0)::bigint AS mine, COALESCE(SUM(size),0)::bigint AS total FROM files`, [user.id]);
  if (Number(used.mine) + declared > (C.isPremium(user) ? 300e6 : 100e6)) C.fail(413, 'Ваше хранилище заполнено. Удалите старые файлы.');
  if (Number(used.total) + declared > TOTAL_CAP) C.fail(413, 'Хранилище сервера заполнено');
  if (uploading >= 4) C.fail(429, 'Сервер занят загрузками, повторите через пару секунд');
  uploading++;
  const id = crypto.randomUUID();
  const name = String(req.query.name || 'file').replace(/[\x00-\x1f\\/]/g, '_').slice(0, 120);
  const mime = String(req.query.type || 'application/octet-stream').slice(0, 100);
  try {
    await q('INSERT INTO files(id,owner_id,name,mime,size) VALUES($1,$2,$3,$4,0)', [id, user.id, name, mime]);
    let buf = [], len = 0, n = 0, size = 0;
    const flush = async () => {
      if (!len) return;
      const data = Buffer.concat(buf, len);
      buf = []; len = 0;
      await q('INSERT INTO file_chunks(file_id,n,data) VALUES($1,$2,$3)', [id, n++, data]);
    };
    // пока идёт запись в базу, чтение из сети приостановлено
    for await (const part of req) {
      size += part.length;
      if (size > limit) C.fail(413, `Файл больше лимита ${limit / 1048576} МБ`);
      let at = 0;
      while (at < part.length) {
        const piece = part.subarray(at, at + CHUNK - len);
        buf.push(piece); len += piece.length; at += piece.length;
        if (len === CHUNK) await flush();
      }
    }
    await flush();
    if (!size) C.fail(400, 'Пустой файл');
    await q('UPDATE files SET size=$1 WHERE id=$2', [size, id]);
    return { id, name, mime, size };
  } catch (e) {
    await q('DELETE FROM files WHERE id=$1', [id]).catch(() => {});
    throw e;
  } finally { uploading--; }
}

export async function serveFile(req, res) {
  const u = await C.sessionUser(req.headers.cookie);
  if (!u) return res.sendStatus(401);
  const f = await one(`SELECT id,name,mime,size FROM files f WHERE id=$1 AND (owner_id=$2
    OR EXISTS(SELECT 1 FROM users WHERE avatar=f.id)
    OR EXISTS(SELECT 1 FROM messages x JOIN members m ON m.chat_id=x.chat_id AND m.user_id=$2 WHERE x.file_id=f.id AND x.deleted=false))`,
    [req.params.id, u.id]);
  if (!f) return res.sendStatus(404);
  // в браузере открываются только безопасные медиа, остальное скачивается
  const inline = /^(image\/(png|jpe?g|webp|gif)|video\/(mp4|webm|quicktime)|audio\/[\w.+-]+)(;.*)?$/.test(f.mime);
  res.set({
    'Content-Type': inline ? f.mime : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'Cache-Control': 'private, max-age=86400', 'Accept-Ranges': 'bytes',
  });
  let start = 0, end = f.size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, f.size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(Number(range[2]), f.size - 1);
    if (start > end) return res.status(416).set('Content-Range', `bytes */${f.size}`).end();
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${f.size}`);
  }
  res.set('Content-Length', String(end - start + 1));
  for (let n = Math.floor(start / CHUNK); n <= Math.floor(end / CHUNK) && !res.destroyed; n++) {
    const row = await one('SELECT data FROM file_chunks WHERE file_id=$1 AND n=$2', [f.id, n]);
    if (!row) break;
    const piece = Buffer.from(row.data).subarray(Math.max(0, start - n * CHUNK), Math.min(CHUNK, end - n * CHUNK + 1));
    if (!res.write(piece)) await new Promise(done => { const go = () => { res.off('drain', go); res.off('close', go); done(); }; res.on('drain', go); res.on('close', go); });
  }
  res.end();
}
