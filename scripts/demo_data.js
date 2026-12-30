#!/usr/bin/env node
'use strict';

/**
 * 生成 GitHub Pages 静态演示数据（只读）
 * 从当前服务端数据库读取笔记/答疑/答疑时段，并生成 docs/demo-data.js：
 *   - 文本类附件内联到 data 中（demo_text）
 *   - 图片复制到 docs/demo-files/，download_url 指向相对路径（避免几 MB 的 base64 撑爆 JS）
 *   - 其他文件不提供下载（演示模式）
 *
 * 用法：node scripts/demo_data.js [--db 路径]
 */

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs-static'); // 由 build_demo.js 复制到 docs/
const DB_PATH = path.join(ROOT, 'data', 'classnote.db');
const DEFAULT_OUT = path.join(ROOT, 'docs'); // GitHub Pages 发布目录
const UPLOAD_DIR = path.join(ROOT, 'data', 'uploads');

const TEXT_EXT = ['.txt', '.md', '.csv'];
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

function extOf(name) { return path.extname(name || '').toLowerCase(); }

function parseTags(json) { try { const v = JSON.parse(json || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }

function buildDemoData(filesOutDir) {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const demoFilesDir = filesOutDir || path.join(DEFAULT_OUT, 'demo-files');
  const users = db.prepare('SELECT id, nickname FROM users').all();
  const userMap = new Map(users.map((u) => [u.id, u.nickname]));

  const files = db.prepare('SELECT * FROM files ORDER BY id').all();
  const filesBy = (kind, key, id) => files.filter((f) => f.kind === kind && f[key] === id);

  function convertFile(f) {
    const ext = extOf(f.original_name);
    const full = path.join(UPLOAD_DIR, f.stored_name);
    const out = { id: f.id, name: f.original_name, mime: f.mime, size: f.size, ext };
    if (!fs.existsSync(full)) return null;
    if (TEXT_EXT.includes(ext)) {
      out.demo_text = fs.readFileSync(full, 'utf8');
      out.isText = true;
    } else if (IMG_EXT.includes(ext)) {
      fs.mkdirSync(demoFilesDir, { recursive: true });
      const destName = path.basename(f.stored_name);
      fs.copyFileSync(full, path.join(demoFilesDir, destName));
      out.download_url = 'demo-files/' + encodeURIComponent(destName);
    } else {
      out.download_url = '';
    }
    return out;
  }

  const notes = db.prepare('SELECT * FROM notes ORDER BY created_at DESC, id DESC').all().map((n) => ({
    id: n.id,
    title: n.title,
    subject: n.subject,
    tags: parseTags(n.tags),
    summary: n.summary,
    content: n.content,
    author_id: n.author_id,
    author: userMap.get(n.author_id) || '（已注销）',
    created_at: n.created_at,
    files: filesBy('note', 'note_id', n.id).map(convertFile).filter(Boolean),
  }));

  const questions = db.prepare('SELECT * FROM questions ORDER BY created_at DESC, id DESC').all().map((q) => {
    const answers = db.prepare('SELECT * FROM answers WHERE question_id = ? ORDER BY id').all(q.id).map((a) => ({
      id: a.id,
      question_id: a.question_id,
      body: a.body,
      author_id: a.author_id,
      author: userMap.get(a.author_id) || '（已注销）',
      created_at: a.created_at,
      is_best: q.best_answer_id === a.id,
      files: filesBy('answer', 'answer_id', a.id).map(convertFile).filter(Boolean),
    }));
    return {
      id: q.id,
      title: q.title,
      body: q.body,
      subject: q.subject,
      tags: parseTags(q.tags),
      author_id: q.author_id,
      author: userMap.get(q.author_id) || '（已注销）',
      status: q.status,
      best_answer_id: q.best_answer_id,
      created_at: q.created_at,
      updated_at: q.updated_at,
      files: filesBy('question', 'question_id', q.id).map(convertFile).filter(Boolean),
      answers,
      answer_count: answers.length,
    };
  });

  const tutorSlots = db.prepare('SELECT * FROM tutor_slots ORDER BY created_at DESC, id DESC').all().map((s) => {
    const b = db.prepare("SELECT * FROM tutor_bookings WHERE slot_id = ? AND status IN ('pending','confirmed','done') ORDER BY id DESC LIMIT 1").get(s.id);
    return {
      id: s.id,
      helper_id: s.helper_id,
      helper: userMap.get(s.helper_id) || '（已注销）',
      subject: s.subject,
      topic: s.topic,
      time_text: s.time_text,
      place: s.place,
      note: s.note,
      status: s.status,
      created_at: s.created_at,
      booking: b ? {
        id: b.id,
        slot_id: b.slot_id,
        learner_id: b.learner_id,
        learner: userMap.get(b.learner_id) || '（已注销）',
        question: b.question,
        status: b.status,
        created_at: b.created_at,
      } : null,
    };
  });

  db.close();
  return {
    generated_at: new Date().toISOString(),
    notes,
    questions,
    tutor_slots: tutorSlots,
    users: users.map((u) => ({ id: u.id, nickname: u.nickname })),
  };
}

function writeDemoData(outDir) {
  const dir = outDir || DEFAULT_OUT;
  fs.mkdirSync(dir, { recursive: true });
  const demoFilesDir = path.join(dir, 'demo-files');
  fs.rmSync(demoFilesDir, { recursive: true, force: true });
  const data = buildDemoData(demoFilesDir);
  const js = '/* 自动生成，请勿手改。由 scripts/demo_data.js 从 data/classnote.db 导出 */\nwindow.__DEMO_DATA = ' + JSON.stringify(data) + ';\n';
  fs.writeFileSync(path.join(dir, 'demo-data.js'), js, 'utf8');
  return data;
}

if (require.main === module) {
  const data = writeDemoData();
  console.log(`演示数据已生成：${data.notes.length} 篇笔记，${data.questions.length} 个问题，${data.tutor_slots.length} 个答疑时段，${data.users.length} 位同学`);
}

module.exports = { buildDemoData, writeDemoData, OUT_DIR, DEFAULT_OUT };
