/* 共享笔记库 - 页面交互（浏览器端）
   数据来源：
   - 本地模式：/api/* 后端（node server/index.js）
   - 演示模式：window.__DEMO_DATA（GitHub Pages 静态演示，只读）
*/
(function () {
  'use strict';

  var H = window.Hubs;
  var esc = H.escapeHtml;

  /* ------------------------------ 基础工具 ------------------------------ */
  function $(id) { return document.getElementById(id); }
  function fval(form, name) { var el = form.elements[name]; return el ? String(el.value || '').trim() : ''; }
  function show(el) { if (el) el.style.display = ''; }
  function hide(el) { if (el) el.style.display = 'none'; }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ------------------------------ API 层 ------------------------------ */
  var TOKEN_KEY = 'cnh_token';
  var demoMode = !!window.__DEMO_DATA;

  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }

  function parseError(res, text) {
    try { var j = JSON.parse(text); if (j && j.error) return j.error; } catch (e) {}
    return '请求失败（HTTP ' + res.status + '）';
  }

  function api(path, options) {
    options = options || {};
    var headers = {};
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    var body = options.body;
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    return fetch(path, { method: options.method || 'GET', headers: headers, body: body }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error((data && data.error) || parseError(res, text));
          err.status = res.status;
          if (res.status === 401 && path !== '/api/me') { setToken(''); }
          throw err;
        }
        return data;
      });
    });
  }

  /* ------------------------------ 状态 ------------------------------ */
  var state = {
    page: 'notes',
    user: null,
    notes: [],
    objects: [], // 演示模式下的对象 URL
    noteFilters: { keyword: '', subject: '', tag: '全部' },
    qaFilters: { keyword: '', status: '', tag: '全部' },
    subjects: [],
    qSubjects: [],
    tutorSlots: [],
    tutorSubjects: [],
    tutorFilters: { keyword: '', subject: '', status: '', mine: false },
    currentNote: null,
    currentQ: null,
    pendingFiles: [], // 笔记/提问表单待上传文件
    answerFiles: []
  };

  /* ------------------------------ 演示模式数据 ------------------------------ */
  function loadDemoData() {
    var d = window.__DEMO_DATA || { notes: [], questions: [], tutor_slots: [], users: [] };
    return Promise.resolve({ notes: d.notes || [], questions: d.questions || [], tutor_slots: d.tutor_slots || [] });
  }

  function loadAll() {
    if (demoMode) {
      return loadDemoData().then(function (d) {
        state.notes = d.notes;
        state.subjects = uniqueSubjects(state.notes);
        state.qs = d.questions;
        state.qSubjects = uniqueSubjects(state.qs);
        state.tutorSlots = d.tutor_slots;
        state.tutorSubjects = uniqueSubjects(state.tutorSlots);
      });
    }
    return Promise.all([api('/api/notes'), api('/api/questions'), api('/api/tutor/slots')]).then(function (arr) {
      state.notes = arr[0].items || [];
      state.subjects = arr[0].subjects || [];
      state.qs = arr[1].items || [];
      state.qSubjects = arr[1].subjects || [];
      state.tutorSlots = arr[2].items || [];
      state.tutorSubjects = arr[2].subjects || [];
    });
  }

  function uniqueSubjects(slots) {
    var out = [];
    (slots || []).forEach(function (s) { if (s.subject && out.indexOf(s.subject) === -1) out.push(s.subject); });
    return out.sort();
  }

  function fetchMe() {
    if (demoMode) { state.user = null; return Promise.resolve(); }
    var token = getToken();
    if (!token) { state.user = null; return Promise.resolve(); }
    return api('/api/me').then(function (r) { state.user = r.user || null; if (!state.user) setToken(''); }).catch(function () { setToken(''); state.user = null; });
  }

  function refreshAll() {
    return loadAll().then(function () { renderAll(); }).catch(function (e) { toast('加载失败：' + e.message); });
  }

  /* ------------------------------ 顶栏 ------------------------------ */
  function renderTop() {
    var box = $('topActions');
    if (demoMode) {
      box.innerHTML = '<span class="who">演示模式 · 只读</span>';
      return;
    }
    if (state.user) {
      box.innerHTML = '<span class="who">👤 ' + esc(state.user.nickname) + (state.user.is_admin ? '（管理员）' : '') + '</span>' +
        '<button class="btn-ghost" id="btnLogout">退出</button>';
      $('btnLogout').onclick = function () {
        api('/api/auth/logout', { method: 'POST' }).catch(function () {}).then(function () {
          setToken(''); state.user = null; renderTop(); renderAll();
          closeOverlay('loginOverlay'); toast('已退出登录');
        });
      };
    } else {
      box.innerHTML = '<button class="btn-ghost" id="btnLoginTop">登录 / 注册</button>';
      $('btnLoginTop').onclick = function () { openOverlay('loginOverlay'); };
    }
  }

  /* ------------------------------ 标签页 ------------------------------ */
  function switchTab(tab) {
    state.page = tab;
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === tab);
    var panels = document.querySelectorAll('.panel');
    for (var j = 0; j < panels.length; j++) panels[j].classList.toggle('active', panels[j].id === 'panel-' + tab);
    if (tab === 'notes') renderNotes();
    if (tab === 'qa') renderQa();
    if (tab === 'tutor') renderTutor();
    if (tab === 'me') renderMe();
  }

  /* ------------------------------ 笔记列表 ------------------------------ */
  function renderChips(container, tags, activeTag, onPick, maxVisible) {
    var expanded = container.getAttribute('data-expanded') === '1';
    var visible = tags;
    if (maxVisible && tags.length > maxVisible && !expanded) {
      visible = tags.slice(0, maxVisible);
      if (activeTag && activeTag !== '全部' && visible.indexOf(activeTag) === -1) visible = visible.concat([activeTag]);
    }
    var html = ['全部'].concat(visible).map(function (t) {
      return '<button class="chip' + (activeTag === t ? ' active' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
    if (maxVisible && tags.length > maxVisible) {
      html += '<button class="chip chip-more" data-more="1">' + (expanded ? '收起标签 ▴' : '更多标签 +' + (tags.length - maxVisible)) + '</button>';
    }
    container.innerHTML = html;
    container.onclick = function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      if (b.getAttribute('data-more')) {
        container.setAttribute('data-expanded', expanded ? '0' : '1');
        onPick(activeTag);
        return;
      }
      onPick(b.getAttribute('data-tag'));
    };
  }

  function renderSubjectOptions(select, subjects, value) {
    var html = '<option value="">全部学科</option>' + subjects.map(function (s) {
      return '<option value="' + esc(s) + '"' + (s === value ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('');
    select.innerHTML = html;
  }

  function renderNotes() {
    var f = state.noteFilters;
    var list = H.filterItems(state.notes, { keyword: f.keyword, tag: f.tag === '全部' ? '' : f.tag });
    if (f.subject) list = list.filter(function (n) { return n.subject === f.subject; });

    $('notesBadge').textContent = state.notes.length;
    renderSubjectOptions($('noteSubject'), state.subjects || [], f.subject);
    renderChips($('noteChips'), H.collectTags(state.notes), f.tag, function (t) { state.noteFilters.tag = t; renderNotes(); }, 18);

    $('noteCount').textContent = (f.keyword || f.subject || f.tag !== '全部')
      ? '找到 ' + list.length + ' 篇相关笔记（共 ' + state.notes.length + ' 篇）'
      : '全部 ' + state.notes.length + ' 篇笔记 · 点卡片查看正文和附件';
    $('noteEmpty').style.display = list.length === 0 ? '' : 'none';

    $('noteGrid').innerHTML = list.map(function (n) {
      var files = n.files || [];
      var attach = files.length ? '<span class="attach-mark">📎 ' + files.length + ' 个附件</span>' : '';
      return '<div class="card" data-id="' + n.id + '">' +
        '<div class="tagline">' + (n.subject ? '<span class="tag subject">' + esc(n.subject) + '</span>' : '') +
        (n.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<h3>' + esc(n.title) + '</h3>' +
        '<p class="summary">' + esc(n.summary || '') + '</p>' +
        '<div class="meta"><span>' + esc(n.author || '') + ' · ' + H.formatDate(n.created_at) + '</span>' +
        '<span class="right">' + attach + '</span></div>' +
        '</div>';
    }).join('');
  }

  /* ------------------------------ 笔记详情 ------------------------------ */
  function openNote(note) {
    state.currentNote = note;
    var files = note.files || [];
    $('dTitle').textContent = note.title;
    $('dTags').innerHTML = (note.subject ? '<span class="tag subject">' + esc(note.subject) + '</span>' : '') +
      (note.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    $('dInfo').textContent = [note.author, note.subject, H.formatDate(note.created_at)].filter(Boolean).join(' · ');
    $('dContent').innerHTML = note.content ? H.renderContent(note.content) : '<p style="color:#9ca3af">（这篇笔记只有附件，请下载查看）</p>';

    var box = $('dFilesBox');
    box.innerHTML = '';
    if (files.length) {
      // 图片类附件（例如手写笔记的照片、截图）直接在详情里以缩略图展示，点开查看原图
      var imageFiles = files.filter(function (f) {
        return f.download_url && ['.png', '.jpg', '.jpeg', '.gif', '.webp'].indexOf(H.getExt(f.name)) !== -1;
      });
      if (imageFiles.length) {
        var galleryTitle = document.createElement('h3');
        galleryTitle.textContent = '图片预览（点击查看原图）';
        box.appendChild(galleryTitle);
        var gallery = document.createElement('div');
        gallery.className = 'img-gallery';
        imageFiles.forEach(function (f) {
          var a = document.createElement('a');
          a.href = f.download_url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.title = '点击查看原图：' + f.name;
          var img = document.createElement('img');
          img.src = f.download_url;
          img.alt = f.name;
          img.loading = 'lazy';
          a.appendChild(img);
          gallery.appendChild(a);
        });
        box.appendChild(gallery);
      }
      var h = document.createElement('h3');
      h.textContent = '附件（点击下载）';
      box.appendChild(h);
      var list = document.createElement('div');
      list.className = 'file-list';
      files.forEach(function (f) {
        var item = document.createElement('div');
        item.className = 'file-item';
        var a = document.createElement('a');
        a.href = f.download_url;
        a.setAttribute('download', f.name);
        a.textContent = '📎 ' + f.name;
        a.target = '_blank';
        item.appendChild(a);
        var sz = document.createElement('span');
        sz.className = 'fsize';
        sz.textContent = H.formatSize(f.size);
        item.appendChild(sz);
        if (f.isText) {
          var b = document.createElement('button');
          b.className = 'btn small secondary';
          b.textContent = '在线预览';
          b.onclick = function () { previewText(f); };
          item.appendChild(b);
        }
        list.appendChild(item);
      });
      box.appendChild(list);
    }

    var actions = $('dActions');
    actions.innerHTML = '';
    if (!demoMode && state.user && (state.user.id === note.author_id || state.user.is_admin)) {
      var del = document.createElement('button');
      del.className = 'btn small danger';
      del.textContent = '删除这篇笔记';
      del.onclick = function () {
        if (!confirm('确定删除《' + note.title + '》吗？其附件也会一起删除。')) return;
        api('/api/notes/' + note.id, { method: 'DELETE' }).then(function () {
          closeOverlay('detailOverlay'); toast('已删除');
          return refreshAll();
        }).catch(function (e) { toast(e.message); });
      };
      actions.appendChild(del);
    }
    openOverlay('detailOverlay');
  }

  function previewText(f) {
    if (f.demo_text != null) { showTextPreview(f, f.demo_text); return; }
    api('/api/files/' + f.id).then(function (r) { showTextPreview(f, r.text || ''); }).catch(function (e) { toast(e.message); });
  }

  function showTextPreview(f, text) {
    var overlay = $('previewOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'overlay';
      overlay.id = 'previewOverlay';
      overlay.innerHTML = '<div class="sheet"><div class="top"><h2 id="pvTitle"></h2><button class="close" aria-label="关闭">×</button></div>' +
        '<p class="info">在线预览（仅支持文本类文件：txt / md / csv）</p><div class="content" id="pvBody"></div></div>';
      document.body.appendChild(overlay);
      overlay.querySelector('.close').onclick = function () { overlay.classList.remove('show'); };
      overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.classList.remove('show'); });
    }
    $('pvTitle').textContent = f.name;
    $('pvBody').innerHTML = fmtPreviewText(f.name, text);
    overlay.classList.add('show');
  }

  function fmtPreviewText(name, text) {
    var ext = H.getExt(name);
    if (ext === '.md') return H.renderMarkdown(text);
    if (ext === '.csv') {
      var rows = String(text).split(/\r?\n/).filter(Boolean).slice(0, 200).map(function (r) { return r.split(','); });
      return '<table style="border-collapse:collapse;font-size:13px">' + rows.map(function (cells) {
        return '<tr>' + cells.map(function (c) { return '<td style="border:1px solid #e5e7eb;padding:4px 8px">' + esc(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table>';
    }
    return '<p style="white-space:pre-wrap">' + esc(text) + '</p>';
  }

  /* ------------------------------ 答疑列表 ------------------------------ */
  function statusLabel(status) {
    if (status === 'resolved') return '<span class="tag ok">已解决</span>';
    if (status === 'answered') return '<span class="tag warn">已有回答</span>';
    return '<span class="tag" style="background:#fef2f2;color:#b91c1c">待解决</span>';
  }

  function renderQa() {
    var f = state.qaFilters;
    var list = H.filterItems(state.qs, { keyword: f.keyword, tag: f.tag === '全部' ? '' : f.tag, status: f.status });
    $('qaBadge').textContent = state.qs.length;
    renderChips($('qaChips'), H.collectTags(state.qs), f.tag, function (t) { state.qaFilters.tag = t; renderQa(); });
    $('qaCount').textContent = (f.keyword || f.status || f.tag !== '全部')
      ? '找到 ' + list.length + ' 个相关问题（共 ' + state.qs.length + ' 个）'
      : '全部 ' + state.qs.length + ' 个问题 · 看到会的问题就帮同学回复一下吧';
    $('qaEmpty').style.display = list.length === 0 ? '' : 'none';
    $('qaGrid').innerHTML = list.map(function (q) {
      return '<div class="q-card" data-id="' + q.id + '">' +
        '<div class="tagline">' + statusLabel(q.status) + (q.subject ? '<span class="tag subject">' + esc(q.subject) + '</span>' : '') +
        (q.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<h3>' + esc(q.title) + '</h3>' +
        '<p class="body-preview">' + esc(q.body || '') + '</p>' +
        '<div class="foot"><span>' + esc(q.author) + ' · ' + H.formatDate(q.created_at) + '</span>' +
        '<span>' + (q.answer_count ? '💬 ' + q.answer_count + ' 条回答' : '暂无回答') + '</span></div>' +
        '</div>';
    }).join('');
  }

  /* ------------------------------ 问题详情 ------------------------------ */
  function openQuestion(q) {
    state.currentQ = q;
    $('qdTitle').textContent = q.title;
    $('qdTags').innerHTML = statusLabel(q.status) + (q.subject ? '<span class="tag subject">' + esc(q.subject) + '</span>' : '') +
      (q.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    $('qdInfo').textContent = [q.author, q.subject, H.formatDate(q.created_at)].filter(Boolean).join(' · ');
    $('qdBody').innerHTML = q.body ? H.renderContent(q.body) : '<p style="color:#9ca3af">（未填写问题描述）</p>';

    // 问题附件
    var qbox = $('qdFilesBox');
    qbox.innerHTML = '';
    if ((q.files || []).length) {
      var h = document.createElement('h3'); h.textContent = '问题附件'; qbox.appendChild(h);
      qbox.appendChild(fileListEl(q.files));
    }

    // 回答列表
    var ans = q.answers || [];
    $('qdAnswerCount').textContent = ans.length;
    $('qdAnswers').innerHTML = ans.map(function (a) {
      var best = a.is_best;
      var filesHtml = (a.files || []).length ? fileListEl(a.files).outerHTML : '';
      var actions = '';
      if (!demoMode && state.user && state.user.id === q.author_id && !best) {
        actions += '<button class="btn small secondary btn-best" data-answer="' + a.id + '">采纳为最佳回答</button>';
      }
      if (!demoMode && state.user && state.user.id === a.author_id) {
        actions += '<button class="btn small linklike btn-del-answer" data-answer="' + a.id + '">删除</button>';
      }
      return '<div class="answer-item' + (best ? ' best' : '') + '" data-answer="' + a.id + '">' +
        '<div class="answer-head"><span><b>' + esc(a.author) + '</b> · ' + H.formatDate(a.created_at) + '</span>' +
        (best ? '<span class="tag ok">✓ 提问者已采纳</span>' : '') + '</div>' +
        '<div class="answer-body">' + H.renderContent(a.body) + '</div>' + filesHtml +
        (actions ? '<div class="answer-actions">' + actions + '</div>' : '') +
        '</div>';
    }).join('') || '<p class="empty" style="padding:14px 0">还没有人回答，快来帮帮这位同学吧。</p>';

    // 回答表单 / 登录提示
    if (demoMode) {
      $('qdAnswerForm').style.display = 'none';
      $('qdLoginHint').style.display = 'block';
      $('qdLoginHint').innerHTML = '<p class="notice info" style="margin-top:14px">演示模式下只能浏览，不能提交回答。</p>';
    } else if (state.user) {
      $('qdAnswerForm').style.display = 'block';
      $('qdLoginHint').style.display = 'none';
      $('qdAnswerBody').value = '';
      state.answerFiles = [];
      renderFileList($('qdAnswerFileList'), state.answerFiles);
      $('qdAnswerError').textContent = '';
    } else {
      $('qdAnswerForm').style.display = 'none';
      $('qdLoginHint').style.display = 'block';
      $('qdLoginHint').innerHTML = '<p class="notice info" style="margin-top:14px">登录后即可回答这个问题。 <button class="btn small" id="qdLoginBtn">去登录</button></p>';
      $('qdLoginBtn').onclick = function () { closeOverlay('qDetailOverlay'); openOverlay('loginOverlay'); };
    }

    // 提问者删除问题
    var qa = $('qdActions');
    qa.innerHTML = '';
    if (!demoMode && state.user && (state.user.id === q.author_id || state.user.is_admin)) {
      var del = document.createElement('button');
      del.className = 'btn small danger';
      del.textContent = '删除这个问题';
      del.onclick = function () {
        if (!confirm('确定删除《' + q.title + '》吗？它的回答也会一起删除。')) return;
        api('/api/questions/' + q.id, { method: 'DELETE' }).then(function () {
          closeOverlay('qDetailOverlay'); toast('已删除'); return refreshAll();
        }).catch(function (e) { toast(e.message); });
      };
      qa.appendChild(del);
    }
    openOverlay('qDetailOverlay');
  }

  function fileListEl(files) {
    var list = document.createElement('div');
    list.className = 'file-list';
    (files || []).forEach(function (f) {
      var item = document.createElement('div');
      item.className = 'file-item';
      var a = document.createElement('a');
      a.href = f.download_url || '#';
      a.textContent = '📎 ' + f.name;
      a.target = '_blank';
      if (f.download_url && !/^blob:|^data:/.test(f.download_url)) a.setAttribute('download', f.name);
      if (demoMode && f.demo_text != null && !/^data:/.test(f.download_url || '')) {
        a.href = 'javascript:void(0)';
        a.title = '演示模式：仅文本类附件可在线预览';
      }
      item.appendChild(a);
      var sz = document.createElement('span');
      sz.className = 'fsize';
      sz.textContent = H.formatSize(f.size);
      item.appendChild(sz);
      if (f.ext && (f.ext === '.png' || f.ext === '.jpg' || f.ext === '.jpeg' || f.ext === '.gif' || f.ext === '.webp') && /^data:/.test(f.download_url || '')) {
        var img = document.createElement('img');
        img.src = f.download_url;
        img.alt = f.name;
        img.style.cssText = 'max-width:100%;max-height:260px;border-radius:8px;display:block;margin-top:6px';
        item.appendChild(img);
      }
      if (f.isText && (!demoMode || f.demo_text != null)) {
        var b = document.createElement('button');
        b.className = 'btn small secondary';
        b.textContent = '在线预览';
        b.onclick = function () { previewText(f); };
        item.appendChild(b);
      }
      list.appendChild(item);
    });
    return list;
  }

  /* ------------------------------ 弹层开关 ------------------------------ */
  function openOverlay(id) { $(id).classList.add('show'); document.body.style.overflow = 'hidden'; if (id === 'loginOverlay') $('loginError').textContent = ''; }
  function closeOverlay(id) {
    $(id).classList.remove('show');
    if (!$('detailOverlay').classList.contains('show') && !$('qDetailOverlay').classList.contains('show') && !$('noteOverlay').classList.contains('show') && !$('qOverlay').classList.contains('show') && !$('loginOverlay').classList.contains('show')) document.body.style.overflow = '';
  }

  /* ------------------------------ 文件选择 ------------------------------ */
  function renderFileList(container, files) {
    if (!files.length) { container.innerHTML = ''; return; }
    container.innerHTML = files.map(function (f, i) {
      return '<div class="file-item"><span class="fname">' + esc(f.name) + '</span><span class="fsize">' + H.formatSize(f.size) + '</span>' +
        '<button type="button" class="btn small linklike" data-remove="' + i + '">移除</button></div>';
    }).join('');
    container.onclick = function (e) {
      var b = e.target.closest('[data-remove]');
      if (!b) return;
      files.splice(parseInt(b.getAttribute('data-remove'), 10), 1);
      renderFileList(container, files);
    };
  }

  function addFiles(target, files) {
    for (var i = 0; i < files.length; i++) {
      var err = H.validateFile(files[i]);
      if (err) { toast(err); continue; }
      target.push(files[i]);
    }
  }

  /* ------------------------------ 一对一答疑预约 ------------------------------ */
  function findTutorSlot(id) {
    return (state.tutorSlots || []).filter(function (s) { return s.id === Number(id); })[0] || null;
  }

  function applyTutorSlotUpdate(slot) {
    if (!slot) return;
    var found = false;
    for (var i = 0; i < state.tutorSlots.length; i++) {
      if (state.tutorSlots[i].id === slot.id) { state.tutorSlots[i] = slot; found = true; break; }
    }
    if (!found) state.tutorSlots.unshift(slot);
    state.tutorSubjects = uniqueSubjects(state.tutorSlots);
  }

  function tutorStatusTag(slot) {
    var b = slot.booking;
    if (slot.status === 'done') return '<span class="tag muted">已完成</span>';
    if (slot.status === 'open') return '<span class="tag ok">可预约</span>';
    if (b && b.status === 'confirmed') return '<span class="tag confirmed">已确认</span>';
    return '<span class="tag warn">待确认</span>';
  }

  function renderTutor() {
    var f = state.tutorFilters;
    var user = state.user;
    $('tutorDemoNotice').style.display = demoMode ? '' : 'none';
    var all = state.tutorSlots || [];
    var subs = (state.tutorSubjects && state.tutorSubjects.length) ? state.tutorSubjects : uniqueSubjects(all);
    $('tutorBadge').textContent = all.length;
    renderSubjectOptions($('tutorSubject'), subs, f.subject);

    var myBtn = $('btnMyTutor');
    myBtn.textContent = f.mine ? '← 查看全部时段' : '我的预约';
    myBtn.className = 'btn' + (f.mine ? ' secondary' : '');
    myBtn.title = f.mine ? '返回查看全部答疑时段' : '只看我发布的和我预约的时段';

    var k = String(f.keyword || '').trim().toLowerCase();
    var list = all.filter(function (s) {
      if (f.subject && s.subject !== f.subject) return false;
      if (f.status && s.status !== f.status) return false;
      if (f.mine) {
        var related = !!user && (s.helper_id === user.id || (s.booking && s.booking.learner_id === user.id));
        if (!related) return false;
      }
      if (k) {
        var hay = [s.subject, s.topic, s.helper, s.time_text, s.place, s.note, s.booking ? s.booking.question : ''].join(' ').toLowerCase();
        if (hay.indexOf(k) === -1) return false;
      }
      return true;
    });

    var openCount = all.filter(function (s) { return s.status === 'open'; }).length;
    $('tutorCount').textContent = f.mine
      ? '与我相关：' + list.length + ' 个时段（我发布的 + 我预约的）'
      : '共 ' + all.length + ' 个答疑时段 · ' + openCount + ' 个可预约 · 发布一个时段，帮同学解决卡住的地方吧';
    $('tutorEmpty').textContent = f.mine
      ? '还没有与你相关的答疑时段。点「发布答疑时段」当一次小老师，或者去预约同学吧。'
      : '暂时没有找到匹配的答疑时段。';
    $('tutorEmpty').style.display = list.length === 0 ? '' : 'none';
    $('tutorList').innerHTML = list.map(tutorCardHtml).join('');
  }

  function tutorCardHtml(slot) {
    var user = state.user;
    var b = slot.booking;
    var isOwner = !!user && user.id === slot.helper_id;
    var isLearner = !!user && !!b && b.learner_id === user.id;
    var active = !!b && (b.status === 'pending' || b.status === 'confirmed');
    var html = '<div class="tutor-card' + (slot.status === 'done' ? ' is-done' : '') + '" data-slot="' + slot.id + '">';
    html += '<div class="tutor-head"><div class="tutor-avatar">' + esc(String(slot.helper || '?').slice(0, 1)) + '</div>' +
      '<div class="tutor-who"><b>' + esc(slot.helper) + '</b><span class="tag subject">' + esc(slot.subject) + '</span>' +
      (isOwner ? '<span class="tag subject">我发布的</span>' : isLearner ? '<span class="tag subject">我预约的</span>' : '') + '</div>' +
      '<div class="tutor-status">' + tutorStatusTag(slot) + '</div></div>';
    html += '<h3>' + esc(slot.topic) + '</h3>';
    html += '<div class="tutor-meta"><span>🕒 ' + esc(slot.time_text) + '</span>' + (slot.place ? '<span>📍 ' + esc(slot.place) + '</span>' : '') + '</div>';
    if (slot.note) html += '<p class="tutor-note">' + esc(slot.note) + '</p>';

    if (b) {
      html += '<div class="tutor-booking">' +
        '<div class="tb-line"><b>' + esc(b.learner) + '</b> 预约了这个时段 · ' + H.formatDate(b.created_at) + '</div>' +
        '<div class="tb-q">' + esc(b.question || '（没有填写具体问题，见面聊）') + '</div>';
      if (b.status === 'done') html += '<div class="tb-done">✓ 这次答疑已完成</div>';
      else if (isOwner && b.status === 'pending') html += '<div class="tb-note">这位同学正在等你的确认，确认后预约才正式生效。</div>';
      else if (isOwner && b.status === 'confirmed') html += '<div class="tb-note">已确认，答疑结束后记得点「标记已完成」。</div>';
      else if (isLearner && b.status === 'pending') html += '<div class="tb-note">等待 ' + esc(slot.helper) + ' 确认，确认前你可以取消预约。</div>';
      else if (isLearner && b.status === 'confirmed') html += '<div class="tb-done">✓ 已确认，记得按时参加。</div>';
      html += '</div>';
    }

    var actions = '';
    if (!demoMode && user && isOwner) {
      if (b && b.status === 'pending') actions += '<button class="btn small btn-tutor-act" data-act="confirm" data-booking="' + b.id + '">确认预约</button>';
      if (b && b.status === 'confirmed') actions += '<button class="btn small btn-tutor-act" data-act="done" data-booking="' + b.id + '">标记已完成</button>';
      if (active) actions += '<button class="btn small secondary btn-tutor-act" data-act="cancel" data-booking="' + b.id + '">取消预约</button>';
      if (!b) actions += '<button class="btn small danger btn-tutor-act" data-act="delete" data-slot="' + slot.id + '">撤下时段</button>';
    } else if (!demoMode && active && isLearner) {
      actions += '<button class="btn small secondary btn-tutor-act" data-act="cancel" data-booking="' + b.id + '">取消预约</button>';
    } else if (!demoMode && slot.status === 'open') {
      actions += '<button class="btn small btn-tutor-book" data-slot="' + slot.id + '">预约这个时段</button>';
    }
    if (actions) html += '<div class="tutor-foot"><span class="tutor-by">发布于 ' + H.formatDate(slot.created_at) + '</span><div class="tutor-actions">' + actions + '</div></div>';
    html += '</div>';
    return html;
  }

  function openBookOverlay(slot) {
    $('bookSlotId').value = slot.id;
    $('bookQuestion').value = '';
    $('bookError').textContent = '';
    $('btnConfirmBook').disabled = false;
    $('btnConfirmBook').textContent = '提交预约';
    $('bookSlotSummary').innerHTML = '<div class="tb-line"><b>' + esc(slot.helper) + '</b> · ' + esc(slot.subject) + '</div>' +
      '<div class="tb-q">' + esc(slot.topic) + '</div>' +
      '<div class="tb-line" style="margin:4px 0 0">🕒 ' + esc(slot.time_text) + (slot.place ? ' · 📍 ' + esc(slot.place) : '') + '</div>';
    openOverlay('bookOverlay');
  }

  function submitBooking() {
    var id = $('bookSlotId').value;
    var q = $('bookQuestion').value.trim();
    var btn = $('btnConfirmBook');
    btn.disabled = true; btn.textContent = '提交中…';
    api('/api/tutor/slots/' + id + '/book', { method: 'POST', body: { question: q } }).then(function (r) {
      applyTutorSlotUpdate(r.slot);
      closeOverlay('bookOverlay');
      toast('预约已提交，等 ' + r.slot.helper + ' 确认');
      renderAll();
    }).catch(function (e) {
      $('bookError').textContent = e.message;
      // 时段可能刚被别人预约：拉一下最新列表，关掉弹层后能看到真实状态
      if (e.status === 409) loadAll().then(function () { renderAll(); }).catch(function () {});
    }).then(function () { btn.disabled = false; btn.textContent = '提交预约'; });
  }

  function openSlotForm() {
    if (demoMode) { toast('演示模式只读，不能发布时段'); return; }
    if (!state.user) { openOverlay('loginOverlay'); toast('请先登录再发布答疑时段'); return; }
    var form = $('slotForm');
    form.reset();
    $('slotError').textContent = '';
    $('btnSaveSlot').disabled = false;
    $('btnSaveSlot').textContent = '发布时段';
    var subs = [];
    (state.subjects || []).concat(state.tutorSubjects || []).forEach(function (s) { if (s && subs.indexOf(s) === -1) subs.push(s); });
    $('tutorSubjectList').innerHTML = subs.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('');
    openOverlay('slotOverlay');
  }

  function submitSlot() {
    var form = $('slotForm');
    var payload = {
      subject: fval(form, 'subject'),
      topic: fval(form, 'topic'),
      time_text: fval(form, 'time_text'),
      place: fval(form, 'place'),
      note: fval(form, 'note')
    };
    if (!payload.subject) { $('slotError').textContent = '请填写学科'; return; }
    if (!payload.topic) { $('slotError').textContent = '请填写可答疑内容'; return; }
    if (!payload.time_text) { $('slotError').textContent = '请填写时间段'; return; }
    var btn = $('btnSaveSlot');
    btn.disabled = true; btn.textContent = '发布中…';
    api('/api/tutor/slots', { method: 'POST', body: payload }).then(function (r) {
      applyTutorSlotUpdate(r.slot);
      closeOverlay('slotOverlay');
      state.tutorFilters.keyword = ''; state.tutorFilters.subject = ''; state.tutorFilters.status = ''; state.tutorFilters.mine = false;
      $('tutorSearch').value = '';
      toast('答疑时段已发布');
      renderAll();
    }).catch(function (e) {
      $('slotError').textContent = e.message;
    }).then(function () { btn.disabled = false; btn.textContent = '发布时段'; });
  }

  function handleTutorAction(act, bookingId, slotId, btn) {
    var cfg = {
      confirm: { url: '/api/tutor/bookings/' + bookingId + '/confirm', method: 'POST', ask: '确认接受这位同学的预约吗？确认后预约生效，其他同学将不能再预约这个时段。', ok: '已确认预约，记得按时参加～' },
      done: { url: '/api/tutor/bookings/' + bookingId + '/done', method: 'POST', ask: '确定这次答疑已经完成了吗？完成后时段会关闭。', ok: '已标记完成，辛苦啦～' },
      cancel: { url: '/api/tutor/bookings/' + bookingId + '/cancel', method: 'POST', ask: '确定取消这次预约吗？取消后时段会重新开放，其他同学可以继续预约。', ok: '已取消预约，时段重新开放' },
      delete: { url: '/api/tutor/slots/' + slotId, method: 'DELETE', ask: '确定撤下这个答疑时段吗？', ok: '已撤下该时段' }
    }[act];
    if (!cfg) return;
    if (!confirm(cfg.ask)) return;
    if (btn) btn.disabled = true;
    api(cfg.url, { method: cfg.method, body: cfg.method === 'DELETE' ? undefined : {} }).then(function (r) {
      if (act === 'delete') {
        state.tutorSlots = state.tutorSlots.filter(function (s) { return s.id !== Number(slotId); });
        state.tutorSubjects = uniqueSubjects(state.tutorSlots);
      } else {
        applyTutorSlotUpdate(r.slot);
      }
      toast(cfg.ok);
      renderAll();
    }).catch(function (e) {
      toast(e.message);
      if (btn) btn.disabled = false;
      if (e.status === 409 || e.status === 404) loadAll().then(function () { renderAll(); }).catch(function () {});
    });
  }

  /* ------------------------------ 我的 ------------------------------ */
  function renderMe() {
    var area = $('meArea');
    $('meBadge').textContent = demoMode ? '只读' : (state.user ? '已登录' : '未登录');
    if (demoMode) {
      area.innerHTML = '<div class="notice info">演示模式下“我的”页面不可用，请在本地服务中登录后使用。</div>';
      return;
    }
    if (!state.user) {
      area.innerHTML = '<div class="card" style="cursor:default"><h3>还没有登录</h3><p class="summary">登录后可以上传笔记、发起提问、回答问题，并查看自己上传过的内容。</p>' +
        '<div><button class="btn" id="meLoginBtn">登录 / 注册</button></div></div>';
      $('meLoginBtn').onclick = function () { openOverlay('loginOverlay'); };
      return;
    }
    var myNotes = state.notes.filter(function (n) { return n.author_id === state.user.id; });
    var myQs = state.qs.filter(function (q) { return q.author_id === state.user.id; });
    var myAs = [];
    state.qs.forEach(function (q) { (q.answers || []).forEach(function (a) { if (a.author_id === state.user.id) myAs.push({ q: q, a: a }); }); });
    var myTutorSlots = (state.tutorSlots || []).filter(function (s) { return s.helper_id === state.user.id; });
    var myTutorBooks = (state.tutorSlots || []).filter(function (s) { return s.booking && s.booking.learner_id === state.user.id; });

    var html = '<div class="notice info">账号：<b>' + esc(state.user.nickname) + '</b>' +
      (state.user.is_admin ? '（管理员）' : '') +
      ' · 昵称就是你的身份，同一个昵称在不同设备登录看到的内容相同。</div>' +

      '<div class="card" style="cursor:default;margin-bottom:14px">' +
      '<h3>账号安全</h3>' +
      '<div class="form-grid">' +
      '<div class="form-row"><label>' + (state.user.has_password ? '当前密码' : '当前密码（尚未设置）') + '</label>' +
      '<input type="password" id="curPass" maxlength="64" placeholder="' + (state.user.has_password ? '请输入当前密码' : '未设置密码，留空即可') + '"></div>' +
      '<div class="form-row"><label>新密码（至少 6 位）</label><input type="password" id="newPass" maxlength="64" placeholder="设置新的登录密码"></div>' +
      '</div>' +
      '<p class="form-error" id="pwError"></p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn" id="btnSetPass">' + (state.user.has_password ? '修改密码' : '设置密码') + '</button>' +
      (state.user.has_password ? '<button class="btn secondary" id="btnResetPass">清除密码（仅凭登录状态可重新设置）</button>' : '') +
      '<button class="btn secondary" id="btnRotate">重新生成登录凭据</button>' +
      '</div>' +
      '<p class="hint" style="font-size:12px;color:#9ca3af;margin:8px 0 0">说明：本系统不要求记住复杂的密钥。“重新生成登录凭据”会使当前设备之外的登录失效；密码用于防止他人冒用你的昵称。</p>' +
      '</div>' +

      '<div class="card" style="cursor:default;margin-bottom:14px">' +
      '<h3>我发布的笔记（' + myNotes.length + '）</h3>' +
      (myNotes.length ? myNotes.map(function (n) {
        return '<div class="file-item" style="margin-bottom:6px"><span class="fname">' + esc(n.title) + '</span>' +
          '<button class="btn small secondary btn-open-note" data-id="' + n.id + '">查看</button></div>';
      }).join('') : '<p class="summary" style="margin:0">还没有发布过笔记。</p>') +
      '</div>' +

      '<div class="card" style="cursor:default;margin-bottom:14px">' +
      '<h3>我的答疑（发布 ' + myTutorSlots.length + ' 个时段 · 预约 ' + myTutorBooks.length + ' 次）</h3>' +
      '<p class="summary" style="margin:0 0 8px">当小老师发布可答疑时段，或者预约同学的时段请对方讲题；“我的预约”里可以确认、完成或取消。</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" id="btnMeTutor">查看我的答疑</button>' +
      '<button class="btn small secondary" id="btnMeNewSlot">发布答疑时段</button></div>' +
      '</div>' +

      '<div class="card" style="cursor:default">' +
      '<h3>我的提问（' + myQs.length + '） · 我的回答（' + myAs.length + '）</h3>' +
      (myQs.length ? myQs.map(function (q) {
        return '<div class="file-item" style="margin-bottom:6px"><span class="fname">问：' + esc(q.title) + '</span>' + statusLabel(q.status) +
          '<button class="btn small secondary btn-open-q" data-id="' + q.id + '">查看</button></div>';
      }).join('') : '<p class="summary" style="margin:0 0 8px">还没有提过问题。</p>') +
      (myAs.length ? myAs.map(function (x) {
        return '<div class="file-item" style="margin-bottom:6px"><span class="fname">答：' + esc(x.q.title) + '</span>' + (x.a.is_best ? '<span class="tag ok">已被采纳</span>' : '') +
          '<button class="btn small secondary btn-open-q" data-id="' + x.q.id + '">查看</button></div>';
      }).join('') : '') +
      '</div>';

    area.innerHTML = html;

    area.onclick = function (e) {
      var t = e.target;
      var noteId = t.getAttribute && t.getAttribute('data-id');
      if (t.id === 'btnMeTutor') {
        state.tutorFilters.mine = true;
        renderTutor();
        switchTab('tutor');
        return;
      }
      if (t.id === 'btnMeNewSlot') { openSlotForm(); return; }
      if (t.classList && t.classList.contains('btn-open-note')) {
        var n = state.notes.filter(function (x) { return x.id === Number(noteId); })[0];
        if (n) openNote(n);
      }
      if (t.classList && t.classList.contains('btn-open-q')) {
        var q = state.qs.filter(function (x) { return x.id === Number(noteId); })[0];
        if (q) openQuestion(q);
      }
    };
    $('btnSetPass').onclick = function () {
      var pw = $('newPass').value, cur = $('curPass').value;
      if (pw.length < 6) { $('pwError').textContent = '新密码至少 6 位'; return; }
      if (state.user.has_password && !cur) { $('pwError').textContent = '请输入当前密码'; return; }
      api('/api/account/password', { method: 'POST', body: { password: pw, old_password: cur || undefined } }).then(function (r) {
        state.user = r.user; $('pwError').textContent = ''; toast('密码已保存'); renderMe(); renderTop();
      }).catch(function (e) { $('pwError').textContent = e.message; });
    };
    if ($('btnResetPass')) $('btnResetPass').onclick = function () {
      if (!confirm('确定清除密码吗？清除后任何知道昵称的人都能登录。')) return;
      api('/api/account/reset-password', { method: 'POST', body: {} }).then(function (r) {
        state.user = r.user; toast('密码已清除'); renderMe();
      }).catch(function (e) { $('pwError').textContent = e.message; });
    };
    if ($('btnRotate')) $('btnRotate').onclick = function () {
      if (!confirm('重新生成登录凭据后，其他设备将需要重新登录，只能在当前设备上保存新凭据。继续吗？')) return;
      api('/api/account/rotate-token', { method: 'POST', body: {} }).then(function (r) {
        setToken(r.token); state.user = r.user; toast('已生成新的登录凭据'); renderMe();
      }).catch(function (e) { $('pwError').textContent = e.message; });
    };
  }

  /* ------------------------------ 事件绑定 ------------------------------ */
  function bindEvents() {
    // 标签页
    document.querySelector('.tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (b) switchTab(b.getAttribute('data-tab'));
    });

    // 笔记筛选
    $('noteSearch').addEventListener('input', function () { state.noteFilters.keyword = this.value; renderNotes(); });
    $('noteSubject').addEventListener('change', function () { state.noteFilters.subject = this.value; renderNotes(); });
    $('noteGrid').addEventListener('click', function (e) {
      var c = e.target.closest('.card');
      if (!c) return;
      var n = state.notes.filter(function (x) { return x.id === Number(c.getAttribute('data-id')); })[0];
      if (n) openNote(n);
    });

    // 答疑筛选
    $('qaSearch').addEventListener('input', function () { state.qaFilters.keyword = this.value; renderQa(); });
    $('qaStatus').addEventListener('change', function () { state.qaFilters.status = this.value; renderQa(); });
    $('qaGrid').addEventListener('click', function (e) {
      var c = e.target.closest('.q-card');
      if (!c) return;
      var q = state.qs.filter(function (x) { return x.id === Number(c.getAttribute('data-id')); })[0];
      if (q) openQuestion(q);
    });

    // 关闭按钮
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-close]');
      if (b) closeOverlay(b.getAttribute('data-close'));
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        ['loginOverlay', 'noteOverlay', 'detailOverlay', 'qOverlay', 'qDetailOverlay', 'slotOverlay', 'bookOverlay'].forEach(closeOverlay);
        var pv = $('previewOverlay'); if (pv) pv.classList.remove('show');
      }
    });
    ['loginOverlay', 'noteOverlay', 'detailOverlay', 'qOverlay', 'qDetailOverlay', 'slotOverlay', 'bookOverlay'].forEach(function (id) {
      $(id).addEventListener('click', function (e) { if (e.target === $(id)) closeOverlay(id); });
    });

    // 一对一答疑
    $('tutorSearch').addEventListener('input', function () { state.tutorFilters.keyword = this.value; renderTutor(); });
    $('tutorSubject').addEventListener('change', function () { state.tutorFilters.subject = this.value; renderTutor(); });
    $('tutorStatus').addEventListener('change', function () { state.tutorFilters.status = this.value; renderTutor(); });
    $('btnMyTutor').onclick = function () {
      if (demoMode) { toast('演示模式只读，登录后才能查看自己的预约'); return; }
      if (!state.user) { openOverlay('loginOverlay'); toast('请先登录再查看我的预约'); return; }
      state.tutorFilters.mine = !state.tutorFilters.mine;
      renderTutor();
    };
    $('btnNewSlot').onclick = openSlotForm;
    $('slotForm').addEventListener('submit', function (e) { e.preventDefault(); submitSlot(); });
    $('btnSaveSlot').onclick = submitSlot;
    $('btnConfirmBook').onclick = submitBooking;
    $('tutorList').addEventListener('click', function (e) {
      var book = e.target.closest('.btn-tutor-book');
      if (book) {
        var slot = findTutorSlot(book.getAttribute('data-slot'));
        if (!slot) return;
        if (demoMode) { toast('演示模式只读，在这里登录后即可预约'); return; }
        if (!state.user) { openOverlay('loginOverlay'); toast('请先登录再预约'); return; }
        openBookOverlay(slot);
        return;
      }
      var act = e.target.closest('.btn-tutor-act');
      if (act) handleTutorAction(act.getAttribute('data-act'), act.getAttribute('data-booking'), act.getAttribute('data-slot'), act);
    });

    // 需要登录的操作
    $('btnNewNote').onclick = function () {
      if (demoMode) { toast('演示模式只读，不能上传'); return; }
      if (!state.user) { openOverlay('loginOverlay'); toast('请先登录再上传笔记'); return; }
      openNoteForm();
    };
    $('btnNewQuestion').onclick = function () {
      if (demoMode) { toast('演示模式只读，不能提问'); return; }
      if (!state.user) { openOverlay('loginOverlay'); toast('请先登录再提问'); return; }
      openQForm();
    };

    // 登录
    $('btnLogin').onclick = doLogin;
    $('loginPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });

    // 笔记本表单
    $('noteFiles').addEventListener('change', function () {
      addFiles(state.pendingFiles, this.files);
      renderFileList($('noteFileList'), state.pendingFiles);
      this.value = '';
    });
    $('noteForm').addEventListener('submit', function (e) { e.preventDefault(); submitNote(); });

    // 提问表单
    $('qFiles').addEventListener('change', function () {
      addFiles(state.pendingFiles, this.files);
      renderFileList($('qFileList'), state.pendingFiles);
      this.value = '';
    });
    $('qForm').addEventListener('submit', function (e) { e.preventDefault(); submitQuestion(); });

    // 回答表单
    $('qdAnswerFiles').addEventListener('change', function () {
      addFiles(state.answerFiles, this.files);
      renderFileList($('qdAnswerFileList'), state.answerFiles);
      this.value = '';
    });
    $('btnSendAnswer').onclick = submitAnswer;

    // 回答列表里的采纳/删除
    $('qdAnswers').addEventListener('click', function (e) {
      var best = e.target.closest('.btn-best');
      if (best) {
        var aid = Number(best.getAttribute('data-answer'));
        api('/api/questions/' + state.currentQ.id + '/best', { method: 'POST', body: { answer_id: aid } }).then(function (r) {
          state.currentQ = r.question; replaceQuestion(r.question); openQuestion(r.question);
          toast('已采纳为最佳回答');
        }).catch(function (er) { toast(er.message); });
        return;
      }
      var del = e.target.closest('.btn-del-answer');
      if (del) {
        var did = Number(del.getAttribute('data-answer'));
        if (!state.currentQ || !confirm('确定删除这条回答吗？删除后不可恢复。')) return;
        api('/api/questions/' + state.currentQ.id + '/answers/' + did, { method: 'DELETE' }).then(function (r) {
          state.currentQ = r.question; replaceQuestion(r.question);
          renderQa(); openQuestion(r.question);
          toast('回答已删除');
        }).catch(function (er) { toast(er.message); });
      }
    });
  }

  function doLogin() {
    var nick = $('loginNick').value.trim();
    var pass = $('loginPass').value;
    if (!nick) { $('loginError').textContent = '请输入昵称'; return; }
    $('btnLogin').disabled = true;
    api('/api/auth/login', { method: 'POST', body: { nickname: nick, password: pass || undefined } }).then(function (r) {
      setToken(r.token);
      state.user = r.user;
      $('loginError').textContent = '';
      closeOverlay('loginOverlay');
      toast('欢迎，' + r.user.nickname);
      renderTop(); renderAll();
    }).catch(function (e) {
      $('loginError').textContent = e.message;
    }).then(function () { $('btnLogin').disabled = false; });
  }

  function openNoteForm() {
    var form = $('noteForm');
    form.reset();
    state.pendingFiles = [];
    $('noteFileList').innerHTML = '';
    $('noteError').textContent = '';
    $('subjectList').innerHTML = (state.subjects || []).map(function (s) { return '<option value="' + esc(s) + '">'; }).join('');
    openOverlay('noteOverlay');
  }

  function submitNote() {
    var form = $('noteForm');
    var title = fval(form, 'title');
    var subject = fval(form, 'subject');
    var content = fval(form, 'content');
    var files = state.pendingFiles;
    if (!title) { $('noteError').textContent = '请填写标题'; return; }
    if (!subject) { $('noteError').textContent = '请填写学科'; return; }
    if (!content && files.length === 0) { $('noteError').textContent = '请填写正文或至少上传一个文件'; return; }
    var err = H.validateFiles(files);
    if (err) { $('noteError').textContent = err; return; }

    var fd = new FormData();
    fd.append('title', title);
    fd.append('subject', subject);
    fd.append('tags', fval(form, 'tags'));
    fd.append('summary', fval(form, 'summary'));
    fd.append('content', content);
    files.forEach(function (f) { fd.append('files', f, f.name); });

    $('btnSaveNote').disabled = true;
    $('btnSaveNote').textContent = '发布中…';
    api('/api/notes', { method: 'POST', body: fd }).then(function (r) {
      closeOverlay('noteOverlay');
      toast('笔记已发布');
      return refreshAll().then(function () { if (r.note) openNote(r.note); });
    }).catch(function (e) {
      $('noteError').textContent = e.message;
    }).then(function () {
      $('btnSaveNote').disabled = false; $('btnSaveNote').textContent = '发布笔记';
    });
  }

  function openQForm() {
    var form = $('qForm');
    form.reset();
    state.pendingFiles = [];
    $('qFileList').innerHTML = '';
    $('qError').textContent = '';
    openOverlay('qOverlay');
  }

  function submitQuestion() {
    var form = $('qForm');
    var title = fval(form, 'title');
    var body = fval(form, 'body');
    var files = state.pendingFiles;
    if (!title) { $('qError').textContent = '请填写问题标题'; return; }
    if (!body && files.length === 0) { $('qError').textContent = '请填写问题描述或上传附件'; return; }
    var err = H.validateFiles(files);
    if (err) { $('qError').textContent = err; return; }

    var fd = new FormData();
    fd.append('title', title);
    fd.append('subject', fval(form, 'subject'));
    fd.append('tags', fval(form, 'tags'));
    fd.append('body', body);
    files.forEach(function (f) { fd.append('files', f, f.name); });

    $('btnSaveQ').disabled = true; $('btnSaveQ').textContent = '发布中…';
    api('/api/questions', { method: 'POST', body: fd }).then(function (r) {
      closeOverlay('qOverlay');
      toast('问题已发布');
      return refreshAll().then(function () { if (r.question) { state.currentQ = r.question; openQuestion(r.question); } });
    }).catch(function (e) {
      $('qError').textContent = e.message;
    }).then(function () { $('btnSaveQ').disabled = false; $('btnSaveQ').textContent = '发布问题'; });
  }

  function submitAnswer() {
    var body = $('qdAnswerBody').value.trim();
    var files = state.answerFiles || [];
    if (!body) { $('qdAnswerError').textContent = '请填写回答内容'; return; }
    var err = H.validateFiles(files);
    if (err) { $('qdAnswerError').textContent = err; return; }
    var fd = new FormData();
    fd.append('body', body);
    files.forEach(function (f) { fd.append('files', f, f.name); });
    $('btnSendAnswer').disabled = true; $('btnSendAnswer').textContent = '提交中…';
    api('/api/questions/' + state.currentQ.id + '/answers', { method: 'POST', body: fd }).then(function (r) {
      state.currentQ = r.question; replaceQuestion(r.question);
      renderQa(); openQuestion(r.question);
      toast('回答已提交');
    }).catch(function (e) { $('qdAnswerError').textContent = e.message; })
      .then(function () { $('btnSendAnswer').disabled = false; $('btnSendAnswer').textContent = '提交回答'; });
  }

  function replaceQuestion(q) {
    for (var i = 0; i < state.qs.length; i++) if (state.qs[i].id === q.id) { state.qs[i] = q; break; }
  }

  function renderAll() {
    renderTop();
    renderNotes();
    renderQa();
    renderTutor();
    if (state.page === 'me') renderMe();
  }

  /* ------------------------------ 启动 ------------------------------ */
  function boot() {
    bindEvents();
    $('demoNotice').style.display = demoMode ? '' : 'none';
    fetchMe().then(refreshAll).then(function () {
      if (state.page === 'me') renderMe();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
