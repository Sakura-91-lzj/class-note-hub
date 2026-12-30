#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""真实浏览器验收（Playwright + 本机 Edge）：

1. 用临时数据目录起一个独立服务，跑完「首页/筛选 → 登录 → 预约 → 对方确认 → 完成 →
   发布/撤下时段 → 我的答疑」全流程，不碰真实数据库。
2. 打开 GitHub Pages 静态演示版，验证 34 篇真实笔记、折叠标签、详情内图片预览和只读提示。
3. 对正在运行的本地预览站拍一组交付截图（只读浏览，不登录、不改数据）。

运行：python scripts/e2e_browser.py [--real http://127.0.0.1:3000]
"""
import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / ".tools" / "pylib"))
from playwright.sync_api import expect, sync_playwright  # noqa: E402

NODE_BIN = Path(r"D:\DeepSeekHarness\resources\runtime\primary-runtime\dependencies\node\bin")
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
SHOTS = ROOT / ".tools" / "e2e_shots"
FINAL = ROOT / "docs" / "screenshots" / "final"
results = {}


def check(name, cond, detail=""):
    if not cond:
        raise AssertionError(f"{name}: {detail}")
    results[name] = True
    print(f"  [OK] {name}" + (f" — {detail}" if detail else ""), flush=True)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wait_http(url, timeout=20):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(0.2)
    raise RuntimeError(f"服务未响应 {url}: {last}")


def attach_guards(page, label, bags):
    page.on("pageerror", lambda e: bags.setdefault("errors", []).append(f"{label} pageerror: {e}"))
    page.on("console", lambda m: bags.setdefault("errors", []).append(f"{label} console: {m.text} @ {m.location.get('url', '')}")
            if m.type == "error" else None)

    def on_resp(r):
        if r.status >= 400:
            bags.setdefault("errors", []).append(f"{label} HTTP {r.status} {r.url}")

    page.on("response", on_resp)


def test_local_flow(browser, base):
    print("\n== 1. 临时数据目录：登录 + 一对一答疑全流程 ==", flush=True)
    bags = {}
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
    p = ctx.new_page()
    attach_guards(p, "learner", bags)
    dialogs = []
    p.on("dialog", lambda d: (dialogs.append(d.message), d.accept()))

    p.goto(base + "/", wait_until="networkidle")
    expect(p.locator("#noteGrid .card")).to_have_count(5)
    check("临时站首页种子笔记 5 篇", True)
    chips_default = p.locator("#noteChips .chip").count()
    more = p.locator("#noteChips .chip-more")
    if more.count():
        more.click()
        chips_expanded = p.locator("#noteChips .chip").count()
        check("更多标签可展开", chips_expanded > chips_default, f"{chips_default} → {chips_expanded}")
        p.locator("#noteChips .chip-more").click()
        expect(p.locator("#noteChips .chip")).to_have_count(chips_default)
    else:
        # 种子数据标签较少时不折叠；真实 34 篇站点会在后面单独验证折叠
        check("种子标签数量少时直接全部展示", True, f"{chips_default} 个")

    # ---- 登录（示例同学）----
    p.click("#btnLoginTop")
    p.wait_for_selector("#loginOverlay.show")
    p.fill("#loginNick", "示例同学")
    p.fill("#loginPass", "classmate2026")
    p.click("#btnLogin")
    p.wait_for_selector("#topActions .who")
    who = p.locator("#topActions .who").inner_text()
    check("示例账号登录成功", "示例同学" in who, who)

    # ---- 一对一答疑列表 ----
    p.click(".tab[data-tab='tutor']")
    p.wait_for_selector("#tutorList .tutor-card")
    expect(p.locator("#tutorList .tutor-card")).to_have_count(5)
    count_text = p.locator("#tutorCount").inner_text()
    check("答疑列表 5 个时段 / 2 个可预约", "共 5 个" in count_text and "2 个可预约" in count_text, count_text)
    own = p.locator("#tutorList .tutor-card", has_text="监督学习与无监督学习")
    check("自己的时段标出「我发布的」", "我发布的" in own.inner_text())
    pending_other = p.locator("#tutorList .tutor-card", has_text="四个量子数怎么对应轨道")
    check("已有待确认预约显示等待文案", "等待 课代表阿哲 确认" in pending_other.inner_text())
    p.screenshot(path=str(SHOTS / "flow-01-tutor-before.png"), full_page=True)

    # ---- 预约：示例同学 → 学霸小林的「极限与连续」----
    slot1 = p.locator("#tutorList .tutor-card", has_text="极限与连续")
    check("开放时段对非发布者可预约", slot1.locator(".btn-tutor-book").count() == 1)
    slot1.locator(".btn-tutor-book").click()
    p.wait_for_selector("#bookOverlay.show")
    summary = p.locator("#bookSlotSummary").inner_text()
    check("预约弹层显示时段摘要", "学霸小林" in summary and "极限与连续" in summary and "周三 19:00" in summary)
    p.fill("#bookQuestion", "等价无穷小替换在加减法里到底什么时候能用？")
    p.screenshot(path=str(SHOTS / "flow-02-booking-modal.png"))
    p.click("#btnConfirmBook")
    p.wait_for_function("!document.getElementById('bookOverlay').classList.contains('show')")
    expect(slot1.locator(".tutor-status .tag")).to_have_text("待确认")
    t1 = slot1.inner_text()
    check("预约提交后变待确认并展示问题", "示例同学 预约了这个时段" in t1 and "加减法里到底什么时候能用" in t1)
    check("待确认时预约人可取消", slot1.locator(".btn-tutor-act[data-act='cancel']").count() == 1)
    count_text = p.locator("#tutorCount").inner_text()
    check("预约后剩余可预约数减为 1", "1 个可预约" in count_text, count_text)
    p.screenshot(path=str(SHOTS / "flow-03-tutor-pending.png"), full_page=True)

    # ---- 我的预约 / 我的页面 ----
    p.click("#btnMyTutor")
    count_text = p.locator("#tutorCount").inner_text()
    check("「我的预约」筛出 4 个相关时段", "与我相关：4 个时段" in count_text, count_text)
    expect(p.locator("#tutorList .tutor-card")).to_have_count(4)
    p.click("#btnMyTutor")
    expect(p.locator("#tutorList .tutor-card")).to_have_count(5)

    # ---- 发布新时段 ----
    p.click("#btnNewSlot")
    p.wait_for_selector("#slotOverlay.show")
    form = p.locator("#slotForm")
    form.locator("[name=subject]").fill("线性代数")
    form.locator("[name=time_text]").fill("周六 10:00–11:00")
    form.locator("[name=topic]").fill("矩阵乘法与特征值")
    form.locator("[name=place]").fill("图书馆 2 楼讨论区")
    form.locator("[name=note]").fill("带上作业本，一起过一遍例题。")
    p.screenshot(path=str(SHOTS / "flow-04-publish-slot-form.png"))
    p.click("#btnSaveSlot")
    p.wait_for_function("!document.getElementById('slotOverlay').classList.contains('show')")
    expect(p.locator("#tutorList .tutor-card")).to_have_count(6)
    new_slot = p.locator("#tutorList .tutor-card", has_text="矩阵乘法与特征值")
    nt = new_slot.inner_text()
    check("发布新时段成功并显示「我发布的」", "我发布的" in nt and "线性代数" in nt and "周六 10:00–11:00" in nt)
    check("新发布且无人预约的时段可撤下", new_slot.locator(".btn-tutor-act[data-act='delete']").count() == 1)
    count_text = p.locator("#tutorCount").inner_text()
    check("发布后共 6 个时段 / 2 个可预约", "共 6 个" in count_text and "2 个可预约" in count_text, count_text)
    new_slot.locator(".btn-tutor-act[data-act='delete']").click()
    expect(p.locator("#tutorList .tutor-card")).to_have_count(5)
    check("撤下时段经确认后成功", any("撤下这个答疑时段" in d for d in dialogs), " / ".join(dialogs))

    # ---- 我的 ----
    p.click(".tab[data-tab='me']")
    p.wait_for_selector("#meArea .card")
    me_text = p.locator("#meArea").inner_text()
    check("我的页面显示账号与统计", "账号：示例同学" in me_text and "我的答疑（发布 1 个时段 · 预约 3 次）" in me_text)
    p.screenshot(path=str(SHOTS / "flow-05-me.png"), full_page=True)
    p.click("#btnMeTutor")
    p.wait_for_selector("#panel-tutor.active")
    count_text = p.locator("#tutorCount").inner_text()
    check("从「我的」跳转到我的答疑", "与我相关：4 个时段" in count_text, count_text)
    p.click("#btnMyTutor")
    expect(p.locator("#tutorList .tutor-card")).to_have_count(5)

    # ---- 第二个浏览器上下文（相当于另一台电脑）：学霸小林确认预约 ----
    ctx2 = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
    p2 = ctx2.new_page()
    attach_guards(p2, "helper", bags)
    dialogs2 = []
    p2.on("dialog", lambda d: (dialogs2.append(d.message), d.accept()))
    p2.goto(base + "/", wait_until="networkidle")
    p2.wait_for_selector("#noteGrid .card")
    p2.click("#btnLoginTop")
    p2.wait_for_selector("#loginOverlay.show")
    p2.fill("#loginNick", "学霸小林")
    p2.fill("#loginPass", "classmate2026")
    p2.click("#btnLogin")
    p2.wait_for_selector("#topActions .who")
    check("另一浏览器上下文登录学霸小林", "学霸小林" in p2.locator("#topActions .who").inner_text())
    p2.click(".tab[data-tab='tutor']")
    p2.wait_for_selector("#tutorList .tutor-card")
    h_slot = p2.locator("#tutorList .tutor-card", has_text="极限与连续")
    ht = h_slot.inner_text()
    check("发布者看到待确认预约与确认按钮", "示例同学 预约了这个时段" in ht and h_slot.locator(".btn-tutor-act[data-act='confirm']").count() == 1)
    p2.screenshot(path=str(SHOTS / "flow-06-helper-pending.png"), full_page=True)
    h_slot.locator(".btn-tutor-act[data-act='confirm']").click()
    expect(h_slot.locator(".tutor-status .tag")).to_have_text("已确认")
    ht = h_slot.inner_text()
    check("确认后状态变为已确认并可标记完成", "已确认，答疑结束后记得点「标记已完成」" in ht and h_slot.locator(".btn-tutor-act[data-act='done']").count() == 1)

    # 学习者刷新后看到对方刚刚的确认（跨客户端持久化）
    p.reload(wait_until="networkidle")
    p.wait_for_selector("#noteGrid .card")
    p.click(".tab[data-tab='tutor']")
    p.wait_for_selector("#tutorList .tutor-card")
    s1_reloaded = p.locator("#tutorList .tutor-card", has_text="极限与连续")
    expect(s1_reloaded.locator(".tutor-status .tag")).to_have_text("已确认")
    check("学习者刷新后看到已确认", "✓ 已确认，记得按时参加。" in s1_reloaded.inner_text())
    check("已确认后预约人仍可取消", s1_reloaded.locator(".btn-tutor-act[data-act='cancel']").count() == 1)
    p.screenshot(path=str(SHOTS / "flow-07-learner-confirmed.png"), full_page=True)

    h_slot.locator(".btn-tutor-act[data-act='done']").click()
    expect(h_slot.locator(".tutor-status .tag")).to_have_text("已完成")
    ht = h_slot.inner_text()
    check("标记完成后显示已完成且无操作按钮", "✓ 这次答疑已完成" in ht and h_slot.locator(".btn-tutor-act").count() == 0)
    check("标记完成前弹出确认框", any("已经完成" in d for d in dialogs2), " / ".join(dialogs2))
    p.reload(wait_until="networkidle")
    p.wait_for_selector("#noteGrid .card")
    p.click(".tab[data-tab='tutor']")
    p.wait_for_selector("#tutorList .tutor-card")
    s1_reloaded = p.locator("#tutorList .tutor-card", has_text="极限与连续")
    expect(s1_reloaded.locator(".tutor-status .tag")).to_have_text("已完成")
    check("学习者刷新后看到已完成", "✓ 这次答疑已完成" in s1_reloaded.inner_text())
    check("完成后时段不可再被预约", s1_reloaded.locator(".btn-tutor-book").count() == 0)
    check("全程无前端报错 / 无异常 API 错误", not bags.get("errors"), "; ".join(bags.get("errors", [])))
    ctx2.close()
    ctx.close()


def test_demo(browser):
    print("\n== 2. GitHub Pages 静态演示版（file:// 直接打开）==", flush=True)
    bags = {}
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
    dp = ctx.new_page()
    attach_guards(dp, "demo", bags)
    uri = (ROOT / "docs" / "index.html").as_uri()
    dp.goto(uri, wait_until="load")
    dp.wait_for_selector("#noteGrid .card")
    expect(dp.locator("#noteGrid .card")).to_have_count(34)
    check("演示站包含全部 34 篇笔记", True)
    first_title = dp.locator("#noteGrid .card h3").first.inner_text()
    check("真实笔记按时间倒序排在前面", "三角函数积分" in first_title, first_title)
    check("演示只读提示可见", dp.locator("#demoNotice").is_visible())
    demo_text = dp.locator("#demoNotice").inner_text()
    check("演示提示说明只读与本地部署", "只读" in demo_text or "不能" in demo_text or "本地" in demo_text, demo_text.strip()[:80])
    chips_default = dp.locator("#noteChips .chip").count()
    more = dp.locator("#noteChips .chip-more")
    check("标签默认折叠（18 个 + 更多）", chips_default == 20 and more.count() == 1, f"{chips_default} chips, more={more.inner_text() if more.count() else '无'}")
    dp.screenshot(path=str(FINAL / "08-demo-home.png"))
    more.click()
    chips_expanded = dp.locator("#noteChips .chip").count()
    check("点击更多标签后展开全部（88 个标签 + 全部 + 收起）", chips_expanded == 90, f"{chips_default} → {chips_expanded}")
    expect(dp.locator("#noteChips .chip-more")).to_have_text("收起标签 ▴")
    dp.locator("#noteChips .chip-more").click()
    expect(dp.locator("#noteChips .chip")).to_have_count(20)
    check("可重新收起标签", True)

    # 按学科筛选
    dp.select_option("#noteSubject", "基础化学")
    expect(dp.locator("#noteGrid .card")).to_have_count(18)
    check("按学科筛选：基础化学 18 篇", True)
    first_chem = dp.locator("#noteGrid .card h3").first.inner_text()
    check("化学笔记置顶为玻尔理论", "玻尔理论" in first_chem, first_chem)
    dp.screenshot(path=str(FINAL / "09-demo-chemistry-notes.png"))
    dp.select_option("#noteSubject", "")
    expect(dp.locator("#noteGrid .card")).to_have_count(34)

    # 搜索
    dp.fill("#noteSearch", "拉乌尔定律")
    dp.wait_for_timeout(250)
    hits = dp.locator("#noteGrid .card").count()
    check("搜索「拉乌尔定律」命中稀溶液笔记", hits >= 1 and "稀溶液" in dp.locator("#noteGrid .card h3").first.inner_text(), f"{hits} 条")
    dp.fill("#noteSearch", "")
    expect(dp.locator("#noteGrid .card")).to_have_count(34)

    # 详情 + 图片预览
    dp.locator("#noteGrid .card").first.click()
    dp.wait_for_selector("#detailOverlay.show")
    title = dp.locator("#dTitle").inner_text()
    check("点卡片打开详情，标题一致", title == first_title, title)
    dp.wait_for_function("() => { const i = document.querySelector('#dFilesBox .img-gallery img'); return !!i && i.complete && i.naturalWidth > 0; }")
    dims = dp.locator("#dFilesBox .img-gallery img").evaluate("i => [i.naturalWidth, i.naturalHeight, i.getAttribute('src')]")
    check("详情内手写笔记图片成功加载", dims[0] >= 1000 and dims[1] >= 1000, f"{dims[0]}×{dims[1]} · {dims[2]}")
    check("演示图片来自 docs/demo-files（非 base64）", str(dims[2]).startswith("demo-files/"), str(dims[2]))
    dp.screenshot(path=str(FINAL / "10-demo-note-detail-math.png"))
    dp.locator("[data-close='detailOverlay']").first.click()
    dp.wait_for_function("!document.getElementById('detailOverlay').classList.contains('show')")

    # 化学大图（原始 6MB 照片 → 1600px 宽）
    dp.select_option("#noteSubject", "基础化学")
    chem_card = dp.locator("#noteGrid .card", has_text="玻尔理论与四个量子数")
    chem_card.first.click()
    dp.wait_for_selector("#detailOverlay.show")
    dp.wait_for_function("() => { const i = document.querySelector('#dFilesBox .img-gallery img'); return !!i && i.complete && i.naturalWidth > 0; }")
    dims2 = dp.locator("#dFilesBox .img-gallery img").evaluate("i => [i.naturalWidth, i.naturalHeight]")
    check("化学手写照片在演示站加载且已压缩到 1600 宽", dims2[0] == 1600, f"{dims2[0]}×{dims2[1]}")
    dp.screenshot(path=str(FINAL / "11-demo-note-detail-chemistry.png"))
    dp.locator("[data-close='detailOverlay']").first.click()
    dp.wait_for_function("!document.getElementById('detailOverlay').classList.contains('show')")

    # 旋转过的最后一页化学笔记
    rot_card = dp.locator("#noteGrid .card", has_text="质量作用定律")
    check("倒置拍摄的化学末页已录入并命名", rot_card.count() == 1)
    dp.select_option("#noteSubject", "")
    expect(dp.locator("#noteGrid .card")).to_have_count(34)

    # 只读限制
    dp.click("#btnNewNote")
    dp.wait_for_timeout(250)
    check("演示模式点上传不会打开表单（只读）", dp.locator("#noteOverlay.show").count() == 0)
    dp.wait_for_timeout(2400)  # 等只读 toast 自动消失再截答疑页

    # 答疑页面
    dp.click(".tab[data-tab='tutor']")
    dp.wait_for_selector("#tutorList .tutor-card")
    expect(dp.locator("#tutorList .tutor-card")).to_have_count(5)
    check("演示站答疑时段 5 个且提示只读", dp.locator("#tutorDemoNotice").is_visible())
    check("演示模式不出现预约/管理按钮", dp.locator("#tutorList .btn-tutor-book").count() == 0 and dp.locator("#tutorList .btn-tutor-act").count() == 0)
    dp.screenshot(path=str(FINAL / "12-demo-tutor.png"))
    check("演示站无前端报错", not bags.get("errors"), "; ".join(bags.get("errors", [])))
    ctx.close()

    # 手机视口
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN", is_mobile=True)
    mp = mctx.new_page()
    mp.goto(uri, wait_until="load")
    mp.wait_for_selector("#noteGrid .card")
    expect(mp.locator("#noteGrid .card")).to_have_count(34)
    overflow = mp.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check("演示站手机视口无横向溢出", overflow <= 1, f"scrollWidth-innerWidth={overflow}")
    mp.screenshot(path=str(FINAL / "13-demo-mobile.png"))
    mctx.close()


def capture_real(browser, real):
    print("\n== 3. 真实预览站截图（只读）==", flush=True)
    wait_http(real + "/api/stats")
    FINAL.mkdir(parents=True, exist_ok=True)
    bags = {}
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
    p = ctx.new_page()
    attach_guards(p, "real", bags)
    p.goto(real + "/", wait_until="networkidle")
    p.wait_for_selector("#noteGrid .card")
    expect(p.locator("#noteGrid .card")).to_have_count(34)
    check("真实站 34 篇笔记全部可见", True)
    chips = p.locator("#noteChips .chip").count()
    check("真实站标签默认折叠", chips == 20 and p.locator("#noteChips .chip-more").count() == 1, f"{chips} chips")
    p.screenshot(path=str(FINAL / "01-home-desktop.png"))

    # 数学笔记详情
    first_title = p.locator("#noteGrid .card h3").first.inner_text()
    p.locator("#noteGrid .card").first.click()
    p.wait_for_selector("#detailOverlay.show")
    p.wait_for_function("() => { const i = document.querySelector('#dFilesBox .img-gallery img'); return !!i && i.complete && i.naturalWidth > 0; }")
    dims = p.locator("#dFilesBox .img-gallery img").evaluate("i => [i.naturalWidth, i.naturalHeight]")
    check("真实站数学手写笔记原图加载", dims[0] >= 1200, f"{first_title} · {dims[0]}×{dims[1]}")
    p.wait_for_timeout(200)
    p.screenshot(path=str(FINAL / "02-note-detail-math.png"))
    p.locator("[data-close='detailOverlay']").first.click()
    p.wait_for_function("!document.getElementById('detailOverlay').classList.contains('show')")

    # 化学筛选与手写照片详情
    p.select_option("#noteSubject", "基础化学")
    expect(p.locator("#noteGrid .card")).to_have_count(18)
    p.wait_for_timeout(150)
    p.screenshot(path=str(FINAL / "03-chemistry-notes.png"))
    p.locator("#noteGrid .card", has_text="玻尔理论与四个量子数").first.click()
    p.wait_for_selector("#detailOverlay.show")
    p.wait_for_function("() => { const i = document.querySelector('#dFilesBox .img-gallery img'); return !!i && i.complete && i.naturalWidth > 0; }")
    dims = p.locator("#dFilesBox .img-gallery img").evaluate("i => [i.naturalWidth, i.naturalHeight]")
    check("真实站化学手写照片加载", dims[0] == 1600, f"{dims[0]}×{dims[1]}")
    p.wait_for_timeout(200)
    p.screenshot(path=str(FINAL / "04-note-detail-chemistry.png"))
    p.locator("[data-close='detailOverlay']").first.click()
    p.wait_for_function("!document.getElementById('detailOverlay').classList.contains('show')")
    p.select_option("#noteSubject", "")
    expect(p.locator("#noteGrid .card")).to_have_count(34)

    # 一对一答疑（未登录状态）
    p.click(".tab[data-tab='tutor']")
    p.wait_for_selector("#tutorList .tutor-card")
    expect(p.locator("#tutorList .tutor-card")).to_have_count(5)
    check("真实站答疑列表 5 个时段", "共 5 个答疑时段" in p.locator("#tutorCount").inner_text())
    p.screenshot(path=str(FINAL / "05-tutor-anonymous.png"))

    # 登录弹层（只打开不提交）
    p.click("#btnLoginTop")
    p.wait_for_selector("#loginOverlay.show")
    p.fill("#loginNick", "示例同学")
    p.wait_for_timeout(150)
    p.screenshot(path=str(FINAL / "06-login-modal.png"))
    p.keyboard.press("Escape")
    p.wait_for_function("!document.getElementById('loginOverlay').classList.contains('show')")
    check("真实站未登录仅打开登录弹层，未写入数据", True)
    check("真实站截图过程无前端报错", not bags.get("errors"), "; ".join(bags.get("errors", [])))
    ctx.close()

    mctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN", is_mobile=True)
    mp = mctx.new_page()
    mp.goto(real + "/", wait_until="networkidle")
    mp.wait_for_selector("#noteGrid .card")
    expect(mp.locator("#noteGrid .card")).to_have_count(34)
    overflow = mp.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check("真实站手机视口无横向溢出", overflow <= 1, f"scrollWidth-innerWidth={overflow}")
    mp.screenshot(path=str(FINAL / "07-home-mobile.png"))
    mctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--real", default="http://127.0.0.1:3000")
    ap.add_argument("--skip-demo", action="store_true")
    args = ap.parse_args()
    SHOTS.mkdir(parents=True, exist_ok=True)
    FINAL.mkdir(parents=True, exist_ok=True)
    for old in FINAL.glob("home.png"):
        old.unlink()
    tmp = Path(tempfile.mkdtemp(prefix=".tmp_e2e_", dir=str(ROOT)))
    data = tmp / "data"
    data.mkdir()
    port = free_port()
    env = os.environ.copy()
    env["PATH"] = str(NODE_BIN) + os.pathsep + env.get("PATH", "")
    env.update({"PORT": str(port), "HOST": "127.0.0.1", "NOTE_SHARE_DATA": str(data)})
    log = open(tmp / "server.log", "w", encoding="utf-8")
    srv = subprocess.Popen(["node", "server/index.js"], cwd=str(ROOT), env=env, stdout=log, stderr=subprocess.STDOUT)
    ok = False
    try:
        wait_http(f"http://127.0.0.1:{port}/api/stats")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=str(EDGE), args=["--no-first-run", "--disable-gpu"])
            try:
                test_local_flow(browser, f"http://127.0.0.1:{port}")
                if not args.skip_demo:
                    test_demo(browser)
                capture_real(browser, args.real.rstrip("/"))
            finally:
                browser.close()
        ok = True
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:  # noqa: BLE001
            srv.kill()
        log.close()
        if ok:
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            print("临时数据保留以便排查：" + str(tmp), flush=True)
            try:
                print((tmp / "server.log").read_text(encoding="utf-8", errors="replace")[-2000:], flush=True)
            except Exception:  # noqa: BLE001
                pass
    print("\nSUMMARY " + json.dumps({"passed": len(results), "checks": results}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
