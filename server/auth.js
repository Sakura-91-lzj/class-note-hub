'use strict';

/**
 * 鉴权方案（仿 Elixir 的“定名/改密码”思路，不需要记住任何 secret）：
 * 1) 第一次登录：输入昵称，系统创建账号（若昵称已存在且未设置密码，则绑定到该昵称；若已设置密码则需要密码）
 * 2) 登录成功后返回一个随机 token（存在 localStorage）；token 本身同时是“修改密码的凭据”
 *    任何知道该 token 的客户端都可以为该昵称设置/修改密码；泄露后可在“账号”里重新生成 token
 * 说明：这是小范围班级使用的简化方案，不适合高安全要求的场景。
 */

const crypto = require('crypto');
const { openDb } = require('./db');

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32, SCRYPT_PARAMS).toString('hex');
}

function verifyPassword(password, stored) {
  try {
    const [salt, hash] = stored.split('$');
    const calc = crypto.scryptSync(password, salt, 32, SCRYPT_PARAMS);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === calc.length && crypto.timingSafeEqual(calc, expected);
  } catch {
    return false;
  }
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function publicUser(row) {
  if (!row) return null;
  return { id: row.id, nickname: row.nickname, is_admin: !!row.is_admin, has_password: !!row.pass_hash, created_at: row.created_at };
}

/** 昵称登录：allowRegister 为 true 时，昵称不存在则创建 */
function loginWithNickname(nickname, password, allowRegister) {
  const db = openDb();
  const nick = String(nickname || '').trim().slice(0, 30);
  if (!nick) throw Object.assign(new Error('昵称不能为空'), { status: 400 });
  if (nick.length < 2) throw Object.assign(new Error('昵称至少 2 个字'), { status: 400 });

  let user = db.prepare('SELECT * FROM users WHERE nickname = ?').get(nick);
  if (!user) {
    if (!allowRegister) throw Object.assign(new Error('该昵称尚未注册'), { status: 404 });
    const pw = String(password || '');
    if (pw && pw.length < 6) throw Object.assign(new Error('密码至少 6 位'), { status: 400 });
    const now = Date.now();
    // 注册时如果填了密码就立刻保存哈希，之后每次登录都要校验
    const result = db.prepare('INSERT INTO users (nickname, pass_hash, is_admin, created_at) VALUES (?, ?, 0, ?)').run(nick, pw ? makePassHash(pw) : '', now);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  } else if (user.pass_hash) {
    if (!password || !verifyPassword(String(password), user.pass_hash)) {
      throw Object.assign(new Error('密码不正确'), { status: 401 });
    }
  } else if (password) {
    // 老账号还没有密码：第一次带密码登录时把密码绑定上去
    const pw = String(password);
    if (pw.length < 6) throw Object.assign(new Error('密码至少 6 位'), { status: 400 });
    setPassword(user.id, pw);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  }

  const token = randomToken();
  const now = Date.now();
  db.prepare('INSERT INTO user_tokens (token_hash, user_id, created_at, last_used_at) VALUES (?, ?, ?, ?)').run(sha256(token), user.id, now, now);
  return { token, user: publicUser(user) };
}

function makePassHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + '$' + hashPassword(password, salt);
}

function userFromToken(token) {
  if (!token) return null;
  const db = openDb();
  const row = db.prepare(
    `SELECT u.* FROM user_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`
  ).get(sha256(token));
  if (!row) return null;
  db.prepare('UPDATE user_tokens SET last_used_at = ? WHERE token_hash = ?').run(Date.now(), sha256(token));
  return row;
}

function revokeToken(token) {
  if (!token) return;
  const db = openDb();
  db.prepare('DELETE FROM user_tokens WHERE token_hash = ?').run(sha256(token));
}

/** 修改/设置密码（需要当前 token 有效） */
function setPassword(userId, password) {
  const pw = String(password || '');
  if (pw.length < 6) throw Object.assign(new Error('密码至少 6 位'), { status: 400 });
  const db = openDb();
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(salt + '$' + hashPassword(pw, salt), userId);
}

function clearPassword(userId) {
  const db = openDb();
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run('', userId);
}

/** 重新生成 token（旧 token 全部失效） */
function rotateToken(userId) {
  const db = openDb();
  const token = randomToken();
  db.prepare('DELETE FROM user_tokens WHERE user_id = ?').run(userId);
  const now = Date.now();
  db.prepare('INSERT INTO user_tokens (token_hash, user_id, created_at, last_used_at) VALUES (?, ?, ?, ?)').run(sha256(token), userId, now, now);
  return token;
}

module.exports = { loginWithNickname, userFromToken, revokeToken, setPassword, clearPassword, rotateToken, publicUser, verifyPassword };
