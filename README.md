# 共享笔记库（班级学习互助站）

人工智能通识课课程设计作品 · 主题：求真笃学

一个给班级使用的学习互助网站：

- **共享笔记**：每个人上传本学科的笔记、课件，大家搜索、按学科/标签筛选、在线看图片预览并下载。
- **互助答疑**：有问题发帖提问，同学回复（可带附件），提问者采纳最佳回答。
- **一对一答疑**：同学可以发布自己的“可答疑时段”，其他同学带着问题预约；发布者确认、完成，双方都能查看进度。
- **账号**：昵称 + 密码。第一次用新昵称并设置密码（至少 6 位）即自动建号，之后在任何一台电脑上用同一昵称和密码登录，看到的都是同一份数据。

![首页预览](docs/screenshots/final/01-home-desktop.png)

## 两种运行形态

| 形态 | 说明 | 能做什么 |
|---|---|---|
| **本地完整版** | `node server/index.js`，Node 22+，零 npm 依赖；数据存 SQLite，附件存本地 | 登录/注册、上传、下载、提问回答、采纳、预约答疑全都能用；同一局域网的同学可以用 `http://<本机IP>:3000` 访问 |
| **GitHub Pages 静态演示版** | `docs/` 目录直接发布，已内置真实数据的只读快照（个人笔记 + 演示答疑/时段） | 任何人点链接就能看笔记、看答疑和答疑时段；**只读，不能真正登录、上传或预约** |

> 想让室友在**自己的电脑上测试真正的登录/上传/预约**，需要访问“本地完整版”（同一局域网，或把后端放到公网）。GitHub Pages 只能给室友看静态预览，不能测登录。详细步骤见 [部署与室友试用指南](DEPLOY.md)。
>
> 已发布的静态预览：<https://sakura-91-lzj.github.io/class-note-hub/> · 源码仓库：<https://github.com/Sakura-91-lzj/class-note-hub>

## 快速开始（本地完整版）

要求：**Node.js 22 或更高版本**（用到内置 `node:sqlite`），不需要 `npm install`。

```powershell
# 在项目根目录（note-share）执行
node -v                 # 确认 >= v22
node server/index.js    # 启动
# 浏览器打开 http://127.0.0.1:3000
```

- 同一局域网（同一 Wi-Fi / 机房）的同学访问 `http://<本机IPv4>:3000`，IPv4 用 `ipconfig` 查看（如 `192.168.86.2`）。Windows 防火墙首次弹窗时允许“专用网络”，或放行入站 TCP 3000。
- 演示账号：昵称 `示例同学` / `学霸小林` / `课代表阿哲`，密码统一为 `classmate2026`。
- 也可以直接用新昵称 + 自设密码注册；你导入的笔记作者昵称是 `无夕梦`，第一次登录后建议到“我的 → 账号安全”设置密码。
- 更换端口：`$env:PORT=3001; node server/index.js`（PowerShell）。
- 更换数据目录：`$env:NOTE_SHARE_DATA="D:\note-share-data"; node server/index.js`（默认 `./data`，数据库 `classnote.db`、附件在 `uploads/`）。
- 可选管理员：`$env:ADMIN_NICK="你的昵称"; node server/index.js`，该昵称登录后可以删除任何内容。
- 鉴权是课程设计级别的简化实现（scrypt 密码哈希 + 登录令牌），不适合存放敏感信息或直接当生产系统用。

## 功能清单

**笔记共享**
- 列表、关键词搜索（标题/学科/标签/正文/摘要）、学科筛选、标签筛选；标签过多时自动折叠为“更多标签”，可展开/收起
- 上传笔记 / 课件：标题、学科、标签、摘要、正文（支持 `**加粗**`）、多文件附件（pdf / txt / md / doc(x) / ppt(x) / xls(x) / 图片 / zip / csv，单文件 ≤ 5MB）
- 图片附件在详情里直接显示手写笔记缩略预览（点击看原图），其他附件可下载，文本类附件（txt / md / csv）在线预览
- 发布者可删除自己的笔记（连带删除附件）

