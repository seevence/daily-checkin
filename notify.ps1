# 签到失败通知：置顶弹窗，30 秒后自动关闭，也可点「知道了」
function Show-FailureNotification {
    param(
        [string[]]$Messages,
        [int]$AutoCloseSeconds = 30
    )

    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing

        $form = New-Object System.Windows.Forms.Form
        $form.Text = "每日签到失败"
        $form.Size = New-Object System.Drawing.Size(560, 300)
        $form.StartPosition = "CenterScreen"
        $form.TopMost = $true
        $form.MinimizeBox = $false
        $form.MaximizeBox = $false

        $box = New-Object System.Windows.Forms.TextBox
        $box.Multiline = $true
        $box.ReadOnly = $true
        $box.ScrollBars = "Vertical"
        $box.Dock = "Fill"
        $box.Font = New-Object System.Drawing.Font("Microsoft YaHei UI", 10)
        $box.Text = ($Messages -join "`r`n`r`n")

        $btn = New-Object System.Windows.Forms.Button
        $btn.Text = "知道了"
        $btn.Dock = "Bottom"
        $btn.Height = 34
        $btn.Add_Click({ $this.FindForm().Close() })

        # 30 秒后自动关闭，避免无人值守时窗口一直挂着
        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = [Math]::Max(3, $AutoCloseSeconds) * 1000
        $timer.Add_Tick({ $this.Stop(); $form.Close() })

        $form.Controls.Add($box)
        $form.Controls.Add($btn)
        $form.Add_Shown({
            $timer.Start()
            # 弹到最前 + 提示音，避免被其他窗口挡住而错过
            $form.Activate()
            $form.BringToFront()
            try { [System.Media.SystemSounds]::Exclamation.Play() } catch {}
        })
        [void]$form.ShowDialog()
    } catch {
        Write-Output ("[通知] 弹窗失败：" + $_.Exception.Message)
    }
}
