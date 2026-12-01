# Point the zcode:// protocol and the folder/drive context menu back at the installed app.
# A test build with its own identity re-registers these to its own path when it starts.
# Run this after any test build has been launched.
# NOTE: keep this file ASCII-only. PowerShell 5.1 reads BOM-less files as ANSI/GBK.

$programs = Join-Path $env:LOCALAPPDATA 'Programs'
$installed = Join-Path $programs 'SGCode\SGCode.exe'
$fallback = Join-Path $programs 'ZCode\ZCode.exe'
$exe = if (Test-Path $installed) { $installed } elseif (Test-Path $fallback) { $fallback } else { $null }
if (-not $exe) {
  Write-Output 'ABORT: no installed ZCode or SGCode executable was found under %LOCALAPPDATA%\Programs.'
  exit 1
}

$classes = 'Registry::HKEY_CURRENT_USER\Software\Classes'
Set-Item -Path "$classes\zcode\shell\open\command" -Value ('"' + $exe + '" -- "%1"')
Set-Item -Path "$classes\Directory\shell\ZCode.OpenInZCode\command" -Value ('"' + $exe + '" --open-workspace "%1"')
Set-ItemProperty -Path "$classes\Directory\shell\ZCode.OpenInZCode" -Name 'Icon' -Value $exe
Set-Item -Path "$classes\Drive\shell\ZCode.OpenInZCode\command" -Value ('"' + $exe + '" --open-workspace "%1"')
Set-ItemProperty -Path "$classes\Drive\shell\ZCode.OpenInZCode" -Name 'Icon' -Value $exe

Write-Output ('repaired 5 values, now pointing at: ' + $exe)
$left = reg query 'HKCU\Software\Classes' /s /f 'win-unpacked' |
  Where-Object { $_ -match 'win-unpacked' -and $_ -notmatch 'FriendlyAppName|ApplicationCompany' }
if ($left) { Write-Output 'still pointing at an unpacked build:'; $left } else { Write-Output 'verified: no registration points at a test or unpacked build' }
