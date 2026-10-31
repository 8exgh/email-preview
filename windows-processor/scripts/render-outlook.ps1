<#
.SYNOPSIS
  Renders an HTML email in classic Outlook for Windows and captures the window.

.DESCRIPTION
  Driven by the Windows processor (src/outlook/render-outlook.ts). Reads a
  manifest (subject, token, html path, cid attachments), builds the message
  through Outlook's COM object model, then either

    send    - sends it to the account's own address, waits for the received
              copy in the Inbox, opens it (reading view, the Word engine as a
              recipient sees it) and captures the inspector window
    compose - opens the unsent message's inspector (no account needed) and
              captures that

  and writes a PNG. Prints exactly one JSON line on stdout; everything else
  goes to stderr. Needs an interactive desktop session (Outlook windows must
  exist on a screen); a GitHub runner installed as a Windows service cannot
  do this. Run the runner (and this worker) in the logged-in session.

  -Check reports whether Outlook is automatable from this session.
#>
[CmdletBinding()]
param(
  [string]$Manifest,
  [string]$Out,
  [ValidateSet('auto', 'send', 'compose')] [string]$Mode = 'auto',
  [int]$TimeoutSeconds = 180,
  [int]$WindowWidth = 1366,
  [int]$WindowHeight = 900,
  # The window is grown to fit the whole message (PrintWindow renders parts
  # of a window that lie off the physical screen), up to this height.
  [int]$MaxWindowHeight = 6000,
  [string]$Profile = $(if ($env:OUTLOOK_PROFILE) { $env:OUTLOOK_PROFILE } else { 'EmailPreview' }),
  [switch]$Check
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Log([string]$message) { [Console]::Error.WriteLine("[render-outlook] $message") }
function Emit($object) { [Console]::Out.WriteLine(($object | ConvertTo-Json -Compress -Depth 4)) }
function Fail([string]$message) { Emit @{ error = $message }; exit 1 }

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class EpWin32 {
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint nFlags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int x, int y, int w, int h, bool repaint);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc callback, IntPtr lParam);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool GetScrollInfo(IntPtr hWnd, int nBar, ref SCROLLINFO lpsi);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct SCROLLINFO { public uint cbSize, fMask; public int nMin, nMax; public uint nPage; public int nPos, nTrackPos; }
  public static List<IntPtr> FindChildrenByClass(IntPtr parent, string className) {
    var found = new List<IntPtr>();
    EnumChildWindows(parent, delegate(IntPtr h, IntPtr l) {
      var sb = new StringBuilder(256);
      GetClassName(h, sb, 256);
      if (sb.ToString() == className) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
  // Total scrollable height of a window in pixels, from its vertical scroll
  // bar: (range / page) x visible height. 0 when it does not scroll.
  public static int ScrollableHeight(IntPtr hWnd, int visibleHeight) {
    var si = new SCROLLINFO(); si.cbSize = (uint)Marshal.SizeOf(typeof(SCROLLINFO)); si.fMask = 0x17; // SIF_ALL
    if (!GetScrollInfo(hWnd, 1, ref si) || si.nPage == 0) return 0;          // SB_VERT
    int range = si.nMax - si.nMin + 1;
    if (range <= (int)si.nPage) return 0;
    return (int)Math.Ceiling(visibleHeight * (double)range / si.nPage);
  }
  public static List<IntPtr> FindByTitle(string needle) {
    var found = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(1024);
      GetWindowText(h, sb, 1024);
      if (sb.ToString().IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@

function Get-SessionInfo {
  $process = Get-Process -Id $PID
  return @{ sessionId = $process.SessionId; interactive = [Environment]::UserInteractive; user = [Environment]::UserName }
}

function Capture-Window([IntPtr]$hwnd, [string]$path) {
  $rect = New-Object EpWin32+RECT
  [void][EpWin32]::GetWindowRect($hwnd, [ref]$rect)
  $w = $rect.Right - $rect.Left
  $h = $rect.Bottom - $rect.Top
  if ($w -le 0 -or $h -le 0) { throw "Outlook window has no size ($w x $h)" }
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  try {
    # PW_RENDERFULLCONTENT (2) captures DirectComposition/Word surfaces that plain PrintWindow misses
    [void][EpWin32]::PrintWindow($hwnd, $hdc, 2)
  } finally {
    $g.ReleaseHdc($hdc)
    $g.Dispose()
  }
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  return @{ width = $w; height = $h }
}

function Capture-Bitmap([IntPtr]$hwnd) {
  $rect = New-Object EpWin32+RECT
  [void][EpWin32]::GetWindowRect($hwnd, [ref]$rect)
  $w = $rect.Right - $rect.Left
  $h = $rect.Bottom - $rect.Top
  if ($w -le 0 -or $h -le 0) { throw "window has no size ($w x $h)" }
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  try { [void][EpWin32]::PrintWindow($hwnd, $hdc, 2) } finally { $g.ReleaseHdc($hdc); $g.Dispose() }
  return $bmp
}

function Bitmap-Hash([System.Drawing.Bitmap]$bmp) {
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $md5 = [System.Security.Cryptography.MD5]::Create()
  $hash = [BitConverter]::ToString($md5.ComputeHash($ms.ToArray()))
  $ms.Dispose()
  return $hash
}

# Does the Word body still scroll? Scroll to the bottom with a window message
# and compare pixels; identical means everything is already visible.
function Body-Scrolls([IntPtr]$body) {
  $before = Capture-Bitmap $body
  $a = Bitmap-Hash $before; $before.Dispose()
  [void][EpWin32]::SendMessage($body, 0x115, [IntPtr]7, [IntPtr]::Zero)   # WM_VSCROLL, SB_BOTTOM
  Start-Sleep -Milliseconds 350
  $after = Capture-Bitmap $body
  $b = Bitmap-Hash $after; $after.Dispose()
  [void][EpWin32]::SendMessage($body, 0x115, [IntPtr]6, [IntPtr]::Zero)   # SB_TOP
  Start-Sleep -Milliseconds 250
  return ($a -ne $b)
}

# Last row inside [top, bottom) of the bitmap that differs from the bottom
# row (the body background), sampling every 3rd pixel across [left, right).
function Last-ContentRow([System.Drawing.Bitmap]$bmp, [int]$left, [int]$top, [int]$right, [int]$bottom) {
  $bottom = [Math]::Min($bottom, $bmp.Height) - 1
  $right = [Math]::Min($right, $bmp.Width)
  $bg = $bmp.GetPixel([Math]::Min($left + 5, $right - 1), $bottom)
  for ($y = $bottom; $y -gt $top; $y--) {
    for ($x = $left + 2; $x -lt $right; $x += 3) {
      $px = $bmp.GetPixel($x, $y)
      if ([Math]::Abs($px.R - $bg.R) + [Math]::Abs($px.G - $bg.G) + [Math]::Abs($px.B - $bg.B) -gt 24) { return $y }
    }
  }
  return $top
}

function Find-InspectorWindow([string]$needle, [int]$waitSeconds) {
  $deadline = (Get-Date).AddSeconds($waitSeconds)
  while ((Get-Date) -lt $deadline) {
    $handles = [EpWin32]::FindByTitle($needle)
    if ($handles.Count -gt 0) { return $handles[0] }
    Start-Sleep -Milliseconds 500
  }
  throw "No Outlook window with '$needle' in its title appeared within ${waitSeconds}s"
}

# Starting Outlook through COM alone can leave it on the "Choose Profile"
# prompt. Start it ourselves with the profile, wait for its main window, then
# attach to that running instance.
function Ensure-OutlookRunning([string]$profileName, [int]$waitSeconds = 120) {
  if (-not (Get-Process OUTLOOK -ErrorAction SilentlyContinue)) {
    $exe = $null
    try { $exe = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\OUTLOOK.EXE' -ErrorAction Stop).'(default)' } catch { }
    if (-not $exe) { $exe = 'OUTLOOK.EXE' }
    $arguments = @()
    if ($profileName) { $arguments = @('/profile', "`"$profileName`"") }
    Log "Starting Outlook ($exe $arguments)"
    if ($arguments.Count -gt 0) { Start-Process -FilePath $exe -ArgumentList $arguments | Out-Null } else { Start-Process -FilePath $exe | Out-Null }
  }
  $deadline = (Get-Date).AddSeconds($waitSeconds)
  while ((Get-Date) -lt $deadline) {
    if (([EpWin32]::FindByTitle(' - Outlook')).Count -gt 0) { return }
    if (([EpWin32]::FindByTitle('Choose Profile')).Count -gt 0) { throw "Outlook is asking to choose a profile; set a default profile or pass the right -Profile (currently '$profileName')" }
    Start-Sleep -Seconds 2
  }
  throw "Outlook's main window did not appear within ${waitSeconds}s (profile '$profileName')"
}

function Get-Outlook {
  Ensure-OutlookRunning $Profile
  try {
    return New-Object -ComObject Outlook.Application
  } catch {
    throw "Outlook COM object unavailable: $($_.Exception.Message). Is classic Outlook installed and is this an interactive session?"
  }
}

function Get-AccountAddress($namespace) {
  foreach ($account in $namespace.Accounts) {
    if ($account.SmtpAddress) { return [string]$account.SmtpAddress }
  }
  return $null
}

if ($Check) {
  try {
    $info = Get-SessionInfo
    $outlook = Get-Outlook
    $namespace = $outlook.GetNamespace('MAPI')
    $address = Get-AccountAddress $namespace
    Emit @{
      ok = $true
      outlookVersion = [string]$outlook.Version
      accounts = [int]$namespace.Accounts.Count
      address = $address
      sessionId = $info.sessionId
      interactive = $info.interactive
      user = $info.user
      defaultMode = $(if ($address) { 'send' } else { 'compose' })
      profile = $Profile
    }
    exit 0
  } catch {
    Fail $_.Exception.Message
  }
}

if (-not $Manifest -or -not $Out) { Fail 'Manifest and Out are required' }

$inspector = $null
$item = $null
try {
  $session = Get-SessionInfo
  if ($session.sessionId -eq 0) { throw 'Running in session 0 (service); Outlook needs an interactive desktop session' }

  $spec = Get-Content -LiteralPath $Manifest -Raw | ConvertFrom-Json
  $html = Get-Content -LiteralPath $spec.html -Raw -Encoding UTF8
  $subject = [string]$spec.subject
  $token = [string]$spec.token

  $outlook = Get-Outlook
  $namespace = $outlook.GetNamespace('MAPI')
  $address = Get-AccountAddress $namespace
  $effectiveMode = $Mode
  if ($effectiveMode -eq 'auto') { $effectiveMode = $(if ($address) { 'send' } else { 'compose' }) }
  if ($effectiveMode -eq 'send' -and -not $address) { throw 'Mode send needs an account in Outlook; none found' }
  Log "Outlook $($outlook.Version), mode $effectiveMode, account $address"

  $mail = $outlook.CreateItem(0)   # olMailItem
  $mail.Subject = $subject
  $mail.BodyFormat = 2             # olFormatHTML
  foreach ($attachment in $spec.attachments) {
    $added = $mail.Attachments.Add([string]$attachment.path, 1, 0)   # olByValue, position 0 = not in body text
    $added.PropertyAccessor.SetProperty('http://schemas.microsoft.com/mapi/proptag/0x3712001F', [string]$attachment.cid)   # PR_ATTACH_CONTENT_ID
    $added.PropertyAccessor.SetProperty('http://schemas.microsoft.com/mapi/proptag/0x7FFE000B', $true)                   # PR_ATTACHMENT_HIDDEN
  }
  $mail.HTMLBody = $html

  if ($effectiveMode -eq 'send') {
    $mail.To = $address
    $mail.Send()
    Log "Sent to $address; waiting for it to arrive"
    $inbox = $namespace.GetDefaultFolder(6)   # olFolderInbox
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $item = $null
    $lastSync = Get-Date
    while ((Get-Date) -lt $deadline) {
      $items = $inbox.Items
      $items.Sort('[ReceivedTime]', $true)
      $item = $items.Find("[Subject] = '$($subject.Replace("'", "''"))'")
      if ($item) { break }
      if (((Get-Date) - $lastSync).TotalSeconds -ge 10) {
        try { $namespace.SendAndReceive($false) } catch { Log "SendAndReceive: $($_.Exception.Message)" }
        $lastSync = Get-Date
      }
      Start-Sleep -Seconds 3
    }
    if (-not $item) { throw "The message ($token) did not arrive in the Inbox within ${TimeoutSeconds}s" }
    Log 'Message arrived; opening it'
  } else {
    $mail.Save()
    $item = $mail
  }

  $inspector = $item.GetInspector
  $inspector.Display($false)
  $hwnd = Find-InspectorWindow $token 30
  [void][EpWin32]::ShowWindow($hwnd, 9)   # SW_RESTORE
  [void][EpWin32]::MoveWindow($hwnd, 0, 0, $WindowWidth, $WindowHeight, $true)
  [void][EpWin32]::SetForegroundWindow($hwnd)
  Start-Sleep -Seconds 3   # let Word lay out the body and load inline images

  # Grow the window until the whole message is visible (no scrolling in the
  # Word body), so the capture is the full email rather than one screenful.
  # Word's object model is not reliably reachable from here, so the test is
  # behavioural: scroll the body window to its end and see whether the pixels
  # change. Afterwards the blank space under the content is trimmed.
  $contentHeight = 0
  $finalHeight = $WindowHeight
  $bodyRel = $null
  try {
    $bodies = [EpWin32]::FindChildrenByClass($hwnd, '_WwG')
    if ($bodies.Count -eq 0) { throw 'no Word body window (_WwG) in the inspector' }
    $body = $bodies[0]
    $rounds = 0
    while ((Body-Scrolls $body) -and $finalHeight -lt $MaxWindowHeight -and $rounds -lt 12) {
      $rounds++
      $finalHeight = [Math]::Min($MaxWindowHeight, [int]($finalHeight + [Math]::Max(500, $finalHeight * 0.75)))
      [void][EpWin32]::MoveWindow($hwnd, 0, 0, $WindowWidth, $finalHeight, $true)
      Start-Sleep -Milliseconds 900
      Log "body still scrolls; window now ${WindowWidth}x${finalHeight}"
    }
    $wrect = New-Object EpWin32+RECT; [void][EpWin32]::GetWindowRect($hwnd, [ref]$wrect)
    $brect = New-Object EpWin32+RECT; [void][EpWin32]::GetWindowRect($body, [ref]$brect)
    $bodyRel = @{ left = $brect.Left - $wrect.Left; top = $brect.Top - $wrect.Top; right = $brect.Right - $wrect.Left; bottom = $brect.Bottom - $wrect.Top }
    Log "window ${WindowWidth}x${finalHeight} after $rounds growth round(s); body at y=$($bodyRel.top)..$($bodyRel.bottom)"
  } catch {
    Log "Could not measure the message height ($($_.Exception.Message)); capturing the window as is"
  }

  $full = Capture-Bitmap $hwnd
  $cropHeight = $full.Height
  if ($bodyRel -ne $null -and $finalHeight -gt $WindowHeight) {
    try {
      $lastRow = Last-ContentRow $full $bodyRel.left ($bodyRel.top + 10) $bodyRel.right $bodyRel.bottom
      $cropHeight = [Math]::Max($WindowHeight, [Math]::Min($full.Height, $lastRow + 40))
      $contentHeight = [Math]::Max(0, $lastRow - $bodyRel.top)
      Log "last content row $lastRow; cropping to ${cropHeight}px (content ~${contentHeight}px)"
    } catch { Log "Could not trim ($($_.Exception.Message))" }
  }
  if ($cropHeight -lt $full.Height) {
    $cropped = $full.Clone((New-Object System.Drawing.Rectangle 0, 0, $full.Width, $cropHeight), $full.PixelFormat)
    $cropped.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
    $cropped.Dispose()
  } else {
    $full.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
  }
  $size = @{ width = $full.Width; height = $cropHeight }
  $full.Dispose()
  Log "Captured $($size.width)x$($size.height) to $Out"

  try { $inspector.Close(1) } catch { }   # olDiscard
  try { $item.Delete() } catch { }
  if ($effectiveMode -eq 'send') {
    try {
      $sent = $namespace.GetDefaultFolder(5).Items   # olFolderSentMail
      $copy = $sent.Find("[Subject] = '$($subject.Replace("'", "''"))'")
      if ($copy) { $copy.Delete() }
    } catch { }
  }

  Emit @{ ok = $true; width = $size.width; height = $size.height; mode = $effectiveMode; outlookVersion = [string]$outlook.Version; token = $token; contentHeight = $contentHeight }
  exit 0
} catch {
  if ($inspector) { try { $inspector.Close(1) } catch { } }
  Fail $_.Exception.Message
}
