#!/usr/bin/env node
'use strict';

/**
 * 构建 GitHub Pages 静态演示站到 docs/
 * 内容：public/index.html + styles.css + app.core.js + app.ui.js + favicon.svg + demo-data.js + demo-files/
 * demo-data.js 在加载时设置 window.__DEMO_DATA，前端检测到后进入演示模式（只读）
 * 每次构建都会清空 docs/（包括旧截图），需要重新截图请运行 scripts/e2e_browser.py
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const PUBLIC = path.join(ROOT, 'public');

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function cleanDocs() {
  if (!fs.existsSync(DOCS)) return;
  for (const name of fs.readdirSync(DOCS)) {
    fs.rmSync(path.join(DOCS, name), { recursive: true, force: true });
  }
}

function main() {
  // 1. 先清理再导出演示数据（demo-data.js 写入 docs/）
  cleanDocs();
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'demo_data.js')], { stdio: 'inherit' });
  // 2. 复制前端静态文件
for (const f of ['styles.css', 'app.core.js', 'app.ui.js', 'favicon.svg']) copyFile(path.join(PUBLIC, f), path.join(DOCS, f));
  // 3. 生成 index.html：在 app.core.js 之后、app.ui.js 之前插入演示数据脚本（设置 window.__DEMO_DATA 即进入只读演示模式）
  let html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  html = html.replace('<script src="app.core.js"></script>', '<script src="app.core.js"></script>\n<script src="demo-data.js"></script>');
  fs.writeFileSync(path.join(DOCS, 'index.html'), html, 'utf8');

  // 4. 关闭 Pages 的 Jekyll 处理
  fs.writeFileSync(path.join(DOCS, '.nojekyll'), '', 'utf8');

  console.log('GitHub Pages 静态演示站已构建到 docs/（只读；截图由 e2e_browser.py 重新生成）');
}

main();
