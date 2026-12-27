# Damage meter window for the SmartFightOverlay mod
# dfparts.dll starts this with the game (-GamePid <the game's process id>) and it closes when the game closes.
# Its windows stay hidden until a hunt starts (after the airship flight / the trial countdown).
param([int]$GamePid = 0)

# the mod folder is the folder this script is in
$script:HereDir = $PSScriptRoot
if (-not $script:HereDir) { $script:HereDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
if ($GamePid -le 0 -and $env:DF_GAME_PID) { try { $GamePid = [int]$env:DF_GAME_PID } catch {} }   # dfparts.dll also puts it here
# one overlay at a time: the newest one started by the game wins: it closes any other overlay
# (also an old one that never closed); one started without the game's id quits if another is running.
$others = @()
try {
    $others = @(Get-CimInstance Win32_Process -ErrorAction Stop |
        Where-Object { $_.ProcessId -ne $PID -and [string]$_.CommandLine -like '*meter-overlay.ps1*' -and [string]$_.Name -match 'powershell|pwsh' })
} catch {}
if ($others.Count -gt 0) {
    if ($GamePid -gt 0) {
        foreach ($o in $others) {
            try { Stop-Process -Id $o.ProcessId -Force -ErrorAction Stop } catch {}
        }
    } else { exit }
}
$script:mutex = New-Object System.Threading.Mutex($false, 'Local\DamageMeterOverlay')
$owned = $false
try { $owned = $script:mutex.WaitOne(4000) } catch [System.Threading.AbandonedMutexException] { $owned = $true }
if (-not $owned) { exit }
$script:game = $null
if ($GamePid -gt 0) {
    if (-not (Get-Process -Id $GamePid -ErrorAction SilentlyContinue)) { exit }
    $script:game = $true
}
$script:winSeen = $false; $script:noWinSince = $null; $script:lastClientUtc = $null; $script:writeCheck = 0
$script:gameSeen = $false     # without the game's id: close once no Dauntless game runs any more

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

try { (Get-Process -Id $PID).PriorityClass = [System.Diagnostics.ProcessPriorityClass]::AboveNormal } catch {}

$MeterDir = Join-Path $script:HereDir 'data'      # everything the mod writes goes in data\ (each copy writes meter-<id>.json here)
try { [void][System.IO.Directory]::CreateDirectory($MeterDir) } catch {}
$DebugFile = Join-Path $MeterDir 'meter-debug.txt'
$SettingsFile = Join-Path $MeterDir 'overlay-settings.txt'
# window places, sizes and hidden parts are kept in ONE file, data\overlay-settings.txt.
# Each line is "<name><tab><value>"; the names are the old file names (meter-pos-trial.txt, parts-hidden.txt, ...).
$ScaleFile = 'meter-scale.txt'
$PartsScaleFile = 'parts-scale.txt'
$PartsPosFile = 'parts-pos.txt'
$MainPosFile = 'meter-pos.txt'
$BossScaleFile = 'boss-scale.txt'
$BossPosFile = 'boss-pos.txt'
$PartsHiddenFile = 'parts-hidden.txt'
$script:settings = @{}
function Save-Settings {
    $lines = foreach ($k in @($script:settings.Keys | Sort-Object)) { $k + "`t" + $script:settings[$k] }
    try { [System.IO.File]::WriteAllLines($SettingsFile, [string[]]@($lines)); return $true } catch { return $false }
}
function Get-Setting([string]$name) { if ($script:settings.ContainsKey($name)) { return $script:settings[$name] }; return $null }
function Has-Setting([string]$name) { return $script:settings.ContainsKey($name) }
function Set-Setting([string]$name, $value) {
    $script:settings[$name] = (@($value) | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ }) -join "`t"
    [void](Save-Settings)
}
function Get-SettingList([string]$name) {
    $v = Get-Setting $name
    if ($null -eq $v) { return @() }
    return @($v -split "`t" | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim() })
}
try {
    foreach ($l in [System.IO.File]::ReadAllLines($SettingsFile)) {
        $i = $l.IndexOf("`t")
        if ($i -gt 0) { $script:settings[$l.Substring(0, $i)] = $l.Substring($i + 1) }
    }
} catch {}
try { [System.IO.File]::Delete($DebugFile) } catch {}       # a fresh meter-debug.txt each start

Add-Type -Namespace MeterWin -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int cmd);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
[DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
[StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int Size; public RECT Mon; public RECT Work; public uint Flags; }
[DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO mi);
public delegate bool MonProc(IntPtr mon, IntPtr dc, IntPtr rect, IntPtr data);
[DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonProc cb, IntPtr data);
static int[] Rect(IntPtr mon) {
    MONITORINFO mi = new MONITORINFO(); mi.Size = Marshal.SizeOf(typeof(MONITORINFO));
    if (mon == IntPtr.Zero || !GetMonitorInfo(mon, ref mi)) return null;
    return new int[] { mi.Mon.L, mi.Mon.T, mi.Mon.R - mi.Mon.L, mi.Mon.B - mi.Mon.T };
}
public static int[] ScreenOf(IntPtr hWnd) { return Rect(MonitorFromWindow(hWnd, 2)); }
public static int[] AllScreens() {
    System.Collections.Generic.List<int> l = new System.Collections.Generic.List<int>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr d, IntPtr r, IntPtr x) { int[] a = Rect(m); if (a != null) l.AddRange(a); return true; }, IntPtr.Zero);
    return l.ToArray();
}
'@

[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Damage Meter" SizeToContent="WidthAndHeight"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ShowActivated="False" ResizeMode="NoResize"
        FontFamily="Consolas" FontSize="15">
  <Border Background="#01000000" Padding="12,8">
    <StackPanel x:Name="Root">
      <StackPanel.Effect>
        <DropShadowEffect ShadowDepth="1" BlurRadius="3" Color="Black" Opacity="1"/>
      </StackPanel.Effect>
      <TextBlock x:Name="TimeText" Text="Time 0:00" Foreground="White" FontSize="22"/>
      <Grid x:Name="Table" Margin="0,6,0,0"/>
      <Grid x:Name="Extra" Margin="0,8,0,0"/>
    </StackPanel>
  </Border>
</Window>
'@

$win = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$Table = $win.FindName('Table'); $TimeText = $win.FindName('TimeText')
$Root = $win.FindName('Root')
$Extra = $win.FindName('Extra')
$conv = New-Object System.Windows.Media.BrushConverter

# --- the part list (Vitality gauntlets) in its own window: drag it, mouse wheel resizes it
[xml]$pxaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Part Health" SizeToContent="WidthAndHeight"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ShowActivated="False" ResizeMode="NoResize"
        FontFamily="Consolas" FontSize="15">
  <Border Background="#01000000" Padding="12,8">
    <StackPanel x:Name="PRoot">
      <StackPanel.Effect>
        <DropShadowEffect ShadowDepth="1" BlurRadius="3" Color="Black" Opacity="1"/>
      </StackPanel.Effect>
      <Grid x:Name="PGrid"/>
    </StackPanel>
  </Border>
</Window>
'@
$pwin = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $pxaml))
$PRoot = $pwin.FindName('PRoot')
$PGrid = $pwin.FindName('PGrid')
# a second part list for a second Behemoth (escalations, hunting grounds): it sits next to the first one
$pwin2 = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $pxaml))
$pwin2.Title = 'Part Health 2'
$PRoot2 = $pwin2.FindName('PRoot')
$PGrid2 = $pwin2.FindName('PGrid')

# --- the Behemoth's health bar in its own window: a plain bar with the health and % inside it
[xml]$bxaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Behemoth Health" SizeToContent="WidthAndHeight"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ShowActivated="False" ResizeMode="NoResize"
        FontFamily="Consolas" FontSize="15">
  <Border Background="#01000000" Padding="6">
    <Grid x:Name="BRoot" Width="320" Height="24">
      <Border CornerRadius="7" Background="#55101820" BorderBrush="#66FFFFFF" BorderThickness="1"/>
      <Border x:Name="BossFill" Margin="2" HorizontalAlignment="Left" Width="316" CornerRadius="5" Background="#B08FA6D6"/>
      <TextBlock x:Name="BossText" HorizontalAlignment="Center" VerticalAlignment="Center" Foreground="White"
                 FontFamily="Segoe UI" FontWeight="SemiBold" FontSize="14">
        <TextBlock.Effect><DropShadowEffect ShadowDepth="1" BlurRadius="3" Color="Black" Opacity="1"/></TextBlock.Effect>
      </TextBlock>
    </Grid>
  </Border>
</Window>
'@
$bwin = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $bxaml))
$BRoot = $bwin.FindName('BRoot'); $BossText = $bwin.FindName('BossText')
$BossFill = $bwin.FindName('BossFill')

# --- table: header row, then one row per Slayer (you first; rows are added as Slayers show up)
# Columns: Name (x%) | DPS | Core | Max            hunting grounds, escalations, gauntlets, trials
#          Name (x%) | DPS | Part | Max | Breaks   gauntlets with a Vitality modifier
$Cells = @{}
$NCol = 12
# columns 5-8 (Stagger, Part, Wound, Crit %) are off until turned on in the settings (Ctrl+Shift+O)
# columns 9-11 are the other per-second numbers (P-DPS / DPS with Vitality, S-DPS, W-DPS), off at first
$HeadNormal   = @('', 'DPS', 'Core', 'Max', '', 'Stg', 'Prt', 'Wnd', 'Crit %', 'P-DPS', 'S-DPS', 'W-DPS')
$HeadVitality = @('', 'P-DPS', 'Part', 'Max', 'Breaks', 'Stg', 'Core', 'Wnd', 'Crit %', 'DPS', 'S-DPS', 'W-DPS')
# every number column can be switched off (settings key col-<name>); DPS, Core and Max start on, the rest off
$ColKeys = @($null, 'dps', 'core', 'max', 'breaks', 'stagger', 'part', 'wound', 'crit', 'pdps', 'sps', 'wps')
$ColDef  = @($true, $true, $true, $true, $true, $false, $false, $false, $false, $false, $false, $false)
$script:colOn = @($true, $true, $true, $true, $true, $false, $false, $false, $false, $false, $false, $false)
$RateCols = @(1, 9, 10, 11)      # per-second columns (counted up live by the clock)
# where each column sits on screen:
#   Name, DPS, P-DPS, S-DPS, W-DPS, Core, Stg, Prt, Wnd, Max, Breaks, Crit %
$script:ColPos = @(0, 1, 5, 9, 10, 6, 7, 8, 11, 2, 3, 4)    # changed by each mode's own order (settings)
$script:layout = 'normal'
$IdleHide = 10      # seconds without a hit before a teammate's row is hidden (you always stay)
for ($c = 0; $c -lt $NCol; $c++) {
    $cd = New-Object System.Windows.Controls.ColumnDefinition
    $cd.Width = [System.Windows.GridLength]::Auto
    [void]$Table.ColumnDefinitions.Add($cd)
}

function Add-Cell($r, $c, $text, $color) {
    $t = New-Object System.Windows.Controls.TextBlock
    $t.Text = $text
    $t.Foreground = $conv.ConvertFromString($color)
    $t.Margin = New-Object System.Windows.Thickness 0, 1, 18, 1
    if ($c -gt 0) { $t.HorizontalAlignment = 'Right' }
    [System.Windows.Controls.Grid]::SetRow($t, $r)
    [System.Windows.Controls.Grid]::SetColumn($t, $script:ColPos[$c])
    [void]$Table.Children.Add($t)
    $Cells["$r,$c"] = $t
}

$script:rowsMade = 0
function Ensure-Rows([int]$n) {
    while ($script:rowsMade -lt $n + 1) {
        $r = $script:rowsMade
        [void]$Table.RowDefinitions.Add((New-Object System.Windows.Controls.RowDefinition))
        if ($r -eq 0) {
            for ($c = 0; $c -lt $NCol; $c++) { Add-Cell 0 $c $HeadNormal[$c] '#9AA8B6' }
        } else {
            $nameColor = '#C8D2DC'; if ($r -eq 1) { $nameColor = '#99CCFF' }
            Add-Cell $r 0 '' $nameColor
            for ($c = 1; $c -lt $NCol; $c++) {
                $col = '#FFFFFF'; if ($RateCols -contains $c) { $col = '#FFCC66' }
                Add-Cell $r $c '0' $col
            }
        }
        $script:rowsMade++
    }
}
$script:rowRate = @()     # per shown row (row 1 = you): damage behind each per-second column (column -> total)
$script:rowsShown = 1
# rows past the last Slayer, and the Breaks column outside Vitality gauntlets, are hidden
function Apply-Visibility {
    for ($r = 0; $r -lt $script:rowsMade; $r++) {
        for ($c = 0; $c -lt $NCol; $c++) {
            $vis = 'Visible'
            if ($r -gt $script:rowsShown) { $vis = 'Collapsed' }
            if ($c -eq 4 -and $script:layout -ne 'vitality') { $vis = 'Collapsed' }
            if ($ColKeys[$c] -and -not $script:colOn[$c]) { $vis = 'Collapsed' }
            $box = $Cells["$r,$c"]
            if ($box -and $box.Visibility -ne $vis) { $box.Visibility = $vis }
        }
    }
}
Ensure-Rows 1
Apply-Visibility

