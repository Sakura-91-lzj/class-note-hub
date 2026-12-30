'use strict';

/**
 * 演示数据初始化（幂等：只执行一次，标记记录在 meta 表 seed_demo_v1）
 * 演示账号：示例同学 / 学霸小林 / 课代表阿哲
 * 演示密码：classmate2026
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDb, getMeta, setMeta, UPLOAD_DIR } = require('./db');

const DEMO_PASSWORD = 'classmate2026';

// 复用 auth.js 的 scrypt 参数生成密码哈希
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
}

function makePassHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + '$' + hashPassword(password, salt);
}

const DEMO_NOTES = [
  {
    title: '人工智能是什么：从概念到身边的应用',
    subject: '人工智能通识课',
    tags: ['概念', '入门'],
    summary: '用通俗的话解释人工智能的定义、能做什么不能做什么，以及它在学习和生活中的常见形态。',
    author: '示例同学',
    content:
      '人工智能（AI）是一类让计算机完成通常需要人类智能才能完成的任务的技术，例如识别图片、理解语言、推荐内容、下棋等。\n\n**几个常见名词**\n\n机器学习：让程序从数据中学习规律，而不是把规则一条条写死。\n\n大语言模型：用海量文本训练出来的模型，能对话、写作、总结，但也会出错，需要核实。\n\n**AI 擅长什么**\n\n- 快速处理大量文字、数据，给出初稿或摘要\n- 辅助检索和整理资料\n- 生成图片、视频、代码等\n\n**AI 不擅长什么**\n\n- 事实是否准确需要人来核实，不能直接当权威结论\n- 涉及隐私、账号密码等信息不能交给 AI\n- 不能替代本人对学习内容的独立思考\n\n一句话记忆：AI 是好用的助手，但最终判断和责任在你自己。',
    date: '2026-12-01',
  },
  {
    title: '如何写好提示词：让 AI 听懂你的要求',
    subject: '人工智能通识课',
    tags: ['提示词', '方法'],
    summary: '提示词（Prompt）是给 AI 的指令。掌握角色、任务、格式、约束四要素，能明显提升输出质量。',
    author: '学霸小林',
    content:
      '提示词就是你对 AI 说的话。说得越清楚，AI 越容易给出有用的结果。\n\n**四要素**\n\n1. 角色：你希望 AI 以什么身份来做这件事，例如“你是一名耐心的助教”。\n2. 任务：具体要做什么，例如“把这段笔记整理成三条重点”。\n3. 格式：希望结果长什么样，例如分点、表格、不超过 200 字。\n4. 约束：不能做什么，例如“只根据我给的内容回答，不要编造”。\n\n**修改提示词的小技巧**\n\n- 第一次结果不满意时，指出问题再改，例如“太长了，压缩到一半”\n- 一次只改一个问题，便于判断是哪句话起了作用\n- 把 AI 的结果当作初稿，自己核对后再用\n\n示例：你是一名课程助教，请根据我提供的笔记，用分点形式列出 3 个考试重点，并各配一个例子，总字数不超过 300 字。',
    date: '2026-12-03',
  },
  {
    title: 'AI 伦理与隐私：使用 AI 的安全底线',
    subject: '人工智能通识课',
    tags: ['伦理', '安全'],
    summary: '使用 AI 时要注意的三件事：不上传隐私信息、不把 AI 输出当事实、尊重他人劳动成果。',
    author: '示例同学',
    content:
      '使用 AI 工具时，除了“会不会用”，还要知道“该不该用”。\n\n**一、保护隐私**\n\n不要把身份证号、手机号、家庭住址、账号密码、他人照片等敏感信息输入或上传给公开的 AI 工具。\n\n**二、核实事实**\n\nAI 可能一本正经地给出错误信息。涉及数据、日期、政策、专业结论时，要回到可靠来源核对。\n\n**三、尊重诚信**\n\nAI 可以辅助你学习、整理、启发思路，但作业和作品应由本人完成，引用他人资料要标明出处。\n\n**四、遇到问题及时求助**\n\n发现 AI 生成不当内容或泄露信息时，应停止使用并告知老师。',
    date: '2026-12-05',
  },
  {
    title: '机器学习三分类：监督、无监督与强化学习',
    subject: '人工智能通识课',
    tags: ['机器学习', '复习'],
    summary: '用一句话区分三类机器学习：有没有标签、有没有奖励信号，决定了不同的学习方式。',
    author: '课代表阿哲',
    content:
      '机器学习通常分为三类，区分的关键在于数据有没有“答案”。\n\n**监督学习**\n\n训练数据带有正确答案（标签），模型通过学习输入到输出的对应关系来预测新数据。例如根据历史病例判断是否患病。\n\n**无监督学习**\n\n训练数据没有标签，模型自己发现数据的结构和分组。例如把相似的用户聚成一类来做市场分析。\n\n**强化学习**\n\n模型在环境中不断尝试动作、获得奖励或惩罚，逐步学会更好的策略。例如让 AI 学会下棋或玩游戏。\n\n**记忆口诀**\n\n有标签 → 监督；无标签 → 无监督；靠奖励不断试错 → 强化。',
    date: '2026-12-08',
  },
  {
    title: '神经网络与深度学习基础',
    subject: '人工智能通识课',
    tags: ['深度学习', '复习'],
    summary: '神经网络由多层节点组成，深度指层数多；通过训练调整权重，让模型能识别图像和语言。',
    author: '学霸小林',
    content:
      '**神经网络**\n\n由大量互相连接的“节点”分层组成，输入层接收信息，中间层（隐藏层）逐层提取特征，输出层给出结果。层数多、参数多的神经网络称为**深度**神经网络，对应的方法叫深度学习。\n\n**训练是怎么发生的**\n\n1. 前向传播：数据从输入走到输出，得到预测结果\n2. 计算误差：比较预测结果和正确答案差多少\n3. 反向传播：根据误差调整各层的权重参数\n4. 反复迭代，直到误差足够小\n\n**常见用途**\n\n图像识别、语音识别、机器翻译、大语言模型等，都是深度学习在不同领域的具体应用。',
    date: '2026-12-10',
  },
];

const DEMO_QUESTIONS = [
  {
    title: '监督学习和无监督学习到底怎么区分？',
    body: '看笔记里写“有标签的是监督学习”，但做题时老师说的“聚类”属于哪一类？总是分不清，有没有更简单的判断方法？',
    subject: '人工智能通识课',
    tags: ['机器学习'],
    author: '示例同学',
    answers: [
      {
        body: '最简单看数据有没有标准答案（标签）。有标签能对着答案学 → 监督学习（分类、回归）；没有标签让模型自己分组 → 无监督学习（聚类、降维）。你提到的“聚类”就是无监督学习。',
        author: '学霸小林',
        accepted: true,
      },
      {
        body: '可以记一个例子：判断邮件是不是垃圾邮件是监督学习（有“是否垃圾”的标签）；把用户按行为分群是无监督学习（没有标签）。',
        author: '课代表阿哲',
      },
    ],
  },
  {
    title: '提示词里的“约束”一般怎么写比较不容易被忽略？',
    body: '我写“只根据资料回答，不要编造”，结果 AI 还是补充了资料里没有的内容。大家有什么好办法？',
    subject: '人工智能通识课',
    tags: ['提示词'],
    author: '学霸小林',
    answers: [
      {
        body: '可以加一句后果明确的指令，比如“如果资料中没有相关信息，请直接回答‘资料中未找到’，不要自行补充”。另外把约束放在最后、用编号写，通常更有效。',
        author: '示例同学',
      },
    ],
  },
  {
    title: '期末复习计划怎么安排比较合理？',
    body: '这门课要记的概念不少，还有实操题。大家一般提前多久开始复习，怎么分配时间？',
    subject: '学习方法',
    tags: ['复习'],
    author: '课代表阿哲',
    answers: [],
  },
];

function seedDemo() {
  if (getMeta('seed_demo_v1')) return false;
  const db = openDb();
  const now = Date.now();
  const passHash = makePassHash(DEMO_PASSWORD);

  const getUser = (nick) => db.prepare('SELECT * FROM users WHERE nickname = ?').get(nick);
  const ensureUser = (nick) => {
    let u = getUser(nick);
    if (!u) {
      db.prepare('INSERT INTO users (nickname, pass_hash, is_admin, created_at) VALUES (?, ?, 0, ?)').run(nick, passHash, now);
      u = getUser(nick);
    }
    return u;
  };

  const demoUsers = ['示例同学', '学霸小林', '课代表阿哲'];
  demoUsers.forEach(ensureUser);

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertNote = db.prepare(
      'INSERT INTO notes (title, subject, tags, summary, content, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const noteIds = [];
    DEMO_NOTES.forEach((n, i) => {
      const author = getUser(n.author);
      const ts = new Date(n.date + 'T09:00:00+08:00').getTime();
      const r = insertNote.run(n.title, n.subject, JSON.stringify(n.tags), n.summary, n.content, author ? author.id : null, ts || now - i * 86400000);
      noteIds.push(Number(r.lastInsertRowid));
    });

    // 给演示笔记挂上示例附件（docs/demo-attachments.zip 解压到 uploads 目录）
    const zipPath = path.join(__dirname, '..', 'docs', 'demo-attachments.zip');
    if (fs.existsSync(zipPath)) {
      const demoAttachments = [
        { noteIdx: 2, name: '人工智能通识课_期末复习提纲.txt', mime: 'text/plain' },
        { noteIdx: 4, name: '第6章_机器学习复习.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
        { noteIdx: 1, name: '课堂笔记_2026-12-18.md', mime: 'text/markdown' },
      ];
      // 通过 unzip 解出内容（zip 文件用 Node 无法直接解压，交由调用方预先解压到 data/seed-attachments）
      const seedDir = path.join(__dirname, '..', 'data', 'seed-attachments');
      const insertFile = db.prepare(
        'INSERT INTO files (kind, note_id, owner_id, original_name, stored_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      );
      demoAttachments.forEach((a) => {
        const src = path.join(seedDir, a.name);
        if (!fs.existsSync(src)) return;
        const stored = crypto.randomUUID() + path.extname(a.name).toLowerCase();
        const dest = path.join(UPLOAD_DIR, stored);
        fs.copyFileSync(src, dest);
        const stat = fs.statSync(dest);
        const noteId = noteIds[a.noteIdx];
        const author = getUser(DEMO_NOTES[a.noteIdx].author);
        insertFile.run('note', noteId, author ? author.id : null, a.name, stored, a.mime, stat.size, now);
      });
    }

    const insertQuestion = db.prepare(
      'INSERT INTO questions (title, body, subject, tags, author_id, status, best_answer_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertAnswer = db.prepare('INSERT INTO answers (question_id, body, author_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');

    DEMO_QUESTIONS.forEach((q, qi) => {
      const author = getUser(q.author);
      const ts = now - (DEMO_QUESTIONS.length - qi) * 86400000 * 2;
      const r = insertQuestion.run(q.title, q.body, q.subject, JSON.stringify(q.tags), author.id, 'open', null, ts, ts);
      const qid = Number(r.lastInsertRowid);
      q.answers.forEach((a, ai) => {
        const aAuthor = getUser(a.author);
        const ar = insertAnswer.run(qid, a.body, aAuthor.id, ts + (ai + 1) * 3600000, ts + (ai + 1) * 3600000);
        if (a.accepted) {
          db.prepare('UPDATE questions SET best_answer_id = ?, status = ?, updated_at = ? WHERE id = ?').run(Number(ar.lastInsertRowid), 'resolved', ts + (ai + 1) * 3600000, qid);
        }
      });
      if (!q.answers.some((a) => a.accepted) && q.answers.length > 0) {
        db.prepare("UPDATE questions SET status = 'answered' WHERE id = ?").run(qid);
      }
    });

    setMeta('seed_demo_v1', String(now));
    db.exec('COMMIT');
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// 演示用的一对一答疑时段：覆盖「开放 / 待确认 / 已确认 / 已完成」几种状态
const DEMO_TUTOR_SLOTS = [
  {
    helper: '学霸小林', subject: '高等数学', topic: '极限与连续：等价无穷小、洛必达法则易错点',
    time_text: '周三 19:00–20:00', place: '图书馆 3 楼讨论区', note: '带上你的错题本，我们一题一题过。',
    status: 'open', hoursAgo: 2, booking: null,
  },
  {
    helper: '课代表阿哲', subject: '基础化学', topic: '原子结构与量子数：四个量子数怎么对应轨道',
    time_text: '周四 16:00–17:00', place: '二教 204 教室', note: '玻尔理论、微观粒子运动、氢原子模型都可以问。',
    status: 'reserved', hoursAgo: 5,
    booking: { learner: '示例同学', status: 'pending', hoursAgo: 1, question: '主量子数 n、角量子数 l 和磁量子数 m 之间的关系总是绕晕，能带我过一遍吗？' },
  },
  {
    helper: '学霸小林', subject: '高等数学', topic: '导数与微分：复合函数求导、隐函数求导',
    time_text: '周五 19:00–20:00', place: '图书馆 3 楼讨论区', note: '优先讲作业里卡住的题。',
    status: 'reserved', hoursAgo: 9,
    booking: { learner: '课代表阿哲', status: 'confirmed', hoursAgo: 6, question: '隐函数求导什么时候要把 y 看成 x 的函数？想要两道例题。' },
  },
  {
    helper: '示例同学', subject: '人工智能通识课', topic: '监督学习与无监督学习的区分技巧',
    time_text: '周二 20:00–21:00', place: '线上（宿舍语音）', note: '刚整理完笔记，可以一起对一遍概念。',
    status: 'open', hoursAgo: 26, booking: null,
  },
  {
    helper: '课代表阿哲', subject: '基础化学', topic: '化学方程式的配平',
    time_text: '上周五 14:00–15:00', place: '二教 204 教室', note: '',
    status: 'done', hoursAgo: 120,
    booking: { learner: '示例同学', status: 'done', hoursAgo: 100, question: '氧化还原反应配平总是配不平。' },
  },
];

/** 一对一答疑的演示时段（幂等：只执行一次，标记 seed_tutor_v1） */
function seedTutor() {
  if (getMeta('seed_tutor_v1')) return false;
  const db = openDb();
  if (!getMeta('seed_demo_v1')) return false; // 演示账号还没建好
  const now = Date.now();
  const getUser = (nick) => db.prepare('SELECT * FROM users WHERE nickname = ?').get(nick);
  db.exec('BEGIN IMMEDIATE');
  try {
    const insertSlot = db.prepare(
      'INSERT INTO tutor_slots (helper_id, subject, topic, time_text, place, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertBooking = db.prepare(
      'INSERT INTO tutor_bookings (slot_id, learner_id, question, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const s of DEMO_TUTOR_SLOTS) {
      const helper = getUser(s.helper);
      if (!helper) continue;
      const created = now - s.hoursAgo * 3600000;
      const r = insertSlot.run(helper.id, s.subject, s.topic, s.time_text, s.place, s.note, s.status, created);
      const slotId = Number(r.lastInsertRowid);
      if (s.booking) {
        const learner = getUser(s.booking.learner);
        if (learner) {
          const bt = now - s.booking.hoursAgo * 3600000;
          insertBooking.run(slotId, learner.id, s.booking.question, s.booking.status, bt, bt);
        }
      }
    }
    setMeta('seed_tutor_v1', String(now));
    db.exec('COMMIT');
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { seedDemo, seedTutor, DEMO_PASSWORD };
