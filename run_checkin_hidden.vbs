' 无窗口启动签到脚本（由 Windows 任务计划以 wscript.exe 调用）
Option Explicit
Dim fso, sh, dir, ps, cmd, rc
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
ps = sh.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
cmd = """" & ps & """ -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & dir & "\run_checkin.ps1"" -NoPause"
' 0 = 隐藏窗口，True = 等脚本跑完，方便任务计划拿到真实退出码
rc = sh.Run(cmd, 0, True)
WScript.Quit rc
