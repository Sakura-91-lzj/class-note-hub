'use strict';

/**
 * 业务 API 处理函数（与 HTTP 框架无关，便于单元测试）
 * 约定：每个函数返回 { status, body }，出错时抛出 HttpError
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDb } = require('./db');
const auth = require('./auth');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MAX_TITLE = 80;
const MAX_TEXT = 20000;
const MAX_TAGS = 8;
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 单文件 5MB

const ALLOWED_MIME = new Map([
  ['.pdf', 'application/pdf'],
  ['.txt', 'text/plain'],
  ['.md', 'text/markdown'],
  ['.doc', 'application/msword'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.ppt', 'application/vnd.ms-powerpoint'],
  ['.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['.xls', 'application/vnd.ms-excel'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.zip', 'application/zip'],
  ['.csv', 'text/csv'],
]);

const TEXT_ORIGINAL = ['.txt', '.md', '.csv'];

function str(v, name, { required = false, max = MAX_TITLE } = {}) {
  const s = (v === undefined || v === null) ? '' : String(v).trim();
  if (required && !s) throw new HttpError(400, `请填写${name}`);
  if (s.length > max) throw new HttpError(400, `${name}过长（最多 ${max} 字）`);
  return s;
}

function listToArray(v) {
  if (Array.isArray(v)) return v;
  return String(v || '').split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean);
}

function normalizeTags(v) {
  const arr = listToArray(v).map((t) => String(t).slice(0, 20)).filter(Boolean);
  return [...new Set(arr)].slice(0, MAX_TAGS);
}

function parseTags(json) {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function now() {
  return Date.now();
}

function saveUploadedFiles(files, { kind, noteId = null, questionId = null, answerId = null, ownerId }) {
  const db = openDb();
  const saved = [];
  const written = [];
  for (const f of files) {
    const ext = path.extname(f.filename || '').toLowerCase();
    if (!ALLOWED_MIME.has(ext)) throw new HttpError(400, `不支持的文件类型：${ext || '未知'}`);
    if (f.size === 0) throw new HttpError(400, '文件内容为空');
    if (f.size > MAX_FILE_BYTES) throw new HttpError(400, `文件超过大小上限（5MB）：${f.filename}`);
    const buf = f.buffer;
    const stored = crypto.randomUUID() + ext;
    const full = path.join(require('./db').UPLOAD_DIR, stored);
    fs.writeFileSync(full, buf);
    written.push(full);
    try {
      const r = db.prepare(
        'INSERT INTO files (kind, note_id, question_id, answer_id, owner_id, original_name, stored_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(kind, noteId, questionId, answerId, ownerId, f.filename.slice(0, 200), stored, ALLOWED_MIME.get(ext), buf.length, now());
      saved.push(publicFile(db.prepare('SELECT * FROM files WHERE id = ?').get(Number(r.lastInsertRowid))));
    } catch (err) {
      // 清理本次已经写入磁盘和数据库的文件
      for (const p of written) { try { fs.unlinkSync(p); } catch { /* ignore */ } }
      for (const sf of saved) { try { db.prepare('DELETE FROM files WHERE id = ?').run(sf.id); } catch { /* ignore */ } }
      throw err;
    }
  }
  return saved;
}

function publicFile(row) {
  if (!row) return null;
  const ext = path.extname(row.original_name || '').toLowerCase();
  return {
    id: row.id,
    name: row.original_name,
    mime: row.mime,
    size: row.size,
    ext,
    isText: TEXT_ORIGINAL.includes(ext),
    url: `/api/files/${row.id}`,
    download_url: `/api/files/${row.id}/download`,
  };
}

function userById(id) {
  const db = openDb();
  return id ? db.prepare('SELECT * FROM users WHERE id = ?').get(id) : null;
}

function publicUserRef(id) {
  const u = userById(id);
  return u ? { id: u.id, nickname: u.nickname } : null;
}

/* ------------------------------- 笔记 ------------------------------- */

function decorateNote(row, files) {
  const u = userById(row.author_id);
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    tags: parseTags(row.tags),
    summary: row.summary,
    content: row.content,
    author_id: row.author_id,
    author: u ? u.nickname : '（已注销）',
    created_at: row.created_at,
    files: (files || []).map(publicFile),
  };
}

