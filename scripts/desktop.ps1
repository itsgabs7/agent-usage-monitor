param(
    [switch]$Demo,
    [switch]$StartHidden,
    [switch]$SmokeTest,
    [string]$ScreenshotPath
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'The native tray launcher requires Windows. Use npm start for the local web dashboard.' }
if ($ScreenshotPath -and (!$Demo -or !$SmokeTest)) { throw 'Screenshots require -Demo and -SmokeTest.' }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Net.Http
[Windows.Forms.Application]::EnableVisualStyles()

$root = Split-Path -Parent $PSScriptRoot
$appName = 'Agent Usage Monitor'
$expectedMode = if ($Demo) { 'demo' } else { 'local' }
$port = if ($env:PORT) { $env:PORT } elseif ($Demo) { '4188' } else { '4177' }
if ($port -notmatch '^[1-9][0-9]{0,4}$' -or [int]$port -gt 65535) { throw 'PORT must be between 1 and 65535.' }
$base = 'http://127.0.0.1:' + $port
$instance = [Threading.Mutex]::new($false, "Local\AgentUsageMonitor-$port")
$acquired = $false
$child = $null
$form = $null
$tray = $null
$timer = $null
$icon = $null
$menu = $null
$handler = [Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $false
$handler.AllowAutoRedirect = $false
$http = [Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(4)
$script:request = $null
$script:nextRead = [DateTime]::MinValue
$script:exiting = $false
$notified = [Collections.Generic.HashSet[string]]::new()

function Read-Local([string]$Route) {
    $result = $http.GetAsync($base + $Route).GetAwaiter().GetResult()
    try {
        if (!$result.IsSuccessStatusCode) { throw 'Local API is unavailable.' }
        $result.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
    } finally { $result.Dispose() }
}

function Test-LocalHealth {
    try {
        $health = Read-Local '/api/health'
        return $health.app -eq 'agent-usage-monitor' -and $health.mode -eq $expectedMode
    } catch { return $false }
}

function UtcLabel($Timestamp) {
    if (!$Timestamp) { return 'unknown' }
    return ([DateTimeOffset]::Parse(([string]$Timestamp))).UtcDateTime.ToString('MMM dd HH:mm', [Globalization.CultureInfo]::InvariantCulture) + ' UTC'
}

function Format-Quota($Window, [string]$Name) {
    if (!$Window) { return "$Name  Unavailable" }
    $balance = if ($null -eq $Window.remaining) { 'Unknown' } elseif ($Window.unit -eq 'percent') {
        "$($Window.remaining)%"
    } else { "$($Window.remaining) $($Window.unit)" }
    $source = if ($Demo -and $Window.origin -eq 'real') { 'Synthetic' } else { "$($Window.origin)" }
    return "$Name  $balance | Reset $(UtcLabel $Window.resetsAt) | $source"
}

function New-Label([string]$Text, [int]$X, [int]$Y, [int]$Width, [int]$Height, [float]$Size, [string]$Color, [bool]$Bold = $false) {
    $label = [Windows.Forms.Label]::new()
    $label.Text = $Text
    $label.Location = [Drawing.Point]::new($X, $Y)
    $label.Size = [Drawing.Size]::new($Width, $Height)
    $label.ForeColor = [Drawing.ColorTranslator]::FromHtml($Color)
    $style = if ($Bold) { [Drawing.FontStyle]::Bold } else { [Drawing.FontStyle]::Regular }
    $label.Font = [Drawing.Font]::new('Segoe UI', $Size, $style)
    $label.AutoEllipsis = $true
    return $label
}

function Show-Panel {
    $form.Show()
    $form.WindowState = [Windows.Forms.FormWindowState]::Normal
    $form.Activate()
    $script:nextRead = [DateTime]::MinValue
}

function Update-Panel($Data) {
    if ($Data.mode -ne $expectedMode) { throw 'Local server mode changed.' }
    $scan.Text = if ($Demo) { 'Synthetic demo' } else { 'Scanned ' + (UtcLabel $Data.scannedAt) }
    foreach ($agent in $Data.agents) {
        $row = $rows[$agent.id]
        if (!$row) { continue }
        $state = switch ($agent.integration.state) {
            'ready' { 'Available' }
            'partial' { 'Partial data' }
            'unsupported' { 'Manual only' }
            'empty' { 'No sessions' }
            'missing' { 'No local source' }
            'no_usage' { 'No token totals' }
            default { 'Source unavailable' }
        }
        $row.status.Text = $state
        $row.status.ForeColor = [Drawing.ColorTranslator]::FromHtml($(if ($agent.withTotals -gt 0) { '#a9c4ff' } else { '#94a3b8' }))
        $quota = $Data.quotas | Where-Object { $_.agent -eq $agent.id } | Select-Object -First 1
        $row.session.Text = Format-Quota $quota.session 'Session'
        $row.weekly.Text = Format-Quota $quota.weekly 'Weekly'
    }
    if (!$Data.nativeEnabled -or $SmokeTest) { return }
    if ($notified.Count -gt 2048) { $notified.Clear() }
    foreach ($alert in $Data.alerts) {
        if (!$notified.Add([string]$alert.id)) { continue }
        $description = switch ($alert.kind) {
            'low' { "$($alert.agent) quota low: $($alert.remaining)% remaining" }
            'renewal' { "$($alert.agent) quota reset scheduled for $(UtcLabel $alert.at)" }
            'credits' { "$($alert.agent) reset credits expire $(UtcLabel $alert.at) ($($alert.origin))" }
            default { "$($alert.agent) records may be stale. Last record $(UtcLabel $alert.at)" }
        }
        $tray.ShowBalloonTip(5000, $appName, [string]$description, [Windows.Forms.ToolTipIcon]::Info)
    }
}

try {
    try { $acquired = $instance.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
    if (!$acquired) { throw 'A tray instance already uses this port.' }
    if (!(Test-LocalHealth)) {
        $node = (Get-Command node.exe -CommandType Application).Source
        $env:PORT = $port
        $childArgs = @('src/server.js')
        if ($Demo) { $childArgs += '--demo' }
        $child = Start-Process -FilePath $node -ArgumentList $childArgs -WorkingDirectory $root -WindowStyle Hidden -PassThru
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            if ($child.HasExited -or (Test-LocalHealth)) { break }
            Start-Sleep -Milliseconds 150
        }
        if (!(Test-LocalHealth)) { throw 'No compatible local server. Check Node.js, the selected port, and the server mode.' }
    }

    $icon = [Drawing.Icon]::new((Join-Path $root 'public/tray.ico'))
    $form = [Windows.Forms.Form]::new()
    $form.Text = $appName
    $form.Icon = $icon
    $form.BackColor = [Drawing.ColorTranslator]::FromHtml('#09090b')
    $form.ClientSize = [Drawing.Size]::new(414, 386)
    $form.FormBorderStyle = [Windows.Forms.FormBorderStyle]::FixedDialog
    $form.MaximizeBox = $false
    $form.StartPosition = [Windows.Forms.FormStartPosition]::CenterScreen
    $stripe = [Windows.Forms.Panel]::new()
    $stripe.BackColor = [Drawing.ColorTranslator]::FromHtml('#2563eb')
    $stripe.Bounds = [Drawing.Rectangle]::new(16, 17, 3, 32)
    $form.Controls.Add($stripe)
    $form.Controls.Add((New-Label 'Agent Usage Monitor' 26 13 300 27 15 '#f5f5f5' $true))
    $scan = New-Label 'Reading local records...' 26 42 372 23 9 '#94a3b8'
    $form.Controls.Add($scan)

    $rows = @{}
    $names = [ordered]@{ codex = 'Codex CLI'; claude = 'Claude Code'; antigravity = 'Antigravity'; hermes = 'Hermes Agent' }
    $top = 68
    foreach ($entry in $names.GetEnumerator()) {
        $panel = [Windows.Forms.Panel]::new()
        $panel.Bounds = [Drawing.Rectangle]::new(16, $top, 382, 59)
        $panel.BackColor = [Drawing.ColorTranslator]::FromHtml('#111318')
        $panel.Controls.Add((New-Label $entry.Value 8 4 228 19 10 '#f5f5f5' $true))
        $status = New-Label 'Checking' 237 5 136 18 9 '#94a3b8'
        $status.TextAlign = [Drawing.ContentAlignment]::TopRight
        $session = New-Label 'Session  Unavailable' 8 24 366 16 9 '#a9c4ff'
        $weekly = New-Label 'Weekly  Unavailable' 8 41 366 16 9 '#94a3b8'
        $panel.Controls.AddRange(@($status, $session, $weekly))
        $form.Controls.Add($panel)
        $rows[$entry.Key] = @{ status = $status; session = $session; weekly = $weekly }
        $top += 65
    }

    $open = [Windows.Forms.Button]::new()
    $open.Text = 'Open full dashboard'
    $open.Bounds = [Drawing.Rectangle]::new(16, 333, 382, 36)
    $open.FlatStyle = [Windows.Forms.FlatStyle]::Flat
    $open.ForeColor = [Drawing.ColorTranslator]::FromHtml('#f5f5f5')
    $open.BackColor = [Drawing.ColorTranslator]::FromHtml('#2563eb')
    $open.Add_Click({ Start-Process $base })
    $form.Controls.Add($open)
    $form.Add_FormClosing({
        param($sender, $eventArgs)
        if (!$script:exiting) { $eventArgs.Cancel = $true; $form.Hide() }
    })

    $menu = [Windows.Forms.ContextMenuStrip]::new()
    $compactItem = $menu.Items.Add('Open compact panel')
    $compactItem.Add_Click({ Show-Panel })
    $dashboardItem = $menu.Items.Add('Open full dashboard')
    $dashboardItem.Add_Click({ Start-Process $base })
    $startup = $menu.Items.Add('Launch at sign-in')
    $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    $runName = 'AgentUsageMonitor'
    $launcher = Join-Path $PSScriptRoot 'desktop.ps1'
    $powershellExe = Join-Path $PSHOME 'powershell.exe'
    $command = '"' + $powershellExe + '" -NoProfile -STA -WindowStyle Hidden -File "' + $launcher + '" -StartHidden'
    $startup.Enabled = !$Demo
    if (!$Demo) { $startup.Checked = (Get-ItemPropertyValue -LiteralPath $runKey -Name $runName -ErrorAction SilentlyContinue) -eq $command }
    $startup.Add_Click({
        try {
            if ($startup.Checked) {
                Remove-ItemProperty -LiteralPath $runKey -Name $runName
                $startup.Checked = $false
            } else {
                Set-ItemProperty -LiteralPath $runKey -Name $runName -Value $command
                $startup.Checked = $true
            }
        } catch {
            $tray.ShowBalloonTip(4000, $appName, 'Could not change the sign-in setting.', [Windows.Forms.ToolTipIcon]::Warning)
        }
    })
    $quit = $menu.Items.Add('Exit')
    $quit.Add_Click({ $script:exiting = $true; [Windows.Forms.Application]::ExitThread() })

    $tray = [Windows.Forms.NotifyIcon]::new()
    $tray.Icon = $icon
    $tray.Text = $appName
    $tray.ContextMenuStrip = $menu
    $tray.Add_DoubleClick({ Show-Panel })
    $tray.Add_BalloonTipClicked({ Show-Panel })

    if ($SmokeTest) {
        $data = Read-Local '/api/compact'
        Update-Panel $data
        if ($rows.codex.status.Text -eq 'Checking' -or $menu.Items.Count -ne 4) { throw 'Compact desktop controls did not initialize.' }
        if ($ScreenshotPath) {
            $form.StartPosition = [Windows.Forms.FormStartPosition]::Manual
            $form.Location = [Drawing.Point]::new(-12000, -12000)
            $form.Show()
            [Windows.Forms.Application]::DoEvents()
            $bitmap = [Drawing.Bitmap]::new($form.Width, $form.Height)
            try {
                $form.DrawToBitmap($bitmap, [Drawing.Rectangle]::new(0, 0, $bitmap.Width, $bitmap.Height))
                $bitmap.Save($ScreenshotPath, [Drawing.Imaging.ImageFormat]::Png)
            } finally { $bitmap.Dispose() }
            $form.Hide()
        }
        $tray.Visible = $true
        $timer = [Windows.Forms.Timer]::new()
        $timer.Interval = 150
        $timer.Add_Tick({ $timer.Stop(); [Windows.Forms.Application]::ExitThread() })
        $timer.Start()
        [Windows.Forms.Application]::Run()
        Write-Output 'Native desktop, tray and compact API smoke check passed.'
        return
    }

    $tray.Visible = $true
    if (!$StartHidden) { Show-Panel }
    $timer = [Windows.Forms.Timer]::new()
    $timer.Interval = 350
    $timer.Add_Tick({
        if ($script:request -and $script:request.IsCompleted) {
            try {
                $response = $script:request.GetAwaiter().GetResult()
                try {
                    if (!$response.IsSuccessStatusCode) { throw 'Local collector unavailable.' }
                    $data = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
                    Update-Panel $data
                } finally { $response.Dispose() }
            } catch { $scan.Text = 'Local data unavailable. Retrying...' }
            $script:request = $null
        }
        if (!$script:request -and [DateTime]::UtcNow -ge $script:nextRead) {
            $script:nextRead = [DateTime]::UtcNow.AddSeconds(30)
            $script:request = $http.GetAsync($base + '/api/compact')
        }
    })
    $timer.Start()
    [Windows.Forms.Application]::Run()
} finally {
    $script:exiting = $true
    if ($timer) { $timer.Stop(); $timer.Dispose() }
    if ($tray) { $tray.Visible = $false; $tray.Dispose() }
    if ($menu) { $menu.Dispose() }
    if ($form) { $form.Dispose() }
    if ($icon) { $icon.Dispose() }
    $http.Dispose()
    if ($child -and !$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    if ($acquired) { $instance.ReleaseMutex() }
    $instance.Dispose()
}
