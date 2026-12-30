# 部署与室友试用指南

## 先看结论

| 想让室友做什么 | 该给他们哪个地址 | 说明 |
|---|---|---|
| 在同一 Wi-Fi / 同一局域网里**真正登录、上传、预约答疑** | `http://<这台电脑的局域网IPv4>:3000` | 本地完整版；这台电脑要开着，Node 服务要运行中。当前本机 Wi-Fi 地址是 `192.168.86.2`（以 `ipconfig` 实时结果为准） |
| 不在同一局域网，但**想真正登录测试** | 临时公网隧道地址，或部署到云端的后端地址 | 见下面“室友不在同一局域网”；GitHub Pages 做不到 |
| 只想让室友**先看看长什么样** | <https://sakura-91-lzj.github.io/class-note-hub/> | 只读静态快照：能看笔记、看图片预览、看答疑和时段；**不能真正登录、不能上传或预约** |

> 代码已经推送到 <https://github.com/Sakura-91-lzj/class-note-hub>（`main` 分支），Pages 工作流已部署成功，静态演示站可以从上表的 GitHub Pages 地址打开。注意：GitHub Pages 在国内部分网络可能打不开或很慢；它只是只读快照，真正的登录、上传、预约仍走本地完整版或下面的临时隧道。

---

## 一、室友在同一局域网：现在就能测真实登录

1. 确保这台电脑的“本地完整版”正在运行：

   ```powershell
   cd "E:\default workspace\note-share"
   node server/index.js
   ```

   看到 `http://127.0.0.1:3000` 和监听地址 `0.0.0.0` 就对了（服务默认监听所有网卡，不只是本机）。

2. 查这台电脑的局域网 IPv4：

   ```powershell
   ipconfig
   ```

   看正在联网那块网卡（本机当前是 `WLAN` / `以太网`，IPv4 为 `192.168.86.2`）的“IPv4 地址”。路由器重启后可能变化。

3. 室友在自己的电脑（和你在同一个 Wi-Fi / 校园网内网）用 Chrome 或 Edge 打开：

   ```
   http://192.168.86.2:3000
   ```

   注意是 `http://` 不是 `https://`，端口 `:3000` 不能少。你在同一台电脑上也可以先用这个地址自测。

4. 如果室友打不开（一直转圈/无法访问）：
   - 确认这台电脑没睡眠、服务没关；换用有线/无线正确的那个 IP。
   - Windows 防火墙第一次运行 Node 时若弹窗，勾选“专用网络”并允许；已经点过“取消”的话，到“Windows Defender 防火墙 → 允许应用通过防火墙”里给 Node.js 勾上“专用”，或者以管理员身份放行入站 TCP 3000：

     ```powershell
     New-NetFirewallRule -DisplayName "note-share 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
     ```

   - 有些公共 Wi-Fi/校园网开启“客户端隔离”，设备之间不能互访；这种情况换手机热点组局域网，或者用下面的公网方式。
   - 如果公司/学校网络禁止入站，也可能需要公网隧道。

### 给室友的登录测试步骤

1. 打开网址，点右上角 **登录 / 注册**。
2. 三种测试方式任选：
   - **用演示账号**测已有数据：`示例同学`、`学霸小林`、`课代表阿哲`，密码都是 `classmate2026`。这些账号名下已有示例答疑和预约，方便看“待确认 / 已确认 / 已完成”。
   - **让他建自己的新账号**：输入一个没用过的昵称（例如 `室友A`）+ 自己设的密码（至少 6 位），点登录即可自动建号。以后在任何一台电脑上用同一昵称 + 密码登录，看到的是同一份数据。
   - **验证多设备同步**：室友 A 在电脑 A 上登录后上传一篇笔记，或在“一对一答疑”里发布一个时段；室友 B 在电脑 B 上用另一个账号登录，刷新首页/答疑页应能看到 A 发的内容。B 可以点“预约这个时段”写问题，A 在自己的电脑上刷新后应看到“待确认”，点确认后 B 刷新变成“已确认”，A 点完成后状态变“已完成”。