# --- below the table (gauntlets): live part health (Vitality) and the kills with the countdown
# Each line: up to 4 texts and a color for each; rows are made once and reused.
$ExtraCols = 4
$ExtraState = @{ grid = $Extra; boxes = @() }
$PartsState = @{ grid = $PGrid; boxes = @() }
$PartsState2 = @{ grid = $PGrid2; boxes = @() }
foreach ($g in @($Extra, $PGrid, $PGrid2)) {
    for ($c = 0; $c -lt $ExtraCols; $c++) {
        $cd = New-Object System.Windows.Controls.ColumnDefinition
        $cd.Width = [System.Windows.GridLength]::Auto
        [void]$g.ColumnDefinitions.Add($cd)
    }
}
# Each line: up to 4 texts and a color for each; rows are made once and reused.
function Set-Lines($st, $lines) {
    while ($st.boxes.Count -lt $lines.Count) {
        $r = $st.boxes.Count
        [void]$st.grid.RowDefinitions.Add((New-Object System.Windows.Controls.RowDefinition))
        $row = @()
        for ($c = 0; $c -lt $ExtraCols; $c++) {
            $t = New-Object System.Windows.Controls.TextBlock
            $t.Margin = New-Object System.Windows.Thickness 0, 1, 18, 1
            if ($c -gt 0) { $t.HorizontalAlignment = 'Right' }
            [System.Windows.Controls.Grid]::SetRow($t, $r)
            [System.Windows.Controls.Grid]::SetColumn($t, $c)
            [void]$st.grid.Children.Add($t)
            $row += $t
        }
        $st.boxes += ,$row
    }
    for ($r = 0; $r -lt $st.boxes.Count; $r++) {
        $row = $st.boxes[$r]
        for ($c = 0; $c -lt $ExtraCols; $c++) {
            $box = $row[$c]
            if ($r -lt $lines.Count) {
                $l = $lines[$r]
                Set-Text $box ([string]$l.t[$c])
                $col = $l.c[$c]
                if ($box.Tag -ne $col) { $box.Tag = $col; $box.Foreground = $conv.ConvertFromString($col) }
                if ($box.Visibility -ne 'Visible') { $box.Visibility = 'Visible' }
            } elseif ($box.Visibility -ne 'Collapsed') { $box.Visibility = 'Collapsed' }
        }
    }
}
function Fmt-Hp($n) {          # part health: 450k, 1.25m
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $n = [double]$n
    if ($n -lt 1000) { return ([math]::Round($n)).ToString('0', $inv) }
    if ($n -lt 999500) { return ([math]::Round($n / 1000)).ToString('0', $inv) + 'k' }
    return ($n / 1000000).ToString('0.0#', $inv) + 'm'
}
# milliseconds show once a gauntlet, escalation or trial is over; until then every clock has whole seconds
function Clock-Exact {
    if ($script:mode -ne 'ended') { return $false }
    return ($script:exact -or $script:modeName -eq 'trial' -or $script:modeName -eq 'escalation')
}
function Fmt-Clock($sec) {
    $tm = [long][math]::Round([double]$sec * 1000)
    if ($tm -lt 0) { $tm = 0 }
    $ts = [long][math]::Floor($tm / 1000)
    if (-not (Clock-Exact)) { return ('{0}:{1:00}' -f [math]::Floor($ts / 60), ($ts % 60)) }
    return ('{0}:{1:00}.{2:000}' -f [math]::Floor($ts / 60), ($ts % 60), ($tm % 1000))
}

# only touch a text box when its text really changed (less redrawing)
function Set-Text($box, [string]$text) {
    if ($box.Text -ne $text) { $box.Text = $text }
}

