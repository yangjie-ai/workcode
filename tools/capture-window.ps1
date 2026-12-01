param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$WaitSeconds = 60,
  [int]$ReadyTimeoutSeconds = 180
)
# Launch an Electron app, find its largest visible top-level window, keep capturing until the
# splash screen gives way to real UI (PNG grows well beyond the splash size), save one frame
# with PrintWindow (works even when the window is behind others), then close the app.
#
# It never simulates mouse or keyboard input: that can land in another window. To read the
# page or close a dialog, use cdp-inspect.mjs instead.
#
# Only use this with a test build that has its own identity (node build.mjs --dir --name X).
# NOTE: keep this file ASCII-only. PowerShell 5.1 reads BOM-less files as ANSI/GBK.

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SgWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  public static IntPtr Largest(uint pid) {
    IntPtr best = IntPtr.Zero; long bestArea = 0;
    EnumWindows((h, l) => {
      uint owner; GetWindowThreadProcessId(h, out owner);
      if (owner != pid || !IsWindowVisible(h) || IsIconic(h)) return true;
      RECT r; GetWindowRect(h, out r);
      long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
      if (r.Left > -20000 && area > bestArea) { bestArea = area; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }
}
"@
[SgWin]::SetProcessDPIAware() | Out-Null

function Save-Capture([IntPtr]$Handle, [string]$Path) {
  $rect = New-Object SgWin+RECT
  [SgWin]::GetWindowRect($Handle, [ref]$rect) | Out-Null
  $width = $rect.Right - $rect.Left
  $height = $rect.Bottom - $rect.Top
  if ($width -lt 50 -or $height -lt 50) { return 0 }
  $bitmap = New-Object System.Drawing.Bitmap $width, $height
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $hdc = $graphics.GetHdc()
  [void][SgWin]::PrintWindow($Handle, $hdc, 2)
  $graphics.ReleaseHdc($hdc)
  $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()
  return (Get-Item $Path).Length
}

$process = Start-Process -FilePath $Exe -PassThru
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$handle = [IntPtr]::Zero
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 800
  $handle = [SgWin]::Largest([uint32]$process.Id)
  if ($handle -ne [IntPtr]::Zero) { break }
}
if ($handle -eq [IntPtr]::Zero) {
  Write-Output 'RESULT=no-window'
  Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
  exit 1
}

# The splash screen is a mostly blank frame; the real UI is a much larger PNG.
$ready = $false
$waited = 0
$deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 5
  $waited += 5
  if ((Save-Capture $handle $Out) -gt 150000) { $ready = $true; break }
}
if ($ready) { Start-Sleep -Seconds 3; Save-Capture $handle $Out | Out-Null }
Write-Output ('RESULT=ui-ready=' + $ready + ' after-seconds=' + $waited + ' screenshot=' + $Out)

# Close every process of that executable that was started from an unpacked build folder.
$name = [System.IO.Path]::GetFileNameWithoutExtension($Exe)
Get-Process -Name $name -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -like '*win-unpacked*' } |
  Stop-Process -Force -ErrorAction SilentlyContinue
