// Postgres (DATABASE_URL) или встроенный PGlite. Всё лежит в отдельной схеме "nexora",
// поэтому базу можно делить с другими проектами.
import pg from 'pg';

const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS nexora;
SET search_path TO nexora;
CREATE TABLE IF NOT EXISTS users(
  id serial PRIMARY KEY, nex_id text UNIQUE NOT NULL, username text UNIQUE NOT NULL,
  display_name text NOT NULL, bio text NOT NULL DEFAULT '', pass_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user', status text NOT NULL DEFAULT 'active',
  premium_until timestamptz, badge text NOT NULL DEFAULT '', effect text NOT NULL DEFAULT '',
  stars int NOT NULL DEFAULT 0, avatar text, demo boolean NOT NULL DEFAULT false,
  is_bot boolean NOT NULL DEFAULT false, demo_owner int,
  created_at timestamptz NOT NULL DEFAULT now(), last_seen timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(
  token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS friends(
  a int NOT NULL REFERENCES users(id) ON DELETE CASCADE, b int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending', PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS chats(
  id serial PRIMARY KEY, type text NOT NULL, title text NOT NULL DEFAULT '', about text NOT NULL DEFAULT '',
  handle text UNIQUE, direct_key text UNIQUE, demo_owner int, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS members(
  chat_id int NOT NULL REFERENCES chats(id) ON DELETE CASCADE, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member', last_read bigint NOT NULL DEFAULT 0,
  muted boolean NOT NULL DEFAULT false, pinned boolean NOT NULL DEFAULT false, PRIMARY KEY(chat_id,user_id));
CREATE TABLE IF NOT EXISTS files(
  id text PRIMARY KEY, owner_id int REFERENCES users(id) ON DELETE SET NULL, name text NOT NULL,
  mime text NOT NULL, size int NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS file_chunks(
  file_id text NOT NULL REFERENCES files(id) ON DELETE CASCADE, n int NOT NULL, data bytea NOT NULL, PRIMARY KEY(file_id,n));
CREATE TABLE IF NOT EXISTS messages(
  id bigserial PRIMARY KEY, chat_id int NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sender_id int REFERENCES users(id) ON DELETE SET NULL, type text NOT NULL DEFAULT 'text',
  text text NOT NULL DEFAULT '', file_id text, reply_to bigint, forwarded_from text, meta text,
  pinned boolean NOT NULL DEFAULT false, deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), edited_at timestamptz);
CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id,id);
CREATE INDEX IF NOT EXISTS messages_file ON messages(file_id);
CREATE TABLE IF NOT EXISTS reactions(
  message_id bigint NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, emoji text NOT NULL, PRIMARY KEY(message_id,user_id));
CREATE TABLE IF NOT EXISTS requests(
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL, amount int NOT NULL, status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, resolved_at timestamptz);
CREATE TABLE IF NOT EXISTS transactions(
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount int NOT NULL, note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS gift_stock(type text PRIMARY KEY, minted int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS gifts(
  id serial PRIMARY KEY, type text NOT NULL, serial int NOT NULL,
  owner_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id int REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS reports(
  id serial PRIMARY KEY, reporter_id int REFERENCES users(id) ON DELETE SET NULL,
  target_id int REFERENCES users(id) ON DELETE CASCADE, snapshot text NOT NULL DEFAULT '',
  reason text NOT NULL, status text NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit(
  id serial PRIMARY KEY, admin text NOT NULL, action text NOT NULL, target text NOT NULL DEFAULT '',
  details text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE users ADD COLUMN IF NOT EXISTS login text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS number text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS emoji text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS name_color int NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_seen text NOT NULL DEFAULT 'everyone';
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_msg text NOT NULL DEFAULT 'everyone';
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_calls text NOT NULL DEFAULT 'friends';
ALTER TABLE users ADD COLUMN IF NOT EXISTS hide_read boolean NOT NULL DEFAULT false;
UPDATE users SET login=username WHERE login IS NULL;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ua text NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE members ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS silent boolean NOT NULL DEFAULT false;
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS attrs text NOT NULL DEFAULT '{}';
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS price int;
ALTER TABLE reactions DROP CONSTRAINT IF EXISTS reactions_pkey;
ALTER TABLE reactions ADD CONSTRAINT reactions_pkey PRIMARY KEY(message_id,user_id,emoji);
CREATE TABLE IF NOT EXISTS assets(
  id serial PRIMARY KEY, kind text NOT NULL, value text NOT NULL,
  owner_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, UNIQUE(kind,value));
CREATE TABLE IF NOT EXISTS blocks(
  a int NOT NULL REFERENCES users(id) ON DELETE CASCADE, b int NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS scheduled(
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id int NOT NULL REFERENCES chats(id) ON DELETE CASCADE, text text NOT NULL, send_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS votes(
  message_id bigint NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, option int NOT NULL, PRIMARY KEY(message_id,user_id));
CREATE TABLE IF NOT EXISTS app_settings(key text PRIMARY KEY, value text NOT NULL);
`;

export let persistent = false;
let run;

export async function initDb() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const ssl = /render\.com|sslmode=require/.test(url) ? { rejectUnauthorized: true } : undefined;
    const pool = new pg.Pool({ connectionString: url, ssl, max: 5, options: '-c search_path=nexora' });
    pool.on('error', e => console.error('pg pool', e.message));
    await pool.query(SCHEMA);
    run = (sql, p) => pool.query(sql, p);
    persistent = true;
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const db = new PGlite(process.env.DATA_DIR || './data-v2');
    await db.exec(SCHEMA);
    run = (sql, p) => db.query(sql, p);
  }
}

export const q = async (sql, params = []) => (await run(sql, params)).rows;
export const one = async (sql, params = []) => (await q(sql, params))[0];