# --- size: mouse wheel over the window, remembered in meter-scale.txt
$script:scale = 1.0
try {
    $v = [double]::Parse((Get-Setting $ScaleFile).Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
    if ($v -ge 0.5 -and $v -le 3) { $script:scale = $v }
} catch {}
function Apply-Scale {
    $Root.LayoutTransform = New-Object System.Windows.Media.ScaleTransform $script:scale, $script:scale
}
Apply-Scale
$win.Add_MouseWheel({
    param($sender, $e)
    if ($e.Delta -gt 0) { $script:scale = [math]::Min(3.0, [math]::Round($script:scale + 0.1, 2)) }
    else { $script:scale = [math]::Max(0.5, [math]::Round($script:scale - 0.1, 2)) }
    Apply-Scale
    Save-Scale 'meter'
})

# sizes per game mode too: <window>-scale-<mode>.txt (a new mode starts at the last size used)
$ScaleInfo = @{
    meter = @{ var = 'scale';  old = $ScaleFile;      apply = { Apply-Scale } }
    parts = @{ var = 'pscale'; old = $PartsScaleFile; apply = { Apply-PScale } }
    boss  = @{ var = 'bscale'; old = $BossScaleFile;  apply = { Apply-BScale } } }
function Scale-File([string]$kind, [string]$mode) {
    if (-not $mode) { return $ScaleInfo[$kind].old }
    return ($kind + '-scale-' + $mode + '.txt')
}
function Read-Scale([string]$path) {
    try {
        $v = [double]::Parse((Get-Setting $path).Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
        if ($v -ge 0.5 -and $v -le 3) { return $v }
    } catch {}
    return $null
}
function Save-Scale([string]$kind) {
    $text = (Get-Variable -Scope Script -Name $ScaleInfo[$kind].var -ValueOnly).ToString([System.Globalization.CultureInfo]::InvariantCulture)
    $script:settings[(Scale-File $kind $script:posMode)] = $text
    Set-Setting $ScaleInfo[$kind].old $text
}
function Load-Scales([string]$mode) {
    foreach ($kind in @('meter', 'parts', 'boss')) {
        $v = $null
        if ($mode) { $v = Read-Scale (Scale-File $kind $mode) }
        if ($null -eq $v) { $v = Read-Scale $ScaleInfo[$kind].old }
        if ($null -eq $v) { $v = 1.0 }
        Set-Variable -Scope Script -Name $ScaleInfo[$kind].var -Value $v
        & $ScaleInfo[$kind].apply
        if ($mode -and -not (Has-Setting (Scale-File $kind $mode))) {
            Set-Setting (Scale-File $kind $mode) $v.ToString([System.Globalization.CultureInfo]::InvariantCulture)
        }
    }
}

$script:pscale = 1.0
try {
    $v = [double]::Parse((Get-Setting $PartsScaleFile).Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
    if ($v -ge 0.5 -and $v -le 3) { $script:pscale = $v }
} catch {}
function Apply-PScale {
    $PRoot.LayoutTransform = New-Object System.Windows.Media.ScaleTransform $script:pscale, $script:pscale
    $PRoot2.LayoutTransform = New-Object System.Windows.Media.ScaleTransform $script:pscale, $script:pscale
}
Apply-PScale
$script:bscale = 1.0
try {
    $v = [double]::Parse((Get-Setting $BossScaleFile).Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
    if ($v -ge 0.5 -and $v -le 3) { $script:bscale = $v }
} catch {}
function Apply-BScale { $BRoot.LayoutTransform = New-Object System.Windows.Media.ScaleTransform $script:bscale, $script:bscale }
Apply-BScale
$bwin.Add_MouseWheel({
    param($sender, $e)
    if ($e.Delta -gt 0) { $script:bscale = [math]::Min(3.0, [math]::Round($script:bscale + 0.1, 2)) }
    else { $script:bscale = [math]::Max(0.5, [math]::Round($script:bscale - 0.1, 2)) }
    Apply-BScale
    Save-Scale 'boss'
})
$PartsWheel = {
    param($sender, $e)
    if ($e.Delta -gt 0) { $script:pscale = [math]::Min(3.0, [math]::Round($script:pscale + 0.1, 2)) }
    else { $script:pscale = [math]::Max(0.5, [math]::Round($script:pscale - 0.1, 2)) }
    Apply-PScale
    Save-Scale 'parts'
}
$pwin.Add_MouseWheel($PartsWheel)
$pwin2.Add_MouseWheel($PartsWheel)

# --- trials only: right-click the part window to choose which parts show. Saved in parts-hidden.txt
# per Behemoth ("Heroic Stormclaw|Tail"), so it stays the same on every retry of that trial. Gauntlets show every part.
$script:hiddenParts = New-Object 'System.Collections.Generic.HashSet[string]'
$script:partNamesNow = @()
$script:partsMode = ''
$script:partBehNow = ''
foreach ($l in (Get-SettingList $PartsHiddenFile)) { [void]$script:hiddenParts.Add($l) }
# an entry with * is a rule for many Behemoths / parts ("*Skarn|*armo*": every Skarn's armor);
# "!Behemoth|Part" shows one part a rule hides
function Is-Hidden([string]$key) {
    if ($script:hiddenParts.Contains($key)) { return $true }
    if ($script:hiddenParts.Contains('!' + $key)) { return $false }
    foreach ($h in $script:hiddenParts) { if ($h.Contains('*') -and -not $h.StartsWith('!') -and $key -like $h) { return $true } }
    return $false
}
function Set-Hidden([string]$key, [bool]$hide) {
    [void]$script:hiddenParts.Remove($key); [void]$script:hiddenParts.Remove('!' + $key)
    $byRule = Is-Hidden $key
    if ($hide -and -not $byRule) { [void]$script:hiddenParts.Add($key) }
    if (-not $hide -and $byRule) { [void]$script:hiddenParts.Add('!' + $key) }
}
# rules for every version of a Behemoth (each added once; a part can still be shown again per version):
# Skarn: the armor, Quillshot: every quill, Kharabak: the tail gem
$PartRules = @(@{ flag = 'rule-skarn-armor'; rule = '*Skarn|*armo*' },
    @{ flag = 'rule-quillshot-quills'; rule = '*Quillshot|*quill*' },
    @{ flag = 'rule-kharabak-gem'; rule = '*Kharabak|*gem*' })
$rulesAdded = $false
foreach ($r in $PartRules) {
    if (Has-Setting $r.flag) { continue }
    [void]$script:hiddenParts.Add($r.rule)
    $script:settings[$r.flag] = '1'
    $rulesAdded = $true
}
if ($rulesAdded) {
    $script:settings[$PartsHiddenFile] = (@($script:hiddenParts) | Where-Object { $_ }) -join "`t"
    [void](Save-Settings)
}
# how close to breaking: red 100-66 %, orange 66-33 %, yellow below 33 %, green = broken; '-' = not read yet
function Part-Line([string]$nm, $pt) {
    $grey = '#9AA8B6'
    if (-not $pt) { return @{ t = @(('  ' + $nm), '-', '', ''); c = @('#C8D2DC', $grey, $grey, $grey) } }
    $nb = 0; if ($null -ne $pt.breaks) { $nb = [int]$pt.breaks }      # parts that break more than once
    if ($pt.broken) {
        $bt = 'broken'; if ($nb -ge 2) { $bt = 'broken ' + $nb + [char]0x00D7 }
        return @{ t = @(('  ' + $nm), $bt, '', ''); c = @('#C8D2DC', '#55DD66', $grey, $grey) }
    }
    if ($nb -ge 1) { $nm = $nm + ' (' + $nb + [char]0x00D7 + ')' }
    $frac = 1.0; if ([double]$pt.max -gt 0) { $frac = [double]$pt.cur / [double]$pt.max }
    $hc = '#FF5555'
    if ($frac -le 0.33) { $hc = '#FFE040' } elseif ($frac -le 0.66) { $hc = '#FF9A30' }
    return @{ t = @(('  ' + $nm), (Fmt-Hp $pt.cur), '', ''); c = @('#C8D2DC', $hc, $grey, $grey) }
}
# parts always in the same order: Head, Front left, Front right, Back left, Back right, Tail, then the rest
function Part-Rank([string]$nm) {
    switch ($nm.Trim().ToLowerInvariant()) {
        'head' { return 0 } 'front left' { return 1 } 'front right' { return 2 }
        'back left' { return 3 } 'back right' { return 4 } 'tail' { return 5 }
    }
    return 10
}
function Sort-PartNames($names) {
    $i = 0
    $rows = foreach ($n in @($names)) { [pscustomobject]@{ n = $n; r = (Part-Rank $n); i = $i++ } }
    return @($rows | Sort-Object r, i | ForEach-Object { $_.n })
}
# the last trial's Behemoth and part names (parts-lasttrial.txt), shown on the platform before the fight
$LastTrialFile = 'parts-lasttrial.txt'
$script:lastTrialBeh = ''; $script:lastTrialNames = @()
try {
    $lt = @(Get-SettingList $LastTrialFile)
    if ($lt.Count -ge 2) { $script:lastTrialBeh = $lt[0].Trim(); $script:lastTrialNames = @($lt[1..($lt.Count - 1)] | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim() }) }
} catch {}
function Save-LastTrial([string]$beh, $names) {
    $names = @($names)
    $same = ($beh -eq $script:lastTrialBeh) -and ($names.Count -eq $script:lastTrialNames.Count)
    if ($same) { for ($i = 0; $i -lt $names.Count; $i++) { if ($names[$i] -ne $script:lastTrialNames[$i]) { $same = $false; break } } }
    if ($same) { return }
    $script:lastTrialBeh = $beh; $script:lastTrialNames = $names
    Set-Setting $LastTrialFile (@($beh) + $names)
}
# Ctrl+Shift+P: choose parts with the keyboard (trials); Ctrl+Shift+1..9 show/hide part 1..9
$script:editParts = $false
$script:editCursor = 0       # the part Ctrl+Shift+Enter switches
function Toggle-Part([int]$idx) {
    if (-not $script:partBehNow) { return }
    $names = @($script:partNamesNow)
    if ($idx -lt 1 -or $idx -gt $names.Count) { return }
    $key = $script:partBehNow + '|' + $names[$idx - 1]
    Set-Hidden $key (-not (Is-Hidden $key))
    Save-Hidden
    try { Refresh } catch {}
}
function Save-Hidden {
    $script:settings[$PartsHiddenFile] = (@($script:hiddenParts) | Where-Object { $_ }) -join "`t"
    if (-not (Save-Settings)) { Write-Debug-Line ("could not write " + $SettingsFile) }
}
$win.Add_MouseRightButtonUp({ param($sender, $e); try { Open-Settings } catch { Write-Debug-Line ("settings window error: " + $_.Exception.Message) }; $e.Handled = $true })
# only the damage meter opens the settings; the part list opens its own part menu
# the health bar opens its own menu: the bar's colour, and the health left in % next to the number
$BossColors = [ordered]@{ 'Blue' = '#B08FA6D6'; 'Red' = '#C0D9534F'; 'Green' = '#B05CB85C'; 'Orange' = '#C0E8913A';
    'Yellow' = '#C0E6C84A'; 'Purple' = '#B09B6FD6'; 'Pink' = '#C0E07AB4'; 'Teal' = '#B03FB8B0'; 'White' = '#B0E6E6E6' }
function Apply-BossColor {
    $c = Get-Setting 'boss-color'; if (-not $c -or -not $BossColors.Contains($c)) { $c = 'Blue' }
    try { $BossFill.Background = $conv.ConvertFromString($BossColors[$c]) } catch {}
}
Apply-BossColor
$bwin.Add_MouseRightButtonUp({
    param($sender, $e)
    $menu = New-Object System.Windows.Controls.ContextMenu
    $col = New-Object System.Windows.Controls.MenuItem
    $col.Header = 'Bar colour'
    $cur = Get-Setting 'boss-color'; if (-not $cur) { $cur = 'Blue' }
    foreach ($name in $BossColors.Keys) {
        $mi = New-Object System.Windows.Controls.MenuItem
        $mi.Header = $name; $mi.Tag = $name
        $mi.IsCheckable = $true; $mi.IsChecked = ($name -eq $cur)
        $sw = New-Object System.Windows.Shapes.Rectangle
        $sw.Width = 14; $sw.Height = 10; $sw.Fill = $conv.ConvertFromString($BossColors[$name])
        $mi.Icon = $sw
        $mi.Add_Click({ param($s2, $e2); Set-Setting 'boss-color' ([string]$s2.Tag); Apply-BossColor })
        [void]$col.Items.Add($mi)
    }
    [void]$menu.Items.Add($col)
    $pct = New-Object System.Windows.Controls.MenuItem
    $pct.Header = 'Show health left in %'
    $pct.IsCheckable = $true; $pct.IsChecked = ((Get-Setting 'boss-pct') -eq '1')
    $pct.Add_Click({ param($s2, $e2); Set-Setting 'boss-pct' $(if ($s2.IsChecked) { '1' } else { '0' }); try { Refresh } catch {} })
    [void]$menu.Items.Add($pct)
    $menu.StaysOpen = $false
    $menu.PlacementTarget = $bwin
    $menu.IsOpen = $true
    $e.Handled = $true
})
# right-click a part list: hide or show parts of the Behemoth in it
function Show-PartMenu($target, [string]$beh, $now) {
    if (-not $beh) { return }
    $menu = New-Object System.Windows.Controls.ContextMenu
    $names = @($now)
    foreach ($h in @($script:hiddenParts)) {
        if ($h.Contains('*') -or $h.StartsWith('!')) { continue }
        if ($h.StartsWith($beh + '|')) { $n = $h.Substring($beh.Length + 1); if ($names -notcontains $n) { $names += $n } }
    }
    foreach ($n in $names) {
        $mi = New-Object System.Windows.Controls.MenuItem
        $mi.Header = $n; $mi.Tag = $beh + '|' + $n
        $mi.IsCheckable = $true; $mi.IsChecked = -not (Is-Hidden $mi.Tag)
        $mi.Add_Click({
            param($s2, $e2)
            $nm = [string]$s2.Tag
            Set-Hidden $nm (-not $s2.IsChecked)
            Save-Hidden
            try { Refresh } catch {}
        })
        [void]$menu.Items.Add($mi)
    }
    if ($names.Count -eq 0) { $mi = New-Object System.Windows.Controls.MenuItem; $mi.Header = '(no parts yet)'; $mi.IsEnabled = $false; [void]$menu.Items.Add($mi) }
    [void]$menu.Items.Add((New-Object System.Windows.Controls.Separator))
    $all = New-Object System.Windows.Controls.MenuItem
    $all.Header = 'Show all'
    $all.Tag = @{ beh = $beh; names = @($names) }
    $all.Add_Click({
        param($s2, $e2)
        $pre = [string]$s2.Tag.beh + '|'
        foreach ($h in @($script:hiddenParts)) { if ($h.StartsWith($pre)) { [void]$script:hiddenParts.Remove($h) } }
        foreach ($n in @($s2.Tag.names)) { Set-Hidden ($pre + $n) $false }
        Save-Hidden; try { Refresh } catch {}
    })
    [void]$menu.Items.Add($all)
    $menu.StaysOpen = $false
    $menu.PlacementTarget = $target
    $menu.IsOpen = $true
}
$pwin.Add_MouseRightButtonUp({ param($sender, $e) Show-PartMenu $pwin $script:partBehNow $script:partNamesNow; $e.Handled = $true })
$pwin2.Add_MouseRightButtonUp({ param($sender, $e) Show-PartMenu $pwin2 $script:partBehNow2 $script:partNamesNow2; $e.Handled = $true })

# --- the windows always let every click through to the game, so they can never cover a game button.
#     Only edit mode (Ctrl+Shift+E) makes them draggable. Ctrl+Shift+Q closes the overlay.
$script:through = $true
$script:editing = $false     # edit mode (Ctrl+Shift+E)
$script:hwnd = [IntPtr]::Zero
$GWL_EXSTYLE = -20; $WS_EX_TRANSPARENT = 0x20; $WS_EX_TOOLWINDOW = 0x80; $WS_EX_NOACTIVATE = 0x08000000

$script:phwnd = [IntPtr]::Zero
$script:phwnd2 = [IntPtr]::Zero
$script:bhwnd = [IntPtr]::Zero
function Apply-Through {
    $on = -not $script:editing
    if ($on -eq $script:through) { return }
    $script:through = $on
    foreach ($h in @($script:hwnd, $script:phwnd, $script:phwnd2, $script:bhwnd)) {
        if ($h -eq [IntPtr]::Zero) { continue }
        $ex = [MeterWin.Native]::GetWindowLong($h, $GWL_EXSTYLE)
        if ($on) { $ex = $ex -bor $WS_EX_TRANSPARENT } else { $ex = $ex -band (-bnot $WS_EX_TRANSPARENT) }
        [void][MeterWin.Native]::SetWindowLong($h, $GWL_EXSTYLE, $ex)
    }
}

$win.Add_SourceInitialized({
    $script:hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($win)).Handle
    $ex = [MeterWin.Native]::GetWindowLong($script:hwnd, $GWL_EXSTYLE)
    if ($script:through) { $ex = $ex -bor $WS_EX_TRANSPARENT }
    [void][MeterWin.Native]::SetWindowLong($script:hwnd, $GWL_EXSTYLE, ($ex -bor $WS_EX_NOACTIVATE -bor $WS_EX_TOOLWINDOW))
})
$bwin.Add_SourceInitialized({
    $script:bhwnd = (New-Object System.Windows.Interop.WindowInteropHelper($bwin)).Handle
    $ex = [MeterWin.Native]::GetWindowLong($script:bhwnd, $GWL_EXSTYLE)
    if ($script:through) { $ex = $ex -bor $WS_EX_TRANSPARENT }
    [void][MeterWin.Native]::SetWindowLong($script:bhwnd, $GWL_EXSTYLE, ($ex -bor $WS_EX_NOACTIVATE -bor $WS_EX_TOOLWINDOW))
})
$pwin.Add_SourceInitialized({
    $script:phwnd = (New-Object System.Windows.Interop.WindowInteropHelper($pwin)).Handle
    $ex = [MeterWin.Native]::GetWindowLong($script:phwnd, $GWL_EXSTYLE)
    if ($script:through) { $ex = $ex -bor $WS_EX_TRANSPARENT }
    [void][MeterWin.Native]::SetWindowLong($script:phwnd, $GWL_EXSTYLE, ($ex -bor $WS_EX_NOACTIVATE -bor $WS_EX_TOOLWINDOW))
})
$pwin2.Add_SourceInitialized({
    $script:phwnd2 = (New-Object System.Windows.Interop.WindowInteropHelper($pwin2)).Handle
    $ex = [MeterWin.Native]::GetWindowLong($script:phwnd2, $GWL_EXSTYLE)
    if ($script:through) { $ex = $ex -bor $WS_EX_TRANSPARENT }
    [void][MeterWin.Native]::SetWindowLong($script:phwnd2, $GWL_EXSTYLE, ($ex -bor $WS_EX_NOACTIVATE -bor $WS_EX_TOOLWINDOW))
})

$script:gameCheck = 0; $script:editCheck = 0; $script:scrErr = $false
$script:pKeyWas = $false
$script:oKeyWas = $false
$script:eKeyWas = $false
$script:numWas = @{}
$keyTimer = New-Object System.Windows.Threading.DispatcherTimer
$keyTimer.Interval = [TimeSpan]::FromMilliseconds(80)
$keyTimer.Add_Tick({
    $both = ([MeterWin.Native]::GetAsyncKeyState(0x11) -band 0x8000) -and
            ([MeterWin.Native]::GetAsyncKeyState(0x10) -band 0x8000)
    $q = $both -and ([MeterWin.Native]::GetAsyncKeyState(0x51) -band 0x8000)
    $ek = $both -and ([MeterWin.Native]::GetAsyncKeyState(0x45) -band 0x8000)       # E = edit mode
    if ($ek -and -not $script:eKeyWas) { try { Set-Edit (-not $script:editing) } catch { Write-Debug-Line ("edit mode error: " + $_.Exception.Message) } }
    $script:eKeyWas = [bool]$ek
    if ($q) { $win.Close(); return }
    if ((++$script:editCheck % 3) -eq 0) { try { Edit-FromPage } catch { Write-Debug-Line ("edit mode error: " + $_.Exception.Message) } }
    if (($script:editCheck % 12) -eq 0) { try { Follow-Game } catch { if (-not $script:scrErr) { $script:scrErr = $true; Write-Debug-Line ("monitor error: " + $_.Exception.Message) } } }
    # close with the game
    if (-not $script:game -and (++$script:gameCheck % 25) -eq 0) {
        # only a game with a window counts (the local server copies have none and can outlive the game)
        $any = $null; try { $any = @(Get-Process -Name 'Dauntless-Win64-Shipping' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }) } catch {}
        if ($any -and $any.Count -eq 0) { $any = $null }
        if ($any) { $script:gameSeen = $true }
        elseif ($script:gameSeen) { Write-Debug-Line "no game running any more, overlay closing"; $win.Close(); return }
    }
    if ($script:game -and (++$script:gameCheck % 25) -eq 0) {
        # ask by process id (HasExited can be refused, which closed the overlay right away)
        $gone = $false
        $gp = $null
        try { $gp = Get-Process -Id $GamePid -ErrorAction SilentlyContinue } catch {}
        $gone = $null -eq $gp
        if ($gone) { Write-Debug-Line "game (pid $GamePid) closed, overlay closing"; $win.Close(); return }
        # a game that is shutting down (or hangs on exit) has no window any more: close 6 s after it went
        $hasWin = $true; try { $hasWin = $gp.MainWindowHandle -ne [IntPtr]::Zero } catch {}
        if ($hasWin) { $script:winSeen = $true; $script:noWinSince = $null }
        elseif ($script:winSeen) {
            if (-not $script:noWinSince) { $script:noWinSince = [datetime]::UtcNow }
            elseif (([datetime]::UtcNow - $script:noWinSince).TotalSeconds -ge 6) { Write-Debug-Line "game (pid $GamePid) has no window any more (closing), overlay closing"; $win.Close(); return }
        }
    }
    # your game's copy of the mod writes its file 4x a second while a Slayer is about (menus and
    # loading screens pause it); 30 s without it and a game window that does not answer = stuck
    if ((++$script:writeCheck % 25) -eq 0 -and $script:lastClientUtc -and ([datetime]::UtcNow - $script:lastClientUtc).TotalSeconds -gt 30) {
        $stuck = $true
        if ($script:game) { try { $sp = Get-Process -Id $GamePid -ErrorAction SilentlyContinue; if ($sp -and $sp.MainWindowHandle -ne [IntPtr]::Zero -and $sp.Responding) { $stuck = $false } } catch {} }
        if ($stuck) { Write-Debug-Line "your game's copy of the mod stopped writing 30 s ago and the game does not answer, overlay closing"; $win.Close(); return }
    }
    $pk = $both -and ([MeterWin.Native]::GetAsyncKeyState(0x50) -band 0x8000)
    if ($pk -and -not $script:pKeyWas -and $script:partsMode -eq 'trial') {
        $script:editParts = -not $script:editParts
        try { Refresh } catch {}
    }
    $script:pKeyWas = [bool]$pk
    $ok = $both -and ([MeterWin.Native]::GetAsyncKeyState(0x4F) -band 0x8000)       # O = settings
    # the settings are clickable, so they open in edit mode only (Ctrl+Shift+O turns it on)
    if ($ok -and -not $script:oKeyWas) { try { if (-not $script:editing) { Set-Edit $true }; Open-Settings } catch { Write-Debug-Line ("settings window error: " + $_.Exception.Message) } }
    $script:oKeyWas = [bool]$ok
    # 1-9 and 0 (= 10) pick a part directly; Up / Down move the cursor and Enter switches that part,
    # so Behemoths with more than 10 parts work too
    foreach ($nav in @(@{ vk = 0x26; d = -1 }, @{ vk = 0x28; d = 1 }, @{ vk = 0x0D; d = 0 })) {
        $down = $both -and ([MeterWin.Native]::GetAsyncKeyState($nav.vk) -band 0x8000)
        if ($down -and -not $script:numWas[100 + $nav.vk] -and $script:editParts) {
            $n = @($script:partNamesNow).Count
            if ($nav.d -eq 0) { Toggle-Part ($script:editCursor + 1) }
            elseif ($n -gt 0) { $script:editCursor = ($script:editCursor + $nav.d + $n) % $n; try { Refresh } catch {} }
        }
        $script:numWas[100 + $nav.vk] = [bool]$down
    }
    for ($k = 0; $k -le 9; $k++) {
        $down = $both -and ([MeterWin.Native]::GetAsyncKeyState(0x30 + $k) -band 0x8000)
        $idx = $k; if ($k -eq 0) { $idx = 10 }
        if ($down -and -not $script:numWas[$k] -and $script:editParts) { $script:editCursor = $idx - 1; Toggle-Part $idx }
        $script:numWas[$k] = [bool]$down
    }
})
$keyTimer.Start()

# --- number formatting: 1.5k, 2k, 1.1m (DPS: 1.51k)
function Fmt-Short($n, $dec, $fmt) {
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $n = [double]$n
    if ([math]::Round($n) -lt 1000) { return ([math]::Round($n)).ToString('0', $inv) }
    $suffix = 'k'
    $v = $n / 1000
    if ($n -ge 1000000 -or [math]::Round($v, $dec) -ge 1000) { $suffix = 'm'; $v = $n / 1000000 }
    return $v.ToString($fmt, $inv) + $suffix
}

function Write-Debug-Line([string]$text) {
    try { Add-Content -Path $DebugFile -Value ((Get-Date).ToString('HH:mm:ss') + ' ' + $text) } catch {}
}
# trials and gauntlets: the windows come up together (see Refresh)
$script:gateOpen = $false; $script:gateSince = $null
function Close-Gate { $script:gateOpen = $false; $script:gateSince = $null }

# --- state shared by the two timers
$script:fightKey = ''        # id + fight number of the fight on screen
$script:mode = 'idle'        # idle / running / ended
$script:perBeh = $false      # hunting grounds, per Behemoth fight (DPS time)
$script:behKey = ''
$script:fMode = 'idle'; $script:fFrozen = 0.0; $script:fAnchorEl = 0.0; $script:fAnchorUtc = [datetime]::UtcNow
$script:anchorEl = 0.0       # mod's elapsed at the moment it wrote the file...
$script:anchorUtc = [datetime]::MinValue   # ...and that moment (file write time)
$script:frozen = 0.0
$script:lastShown = 0.0
$script:fileAge = 0.0
$script:waiting = $false

# --- reads meter.json without blocking the mod; returns $null if it can't be read right now.
#     Also returns the file's write time, checked before and after reading so it belongs to this content.
function Read-Meter([string]$Path) {
    try {
        $t1 = [System.IO.File]::GetLastWriteTimeUtc($Path)
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open,
            [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
        try {
            $sr = New-Object System.IO.StreamReader($fs)
            $text = $sr.ReadToEnd()
        } finally { $fs.Dispose() }
        $t2 = [System.IO.File]::GetLastWriteTimeUtc($Path)
        if ($t1 -ne $t2) { return $null }      # written while we read: try next tick
        if (-not $text) { return $null }
        $d = $text | ConvertFrom-Json
        return @{ d = $d; utc = $t2 }
    } catch { return $null }
}

# --- slow timer (every 0.25 s): read the file and update the numbers.
# Several copies of the mod can be alive and count the same hits. Keep the latest reading of
# every copy and show the best one: most hits, and on a tie the most recently written.
$script:copies = @{}         # id -> @{ d = data; utc = write time; seen = when we read it }
$script:modeName = ''
$script:placeName = ''
$script:exact = $false
$script:runtime = 0.0
# settings window (Ctrl+Shift+O, or right-click the meter): each window on or off per game mode,
# and the meter's timer line on its own. Saved in data\overlay-settings.txt as show-<window>-<mode> (0 = off).
$ShowModes = @(@{ m = 'hunting'; h = 'Hunts' }, @{ m = 'escalation'; h = 'Escalations' }, @{ m = 'gauntlet'; h = 'Gauntlet' }, @{ m = 'trial'; h = 'Trials' },
    @{ m = 'vitality'; h = 'Gauntlet with Vitality' })
# each mode's own list, with the base columns asked for per mode on and the rest off:
#   Hunts, Escalations, Gauntlet, Trials:  Name (x%) - DPS - Core - Max
#   Gauntlet with Vitality:                Name (x%) - P-DPS - Part - Max - Breaks
# (part list and health bar in every mode)
function Get-ShowWhat([string]$m) {
    $list = @(@{ head = 'Windows' }, @{ w = 'meter'; h = 'Damage meter' }, @{ w = 'parts'; h = 'Part list' }, @{ w = 'boss'; h = 'Health bar' },
        @{ head = 'In the damage meter' }, @{ w = 'timer'; h = 'Timer' })
    $cols = Get-ColItems $m
    $order = Get-ColOrder $m
    $list += @{ head = 'Per second' }
    foreach ($k in $order) { if ($cols[$k] -and $cols[$k].g -eq 'rate') { $list += $cols[$k] } }
    $list += @{ head = 'Damage & stats' }
    foreach ($k in $order) { if ($cols[$k] -and $cols[$k].g -eq 'stat') { $list += $cols[$k] } }
    return $list
}
# the meter's columns of a mode (key = col-<key> setting): label, short name, group, starts on or off
function Get-ColItems([string]$m) {
    $c = @{}
    if ($m -eq 'vitality') {
        $c['dps'] = @{ h = 'Part damage per second'; ab = 'P-DPS' }; $c['pdps'] = @{ h = 'Core damage per second'; ab = 'DPS'; def = $false }
        $c['core'] = @{ h = 'Part damage'; ab = 'Part' }; $c['part'] = @{ h = 'Core damage'; ab = 'Core'; def = $false }
        $c['breaks'] = @{ h = 'Part breaks'; ab = 'Breaks' }
    } else {
        $c['dps'] = @{ h = 'Core damage per second'; ab = 'DPS' }; $c['pdps'] = @{ h = 'Part damage per second'; ab = 'P-DPS'; def = $false }
        $c['core'] = @{ h = 'Core damage'; ab = 'Core' }; $c['part'] = @{ h = 'Part damage'; ab = 'Prt'; def = $false }
    }
    $c['sps'] = @{ h = 'Stagger damage per second'; ab = 'S-DPS'; def = $false }
    $c['wps'] = @{ h = 'Wound damage per second'; ab = 'W-DPS'; def = $false }
    $c['stagger'] = @{ h = 'Stagger damage'; ab = 'Stg'; def = $false }
    $c['wound'] = @{ h = 'Wound damage'; ab = 'Wnd'; def = $false }
    $c['max'] = @{ h = 'Biggest hit'; ab = 'Max' }
    $c['crit'] = @{ h = 'Average crit %'; ab = 'Crit %'; def = $false }
    foreach ($k in @($c.Keys)) {
        $c[$k].w = 'col-' + $k; $c[$k].key = $k
        $c[$k].g = 'stat'; if ($RateKeys -contains $k) { $c[$k].g = 'rate' }
    }
    return $c
}
# each mode's column order (left to right), saved as order-<mode>, in any order (dragged in the settings)
$RateKeys = @('dps', 'pdps', 'sps', 'wps')
$DefaultOrder = @('dps', 'pdps', 'sps', 'wps', 'core', 'stagger', 'part', 'wound', 'max', 'breaks', 'crit')
function Get-ColOrder([string]$m) {
    if ($m -eq 'hunt') { $m = 'hunting' }
    $saved = @(); $v = Get-Setting ('order-' + $m)
    if ($v) { $saved = @($v -split ',' | Where-Object { $DefaultOrder -contains $_ }) }
    foreach ($k in $DefaultOrder) { if ($saved -notcontains $k) { $saved += $k } }
    return @($saved)
}
# puts the meter's columns where this mode's order says (only when it changed)
$script:colOrderKey = ''
function Apply-ColOrder([string]$m) {
    $o = Get-ColOrder $m
    $k = $o -join ','
    if ($k -eq $script:colOrderKey) { return }
    $script:colOrderKey = $k
    $pos = @(0) * $NCol
    for ($i = 0; $i -lt $o.Count; $i++) { $c = [array]::IndexOf($ColKeys, $o[$i]); if ($c -gt 0) { $pos[$c] = $i + 1 } }
    $script:ColPos = $pos
    foreach ($ck in @($Cells.Keys)) {
        $c = [int]($ck.Split(',')[1])
        [System.Windows.Controls.Grid]::SetColumn($Cells[$ck], $pos[$c])
    }
}
# which settings page a fight uses: a gauntlet with Vitality has its own
function Set-Mode($d) {
    $m = [string]$d.mode
    if ($m -eq 'gauntlet' -and $d.vitality) { return 'vitality' }
    return $m
}
function Show-On([string]$what, [string]$mode, [bool]$def = $true) {
    if ($mode -eq 'hunt') { $mode = 'hunting' }
    $v = Get-Setting ('show-' + $what + '-' + $mode)
    if ($null -eq $v) { return $def }
    return ($v -ne '0')
}
$script:setWin = $null
# first pick a game mode (four big tiles), then that mode's own short list of switches
function New-SetText([string]$s0, [string]$col, [double]$size, [bool]$bold) {
    $t = New-Object System.Windows.Controls.TextBlock
    $t.Text = $s0; $t.Foreground = $conv.ConvertFromString($col); $t.VerticalAlignment = 'Center'
    if ($size -gt 0) { $t.FontSize = $size }
    if ($bold) { $t.FontWeight = 'SemiBold' }
    return $t
}
function New-SetTile([string]$label, $tag, [double]$w, [double]$h, [double]$size) {
    $b = New-Object System.Windows.Controls.Border
    $b.Width = $w; $b.Height = $h; $b.Margin = New-Object System.Windows.Thickness 6
    $b.CornerRadius = New-Object System.Windows.CornerRadius 6
    $b.Background = $conv.ConvertFromString('#2A313B')
    $b.BorderBrush = $conv.ConvertFromString('#3A424D'); $b.BorderThickness = New-Object System.Windows.Thickness 1
    $b.Cursor = [System.Windows.Input.Cursors]::Hand
    $t = New-SetText $label '#E6EDF3' $size $true
    $t.HorizontalAlignment = 'Center'
    $b.Child = $t
    $b.Tag = $tag
    $b.Add_MouseEnter({ param($s2, $e2) $s2.Background = $conv.ConvertFromString('#36404C') })
    $b.Add_MouseLeave({ param($s2, $e2) $s2.Background = $conv.ConvertFromString('#2A313B') })
    return $b
}
function Show-SetPicker {
    $sw = $script:setWin; if (-not $sw) { return }
    $script:orderList = $null
    $sp = New-Object System.Windows.Controls.StackPanel
    $sp.Margin = New-Object System.Windows.Thickness 18, 14, 18, 16
    $t = New-SetText 'Choose a game mode' '#99CCFF' 15 $true
    $t.Margin = New-Object System.Windows.Thickness 6, 0, 0, 8
    [void]$sp.Children.Add($t)
    $g = New-Object System.Windows.Controls.Primitives.UniformGrid
    $g.Columns = 2; $g.Rows = 2
    foreach ($m in @('hunting', 'trial', 'escalation', 'gauntlet')) {
        $h = ($ShowModes | Where-Object { $_.m -eq $m }).h
        $tile = New-SetTile $h $m 170 80 18
        $tile.Add_MouseLeftButtonUp({ param($s2, $e2) try { Show-SetMode ([string]$s2.Tag) } catch { Write-Debug-Line ("settings page error: " + $_.Exception.Message + " @ line " + $_.InvocationInfo.ScriptLineNumber) } })
        [void]$g.Children.Add($tile)
    }
    [void]$sp.Children.Add($g)
    $vt = New-SetTile 'Gauntlet with Vitality' 'vitality' 352 50 15
    $vt.HorizontalAlignment = 'Left'
    $vt.Add_MouseLeftButtonUp({ param($s2, $e2) try { Show-SetMode ([string]$s2.Tag) } catch { Write-Debug-Line ("settings page error: " + $_.Exception.Message) } })
    [void]$sp.Children.Add($vt)
    $ob = New-SetText 'On stream: add obs-meter.html in OBS as a Browser Source (Local file).' '#7A8590' 11 $false
    $ob.Margin = New-Object System.Windows.Thickness 6, 14, 0, 0
    [void]$sp.Children.Add($ob)
    $n = New-SetText 'Ctrl+Shift+O opens / closes this window.' '#7A8590' 11 $false
    $n.Margin = New-Object System.Windows.Thickness 6, 10, 0, 0
    [void]$sp.Children.Add($n)
    $sw.Content = $sp
}
# the order panel's helpers
$script:orderList = $null; $script:dragItem = $null; $script:dragStart = $null
function Find-ListItem($el) {
    while ($el -and -not ($el -is [System.Windows.Controls.ListBoxItem])) {
        try { $el = [System.Windows.Media.VisualTreeHelper]::GetParent($el) } catch { return $null }
    }
    return $el
}
function Fill-OrderList {
    $lb = $script:orderList; if (-not $lb) { return }
    $m = [string]$lb.Tag
    $cols = Get-ColItems $m
    $lb.Items.Clear()
    $first = New-Object System.Windows.Controls.ListBoxItem
    $first.Content = 'Name  (always first)'; $first.Foreground = $conv.ConvertFromString('#7A8590'); $first.IsEnabled = $false
    [void]$lb.Items.Add($first)
    foreach ($k in (Get-ColOrder $m)) {
        $c = $cols[$k]; if (-not $c) { continue }
        $def = $true; if ($null -ne $c.def) { $def = [bool]$c.def }
        if (-not (Show-On $c.w $m $def)) { continue }
        $it = New-Object System.Windows.Controls.ListBoxItem
        $it.Content = ([char]0x2261 + '  ' + $c.ab + '   ' + $c.h)
        $it.Tag = $k; $it.Padding = New-Object System.Windows.Thickness 4, 3, 4, 3
        $it.Cursor = [System.Windows.Input.Cursors]::SizeNS
        [void]$lb.Items.Add($it)
    }
}
# the active columns in their new order; the switched-off ones keep their places in between
function Save-ActiveOrder([string]$m, $active) {
    $full = @(Get-ColOrder $m)
    $set = @{}; foreach ($k in $active) { $set[$k] = $true }
    $i = 0; $out = @()
    foreach ($k in $full) { if ($set[$k]) { $out += $active[$i]; $i++ } else { $out += $k } }
    if ($m -eq 'hunt') { $m = 'hunting' }
    Set-Setting ('order-' + $m) ($out -join ',')
}
function Show-SetMode([string]$m) {
    $sw = $script:setWin; if (-not $sw) { return }
    $h = ($ShowModes | Where-Object { $_.m -eq $m }).h
    $sp = New-Object System.Windows.Controls.StackPanel
    $sp.Margin = New-Object System.Windows.Thickness 18, 12, 18, 16
    $sp.MinWidth = 300
    # top: back button and the mode's name
    $top = New-Object System.Windows.Controls.DockPanel
    $back = New-SetTile '<  Back' '' 80 28 12
    $back.Margin = New-Object System.Windows.Thickness 0
    $back.Add_MouseLeftButtonUp({ param($s2, $e2) try { Show-SetPicker } catch { Write-Debug-Line ("settings page error: " + $_.Exception.Message) } })
    [System.Windows.Controls.DockPanel]::SetDock($back, [System.Windows.Controls.Dock]::Left)
    [void]$top.Children.Add($back)
    $title = New-SetText $h '#E6EDF3' 18 $true
    $title.Margin = New-Object System.Windows.Thickness 14, 0, 0, 0
    [void]$top.Children.Add($title)
    [void]$sp.Children.Add($top)
    foreach ($w in (Get-ShowWhat $m)) {
        if ($w.head) {
            $hp = New-Object System.Windows.Controls.StackPanel; $hp.Orientation = 'Horizontal'
            $hp.Margin = New-Object System.Windows.Thickness 0, 14, 0, 4
            [void]$hp.Children.Add((New-SetText $w.head '#99CCFF' 13 $true))
            if ($w.sub) { [void]$hp.Children.Add((New-SetText ('   ' + $w.sub) '#7A8590' 11 $false)) }
            [void]$sp.Children.Add($hp)
            continue
        }
        $cb = New-Object System.Windows.Controls.CheckBox
        $def = $true; if ($null -ne $w.def) { $def = [bool]$w.def }
        $cb.IsChecked = (Show-On $w.w $m $def); $cb.Tag = ('show-' + $w.w + '-' + $m)
        $cb.Margin = New-Object System.Windows.Thickness 8, 3, 0, 3
        $cb.VerticalAlignment = 'Center'
        $row = New-Object System.Windows.Controls.StackPanel; $row.Orientation = 'Horizontal'
        $l = New-SetText $w.h '#E6EDF3' 0 $false; $l.Margin = New-Object System.Windows.Thickness 6, 0, 0, 0
        [void]$row.Children.Add($l)
        if ($w.ab) { [void]$row.Children.Add((New-SetText ('  ' + $w.ab) '#7A8590' 11 $false)) }
        $cb.Content = $row
        $cb.Add_Click({
            param($s2, $e2)
            $v = '0'; if ($s2.IsChecked) { $v = '1' }
            Set-Setting ([string]$s2.Tag) $v
            Write-Debug-Line ("setting " + [string]$s2.Tag + " = " + $v)
            try { Refresh } catch {}
            try { Fill-OrderList } catch {}
        })
        [void]$sp.Children.Add($cb)
    }
    # back to this mode's base selection (removes the saved switches of this mode only)
    $rs = New-SetTile 'Reset to default' $m 140 28 12
    $rs.Margin = New-Object System.Windows.Thickness 0, 14, 0, 0
    $rs.HorizontalAlignment = 'Left'
    $rs.Add_MouseLeftButtonUp({
        param($s2, $e2)
        $mm = [string]$s2.Tag
        foreach ($k in @($script:settings.Keys)) { if (($k -like 'show-*' -and $k.EndsWith('-' + $mm)) -or $k -eq ('order-' + $mm)) { [void]$script:settings.Remove($k) } }
        [void](Save-Settings)
        Write-Debug-Line ("settings for " + $mm + " reset to default")
        try { Refresh } catch {}
        try { Show-SetMode $mm } catch {}
    })
    [void]$sp.Children.Add($rs)
    $n = New-SetText 'Changes apply right away and are saved.' '#7A8590' 11 $false
    $n.Margin = New-Object System.Windows.Thickness 0, 10, 0, 0
    [void]$sp.Children.Add($n)
    # next to it, the meter's active columns in their order: drag one up / down to move it left / right
    $side = New-Object System.Windows.Controls.StackPanel
    $side.Margin = New-Object System.Windows.Thickness 6, 54, 18, 16
    $side.Width = 210
    [void]$side.Children.Add((New-SetText 'Meter order' '#99CCFF' 13 $true))
    $hint = New-SetText 'Drag up / down. Top = left in the meter.' '#7A8590' 11 $false
    $hint.TextWrapping = 'Wrap'; $hint.Margin = New-Object System.Windows.Thickness 0, 2, 0, 8
    [void]$side.Children.Add($hint)
    $lb = New-Object System.Windows.Controls.ListBox
    $lb.Background = $conv.ConvertFromString('#262C34'); $lb.BorderBrush = $conv.ConvertFromString('#3A424D')
    $lb.Foreground = $conv.ConvertFromString('#E6EDF3'); $lb.AllowDrop = $true; $lb.Tag = $m
    $lb.Add_PreviewMouseLeftButtonDown({ param($s2, $e2) $script:dragStart = $e2.GetPosition($null); $script:dragItem = (Find-ListItem $e2.OriginalSource) })
    $lb.Add_PreviewMouseMove({
        param($s2, $e2)
        if ($e2.LeftButton -ne 'Pressed' -or -not $script:dragItem -or -not $script:dragItem.Tag) { return }
        $p0 = $e2.GetPosition($null)
        if ([math]::Abs($p0.Y - $script:dragStart.Y) -lt 4) { return }
        $it = $script:dragItem; $script:dragItem = $null
        try { [void][System.Windows.DragDrop]::DoDragDrop($it, [string]$it.Tag, [System.Windows.DragDropEffects]::Move) } catch {}
    })
    $lb.Add_Drop({
        param($s2, $e2)
        try {
            $key = [string]$e2.Data.GetData([string])
            $target = Find-ListItem $e2.OriginalSource
            $active = @(); foreach ($x in $s2.Items) { if ($x.Tag) { $active += [string]$x.Tag } }
            $to = $active.Count - 1
            if ($target -and $target.Tag) { $to = [array]::IndexOf($active, [string]$target.Tag) }
            elseif ($target) { $to = 0 }                      # dropped on "Name": first
            $active = @($active | Where-Object { $_ -ne $key })
            if ($to -lt 0) { $to = 0 }; if ($to -gt $active.Count) { $to = $active.Count }
            $new = @(); for ($i = 0; $i -lt $active.Count; $i++) { if ($i -eq $to) { $new += $key }; $new += $active[$i] }
            if ($to -ge $active.Count) { $new += $key }
            Save-ActiveOrder ([string]$s2.Tag) $new
            Fill-OrderList
            Refresh
        } catch { Write-Debug-Line ("order error: " + $_.Exception.Message) }
    })
    [void]$side.Children.Add($lb)
    $script:orderList = $lb
    Fill-OrderList
    $both = New-Object System.Windows.Controls.StackPanel; $both.Orientation = 'Horizontal'
    [void]$both.Children.Add($sp)
    $sep = New-Object System.Windows.Controls.Border; $sep.Width = 1; $sep.Margin = New-Object System.Windows.Thickness 0, 54, 12, 16
    $sep.Background = $conv.ConvertFromString('#3A424D')
    [void]$both.Children.Add($sep)
    [void]$both.Children.Add($side)
    $sw.Content = $both
}
function Open-Settings {
    if ($script:setWin -and $script:setWin.IsVisible) { $script:setWin.Close(); $script:setWin = $null; return }
    $sw = New-Object System.Windows.Window
    $sw.Title = 'Smart Fight Overlay - settings'
    $sw.SizeToContent = 'WidthAndHeight'; $sw.ResizeMode = 'NoResize'; $sw.Topmost = $true
    $sw.WindowStartupLocation = 'Manual'
    # in the middle of the game's monitor, also when its size changes
    $sw.Add_SizeChanged({ param($s2, $e2) $s = $script:scr; $s2.Left = $s.l + [math]::Max(0, ($s.w - $s2.ActualWidth) / 2); $s2.Top = $s.t + [math]::Max(0, ($s.h - $s2.ActualHeight) / 2) })
    $sw.Background = $conv.ConvertFromString('#1E2228')
    $sw.Add_Closed({ $script:setWin = $null })
    try { $script:setWin = $sw; Show-SetPicker }
    catch { $script:setWin = $null; Write-Debug-Line ("settings window error: " + $_.Exception.Message + " @ line " + $_.InvocationInfo.ScriptLineNumber); return }
    $sw.Show(); [void]$sw.Activate()
}
# edit mode: all three windows stay on screen (with stand-in content where there is nothing to show yet)
function Hide-Win($w) { if (-not $script:editing -and $w.IsVisible) { $w.Hide() } }
$PartsPlaceholder = @(@{ t = @('Part list', '', '', ''); c = @('#99CCFF', '#99CCFF', '#99CCFF', '#99CCFF') })
$PartsPlaceholder2 = @(@{ t = @('Part list 2 (second Behemoth)', '', '', ''); c = @('#99CCFF', '#99CCFF', '#99CCFF', '#99CCFF') })
$script:inMap = $false; $script:bossReal = $false
function Refresh {
    $script:inMap = $false; $script:bossReal = $false
    Refresh-Data
    if (-not $script:editing) { return }
    if (-not $script:inMap) {
        if (-not $script:posMode) { Use-ModePositions 'hunting' }
        Set-Lines $PartsState $PartsPlaceholder
        Set-Lines $PartsState2 $PartsPlaceholder2
    }
    if (-not $script:bossReal) { Set-Text $BossText 'Health bar'; if ($BossFill.Width -ne 316) { $BossFill.Width = 316 } }
    foreach ($w in @($win, $pwin, $pwin2, $bwin)) { if (-not $w.IsVisible) { $w.Show() } }
    if ($script:posMode -eq 'trial' -and $pwin2.IsVisible) { $pwin2.Hide() }      # trials have one Behemoth
    Update-EditPanel
}
function Refresh-Data {
    $nowUtc = [datetime]::UtcNow
    $files = @()
    try { $files += [System.IO.Directory]::GetFiles($MeterDir, 'meter-*.json') } catch {}
    foreach ($f in $files) {
        $age = ($nowUtc - [System.IO.File]::GetLastWriteTimeUtc($f)).TotalSeconds
        if ($age -gt 30) { try { [System.IO.File]::Delete($f) } catch {}; continue }    # that copy is gone (30 s, was 10 min)
        if ($age -gt 2) { continue }                                                     # that copy stopped writing
        $r = Read-Meter $f
        if ($r) { $script:copies[[string]$r.d.inst] = @{ d = $r.d; utc = $r.utc; seen = $nowUtc } }
    }

    # rank: a copy with a running/finished fight first, then your game (client) over a
    # local server, then more hits, then the most recent write
    $best = $null; $bestRank = $null; $live = 0; $mine = $null
    foreach ($c in @($script:copies.Values)) {
        if (($nowUtc - $c.seen).TotalSeconds -gt 2) { continue }      # copy stopped writing
        $live++
        if ($c.d.role -eq 'client') { $mine = $c; $script:lastClientUtc = $c.utc }
        $rank = @(
            [int]([bool]$c.d.started -or $c.d.hits -gt 0),
            [int]($c.d.role -eq 'client'),
            [int]$c.d.hits,
            $c.utc.Ticks)
        $better = $false
        if (-not $best) { $better = $true }
        else {
            for ($i = 0; $i -lt 4; $i++) {
                if ($rank[$i] -gt $bestRank[$i]) { $better = $true; break }
                if ($rank[$i] -lt $bestRank[$i]) { break }
            }
        }
        if ($better) { $best = $c; $bestRank = $rank }
    }
    if (-not $best) {
        $script:waiting = $true
        Set-Text $TimeText 'Waiting for the game...'
        Hide-Win $win
        Hide-Win $pwin
        Hide-Win $pwin2
        Hide-Win $bwin
        Close-Gate
        return
    }
    $script:waiting = $false
    $d = $best.d
    # nothing on screen in Ramsgate or while you leave a map (your own game's copy says where you are),
    # nor when the best copy's result is from another map than the one you are on
    $here = $null
    if ($mine -and $null -ne $mine.d.here) { $here = [string]$mine.d.here }
    elseif ($null -ne $d.here) { $here = [string]$d.here }
    # and nothing before you have control (the airship / intro scene is over)
    $ctl = $null
    if ($mine -and $null -ne $mine.d.control) { $ctl = [bool]$mine.d.control }
    elseif ($null -ne $d.control) { $ctl = [bool]$d.control }
    # trials: the part list and health bar already show on the platform, before the trial starts (the meter waits)
    $trialEarly = ($ctl -eq $false -and $d.mode -eq 'trial' -and $here -eq 'trial')
    if (($here -and ($here -eq 'away' -or $here -eq 'hub' -or ($null -ne $d.here -and [string]$d.here -ne [string]$d.mode))) -or ($ctl -eq $false -and -not $trialEarly)) {
        Hide-Win $win
        Hide-Win $pwin
        Hide-Win $pwin2
        Hide-Win $bwin
        Close-Gate
        if ($script:editParts) { $script:editParts = $false }
        return
    }
    $script:inMap = $true
    Use-ModePositions ([string]$d.mode)           # this mode's saved window positions
    # trials and gauntlets: the three windows come up together, once the Behemoth's health is known
    # (at most 10 s after you get control, so nothing can stay away for good)
    $myCopy = $mine
    $bossNow = $d.boss
    if (-not ($bossNow -and [double]$bossNow.max -gt 0) -and $myCopy -and $myCopy.d.boss) { $bossNow = $myCopy.d.boss }
    $hasBoss = [bool]($bossNow -and [double]$bossNow.max -gt 0)
    if (-not $script:gateSince) { $script:gateSince = $nowUtc }
    if (-not $script:gateOpen) {
        $waited = ($nowUtc - $script:gateSince).TotalSeconds
        $why = $null
        if ($d.mode -ne 'trial' -and $d.mode -ne 'gauntlet') { $why = 'you have control' }
        elseif ($hasBoss) { $why = 'the Behemoth is known' }
        elseif ($waited -ge 10) { $why = 'no Behemoth after 10 s' }
        if (-not $why) {
            Hide-Win $win
            Hide-Win $pwin
        Hide-Win $pwin2
            Hide-Win $bwin
            return
        }
        $script:gateOpen = $true
    }
    $script:fileAge = ($nowUtc - $best.utc).TotalSeconds

    # a different fight number or start moment means a new fight: start the clock over
    $fk = "$($d.fight)@$($d.t0)"
    if ($fk -ne $script:fightKey) {
        $script:fightKey = $fk
        $script:lastShown = 0.0
        $script:mode = 'idle'
    }
    $script:modeName = [string]$d.mode
    $script:placeName = [string]$d.place
    $script:exact = [bool]$d.exact
    $script:runtime = [double]$d.runtime

    # the meter shows once the hunt has started (after the airship flight / trial countdown),
    # stays up with the result after the fight until you leave the map
    # the timer line can be switched off per game mode (Ctrl+Shift+O)
    $sm = Set-Mode $d
    $tv = 'Visible'; if (-not (Show-On 'timer' $sm)) { $tv = 'Collapsed' }
    if ($TimeText.Visibility -ne $tv) { $TimeText.Visibility = $tv }
    if (($d.started -or $ctl) -and -not $trialEarly -and $d.mode -ne 'hub' -and (Show-On 'meter' $sm)) { if (-not $win.IsVisible) { $win.Show() } }
    else { Hide-Win $win }

    # hunting grounds: the meter's DPS counts the current Behemoth fight, the clock the whole hunt
    $script:perBeh = [bool]$d.perbeh
    if ($script:perBeh) {
        $bk = "$($d.fight)/$($d.bf)"
        if ($bk -ne $script:behKey) { $script:behKey = $bk; Write-Debug-Line "Behemoth fight $($d.bf) on $($d.place) (meter from zero)" }
        if (-not $d.fstarted) { $script:fMode = 'idle' }
        elseif ($d.fended) { $script:fMode = 'ended'; $script:fFrozen = [double]$d.fel }
        else { $script:fMode = 'running'; $script:fAnchorEl = [double]$d.fel; $script:fAnchorUtc = $best.utc }
    }
    $el = [double]$d.elapsed
    if (-not $d.started) {
        $script:mode = 'idle'
    }
    elseif ($d.ended) {
        if ($script:mode -ne 'ended') { Write-Debug-Line "fight $fk ($($d.mode), $($d.role)) frozen at $([math]::Round($el, 2))s" }
        $script:mode = 'ended'
        $script:frozen = $el
    }
    else {
        # exact: the mod measured $el right when it wrote the file
        if ($script:mode -ne 'running') { Write-Debug-Line "fight $fk ($($d.mode), $($d.role)) running, mod elapsed $([math]::Round($el, 2))s" }
        $script:mode = 'running'
        $script:anchorEl = $el
        $script:anchorUtc = $best.utc
    }

    # layout: a gauntlet with a Vitality modifier shows Part and Part Breaks, everything else Core
    $layout = 'normal'
    if ($d.mode -eq 'gauntlet' -and $d.vitality) { $layout = 'vitality' }
    $relayout = $false
    if ($layout -ne $script:layout) {
        $script:layout = $layout
        $heads = $HeadNormal; if ($layout -eq 'vitality') { $heads = $HeadVitality }
        for ($c = 0; $c -lt $NCol; $c++) { Set-Text $Cells["0,$c"] $heads[$c] }
        $relayout = $true
    }
    Apply-ColOrder $sm
    $colNow = @(); for ($c = 0; $c -lt $NCol; $c++) { if ($ColKeys[$c]) { $colNow += ((Show-On ('col-' + $ColKeys[$c]) $sm $ColDef[$c])) } else { $colNow += $true } }
    if (($colNow -join ',') -ne ($script:colOn -join ',')) { $script:colOn = $colNow; $relayout = $true }

    # every Slayer: you first (the mod sorts the list), then the others by damage.
    # A teammate who has not hit for $IdleHide seconds is hidden; the numbers are kept, so the row
    # comes back with them on the next hit. An old mod version without "players" shows just you.
    $all = @()
    if ($d.players) { $all = @($d.players) }
    $rows = @()
    $mine = $null
    foreach ($p in $all) { if ($p.me) { $mine = $p } }
    if ($mine) { $rows += $mine }
    else {
        $rows += [pscustomobject]@{ name = $d.name; core = $d.core; part = $d.part; max = $d.max; share = $null; breaks = 0 }
    }
    $idleExtra = 0.0
    if (-not $d.ended) { $idleExtra = $script:fileAge }      # running: idle was measured when the file was written
    foreach ($p in $all) {
        if ($p.me) { continue }
        # hunting grounds only: trials, gauntlets and escalations keep the whole party on screen
        if ($d.mode -eq 'hunting' -and $null -ne $p.idle -and ([double]$p.idle + $idleExtra) -gt $IdleHide) { continue }
        $rows += $p
    }
    # the share (x%) only when teammates are in the fight (2 or more Slayers listed)
    $showShare = ($all.Count -ge 2)
    $script:rowRate = @()
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    for ($i = 0; $i -lt $rows.Count; $i++) {
        $p = $rows[$i]; $r = $i + 1
        Ensure-Rows $r
        $main = [double]$p.core
        if ($layout -eq 'vitality') { $main = [double]$p.part }
        $alt = [double]$p.part; if ($layout -eq 'vitality') { $alt = [double]$p.core }
        $wd0 = 0.0; if ($null -ne $p.wound) { $wd0 = [double]$p.wound }
        $script:rowRate += ,@{ 1 = $main; 9 = $alt; 10 = [double]$p.stagger; 11 = $wd0 }
        $name = [string]$p.name
        if ($showShare -and $null -ne $p.share) { $name += ' (' + ([double]$p.share).ToString('0.0', $inv) + '%)' }
        Set-Text $Cells["$r,0"] $name
        Set-Text $Cells["$r,2"] (Fmt-Short $main 1 '0.#')
        Set-Text $Cells["$r,3"] (Fmt-Short $p.max 1 '0.#')
        $br = 0; if ($null -ne $p.breaks) { $br = [int]$p.breaks }
        Set-Text $Cells["$r,4"] ([string]$br)
        if ($script:colOn[5]) { Set-Text $Cells["$r,5"] (Fmt-Short $p.stagger 1 '0.#') }
        if ($script:colOn[6]) {
            $other = [double]$p.part; if ($layout -eq 'vitality') { $other = [double]$p.core }
            Set-Text $Cells["$r,6"] (Fmt-Short $other 1 '0.#')
        }
        if ($script:colOn[7]) { $wd = 0.0; if ($null -ne $p.wound) { $wd = [double]$p.wound }; Set-Text $Cells["$r,7"] (Fmt-Short $wd 1 '0.#') }
        if ($script:colOn[8]) {
            $cp = '-'
            if ($null -ne $p.hits -and [double]$p.hits -gt 0) { $cp = (100.0 * [double]$p.crits / [double]$p.hits).ToString('0.0', $inv) + '%' }
            Set-Text $Cells["$r,8"] $cp
        }
    }
    # parts (Vitality gauntlets, own window) and kills (all gauntlets, below the table)
    $grey = '#9AA8B6'
    $plines = @(); $plines2 = @()
    $script:partBehNow2 = ''; $script:partNamesNow2 = @()
    $script:partsMode = [string]$d.mode
    $live = @(); if ($d.parts) { $live = @($d.parts) } elseif ($mine -and $mine.d.parts) { $live = @($mine.d.parts) }   # only your game's copy reads the parts
    if ($d.mode -eq 'trial') {
        # trials: the live parts, or (on the platform, before the Behemoth is near) the last trial's parts,
        # so you can choose before the fight. Hidden parts are saved per Behemoth: retries keep them.
        if ($live.Count -gt 0) {
            $beh = [string]$live[0].beh
            $names = @(); foreach ($pt in $live) { if ($names -notcontains [string]$pt.name) { $names += [string]$pt.name } }
            $names = Sort-PartNames $names
            Save-LastTrial $beh $names
        } else { $beh = $script:lastTrialBeh; $names = Sort-PartNames $script:lastTrialNames }
        $script:partBehNow = $beh; $script:partNamesNow = $names
        if ($beh -and $names.Count -gt 0) {
            $byName = @{}; foreach ($pt in $live) { $byName[[string]$pt.name] = $pt }
            if ($script:editParts) {
                $plines += @{ t = @($beh, 'Ctrl+Shift+Up/Down, Enter', '', ''); c = @('#99CCFF', $grey, $grey, $grey) }
                if ($script:editCursor -ge $names.Count) { $script:editCursor = 0 }
            } else {
                $plines += @{ t = @($beh, 'Part HP', '', ''); c = @($grey, $grey, $grey, $grey) }
            }
            $i = 0
            foreach ($nm in $names) {
                $i++
                $hid = Is-Hidden ($beh + '|' + $nm)
                if ($script:editParts) {
                    $num = "$i. "                       # 10., 11., ... (Ctrl+Shift+0 still switches part 10)
                    $mark = '  '; if ($i - 1 -eq $script:editCursor) { $mark = '> ' }
                    $label = $mark + $num + $nm
                    $nc = '#FFFFFF'; if ($hid) { $nc = '#7A8590' }
                    if ($i - 1 -eq $script:editCursor) { $nc = '#99CCFF' }
                    if ($hid) { $plines += @{ t = @($label, 'hidden', '', ''); c = @($nc, '#7A8590', $grey, $grey) } }
                    else { $plines += @{ t = @($label, 'shown', '', ''); c = @($nc, '#55DD66', $grey, $grey) } }
                    continue
                }
                if ($hid) { continue }
                $plines += (Part-Line $nm $byName[$nm])
            }
            if ($script:editParts) { $plines += @{ t = @('Ctrl+Shift+P: done', '', '', ''); c = @($grey, $grey, $grey, $grey) } }
            elseif ($plines.Count -eq 1) { $plines += @{ t = @('  all hidden', 'Ctrl+Shift+P', '', ''); c = @($grey, $grey, $grey, $grey) } }
        }
    } else {
        $script:partNamesNow = @(); $script:partBehNow = ''
        if ($script:editParts) { $script:editParts = $false }
        # right-click the part list to hide parts here too (the first Behemoth listed)
        if ($d.mode -ne 'hub' -and $live.Count -gt 0) {
            $mb = [string]$live[0].beh
            $mn = @(); foreach ($pt in $live) { if ([string]$pt.beh -eq $mb -and $mn -notcontains [string]$pt.name) { $mn += [string]$pt.name } }
            $script:partBehNow = $mb; $script:partNamesNow = Sort-PartNames $mn
        }
        if ($d.mode -ne 'hub' -and $live.Count -gt 0) {        # gauntlets, hunting grounds, escalations: every part
            # one list per Behemoth: the first in the part list, a second one (and any more) in the second list
            $j = 0
            $behOrder = @{}; foreach ($pt in $live) { if (-not $behOrder.ContainsKey([string]$pt.beh)) { $behOrder[[string]$pt.beh] = $behOrder.Count } }
            $sorted = @($live | ForEach-Object { [pscustomobject]@{ p = $_; b = $behOrder[[string]$_.beh]; r = (Part-Rank ([string]$_.name)); i = $j++ } } | Sort-Object b, r, i)
            $g1 = New-Object System.Collections.ArrayList; $g2 = New-Object System.Collections.ArrayList
            $lastBeh = $null
            foreach ($sp in $sorted) {
                $pt = $sp.p; $g = $g1; if ($sp.b -gt 0) { $g = $g2 }
                if ($pt.beh -ne $lastBeh) {
                    $lastBeh = $pt.beh
                    [void]$g.Add(@{ t = @([string]$pt.beh, 'Part HP', '', ''); c = @($grey, $grey, $grey, $grey) })
                }
                if (Is-Hidden ([string]$pt.beh + '|' + [string]$pt.name)) { continue }
                [void]$g.Add((Part-Line ([string]$pt.name) $pt))
            }
            # every part hidden: keep the window (right-click it to bring parts back)
            foreach ($g in @($g1, $g2)) {
                if ($g.Count -eq 1) { [void]$g.Add(@{ t = @('  all hidden', 'right-click', '', ''); c = @($grey, $grey, $grey, $grey) }) }
            }
            $plines = @($g1.ToArray()); $plines2 = @($g2.ToArray())
            $behs = @($behOrder.Keys | Sort-Object { $behOrder[$_] })
            if ($behs.Count -gt 1) {
                $mb = [string]$behs[1]
                $mn = @(); foreach ($pt in $live) { if ([string]$pt.beh -eq $mb -and $mn -notcontains [string]$pt.name) { $mn += [string]$pt.name } }
                $script:partBehNow2 = $mb; $script:partNamesNow2 = Sort-PartNames $mn
            }
        }
    }
    # the Behemoth's health bar (own window): one plain color, rounded, the live health in the middle
    $b = $bossNow
    if ($d.mode -ne 'hub' -and $b -and [double]$b.max -gt 0 -and (Show-On 'boss' $sm)) {
        $frac = [math]::Max(0.0, [math]::Min(1.0, [double]$b.cur / [double]$b.max))
        $bt = ([long][double]$b.cur).ToString('N0', [System.Globalization.CultureInfo]::InvariantCulture)
        if ((Get-Setting 'boss-pct') -eq '1') { $bt += '  (' + ($frac * 100).ToString('0.#', [System.Globalization.CultureInfo]::InvariantCulture) + '%)' }
        Set-Text $BossText $bt
        $w = [math]::Round(316 * $frac, 1)
        if ([math]::Abs($BossFill.Width - $w) -gt 0.2) { $BossFill.Width = $w }
        if (-not $bwin.IsVisible) { $bwin.Show() }
        $script:bossReal = $true
    } else { Hide-Win $bwin }
    if ($plines.Count -eq 0 -and $script:editing) { $plines = $PartsPlaceholder }      # edit mode: something to place
    Set-Lines $PartsState $plines
    if ($plines.Count -gt 0 -and (Show-On 'parts' $sm)) { if (-not $pwin.IsVisible) { $pwin.Show() } }
    else { Hide-Win $pwin }
    if ($plines2.Count -eq 0 -and $script:editing -and $d.mode -ne 'trial') { $plines2 = $PartsPlaceholder2 }   # edit mode: something to place (trials have one Behemoth)
    Set-Lines $PartsState2 $plines2
    if ($plines2.Count -gt 0 -and (Show-On 'parts' $sm)) { if (-not $pwin2.IsVisible) { $pwin2.Show() } }
    else { Hide-Win $pwin2 }
    $lines = @()
    if ($d.mode -eq 'gauntlet' -and $d.kills) {
        $lines += @{ t = @('Kills', '', '', ''); c = @($grey, $grey, $grey, $grey) }
        $n = 0
        foreach ($k in @($d.kills)) {
            $n++
            # the countdown right after the kill, its +2:00 included
            $after = '...'
            if ($null -ne $k.after) { $after = Fmt-Clock $k.after }
            $lines += @{ t = @(("$n. " + $k.name), $after, '', ''); c = @('#C8D2DC', '#FFCC66', $grey, $grey) }
        }
    }
    Set-Lines $ExtraState $lines

    if ($relayout -or $rows.Count -ne $script:rowsShown) {
        $script:rowsShown = $rows.Count
        Apply-Visibility
    }
}

# --- fast timer (every 0.1 s): only the clock and the DPS, pure arithmetic
$WhiteBrush = $conv.ConvertFromString('#FFFFFF')
$StaleBrush = $conv.ConvertFromString('#808080')
function Update-Clock {
    if ($script:waiting) { return }

    $shown = 0.0
    if ($script:mode -eq 'running') {
        $shown = $script:anchorEl + ([datetime]::UtcNow - $script:anchorUtc).TotalSeconds
        # never tick backwards by a hair when a new reading comes in
        if ($shown -lt $script:lastShown -and ($script:lastShown - $shown) -lt 1) { $shown = $script:lastShown }
    }
    elseif ($script:mode -eq 'ended') { $shown = $script:frozen }
    $script:lastShown = $shown

    $t = [int][math]::Floor($shown)
    $label = 'Time'
    if ($script:placeName) { $label = $script:placeName }
    elseif ($script:modeName -eq 'trial') { $label = 'Trial' }
    if (Clock-Exact) {
        # the final time: minutes, seconds and milliseconds
        $tm = [long][math]::Round($shown * 1000)
        $ts = [long][math]::Floor($tm / 1000)
        Set-Text $TimeText ('{0} {1:00}:{2:00}.{3:000}' -f $label, [math]::Floor($ts / 60), ($ts % 60), ($tm % 1000))
    } else {
        Set-Text $TimeText ('{0} {1}:{2:00}' -f $label, [math]::Floor($t / 60), ($t % 60))
    }
    # grey clock = the mod hasn't written for 3+ seconds (game closed or frozen)
    $brush = $WhiteBrush
    if ($script:mode -eq 'running' -and ([datetime]::UtcNow - $script:anchorUtc).TotalSeconds -gt 3) { $brush = $StaleBrush }
    if ($TimeText.Foreground -ne $brush) { $TimeText.Foreground = $brush }

    $dps = 0.0
    $dpsTime = $shown
    # a finished gauntlet shows the countdown's time left: DPS uses the real run time
    if ($script:modeName -eq 'gauntlet' -and $script:exact) { $dpsTime = $script:runtime }
    if ($script:perBeh) {
        $dpsTime = 0.0
        if ($script:fMode -eq 'running') { $dpsTime = $script:fAnchorEl + ([datetime]::UtcNow - $script:fAnchorUtc).TotalSeconds }
        elseif ($script:fMode -eq 'ended') { $dpsTime = $script:fFrozen }
    }
    for ($i = 0; $i -lt $script:rowRate.Count; $i++) {
        foreach ($c in $RateCols) {
            if (-not $script:colOn[$c]) { continue }
            $dps = 0.0
            if ($dpsTime -ge 1) { $dps = [double]$script:rowRate[$i][$c] / $dpsTime }
            $box = $Cells["$($i + 1),$c"]
            if ($box) { Set-Text $box (Fmt-Short $dps 2 '0.00') }
        }
    }
}

$clockTimer = New-Object System.Windows.Threading.DispatcherTimer
$clockTimer.Interval = [TimeSpan]::FromMilliseconds(100)
$clockTimer.Add_Tick({
    try { Update-Clock }
    catch {
        $msg = "$($_.Exception.Message) @ line $($_.InvocationInfo.ScriptLineNumber)"
        if (-not $script:errSeen[$msg] -and $script:errSeen.Count -lt 30) { $script:errSeen[$msg] = $true; Write-Debug-Line "Clock error: $msg" }
    }
})

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(100)      # was 250: the health bar came late
$script:errSeen = @{}
$script:refreshAt = [datetime]::MinValue; $script:refreshSeen = 0L
# new numbers are drawn at once; with nothing new the windows are looked after four times a second, as before
function Refresh-Due {
    $now = [datetime]::UtcNow; $newest = 0L
    try { foreach ($f in [System.IO.Directory]::GetFiles($MeterDir, 'meter-*.json')) { $t = [System.IO.File]::GetLastWriteTimeUtc($f).Ticks; if ($t -gt $newest) { $newest = $t } } } catch {}
    if ($newest -eq $script:refreshSeen -and [math]::Abs(($now - $script:refreshAt).TotalMilliseconds) -lt 240) { return $false }
    $script:refreshSeen = $newest; $script:refreshAt = $now
    return $true
}
$timer.Add_Tick({
    try { if (Refresh-Due) { Refresh } }
    catch {
        # write each different error once to meter-debug.txt (errors were hidden before)
        $msg = "$($_.Exception.Message) @ line $($_.InvocationInfo.ScriptLineNumber)"
        if (-not $script:errSeen[$msg] -and $script:errSeen.Count -lt 30) { $script:errSeen[$msg] = $true; Write-Debug-Line "Refresh error: $msg" }
    }
})

# each window keeps its own position per game mode (hunting grounds, escalations, gauntlets, trials):
# <window>-pos-<mode>.txt. A mode you have not dragged in yet starts at the old shared position (or the default).
$script:posMode = ''
# the monitor the game is on, in WPF units: @{ l; t; w; h }. The windows, edit mode and the picture for OBS all go by it;
# until the game has a window it is the main monitor.
function Dip-Rect($px, [int]$i) {
    $k = 1.0
    try { $k = [MeterWin.Native]::GetSystemMetrics(0) / [System.Windows.SystemParameters]::PrimaryScreenWidth } catch {}
    if (-not ($k -gt 0)) { $k = 1.0 }
    return @{ l = $px[$i] / $k; t = $px[$i + 1] / $k; w = $px[$i + 2] / $k; h = $px[$i + 3] / $k }
}
function Main-Screen { return @{ l = 0.0; t = 0.0; w = [double][System.Windows.SystemParameters]::PrimaryScreenWidth; h = [double][System.Windows.SystemParameters]::PrimaryScreenHeight } }
$script:gameWin = [IntPtr]::Zero
function Game-Window {
    if ($script:gameWin -ne [IntPtr]::Zero -and [MeterWin.Native]::IsWindow($script:gameWin)) { return $script:gameWin }
    $script:gameWin = [IntPtr]::Zero
    try {
        $gp = $null
        if ($GamePid -gt 0) { $gp = Get-Process -Id $GamePid -ErrorAction SilentlyContinue }
        else { $gp = Get-Process -Name 'Dauntless-Win64-Shipping' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1 }
        if ($gp) { $script:gameWin = $gp.MainWindowHandle }
    } catch {}
    return $script:gameWin
}
$script:scr = Main-Screen
# true when the game is on another monitor than before (or the monitor changed its size)
function Update-Screen {
    $h = Game-Window
    if ($h -eq [IntPtr]::Zero -or [MeterWin.Native]::IsIconic($h)) { return $false }      # none yet, or minimised: as it was
    $px = [MeterWin.Native]::ScreenOf($h); if (-not $px) { return $false }
    $n = Dip-Rect $px 0; $o = $script:scr
    if ([math]::Abs($n.l - $o.l) + [math]::Abs($n.t - $o.t) + [math]::Abs($n.w - $o.w) + [math]::Abs($n.h - $o.h) -lt 1) { return $false }
    $script:scr = $n
    Write-Debug-Line ("game's monitor: {0:0},{1:0} {2:0}x{3:0}" -f $n.l, $n.t, $n.w, $n.h)
    return $true
}
function Follow-Game {
    if (-not (Update-Screen)) { return }
    Load-Positions $script:posMode
    if ($script:editing) { Cover-Screen }
}
$PosWindows = @(
    @{ w = $win;  name = 'meter'; old = $MainPosFile;  l = 20;  t = 200 },
    @{ w = $pwin; name = 'parts'; old = $PartsPosFile; l = 20;  t = 520 },
    @{ w = $bwin; name = 'boss';  old = $BossPosFile;  l = 400; t = 40 },
    @{ w = $pwin2; name = 'parts2'; old = 'parts2-pos.txt'; l = 40; t = 600 })
function Pos-File($pw, [string]$mode) {
    if (-not $mode) { return $pw.old }
    return ($pw.name + '-pos-' + $mode + '.txt')
}
# a saved spot is "x y w h": x y from the corner of the game's monitor, w h = that monitor's size. Two numbers only are
# from older versions: counted over all monitors, so they are taken from the monitor they are on.
function Read-Pos([string]$path) {
    try {
        $inv = [System.Globalization.CultureInfo]::InvariantCulture
        $v = @((Get-Setting $path).Trim() -split '\s+' | ForEach-Object { [double]::Parse($_, $inv) })
        if ($v.Count -lt 2) { return $null }
        if ($v.Count -ge 4) { $x = $v[0]; $y = $v[1]; $w = $v[2]; $h = $v[3] }
        else {
            $on = Main-Screen
            $all = @([MeterWin.Native]::AllScreens())
            for ($i = 0; $i + 3 -lt $all.Count; $i += 4) {
                $m = Dip-Rect $all $i
                if ($v[0] -ge $m.l - 1 -and $v[0] -lt $m.l + $m.w -and $v[1] -ge $m.t - 1 -and $v[1] -lt $m.t + $m.h) { $on = $m; break }
            }
            $x = $v[0] - $on.l; $y = $v[1] - $on.t; $w = $on.w; $h = $on.h
        }
        $s = $script:scr
        if ($w -gt 0 -and $h -gt 0) { $x = $x * $s.w / $w; $y = $y * $s.h / $h }      # another size: the same place on it
        return @(($s.l + $x), ($s.t + $y))
    } catch { return $null }
}
function Pos-Text([double]$x, [double]$y) {
    $s = $script:scr; $inv = [System.Globalization.CultureInfo]::InvariantCulture
    return ((@(($x - $s.l), ($y - $s.t), $s.w, $s.h) | ForEach-Object { ([math]::Round($_, 2)).ToString($inv) }) -join ' ')
}
# A window that would be (partly) off the game's monitor is moved just far enough to be fully on it.
function Fit-OnScreen($w) {
    try {
        $s = $script:scr
        if ($s.w -le 0 -or $s.h -le 0) { return }
        $ww = [math]::Max(60, $w.ActualWidth); $wh = [math]::Max(30, $w.ActualHeight)
        $l = [math]::Max($s.l, [math]::Min($w.Left, $s.l + $s.w - $ww))
        $t = [math]::Max($s.t, [math]::Min($w.Top, $s.t + $s.h - $wh))
        if ([double]::IsNaN($w.Left) -or [math]::Abs($l - $w.Left) -gt 0.5) { $w.Left = $l }
        if ([double]::IsNaN($w.Top) -or [math]::Abs($t - $w.Top) -gt 0.5) { $w.Top = $t }
    } catch {}
}
foreach ($fw in @($win, $pwin, $pwin2, $bwin)) { $fw.Add_SizeChanged({ param($s2, $e2) Fit-OnScreen $s2 }) }
$pwin2.Add_MouseLeftButtonDown({ try { $pwin2.DragMove() } catch {}; try { Save-Position $PosWindows[3] } catch {} })
# where the windows start before you move them, per mode: placed on a 1920x1080 screen and stored as a share
# of the screen, so they land in the same spot on any screen size
$DefaultSpots = @{
    ''           = @{ meter = @(1566, 644); parts = @(1292, 888); boss = @(835, 957); parts2 = @(40, 600) }
    'hunting'    = @{ meter = @(1600, 565); parts = @(1258, 845); boss = @(835, 957); parts2 = @(40, 600) }
    'escalation' = @{ meter = @(1677, 617); parts = @(1284, 869); boss = @(835, 957); parts2 = @(40, 600) }
    'gauntlet'   = @{ meter = @(1566, 644); parts = @(1292, 888); boss = @(835, 957); parts2 = @(40, 600) }
    'trial'      = @{ meter = @(1613, 653); parts = @(1286, 879); boss = @(835, 957); parts2 = @(40, 600) }
}
function Default-Spot($pw, [string]$mode) {
    $set = $DefaultSpots[$mode]; if (-not $set) { $set = $DefaultSpots[''] }
    $xy = $set[$pw.name]
    $s = $script:scr
    if ($s.w -le 0 -or $s.h -le 0) { return @($xy[0], $xy[1]) }
    return @(($s.l + [math]::Round($xy[0] / 1920.0 * $s.w)), ($s.t + [math]::Round($xy[1] / 1080.0 * $s.h)))
}
function Load-Positions([string]$mode) {
    foreach ($pw in $PosWindows) {
        $xy = $null
        if ($mode) { $xy = Read-Pos (Pos-File $pw $mode) }
        if (-not $xy -and $mode) { $xy = Default-Spot $pw $mode }
        if (-not $xy) { $xy = Read-Pos $pw.old }
        if (-not $xy) { $xy = Default-Spot $pw '' }
        $pw.w.Left = $xy[0]; $pw.w.Top = $xy[1]
        Fit-OnScreen $pw.w
        if ($mode -and -not (Has-Setting (Pos-File $pw $mode))) {      # first time in this mode: it gets its own
            Set-Setting (Pos-File $pw $mode) (Pos-Text $xy[0] $xy[1])
        }
    }
}
function Save-Position($pw) {
    Fit-OnScreen $pw.w                 # dragged off the game's monitor: back to its edge
    $text = Pos-Text $pw.w.Left $pw.w.Top
    $script:settings[(Pos-File $pw $script:posMode)] = $text
    Set-Setting $pw.old $text          # also the start point for new modes
}
function Use-ModePositions([string]$mode) {
    if ($mode -eq 'hunt') { $mode = 'hunting' }
    if ($mode -eq $script:posMode) { return }
    $script:posMode = $mode
    Load-Positions $mode
    Load-Scales $mode
    Write-Debug-Line "positions for $mode"
}
[void](Update-Screen)
Load-Positions ''
$win.Add_MouseLeftButtonDown({ try { $win.DragMove() } catch {}; try { Save-Position $PosWindows[0] } catch {} })
$pwin.Add_MouseLeftButtonDown({ try { $pwin.DragMove() } catch {}; try { Save-Position $PosWindows[1] } catch {} })
$bwin.Add_MouseLeftButtonDown({ try { $bwin.DragMove() } catch {}; try { Save-Position $PosWindows[2] } catch {} })
# --- edit mode (Ctrl+Shift+E): a dimmed layer over the game's monitor takes the focus from the game, so the game
#     ignores the mouse and shows the cursor. Drag the windows, mouse wheel to size them, right-click for their menus.
#     In Ramsgate, click a mode at the top to place that mode's layout. Ctrl+Shift+E, Esc or Done gives the game back.
$PosModes = @(@{ m = 'hunting'; h = 'Hunts' }, @{ m = 'escalation'; h = 'Escalations' }, @{ m = 'gauntlet'; h = 'Gauntlets' }, @{ m = 'trial'; h = 'Trials' })
[xml]$lxaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Edit overlay" WindowStyle="None" AllowsTransparency="True" Background="#59000000"
        Topmost="True" ShowInTaskbar="False" ResizeMode="NoResize" FontFamily="Segoe UI" FontSize="14">
  <Border VerticalAlignment="Top" HorizontalAlignment="Center" Margin="0,24,0,0" Background="#F01E2228"
          BorderBrush="#3A424D" BorderThickness="1" CornerRadius="8" Padding="14,10">
    <StackPanel>
      <TextBlock x:Name="LTitle" Foreground="#E6EDF3" FontWeight="SemiBold" FontSize="16" HorizontalAlignment="Center"/>
      <TextBlock x:Name="LHint" Foreground="#9AA5B1" FontSize="12" Margin="0,4,0,8" HorizontalAlignment="Center"
                 Text="Drag the windows - mouse wheel: size - right-click: menu"/>
      <StackPanel x:Name="LTiles" Orientation="Horizontal" HorizontalAlignment="Center"/>
      <Border x:Name="LDone" Background="#3A5068" BorderBrush="#99CCFF" BorderThickness="1" CornerRadius="5"
              Padding="18,5" Margin="0,10,0,0" HorizontalAlignment="Center" Cursor="Hand">
        <TextBlock Text="Done  (Ctrl+Shift+E / Esc)" Foreground="White" FontWeight="SemiBold"/>
      </Border>
    </StackPanel>
  </Border>
</Window>
'@
$lwin = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $lxaml))
$LTitle = $lwin.FindName('LTitle'); $LTiles = $lwin.FindName('LTiles'); $LDone = $lwin.FindName('LDone')
$script:lTiles = @{}
foreach ($pm in $PosModes) {
    $b = New-Object System.Windows.Controls.Border
    $b.Width = 104; $b.Height = 34; $b.Margin = New-Object System.Windows.Thickness 3
    $b.CornerRadius = New-Object System.Windows.CornerRadius 5
    $b.BorderThickness = New-Object System.Windows.Thickness 1
    $t = New-Object System.Windows.Controls.TextBlock
    $t.Text = $pm.h; $t.FontWeight = 'SemiBold'; $t.HorizontalAlignment = 'Center'; $t.VerticalAlignment = 'Center'
    $b.Child = $t; $b.Tag = $pm.m
    $b.Add_MouseLeftButtonUp({ param($s2, $e2)
        if (-not $script:inMap) { Use-ModePositions ([string]$s2.Tag); try { Refresh } catch {} } })
    [void]$LTiles.Children.Add($b)
    $script:lTiles[$pm.m] = $b
}
$LDone.Add_MouseLeftButtonUp({ Set-Edit $false })
$lwin.Add_KeyDown({ param($s2, $e2) if ($e2.Key -eq 'Escape') { Set-Edit $false } })
$script:lLook = ''
function Update-EditPanel {
    $look = "$($script:inMap)|$($script:posMode)"
    if ($look -eq $script:lLook) { return }          # only when something changed
    $script:lLook = $look
    $here = 'Hunts'; foreach ($pm in $PosModes) { if ($pm.m -eq $script:posMode) { $here = $pm.h } }
    if ($script:inMap) { $LTitle.Text = "Edit mode - layout for $here (the mode you are in)" }
    else { $LTitle.Text = "Edit mode - click the mode whose layout you place" }
    foreach ($pm in $PosModes) {
        $b = $script:lTiles[$pm.m]; $t = $b.Child
        $sel = ($pm.m -eq $script:posMode)
        $b.Background = $conv.ConvertFromString($(if ($sel) { '#3A5068' } else { '#2A313B' }))
        $b.BorderBrush = $conv.ConvertFromString($(if ($sel) { '#99CCFF' } else { '#3A424D' }))
        $t.Foreground = $conv.ConvertFromString($(if ($sel) { '#FFFFFF' } else { '#C0C8D0' }))
        $b.Opacity = $(if ($script:inMap -and -not $sel) { 0.35 } else { 1.0 })
        $b.Cursor = $(if ($script:inMap) { [System.Windows.Input.Cursors]::Arrow } else { [System.Windows.Input.Cursors]::Hand })
    }
}
$script:gameHwnd = [IntPtr]::Zero
function Cover-Screen { $s = $script:scr; $lwin.Left = $s.l; $lwin.Top = $s.t; $lwin.Width = $s.w; $lwin.Height = $s.h }
# asked for by the Edit overlay button of the mods' settings page (data\edit-request.txt): the browser is in front then,
# so the game's window is brought up first, on whatever monitor it is
$EditRequest = Join-Path $MeterDir 'edit-request.txt'
try { [System.IO.File]::Delete($EditRequest) } catch {}
function Edit-FromPage {
    if (-not [System.IO.File]::Exists($EditRequest)) { return }
    [System.IO.File]::Delete($EditRequest)
    $h = Game-Window
    if ($h -ne [IntPtr]::Zero) {
        if ([MeterWin.Native]::IsIconic($h)) { [void][MeterWin.Native]::ShowWindowAsync($h, 9) }
        # to the top without taking the focus: no size, no move, no activate, do not wait for the game
        foreach ($after in -1, -2) { [void][MeterWin.Native]::SetWindowPos($h, [IntPtr]$after, 0, 0, 0, 0, 0x4013) }
    }
    if (-not $script:editing) { Set-Edit $true } else { [void]$lwin.Activate() }
    Write-Debug-Line "edit mode asked for by the settings page"
}
function Set-Edit([bool]$on) {
    if ($on -eq $script:editing) { return }
    if ($on) {
        $script:gameHwnd = Game-Window                                     # to give it back afterwards
        if ($script:gameHwnd -eq [IntPtr]::Zero) { $script:gameHwnd = [MeterWin.Native]::GetForegroundWindow() }
        Follow-Game
        $script:editing = $true; Apply-Through
        Cover-Screen
        $script:lLook = ''
        $lwin.Show(); [void]$lwin.Activate()
        try { Refresh } catch {}
        foreach ($w in @($win, $pwin, $pwin2, $bwin)) { $w.Topmost = $false; $w.Topmost = $true }    # above the layer
        Write-Debug-Line "edit mode on"
    } else {
        $script:editing = $false
        if ($script:setWin) { try { $script:setWin.Close() } catch {}; $script:setWin = $null }    # nothing clickable stays up
        $lwin.Hide()
        Apply-Through
        try { Refresh } catch {}
        if ($script:gameHwnd -ne [IntPtr]::Zero) { [void][MeterWin.Native]::SetForegroundWindow($script:gameHwnd) }
        Write-Debug-Line "edit mode off"
    }
}
$win.Add_Closed({ $timer.Stop(); $clockTimer.Stop(); $keyTimer.Stop(); try { $pwin.Close() } catch {}; try { $pwin2.Close() } catch {}; try { $bwin.Close() } catch {}; try { $lwin.Close() } catch {} })
# an error in a click / key / wheel handler is written down instead of stopping the overlay
# --- OBS: data\obs.json holds a picture (PNG) of each visible window and where it is on the screen, written
#     once a second while a window shows. obs-meter.html (an OBS Browser Source, Local file) puts them in
#     place on the stream. Always on, there is nothing to switch on.
$ObsJson = Join-Path $MeterDir 'obs.json'
$script:obsSeq = 0; $script:obsLast = @{}; $script:obsDpi = 0.0
$script:obsFails = 0; $script:obsSent = ''
function Obs-Write([string]$path, [byte[]]$bytes) {
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllBytes($tmp, $bytes)
    # [NullString]::Value: a plain $null reaches .NET as "" ("the path has an invalid format")
    if ([System.IO.File]::Exists($path)) {
        try { [System.IO.File]::Replace($tmp, $path, [NullString]::Value) }
        catch { [System.IO.File]::Copy($tmp, $path, $true); [System.IO.File]::Delete($tmp) }
    }
    else { [System.IO.File]::Move($tmp, $path) }
}
# the meter's clock for the page: where it is in the picture, its size and colour, the label, the format,
# the time it showed at one moment and whether it runs on from there (the page counts on by itself)
function Obs-Clock($el, [double]$dpi) {
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $pt = $TimeText.TranslatePoint((New-Object System.Windows.Point 0, 0), $el)
    $k = $script:scale * $dpi
    $run = ($script:mode -eq 'running')
    $el0 = 0.0; $at = 0L
    if ($run) {
        $el0 = $script:anchorEl; $at = [long](($script:anchorUtc - [datetime]'1970-01-01').TotalMilliseconds)
    } elseif ($script:mode -eq 'ended') { $el0 = $script:frozen }
    $label = 'Time'
    if ($script:placeName) { $label = $script:placeName }
    elseif ($script:modeName -eq 'trial') { $label = 'Trial' }
    $ms = Clock-Exact
    $color = '#FFFFFF'; if ($TimeText.Foreground -eq $StaleBrush) { $color = '#808080' }
    $lbl = $label.Replace('\', '\\').Replace('"', '\"')
    return ('{"x":' + [math]::Round($pt.X * $dpi, 1).ToString($inv) + ',"y":' + [math]::Round($pt.Y * $dpi, 1).ToString($inv) +
        ',"fs":' + [math]::Round(22 * $k, 2).ToString($inv) + ',"lh":' + [math]::Round($TimeText.ActualHeight * $k, 2).ToString($inv) +
        ',"color":"' + $color + '","label":"' + $lbl + '","ms":' + $(if ($ms) { 'true' } else { 'false' }) +
        ',"run":' + $(if ($run) { 'true' } else { 'false' }) + ',"el":' + $el0.ToString('0.###', $inv) + ',"at":' + $at + '}')
}
function Obs-Frame {
    if ($script:obsDpi -le 0) {
        try { $src = [System.Windows.PresentationSource]::FromVisual($win); if ($src) { $script:obsDpi = $src.CompositionTarget.TransformToDevice.M11 } } catch {}
    }
    $dpi = $script:obsDpi; if ($dpi -le 0) { $dpi = 1.0 }
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $parts = @(); $look = @(); $any = $false
    foreach ($e in @(@{ id = 'meter'; w = $win }, @{ id = 'parts'; w = $pwin }, @{ id = 'parts2'; w = $pwin2 }, @{ id = 'boss'; w = $bwin })) {
        $w = $e.w; $el = $w.Content
        $vis = -not $script:editing -and $w.IsVisible -and $el -and $el.ActualWidth -gt 0 -and $el.ActualHeight -gt 0
        $img = ''; $ver = 0; $clock = 'null'
        if ($vis) {
            $any = $true
            $pw = [int][math]::Ceiling($el.ActualWidth * $dpi); $ph = [int][math]::Ceiling($el.ActualHeight * $dpi)
            $rtb = New-Object System.Windows.Media.Imaging.RenderTargetBitmap $pw, $ph, (96 * $dpi), (96 * $dpi), ([System.Windows.Media.PixelFormats]::Pbgra32)
            # the meter's clock is drawn by the page itself, so it never skips a second: leave it out of the picture
            $hideClock = ($e.id -eq 'meter' -and $TimeText.IsVisible)
            if ($hideClock) {
                $clock = Obs-Clock $el $dpi
                $TimeText.Opacity = 0
            }
            try { $rtb.Render($el) } finally { if ($hideClock) { $TimeText.Opacity = 1 } }
            $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
            $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rtb))
            $ms = New-Object System.IO.MemoryStream; $enc.Save($ms); $img = [Convert]::ToBase64String($ms.ToArray()); $ms.Dispose()
            $last = $script:obsLast[$e.id]
            if (-not $last -or $last.k -ne $img) { $script:obsSeq++; $script:obsLast[$e.id] = @{ k = $img; v = $script:obsSeq } }
            $ver = $script:obsLast[$e.id].v
        }
        # from the top left of the game's monitor, whatever other monitors there are
        $x = [math]::Round(($w.Left - $script:scr.l) * $dpi).ToString($inv)
        $y = [math]::Round(($w.Top - $script:scr.t) * $dpi).ToString($inv)
        $look += "$($e.id) $vis $x $y $ver $clock"
        $parts += ('{"id":"' + $e.id + '","on":' + $(if ($vis) { 'true' } else { 'false' }) + ',"x":' + $x + ',"y":' + $y + ',"v":' + $ver + ',"clock":' + $clock + ',"img":"' + $img + '"}')
    }
    $sw = [math]::Round($script:scr.w * $dpi); $sh = [math]::Round($script:scr.h * $dpi)
    # with nothing on the screen it is written once, then no more until something shows again
    $lk = "$sw $sh " + ($look -join '|')
    if (-not $any -and $lk -eq $script:obsSent) { return }
    $now = [datetime]::UtcNow
    $t = [long](($now - [datetime]'1970-01-01').TotalMilliseconds)
    $json = '{"t":' + $t + ',"on":true,"w":' + $sw + ',"h":' + $sh + ',"win":[' + ($parts -join ',') + ']}'
    try { Obs-Write $ObsJson ([System.Text.Encoding]::UTF8.GetBytes($json)); $script:obsFails = 0; $script:obsSent = $lk }
    catch { if ($script:obsFails++ -eq 0) { Write-Debug-Line ("OBS file error: " + $_.Exception.Message) } }
}
$obsTimer = New-Object System.Windows.Threading.DispatcherTimer
$obsTimer.Interval = [TimeSpan]::FromMilliseconds(1000)
$obsTimer.Add_Tick({ try { Obs-Frame } catch { if ($script:obsFails++ -eq 0) { Write-Debug-Line ("OBS error: " + $_.Exception.Message + " @ line " + $_.InvocationInfo.ScriptLineNumber) } } })
try {
    [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Add_UnhandledException({
        param($sender, $e)
        try { Write-Debug-Line ("error (kept running): " + $e.Exception.Message) } catch {}
        $e.Handled = $true
    })
} catch {}
Write-Debug-Line "overlay v3.3 (Dauntless mods 3) started (game pid $GamePid)"
try { Refresh } catch { Write-Debug-Line "Refresh error: $($_.Exception.Message) @ line $($_.InvocationInfo.ScriptLineNumber)" }
try { Update-Clock } catch {}
$timer.Start()
$clockTimer.Start()
$obsTimer.Start()
$win.Add_Closed({ $obsTimer.Stop(); try { Obs-Write $ObsJson ([System.Text.Encoding]::UTF8.GetBytes('{"t":0,"on":false,"win":[]}')) } catch {}; $win.Dispatcher.InvokeShutdown() })
[void](New-Object System.Windows.Interop.WindowInteropHelper($win)).EnsureHandle()   # hidden until a hunt starts
[System.Windows.Threading.Dispatcher]::Run()
Write-Debug-Line "overlay stopped (its window was closed)"
try { $script:mutex.ReleaseMutex() } catch {}