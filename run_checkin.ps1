# 每日签到：Trae（Node）+ WorkBuddy（Python）
# 由 Windows 任务计划调用，也可手动执行；全程无窗口，不停留
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
# 统一按 UTF-8 解码 node/python 的输出，避免中文在日志里乱码
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir ("daily-{0}.log" -f (Get-Date -Format "yyyyMMdd"))

function Write-Log([string]$text) {
    $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $text
    Add-Content -Path $log -Value $line -Encoding UTF8
    Write-Output $line
}

. (Join-Path $root "notify.ps1")
$failures = @()

# 互斥：手动运行与计划任务撞车时，后启动的这次直接跳过，避免并发写日志/重复请求
$mutex = New-Object System.Threading.Mutex($false, "Global\DailyCheckinMutex")
if (-not $mutex.WaitOne(0)) {
    Write-Log "已有签到任务在执行，本次跳过"
    exit 0
}

Write-Log "===== 每日签到开始 ====="

# ---------- 先同步上游脚本，保证本次签到使用最新版本（串行，先更新后签到） ----------
$updateScript = Join-Path $root "update_scripts.ps1"
if (Test-Path $updateScript) {
    Write-Log "[更新] 同步上游脚本"
    # 同进程内执行，避免再起一个 powershell.exe 导致控制台窗口闪出
    $out = & $updateScript 2>&1
    $out | ForEach-Object { Write-Log ("[更新] " + $_) }
} else {
    Write-Log "[更新] 未找到 update_scripts.ps1，跳过"
}

# ---------- Trae：解密本机登录态，调用官方签到接口（幂等） ----------
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    Write-Log "[Trae] 执行 trae\checkin.js"
    $out = & $node.Source (Join-Path $root "trae\checkin.js") 2>&1
    $out | ForEach-Object { Write-Log ("[Trae] " + $_) }
    if ($LASTEXITCODE -ne 0) {
        Write-Log "[Trae] 失败，退出码 $LASTEXITCODE"
        $reason = ($out | Where-Object { $_ -match "错误|失败" } | Select-Object -Last 1)
        $failures += "Trae：$reason"
    }
} else {
    Write-Log "[Trae] 未找到 node，跳过"
    $failures += "Trae：未找到 node，未执行签到"
}

# ---------- WorkBuddy：用客户端凭据助手解密登录态并领取 ----------
if (-not $env:WORKBUDDY_EXE) {
    $versions = Get-ChildItem "D:\software\WorkBuddy\versions" -Directory -ErrorAction SilentlyContinue |
        Sort-Object { try { [version]$_.Name } catch { [version]"0.0.0" } } -Descending |
        Select-Object -First 1
    if ($versions) { $env:WORKBUDDY_EXE = Join-Path $versions.FullName "WorkBuddy-app.exe" }
}
$py = Get-Command py -ErrorAction SilentlyContinue
if ($py -and $env:WORKBUDDY_EXE) {
    Write-Log "[WorkBuddy] 执行 workbuddy\signin.py all"
    $env:PYTHONIOENCODING = "utf-8"
    $out = & $py.Source "workbuddy\signin.py" "all" 2>&1
    $out | ForEach-Object { Write-Log ("[WorkBuddy] " + $_) }
    # 凭据助手偶发超时（Electron 解密子进程没及时返回）：隔 20 秒重试一次
    if ($LASTEXITCODE -ne 0 -and (($out -join " ") -match "HELPER_TIMEOUT|凭据处理超时")) {
        Write-Log "[WorkBuddy] 凭据助手超时，20 秒后重试一次"
        Start-Sleep -Seconds 20
        $out = & $py.Source "workbuddy\signin.py" "all" 2>&1
        $out | ForEach-Object { Write-Log ("[WorkBuddy] " + $_) }
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Log "[WorkBuddy] 失败，退出码 $LASTEXITCODE"
        $m = [regex]::Match(($out -join " "), '"report"\s*:\s*"([^"]+)"')
        $reason = if ($m.Success) { $m.Groups[1].Value } else { ($out | Where-Object { $_ -match "失败|错误" } | Select-Object -Last 1) }
        $failures += "WorkBuddy 国内：$reason"
    }
} else {
    Write-Log "[WorkBuddy] 缺少 Python 或客户端运行时，跳过"
    $failures += "WorkBuddy 国内：缺少 Python 或客户端运行时"
}

# ---------- WorkBuddy 国际版：dsh CLI（浏览器授权一次，之后自动续期） ----------
$dshCli = Join-Path $root "tools\node_modules\dsh-checkin-all\bin\dsh-checkin-all.js"
if ($node -and (Test-Path $dshCli)) {
    Write-Log "[WorkBuddy 国际] 执行 dsh-checkin-all checkin buddy-intl"
    $out = & $node.Source $dshCli "checkin" "buddy-intl" 2>&1
    $out | ForEach-Object { Write-Log ("[WorkBuddy 国际] " + $_) }
    if ($LASTEXITCODE -ne 0) {
        $reason = ($out | Where-Object { $_ -match "失败|出错" } | Select-Object -Last 1)
        $failures += "WorkBuddy 国际：$reason"
    }
} else {
    Write-Log "[WorkBuddy 国际] 未安装 dsh-checkin-all，跳过"
    $failures += "WorkBuddy 国际：未安装 dsh-checkin-all"
}

# ---------- 豆包：签到由 DoubaoCheckin 任务点击客户端完成，这里只记录状态 ----------
$doubaoProbe = Join-Path $root "tools\doubao_probe.mjs"
if ($node -and (Test-Path $doubaoProbe)) {
    Push-Location (Join-Path $root "tools")
    # 豆包由 DoubaoCheckin 并行点击，登录后 1 分钟可能还没点完：
    # 未签到时每 15 秒重试一次，最多 3 次，避免把「还没点」误报成失败
    $status = $null
    $jsonLine = $null
    for ($i = 1; $i -le 3; $i++) {
        $out = & $node.Source $doubaoProbe 2>&1
        $out | ForEach-Object { Write-Log ("[豆包] " + $_) }
        $jsonLine = ($out | Where-Object { $_ -match '"checkedIn"' } | Select-Object -Last 1)
        if (-not $jsonLine) { break }
        try {
            $status = (($jsonLine -replace '^\s*STATUS\s*', '') | ConvertFrom-Json)
        } catch {
            $status = $null
            break
        }
        if ($status.checkedIn) { break }
        if ($i -lt 3) {
            Write-Log "[豆包] 尚未确认签到，15 秒后重试（第 $i 次）"
            Start-Sleep -Seconds 15
        }
    }
    Pop-Location

    if (-not $jsonLine) {
        $failures += "豆包：查询状态失败，未拿到 checkedIn"
    } elseif (-not $status) {
        $failures += "豆包：状态解析失败（$jsonLine）"
    } elseif (-not $status.checkedIn) {
        $failures += "豆包：服务端未确认签到（连续天数 $($status.continuousDays)）。常见原因：接口返回 710010702 系统错误，或 DoubaoCheckin 没能点中「立即签到」"
    }
} else {
    Write-Log "[豆包] 未找到状态脚本，跳过"
}

Write-Log "===== 每日签到结束 ====="

# 有失败就弹窗，附上每个平台的具体原因（无人值守时也会显示在桌面）
if ($failures.Count -gt 0) {
    Write-Log ("[通知] 失败 " + $failures.Count + " 项：" + ($failures -join "；"))
    Show-FailureNotification ($failures + @("日志：$log"))
    exit 1
} else {
    Write-Log "[通知] 全部平台签到成功"
}
