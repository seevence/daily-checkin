param(
    [string]$Time = "09:10",
    [string]$TaskName = "DailyCheckin"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$powershell = (Get-Command powershell.exe).Source

$action = New-ScheduledTaskAction -Execute $powershell `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$root\run_checkin.ps1`" -NoPause" `
    -WorkingDirectory $root

# 两条触发：每天定时 + 每次登录（开机登录后立即补签，避免错过 09:10 就漏一天）
$daily = New-ScheduledTaskTrigger -Daily -At $Time
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$logon.Delay = "PT1M"

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($daily, $logon) -Settings $settings `
    -Description "每天自动领取 Trae / WorkBuddy 签到积分" -Force | Out-Null

# 更新逻辑已合并进 run_checkin.ps1（串行：先更新脚本、再签到），这里清理旧的独立任务，避免并发
Unregister-ScheduledTask -TaskName "CheckinScriptUpdate" -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "已移除独立的 [CheckinScriptUpdate] 任务（更新已并入签到脚本，保证先更新后签到）"

Write-Host "已注册计划任务 [$TaskName]：每天 $Time + 登录时（延迟 1 分钟）自动运行"
Write-Host "手动测试: powershell -ExecutionPolicy Bypass -File `"$root\run_checkin.ps1`""
Write-Host "删除任务: Unregister-ScheduledTask -TaskName $TaskName -Confirm:`$false"