**互助答疑**
- 问题列表：状态筛选（待解决 / 已有回答 / 已采纳解决）、关键词、标签
- 发帖提问（可带截图/附件）；回复带附件；提问者采纳最佳回答；问题状态自动变化
- 提问者可删除自己的问题

**一对一答疑**
- 发布答疑时段：学科、主题、时间、地点、说明；列表支持搜索、学科/状态筛选
- 其他同学预约：填写想请教的问题；发布者确认、完成；双方可取消/删除，状态实时流转（可预约 → 待确认 → 已确认 → 已完成）
- “我的”页面汇总：我发布的时段、我预约的时段；每台电脑登录状态独立，多人可同时使用

**账号**
- 昵称 + 密码登录/首次注册；在“我的 → 账号安全”里设置/修改/清除密码、重新生成登录凭据（让其他设备登录失效）
- 说明：面向小班级的简化鉴权，不适合高安全要求场景

**GitHub Pages 静态演示版**
- 只读浏览：笔记列表/搜索/学科/标签/详情、手写图片预览与原图查看、答疑列表/详情、答疑时段列表
- 页面顶部有“演示模式 · 只读”提示；构建时自动隐藏/拦截写操作

## 已导入的个人笔记（29 篇）

`E:\笔记` 里的原始文件**没有被修改**，项目只读取它们并在 `data/notes_ready/` 生成网页友好的副本：

| 学科 | 数量 | 处理说明 |
|---|---|---|
| 高等数学 | 11 | 源文件实际是 WebP（扩展名误标为 `.jpg`），转成真正的 JPEG |
| 基础化学 | 18 | 手机原图等比缩到宽 1600px、质量 82；大照片从 5~6MB 压到约 0.45MB；其中倒置的那一页（化学动力学质量作用定律）已旋转 180°，那页下面的字仍然略淡 |

在真实数据库里，这 29 篇归到昵称 `无夕梦` 名下，每篇有按内容整理的中文标题、摘要和标签，图片附件名也改成了可读标题。加上项目自带的 5 篇演示笔记，首页共 34 篇。

如果以后新增了笔记、想重新导入：

```powershell
# 1. 整理 E:\笔记 → data/notes_ready（需要 Pillow；源路径写在脚本顶部，换盘请改脚本里的 SRC）
python scripts/prepare_notes.py
# 2. 停止正在运行的服务后导入真实数据库（幂等：同标题同学科会跳过）
node scripts/import_notes.js
# 可选：归属到别的昵称
node scripts/import_notes.js --author "某个已存在的昵称"
# 3. 重新构建静态演示站
node scripts/build_demo.js
```

## 目录结构

```
note-share/
├─ package.json            脚本入口（start / build:demo / notes:prepare / notes:import / test:*）
├─ server/                 后端（Node 22 + 内置 node:sqlite，零 npm 依赖）
│  ├─ index.js             HTTP 入口：静态资源 + /api/* + multipart 上传
│  ├─ api.js               业务逻辑（笔记 / 文件 / 答疑 / 一对一答疑 / 账号 / 统计）
│  ├─ auth.js              昵称登录、scrypt 密码哈希、token 管理
│  ├─ db.js                数据库 schema（SQLite：users/notes/files/questions/answers/tutor_*/sessions…）
│  └─ seed.js              演示数据（幂等，仅首次启动写入）
├─ public/                 本地完整版前端（index.html / styles.css / app.core.js / app.ui.js / favicon.svg）
├─ scripts/
│  ├─ prepare_notes.py     把 E:\笔记 的原图整理成网页副本 + manifest.json（Pillow）
│  ├─ import_notes.js      把 data/notes_ready 导入真实 SQLite 数据库（幂等）
│  ├─ demo_data.js         从真实数据库导出静态数据 → docs/demo-data.js + docs/demo-files/
│  ├─ build_demo.js        清空并构建 GitHub Pages 静态演示站到 docs/
│  ├─ smoke_test.js        接口冒烟测试（24 项，纯 Node，用临时数据目录）
│  ├─ e2e_browser.py       浏览器端到端实测（Python + Playwright + Edge，截图 → docs/screenshots/final/）
│  └─ publish.ps1          （可选）初始化本地仓库、设置 origin 并推送到 GitHub 的助手脚本
├─ data/                   运行时数据：classnote.db、uploads/ 等（.gitignore 忽略）
│  └─ notes_ready/         整理后的 29 张笔记图片 + manifest.json（纳入版本管理，便于复现）
├─ docs/                   GitHub Pages 发布目录（构建产物）：index.html、demo-data.js、demo-files/、screenshots/final/
├─ test-samples/           上传测试用样例文件
├─ .github/workflows/pages.yml   推送到 main 后自动部署 docs/ 到 GitHub Pages
├─ DEPLOY.md               GitHub 部署步骤 + 室友如何实测登录
└─ README.md
```

