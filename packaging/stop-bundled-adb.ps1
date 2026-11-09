param([ValidateSet('detect', 'stop')][string]$Action)
$ErrorActionPreference = 'Stop'
$target = [IO.Path]::GetFullPath($env:MOTUDROID_INSTALL_ADB)
if (-not [IO.Path]::IsPathRooted($target) -or [IO.Path]::GetFileName($target) -ine 'adb.exe') { exit 2 }

function Get-BundledServers {
  Get-CimInstance Win32_Process -Filter "Name='adb.exe'" | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.Equals($target, [StringComparison]::OrdinalIgnoreCase) -and
      $_.CommandLine -match '(?:^|\s)fork-server\s+server(?:\s|$)'
  }
}
try {
  $servers = @(Get-BundledServers)
  if ($Action -eq 'detect') { if ($servers.Count) { exit 10 }; exit 0 }
  foreach ($server in $servers) {
    $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($server.ProcessId)"
    if ($current -and $current.ExecutablePath -and $current.ExecutablePath.Equals($target, [StringComparison]::OrdinalIgnoreCase) -and
        $current.CommandLine -match '(?:^|\s)fork-server\s+server(?:\s|$)') {
      Stop-Process -Id $server.ProcessId -ErrorAction Stop
    }
  }
  Start-Sleep -Milliseconds 500
  if (@(Get-BundledServers).Count) { exit 3 }
  exit 0
} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 2 }