function filesForNotes(noteIds) {
  if (noteIds.length === 0) return new Map();
  const db = openDb();
  const map = new Map();
  const rows = db.prepare(`SELECT * FROM files WHERE kind = 'note' AND note_id IN (${noteIds.map(() => '?').join(',')}) ORDER BY id`).all(...noteIds);
  for (const r of rows) {
    if (!map.has(r.note_id)) map.set(r.note_id, []);
    map.get(r.note_id).push(r);
  }
  return map;
}

function listNotes({ keyword = '', subject = '', tag = '' } = {}) {
  const db = openDb();
  let rows = db.prepare('SELECT * FROM notes ORDER BY created_at DESC, id DESC').all();
  const k = String(keyword).trim().toLowerCase();
  rows = rows.filter((n) => {
    if (subject && n.subject !== subject) return false;
    if (tag && !parseTags(n.tags).includes(tag)) return false;
    if (k) {
      const hay = [n.title, n.subject, n.summary, n.content, parseTags(n.tags).join(' ')].join(' ').toLowerCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
  const fileMap = filesForNotes(rows.map((r) => r.id));
  const items = rows.map((r) => decorateNote(r, fileMap.get(r.id) || []));
  const subjects = [...new Set(db.prepare('SELECT subject FROM notes ORDER BY subject').all().map((r) => r.subject).filter(Boolean))];
  return { status: 200, body: { items, total: items.length, subjects } };
}

function getNote(id) {
  const db = openDb();
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(id));
  if (!row) throw new HttpError(404, '笔记不存在');
  const files = db.prepare("SELECT * FROM files WHERE kind = 'note' AND note_id = ? ORDER BY id").all(row.id);
  return { status: 200, body: { note: decorateNote(row, files) } };
}

function createNote(input, files, user) {
  const db = openDb();
  const title = str(input.title, '标题', { required: true, max: MAX_TITLE });
  const subject = str(input.subject, '学科', { required: true, max: 30 });
  const summary = str(input.summary, '摘要', { max: 300 });
  const content = str(input.content, '正文', { max: MAX_TEXT });
  const tags = normalizeTags(input.tags);
  const cleanFiles = (files || []).filter((f) => f && f.filename);

  if (!content && cleanFiles.length === 0) throw new HttpError(400, '请填写正文或至少上传一个文件');

  db.exec('BEGIN IMMEDIATE');
  let savedFiles = [];
  let noteId;
  try {
    const r = db.prepare(
      'INSERT INTO notes (title, subject, tags, summary, content, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(title, subject, JSON.stringify(tags), summary, content, user.id, now());
    noteId = Number(r.lastInsertRowid);
    savedFiles = saveUploadedFiles(cleanFiles, { kind: 'note', noteId, ownerId: user.id });
    db.exec('COMMIT');
  } catch (err) {
    // saveUploadedFiles 内部已清理自身写入；这里清理本应随事务回滚的笔记/文件记录
    try { db.prepare('DELETE FROM notes WHERE id = ?').run(noteId); } catch { /* ignore */ }
    for (const f of savedFiles) {
      try { db.prepare('DELETE FROM files WHERE id = ?').run(f.id); } catch { /* ignore */ }
    }
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
  return getNote(noteId);
}

function deleteNote(id, user) {
  const db = openDb();
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(id));
  if (!row) throw new HttpError(404, '笔记不存在');
  if (row.author_id !== user.id && !user.is_admin) throw new HttpError(403, '只能删除自己发布的笔记');
  const files = db.prepare("SELECT * FROM files WHERE kind = 'note' AND note_id = ?").all(row.id);
  db.prepare('DELETE FROM notes WHERE id = ?').run(row.id);
  for (const f of files) {
    try { fs.unlinkSync(path.join(require('./db').UPLOAD_DIR, f.stored_name)); } catch { /* ignore */ }
  }
  return { status: 200, body: { ok: true } };
}

/* ------------------------------- 文件 ------------------------------- */

function fileForDownload(id) {
  const db = openDb();
  const row = db.prepare('SELECT * FROM files WHERE id = ?').get(Number(id));
  if (!row) throw new HttpError(404, '文件不存在');
  const full = path.join(require('./db').UPLOAD_DIR, row.stored_name);
  if (!fs.existsSync(full)) throw new HttpError(404, '文件已被清理');
  return { file: row, fullPath: full };
}

/* ------------------------------- 答疑 ------------------------------- */

function filesForQuestions(qids) {
  if (qids.length === 0) return new Map();
  const db = openDb();
  const map = new Map();
  const rows = db.prepare(`SELECT * FROM files WHERE kind = 'question' AND question_id IN (${qids.map(() => '?').join(',')}) ORDER BY id`).all(...qids);
  for (const r of rows) {
    if (!map.has(r.question_id)) map.set(r.question_id, []);
    map.get(r.question_id).push(r);
  }
  return map;
}

function answersForQuestions(qids) {
  if (qids.length === 0) return { map: new Map(), fmap: new Map() };
  const db = openDb();
  const map = new Map();
  const rows = db.prepare(`SELECT * FROM answers WHERE question_id IN (${qids.map(() => '?').join(',')}) ORDER BY id`).all(...qids);
  const fmap = new Map();
  if (rows.length > 0) {
    const afiles = db.prepare(`SELECT * FROM files WHERE kind = 'answer' AND answer_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`).all(...rows.map((r) => r.id));
    for (const f of afiles) {
      if (!fmap.has(f.answer_id)) fmap.set(f.answer_id, []);
      fmap.get(f.answer_id).push(f);
    }
  }
  for (const r of rows) {
    if (!map.has(r.question_id)) map.set(r.question_id, []);
    map.get(r.question_id).push(r);
  }
  return { map, fmap };
}

function decorateAnswer(row, files, bestId) {
  const u = userById(row.author_id);
  return {
    id: row.id,
    question_id: row.question_id,
    body: row.body,
    author_id: row.author_id,
    author: u ? u.nickname : '（已注销）',
    created_at: row.created_at,
    is_best: bestId === row.id,
    files: (files || []).map(publicFile),
  };
}

function decorateQuestion(row, qfiles, answers, fmap) {
  const u = userById(row.author_id);
  const list = (answers || []).map((a) => decorateAnswer(a, fmap.get(a.id) || [], row.best_answer_id));
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    subject: row.subject,
    tags: parseTags(row.tags),
    author_id: row.author_id,
    author: u ? u.nickname : '（已注销）',
    status: row.status,
    best_answer_id: row.best_answer_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    files: (qfiles || []).map(publicFile),
    answers: list,
    answer_count: list.length,
  };
}

function listQuestions({ keyword = '', subject = '', tag = '', status = '' } = {}) {
  const db = openDb();
  let rows = db.prepare('SELECT * FROM questions ORDER BY created_at DESC, id DESC').all();
  const k = String(keyword).trim().toLowerCase();
  rows = rows.filter((q) => {
    if (subject && q.subject !== subject) return false;
    if (tag && !parseTags(q.tags).includes(tag)) return false;
    if (status && q.status !== status) return false;
    if (k) {
      const hay = [q.title, q.body, q.subject, parseTags(q.tags).join(' ')].join(' ').toLowerCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
  const qids = rows.map((r) => r.id);
  const qfiles = filesForQuestions(qids);
  const { map: amap, fmap } = answersForQuestions(qids);
  const items = rows.map((r) => decorateQuestion(r, qfiles.get(r.id) || [], amap.get(r.id) || [], fmap));
  const subjects = [...new Set(db.prepare('SELECT subject FROM questions ORDER BY subject').all().map((r) => r.subject).filter(Boolean))];
  return { status: 200, body: { items, total: items.length, subjects } };
}

function getQuestion(id) {
  const db = openDb();
  const row = db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(id));
  if (!row) throw new HttpError(404, '问题不存在');
  const qfiles = db.prepare("SELECT * FROM files WHERE kind = 'question' AND question_id = ? ORDER BY id").all(row.id);
  const answers = db.prepare('SELECT * FROM answers WHERE question_id = ? ORDER BY id').all(row.id);
  const { fmap } = answersForQuestions([row.id]);
  return { status: 200, body: { question: decorateQuestion(row, qfiles, answers, fmap) } };
}

function createQuestion(input, files, user) {
  const db = openDb();
  const title = str(input.title, '问题标题', { required: true, max: MAX_TITLE });
  const body = str(input.body, '问题描述', { max: MAX_TEXT });
  const subject = str(input.subject, '学科', { max: 30 });
  const tags = normalizeTags(input.tags);
  const cleanFiles = (files || []).filter((f) => f && f.filename);
  if (!body && cleanFiles.length === 0) throw new HttpError(400, '请填写问题描述或上传截图/附件');

  db.exec('BEGIN IMMEDIATE');
  let savedFiles = [];
  let qid;
  try {
    const t = now();
    const r = db.prepare(
      'INSERT INTO questions (title, body, subject, tags, author_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(title, body, subject, JSON.stringify(tags), user.id, 'open', t, t);
    qid = Number(r.lastInsertRowid);
    savedFiles = saveUploadedFiles(cleanFiles, { kind: 'question', questionId: qid, ownerId: user.id });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getQuestion(qid);
}

function createAnswer(questionId, input, files, user) {
  const db = openDb();
  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(questionId));
  if (!q) throw new HttpError(404, '问题不存在');
  const body = str(input.body, '回答内容', { required: true, max: MAX_TEXT });
  const cleanFiles = (files || []).filter((f) => f && f.filename);
  db.exec('BEGIN IMMEDIATE');
  let savedFiles = [];
  try {
    const t = now();
    const r = db.prepare('INSERT INTO answers (question_id, body, author_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(q.id, body, user.id, t, t);
    savedFiles = saveUploadedFiles(cleanFiles, { kind: 'answer', answerId: Number(r.lastInsertRowid), ownerId: user.id });
    // 第一条回答到达时，问题从“待解决”自动变为“已有回答”（已解决的不动）
    db.prepare("UPDATE questions SET updated_at = ?, status = CASE WHEN status = 'open' THEN 'answered' ELSE status END WHERE id = ?").run(t, q.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getQuestion(questionId);
}

function setBestAnswer(questionId, answerId, user) {
  const db = openDb();
  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(questionId));
  if (!q) throw new HttpError(404, '问题不存在');
  if (q.author_id !== user.id) throw new HttpError(403, '只有提问者可以采纳回答');
  const a = db.prepare('SELECT * FROM answers WHERE id = ? AND question_id = ?').get(Number(answerId), q.id);
  if (!a) throw new HttpError(404, '回答不存在');
  const t = now();
  db.prepare('UPDATE questions SET best_answer_id = ?, status = ?, updated_at = ? WHERE id = ?').run(a.id, 'resolved', t, q.id);
  return getQuestion(q.id);
}

function deleteAnswer(questionId, answerId, user) {
  const db = openDb();
  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(questionId));
  if (!q) throw new HttpError(404, '问题不存在');
  const a = db.prepare('SELECT * FROM answers WHERE id = ? AND question_id = ?').get(Number(answerId), q.id);
  if (!a) throw new HttpError(404, '回答不存在');
  if (a.author_id !== user.id && !user.is_admin) throw new HttpError(403, '只能删除自己的回答');
  const files = db.prepare("SELECT * FROM files WHERE kind = 'answer' AND answer_id = ?").all(a.id);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM answers WHERE id = ?').run(a.id);
    const rest = db.prepare('SELECT COUNT(*) AS c FROM answers WHERE question_id = ?').get(q.id).c;
    let best = q.best_answer_id;
    let status = q.status;
    if (best === a.id) {
      // 被删除的是最佳回答：清空采纳状态，根据剩余回答数回退问题状态
      best = null;
      status = rest > 0 ? 'answered' : 'open';
    }
    db.prepare('UPDATE questions SET best_answer_id = ?, status = ?, updated_at = ? WHERE id = ?').run(best, status, now(), q.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  // 数据库记录已随外键级联删除，这里清理磁盘上的附件
  for (const f of files) {
    try { fs.unlinkSync(path.join(require('./db').UPLOAD_DIR, f.stored_name)); } catch { /* ignore */ }
  }
  return getQuestion(q.id);
}

function deleteQuestion(questionId, user) {
  const db = openDb();
  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(questionId));
  if (!q) throw new HttpError(404, '问题不存在');
  if (q.author_id !== user.id && !user.is_admin) throw new HttpError(403, '只能删除自己发布的求助帖');
  db.prepare('DELETE FROM questions WHERE id = ?').run(q.id);
  return { status: 200, body: { ok: true } };
}

/* --------------------------- 一对一答疑预约 --------------------------- */

const MAX_TUTOR_OPEN = 10; // 每人同时进行中的时段上限

function publicTutorBooking(row) {
  if (!row) return null;
  const u = userById(row.learner_id);
  return {
    id: row.id,
    slot_id: row.slot_id,
    learner_id: row.learner_id,
    learner: u ? u.nickname : '（已注销）',
    question: row.question,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function activeBookingRow(slotId) {
  const db = openDb();
  return db.prepare("SELECT * FROM tutor_bookings WHERE slot_id = ? AND status IN ('pending', 'confirmed')").get(Number(slotId)) || null;
}

/** 展示用的预约信息：进行中的或已完成的；已取消的不展示（时段回到开放状态） */
function visibleBookingRow(slotId) {
  const db = openDb();
  return db.prepare("SELECT * FROM tutor_bookings WHERE slot_id = ? AND status IN ('pending', 'confirmed', 'done') ORDER BY id DESC LIMIT 1").get(Number(slotId)) || null;
}

function decorateSlot(row, bookingRow) {
  const u = userById(row.helper_id);
  return {
    id: row.id,
    helper_id: row.helper_id,
    helper: u ? u.nickname : '（已注销）',
    subject: row.subject,
    topic: row.topic,
    time_text: row.time_text,
    place: row.place,
    note: row.note,
    status: row.status,
    created_at: row.created_at,
    booking: publicTutorBooking(bookingRow),
  };
}

function listTutorSlots({ keyword = '', subject = '', status = '' } = {}) {
  const db = openDb();
  let rows = db.prepare('SELECT * FROM tutor_slots ORDER BY created_at DESC, id DESC').all();
  const k = String(keyword).trim().toLowerCase();
  rows = rows.filter((s) => {
    if (subject && s.subject !== subject) return false;
    if (status && s.status !== status) return false;
    if (k) {
      const helper = userById(s.helper_id);
      const hay = [s.subject, s.topic, s.time_text, s.place, s.note, helper ? helper.nickname : ''].join(' ').toLowerCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
  const active = new Map();
  // 按 id 升序写入，同一时段有历史记录时保留最新一条（已完成的也要展示给发布者）
  for (const b of db.prepare("SELECT * FROM tutor_bookings WHERE status IN ('pending', 'confirmed', 'done') ORDER BY id ASC").all()) active.set(b.slot_id, b);
  const items = rows.map((s) => decorateSlot(s, active.get(s.id) || null));
  const subjects = [...new Set(db.prepare('SELECT subject FROM tutor_slots ORDER BY subject').all().map((r) => r.subject).filter(Boolean))];
  return { status: 200, body: { items, total: items.length, subjects } };
}

function getTutorSlot(id) {
  const db = openDb();
  const row = db.prepare('SELECT * FROM tutor_slots WHERE id = ?').get(Number(id));
  if (!row) throw new HttpError(404, '答疑时段不存在');
  return { status: 200, body: { slot: decorateSlot(row, visibleBookingRow(row.id)) } };
}

function createTutorSlot(input, user) {
  const db = openDb();
  const subject = str(input.subject, '学科', { required: true, max: 30 });
  const topic = str(input.topic, '可答疑内容', { required: true, max: MAX_TITLE });
  const time_text = str(input.time_text, '时间段', { required: true, max: 60 });
  const place = str(input.place, '地点', { max: 60 });
  const note = str(input.note, '补充说明', { max: 300 });
  const busy = db.prepare("SELECT COUNT(*) AS c FROM tutor_slots WHERE helper_id = ? AND status IN ('open', 'reserved')").get(user.id).c;
  if (busy >= MAX_TUTOR_OPEN) throw new HttpError(400, `你发布的进行中时段已达上限（${MAX_TUTOR_OPEN} 个），请先完成或撤下一些`);
  const r = db.prepare(
    "INSERT INTO tutor_slots (helper_id, subject, topic, time_text, place, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)"
  ).run(user.id, subject, topic, time_text, place, note, now());
  return getTutorSlot(Number(r.lastInsertRowid));
}

function bookTutorSlot(slotId, input, user) {
  const db = openDb();
  const question = str((input || {}).question, '想请教的问题', { max: 500 });
  const slot = db.prepare('SELECT * FROM tutor_slots WHERE id = ?').get(Number(slotId));
  if (!slot) throw new HttpError(404, '答疑时段不存在');
  if (slot.helper_id === user.id) throw new HttpError(400, '不能预约自己发布的时段');
  if (slot.status === 'done') throw new HttpError(409, '这个时段已经结束了');
  if (slot.status === 'reserved' || activeBookingRow(slot.id)) throw new HttpError(409, '这个时段已经被其他同学预约了，换一个吧');
  db.exec('BEGIN IMMEDIATE');
  try {
    // 事务内再检查一次，避免两个同学同时抢到同一个时段
    const fresh = db.prepare('SELECT * FROM tutor_slots WHERE id = ?').get(slot.id);
    if (!fresh || fresh.status !== 'open' || activeBookingRow(slot.id)) throw new HttpError(409, '这个时段刚刚被其他同学预约了，换一个吧');
    const t = now();
    db.prepare(
      "INSERT INTO tutor_bookings (slot_id, learner_id, question, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)"
    ).run(slot.id, user.id, question, t, t);
    db.prepare("UPDATE tutor_slots SET status = 'reserved' WHERE id = ?").run(slot.id);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    if (/UNIQUE/i.test(String(err.message || ''))) throw new HttpError(409, '这个时段刚刚被其他同学预约了，换一个吧');
    throw err;
  }
  return getTutorSlot(slot.id);
}

/** 取出一条预约及其时段，用于状态流转 */
function bookingContext(bookingId) {
  const db = openDb();
  const b = db.prepare('SELECT * FROM tutor_bookings WHERE id = ?').get(Number(bookingId));
  if (!b) throw new HttpError(404, '预约记录不存在');
  const s = db.prepare('SELECT * FROM tutor_slots WHERE id = ?').get(b.slot_id);
  if (!s) throw new HttpError(404, '答疑时段不存在');
  return { b, s };
}

function confirmTutorBooking(bookingId, user) {
  const db = openDb();
  const { b, s } = bookingContext(bookingId);
  if (s.helper_id !== user.id) throw new HttpError(403, '只有发布时段的同学可以确认预约');
  if (b.status !== 'pending') throw new HttpError(409, '这条预约当前不是“待确认”状态');
  const t = now();
  db.prepare("UPDATE tutor_bookings SET status = 'confirmed', updated_at = ? WHERE id = ?").run(t, b.id);
  db.prepare("UPDATE tutor_slots SET status = 'reserved' WHERE id = ?").run(s.id);
  return getTutorSlot(s.id);
}

function finishTutorBooking(bookingId, user) {
  const db = openDb();
  const { b, s } = bookingContext(bookingId);
  if (s.helper_id !== user.id) throw new HttpError(403, '只有发布时段的同学可以标记答疑完成');
  if (b.status !== 'confirmed') throw new HttpError(409, '需要先确认预约，才能标记完成');
  const t = now();
  db.prepare("UPDATE tutor_bookings SET status = 'done', updated_at = ? WHERE id = ?").run(t, b.id);
  db.prepare("UPDATE tutor_slots SET status = 'done' WHERE id = ?").run(s.id);
  return getTutorSlot(s.id);
}

function cancelTutorBooking(bookingId, user) {
  const db = openDb();
  const { b, s } = bookingContext(bookingId);
  if (b.learner_id !== user.id && s.helper_id !== user.id && !user.is_admin) throw new HttpError(403, '只有预约双方可以取消这次预约');
  if (b.status !== 'pending' && b.status !== 'confirmed') throw new HttpError(409, '这次预约已经结束，不能再取消');
  db.exec('BEGIN IMMEDIATE');
  try {
    const t = now();
    db.prepare("UPDATE tutor_bookings SET status = 'cancelled', updated_at = ? WHERE id = ?").run(t, b.id);
    // 取消后时段重新开放，其他同学可以继续预约
    db.prepare("UPDATE tutor_slots SET status = 'open' WHERE id = ?").run(s.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getTutorSlot(s.id);
}

function deleteTutorSlot(slotId, user) {
  const db = openDb();
  const s = db.prepare('SELECT * FROM tutor_slots WHERE id = ?').get(Number(slotId));
  if (!s) throw new HttpError(404, '答疑时段不存在');
  if (s.helper_id !== user.id && !user.is_admin) throw new HttpError(403, '只能撤下自己发布的时段');
  if (activeBookingRow(s.id)) throw new HttpError(409, '这个时段有进行中的预约，请先完成或取消预约后再撤下');
  db.prepare('DELETE FROM tutor_slots WHERE id = ?').run(s.id);
  return { status: 200, body: { ok: true } };
}

/* ------------------------------- 认证 ------------------------------- */

function login(input) {
  const result = auth.loginWithNickname(input.nickname, input.password, true);
  return { status: 200, body: result };
}

function logout(token) {
  auth.revokeToken(token);
  return { status: 200, body: { ok: true } };
}

function me(user) {
  if (!user) return { status: 200, body: { user: null } };
  return { status: 200, body: { user: { id: user.id, nickname: user.nickname, is_admin: !!user.is_admin, has_password: !!user.pass_hash, created_at: user.created_at } } };
}

function accountPassword(user, input) {
  if (!user) throw new HttpError(401, '请先登录');
  const pw = String(input.password || '');
  if (pw.length < 6) throw new HttpError(400, '密码至少 6 位');
  if (input.old_password && user.pass_hash && !auth.verifyPassword(String(input.old_password), user.pass_hash)) {
    throw new HttpError(401, '原密码不正确');
  }
  auth.setPassword(user.id, pw);
  return { status: 200, body: { ok: true, user: auth.publicUser(userById(user.id)) } };
}

function accountResetPassword(user) {
  if (!user) throw new HttpError(401, '请先登录');
  auth.clearPassword(user.id);
  return { status: 200, body: { ok: true, user: auth.publicUser(userById(user.id)) } };
}

function accountRotateToken(user) {
  if (!user) throw new HttpError(401, '请先登录');
  const token = auth.rotateToken(user.id);
  return { status: 200, body: { ok: true, token, user: { id: user.id, nickname: user.nickname, is_admin: !!user.is_admin, has_password: !!user.pass_hash, created_at: user.created_at } } };
}

/* ------------------------------- 统计 ------------------------------- */

function stats() {
  const db = openDb();
  return {
    status: 200,
    body: {
      notes: db.prepare('SELECT COUNT(*) c FROM notes').get().c,
      files: db.prepare('SELECT COUNT(*) c FROM files').get().c,
      questions: db.prepare('SELECT COUNT(*) c FROM questions').get().c,
      answers: db.prepare('SELECT COUNT(*) c FROM answers').get().c,
      users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
      tutor_slots: db.prepare('SELECT COUNT(*) c FROM tutor_slots').get().c,
      tutor_open_slots: db.prepare("SELECT COUNT(*) c FROM tutor_slots WHERE status = 'open'").get().c,
      tutor_bookings: db.prepare("SELECT COUNT(*) c FROM tutor_bookings WHERE status IN ('pending', 'confirmed')").get().c,
    },
  };
}

module.exports = {
  HttpError,
  ALLOWED_MIME,
  MAX_FILE_BYTES,
  listNotes, getNote, createNote, deleteNote,
  fileForDownload,
  listQuestions, getQuestion, createQuestion, createAnswer, setBestAnswer, deleteAnswer, deleteQuestion,
  listTutorSlots, getTutorSlot, createTutorSlot, bookTutorSlot, confirmTutorBooking, finishTutorBooking, cancelTutorBooking, deleteTutorSlot,
  login, logout, me, accountPassword, accountResetPassword, accountRotateToken,
  stats,
  publicFile,
};