3. 你自己用的昵称 `无夕梦`（导入笔记的作者）目前没有设置密码：第一次登录后请到右上角“我的 → 账号安全”设置密码并记住，否则别人也能用这个昵称直接进入。
4. 这是课程设计用的简化登录（没有邮箱验证、找回密码、验证码），只在可信的室友/同学之间测试；测完关掉隧道或服务即可，不要把真实敏感资料放上去。

> 我在本机已经验证过：`http://192.168.86.2:3000` 能拿到接口数据，E2E 也用两个独立浏览器上下文实测通过整套“登录→预约→确认→完成”流程。但“另一台实体电脑穿过防火墙”这一步需要室友实际点一下确认。

---

## 二、室友不在同一局域网：想测真实登录怎么办

### 方案 A：临时公网隧道（最快，不用买服务器）

在你电脑上保持服务运行时，再开一个终端，用 Cloudflare 的免费快速隧道把本机 3000 端口临时映射到公网（电脑一关/隧道一停就失效，每次地址会变）：

```powershell
# 如果没有 cloudflared，先任选一种方式安装：
winget install --id Cloudflare.cloudflared
# 或者到 https://github.com/cloudflare/cloudflared/releases 下载 cloudflared-windows-amd64.exe

# 启动临时隧道（服务要已经在另一个终端运行）
cloudflared tunnel --url http://127.0.0.1:3000
```

终端会打印一个 `https://xxxx-xxxx.trycloudflare.com` 地址，发给室友在浏览器打开即可，登录/上传/预约跟本机完全一样。注意事项：

- 这个地址公网任何人拿到都能访问，只适合短期测试；测试时别关本机 Node 和 cloudflared，测完按 `Ctrl+C` 停止。
- 通过隧道访问时，登录/预约请求都会落到你这台电脑的真实 SQLite 数据库，室友们看到的是同一份实时数据。
- 本次演示时 cloudflared 已完成下载并通过 SHA256 校验，但 Cloudflare 的免账号快速隧道接口对当前网络出口返回 `429 Too Many Requests`（Cloudflare 错误码 `1015`，属于对方限流，不是本机服务故障），所以临时公网地址改用了下面的备用通道。换网络或限流解除后，上面的 cloudflared 命令仍可直接使用。

#### 备用通道：localhost.run（免安装、免账号，仅应急）

如果 Cloudflare 临时隧道持续被限流，可以用系统自带的 OpenSSH 开一条临时 HTTPS 隧道（同样是公网可访问、请求落到本机 Node 服务，免费线路速度较慢、地址每次会变）：

```powershell
ssh -T -R 80:127.0.0.1:3000 nokey@localhost.run
```

终端会打印形如 `https://xxxx.app.lhr.life` 的地址。本次演示的实际地址见交付说明；停止时按 `Ctrl+C`。因为这是第三方免费临时隧道，只把地址发给来帮忙测试的室友，测完就关；如果本机 DNS 暂时解析不了域名，不要写死 IP，换网络或等 DNS 恢复后再执行上面的标准命令。

### 方案 B：长期部署到云端后端

GitHub Pages 只能托管 `docs/` 里的静态文件，**跑不了 Node 服务、SQLite 写入和文件上传**。要一个长期稳定的公网登录地址，需要把 `server/` 部署到支持 Node 22+ 和持久磁盘的平台（例如 Render、Railway、Fly.io 或自己的 VPS）：

1. 先把代码推到 GitHub（见下一节）。
2. 在平台新建 Web Service，连这个仓库：
   - Runtime：Node，版本 ≥ 22
   - Build Command：留空或 `node -v`（零依赖）
   - Start Command：`node server/index.js`
   - 环境变量 `NOTE_SHARE_DATA` 指向持久磁盘挂载目录（如 `/var/data`），否则重新部署后 SQLite 和上传文件会丢；平台注入的 `PORT` 会被自动使用。
