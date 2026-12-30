#!/usr/bin/env node
'use strict';

/**
 * 接口冒烟测试（不启动浏览器，纯 Node）：在不依赖外部库的前提下验证核心规则
 * 用法：node scripts/smoke_test.js
 * 使用临时数据目录，不会污染 data/ 下的真实数据库。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const PORT = 3399;
const BASE = `http://127.0.0.1:${PORT}`;

function req(method, url, { token, json, form } = {}) {
  const u = new URL(url, BASE);
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let options = { method, headers };
  if (json) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(json);
  }
  if (form) options.body = form; // FormData 直接交给 fetch
  return fetch(u, options).then(async (res) => {
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  });
}

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try { const r = await req('GET', '/api/stats'); if (r.status === 200) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server not up');
}

async function main() {
  // 复制一份临时工作目录，避免污染 data/
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cnh-smoke-'));
  for (const item of ['server', 'public', 'docs']) fs.cpSync(path.join(ROOT, item), path.join(tmp, item), { recursive: true });
  // 解压示例附件：目录已预先解压在 data/seed-attachments，直接复制
  fs.cpSync(path.join(ROOT, 'data', 'seed-attachments'), path.join(tmp, 'data', 'seed-attachments'), { recursive: true });

  const srv = spawn(process.execPath, ['server/index.js'], { cwd: tmp, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  const results = [];
  const check = (name, cond, detail) => { results.push({ name, pass: !!cond, detail: detail || '' }); if (!cond) throw new Error('fail: ' + name); };

  try {
    await waitUp();

    // ---- 初始数据 ----
    let r = await req('GET', '/api/stats');
    check('初始 5 篇笔记', r.data.notes === 5, JSON.stringify(r.data));
    r = await req('GET', '/api/notes?keyword=' + encodeURIComponent('提示词'));
    check('关键词搜索命中 1', r.data.items.length === 1, r.data.items.map((i) => i.title).join(';'));

    // ---- 未登录不能上传 ----
    r = await req('POST', '/api/notes', { json: { title: 'x', subject: 'y', content: 'z' } });
    check('未登录上传被拒 401', r.status === 401, r.data.error);

    // ---- 登录（重复昵称：无密码→直接登录） ----
    r = await req('POST', '/api/auth/login', { json: { nickname: '冒名测试' } });
    check('首次登录自动建号', r.status === 200 && r.data.token);
    const tokA = r.data.token;
    r = await req('POST', '/api/auth/login', { json: { nickname: '冒名测试' } });
    check('无密码时可再次登录', r.status === 200 && !!r.data.token);

    // ---- 设置密码 ----
    r = await req('POST', '/api/account/password', { token: tokA, json: { password: 'secret99' } });
    check('设置密码成功', r.status === 200 && r.data.user.has_password === true);
    r = await req('POST', '/api/auth/login', { json: { nickname: '冒名测试', password: 'wrong' } });
    check('密码错误被拒 401', r.status === 401);
    r = await req('POST', '/api/auth/login', { json: { nickname: '冒名测试' } });
    check('有密码时缺密码被拒 401', r.status === 401);
    r = await req('POST', '/api/auth/login', { json: { nickname: '冒名测试', password: 'secret99' } });
    check('正确密码登录成功', r.status === 200);
    const tokB = r.data.token;

    // ---- 轮换 token 后旧 token 失效 ----
    r = await req('POST', '/api/account/rotate-token', { token: tokB, json: {} });
    check('轮换 token 成功', r.status === 200);
    const tokC = r.data.token;
    r = await req('GET', '/api/me', { token: tokB });
    check('旧 token 失效', r.data.user === null);

    // ---- 上传笔记（multipart）----
    const fd = new FormData();
    fd.append('title', '冒烟测试笔记');
    fd.append('subject', '冒烟课');
    fd.append('tags', 'a,b');
    fd.append('content', '**正文**');
    fd.append('files', new Blob(['hello'], { type: 'text/plain' }), 'hello.txt');
    r = await req('POST', '/api/notes', { token: tokC, form: fd });
    check('上传笔记成功 201', r.status === 201, r.data.error || r.data.note && r.data.note.title);
    const noteId = r.data.note.id;
    check('笔记带 1 个附件', r.data.note.files.length === 1 && r.data.note.files[0].name === 'hello.txt');

    // ---- 非法文件类型 ----
    const bad = new FormData();
    bad.append('title', '坏文件');
    bad.append('subject', 'x');
    bad.append('content', 'x');
    bad.append('files', new Blob(['x'], { type: 'application/x-msdownload' }), 'virus.exe');
    r = await req('POST', '/api/notes', { token: tokC, form: bad });
    check('上传 exe 被拒 400', r.status === 400, r.data.error);

    // ---- 越权删除 ----
    r = await req('DELETE', '/api/notes/' + noteId, { token: tokA }); // tokA 轮换后失效
    check('失效 token 删除被拒 401', r.status === 401, r.data.error);

    // ---- 答疑：发帖 / 回答 / 越权采纳 / 本人采纳 ----
    const qfd = new FormData();
    qfd.append('title', '冒烟问题');
    qfd.append('body', '问题描述');
    r = await req('POST', '/api/questions', { token: tokC, form: qfd });
    check('发帖成功 201', r.status === 201);
    const qid = r.data.question.id;

    // 另一个人回答
    r = await req('POST', '/api/auth/login', { json: { nickname: '回答者', password: 'resp1234' } });
    const tokK = r.data.token;
    const afd = new FormData();
    afd.append('body', '我的回答');
    r = await req('POST', `/api/questions/${qid}/answers`, { token: tokK, form: afd });
    check('回答成功 201', r.status === 201 && r.data.question.answer_count === 1);
    const ansId = r.data.question.answers[0].id;

    r = await req('POST', `/api/questions/${qid}/best`, { token: tokK, json: { answer_id: ansId } });
    check('非提问者采纳被拒 403', r.status === 403, r.data.error);
    r = await req('POST', `/api/questions/${qid}/best`, { token: tokC, json: { answer_id: ansId } });
    check('提问者采纳成功', r.status === 200 && r.data.question.status === 'resolved');

    // ---- 删除问题（本人）----
    r = await req('DELETE', `/api/questions/${qid}`, { token: tokK });
    check('非本人删除问题被拒 403', r.status === 403);
    r = await req('DELETE', `/api/questions/${qid}`, { token: tokC });
    check('本人删除问题成功', r.status === 200);

    // ---- 删除笔记 ----
    r = await req('DELETE', `/api/notes/${noteId}`, { token: tokC });
    check('本人删除笔记成功', r.status === 200);
    r = await req('GET', `/api/notes/${noteId}`);
    check('删除后笔记不可见 404', r.status === 404);

    // ---- 静态页面 ----
    r = await req('GET', '/');
    check('首页可访问', r.status === 200 && String(r.data).includes('共享笔记库'));

    console.log(`冒烟测试：${results.filter((x) => x.pass).length}/${results.length} 通过`);
    console.log(results.map((x) => `  [${x.pass ? 'PASS' : 'FAIL'}] ${x.name}`).join('\n'));
  } finally {
    srv.kill();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('冒烟测试失败：', e.message); process.exit(1); });
