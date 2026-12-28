# 每周同步上游签到脚本（WorkBuddy / Trae），仅在内容变化时替换，并做语法校验
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$logDir = Join-Path $root "logs"
$backupDir = Join-Path $root "backups"
New-Item -ItemType Directory -Force -Path $logDir, $backupDir | Out-Null
$log = Join-Path $logDir ("update-{0}.log" -f (Get-Date -Format "yyyyMMdd"))

function Write-Log([string]$text) {
    $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $text
    Add-Content -Path $log -Value $line -Encoding UTF8
    Write-Output $line
}

$ProgressPreference = "SilentlyContinue"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$items = @(
    @{ Name = "WorkBuddy signin.py"; Url = "https://cdn.jsdelivr.net/gh/88lin/workbuddy-auto-signin@main/signin.py"; Target = "workbuddy\signin.py"; Kind = "py" },
    @{ Name = "Trae checkin.js";     Url = "https://cdn.jsdelivr.net/gh/auphaser/trae-work-checkin-plus@main/scripts/checkin.js"; Target = "trae\checkin.js"; Kind = "js" },
    @{ Name = "Trae lib.js";         Url = "https://cdn.jsdelivr.net/gh/auphaser/trae-work-checkin-plus@main/scripts/lib.js"; Target = "trae\lib.js"; Kind = "js" }
)

Write-Log "===== 检查上游脚本更新 ====="

foreach ($item in $items) {
    $tmp = Join-Path $env:TEMP ("checkin_update_" + [guid]::NewGuid().ToString("N") + "." + $item.Kind)
    try {
        Invoke-WebRequest -Uri $item.Url -OutFile $tmp -TimeoutSec 20 -UseBasicParsing
    } catch {
        Write-Log ("[{0}] 下载失败：{1}" -f $item.Name, $_.Exception.Message)
        continue
    }

    $target = Join-Path $root $item.Target
    if ((Test-Path $target) -and ((Get-FileHash $tmp).Hash -eq (Get-FileHash $target).Hash)) {
        Write-Log ("[{0}] 已是最新" -f $item.Name)
        Remove-Item $tmp -Force
        continue
    }

    # 语法校验，不通过就不替换
    if ($item.Kind -eq "py") {
        & py -m py_compile $tmp 2>&1 | Out-Null
    } else {
        & node --check $tmp 2>&1 | Out-Null
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Log ("[{0}] 新版本语法校验失败，保留旧脚本" -f $item.Name)
        Remove-Item $tmp -Force
        continue
    }

    if (Test-Path $target) {
        $backup = Join-Path $backupDir ("{0}.{1}" -f (Split-Path $target -Leaf), (Get-Date -Format "yyyyMMdd-HHmmss"))
        Copy-Item $target $backup -Force
        Write-Log ("[{0}] 旧版已备份到 backups\{1}" -f $item.Name, (Split-Path $backup -Leaf))
    }
    Copy-Item $tmp $target -Force
    Write-Log ("[{0}] 已更新" -f $item.Name)
    Remove-Item $tmp -Force
}

Write-Log "===== 更新检查结束 ====="