3. 首次上线的新数据库只有示例数据；要把你真实的 `data/classnote.db` 与 `data/uploads/` 一起迁过去，或在服务器上重新执行 `node scripts/import_notes.js`（需要先把 `data/notes_ready/` 带过去）。
4. 平台分配的 `https://xxx.onrender.com` 就是室友可以真实登录的公网地址。免费实例可能会休眠、冷启动慢，演示前先打开预热。

---

## 三、把静态预览和代码推到 GitHub Pages

### 已为你准备好的东西

- 本地仓库初始化在 `main` 分支并已提交（作者用本机项目身份；如要改成你的 GitHub 信息可自行调整）。
- `.github/workflows/pages.yml`：推送到 `main` 后自动把 `docs/` 部署到 GitHub Pages（Actions 方案）。
- `docs/` 已经是可直接发布的静态站：`index.html`、`demo-data.js`、`demo-files/`（29 张真实笔记图）、`screenshots/final/`（13 张预览截图）。
- 本地 Git 位置（如果终端里没有 `git` 命令）：`E:\workbuddy\resources\vendor\PortableGit\cmd\git.exe`，可以先 `$env:Path = "E:\workbuddy\resources\vendor\PortableGit\cmd;" + $env:Path`。

### 最初发布时做的步骤（已完成，供以后重建仓库参考）

1. 打开 GitHub → 右上角 `+` → **New repository**：仓库名例如 `note-share`（或 `class-note-hub`），选 **Public**，不要勾选 Add a README / .gitignore / license（保持空仓库），点 Create repository。
2. 在项目目录执行下面任意一种：

   ```powershell
   cd "E:\default workspace\note-share"
   # 方式一：助手脚本（指定你的 GitHub 用户名与仓库名）
   powershell -ExecutionPolicy Bypass -File scripts/publish.ps1 -UserName 你的GitHub用户名 -RepoName note-share

   # 方式二：手动
   git remote add origin https://github.com/你的GitHub用户名/note-share.git
   git push -u origin main
   ```

   首次 push 一般会弹出 Git Credential Manager 的浏览器登录窗口，登录你的 GitHub 账号并授权即可；如果命令行要求密码，需要的是 Personal Access Token（不是 GitHub 登录密码）。不要把令牌发到聊天里。
3. 推送成功后，打开 `https://github.com/你的GitHub用户名/note-share/settings/pages`：
   - **Build and deployment → Source** 选择 **GitHub Actions**（如果已经是这个就不用改）。
   - 打开仓库的 **Actions** 标签，看到 `Deploy GitHub Pages (docs 静态演示站)` 运行变绿。
   - 预览地址：`https://你的github用户名.github.io/note-share/`（用户名带大写时地址用全小写）。首次生效通常要等 1~3 分钟。
   - 如果不想用 Actions：把 Source 改成 **Deploy from a branch** → 分支 `main` → 目录 `/docs` → Save，也可以。
4. 以后更新了笔记/答疑/代码：

   ```powershell
   node scripts/build_demo.js        # 重新生成 docs/ 静态站（每次会清空 docs/，之后可再跑 E2E 重拍截图）
   git add -A
   git commit -m "更新了哪些内容"
   git push
   ```

   推送后 Actions 会自动重新部署。真实登录数据仍只存在本机 `data/classnote.db`，不会被提交或上传到 GitHub；Pages 只是导出的一份只读快照。

### 这个链接发给室友是什么样

- 打开后能看到 34 篇笔记（29 篇高数/化学手写笔记 + 5 篇演示笔记），支持搜索、按学科/标签筛选、点开看图片预览与原图。
- “互助答疑”“一对一答疑”可以浏览示例内容；顶部会显示 **演示模式 · 只读**，点上传/登录只会提示演示模式不能操作——这是预期行为，不是登录坏了。
- 要让室友测“真登录”，请回到上面的第一或第二节。
