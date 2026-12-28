param(
    [string]$Time = "09:10",
    [string]$TaskName = "DailyCheckin"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# 用 wscript 无窗口启动，避免任务计划弹出终端窗口
$action = New-ScheduledTaskAction -Execute "wscript.exe" `
    -Argument "//B //Nologo `"$root\run_checkin_hidden.vbs`"" `
    -WorkingDirectory $root

# 两条触发：每天定时 + 每次登录（开机登录后立即补签，避免错过 09:10 就漏一天）
$daily = New-ScheduledTaskTrigger -Daily -At $Time
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$logon.Delay = "PT1M"

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($daily, $logon) -Settings $settings `
    -Description "每天自动领取 Trae / WorkBuddy 签到积分" -Force | Out-Null

# 豆包：登录时 + 每天 10:05 点击客户端「立即签到」，同样无窗口启动
$doubaoRoot = Join-Path $root "doubao-cdp"
if (Test-Path (Join-Path $doubaoRoot "run_hidden.vbs")) {
    $doubaoAction = New-ScheduledTaskAction -Execute "wscript.exe" `
        -Argument "//B //Nologo `"$doubaoRoot\run_hidden.vbs`"" `
        -WorkingDirectory $doubaoRoot
    $doubaoDaily = New-ScheduledTaskTrigger -Daily -At "10:05"
    Register-ScheduledTask -TaskName "DoubaoCheckin" -Action $doubaoAction -Trigger @($logon, $doubaoDaily) -Settings $settings `
        -Description "豆包每日签到（CDP 点击客户端按钮）" -Force | Out-Null
    Write-Host "已注册计划任务 [DoubaoCheckin]：登录时 + 每天 10:05（无窗口）"
}

# 更新逻辑已合并进 run_checkin.ps1（串行：先更新脚本、再签到），这里清理旧的独立任务，避免并发
Unregister-ScheduledTask -TaskName "CheckinScriptUpdate" -Confirm:$false -ErrorAction SilentlyContinue

Write-Host "已注册计划任务 [$TaskName]：每天 $Time + 登录时（延迟 1 分钟），无窗口后台运行"
Write-Host "手动测试: powershell -ExecutionPolicy Bypass -File `"$root\run_checkin.ps1`""
Write-Host "删除任务: Unregister-ScheduledTask -TaskName $TaskName -Confirm:`$false"
