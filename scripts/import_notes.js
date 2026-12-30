#!/usr/bin/env node
'use strict';

/**
 * 把 data/notes_ready/manifest.json 里整理好的笔记导入共享笔记库。
 * - 先运行 scripts/prepare_notes.py 生成网页友好的副本与 manifest
 * - 笔记归属：默认「无夕梦」（可在命令行用 --author 昵称 指定）
 * - 幂等：同标题同学科的笔记已存在就跳过，重复运行不会重复导入
 * 用法：node scripts/import_notes.js [--author 昵称] [--data 数据目录]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
if (arg('--data')) process.env.NOTE_SHARE_DATA = path.resolve(arg('--data'));

const ROOT = path.join(__dirname, '..');
const { openDb, UPLOAD_DIR, DATA_DIR } = require('../server/db');
const READY = path.join(ROOT, 'data', 'notes_ready');
const MANIFEST = path.join(READY, 'manifest.json');
const AUTHOR = arg('--author', '无夕梦');

function main() {
  if (!fs.existsSync(MANIFEST)) throw new Error('找不到 manifest.json，请先运行 python scripts/prepare_notes.py');
  const items = JSON.parse(fs.readFileSync(MANIFEST, 'utf-8'));
  const db = openDb();
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });

  const author = db.prepare('SELECT id, nickname FROM users WHERE nickname = ?').get(AUTHOR);
  if (!author) throw new Error('找不到作者账号：' + AUTHOR);

  const exists = db.prepare('SELECT id FROM notes WHERE title = ? AND subject = ?');
  const now = Date.now();
  let rank = 0, added = 0, skipped = 0, bytes = 0;
  const written = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const it of items) {
      const created = now - rank * 1000; // 越靠前的页创建时间越“新”，首页按页序展示
      rank += 1;
      if (exists.get(it.title, it.subject)) { skipped += 1; continue; }
      const src = path.join(READY, it.path);
      if (!fs.existsSync(src)) throw new Error('缺少整理后的图片：' + src);
      const buf = fs.readFileSync(src);
      const stored = crypto.randomUUID() + '.jpg';
      const dest = path.join(UPLOAD_DIR, stored);
      fs.writeFileSync(dest, buf);
      written.push(dest);
      const originalName = path.basename(it.path);
      const content = it.summary + '\n\n（本页为手写笔记图片，点击下方附件图片可查看原图。）';
      const r = db.prepare('INSERT INTO notes (title, subject, tags, summary, content, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(it.title, it.subject, JSON.stringify(it.tags || []), it.summary.slice(0, 300), content, author.id, created);
      const noteId = Number(r.lastInsertRowid);
      db.prepare('INSERT INTO files (kind, note_id, owner_id, original_name, stored_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('note', noteId, author.id, originalName, stored, 'image/jpeg', buf.length, created);
      bytes += buf.length;
      added += 1;
      console.log(`+ [${it.subject}] ${it.title} (${Math.round(buf.length / 1024)} KB)`);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    for (const p of written) { try { fs.unlinkSync(p); } catch { /* ignore */ } }
    throw err;
  }
  console.log(`导入完成：新增 ${added} 篇，跳过 ${skipped} 篇（已存在），新增附件 ${(bytes / 1024 / 1024).toFixed(2)} MB，作者「${author.nickname}」，数据目录 ${DATA_DIR}`);
  db.close();
}

main();
