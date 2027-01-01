' 无窗口启动豆包签到（CDP 点击官方按钮）
Option Explicit
Dim fso, sh, dir, nodeExe, cmd, rc
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)

nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"

cmd = """" & nodeExe & """ """ & dir & "\tools\doubao_checkin.mjs"""
rc = sh.Run(cmd, 0, True)
WScript.Quit rc
