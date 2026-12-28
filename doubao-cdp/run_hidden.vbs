' 无窗口启动豆包签到（由 Windows 任务计划以 wscript.exe 调用）
Option Explicit
Dim fso, sh, dir, ps, cmd, rc
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
ps = sh.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
cmd = """" & ps & """ -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & dir & "\checkin.ps1"" -Mode run"
rc = sh.Run(cmd, 0, True)
WScript.Quit rc
