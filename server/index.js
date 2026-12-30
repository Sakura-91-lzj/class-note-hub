'use strict';

/**
 * 共享笔记库 服务端入口（零依赖，Node 22+）
 * 启动：node server/index.js   （或项目根目录 npm start）
 * 环境变量：
 *   PORT        端口，默认 3000
 *   HOST        监听地址，默认 0.0.0.0（同局域网可访问）；只本机用可设 127.0.0.1
 *   ADMIN_NICK  管理员昵称（可选），该昵称登录后自动成为管理员（可删除任意内容）
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const api = require('./api');
const auth = require('./auth');
const { openDb, getMeta } = require('./db');
const { seedDemo, seedTutor } = require('./seed');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data),
  });
  res.end(data);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readToken(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  return '';
}

/** 读取原始请求体，超过 limit 抛出 413 */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > limit) {
        req.destroy();
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function contentDisposition(name, inline) {
  const ascii = name.replace(/[^\x20-\x7E]/g, '_');
  const mode = inline ? 'inline' : 'attachment';
  return `${mode}; filename="${ascii.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendError(res, 403, '禁止访问');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA 回退到 index.html
      const fallback = path.join(PUBLIC_DIR, 'index.html');
      if (path.extname(rel) && path.extname(rel) !== '.html') {
        sendError(res, 404, '未找到资源');
        return;
      }
      fs.readFile(fallback, (e2, buf) => {
        if (e2) { sendError(res, 404, '未找到页面'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(buf);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function parseJsonBody(buf) {
  if (!buf || buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw Object.assign(new Error('请求体不是合法的 JSON'), { status: 400 });
  }
}

async function handleApi(req, res, url) {
  const method = req.method;
  const p = url.pathname.replace(/\/+$/, '') || '/api';
  const token = readToken(req);
  const user = auth.userFromToken(token);
  const parts = p.split('/').filter(Boolean); // ['api', ...]

  try {
    // ---- 认证 ----
    if (p === '/api/auth/login' && method === 'POST') {
      const body = parseJsonBody(await readBody(req, 1024 * 64));
      const result = api.login(body);
      const adminNick = process.env.ADMIN_NICK;
      if (adminNick && body.nickname === adminNick) {
        openDb().prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(result.body.user.id);
        result.body.user.is_admin = true;
      }
      sendJson(res, result.status, result.body);
      return;
    }
    if (p === '/api/auth/logout' && method === 'POST') {
      sendJson(res, 200, api.logout(token).body);
      return;
    }
    if (p === '/api/me' && method === 'GET') {
      const r = api.me(user);
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/account/password' && method === 'POST') {
      const body = parseJsonBody(await readBody(req, 1024 * 16));
      const r = api.accountPassword(user, body);
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/account/reset-password' && method === 'POST') {
      const r = api.accountResetPassword(user);
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/account/rotate-token' && method === 'POST') {
      const r = api.accountRotateToken(user);
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/stats' && method === 'GET') {
      const r = api.stats();
      sendJson(res, r.status, r.body);
      return;
    }

    // ---- 笔记 ----
    if (p === '/api/notes' && method === 'GET') {
      const r = api.listNotes({
        keyword: url.searchParams.get('keyword') || '',
        subject: url.searchParams.get('subject') || '',
        tag: url.searchParams.get('tag') || '',
      });
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/notes' && method === 'POST') {
      requireLogin(user);
      const body = parseJsonBody(await readBody(req, 1024 * 1024));
      const r = api.createNote(body, [], user);
      sendJson(res, 201, r.body);
      return;
    }
    const noteMatch = p.match(/^\/api\/notes\/(\d+)$/);
    if (noteMatch && method === 'GET') {
      const r = api.getNote(noteMatch[1]);
      sendJson(res, r.status, r.body);
      return;
    }
    if (noteMatch && method === 'DELETE') {
      requireLogin(user);
      const r = api.deleteNote(noteMatch[1], user);
      sendJson(res, r.status, r.body);
      return;
    }

    // ---- 文件 ----
    const fileMatch = p.match(/^\/api\/files\/(\d+)(\/download)?$/);
    if (fileMatch && method === 'GET') {
      const { file, fullPath } = api.fileForDownload(fileMatch[1]);
      const download = !!fileMatch[2];
      // 文本文件且非下载：直接以 JSON 文本返回（便于前端预览）
      const ext = path.extname(file.original_name).toLowerCase();
      if (!download && (ext === '.txt' || ext === '.md' || ext === '.csv')) {
        const text = fs.readFileSync(fullPath, 'utf8');
        sendJson(res, 200, { id: file.id, name: file.original_name, text });
        return;
      }
      const stat = fs.statSync(fullPath);
      res.writeHead(200, {
        'Content-Type': file.mime || 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': contentDisposition(file.original_name, !download && file.mime.startsWith('image/')),
        'Cache-Control': 'private, max-age=60',
      });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    // ---- 答疑 ----
    if (p === '/api/questions' && method === 'GET') {
      const r = api.listQuestions({
        keyword: url.searchParams.get('keyword') || '',
        subject: url.searchParams.get('subject') || '',
        tag: url.searchParams.get('tag') || '',
        status: url.searchParams.get('status') || '',
      });
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/questions' && method === 'POST') {
      requireLogin(user);
      const body = parseJsonBody(await readBody(req, 1024 * 1024));
      const r = api.createQuestion(body, [], user);
      sendJson(res, 201, r.body);
      return;
    }
    const qMatch = p.match(/^\/api\/questions\/(\d+)$/);
    if (qMatch && method === 'GET') {
      const r = api.getQuestion(qMatch[1]);
      sendJson(res, r.status, r.body);
      return;
    }
    if (qMatch && method === 'DELETE') {
      requireLogin(user);
      const r = api.deleteQuestion(qMatch[1], user);
      sendJson(res, r.status, r.body);
      return;
    }
    const ansMatch = p.match(/^\/api\/questions\/(\d+)\/answers$/);
    if (ansMatch && method === 'POST') {
      requireLogin(user);
      const body = parseJsonBody(await readBody(req, 1024 * 1024));
      const r = api.createAnswer(ansMatch[1], body, [], user);
      sendJson(res, 201, r.body);
      return;
    }
    const bestMatch = p.match(/^\/api\/questions\/(\d+)\/best$/);
    if (bestMatch && method === 'POST') {
      requireLogin(user);
      const body = parseJsonBody(await readBody(req, 1024 * 16));
      const r = api.setBestAnswer(bestMatch[1], body.answer_id, user);
      sendJson(res, r.status, r.body);
      return;
    }
    const delAnsMatch = p.match(/^\/api\/questions\/(\d+)\/answers\/(\d+)$/);
    if (delAnsMatch && method === 'DELETE') {
      requireLogin(user);
      const q = api.deleteAnswer(delAnsMatch[1], delAnsMatch[2], user);
      sendJson(res, q.status, q.body);
      return;
    }

    // ---- 一对一答疑预约 ----
    if (p === '/api/tutor/slots' && method === 'GET') {
      const r = api.listTutorSlots({
        keyword: url.searchParams.get('keyword') || '',
        subject: url.searchParams.get('subject') || '',
        status: url.searchParams.get('status') || '',
      });
      sendJson(res, r.status, r.body);
      return;
    }
    if (p === '/api/tutor/slots' && method === 'POST') {
      requireLogin(user);
      const body = parseJsonBody(await readBody(req, 1024 * 64));
      const r = api.createTutorSlot(body, user);
      sendJson(res, r.status, r.body);
      return;
    }
    const slotDelMatch = p.match(/^\/api\/tutor\/slots\/(\d+)$/);
    if (slotDelMatch && method === 'DELETE') {
      requireLogin(user);
      const r = api.deleteTutorSlot(slotDelMatch[1], user);
      sendJson(res, r.status, r.body);
      return;
    }
    const slotMatch = p.match(/^\/api\/tutor\/slots\/(\d+)$/);
    if (slotMatch && method === 'GET') {
      const r = api.getTutorSlot(slotMatch[1]);
      sendJson(res, r.status, r.body);
      return;
    }
    const bookMatch = p.match(/^\/api\/tutor\/slots\/(\d+)\/book$/);
    if (bookMatch && method === 'POST') {
      requireLogin(user);
      const body = parseJsonBody(await readBody(req, 1024 * 64));
      const r = api.bookTutorSlot(bookMatch[1], body, user);
      sendJson(res, 201, r.body);
      return;
    }
    const bookingMatch = p.match(/^\/api\/tutor\/bookings\/(\d+)\/(confirm|done|cancel)$/);
    if (bookingMatch && method === 'POST') {
      requireLogin(user);
      const action = bookingMatch[2];
      const r = action === 'confirm' ? api.confirmTutorBooking(bookingMatch[1], user)
        : action === 'done' ? api.finishTutorBooking(bookingMatch[1], user)
          : api.cancelTutorBooking(bookingMatch[1], user);
      sendJson(res, r.status, r.body);
      return;
    }

    sendError(res, 404, '接口不存在');
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[api error]', req.method, p, err);
    sendError(res, status, err.message || '服务器内部错误');
  }
}

function requireLogin(user) {
  if (!user) throw Object.assign(new Error('请先登录'), { status: 401 });
}

/** 解析 multipart/form-data（零依赖） */
function parseMultipart(req, buf, boundary) {
  const fields = {};
  const files = [];
  const delimiter = Buffer.from('--' + boundary);
  let pos = buf.indexOf(delimiter);
  while (pos !== -1) {
    const next = buf.indexOf(delimiter, pos + delimiter.length);
    if (next === -1) break;
    const part = buf.slice(pos + delimiter.length + 2, next - 2); // 去掉前缀 \r\n 和结尾 \r\n
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const headerText = part.slice(0, sep).toString('utf8');
      const content = part.slice(sep + 4);
      const nameM = headerText.match(/name="([^"]*)"/);
      const fileM = headerText.match(/filename="([^"]*)"/);
      const typeM = headerText.match(/Content-Type:\s*([^\r\n]+)/i);
      if (nameM) {
        if (fileM) {
          if (fileM[1]) {
            const rawName = fileM[1];
            let decoded = rawName;
            if (/[\u0080-\u00FF]/.test(rawName) && !/[^\x00-\xFF]/.test(rawName)) {
              try { decoded = Buffer.from(rawName, 'latin1').toString('utf8'); } catch (e) { decoded = rawName; }
            }
            files.push({
              field: nameM[1],
              filename: decoded,
              mime: typeM ? typeM[1].trim() : 'application/octet-stream',
              size: content.length,
              buffer: Buffer.from(content),
            });
          }
        } else {
          fields[nameM[1]] = content.toString('utf8');
        }
      }
    }
    pos = next;
  }
  return { fields, files };
}

/** 带文件上传的接口：multipart/form-data */
async function handleUpload(req, res, url) {
  const token = readToken(req);
  const user = auth.userFromToken(token);
  const p = url.pathname.replace(/\/+$/, '');
  try {
    requireLogin(user);
    const ctype = req.headers['content-type'] || '';
    const bm = ctype.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!bm) throw Object.assign(new Error('请求必须为 multipart/form-data'), { status: 400 });
    const boundary = bm[1] || bm[2];
    const maxTotal = 6 * 1024 * 1024 + 2 * 1024 * 1024; // 5MB 文件 + 表单余量
    const buf = await readBody(req, maxTotal);
    const { fields, files } = parseMultipart(req, buf, boundary);

    if (p === '/api/notes' && req.method === 'POST') {
      const r = api.createNote(fields, files, user);
      sendJson(res, 201, r.body);
      return;
    }
    const ansMatch = p.match(/^\/api\/questions\/(\d+)\/answers$/);
    if (ansMatch && req.method === 'POST') {
      const r = api.createAnswer(ansMatch[1], fields, files, user);
      sendJson(res, 201, r.body);
      return;
    }
    const qMatch = p.match(/^\/api\/questions$/);
    if (qMatch && req.method === 'POST') {
      const r = api.createQuestion(fields, files, user);
      sendJson(res, 201, r.body);
      return;
    }
    sendError(res, 404, '上传接口不存在');
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[upload error]', err);
    sendError(res, status, err.message || '服务器内部错误');
  }
}

function createServer() {
  openDb();
  try {
    seedDemo();
    seedTutor();
  } catch (err) {
    console.error('演示数据初始化失败（可忽略）：', err.message);
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p.startsWith('/api/')) {
      const isUpload = (p === '/api/notes' && req.method === 'POST' && (req.headers['content-type'] || '').includes('multipart/form-data'))
        || (/^\/api\/questions(\/\d+\/answers)?$/.test(p) && req.method === 'POST' && (req.headers['content-type'] || '').includes('multipart/form-data'));
      if (isUpload) {
        await handleUpload(req, res, url);
      } else {
        await handleApi(req, res, url);
      }
      return;
    }
    serveStatic(req, res, p);
  });
  return server;
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`共享笔记库服务已启动：`);
    console.log(`  本机访问:  http://127.0.0.1:${PORT}`);
    console.log(`  局域网:    http://<本机IP>:${PORT}  （监听地址 ${HOST}）`);
  });
}

module.exports = { createServer };
