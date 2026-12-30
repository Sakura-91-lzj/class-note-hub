/* 共享笔记库 - 前端核心工具（浏览器与 Node 均可使用，便于单元测试）
   注意：本文件不能依赖 window/document。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Hubs = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_FILE_BYTES = 5 * 1024 * 1024; // 单文件 5MB，与后端保持一致
  var ALLOWED_EXTS = ['.pdf', '.txt', '.md', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.zip', '.csv'];
  var TEXT_EXTS = ['.txt', '.md', '.csv'];

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function getExt(name) {
    var i = String(name || '').lastIndexOf('.');
    return i >= 0 ? String(name).slice(i).toLowerCase() : '';
  }

  function formatSize(bytes) {
    var b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1024 / 1024).toFixed(2) + ' MB';
  }

  function formatDate(ts) {
    var d = new Date(Number(ts) || 0);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function parseTags(text) {
    var parts = String(text || '').split(/[,，、\s]+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].trim().slice(0, 20);
      if (t && out.indexOf(t) === -1) out.push(t);
    }
    return out.slice(0, 8);
  }

  /** 正文渲染：**加粗**，按行分段 */
  function renderContent(text) {
    var s = String(text == null ? '' : text);
    if (!s) return '';
    return s.split(/\n+/).map(function (line) {
      var t = escapeHtml(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      return '<p>' + t + '</p>';
    }).join('');
  }

  /** 简化 markdown 渲染（用于示例附件预览）：标题、列表、加粗、段落 */
  function renderMarkdown(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var html = '';
    var inList = false;
    var closeList = function () { if (inList) { html += '</ul>'; inList = false; } };
    lines.forEach(function (line) {
      var md = line.match(/^(#{1,3})\s+(.*)$/);
      var li = line.match(/^\s*[-*]\s+(.*)$/);
      if (md) {
        closeList();
        var lvl = md[1].length;
        html += '<p><strong>' + escapeHtml(md[2].replace(/\*\*(.+?)\*\*/g, '$1')) + '</strong></p>';
      } else if (li) {
        if (!inList) { html += '<ul style="margin:0 0 10px 18px;padding:0">'; inList = true; }
        html += '<li>' + escapeHtml(li[1].replace(/\*\*(.+?)\*\*/g, '$1')) + '</li>';
      } else if (!line.trim()) {
        closeList();
      } else {
        closeList();
        html += '<p>' + escapeHtml(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>') + '</p>';
      }
    });
    closeList();
    return html;
  }

  function validateFile(file) {
    if (!file) return '文件为空';
    var ext = getExt(file.name);
    if (ALLOWED_EXTS.indexOf(ext) === -1) return '不支持的文件类型：' + file.name + '（支持 ' + ALLOWED_EXTS.join(' ') + '）';
    if (!file.size) return '文件内容为空：' + file.name;
    if (file.size > MAX_FILE_BYTES) return '文件大小超过 5MB：' + file.name;
    return '';
  }

  function validateFiles(files) {
    for (var i = 0; i < files.length; i++) {
      var err = validateFile(files[i]);
      if (err) return err;
    }
    return '';
  }

  /**
   * 收集标签与该分类下所有条目
   * items: [{tags:[...], subject: '...', status:'open'}]
   */
  function collectTags(items) {
    var tags = [];
    (items || []).forEach(function (it) {
      (it.tags || []).forEach(function (t) { if (tags.indexOf(t) === -1) tags.push(t); });
    });
    return tags;
  }

  /** 关键词/标签/状态 本地过滤（与后端规则一致，用于静态演示与前端即时筛选） */
  function filterItems(items, opts) {
    opts = opts || {};
    var k = String(opts.keyword || '').trim().toLowerCase();
    return (items || []).filter(function (it) {
      if (opts.tag && (it.tags || []).indexOf(opts.tag) === -1) return false;
      if (opts.status && it.status !== opts.status) return false;
      if (k) {
        var hay = [it.title, it.body, it.summary, it.content, it.subject, (it.tags || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(k) === -1) return false;
      }
      return true;
    });
  }

  return {
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    ALLOWED_EXTS: ALLOWED_EXTS,
    TEXT_EXTS: TEXT_EXTS,
    escapeHtml: escapeHtml,
    getExt: getExt,
    formatSize: formatSize,
    formatDate: formatDate,
    parseTags: parseTags,
    renderContent: renderContent,
    renderMarkdown: renderMarkdown,
    validateFile: validateFile,
    validateFiles: validateFiles,
    collectTags: collectTags,
    filterItems: filterItems
  };
});
