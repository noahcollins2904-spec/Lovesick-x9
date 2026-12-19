'use strict'
const path = require('path')
const Database = require('better-sqlite3')
const { DATA_DIR } = require('./config')

const db = new Database(path.join(DATA_DIR, 'bot.db'))
db.pragma('journal_mode = WAL')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  tg_id INTEGER PRIMARY KEY,
  access INTEGER NOT NULL DEFAULT 0,
  plan TEXT NOT NULL DEFAULT 'FREE',
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  tg_id INTEGER PRIMARY KEY,
  phone TEXT,
  keyword TEXT,
  destination TEXT,
  status TEXT NOT NULL DEFAULT 'offline',
  auto INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id INTEGER NOT NULL,
  chat_jid TEXT NOT NULL,
  chat_name TEXT,
  sender_jid TEXT,
  kind TEXT NOT NULL,
  mime TEXT,
  file_path TEXT NOT NULL,
  caption TEXT,
  size INTEGER,
  revealed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pending (
  tg_id INTEGER PRIMARY KEY,
  state TEXT NOT NULL,
  payload TEXT
);
CREATE INDEX IF NOT EXISTS idx_media_tg ON media (tg_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_chat ON media (tg_id, chat_jid, revealed);
`)

const now = () => Date.now()

module.exports = {
  raw: db,

  ensureUser(tgId) {
    db.prepare(
      'INSERT INTO users (tg_id, created_at) VALUES (?, ?) ON CONFLICT(tg_id) DO NOTHING'
    ).run(tgId, now())
    return this.getUser(tgId)
  },

  getUser(tgId) {
    return db.prepare('SELECT * FROM users WHERE tg_id = ?').get(tgId)
  },

  setAccess(tgId, on) {
    this.ensureUser(tgId)
    db.prepare('UPDATE users SET access = ? WHERE tg_id = ?').run(on ? 1 : 0, tgId)
  },

  setPlan(tgId, plan) {
    this.ensureUser(tgId)
    db.prepare('UPDATE users SET plan = ? WHERE tg_id = ?').run(plan, tgId)
  },

  setAdmin(tgId, on) {
    this.ensureUser(tgId)
    db.prepare('UPDATE users SET is_admin = ? WHERE tg_id = ?').run(on ? 1 : 0, tgId)
  },

  getSession(tgId) {
    return db.prepare('SELECT * FROM sessions WHERE tg_id = ?').get(tgId)
  },

  upsertSession(tgId) {
    db.prepare(
      'INSERT INTO sessions (tg_id, created_at) VALUES (?, ?) ON CONFLICT(tg_id) DO NOTHING'
    ).run(tgId, now())
    return this.getSession(tgId)
  },

  setStatus(tgId, status) {
    this.upsertSession(tgId)
    db.prepare('UPDATE sessions SET status = ? WHERE tg_id = ?').run(status, tgId)
  },

  setPhone(tgId, phone) {
    this.upsertSession(tgId)
    db.prepare('UPDATE sessions SET phone = ? WHERE tg_id = ?').run(phone, tgId)
  },

  setKeyword(tgId, keyword) {
    this.upsertSession(tgId)
    db.prepare('UPDATE sessions SET keyword = ? WHERE tg_id = ?').run(keyword, tgId)
  },

  setDestination(tgId, dest) {
    this.upsertSession(tgId)
    db.prepare('UPDATE sessions SET destination = ? WHERE tg_id = ?').run(dest, tgId)
  },

  setAuto(tgId, on) {
    this.upsertSession(tgId)
    db.prepare('UPDATE sessions SET auto = ? WHERE tg_id = ?').run(on ? 1 : 0, tgId)
  },

  insertMedia(row) {
    const info = db
      .prepare(
        `INSERT INTO media (tg_id, chat_jid, chat_name, sender_jid, kind, mime, file_path, caption, size, created_at)
         VALUES (@tg_id, @chat_jid, @chat_name, @sender_jid, @kind, @mime, @file_path, @caption, @size, @created_at)`
      )
      .run({ ...row, created_at: now() })
    return Number(info.lastInsertRowid)
  },

  getMedia(id) {
    return db.prepare('SELECT * FROM media WHERE id = ?').get(id)
  },

  lastMedia(tgId, chatJid, limit = 1) {
    return db
      .prepare(
        'SELECT * FROM media WHERE tg_id = ? AND chat_jid = ? ORDER BY created_at DESC LIMIT ?'
      )
      .all(tgId, chatJid, limit)
  },

  unrevealed(tgId, chatJid) {
    return db
      .prepare(
        'SELECT * FROM media WHERE tg_id = ? AND chat_jid = ? AND revealed = 0 ORDER BY created_at ASC'
      )
      .all(tgId, chatJid)
  },

  markRevealed(ids) {
    const stmt = db.prepare('UPDATE media SET revealed = 1 WHERE id = ?')
    for (const id of ids) stmt.run(id)
  },

  recentMedia(tgId, limit = 10) {
    return db
      .prepare('SELECT * FROM media WHERE tg_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(tgId, limit)
  },

  mediaByUser(tgId) {
    return db.prepare('SELECT id, file_path FROM media WHERE tg_id = ?').all(tgId)
  },

  deleteMedia(id) {
    db.prepare('DELETE FROM media WHERE id = ?').run(id)
  },

  deleteMediaByUser(tgId) {
    db.prepare('DELETE FROM media WHERE tg_id = ?').run(tgId)
  },

  setPending(tgId, state, payload = null) {
    db.prepare(
      `INSERT INTO pending (tg_id, state, payload) VALUES (?, ?, ?)
       ON CONFLICT(tg_id) DO UPDATE SET state = excluded.state, payload = excluded.payload`
    ).run(tgId, state, payload ? JSON.stringify(payload) : null)
  },

  getPending(tgId) {
    const row = db.prepare('SELECT * FROM pending WHERE tg_id = ?').get(tgId)
    if (!row) return null
    return { state: row.state, payload: row.payload ? JSON.parse(row.payload) : null }
  },

  clearPending(tgId) {
    db.prepare('DELETE FROM pending WHERE tg_id = ?').run(tgId)
  },

  purgeOlderThan(ms) {
    const cutoff = now() - ms
    const rows = db.prepare('SELECT id, file_path FROM media WHERE created_at < ?').all(cutoff)
    db.prepare('DELETE FROM media WHERE created_at < ?').run(cutoff)
    return rows
  },
}