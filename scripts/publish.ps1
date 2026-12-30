# 推送到 GitHub（之后由 .github/workflows/pages.yml 自动部署 docs/ 到 Pages）
# 用法：在 note-share 目录执行
#   powershell -ExecutionPolicy Bypass -File scripts/publish.ps1 -UserName 你的GitHub用户名 -RepoName note-share
# 前提：你已经在 GitHub 网页上建好一个空的同名仓库；首次 push 若弹窗请用浏览器登录 GitHub。
param(
  [Parameter(Mandatory = $true)][string]$UserName,
  [string]$RepoName = "note-share",
  [string]$Message = "更新：共享笔记库（笔记共享 + 互助答疑 + 一对一答疑预约 + 静态演示站）"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
# E 盘移动硬盘上的目录可能属于另一个 Windows 账户，给本次 git 调用加上 safe.directory
$env:GIT_CONFIG_COUNT = "1"
$env:GIT_CONFIG_KEY_0 = "safe.directory"
$env:GIT_CONFIG_VALUE_0 = ($root -replace "\\", "/")

$gitCmd = $null
$cmd = Get-Command git -ErrorAction SilentlyContinue
if ($cmd) { $gitCmd = $cmd.Source }
if (-not $gitCmd) {
  $candidates = @(
    "E:\workbuddy\resources\vendor\PortableGit\cmd\git.exe",
    "C:\Program Files\Git\cmd\git.exe",
    "C:\Program Files (x86)\Git\cmd\git.exe"
  )
  foreach ($p in $candidates) { if (Test-Path -LiteralPath $p) { $gitCmd = $p; break } }
}
if (-not $gitCmd) { Write-Host "[!] 未找到 git，请先安装 Git：https://git-scm.com/download/win" -ForegroundColor Yellow; exit 1 }
if (-not (Test-Path ".git")) { & $gitCmd init -b main }

$name = & $gitCmd config --local user.name
if (-not $name) { & $gitCmd config --local user.name $UserName }
$email = & $gitCmd config --local user.email
if (-not $email) { & $gitCmd config --local user.email "$UserName@users.noreply.github.com" }

& $gitCmd add -A
$pending = & $gitCmd status --porcelain
if ($pending) {
  & $gitCmd commit -m $Message
  if ($LASTEXITCODE -ne 0) { Write-Host "[!] git commit 失败" -ForegroundColor Red; exit 1 }
}

$remote = "https://github.com/$UserName/$RepoName.git"
$hasOrigin = & $gitCmd remote
if ($hasOrigin -contains "origin") { & $gitCmd remote set-url origin $remote } else { & $gitCmd remote add origin $remote }

Write-Host "准备推送到 $remote ..."
Write-Host "首次推送可能弹出 GitHub 登录窗口，按提示授权即可（不要把口令或令牌发给别人）。"
& $gitCmd push -u origin main
if ($LASTEXITCODE -ne 0) { Write-Host "[!] push 失败：请检查仓库是否已在 GitHub 建好、用户名/仓库名是否写对、是否完成登录。" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "推送完成！接下来："
Write-Host "1. 打开 https://github.com/$UserName/$RepoName/settings/pages"
Write-Host "2. Build and deployment -> Source 选择 GitHub Actions（若已自动选中则不用改）"
Write-Host "3. 等 Actions 里的 Deploy GitHub Pages 变绿，访问：https://$($UserName.ToLower()).github.io/$RepoName/"
