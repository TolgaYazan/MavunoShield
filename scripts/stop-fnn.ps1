<#
.SYNOPSIS
Stops the two local FNN nodes used by MavunoShield.

.DESCRIPTION
Stops the processes recorded in infra/fnn/nodes/{pool,farmer}/fnn.pid and any
remaining fnn.exe started from this repo's infra/fnn/bin/fnn.exe. It does not
touch node data, channels or wallets.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Fnn = Join-Path $Root "infra\fnn\bin\fnn.exe"
$NodesRoot = Join-Path $Root "infra\fnn\nodes"
$Stopped = New-Object System.Collections.Generic.HashSet[int]

foreach ($role in @("pool", "farmer")) {
  $pidPath = Join-Path (Join-Path $NodesRoot $role) "fnn.pid"
  if (-not (Test-Path $pidPath)) { continue }

  $pidValue = 0
  $pidText = Get-Content $pidPath -ErrorAction SilentlyContinue | Select-Object -First 1
  [void][int]::TryParse([string]$pidText, [ref]$pidValue)
  if ($pidValue -gt 0) {
    $proc = Get-Process -Id $pidValue -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -eq "fnn" -and -not $proc.HasExited) {
      try {
        Stop-Process -Id $proc.Id -Force -ErrorAction Stop
        [void]$Stopped.Add($proc.Id)
        Write-Host ("[ok]   Stopped {0} node (PID {1})" -f $role, $proc.Id)
      } catch {
        Write-Host ("[warn] Could not stop {0} node (PID {1}): {2}" -f $role, $proc.Id, $_.Exception.Message) -ForegroundColor Yellow
      }
    }
  }
  Remove-Item $pidPath -Force -ErrorAction SilentlyContinue
}

# Catch nodes started manually from this repo's binary (no matching PID file).
$leftovers = Get-Process -Name "fnn" -ErrorAction SilentlyContinue | Where-Object {
  $_.Path -and ($_.Path -ieq $Fnn) -and (-not $Stopped.Contains($_.Id))
}
foreach ($proc in $leftovers) {
  if ($proc.HasExited) { continue }
  try {
    Stop-Process -Id $proc.Id -Force -ErrorAction Stop
    [void]$Stopped.Add($proc.Id)
    Write-Host ("[ok]   Stopped leftover local fnn.exe (PID {0})" -f $proc.Id)
  } catch {
    Write-Host ("[warn] Could not stop leftover fnn.exe (PID {0}): {1}" -f $proc.Id, $_.Exception.Message) -ForegroundColor Yellow
  }
}

if ($Stopped.Count -eq 0) {
  Write-Host "[ok]   No local MavunoShield FNN nodes were running."
} else {
  Write-Host ("[ok]   Stopped {0} local FNN node process(es). Channel state is preserved on disk." -f $Stopped.Count)
}
