<#
.SYNOPSIS
Starts the two local FNN v0.10.1 nodes (pool and farmer) for MavunoShield.

.DESCRIPTION
Each node keeps its own config.yml, CKB wallet and Fiber store under
infra/fnn/nodes/<role>/. Nodes are only started if their RPC is not already
answering, so the script is safe to run repeatedly.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Fnn = Join-Path $Root "infra\fnn\bin\fnn.exe"
$NodesRoot = Join-Path $Root "infra\fnn\nodes"

if (-not (Test-Path $Fnn)) {
  Write-Host "FNN binary not found at $Fnn" -ForegroundColor Red
  Write-Host "Install FNN v0.10.1 into infra/fnn/bin (fnn.exe) first. See README.md." -ForegroundColor Red
  exit 1
}

if ([string]::IsNullOrWhiteSpace($env:FIBER_SECRET_KEY_PASSWORD)) {
  $env:FIBER_SECRET_KEY_PASSWORD = "mavunoshield-local-fnn-2026"
}

function Test-FiberRpc {
  param([string]$Url)
  try {
    $body = '{"jsonrpc":"2.0","id":1,"method":"node_info","params":[]}'
    $response = Invoke-RestMethod -Uri $Url -Method Post -Body $body -ContentType "application/json" -TimeoutSec 2 -ErrorAction Stop
    return ($null -ne $response.result)
  } catch {
    return $false
  }
}

function Get-NodeInfo {
  param([string]$Url)
  $body = '{"jsonrpc":"2.0","id":1,"method":"node_info","params":[]}'
  $response = Invoke-RestMethod -Uri $Url -Method Post -Body $body -ContentType "application/json" -TimeoutSec 5 -ErrorAction Stop
  return $response.result
}

function Start-LocalNode {
  param(
    [string]$Role,
    [string]$Title,
    [string]$Url
  )

  $nodeDir = Join-Path $NodesRoot $Role
  $configPath = Join-Path $nodeDir "config.yml"
  $pidPath = Join-Path $nodeDir "fnn.pid"
  $outLog = Join-Path $nodeDir "fnn.out.log"
  $errLog = Join-Path $nodeDir "fnn.err.log"

  if (-not (Test-Path $configPath)) {
    throw "Missing $configPath. Create the two node directories and config.yml files first (see README.md)."
  }

  if (Test-FiberRpc -Url $Url) {
    $info = Get-NodeInfo -Url $Url
    Write-Host ("[ok]   {0,-6} already running - v{1} - {2}" -f $Title, $info.version, $info.pubkey) -ForegroundColor Green
    return
  }

  $existingPid = 0
  if (Test-Path $pidPath) {
    $pidText = (Get-Content $pidPath -ErrorAction SilentlyContinue | Select-Object -First 1)
    [void][int]::TryParse([string]$pidText, [ref]$existingPid)
  }
  if ($existingPid -gt 0) {
    $existingProc = Get-Process -Id $existingPid -ErrorAction SilentlyContinue
    if ($existingProc -and $existingProc.ProcessName -eq "fnn" -and -not $existingProc.HasExited) {
      Write-Host ("[..]   {0,-6} process exists (PID {1}); waiting for RPC at {2}..." -f $Title, $existingProc.Id, $Url)
    } else {
      $existingPid = 0
    }
  }

  if ($existingPid -le 0) {
    Write-Host ("[..]   Starting {0,-6} node from {1}" -f $Title, $nodeDir)
    $proc = Start-Process -FilePath $Fnn `
      -ArgumentList @("-c", "config.yml", "-d", ".") `
      -WorkingDirectory $nodeDir `
      -RedirectStandardOutput $outLog `
      -RedirectStandardError $errLog `
      -WindowStyle Hidden `
      -PassThru
    Set-Content -Path $pidPath -Value $proc.Id -NoNewline
    Write-Host ("[..]   {0,-6} started (PID {1})" -f $Title, $proc.Id)
  }

  $deadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $deadline) {
    if (Test-FiberRpc -Url $Url) {
      $info = Get-NodeInfo -Url $Url
      Write-Host ("[ok]   {0,-6} RPC ready  - v{1} - {2}" -f $Title, $info.version, $info.pubkey) -ForegroundColor Green
      return
    }
    Start-Sleep -Milliseconds 800
  }

  Write-Host ("[fail] {0,-6} RPC did not become ready at {1}" -f $Title, $Url) -ForegroundColor Red
  if (Test-Path $errLog) {
    $tail = Get-Content $errLog -Tail 12 -ErrorAction SilentlyContinue
    if ($tail) { Write-Host "--- fnn.err.log (tail) ---"; $tail | ForEach-Object { Write-Host $_ } }
  }
  if (Test-Path $outLog) {
    $tail = Get-Content $outLog -Tail 12 -ErrorAction SilentlyContinue
    if ($tail) { Write-Host "--- fnn.out.log (tail) ---"; $tail | ForEach-Object { Write-Host $_ } }
  }
  exit 1
}

Write-Host "MavunoShield local Fiber nodes (FNN v0.10.1, CKB Testnet)"
Start-LocalNode -Role "pool"   -Title "pool"   -Url "http://127.0.0.1:8227"
Start-LocalNode -Role "farmer" -Title "farmer" -Url "http://127.0.0.1:8237"
Write-Host ""
Write-Host "Both nodes are reachable. Next: npm run fiber:bootstrap"