## 测试

```powershell
# 1) 接口冒烟（24 项，临时数据目录，不影响真实数据；直接在终端运行查看结果）
node scripts/smoke_test.js

# 2) 构建静态演示站（每次构建会清空 docs/，包括旧截图）
node scripts/build_demo.js

# 3) 浏览器端到端实测（需 Python + pip install playwright；本机用已安装的 Edge，无需额外下载浏览器）
#    先确保 http://127.0.0.1:3000 的完整版服务已启动（用于只读截图）
python scripts/e2e_browser.py --real http://127.0.0.1:3000
```

`e2e_browser.py` 会在临时数据目录 + 随机端口上另起一个干净的完整版服务，用两个独立的浏览器上下文（相当于两台电脑）实测：登录 → 发布时段 → 另一人确认 → 完成 → 我的页面；然后验证 `file://` 打开静态演示版的只读模式、图片预览、无控制台报错、手机宽度无横向溢出；最后给真实的 `http://127.0.0.1:3000` 截只读预览图到 `docs/screenshots/final/`。

## 预览截图

在 [`docs/screenshots/final/`](docs/screenshots/final/) 里（都由上面的 E2E 实测自动截取）：

- 完整版：`01-home-desktop.png`、`02-note-detail-math.png`、`03-chemistry-notes.png`、`04-note-detail-chemistry.png`、`05-tutor-anonymous.png`、`06-login-modal.png`、`07-home-mobile.png`
- 静态只读演示版：`08-demo-home.png`、`09-demo-chemistry-notes.png`、`10-demo-note-detail-math.png`、`11-demo-note-detail-chemistry.png`、`12-demo-tutor.png`、`13-demo-mobile.png`

## 常见问题

- **中文文件名上传后乱码？** 服务端已做 UTF-8 / latin1 兼容解码。
- **换了电脑数据还在吗？** 数据在 `data/classnote.db` 和 `data/uploads/`，拷走这两个即可；`data/notes_ready/` 是导入素材，也建议保留。
- **GitHub Pages 上是旧的？** 先 `node scripts/build_demo.js` 再提交推送；等的 Actions 变绿后强刷。
- **GitHub Pages 打不开或 404？** 到仓库 Settings → Pages，确认 Build and deployment 的 Source 是 **GitHub Actions**（或改用 Deploy from a branch → `main` / `/docs`），等部署完成。
- **室友打不开 `http://<本机IP>:3000`？** 先确认这台电脑服务还开着、和室友在同一局域网、防火墙放行了 3000 端口；不在同一局域网请看 [DEPLOY.md](DEPLOY.md) 的临时公网隧道或云部署部分。
- **静态演示版为什么登录不了？** 它故意做成只读快照，方便任何人不带账号看内容；要测登录请访问本地完整版或部署后的后端。
