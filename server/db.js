'use strict';

/**
 * 数据库层（node:sqlite，Node 22+ 内置，无需安装依赖）
 * 所有 SQL 都集中在这里，方便后续迁移、审查。
 */

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PROJECT_ROOT = path.join(__dirname, '..');
// 默认数据放在项目 data/ 下；测试/构建演示站时可用 NOTE_SHARE_DATA 指向独立目录，避免动到真实数据
const DATA_DIR = process.env.NOTE_SHARE_DATA ? path.resolve(process.env.NOTE_SHARE_DATA) : path.join(PROJECT_ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  author_id INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('note', 'question', 'answer', 'avatar')),
  note_id INTEGER,
  question_id INTEGER,
  answer_id INTEGER,
  owner_id INTEGER,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  FOREIGN KEY (answer_id) REFERENCES answers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  author_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  best_answer_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  author_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 一对一答疑预约：学长/同学发布「可答疑时段」，其他同学预约，双方确认后完成
CREATE TABLE IF NOT EXISTS tutor_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  helper_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  topic TEXT NOT NULL,
  time_text TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reserved', 'done')),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (helper_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tutor_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_id INTEGER NOT NULL,
  learner_id INTEGER NOT NULL,
  question TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'done', 'cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (slot_id) REFERENCES tutor_slots(id) ON DELETE CASCADE,
  FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notes_created ON notes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_note ON files(note_id);
CREATE INDEX IF NOT EXISTS idx_files_question ON files(question_id);
CREATE INDEX IF NOT EXISTS idx_files_answer ON files(answer_id);
CREATE INDEX IF NOT EXISTS idx_questions_created ON questions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_questions_author ON questions(author_id);
CREATE INDEX IF NOT EXISTS idx_answers_question ON answers(question_id);
CREATE INDEX IF NOT EXISTS idx_tutor_slots_created ON tutor_slots(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tutor_slots_helper ON tutor_slots(helper_id);
CREATE INDEX IF NOT EXISTS idx_tutor_bookings_slot ON tutor_bookings(slot_id);
CREATE INDEX IF NOT EXISTS idx_tutor_bookings_learner ON tutor_bookings(learner_id);
-- 同一个时段同时只能有一条生效中的预约（已取消的旧记录不占位）
CREATE UNIQUE INDEX IF NOT EXISTS idx_tutor_active_booking ON tutor_bookings(slot_id) WHERE status IN ('pending', 'confirmed');
`;

let dbInstance = null;

function openDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, 'classnote.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // 修复旧版本遗留的答疑状态：已采纳最佳回答的问题应为 resolved；有回答但未采纳的应为 answered
  db.exec(`
    UPDATE questions SET status = 'resolved' WHERE best_answer_id IS NOT NULL AND status <> 'resolved';
    UPDATE questions SET status = 'answered'
      WHERE best_answer_id IS NULL AND status = 'open'
        AND EXISTS (SELECT 1 FROM answers a WHERE a.question_id = questions.id);
  `);
  dbInstance = db;
  return db;
}

function getMeta(key) {
  const db = openDb();
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setMeta(key, value) {
  const db = openDb();
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

function tx(fn) {
  const db = openDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { openDb, getMeta, setMeta, tx, DATA_DIR, UPLOAD_DIR, PROJECT_ROOT };
